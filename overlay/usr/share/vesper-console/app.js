/* @BRAND@ front end. Controller-first: every screen is rows of focusable cells. */
"use strict";
var vc = (function () {
  var pending = {}, nid = 1, S = {}, lib = [], emus = {}, music = [], statsData = null;
  var TABS = ["Home", "Library", "Media", "Stats", "Get Apps", "Settings"];
  var tab = 0, rows = [], fr = 0, fc = 0, overlay = null;
  var page = {};
  function call(op, args) {
    return new Promise(function (res, rej) {
      var id = nid++; pending[id] = [res, rej];
      try { window.webkit.messageHandlers.vc.postMessage(JSON.stringify({ id: id, op: op, args: args || {} })); }
      catch (e) { delete pending[id]; rej(e); }
    });
  }
  function reply(id, txt) { var p = pending[id]; if (!p) return; delete pending[id]; var r = JSON.parse(txt); r.ok ? p[0](r.result) : p[1](new Error(r.error)); }
  function sfx(n) { call("sfx", { name: n }).catch(function () {}); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function hrs(s) { s = s || 0; if (s < 60) return s + "s"; if (s < 3600) return Math.round(s / 60) + " min"; return (s / 3600).toFixed(1) + " h"; }
  function toast(t) { var e = document.getElementById("toast"); e.textContent = t; e.className = ""; clearTimeout(toast.t); toast.t = setTimeout(function () { e.className = "hidden"; }, 3200); }
  var ICONS = {
    pad: '<svg viewBox="0 0 48 48"><path d="M14 16h20a8 8 0 0 1 7.7 6l2 8a5 5 0 0 1-8.6 4.4L32 31H16l-3.1 3.4A5 5 0 0 1 4.3 30l2-8A8 8 0 0 1 14 16z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M15 21v6M12 24h6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="31" cy="22" r="2" fill="#fff"/><circle cx="36" cy="26" r="2" fill="#fff"/></svg>',
    play: '<svg viewBox="0 0 48 48"><rect x="5" y="10" width="38" height="28" rx="9" fill="none" stroke="#fff" stroke-width="3"/><path d="M20 17l11 7-11 7z" fill="#fff"/></svg>',
    note: '<svg viewBox="0 0 48 48"><path d="M19 34V13l19-4v21" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><circle cx="14" cy="34" r="5" fill="#fff"/><circle cx="33" cy="30" r="5" fill="#fff"/></svg>',
    chev: '<svg viewBox="0 0 48 48"><path d="M16 8h9l11 16-11 16h-9l11-16z" fill="#fff"/></svg>',
    none: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="16" fill="none" stroke="#fff" stroke-width="3"/><path d="M13 35L35 13" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>'
  };
  var GRAD = { ps4: "g-ps4", "switch": "g-switch", x360: "g-x360", pc: "g-pc" };
  var GLYPH = { ps4: "PS4", "switch": "NX", x360: "360", pc: "PC", nes: "NES", snes: "SNES", gba: "GBA", gb: "GB", nds: "DS", pce: "PCE" };
  function tile(o) {
    var t = el("div", "tile" + (o.wide ? " wide" : "") + (o.grad ? " " + o.grad : ""));
    t.innerHTML = '<div class="art ' + o.grad + '">' + ('<div class="ico">' + (ICONS[o.icon] || ICONS.pad) + "</div>") + "</div>" +
      (o.badge ? '<span class="badge">' + esc(o.badge) + "</span>" : "") + '<div class="lbl">' + esc(o.title) + (o.sub ? "<small>" + esc(o.sub) + "</small>" : "") + "</div>";
    t._o = o; return t;
  }
  function item(label, value, act, extra) { var i = el("div", "item", "<span>" + esc(label) + "</span>" + (extra || "") + '<span class="v">' + (value == null ? "" : value) + "</span>"); i._o = { title: label, act: act }; return i; }
  function hash(str) { var h = 7; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; }
  function cardHTML(g) {
    var t = g.title, n = t.length, fs = n <= 10 ? 3.5 : n <= 20 ? 2.9 : n <= 34 ? 2.4 : 2;
    return '<div class="card c' + (hash(g.title + g.platform) % 8) + '"><i class="orb"></i><i class="band"></i><span class="sys">' + esc(g.platformLabel) +
      '</span><b class="ttl" style="font-size:' + fs + 'vh">' + esc(t) + "</b></div>";
  }
  function coverHTML(g) { return g.cover ? '<img class="cov" alt="" src="' + esc(g.cover) + '">' : cardHTML(g); }
  function gameTile(g) {
    var t = el("div", "tile game", coverHTML(g)); t.dataset.gid = g.id;
    hookCover(t, g);
    t._o = { title: g.title, desc: g.platformLabel + (g.seconds ? " · played " + hrs(g.seconds) : " · not played yet"), act: function () { launchGame(g); } };
    return t;
  }
  function hookCover(t, g) {
    var im = t.querySelector("img.cov");
    if (!im) return;
    im.onerror = function () { g.cover = null; t.innerHTML = cardHTML(g); };
    im.onload = function () {   // square or landscape art (PS4 icons, Steam headers): fit whole, over a blurred copy of itself
      if (im.naturalWidth / im.naturalHeight > 0.85 && !t.querySelector(".covbg")) {
        var bg = document.createElement("img"); bg.className = "covbg"; bg.alt = ""; bg.src = im.src; t.insertBefore(bg, im); t.classList.add("fit");
      }
    };
    if (im.complete && im.naturalWidth) im.onload();
  }
  function setCover(id, url) {
    lib.forEach(function (g) { if (g.id === id) g.cover = url; });
    Array.prototype.forEach.call(document.querySelectorAll('.tile[data-gid="' + id + '"]'), function (t) {
      var g = lib.filter(function (x) { return x.id === id; })[0]; if (!g) return;
      t.innerHTML = coverHTML(g); hookCover(t, g);
    });
  }
  var APPS = {
    steam: { title: "Steam", sub: "Big Picture + Proton", grad: "g-pc", icon: "pad", emu: "steam" },
    heroic: { title: "Heroic", sub: "Epic · GOG · Amazon", grad: "g-pc", icon: "pad", emu: "heroic" },
    lutris: { title: "Lutris", sub: "Wine games", grad: "g-pc", icon: "pad", emu: "lutris" },
    shadps4: { title: "shadPS4", sub: "PlayStation 4", grad: "g-ps4", icon: "pad", emu: "shadps4" },
    ryubing: { title: "Ryubing", sub: "Nintendo Switch", grad: "g-switch", icon: "pad", emu: "ryubing" },
    xenia: { title: "Xenia Canary", sub: "Xbox 360 · experimental", grad: "g-x360", icon: "pad", emu: "xenia" },
    retroarch: { title: "RetroArch", sub: "Retro consoles", grad: "g-retro", icon: "pad", emu: "retroarch" },
    youtube: { title: "YouTube", sub: "TV interface", grad: "g-yt", icon: "play", media: "youtube" },
    plex: { title: "Plex", sub: "Movies & shows", grad: "g-plex", icon: "chev", media: "plex" },
    music: { title: "Music", sub: "Your ~/Music", grad: "g-music", icon: "note", go: 2 }
  };
  function appTile(k, wide) {
    var a = APPS[k], e = a.emu ? emus[a.emu] : null;
    var o = { title: a.title, sub: a.sub, grad: a.grad, icon: a.icon, wide: wide, badge: e && !e.installed ? "Get" : null,
      desc: e ? (e["for"] + " · " + e.state) : a.sub, act: function () { openApp(k); } };
    return tile(o);
  }
  function openApp(k) {
    var a = APPS[k];
    if (a.go != null) return goTab(a.go);
    if (a.media) {
      if (k === "plex" && emus.plexhtpc && emus.plexhtpc.installed) return launchApp("plexhtpc", "Plex HTPC");
      sfx("launch"); showLaunch(a.title, "Opening the official " + a.title + " TV web app. Press Home or View to come back.");
      setTimeout(function () { call("media", { app: a.media }); closeOverlay(true); }, 1400); return;
    }
    var e = emus[a.emu];
    if (e && !e.installed) return getSheet(a.emu);
    launchApp(a.emu, a.title);
  }
  function launchApp(key, title) {
    sfx("launch"); showLaunch(title, "Starting… your controller works inside the app.");
    call("launch", { app: key }).then(function () { setTimeout(function () { closeOverlay(true); }, 2500); }, function (e) { closeOverlay(true); toast(e.message); });
  }
  function launchGame(g) {
    call("launch", { id: g.id }).then(function (r) {
      if (r && r.needs) return getSheet(r.needs, g);
      sfx("launch"); showLaunch(g.title, g.platformLabel + " · play time is tracked automatically");
      setTimeout(function () { closeOverlay(true); }, 4500);
    }, function (e) { toast(e.message); });
  }
  // ---------------------------------------------------------------- overlays
  function openOverlay(node, btns) {
    var ov = document.getElementById("overlay"); ov.innerHTML = ""; ov.appendChild(node); ov.className = "";
    overlay = { rows: btns ? [btns] : [], r: 0, c: 0 }; paint();
  }
  function closeOverlay(silent) { var ov = document.getElementById("overlay"); ov.className = "hidden"; overlay = null; if (!silent) sfx("back"); paint(); }
  function showLaunch(title, sub) {
    var n = el("div", "launch", '<div class="ring"></div><h1>' + esc(title) + "</h1><p>" + esc(sub) + "</p>");
    openOverlay(n, null);
  }
  function btn(label, act) { var b = el("div", "btn", esc(label)); b._o = { act: act }; return b; }
  var getCtx = null;
  // app install progress (Get Apps): stays in the app's own sheet, never the system installer
  function appInstEvent(p) {
    var ip = document.getElementById("instprog");
    if (ip) ip.textContent = p.text;
    if (!p.done) return;
    sfx(p.ok ? "notify" : "back"); toast(p.text);
    refreshEmus().then(function () {
      // the sheet for this app is still open: redraw it so its button now says Open
      if (overlay && getCtx && getCtx.key === p.key && document.getElementById("instprog")) getSheet(getCtx.key, getCtx.game);
    });
  }
  function getSheet(key, game) {
    var e = emus[key]; if (!e) return;
    var s = el("div", "sheet");
    s.innerHTML = "<h1>Get " + esc(e.name) + "</h1><p><b>" + esc(e["for"]) + ".</b> " + esc(e.state) + "</p>" +
      '<p class="legal"><b>Bring your own:</b> ' + esc(e.needs) + " @BRAND@ never downloads firmware, BIOS files, keys or games. Dump them from hardware and games you own.</p>" +
      '<p id="instprog">' + (e.flatpak ? "Installs from Flathub (" + esc(e.flatpak) + ")." : e.download ? "Downloads the official build from GitHub." : "") + "</p>";
    var b = el("div", "btns");
    var ib = btn(e.installed ? "Open" : "Install", function () {
      if (e.installed) { closeOverlay(true); return game ? launchGame(game) : launchApp(key, e.name); }
      if (ib._busy) return;
      ib._busy = true; ib.textContent = "Installing…";
      sfx("select"); document.getElementById("instprog").textContent = "Installing " + e.name + "…";
      call("install", { key: key }).then(refreshEmus, function (er) { ib._busy = false; ib.textContent = "Install"; toast(er.message); });
    });
    getCtx = { key: key, game: game };
    var cb = btn("Not now", function () { closeOverlay(); });
    b.appendChild(ib); b.appendChild(cb); s.appendChild(b);
    openOverlay(s, [ib, cb]);
  }
  function oskSheet(title, initial, secret, done) {
    var val = initial || "", s = el("div", "sheet"), keys = "1234567890qwertyuiopasdfghjkl@zxcvbnm._-".split("");
    s.innerHTML = "<h1>" + esc(title) + '</h1><div class="field" id="oskf"></div>';
    var g = el("div", "osk"), cells = [], rowsK = [];
    function show() { document.getElementById("oskf").textContent = secret ? val.replace(/./g, "•") : val; }
    keys.forEach(function (k, i) { var b = btn(k, function () { val += k; sfx("move"); show(); }); g.appendChild(b); cells.push(b); });
    s.appendChild(g);
    for (var i = 0; i < cells.length; i += 10) rowsK.push(cells.slice(i, i + 10));
    var bs = el("div", "btns"), del = btn("Delete", function () { val = val.slice(0, -1); show(); }), ok = btn("Done", function () { closeOverlay(true); sfx("select"); done(val); });
    bs.appendChild(del); bs.appendChild(ok); s.appendChild(bs); rowsK.push([del, ok]);
    openOverlay(s, null); overlay.rows = rowsK; show(); paint();
  }
  // ---------------------------------------------------------------- system update
  var upd = null;   // last check result while the update sheet is open
  function updShow(title, html, buttons, progress) {
    var s = el("div", "sheet upd");
    s.innerHTML = '<div class="updhead"><div class="updlogo"><i></i></div><div><h1>' + esc(title) + "</h1>" +
      '<p class="updver">Installed: @BRAND@ ' + esc((upd && upd.installed) || S.version || "@VERSION@") + "</p></div></div>" + html +
      (progress != null ? '<div class="updbar"><i id="updfill" style="width:' + progress + '%"></i></div><p id="updtext" class="updtext"></p>' : "");
    var b = el("div", "btns"); buttons.forEach(function (x) { b.appendChild(x); }); s.appendChild(b);
    openOverlay(s, buttons.length ? buttons : null);
  }
  function notesHTML(t) {
    var lines = String(t || "").split("\n").filter(function (l) { return /^\s*[-*] /.test(l); }).slice(0, 5);
    if (!lines.length) return "";
    return '<ul class="updnotes">' + lines.map(function (l) {
      return "<li>" + esc(l.replace(/^\s*[-*] /, "")).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "$1") + "</li>"; }).join("") + "</ul>";
  }
  function updateSheet() {
    upd = null;
    updShow("Software update", '<p>Looking for a newer @BRAND@ release…</p><div class="updspin"></div>', []);
    call("update_check").then(function (r) {
      upd = r;
      if (r.error) return updShow("Can't check right now", "<p>" + esc(r.error) + "</p>", [btn("Try again", updateSheet), btn("Close", function () { closeOverlay(); })]);
      var close = btn("Close", function () { closeOverlay(); }), extra = [];
      if (r.canRollback) extra.push(btn("Undo last update", updRollback));
      if (!r.newer) {
        return updShow("@BRAND@ is up to date", "<p>You have the newest release" + (r.latest ? " (" + esc(r.latest) + ")" : "") + ". You can still update the system packages; a snapshot is taken first.</p>" +
          (r.live ? '<p class="legal">You are running @BRAND@ from the USB. Updates work once @BRAND@ is installed.</p>' : ""),
          [btn("Update system packages", function () { updApply(r); })].concat(extra, [close]));
      }
      var mb = r.size ? " · " + (r.size / 1073741824).toFixed(1) + " GB download" : "";
      updShow("@BRAND@ " + r.latest + " is available", '<p class="updver">' + esc(r.name || r.tag || "") + esc(mb) + "</p>" + notesHTML(r.notes) +
        '<p class="legal">Your games, settings, play stats, covers, apps, account and Wi-Fi are kept. A snapshot of the current system is taken first, so you can go back.</p>' +
        (r.live ? '<p class="legal">You are running @BRAND@ from the USB. Install @BRAND@ first, or boot the newer USB.</p>' : ""),
        [btn("Update now", function () { updApply(r); }), btn("Not now", function () { closeOverlay(); })].concat(extra));
    }, function (e) { updShow("Can't check right now", "<p>" + esc(e.message) + "</p>", [btn("Close", function () { closeOverlay(); })]); });
  }
  function updApply(r) {
    sfx("select");
    call("update_apply").then(function () {
      updShow(r.newer ? "Updating to @BRAND@ " + r.latest : "Updating system packages", "<p>Keep @BRAND@ plugged in and don't turn it off.</p>", [], 0);
    }, function (e) { updShow("Can't update", "<p>" + esc(e.message) + "</p>", [btn("Close", function () { closeOverlay(); })]); });
  }
  function updRollback() {
    sfx("select");
    call("update_rollback").then(function () { updShow("Going back", "<p>Putting the previous system back…</p>", [], 0); },
      function (e) { updShow("Can't go back", "<p>" + esc(e.message) + "</p>", [btn("Close", function () { closeOverlay(); })]); });
  }
  function auroraSheet() {
    var s = el("div", "sheet");
    s.innerHTML = "<h1>Try Aurora</h1><p>Aurora is an optional second home on this same system: a clean 2D menu and an immersive 3D space. Comet stays installed and you can switch back from Aurora Settings.</p><p class=\"legal\">The 3D assets download only if you opt in. Comet-only users never fetch them.</p>";
    var go = btn("Switch to Aurora", function () {
      sfx("select"); showLaunch("Aurora", "Installing the optional 3D assets if needed, then switching…");
      call("aurora_optin").catch(function (e) { closeOverlay(true); toast(e.message); });
    });
    var no = btn("Not now", function () { closeOverlay(); });
    var b = el("div", "btns"); b.appendChild(go); b.appendChild(no); s.appendChild(b);
    openOverlay(s, [go, no]);
  }
  function updEvent(p) {
    var f = document.getElementById("updfill"), t = document.getElementById("updtext");
    if (!p.done) { if (f) { f.style.width = p.pct + "%"; t.textContent = p.text; } return; }
    sfx(p.ok ? "notify" : "back");
    if (p.ok) updShow("Ready to restart", "<p>" + esc(p.text) + "</p>", [btn("Restart now", function () { call("power", { what: "reboot" }); }), btn("Later", function () { closeOverlay(); })], 100);
    else updShow("The update stopped", "<p>" + esc(p.text) + "</p>", [btn("Close", function () { closeOverlay(); })]);
  }

  // ---------------------------------------------------------------- install Comet to disk (live USB only)
  function instShow(title, html, buttons, o) {
    o = o || {};
    var s = el("div", "sheet upd inst" + (o.danger ? " danger" : ""));
    s.innerHTML = '<div class="updhead"><div class="updlogo"><i></i></div><div><h1>' + esc(title) + "</h1>" +
      '<p class="updver">Running from the USB: @BRAND@ ' + esc(S.version || "@VERSION@") + "</p></div></div>" + html +
      (o.progress != null ? '<div class="updbar"><i id="updfill" style="width:' + o.progress + '%"></i></div><p id="updtext" class="updtext"></p>' : "");
    var b = el("div", "btns"); (buttons || []).forEach(function (x) { b.appendChild(x); }); s.appendChild(b);
    openOverlay(s, buttons && buttons.length ? buttons : null);
    if (o.rows) { overlay.rows = o.rows; paint(); }
    if (o.lock) overlay.lock = true;
  }
  function dbtn(html, act, cls) { var b = el("div", "btn disk" + (cls ? " " + cls : ""), html); b._o = { act: act }; return b; }
  function diskLine(d) {
    var parts = d.parts && d.parts.length ? d.parts.length + (d.parts.length === 1 ? " partition" : " partitions") : "empty";
    return "<b>" + esc(d.model) + "</b><span>" + esc(d.sizeText) + " · " + esc(d.name) + (d.removable ? " · removable" : "") + " · " + esc(parts) + "</span>";
  }
  function instClose() { return btn("Cancel", function () { closeOverlay(); }); }
  function installSheet(mode) {
    var repair = mode === "repair";
    instShow(repair ? "Repair installed @BRAND@" : "Install @BRAND@ to disk", '<p>Looking for disks…</p><div class="updspin"></div>', []);
    call("install_disks").then(function (all) {
      var disks = repair ? all.filter(function (d) { return d.repairable; }) : all;
      if (!disks.length) {
        return instShow(repair ? "No installed @BRAND@ found" : "No disk found",
          "<p>" + (repair ? "I could not find a @BRAND@ install made by this installer. Use Install @BRAND@ to disk instead." :
            "Only the USB you started from was found, or the disks are too small. @BRAND@ needs a disk of at least 20 GB.") + "</p>", [instClose()]);
      }
      var bs = disks.map(function (d) { return dbtn(diskLine(d), function () { confirmSheet(mode, d); }); });
      var cancel = instClose();
      instShow(repair ? "Which install should I repair?" : "Where should @BRAND@ go?",
        "<p>" + (repair ? "Your files in /home are kept." : "Pick the disk. Nothing changes until you confirm on the next screen.") + "</p>", bs.concat([cancel]),
        { rows: bs.map(function (b) { return [b]; }).concat([[cancel]]) });
    }, function (e) { instShow("Can't list the disks", "<p>" + esc(e.message) + "</p>", [instClose()]); });
  }
  function confirmSheet(mode, d) {
    var repair = mode === "repair", go, no = btn("Cancel", function () { closeOverlay(); });
    if (repair) {
      go = btn("Repair now", function () { runInstall(mode, d); });
      return instShow("Repair " + d.model + "?",
        "<p>" + esc(d.model) + " · " + esc(d.sizeText) + " (" + esc(d.name) + ")</p>" +
        '<p class="legal">@BRAND@ is put back on this disk, with a fresh setup on the next start. Your /home (games, saves, files) is kept.</p>', [no, go]);
    }
    go = btn("Erase and install", function () { runInstall(mode, d); }); go.classList.add("red");
    var what = d.parts && d.parts.length ? d.parts.map(function (p) { return (p.label || p.fs || "partition") + " " + (p.size / 1e9 >= 1 ? Math.round(p.size / 1e9) + " GB" : Math.round(p.size / 1e6) + " MB"); }).slice(0, 6).join(" · ") : "nothing on it now";
    instShow("Erase " + d.model + "?",
      '<div class="dangerbox"><b>EVERYTHING on this disk will be erased.</b><span>' + esc(d.model) + " · " + esc(d.sizeText) + " (" + esc(d.name) + ")</span>" +
      "<span>Now on it: " + esc(what) + "</span><span>This cannot be undone.</span></div>", [no, go], { danger: true });
  }
  function runInstall(mode, d) {
    sfx("select");
    call("install_start", { mode: mode, disk: d.name }).then(function () {
      instShow(mode === "repair" ? "Repairing @BRAND@" : "Installing @BRAND@", "<p>Keep the power on and don't take out the USB.</p>", [], { progress: 1, lock: true });
    }, function (e) { instShow("Can't start", "<p>" + esc(e.message) + "</p>", [instClose()]); });
  }
  function instEvent(p) {
    var f = document.getElementById("updfill"), t = document.getElementById("updtext");
    if (!p.done) { if (f) { f.style.width = p.pct + "%"; t.textContent = p.text + " · " + p.pct + "%"; } return; }
    sfx(p.ok ? "notify" : "back");
    if (p.ok) instShow("@BRAND@ is installed", "<p>" + esc(p.text) + "</p>", [btn("Restart now", function () { call("power", { what: "reboot" }); }), btn("Not yet", function () { closeOverlay(); })], { progress: 100 });
    else instShow("The install stopped", "<p>" + esc(p.text) + "</p>", [btn("Close", function () { closeOverlay(); })]);
  }
  // ---------------------------------------------------------------- pages
  function hero(t, d) { return '<div class="hero"><div class="t" id="ht">' + esc(t) + '</div><div class="d" id="hd">' + esc(d) + "</div></div>"; }
  function row(container, tiles) { var r = el("div", "row"); tiles.forEach(function (t) { r.appendChild(t); }); container.appendChild(r); rows.push(tiles); return r; }
  function build() {
    var P = document.getElementById("pages"), n = tab, pg = page[n];
    if (!pg) { pg = page[n] = el("div", "page"); P.appendChild(pg); }
    pg.innerHTML = ""; rows = [];
    if (n === 0) {
      var recent = lib.slice().sort(function (a, b) { return (b.lastPlayed || 0) - (a.lastPlayed || 0); }).slice(0, 5);
      pg.innerHTML = hero("Welcome back" + (S.user ? ", " + S.user : ""), "Pick up a game or open an app.");
      if (recent.length) { pg.appendChild(el("h2", null, recent[0].lastPlayed ? "Jump back in" : "Your games")); row(pg, recent.map(gameTile)); }
      else pg.appendChild(el("div", "addgames", "<b>Add your games</b><span>Copy your own dumps to <i>~/Games/&lt;system&gt;</i>: ps4, switch, x360, nes, snes, gba, gb, nds, pce. Steam games appear on their own. Cover art is found automatically.</span>"));
      pg.appendChild(el("h2", null, "Apps"));
      row(pg, ["steam", "youtube", "plex", "music", "retroarch", "shadps4", "ryubing", "xenia"].map(function (k) { return appTile(k); }));
    } else if (n === 1) {
      pg.innerHTML = hero("Library", lib.length + " games · " + hrs(lib.reduce(function (a, g) { return a + (g.seconds || 0); }, 0)) + " played");
      var groups = {};
      lib.forEach(function (g) { (groups[g.platformLabel] = groups[g.platformLabel] || []).push(g); });
      var names = Object.keys(groups);
      if (!names.length) pg.appendChild(el("div", "addgames", "<b>No games yet</b><span>Copy your own dumps to <i>~/Games/&lt;system&gt;</i> (ps4, switch, x360, nes, snes, gba, gb, nds, pce). Installed Steam games show up here too. To use your own cover, put <i>cover.png</i> next to a game, or <i>Game Name.png</i> beside the file.</span>"));
      if (names.length) pg.appendChild(el("h2", null, "All games · " + names.length + " systems"));
      var all = lib.slice().sort(function (x, y) { return (y.lastPlayed || 0) - (x.lastPlayed || 0) || x.title.localeCompare(y.title); });
      for (var gi = 0; gi < all.length; gi += 7) row(pg, all.slice(gi, gi + 7).map(gameTile));
    } else if (n === 2) {
      pg.innerHTML = hero("Media", "YouTube and Plex in their TV interfaces, and your own music.");
      row(pg, [appTile("youtube", true), appTile("plex", true)]);
      pg.appendChild(el("h2", null, "Music · ~/Music"));
      var lst = el("div", "list"); pg.appendChild(lst);
      if (!music.length) lst.appendChild(el("p", "empty", "Add songs to ~/Music (MP3, FLAC, OGG, Opus, WAV, M4A)."));
      music.slice(0, 6).forEach(function (m) {
        var it = item("♪  " + m.title, esc(m.album), function () { call("music_play", { path: m.path, queue: music.map(function (x) { return x.path; }) }).then(function () { toast("Now playing: " + m.title); }); });
        lst.appendChild(it); rows.push([it]);
      });
      if (music.length) { var st = item("Pause / resume", "", function () { call("music_toggle"); }); var sp = item("Stop", "", function () { call("music_stop"); }); lst.appendChild(st); lst.appendChild(sp); rows.push([st, sp]); }
    } else if (n === 3) {
      var sd = statsData || { totalSeconds: 0, games: 0, sessions: 0, top: [] };
      pg.innerHTML = hero("Stats", "Play time is tracked for every game you launch from the console.");
      var bx = el("div", "stats", '<div class="stat"><b>' + hrs(sd.totalSeconds) + '</b><span>Total play time</span></div><div class="stat"><b>' + sd.games + '</b><span>Games played</span></div><div class="stat"><b>' + sd.sessions + '</b><span>Sessions</span></div><div class="stat"><b>' + (S.settings.raUser ? esc(S.settings.raUser) : "—") + "</b><span>RetroAchievements</span></div>");
      pg.appendChild(bx);
      var l2 = el("div", "list"); pg.appendChild(l2);
      var max = Math.max(1, sd.top.length ? sd.top[0].seconds : 1);
      sd.top.slice(0, 4).forEach(function (g) { var it = item(g.title || g.id, hrs(g.seconds), null, '<div class="bar"><i style="width:' + Math.round(100 * g.seconds / max) + '%"></i></div>'); l2.appendChild(it); rows.push([it]); });
      var ra = item("RetroAchievements account", S.settings.raUser ? "Signed in as " + esc(S.settings.raUser) : "Sign in", raLogin);
      l2.appendChild(ra); rows.push([ra]);
    } else if (n === 4) {
      pg.innerHTML = hero("Get Apps", "Open-source emulators and PC launchers, installed on demand from their official sources.");
      row(pg, ["shadps4", "ryubing", "xenia", "retroarch"].map(function (k) { return appTile(k); }));
      row(pg, ["steam", "heroic", "lutris"].map(function (k) { return appTile(k); }).concat([tile({ title: "Xbox One", sub: "No working emulator exists", grad: "g-sys", icon: "none", desc: "There is no usable Xbox One emulator yet, so @BRAND@ does not offer one.", act: function () { toast("No usable Xbox One emulator exists yet."); } })]));
    } else if (n === 5) {
      var s = S.settings;
      pg.innerHTML = hero("Settings", "Sound, themes, controllers and modes.");
      var l = el("div", "list"); pg.appendChild(l);
      function tog(on) { return '<span class="toggle' + (on ? " on" : "") + '"></span>'; }
      function vol(v) { return '<span class="bar"><i style="width:' + Math.round(v * 100) + '%"></i></span>'; }
      var items = [
        item("Menu music", tog(s.music), function () { set({ music: !s.music }); }),
        item("Music volume", vol(s.musicVolume) + " " + Math.round(s.musicVolume * 100) + "%", function () { set({ musicVolume: s.musicVolume >= 1 ? 0 : Math.round((s.musicVolume + 0.1) * 10) / 10 }); }),
        item("Sound effects", tog(s.sfx), function () { set({ sfx: !s.sfx }); }),
        item("Effects volume", vol(s.sfxVolume) + " " + Math.round(s.sfxVolume * 100) + "%", function () { set({ sfxVolume: s.sfxVolume >= 1 ? 0 : Math.round((s.sfxVolume + 0.1) * 10) / 10 }); }),
        item("Menu track", esc({ lobby: "Lobby", breeze: "Breeze", bloom: "Bloom", custom: "From ~/Music" }[s.track] || s.track), function () { var o = ["lobby", "breeze", "bloom"].concat(music.length ? ["custom"] : []); var nx = o[(o.indexOf(s.track) + 1) % o.length]; set({ track: nx, customTrack: nx === "custom" ? music[0].path : s.customTrack }); }),
        item("Theme", esc({ pop: "Pop", lagoon: "Lagoon", coral: "Coral", carbon: "Carbon" }[s.theme]), function () { var o = ["pop", "lagoon", "coral", "carbon"]; set({ theme: o[(o.indexOf(s.theme) + 1) % o.length] }); }),
        item("Display output", hdmiLabel("display"), function () { hdmiCycle("display"); }),
        item("Controllers", esc(S.pads || "None connected"), function () { call("controllers").then(function (c) { toast(c.connected.length ? c.connected.map(function (x) { return x.name; }).join(", ") : "No controllers connected"); }); }),
        item("Check for updates", "@BRAND@ " + esc(S.version || "@VERSION@"), updateSheet),
        item("Try Aurora", "Optional portal console home. Comet stays the default.", auroraSheet),
        item("About", "@BRAND@ @VERSION@ · built on VesperOS NEXT · VesperCore", function () { toast("@BRAND@ @VERSION@ — built on VesperOS NEXT (Ubuntu 26.04) with VesperCore services"); }),
        item("Desktop mode", "Switch to the GNOME desktop", function () { sfx("select"); showLaunch("Desktop mode", "Switching to the VesperOS desktop…"); call("desktop_mode").catch(function (e) { closeOverlay(true); toast(e.message); }); })
      ];
      if (S.live) items = [
        item("Install @BRAND@ to disk", "Erases a disk, then installs", function () { installSheet("fresh"); }),
        item("Repair installed @BRAND@", "Put the system back, keep /home", function () { installSheet("repair"); })
      ].concat(items);
      items.forEach(function (i) { l.appendChild(i); rows.push([i]); });
    }
    Array.prototype.forEach.call(document.querySelectorAll(".page"), function (p) { p.className = "page" + (p === pg ? " on" : (+Object.keys(page).find(function (k) { return page[k] === p; }) < n ? " left" : "")); });
    fr = Math.min(fr, rows.length - 1); if (fr < 0) fr = 0; fc = Math.min(fc, rows[fr] ? rows[fr].length - 1 : 0);
    paint();
  }
  // HDMI / DisplayPort: TV/External (default), Mirror, Laptop
  function hdmiLabel(k) {
    var h = S.hdmi || { display: "external", audio: "auto", external: [] };
    var ext = (h.external || []).length ? "connected: " + h.external.join(", ") : "none connected";
    var names = { external: "TV / External", mirror: "Mirror", internal: "Laptop" };
    return esc(names[h[k]] || "TV / External") + (k === "display" ? ' <small>(' + esc(ext) + ")</small>" : "");
  }
  function hdmiCycle(k) {
    sfx("select");
    var o = ["external", "mirror", "internal"], h = S.hdmi || { display: "external" };
    if (o.indexOf(h[k]) < 0) h = { display: "external" };
    var kv = {}; kv[k] = o[(o.indexOf(h[k]) + 1) % o.length];
    call("hdmi_set", kv).then(function (st) { S.hdmi = st; build(); }, function (e) { toast(e.message); });
  }
  function set(kv) {
    sfx("select");
    return call("set", kv).then(function (s) { S.settings = s; document.body.className = "theme-" + s.theme; build(); });
  }
  function raLogin() {
    oskSheet("RetroAchievements username", S.settings.raUser, false, function (u) {
      if (!u) return set({ raUser: "" });
      oskSheet("Password for " + u, "", true, function (p) { call("set", { raUser: u, raPassword: p }).then(function (s) { S.settings = s; toast("RetroArch will sign in as " + u); build(); }); });
    });
  }
  function paint() {
    var tb = document.getElementById("tabs"); tb.innerHTML = "";
    TABS.forEach(function (t, i) { tb.appendChild(el("div", "tab" + (i === tab ? " on" : ""), t)); });
    Array.prototype.forEach.call(document.querySelectorAll(".focus"), function (e) { e.classList.remove("focus"); });
    var R = overlay ? overlay.rows : rows, r = overlay ? overlay.r : fr, c = overlay ? overlay.c : fc;
    var cur = R[r] && R[r][c];
    if (cur) {
      cur.classList.add("focus");
      if (!overlay) {
        var rowEl = cur.parentNode;
        if (rowEl.classList.contains("row")) { var off = Math.max(0, cur.offsetLeft - window.innerWidth * 0.35); rowEl.style.transform = "translateX(" + (-off) + "px)"; }
        scrollIntoPage(cur, rowEl);
        var ht = document.getElementById("ht"), hd = document.getElementById("hd");
        if (ht && cur._o && cur._o.desc) { ht.textContent = cur._o.title; hd.textContent = cur._o.desc; }
      }
    }
  }
  // Keep the focused cell fully on screen. The old code scrolled to the top of its parent: for a tile
  // that is its .row, but list items (Settings, Stats, Music) share one .list, so the page never
  // scrolled past the first items and the bottom of Settings could not be reached.
  function scrollIntoPage(cur, rowEl) {
    var pgEl = cur.closest(".page"); if (!pgEl) return;
    var box = rowEl.classList.contains("row") ? rowEl : cur;    // tiles: the whole row with its glow; list items: the item
    var pr = pgEl.getBoundingClientRect(), br = box.getBoundingClientRect(), foot = document.querySelector("footer");
    var bottom = Math.min(pr.bottom, foot ? foot.getBoundingClientRect().top : pr.bottom), m = window.innerHeight * 0.035;
    var y = pgEl.scrollTop, target = y;
    if (fr === 0) target = 0;                                     // first row: show the page title too
    else if (br.bottom + m > bottom) target = y + br.bottom + m - bottom;
    else if (br.top - m < pr.top) target = y - (pr.top - (br.top - m));
    target = Math.max(0, Math.min(target, pgEl.scrollHeight - pgEl.clientHeight));
    if (Math.abs(target - y) > 1) pgEl.scrollTo({ top: target, behavior: "smooth" });
  }
  function move(dr, dc) {
    var o = overlay;
    var R = o ? o.rows : rows; if (!R.length) return;
    var r = o ? o.r : fr, c = o ? o.c : fc;
    var nr = Math.max(0, Math.min(R.length - 1, r + dr)), nc = dr ? Math.min(c, R[nr].length - 1) : Math.max(0, Math.min(R[nr].length - 1, c + dc));
    if (nr === r && nc === c) return;
    if (o) { o.r = nr; o.c = nc; } else { fr = nr; fc = nc; }
    sfx("move"); paint();
  }
  function goTab(n) { if (n === tab) return; tab = (n + TABS.length) % TABS.length; fr = 0; fc = 0; sfx("tab"); refreshFor(tab); build(); }
  function activate() {
    var R = overlay ? overlay.rows : rows, cur = R[overlay ? overlay.r : fr]; cur = cur && cur[overlay ? overlay.c : fc];
    if (cur && cur._o && cur._o.act) { if (!overlay) sfx("select"); cur._o.act(); }
  }
  function input(b) {
    if (b === "up") move(-1, 0); else if (b === "down") move(1, 0); else if (b === "left") move(0, -1); else if (b === "right") move(0, 1);
    else if (b === "a" || b === "start") activate();
    else if (b === "b") { if (overlay && overlay.lock) return; if (overlay) closeOverlay(); else if (tab) goTab(0); else sfx("back"); }
    else if (b === "lb") { if (!overlay) goTab(tab - 1); } else if (b === "rb") { if (!overlay) goTab(tab + 1); }
    else if (b === "home") { if (overlay && overlay.lock) return; if (overlay) closeOverlay(true); goTab(0); }
    else if (b === "y") { var c = (rows[fr] || [])[fc]; if (c && c._o && c._o.desc) toast(c._o.desc); }
  }
  function refreshEmus() { return call("emulators").then(function (e) { emus = e; build(); }); }
  function refreshFor(n) {
    if (n === 0 || n === 1) call("library").then(function (l) { lib = l; if (tab === n) build(); });
    if (n === 2 || n === 5) call("music_list").then(function (m) { music = m; if (tab === n) build(); });
    if (n === 3) call("stats").then(function (s) { statsData = s; if (tab === 3) build(); });
    if (n === 4 || n === 0) refreshEmus();
  }
  function event(kind, p) {
    if (kind === "button") return input(p);
    if (kind === "pad") {
      var c = document.getElementById("pad");
      if (p.event === "connected") { S.pads = p.name; c.textContent = p.name.replace(/Microsoft X-Box 360 pad|Xbox Wireless Controller/i, "Xbox controller"); c.className = "chip ok"; sfx("notify"); toast("Controller connected: " + p.name); }
      else { S.pads = ""; c.textContent = "No controller"; c.className = "chip"; toast("Controller disconnected"); }
    }
    if (kind === "appinstall") return appInstEvent(p);
    if (kind === "cover") return setCover(p.id, p.url);
    if (kind === "update") return updEvent(p);
    if (kind === "install") return instEvent(p);
    if (kind === "exited") { refreshFor(tab); if (p.id) toast("Played " + hrs(p.seconds)); }
  }
  document.addEventListener("keydown", function (e) {
    var m = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "a", Escape: "b", Backspace: "b", q: "lb", e: "rb", Home: "home", y: "y" };
    if (m[e.key]) { e.preventDefault(); input(m[e.key]); }
  });
  function clock() { var d = new Date(); document.getElementById("clock").textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  setInterval(clock, 10000); clock();
  call("hello").then(function (h) {
    S = h; document.body.className = "theme-" + h.settings.theme;
    build(); refreshFor(0); call("music_list").then(function (m) { music = m; });
    requestAnimationFrame(function () { requestAnimationFrame(function () { call("painted").catch(function () {}); }); });
  }, function () { S = { settings: { theme: "pop", music: true, musicVolume: .5, sfx: true, sfxVolume: .8, track: "lobby" } }; build();
    requestAnimationFrame(function () { requestAnimationFrame(function () { call("painted").catch(function () {}); }); });
  });
  return { reply: reply, event: event, input: input, state: function () { return { tab: TABS[tab], row: fr, col: fc, overlay: !!overlay, games: lib.length }; } };
})();
