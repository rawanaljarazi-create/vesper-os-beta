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
  var GRAD = { ps4: "g-ps4", "switch": "g-switch", x360: "g-x360", pc: "g-pc" };
  var GLYPH = { ps4: "PS4", "switch": "NX", x360: "360", pc: "PC", nes: "NES", snes: "SNES", gba: "GBA", gb: "GB", nds: "DS", pce: "PCE" };
  function tile(o) {
    var t = el("div", "tile" + (o.wide ? " wide" : ""));
    t.innerHTML = '<div class="art ' + o.grad + '">' + (o.art ? '<img src="' + o.art + '" style="width:100%;height:100%;object-fit:cover">' : '<div class="ico">' + esc(o.glyph || "") + "</div>") + "</div>" +
      (o.badge ? '<span class="badge">' + esc(o.badge) + "</span>" : "") + '<div class="lbl">' + esc(o.title) + (o.sub ? "<small>" + esc(o.sub) + "</small>" : "") + "</div>";
    t._o = o; return t;
  }
  function item(label, value, act, extra) { var i = el("div", "item", "<span>" + esc(label) + "</span>" + (extra || "") + '<span class="v">' + (value == null ? "" : value) + "</span>"); i._o = { title: label, act: act }; return i; }
  function gameTile(g) {
    return tile({ title: g.title, sub: g.platformLabel + (g.seconds ? " · " + hrs(g.seconds) : ""), grad: GRAD[g.platform] || "g-retro", glyph: GLYPH[g.platform] || "?",
      desc: g.platformLabel + (g.seconds ? " · played " + hrs(g.seconds) : " · not played yet"), act: function () { launchGame(g); } });
  }
  var APPS = {
    steam: { title: "Steam", sub: "Big Picture + Proton", grad: "g-pc", glyph: "S", emu: "steam" },
    heroic: { title: "Heroic", sub: "Epic · GOG · Amazon", grad: "g-pc", glyph: "H", emu: "heroic" },
    lutris: { title: "Lutris", sub: "Wine games", grad: "g-pc", glyph: "L", emu: "lutris" },
    shadps4: { title: "shadPS4", sub: "PlayStation 4", grad: "g-ps4", glyph: "PS4", emu: "shadps4" },
    ryubing: { title: "Ryubing", sub: "Nintendo Switch", grad: "g-switch", glyph: "NX", emu: "ryubing" },
    xenia: { title: "Xenia Canary", sub: "Xbox 360 · experimental", grad: "g-x360", glyph: "360", emu: "xenia" },
    retroarch: { title: "RetroArch", sub: "Retro consoles", grad: "g-retro", glyph: "RA", emu: "retroarch" },
    youtube: { title: "YouTube", sub: "TV interface", grad: "g-yt", glyph: "▶", media: "youtube" },
    plex: { title: "Plex", sub: "Movies & shows", grad: "g-plex", glyph: "P", media: "plex" },
    music: { title: "Music", sub: "Your ~/Music", grad: "g-music", glyph: "♪", go: 2 }
  };
  function appTile(k, wide) {
    var a = APPS[k], e = a.emu ? emus[a.emu] : null;
    var o = { title: a.title, sub: a.sub, grad: a.grad, glyph: a.glyph, wide: wide, badge: e && !e.installed ? "Get" : null,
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
  function getSheet(key, game) {
    var e = emus[key]; if (!e) return;
    var s = el("div", "sheet");
    s.innerHTML = "<h1>Get " + esc(e.name) + "</h1><p><b>" + esc(e["for"]) + ".</b> " + esc(e.state) + "</p>" +
      '<p class="legal"><b>Bring your own:</b> ' + esc(e.needs) + " @BRAND@ never downloads firmware, BIOS files, keys or games. Dump them from hardware and games you own.</p>" +
      '<p id="instprog">' + (e.flatpak ? "Installs from Flathub (" + esc(e.flatpak) + ")." : e.download ? "Downloads the official build from GitHub." : "") + "</p>";
    var b = el("div", "btns");
    var ib = btn(e.installed ? "Open" : "Install", function () {
      if (e.installed) { closeOverlay(true); return game ? launchGame(game) : launchApp(key, e.name); }
      sfx("select"); document.getElementById("instprog").textContent = "Installing…";
      call("install", { key: key }).then(refreshEmus);
    });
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
      pg.appendChild(el("h2", null, recent.length ? "Jump back in" : "Your games"));
      if (recent.length) row(pg, recent.map(gameTile));
      else { var e0 = tile({ title: "Add games", sub: "Put dumps in ~/Games/<system>", grad: "g-sys", glyph: "+", desc: "Folders: ps4, switch, x360, nes, snes, gba, gb, nds, pce. Steam games appear on their own.", act: function () { goTab(1); } }); row(pg, [e0]); }
      pg.appendChild(el("h2", null, "Apps"));
      row(pg, ["steam", "youtube", "plex", "music", "retroarch", "shadps4", "ryubing", "xenia"].map(function (k) { return appTile(k); }));
    } else if (n === 1) {
      pg.innerHTML = hero("Library", lib.length + " games · " + hrs(lib.reduce(function (a, g) { return a + (g.seconds || 0); }, 0)) + " played");
      var groups = {};
      lib.forEach(function (g) { (groups[g.platformLabel] = groups[g.platformLabel] || []).push(g); });
      var names = Object.keys(groups);
      if (!names.length) pg.appendChild(el("p", "empty", "No games yet. Copy your own dumps to <b>~/Games/ps4</b>, <b>switch</b>, <b>x360</b>, <b>nes</b>, <b>snes</b>, <b>gba</b>, <b>gb</b>, <b>nds</b> or <b>pce</b>. Installed Steam games show up here too."));
      if (names.length) pg.appendChild(el("h2", null, "All games · " + names.length + " systems"));
      var all = lib.slice().sort(function (x, y) { return (y.lastPlayed || 0) - (x.lastPlayed || 0) || x.title.localeCompare(y.title); });
      for (var gi = 0; gi < all.length; gi += 6) row(pg, all.slice(gi, gi + 6).map(function (g) { var t = gameTile(g); t.insertAdjacentHTML("beforeend", '<span class="badge">' + esc(GLYPH[g.platform] || g.platform) + "</span>"); return t; }));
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
      row(pg, ["steam", "heroic", "lutris"].map(function (k) { return appTile(k); }).concat([tile({ title: "Xbox One", sub: "No working emulator exists", grad: "g-sys", glyph: "—", desc: "There is no usable Xbox One emulator yet, so @BRAND@ does not offer one.", act: function () { toast("No usable Xbox One emulator exists yet."); } })]));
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
        item("Controllers", esc(S.pads || "None connected"), function () { call("controllers").then(function (c) { toast(c.connected.length ? c.connected.map(function (x) { return x.name; }).join(", ") : "No controllers connected"); }); }),
        item("About", "@BRAND@ @VERSION@ · built on VesperOS NEXT · VesperCore", function () { toast("@BRAND@ @VERSION@ — built on VesperOS NEXT (Ubuntu 26.04) with VesperCore services"); }),
        item("Desktop mode", "Switch to the GNOME desktop", function () { sfx("select"); showLaunch("Desktop mode", "Switching to the VesperOS desktop…"); call("desktop_mode").catch(function (e) { closeOverlay(true); toast(e.message); }); })
      ];
      items.forEach(function (i) { l.appendChild(i); rows.push([i]); });
    }
    Array.prototype.forEach.call(document.querySelectorAll(".page"), function (p) { p.className = "page" + (p === pg ? " on" : (+Object.keys(page).find(function (k) { return page[k] === p; }) < n ? " left" : "")); });
    fr = Math.min(fr, rows.length - 1); if (fr < 0) fr = 0; fc = Math.min(fc, rows[fr] ? rows[fr].length - 1 : 0);
    paint();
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
        var pgEl = rowEl.closest(".page");
        if (pgEl) { var top = rowEl.offsetTop, h = pgEl.clientHeight; pgEl.scrollTo({ top: top + rowEl.offsetHeight > h ? top - h * 0.3 : 0, behavior: "smooth" }); }
        var ht = document.getElementById("ht"), hd = document.getElementById("hd");
        if (ht && cur._o && cur._o.desc && tab !== 1) { ht.textContent = cur._o.title; hd.textContent = cur._o.desc; }
      }
    }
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
    else if (b === "b") { if (overlay) closeOverlay(); else if (tab) goTab(0); else sfx("back"); }
    else if (b === "lb") { if (!overlay) goTab(tab - 1); } else if (b === "rb") { if (!overlay) goTab(tab + 1); }
    else if (b === "home") { if (overlay) closeOverlay(true); goTab(0); }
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
    if (kind === "install") { var ip = document.getElementById("instprog"); if (ip) ip.textContent = p.text; if (p.done) { sfx(p.ok ? "notify" : "back"); toast(p.ok ? "Installed" : p.text); refreshEmus(); } }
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
  }, function () { S = { settings: { theme: "pop", music: true, musicVolume: .5, sfx: true, sfxVolume: .8, track: "lobby" } }; build(); });
  return { reply: reply, event: event, input: input, state: function () { return { tab: TABS[tab], row: fr, col: fc, overlay: !!overlay, games: lib.length }; } };
})();
