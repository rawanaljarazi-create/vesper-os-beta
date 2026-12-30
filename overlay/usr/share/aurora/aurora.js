/* Aurora portal console home. Talks to the same vesper-console bridge as Comet. */
"use strict";
var aurora = (function () {
  var pending = {}, nid = 1, S = {}, lib = [], emus = {};
  var home = "2d", focus = { row: 0, col: 0 }, rows = [];
  var scene = null, fpsOn = false, launching = false;
  var shot = (location.search.match(/[?&]shot=([^&]+)/) || [])[1] || "";

  function call(op, args) {
    return new Promise(function (res, rej) {
      if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.vc) {
        return mock(op, args).then(res, rej);
      }
      var id = nid++; pending[id] = [res, rej];
      try { window.webkit.messageHandlers.vc.postMessage(JSON.stringify({ id: id, op: op, args: args || {} })); }
      catch (e) { delete pending[id]; rej(e); }
    });
  }
  function reply(id, txt) {
    var p = pending[id]; if (!p) return; delete pending[id];
    var r = JSON.parse(txt); r.ok ? p[0](r.result) : p[1](new Error(r.error));
  }
  function mock(op) {
    if (op === "hello") return Promise.resolve(window.AURORA_HELLO || {
      user: "Player", version: "1.0.0-alpha1", channel: "aurora",
      aurora: { home: "2d", tier: "high", fps: false, assets: true, three: "three.min.js", scene: "scene.js" },
      settings: {}
    });
    if (op === "library") return Promise.resolve(window.AURORA_LIB || []);
    if (op === "emulators") return Promise.resolve({});
    if (op === "painted" || op === "sfx" || op === "set" || op === "aurora_set") return Promise.resolve(true);
    if (op === "launch") return Promise.resolve({ pid: 0 });
    return Promise.resolve(true);
  }
  function sfx(n) { call("sfx", { name: n }).catch(function () {}); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function toast(t) {
    var e = document.getElementById("toast"); e.textContent = t; e.className = "";
    clearTimeout(toast.t); toast.t = setTimeout(function () { e.className = "hidden"; }, 2800);
  }
  function $(id) { return document.getElementById(id); }

  function webgl2() {
    try { return !!document.createElement("canvas").getContext("webgl2"); } catch (e) { return false; }
  }
  function assetsReady() { return !!(S.aurora && S.aurora.assets); }
  function forcedTier() { return (S.aurora && S.aurora.tier) || "auto"; }

  function pickTier() {
    var force = forcedTier();
    if (force === "2d" || force === "low" || force === "high") return force;
    if (!webgl2() || !assetsReady()) return "2d";
    var gl = document.createElement("canvas").getContext("webgl2");
    var dbg = gl && gl.getExtension("WEBGL_debug_renderer_info");
    var rend = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : "";
    if (/swiftshader|llvmpipe|softpipe|software/i.test(rend)) return "low";
    if (/vega\s*3|radeon.*vega|uhd graphics|hd graphics/i.test(rend)) return "low";
    return "high";
  }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = function () { rej(new Error("missing " + src)); };
      document.head.appendChild(s);
    });
  }

  function ensure3d() {
    if (window.AuroraScene && window.THREE) return Promise.resolve();
    var a = S.aurora || {};
    var base = a.base || "";
    return loadScript(base + (a.three || "three.min.js")).then(function () {
      return loadScript(base + (a.scene || "scene.js"));
    });
  }

  function setHome(mode, persist) {
    var want = mode === "3d" ? "3d" : "2d";
    if (want === "3d") {
      var tier = pickTier();
      if (tier === "2d" || !webgl2()) {
        toast(!webgl2() ? "WebGL2 is not available, staying on the 2D home." : "3D assets are not installed yet.");
        want = "2d";
      }
    }
    home = want;
    document.body.className = "home-" + home + (shot ? " shot" : "");
    $("mode2d").classList.toggle("on", home === "2d");
    $("mode3d").classList.toggle("on", home === "3d");
    $("home2d").classList.toggle("hidden", home !== "2d");
    $("hud3d").classList.toggle("hidden", home !== "3d");
    $("space").classList.toggle("hidden", home !== "3d");
    $("veil").style.opacity = home === "3d" ? "0" : "1";
    if (persist) call("aurora_set", { home: home }).catch(function () {});
    if (home === "3d") start3d();
    else stop3d();
    paint();
  }

  function start3d() {
    var tier = pickTier();
    if (tier === "2d") return setHome("2d");
    ensure3d().then(function () {
      stop3d();
      scene = new AuroraScene($("space"), {
        tier: tier === "high" ? "high" : "low",
        onHover: function (g) {
          $("lookTitle").textContent = g ? g.title : (lib.length ? "Look at a cover" : "Add your games");
          $("lookSub").textContent = g ? (g.platformLabel + " · A or click opens the portal") :
            (lib.length ? "WASD walk · mouse or right stick look · A or click opens the portal" :
              "Copy your own dumps to ~/Games. The shelf stays empty until a real game is installed.");
        },
        onSelect: function (g, i) { openPortal(g, i); },
        onDiveDone: function (g) { launchGame(g); }
      });
      scene.setGames(lib);
      if (shot === "portal" && lib.length) scene.freezeDive(0, 0.5);
      if (shot === "fps" || fpsOn) showFps(true);
    }).catch(function (e) {
      toast("Could not start the 3D space: " + e.message);
      setHome("2d");
    });
  }
  function stop3d() {
    if (scene) { scene.dispose(); scene = null; }
  }

  function showFps(on) {
    fpsOn = !!on;
    $("fps").classList.toggle("hidden", !fpsOn);
    if (fpsOn) tickFps();
  }
  var fpsLast = performance.now(), fpsFrames = 0;
  function tickFps() {
    if (!fpsOn) return;
    fpsFrames++;
    var now = performance.now();
    var elapsed = now - fpsLast;
    if (elapsed >= 250) {
      var fps = fpsFrames * 1000 / elapsed;
      var tier = home === "3d" ? pickTier() : "2d";
      var extra = scene && scene.fps.ms ? ("\n" + scene.fps.ms.toFixed(1) + " ms") : "";
      $("fps").textContent = Math.max(1, fps).toFixed(0) + " FPS\n" + tier.toUpperCase() + extra;
      fpsFrames = 0; fpsLast = now;
    }
    requestAnimationFrame(tickFps);
  }

  function coverCard(g, i) {
    var d = document.createElement("div");
    d.className = "card"; d.dataset.i = i;
    if (g.cover) d.innerHTML = '<img alt="" src="' + esc(g.cover) + '"><div class="lbl">' + esc(g.title) + "</div>";
    else d.innerHTML = '<div class="ph">' + esc(g.title) + '</div><div class="lbl">' + esc(g.platformLabel) + "</div>";
    d._o = { act: function () { openPortal(g, i); } };
    return d;
  }
  function appCard(title, sub, act) {
    var d = document.createElement("div");
    d.className = "app"; d.innerHTML = "<b>" + esc(title) + "</b><span>" + esc(sub) + "</span>";
    d._o = { act: act }; return d;
  }
  function item(label, value, act) {
    var d = document.createElement("div");
    d.className = "item"; d.innerHTML = "<span>" + esc(label) + '</span><span class="v">' + (value || "") + "</span>";
    d._o = { act: act }; return d;
  }

  function build() {
    $("hello").textContent = "Welcome" + (S.user ? ", " + S.user : "");
    $("ver").textContent = S.version ? " " + S.version : "";
    var empty = !lib.length;
    $("empty").classList.toggle("hidden", !empty);
    $("shelfWrap").classList.toggle("hidden", empty);
    var shelf = $("shelf"); shelf.innerHTML = "";
    lib.forEach(function (g, i) { shelf.appendChild(coverCard(g, i)); });
    var apps = $("apps"); apps.innerHTML = "";
    [["Steam", "Big Picture", "steam"], ["RetroArch", "Retro consoles", "retroarch"],
     ["YouTube", "TV interface", "youtube"], ["Desktop", "GNOME", "desktop"]].forEach(function (a) {
      apps.appendChild(appCard(a[0], a[1], function () {
        if (a[2] === "desktop") return call("desktop_mode");
        if (a[2] === "youtube") return call("media", { app: "youtube" });
        call("launch", { app: a[2] }).catch(function (e) { toast(e.message); });
      }));
    });
    var st = $("settings"); st.innerHTML = "";
    var tier = pickTier();
    [
      item("Home mode", home === "3d" ? "3D space" : "2D menu", function () { setHome(home === "3d" ? "2d" : "3d", true); }),
      item("Quality", (forcedTier() === "auto" ? "Auto · " : "Forced · ") + tier, function () {
        var order = ["auto", "low", "high", "2d"];
        var nx = order[(order.indexOf(forcedTier()) + 1) % order.length];
        call("aurora_set", { tier: nx }).then(function (a) { S.aurora = a; if (home === "3d") start3d(); build(); });
      }),
      item("FPS overlay", fpsOn ? "On" : "Off", function () { showFps(!fpsOn); call("aurora_set", { fps: fpsOn }); build(); }),
      item("3D assets", assetsReady() ? "Installed" : "Not installed", function () {
        call("aurora_assets").then(function (r) { toast(r.text || "3D assets ready"); return call("hello"); }).then(function (h) { S = h; build(); }, function (e) { toast(e.message); });
      }),
      item("Check for updates", "Aurora " + (S.version || ""), function () {
        call("update_check").then(function (r) { toast(r.newer ? ("Aurora " + r.latest + " is available") : "Aurora is up to date"); }, function (e) { toast(e.message); });
      }),
      item("Back to Comet", "Leave Aurora, keep Comet as the default channel", function () {
        call("aurora_leave").catch(function (e) { toast(e.message); });
      })
    ].forEach(function (n) { st.appendChild(n); });
    collectRows();
    paint();
    if (scene) scene.setGames(lib);
  }

  function collectRows() {
    rows = [];
    rows.push([$("mode2d"), $("mode3d")]);
    if (lib.length) rows.push(Array.prototype.slice.call($("shelf").children));
    rows.push(Array.prototype.slice.call($("apps").children));
    Array.prototype.forEach.call($("settings").children, function (n) { rows.push([n]); });
    $("mode2d")._o = { act: function () { setHome("2d", true); } };
    $("mode3d")._o = { act: function () { setHome("3d", true); } };
  }

  function paint() {
    Array.prototype.forEach.call(document.querySelectorAll(".focus"), function (e) { e.classList.remove("focus"); });
    if (home === "3d") return;
    var r = rows[focus.row]; if (!r) return;
    var cur = r[focus.col];
    if (cur) {
      cur.classList.add("focus");
      if (cur.scrollIntoView) cur.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    }
  }

  function move(dr, dc) {
    if (home === "3d") return;
    if (!rows.length) return;
    focus.row = Math.max(0, Math.min(rows.length - 1, focus.row + dr));
    var r = rows[focus.row];
    focus.col = Math.max(0, Math.min(r.length - 1, focus.col + dc));
    sfx("move"); paint();
  }
  function activate() {
    if (home === "3d") {
      if (scene && scene.hover >= 0) scene.select(scene.hover);
      return;
    }
    var r = rows[focus.row], cur = r && r[focus.col];
    if (cur && cur._o && cur._o.act) { sfx("select"); cur._o.act(); }
  }

  function openPortal(g, i) {
    if (launching) return;
    if (home !== "3d" && pickTier() !== "2d" && webgl2() && assetsReady()) {
      setHome("3d");
      setTimeout(function () { if (scene) { scene.dive(i); launching = true; } else launchGame(g); }, 400);
      return;
    }
    if (home === "3d" && scene) { launching = true; scene.dive(i); return; }
    launchGame(g);
  }

  function launchGame(g) {
    launching = true;
    sfx("launch");
    var ov = $("overlay"); ov.className = "";
    ov.innerHTML = '<div class="sheet"><h1>' + esc(g.title) + "</h1><p>Opening the installed game… Home or Esc returns to Aurora.</p></div>";
    call("launch", { id: g.id }).then(function (r) {
      if (r && r.needs) { launching = false; ov.className = "hidden"; toast("Install " + r.needs + " from Comet Get Apps first."); return; }
      setTimeout(function () { ov.className = "hidden"; }, 2500);
    }, function (e) { launching = false; ov.className = "hidden"; toast(e.message); });
  }

  function goHome() {
    launching = false;
    $("overlay").className = "hidden";
    if (document.pointerLockElement) document.exitPointerLock();
    if (home === "3d" && scene && scene.diving) { scene.diving = null; scene.portal.visible = false; }
  }

  function input(b) {
    if (b === "home" || b === "b") { goHome(); if (b === "home" && home === "3d") setHome("2d", true); return; }
    if (b === "y") { setHome(home === "3d" ? "2d" : "3d", true); return; }
    if (home === "3d") {
      if (b === "a" || b === "start") activate();
      return;
    }
    if (b === "up") move(-1, 0); else if (b === "down") move(1, 0);
    else if (b === "left") move(0, -1); else if (b === "right") move(0, 1);
    else if (b === "a" || b === "start") activate();
  }

  function event(kind, p) {
    if (kind === "button") return input(p);
    if (kind === "axis" && scene) scene.setAxes(p);
    if (kind === "pad") {
      var c = $("pad");
      if (p.event === "connected") { c.textContent = p.name; c.className = "chip ok"; }
      else { c.textContent = "No controller"; c.className = "chip"; }
    }
    if (kind === "cover") {
      lib.forEach(function (g) { if (g.id === p.id) g.cover = p.url; });
      build();
    }
    if (kind === "exited") { launching = false; goHome(); toast("Returned to Aurora"); call("library").then(function (l) { lib = l; build(); }); }
  }

  function clock() {
    $("clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  setInterval(clock, 10000); clock();

  document.addEventListener("keydown", function (e) {
    if (home === "3d" && /^(KeyW|KeyA|KeyS|KeyD)$/.test(e.code)) return;
    var m = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "a", Escape: "b", Backspace: "b", Home: "home", y: "y", Y: "y" };
    if (m[e.key]) { e.preventDefault(); input(m[e.key]); }
  });

  call("hello").then(function (h) {
    S = h;
    fpsOn = !!(h.aurora && h.aurora.fps) || shot === "fps";
    return call("library").then(function (l) { lib = l || []; });
  }).then(function () {
    build();
    var start = (S.aurora && S.aurora.home) || "2d";
    if (shot === "2d") start = "2d";
    if (shot === "3d-low" || shot === "3d-high" || shot === "portal" || shot === "fps") start = "3d";
    if (shot === "3d-low") { S.aurora = S.aurora || {}; S.aurora.tier = "low"; }
    if (shot === "3d-high") { S.aurora = S.aurora || {}; S.aurora.tier = "high"; }
    setHome(start, false);
    if (fpsOn) showFps(true);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { call("painted").catch(function () {}); });
    });
  }, function () {
    S = { user: "", aurora: { assets: false, tier: "auto" } };
    build();
    requestAnimationFrame(function () { call("painted").catch(function () {}); });
  });

  return { reply: reply, event: event, input: input };
})();
window.vc = aurora;
