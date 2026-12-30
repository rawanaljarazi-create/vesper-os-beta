/* Aurora 3D space: physical game cases, thick refractive glass, PBR lighting.
   Also builds the same models for 2D-home icon renders. THREE is the vendored global. */
(function (root) {
  "use strict";

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function roundedRectShape(w, h, r) {
    var s = new THREE.Shape();
    var x = -w / 2, y = -h / 2;
    r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001);
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  function beveledBox(w, h, d, r, segs) {
    var geo = new THREE.ExtrudeGeometry(roundedRectShape(w, h, r), {
      depth: Math.max(0.012, d - 2 * r),
      bevelEnabled: true,
      bevelThickness: r,
      bevelSize: r * 0.92,
      bevelSegments: segs,
      curveSegments: segs
    });
    geo.translate(0, 0, -(d - 2 * r) / 2);
    geo.computeVertexNormals();
    return geo;
  }

  function makeHdrEnv(renderer, high) {
    var w = high ? 512 : 128, h = high ? 256 : 64;
    var data = new Float32Array(w * h * 4);
    for (var y = 0; y < h; y++) {
      var v = y / (h - 1);
      for (var x = 0; x < w; x++) {
        var u = x / (w - 1);
        var i = (y * w + x) * 4;
        var sky = 0.82 + (1 - v) * 0.16;
        data[i] = sky;
        data[i + 1] = sky + 0.01;
        data[i + 2] = Math.min(1.05, sky + 0.03);
        data[i + 3] = 1;
        var sun = Math.exp(-((u - 0.7) * (u - 0.7) * 70 + (v - 0.2) * (v - 0.2) * 110));
        data[i] += sun * 2.4; data[i + 1] += sun * 2.35; data[i + 2] += sun * 2.2;
        var fill = Math.exp(-((u - 0.24) * (u - 0.24) * 28 + (v - 0.36) * (v - 0.36) * 36));
        data[i] += fill * 0.35; data[i + 1] += fill * 0.38; data[i + 2] += fill * 0.45;
        var floor = Math.max(0, v - 0.62) * 0.18;
        data[i] -= floor; data[i + 1] -= floor; data[i + 2] -= floor * 0.9;
      }
    }
    var tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.needsUpdate = true;
    tex.colorSpace = THREE.LinearSRGBColorSpace;
    var pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    var env = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose();
    tex.dispose();
    return env;
  }

  function canvasTex(c, high) {
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = high ? 8 : 1;
    tex.needsUpdate = true;
    return tex;
  }

  function paintCover(game, high) {
    var c = document.createElement("canvas");
    c.width = high ? 512 : 256; c.height = high ? 768 : 384;
    var g = c.getContext("2d");
    var tex = canvasTex(c, high);
    function fallback() {
      var pal = [["#3d4fd6", "#1aa89a"], ["#d45454", "#e09a3a"], ["#6a4ad4", "#d45a9a"], ["#2a6ad6", "#2ab4d4"]];
      var p = pal[(game.title || "").length % pal.length];
      var grd = g.createLinearGradient(0, 0, c.width, c.height);
      grd.addColorStop(0, p[0]); grd.addColorStop(1, p[1]);
      g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = "rgba(255,255,255,.92)";
      g.font = "700 " + Math.round(c.width * 0.09) + "px Inter, sans-serif";
      wrap(g, game.title || "Game", c.width * 0.1, c.height * 0.72, c.width * 0.8, c.width * 0.11);
      tex.needsUpdate = true;
    }
    function wrap(ctx, text, x, y, max, lh) {
      var words = String(text).split(/\s+/), line = "", yy = y;
      words.forEach(function (w) {
        var t = line ? line + " " + w : w;
        if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, yy); line = w; yy += lh; }
        else line = t;
      });
      if (line) ctx.fillText(line, x, yy);
    }
    fallback();
    if (game.cover) {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = function () {
        g.fillStyle = "#0b1020"; g.fillRect(0, 0, c.width, c.height);
        var s = Math.max(c.width / im.width, c.height / im.height);
        var w = im.width * s, h = im.height * s;
        g.drawImage(im, (c.width - w) / 2, (c.height - h) / 2, w, h);
        tex.needsUpdate = true;
      };
      im.src = game.cover;
    }
    return tex;
  }

  function paintSpine(game, high) {
    var c = document.createElement("canvas");
    c.width = high ? 96 : 48; c.height = high ? 768 : 384;
    var g = c.getContext("2d");
    g.fillStyle = "#12182a"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#d7e4ff";
    g.save();
    g.translate(c.width * 0.62, c.height * 0.08);
    g.rotate(Math.PI / 2);
    g.font = "700 " + Math.round(c.width * 0.42) + "px Inter, sans-serif";
    g.fillText(String(game.title || "Game").slice(0, 28), 0, 0);
    g.restore();
    g.fillStyle = "rgba(180,210,255,.35)";
    g.fillRect(0, 0, 4, c.height);
    return canvasTex(c, high);
  }

  function paintBack(game, high) {
    var c = document.createElement("canvas");
    c.width = high ? 512 : 256; c.height = high ? 768 : 384;
    var g = c.getContext("2d");
    g.fillStyle = "#161c2c"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#8ea0c8";
    g.font = "600 " + Math.round(c.width * 0.07) + "px Inter, sans-serif";
    g.fillText(game.platformLabel || "Game", c.width * 0.1, c.height * 0.18);
    g.fillStyle = "#d5def2";
    g.font = "700 " + Math.round(c.width * 0.08) + "px Inter, sans-serif";
    g.fillText(String(game.title || "").slice(0, 22), c.width * 0.1, c.height * 0.28);
    return canvasTex(c, high);
  }

  function plasticMat(env, high, color) {
    return new THREE.MeshPhysicalMaterial({
      color: color || 0xdde6f5,
      metalness: 0.04,
      roughness: high ? 0.12 : 0.22,
      clearcoat: 1,
      clearcoatRoughness: high ? 0.06 : 0.16,
      envMap: env,
      envMapIntensity: high ? 1.25 : 0.85,
      reflectivity: 0.55
    });
  }

  function glassMat(env, high, frosted) {
    if (high) {
      return new THREE.MeshPhysicalMaterial({
        color: 0xe7f4ff,
        metalness: 0,
        roughness: frosted ? 0.38 : 0.05,
        transmission: frosted ? 0.7 : 0.94,
        thickness: frosted ? 0.6 : 0.95,
        ior: 1.52,
        attenuationColor: new THREE.Color(0xcfe9ff),
        attenuationDistance: frosted ? 1.2 : 1.8,
        transparent: true,
        envMap: env,
        envMapIntensity: 1.35,
        clearcoat: frosted ? 0.35 : 1,
        clearcoatRoughness: frosted ? 0.4 : 0.05,
        side: THREE.DoubleSide
      });
    }
    return new THREE.MeshPhysicalMaterial({
      color: 0xd4e8f8,
      metalness: 0.02,
      roughness: frosted ? 0.42 : 0.14,
      transmission: 0.42,
      thickness: 0.34,
      ior: 1.45,
      attenuationColor: new THREE.Color(0x8eb8dc),
      attenuationDistance: 1.3,
      transparent: true,
      opacity: 0.78,
      envMap: env,
      envMapIntensity: 0.8,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
      side: THREE.DoubleSide
    });
  }

  function makeGameCase(game, high, env) {
    var segs = high ? 5 : 2;
    var w = 1.02, h = 1.52, d = high ? 0.17 : 0.13;
    var group = new THREE.Group();
    var body = new THREE.Mesh(beveledBox(w, h, d, high ? 0.035 : 0.022, segs), plasticMat(env, high, 0xcfd8ea));
    body.castShadow = high;
    body.receiveShadow = high;
    group.add(body);

    var front = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.9, h * 0.9),
      new THREE.MeshPhysicalMaterial({
        map: paintCover(game, high),
        roughness: high ? 0.28 : 0.4,
        metalness: 0.02,
        clearcoat: high ? 0.7 : 0.25,
        clearcoatRoughness: 0.18,
        envMap: env,
        envMapIntensity: 0.55
      })
    );
    front.position.z = d / 2 + 0.002;
    group.add(front);

    var spine = new THREE.Mesh(
      new THREE.PlaneGeometry(d * 0.82, h * 0.9),
      new THREE.MeshPhysicalMaterial({ map: paintSpine(game, high), roughness: 0.3, metalness: 0.04, envMap: env })
    );
    spine.rotation.y = -Math.PI / 2;
    spine.position.x = -w / 2 - 0.001;
    group.add(spine);

    var back = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.9, h * 0.9),
      new THREE.MeshPhysicalMaterial({ map: paintBack(game, high), roughness: 0.38, metalness: 0.03, envMap: env })
    );
    back.rotation.y = Math.PI;
    back.position.z = -d / 2 - 0.002;
    group.add(back);

    if (high) {
      var rim = new THREE.Mesh(
        beveledBox(w + 0.02, h + 0.02, d + 0.012, 0.038, 3),
        new THREE.MeshPhysicalMaterial({
          color: 0xf4fbff, metalness: 0, roughness: 0.08, transmission: 0.55, thickness: 0.12,
          ior: 1.5, attenuationColor: new THREE.Color(0xa9d0ee), attenuationDistance: 0.9,
          transparent: true, envMap: env, clearcoat: 1, clearcoatRoughness: 0.06
        })
      );
      group.add(rim);
    }
    group.userData.kind = "case";
    return group;
  }

  function makeAppModel(kind, high, env) {
    var g = new THREE.Group();
    var segs = high ? 6 : 2;
    var pad = new THREE.Mesh(
      beveledBox(1.15, 1.15, 0.28, 0.28, segs),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.18, metalness: 0, clearcoat: high ? 1 : 0.6,
        clearcoatRoughness: 0.06, envMap: env, envMapIntensity: 0.7
      })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = -0.42;
    g.add(pad);
    var metal = new THREE.MeshPhysicalMaterial({
      color: 0xe8eef8, metalness: 0.72, roughness: high ? 0.18 : 0.32,
      clearcoat: 0.6, envMap: env, envMapIntensity: 1.1
    });
    var dark = plasticMat(env, high, 0x1a2236);
    var accent = new THREE.MeshPhysicalMaterial({
      color: 0x2f9bff, metalness: 0.05, roughness: 0.18, clearcoat: 1, envMap: env
    });
    if (kind === "steam") {
      g.add(new THREE.Mesh(beveledBox(0.9, 0.9, 0.22, 0.12, segs), dark));
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.055, high ? 16 : 8, high ? 28 : 14), metal);
      ring.position.z = 0.14; g.add(ring);
      var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 16), accent);
      hub.rotation.x = Math.PI / 2; hub.position.z = 0.14; g.add(hub);
    } else if (kind === "retroarch") {
      g.add(new THREE.Mesh(beveledBox(0.78, 1.05, 0.2, 0.06, segs), plasticMat(env, high, 0x2a3348)));
      var label = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.38, 0.02), accent);
      label.position.set(0, 0.18, 0.11); g.add(label);
      var ridge = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.22), metal);
      ridge.position.y = -0.42; g.add(ridge);
    } else if (kind === "youtube") {
      g.add(new THREE.Mesh(beveledBox(1.05, 0.72, 0.18, 0.1, segs), plasticMat(env, high, 0xc43b3b)));
      var play = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 3), metal);
      play.rotation.z = -Math.PI / 2; play.position.z = 0.14; g.add(play);
    } else if (kind === "desktop") {
      var screen = new THREE.Mesh(beveledBox(1.05, 0.7, 0.08, 0.04, segs), dark);
      screen.position.y = 0.16; g.add(screen);
      var panel = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.54), accent);
      panel.position.set(0, 0.16, 0.05); g.add(panel);
      var stand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.28, 12), metal);
      stand.position.y = -0.28; g.add(stand);
      var base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 20), metal);
      base.position.y = -0.42; g.add(base);
    } else if (kind === "settings") {
      var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.72, 12), metal);
      handle.rotation.z = 0.7; g.add(handle);
      var jaw = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.055, 10, 18, Math.PI * 1.35), metal);
      jaw.position.set(0.22, 0.28, 0); jaw.rotation.z = -0.4; g.add(jaw);
      var jaw2 = jaw.clone(); jaw2.position.set(-0.22, -0.28, 0); jaw2.rotation.z = 2.7; g.add(jaw2);
    } else if (kind === "globe") {
      var earth = new THREE.Mesh(new THREE.SphereGeometry(0.38, high ? 24 : 12, high ? 16 : 10),
        new THREE.MeshPhysicalMaterial({ color: 0x4f8fd6, roughness: 0.28, metalness: 0.05, clearcoat: 0.8, envMap: env }));
      g.add(earth);
      var band = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.018, 8, 28), metal);
      band.rotation.x = 1.2; g.add(band);
    } else if (kind === "notes") {
      g.add(new THREE.Mesh(beveledBox(0.78, 0.7, 0.16, 0.18, segs), plasticMat(env, high, 0x5ccf6a)));
      var line1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.02), accent);
      line1.position.set(0, 0.18, 0.07); g.add(line1);
      var line2 = line1.clone(); line2.position.y = 0.04; g.add(line2);
      var line3 = line1.clone(); line3.position.y = -0.1; line3.scale.x = 0.7; g.add(line3);
    } else if (kind === "library") {
      for (var ci = 0; ci < 3; ci++) {
        var bk = new THREE.Mesh(beveledBox(0.22, 0.7, 0.5, 0.03, segs), plasticMat(env, high, ci === 1 ? 0x5b7fd6 : 0xdfe6f2));
        bk.position.set(-0.26 + ci * 0.26, 0, 0); g.add(bk);
      }
    } else if (kind === "comet") {
      var orb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 14),
        new THREE.MeshPhysicalMaterial({ color: 0xffd27a, roughness: 0.2, metalness: 0.1, clearcoat: 1, envMap: env }));
      g.add(orb);
      var tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 12),
        new THREE.MeshPhysicalMaterial({ color: 0x8eb6ff, roughness: 0.25, transparent: true, opacity: 0.85, envMap: env }));
      tail.rotation.z = 0.9; tail.position.set(-0.28, -0.18, 0); g.add(tail);
    } else if (kind === "space") {
      g.add(new THREE.Mesh(beveledBox(0.86, 0.86, 0.16, 0.16, segs), plasticMat(env, high, 0xeaf2fb)));
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 10, 24), accent);
      ring.position.z = 0.12; g.add(ring);
    } else {
      g.add(new THREE.Mesh(beveledBox(0.8, 0.8, 0.2, 0.1, segs), dark));
    }
    g.traverse(function (o) { if (o.isMesh) { o.castShadow = high; o.receiveShadow = high; } });
    return g;
  }

  function AuroraIcons(high) {
    this.high = !!high;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.high, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
    this.camera.position.set(0.35, 0.22, 2.35);
    this.camera.lookAt(0, 0, 0);
    this.env = makeHdrEnv(this.renderer, this.high);
    this.scene.environment = this.env;
    this.renderer.setClearColor(0xf7f8fb, 0);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe8edf4, 1.05));
    var key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(2.2, 3.2, 2.4);
    this.scene.add(key);
    this.scene.add(new THREE.PointLight(0x88aaff, 6, 10, 2));
  }
  AuroraIcons.prototype.render = function (canvas, object) {
    var w = canvas.width = Math.max(64, canvas.clientWidth * 2 || 256);
    var h = canvas.height = Math.max(64, canvas.clientHeight * 2 || 384);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    while (this.scene.children.length > 3) this.scene.remove(this.scene.children[this.scene.children.length - 1]);
    this.scene.add(object);
    this.renderer.render(this.scene, this.camera);
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.renderer.domElement, 0, 0, canvas.width, canvas.height);
    this.scene.remove(object);
  };
  AuroraIcons.prototype.dispose = function () { this.renderer.dispose(); };

  function AuroraScene(canvas, opts) {
    this.canvas = canvas;
    this.opts = opts || {};
    this.high = this.opts.tier === "high";
    this.shot = this.opts.shot || "";
    this.games = [];
    this.covers = [];
    this.keys = {};
    this.look = { yaw: 0, pitch: 0 };
    this.pos = new THREE.Vector3(0, 1.62, 5.2);
    this.axes = { lx: 0, ly: 0, rx: 0, ry: 0 };
    this.locked = false;
    this.diving = null;
    this.hover = -1;
    this.clock = new THREE.Clock();
    this.fps = { frames: 0, t: 0, value: 0, ms: 0 };
    this.onHover = this.opts.onHover || function () {};
    this.onSelect = this.opts.onSelect || function () {};
    this.onDiveDone = this.opts.onDiveDone || function () {};
    this._init();
  }

  AuroraScene.prototype._init = function () {
    var high = this.high;
    var renderer = this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: high, alpha: false, powerPreference: high ? "high-performance" : "low-power"
    });
    renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio || 1, 1.5) : 1);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.setClearColor(0xf4f7fa, 1);
    if ("useLegacyLights" in renderer) renderer.useLegacyLights = false;
    renderer.shadowMap.enabled = high;
    renderer.shadowMap.type = high ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;

    var scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f7fa);
    scene.fog = new THREE.Fog(0xf4f7fa, 14, 32);

    var env = this.env = makeHdrEnv(renderer, high);
    scene.environment = env;

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.06, 80);
    this.camera.position.copy(this.pos);

    scene.add(new THREE.HemisphereLight(0xffffff, 0xd9e2ea, 0.85));
    scene.add(new THREE.AmbientLight(0xfff6ea, 0.22));
    var key = this.key = new THREE.DirectionalLight(0xfff8f0, high ? 1.85 : 1.35);
    key.position.set(3, 7, 4);
    if (high) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.radius = 4;
      key.shadow.camera.near = 1; key.shadow.camera.far = 26;
      key.shadow.camera.left = -10; key.shadow.camera.right = 10;
      key.shadow.camera.top = 10; key.shadow.camera.bottom = -10;
      key.shadow.bias = -0.0003;
      key.shadow.radius = 3.5;
      key.shadow.blurSamples = 12;
    }
    scene.add(key);
    var fill = new THREE.PointLight(0xffffff, high ? 8 : 5, 22, 2);
    fill.position.set(-3.2, 3.1, 2.2);
    scene.add(fill);
    var rim = new THREE.PointLight(0xf3f7ff, high ? 5 : 2.5, 16, 2);
    rim.position.set(2.4, 2.2, -1.5);
    scene.add(rim);

    this._buildFloor(env, high);
    this._buildRoom(env, high);

    this.shelf = new THREE.Group();
    scene.add(this.shelf);
    // v2 friend avatars will stand on these plaza slots. v1 leaves the floor empty.
    this.avatarSlots = [];
    for (var si = 0; si < 12; si++) {
      var ang = (si / 12) * Math.PI * 2;
      this.avatarSlots.push({ x: Math.cos(ang) * 2.4, z: 1.6 + Math.sin(ang) * 1.3, occupied: false });
    }
    this.apps3d = new THREE.Group();
    scene.add(this.apps3d);

    this.portal = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.05, high ? 16 : 10, high ? 48 : 24),
      new THREE.MeshPhysicalMaterial({
        color: 0xbfe9ff, emissive: 0x4aa7ff, emissiveIntensity: 1.2,
        metalness: 0.25, roughness: 0.12, clearcoat: 1, envMap: env
      })
    );
    this.portal.visible = false;
    scene.add(this.portal);
    this.portalDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.66, high ? 40 : 20),
      new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0, side: THREE.DoubleSide })
    );
    this.portal.add(this.portalDisc);

    this.ray = new THREE.Raycaster();
    this._bind();
    this._resize = this.resize.bind(this);
    window.addEventListener("resize", this._resize);
    this._applyShotCam();
    this.running = true;
    this._loop();
  };

  AuroraScene.prototype._buildFloor = function (env, high) {
    var floorMat = high
      ? new THREE.MeshPhysicalMaterial({
          color: 0xffffff, metalness: 0.04, roughness: 0.22, envMap: env, envMapIntensity: 0.7,
          clearcoat: 0.6, clearcoatRoughness: 0.18
        })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.02, roughness: 0.38, envMap: env });
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(18, high ? 72 : 28), floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = high;
    this.scene.add(this.floor);
    if (high) {
      this.reflectRT = new THREE.WebGLRenderTarget(512, 512);
      this.reflectCam = new THREE.PerspectiveCamera();
      this.floor.material.map = this.reflectRT.texture;
      this.floor.material.roughness = 0.14;
    }
  };

  AuroraScene.prototype._buildRoom = function (env, high) {
    var segs = high ? 4 : 2;
    // Thick refractive partitions: a striped column behind each pane makes the bend visible.
    this.refractRoot = new THREE.Group();
    var pane = new THREE.Mesh(beveledBox(1.7, 2.3, high ? 0.28 : 0.16, 0.06, segs), glassMat(env, high, false));
    pane.position.set(-3.3, 1.45, 1.1);
    pane.rotation.y = 0.45;
    this.refractRoot.add(pane);
    var paneEdge = new THREE.Mesh(
      beveledBox(1.76, 2.36, high ? 0.3 : 0.18, 0.07, segs),
      new THREE.MeshPhysicalMaterial({
        color: 0xb9d7ef, metalness: 0.05, roughness: 0.12, transparent: true, opacity: 0.22,
        envMap: env, clearcoat: 1, side: THREE.BackSide
      })
    );
    paneEdge.position.copy(pane.position);
    paneEdge.rotation.copy(pane.rotation);
    this.refractRoot.add(paneEdge);
    var frost = new THREE.Mesh(beveledBox(1.5, 2.1, high ? 0.22 : 0.14, 0.06, segs), glassMat(env, high, true));
    frost.position.set(3.4, 1.4, 0.9);
    frost.rotation.y = -0.4;
    this.refractRoot.add(frost);

    var stripe = document.createElement("canvas");
    stripe.width = 256; stripe.height = 256;
    var sg = stripe.getContext("2d");
    for (var i = 0; i < 16; i++) {
      sg.fillStyle = i % 2 ? "#f2c14e" : "#2b6cff";
      sg.fillRect(i * 16, 0, 16, 256);
    }
    var stripeTex = canvasTex(stripe, high);
    var column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 2.4, high ? 24 : 12),
      new THREE.MeshPhysicalMaterial({ map: stripeTex, roughness: 0.35, metalness: 0.05, envMap: env })
    );
    column.position.set(-3.55, 1.3, 0.15);
    this.refractRoot.add(column);
    var column2 = column.clone();
    column2.position.set(3.65, 1.3, 0.05);
    this.refractRoot.add(column2);

    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(26, high ? 32 : 16, high ? 18 : 10),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff, metalness: 0, roughness: 0.85,
        transparent: true, opacity: 0.0,
        side: THREE.BackSide, envMap: env, depthWrite: false
      })
    );
    this.scene.add(dome);
    this.scene.add(this.refractRoot);
  };

  AuroraScene.prototype._aim = function (px, py, pz, tx, ty, tz) {
    this.pos.set(px, py, pz);
    var dx = tx - px, dy = ty - py, dz = tz - pz;
    this.look.yaw = Math.atan2(-dx, -dz);
    this.look.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  };

  AuroraScene.prototype._applyShotCam = function () {
    if (this.shot === "plaza" || this.shot === "3d-low" || this.shot === "3d-high") {
      this._aim(0, 2.05, 6.1, 0, 1.2, -2.2);
    } else if (this.shot === "angle") {
      this._aim(3.6, 1.7, 1.4, 1.6, 1.15, -3.6);
    } else if (this.shot === "case") {
      this._aim(2.3, 1.45, 0.4, 1.7, 1.15, -3.8);
    } else if (this.shot === "refract") {
      this._aim(-2.15, 1.42, 2.15, -3.5, 1.32, 0.2);
    }
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, "YXZ");
  };

  AuroraScene.prototype._bind = function () {
    var self = this;
    this._kd = function (e) { self.keys[e.code] = true; };
    this._ku = function (e) { self.keys[e.code] = false; };
    this._mm = function (e) {
      // Look only while the pointer is locked, or while the button is held for drag-look.
      if (!self.locked && !self.dragging) return;
      var dx = e.movementX || 0;
      var dy = e.movementY || 0;
      self.look.yaw -= dx * 0.0022;
      self.look.pitch = clamp(self.look.pitch - dy * 0.0022, -1.2, 1.2);
    };
    this._md = function (e) {
      if (e.button !== 0) return;
      if (!self.locked) {
        self.dragging = true;
        var req = self.canvas.requestPointerLock || self.canvas.webkitRequestPointerLock;
        if (req) {
          try {
            var p = req.call(self.canvas);
            if (p && p.catch) p.catch(function () { self.dragging = true; });
          } catch (err) { self.dragging = true; }
        }
      }
      if (self.hover >= 0) self.select(self.hover);
    };
    this._mu = function () { self.dragging = false; };
    this._plc = function () { self.locked = document.pointerLockElement === self.canvas; };
    window.addEventListener("keydown", this._kd);
    window.addEventListener("keyup", this._ku);
    window.addEventListener("mousemove", this._mm);
    this.canvas.addEventListener("mousedown", this._md);
    window.addEventListener("mouseup", this._mu);
    document.addEventListener("pointerlockchange", this._plc);
  };

  AuroraScene.prototype.setGames = function (games) {
    var self = this;
    this.games = games || [];
    while (this.shelf.children.length) {
      var ch = this.shelf.children.pop();
      ch.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
    }
    this.covers = [];
    var n = this.games.length;
    if (!n) return;
    var radius = 4.55;
    var spread = Math.min(0.36, 1.85 / Math.max(1, n - 1));
    this.games.forEach(function (g, i) {
      var a = (i - (n - 1) / 2) * spread;
      var cse = makeGameCase(g, self.high, self.env);
      cse.position.set(Math.sin(a) * radius, 1.18, -Math.cos(a) * radius);
      cse.lookAt(0, 1.18, 5.2);
      cse.userData = { index: i, game: g };
      cse.traverse(function (o) { o.userData = cse.userData; });
      if (self.high) {
        var blob = new THREE.Mesh(
          new THREE.CircleGeometry(0.55, 20),
          new THREE.MeshBasicMaterial({ color: 0x6b7384, transparent: true, opacity: 0.22, depthWrite: false })
        );
        blob.rotation.x = -Math.PI / 2;
        blob.position.set(cse.position.x, 0.02, cse.position.z);
        self.scene.add(blob);
      }
      self.shelf.add(cse);
      self.covers.push(cse);
    });
  };

  AuroraScene.prototype.setAxes = function (a) {
    this.axes.lx = a.lx || 0; this.axes.ly = a.ly || 0;
    this.axes.rx = a.rx || 0; this.axes.ry = a.ry || 0;
  };

  AuroraScene.prototype.resize = function () {
    var w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  };

  AuroraScene.prototype.pick = function () {
    this.ray.setFromCamera({ x: 0, y: 0 }, this.camera);
    var hits = this.ray.intersectObjects(this.shelf.children, true);
    if (!hits.length) return -1;
    var d = hits[0].object.userData;
    return d && d.index != null ? d.index : -1;
  };

  AuroraScene.prototype.select = function (i) {
    if (i < 0 || !this.games[i] || this.diving) return;
    this.onSelect(this.games[i], i);
  };

  AuroraScene.prototype.dive = function (i, freezeAt) {
    var cover = this.covers[i];
    if (!cover) return;
    var target = new THREE.Vector3();
    cover.getWorldPosition(target);
    this.portal.visible = true;
    this.portal.position.copy(target);
    this.portal.lookAt(this.camera.position);
    this.diving = {
      t: 0, dur: 0.9, freezeAt: freezeAt,
      from: this.camera.position.clone(),
      to: target.clone().add(new THREE.Vector3(0, 0.1, 0.35)),
      game: this.games[i]
    };
    this.portalDisc.material.opacity = 0.15;
  };

  AuroraScene.prototype.freezeDive = function (i, t) {
    this.dive(i, t == null ? 0.48 : t);
  };

  AuroraScene.prototype._reflect = function () {
    if (!this.high || !this.reflectRT) return;
    var cam = this.reflectCam;
    cam.fov = this.camera.fov;
    cam.aspect = this.camera.aspect;
    cam.near = this.camera.near;
    cam.far = this.camera.far;
    cam.updateProjectionMatrix();
    cam.position.copy(this.camera.position);
    cam.position.y *= -1;
    cam.rotation.set(-this.camera.rotation.x, this.camera.rotation.y, -this.camera.rotation.z, "YXZ");
    this.floor.visible = false;
    this.renderer.setRenderTarget(this.reflectRT);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    this.floor.visible = true;
  };

  AuroraScene.prototype._loop = function () {
    if (!this.running) return;
    var self = this;
    requestAnimationFrame(function () { self._loop(); });
    var dt = Math.min(0.05, this.clock.getDelta());
    this.fps.frames++; this.fps.t += dt;
    if (this.fps.t >= 0.4) {
      this.fps.value = this.fps.frames / this.fps.t;
      this.fps.ms = 1000 / Math.max(1, this.fps.value);
      this.fps.frames = 0; this.fps.t = 0;
    }

    if (this.diving) {
      var d = this.diving;
      d.t += dt;
      var u = clamp(d.freezeAt != null ? d.freezeAt : d.t / d.dur, 0, 1);
      var e = u * u * (3 - 2 * u);
      this.camera.position.lerpVectors(d.from, d.to, e);
      this.camera.fov = 60 + e * 35;
      this.camera.updateProjectionMatrix();
      this.portalDisc.material.opacity = 0.15 + e * 0.8;
      this.portal.rotation.z += dt * 1.4;
      if (d.freezeAt == null && u >= 1) {
        var game = d.game;
        this.diving = null;
        this.portal.visible = false;
        this.camera.fov = 62;
        this.camera.updateProjectionMatrix();
        this.onDiveDone(game);
      }
    } else if (!this.shot || this.shot === "3d-low" || this.shot === "3d-high" || this.shot === "fps" || this.shot === "portal") {
      var speed = 3.4;
      var f = (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) - (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0);
      var s = (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) - (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0);
      f += -this.axes.ly; s += this.axes.lx;
      this.look.yaw -= this.axes.rx * dt * 1.8;
      this.look.pitch = clamp(this.look.pitch - this.axes.ry * dt * 1.6, -1.2, 1.2);
      var cy = Math.cos(this.look.yaw), sy = Math.sin(this.look.yaw);
      this.pos.x += (-sy * f + cy * s) * speed * dt;
      this.pos.z += (-cy * f - sy * s) * speed * dt;
      var r = Math.hypot(this.pos.x, this.pos.z);
      if (r > 14) { this.pos.x *= 14 / r; this.pos.z *= 14 / r; }
      this.pos.y = 1.62;
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, "YXZ");
      var h = this.pick();
      if (h !== this.hover) {
        this.hover = h;
        this.onHover(h >= 0 ? this.games[h] : null, h);
      }
      this.covers.forEach(function (c, i) {
        var target = i === self.hover ? 1.06 : 1;
        c.scale.lerp(new THREE.Vector3(target, target, target), 0.12);
        c.position.y += ((i === self.hover ? 1.26 : 1.18) - c.position.y) * 0.12;
      });
    } else {
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, "YXZ");
    }
    this._reflect();
    this.renderer.render(this.scene, this.camera);
  };

  AuroraScene.prototype.dispose = function () {
    this.running = false;
    window.removeEventListener("resize", this._resize);
    window.removeEventListener("keydown", this._kd);
    window.removeEventListener("keyup", this._ku);
    window.removeEventListener("mousemove", this._mm);
    document.removeEventListener("pointerlockchange", this._plc);
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.reflectRT) this.reflectRT.dispose();
    this.renderer.dispose();
  };

  root.AuroraScene = AuroraScene;
  root.AuroraIcons = AuroraIcons;
  root.AuroraModels = { makeGameCase: makeGameCase, makeAppModel: makeAppModel };
})(window);
