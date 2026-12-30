/* Aurora 3D space: glassy shelf of covers, first-person walk, portal dive.
   Loaded only from the opt-in aurora-3d package. THREE is the vendored global. */
(function (root) {
  "use strict";

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function makeEnv(renderer, high) {
    var c = document.createElement("canvas");
    c.width = high ? 1024 : 256; c.height = high ? 512 : 128;
    var g = c.getContext("2d");
    var grd = g.createLinearGradient(0, 0, 0, c.height);
    grd.addColorStop(0, "#9ecbff");
    grd.addColorStop(0.35, "#3a4d88");
    grd.addColorStop(0.7, "#1a1430");
    grd.addColorStop(1, "#070910");
    g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "rgba(255,255,255,.55)";
    g.beginPath(); g.arc(c.width * 0.72, c.height * 0.22, high ? 48 : 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(180,140,255,.35)";
    g.beginPath(); g.arc(c.width * 0.22, c.height * 0.3, high ? 70 : 18, 0, Math.PI * 2); g.fill();
    var tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    var pmrem = new THREE.PMREMGenerator(renderer);
    var env = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose(); tex.dispose();
    return env;
  }

  function coverTexture(game, high) {
    var c = document.createElement("canvas");
    c.width = high ? 512 : 256; c.height = high ? 768 : 384;
    var g = c.getContext("2d");
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = high ? 8 : 1;
    function paintFallback() {
      var pal = [["#5b5bf0", "#27c4b0"], ["#ff6b6b", "#ffa63d"], ["#8b5cf6", "#ec4899"], ["#2f7bff", "#22c7e8"]];
      var p = pal[(game.title || "").length % pal.length];
      var grd = g.createLinearGradient(0, 0, c.width, c.height);
      grd.addColorStop(0, p[0]); grd.addColorStop(1, p[1]);
      g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = "rgba(255,255,255,.9)";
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
    paintFallback();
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

  function glassMat(env, high, opacity) {
    if (high) {
      return new THREE.MeshPhysicalMaterial({
        color: 0xd7e7ff, metalness: 0.05, roughness: 0.06, transmission: 0.92,
        thickness: 0.55, ior: 1.45, transparent: true, opacity: opacity == null ? 1 : opacity,
        envMap: env, envMapIntensity: 1.35, clearcoat: 1, clearcoatRoughness: 0.08,
        reflectivity: 0.7, side: THREE.DoubleSide
      });
    }
    return new THREE.MeshPhysicalMaterial({
      color: 0xb9c8ea, metalness: 0.15, roughness: 0.18, transmission: 0,
      transparent: true, opacity: 0.38, envMap: env, envMapIntensity: 0.8,
      clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide
    });
  }

  function coverGlassMat(env, high) {
    // Cover slabs stay readable: refraction lives on the room panels, not over the art.
    return new THREE.MeshPhysicalMaterial({
      color: 0xe8f2ff, metalness: 0.08, roughness: high ? 0.05 : 0.16,
      transmission: high ? 0.18 : 0, thickness: 0.2, ior: 1.4,
      transparent: true, opacity: high ? 0.42 : 0.34,
      envMap: env, envMapIntensity: high ? 1.4 : 0.85,
      clearcoat: 1, clearcoatRoughness: high ? 0.06 : 0.18, side: THREE.DoubleSide
    });
  }

  function AuroraScene(canvas, opts) {
    this.canvas = canvas;
    this.opts = opts || {};
    this.high = this.opts.tier === "high";
    this.games = [];
    this.covers = [];
    this.keys = {};
    this.look = { yaw: 0, pitch: 0 };
    this.pos = new THREE.Vector3(0, 1.62, 5.2);
    this.vel = new THREE.Vector3();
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
    renderer.toneMappingExposure = high ? 1.05 : 0.95;
    renderer.shadowMap.enabled = high;
    renderer.shadowMap.type = high ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;

    var scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070b16);
    scene.fog = new THREE.FogExp2(0x0a1020, high ? 0.012 : 0.016);

    var env = this.env = makeEnv(renderer, high);
    scene.environment = env;

    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 80);
    this.camera.position.copy(this.pos);

    var hemi = new THREE.HemisphereLight(0xcfe4ff, 0x1a1428, high ? 0.85 : 1.05);
    scene.add(hemi);
    var key = this.key = new THREE.DirectionalLight(0xfff4e8, high ? 1.7 : 1.25);
    key.position.set(4.5, 9, 3);
    if (high) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 1; key.shadow.camera.far = 28;
      key.shadow.camera.left = -12; key.shadow.camera.right = 12;
      key.shadow.camera.top = 12; key.shadow.camera.bottom = -12;
      key.shadow.bias = -0.00025;
    }
    scene.add(key);
    var fill = new THREE.PointLight(0x88aaff, high ? 18 : 8, 24, 2);
    fill.position.set(-3, 3.2, 2);
    scene.add(fill);

    var floorMat = high
      ? new THREE.MeshPhysicalMaterial({ color: 0x12182a, metalness: 0.35, roughness: 0.12, envMap: env, envMapIntensity: 1.1, clearcoat: 0.8 })
      : new THREE.MeshStandardMaterial({ color: 0x151b2c, metalness: 0.2, roughness: 0.35, envMap: env });
    var floor = new THREE.Mesh(new THREE.CircleGeometry(18, high ? 64 : 28), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = high;
    scene.add(floor);

    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(28, high ? 32 : 16, high ? 20 : 12),
      new THREE.MeshPhysicalMaterial({
        color: 0x8fb4ff, metalness: 0, roughness: high ? 0.05 : 0.2,
        transmission: high ? 0.35 : 0, transparent: true, opacity: high ? 0.10 : 0.08,
        side: THREE.BackSide, envMap: env, depthWrite: false
      })
    );
    scene.add(dome);

    this.shelf = new THREE.Group();
    scene.add(this.shelf);
    this.portal = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.045, 12, high ? 48 : 24),
      new THREE.MeshPhysicalMaterial({
        color: 0xbfe9ff, emissive: 0x4aa7ff, emissiveIntensity: 1.4,
        metalness: 0.2, roughness: 0.15, transmission: high ? 0.4 : 0, transparent: true, opacity: 0.95
      })
    );
    this.portal.visible = false;
    scene.add(this.portal);
    this.portalDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, high ? 40 : 20),
      new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.0, side: THREE.DoubleSide })
    );
    this.portal.add(this.portalDisc);

    this.ray = new THREE.Raycaster();
    this._bind();
    this._resize = this.resize.bind(this);
    window.addEventListener("resize", this._resize);
    this.running = true;
    this._loop();
  };

  AuroraScene.prototype._bind = function () {
    var self = this;
    this._kd = function (e) { self.keys[e.code] = true; };
    this._ku = function (e) { self.keys[e.code] = false; };
    this._mm = function (e) {
      if (!self.locked && !self.dragging) return;
      var dx = self.locked ? e.movementX : e.movementX;
      var dy = self.locked ? e.movementY : e.movementY;
      self.look.yaw -= dx * 0.0022;
      self.look.pitch = clamp(self.look.pitch - dy * 0.0022, -1.2, 1.2);
    };
    this._md = function (e) {
      if (e.button !== 0) return;
      if (!self.locked) {
        var req = self.canvas.requestPointerLock || self.canvas.webkitRequestPointerLock;
        if (req) {
          try {
            var p = req.call(self.canvas);
            if (p && p.catch) p.catch(function () { self.dragging = true; });
          } catch (err) { self.dragging = true; }
        } else self.dragging = true;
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
    var radius = 4.6;
    var spread = Math.min(0.34, 1.7 / Math.max(1, n - 1));
    this.games.forEach(function (g, i) {
      var a = (i - (n - 1) / 2) * spread;
      var group = new THREE.Group();
      group.position.set(Math.sin(a) * radius, 1.58, -Math.cos(a) * radius);
      group.lookAt(0, 1.58, 5.2);
      var glass = new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.86, 0.045), coverGlassMat(self.env, self.high));
      glass.castShadow = self.high;
      glass.receiveShadow = self.high;
      var art = new THREE.Mesh(
        new THREE.PlaneGeometry(1.08, 1.62),
        new THREE.MeshBasicMaterial({ map: coverTexture(g, self.high) })
      );
      art.position.z = 0.03;
      art.renderOrder = 2;
      group.add(glass); group.add(art);
      group.userData = { index: i, game: g };
      art.userData = group.userData;
      glass.userData = group.userData;
      self.shelf.add(group);
      self.covers.push(group);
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
      t: 0, dur: 1.35, freezeAt: freezeAt,
      from: this.camera.position.clone(),
      to: target.clone().add(target.clone().setY(0).normalize().multiplyScalar(-0.15)).setY(1.55),
      game: this.games[i]
    };
    this.portalDisc.material.opacity = 0.15;
  };

  AuroraScene.prototype.freezeDive = function (i, t) {
    this.dive(i, t == null ? 0.48 : t);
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
      this.portalDisc.material.opacity = 0.15 + e * 0.8;
      this.portal.rotation.z += dt * 1.4;
      if (d.freezeAt == null && u >= 1) {
        var game = d.game;
        this.diving = null;
        this.portal.visible = false;
        this.onDiveDone(game);
      }
    } else {
      var speed = 3.4;
      var f = (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) - (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0);
      var s = (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) - (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0);
      f += -this.axes.ly; s += this.axes.lx;
      this.look.yaw -= this.axes.rx * dt * 1.8;
      this.look.pitch = clamp(this.look.pitch - this.axes.ry * dt * 1.6, -1.2, 1.2);
      var cy = Math.cos(this.look.yaw), sy = Math.sin(this.look.yaw);
      // Camera yaw 0 looks down -Z.
      this.pos.x += (-sy * f + cy * s) * speed * dt;
      this.pos.z += (-cy * f - sy * s) * speed * dt;
      var r = Math.hypot(this.pos.x, this.pos.z);
      if (r > 14) { this.pos.x *= 14 / r; this.pos.z *= 14 / r; }
      this.pos.y = 1.62;
      this.camera.position.copy(this.pos);
      if (!this.diving) this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, "YXZ");
      var h = this.pick();
      if (h !== this.hover) {
        this.hover = h;
        this.onHover(h >= 0 ? this.games[h] : null, h);
      }
      this.covers.forEach(function (c, i) {
        var target = i === self.hover ? 1.08 : 1;
        c.scale.lerp(new THREE.Vector3(target, target, target), 0.12);
      });
    }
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
    this.renderer.dispose();
  };

  root.AuroraScene = AuroraScene;
})(window);
