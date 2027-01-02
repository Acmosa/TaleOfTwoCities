/* Draws what the sculptor made of the residents' inventions: models of simple parts, described as data (see
   autopolis/sculptor.py). Every part is one instance of a shared shape, so a whole town of them stays cheap. */
"use strict";
window.Craft = class {
  constructor(T, scene, calm) {
    Object.assign(this, { T, scene, calm, things: [], buckets: new Map(), group: new T.Group(), night: 0, faded: false });
    scene.add(this.group);
    const unit = (g) => { // every shape fills a box of 1 x 1 x 1 around the middle
      g.computeBoundingBox(); const b = g.boundingBox, s = b.getSize(new T.Vector3()), c = b.getCenter(new T.Vector3());
      return g.translate(-c.x, -c.y, -c.z).scale(1 / (s.x || 1), 1 / (s.y || 1), 1 / (s.z || 1));
    };
    const wedge = new T.Shape([new T.Vector2(0, 0), new T.Vector2(1, 0), new T.Vector2(0, 1)]);
    this.shapes = {
      box: unit(new T.BoxGeometry(1, 1, 1)), cylinder: unit(new T.CylinderGeometry(0.5, 0.5, 1, 18)), cone: unit(new T.ConeGeometry(0.5, 1, 18)),
      sphere: unit(new T.SphereGeometry(0.5, 18, 12)), dome: unit(new T.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
      ring: unit(new T.TorusGeometry(0.42, 0.08, 8, 28).rotateX(Math.PI / 2)), pyramid: unit(new T.ConeGeometry(0.7, 1, 4).rotateY(Math.PI / 4)),
      wedge: unit(new T.ExtrudeGeometry(wedge, { depth: 1, bevelEnabled: false })), capsule: unit(new T.CapsuleGeometry(0.3, 0.6, 5, 12)), gem: unit(new T.OctahedronGeometry(0.5)),
    };
    const see = { transparent: true, depthWrite: false };
    this.looks = {
      matt: new T.MeshLambertMaterial(), shiny: new T.MeshPhongMaterial({ shininess: 70, specular: "#9aa4a8" }),
      metal: new T.MeshPhongMaterial({ shininess: 130, specular: "#ffffff", emissive: "#20262a" }), glass: new T.MeshPhongMaterial({ shininess: 140, specular: "#ffffff", opacity: 0.42, ...see }),
      glow: new T.MeshBasicMaterial(), water: new T.MeshPhongMaterial({ shininess: 120, specular: "#dff4fa", opacity: 0.78, ...see }),
    };
    this.puff = new T.InstancedMesh(new T.IcosahedronGeometry(0.5, 1), new T.MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false }), 600);
    this.puff.frustumCulled = false; this.puff.count = 0; scene.add(this.puff);
    this.m = [0, 0, 0, 0, 0].map(() => new T.Matrix4()); this.q = new T.Quaternion(); this.e = new T.Euler(); this.p = new T.Vector3(); this.s = new T.Vector3(); this.c = new T.Color();
  }
  clear() {
    for (const b of this.buckets.values()) { this.group.remove(b.mesh); b.mesh.dispose(); }
    this.buckets.clear(); this.things = []; this.puff.count = 0;
  }
  /* Add one thing at a spot; `fresh` lets it be put together before the viewer's eyes. Returns the thing, with its height. */
  add(model, x, z, ry, { ref = null, scale = 1, fresh = false, seed = 0 } = {}) {
    const t = { model, x, y: 0, z, ry, scale, ref, seed, home: [x, z], born: fresh && !this.calm ? 0 : null, top: 0, live: !!model.gait && model.gait !== "stand", inst: [], tilt: 0 };
    model.parts.forEach((p, k) => {
      const n = p.n || 1;
      for (let i = 0; i < n; i++) {
        const key = p.s + "|" + (p.l || "matt");
        if (!this.buckets.has(key)) this.buckets.set(key, { items: [], shape: p.s, look: p.l || "matt" });
        const b = this.buckets.get(key), it = { t, p, i, k, b, at: b.items.length }; b.items.push(it); t.inst.push(it);
      }
      t.top = Math.max(t.top, (p.a[1] + Math.max(p.z[1], p.t ? Math.max(...p.z) * 0.7 : 0) + (p.d ? Math.max(0, p.d[1] * (n - 1)) : 0)) * scale);
    });
    this.things.push(t); return t;
  }
  /* Everything has been added: make the meshes. */
  build() {
    const { T } = this;
    for (const b of this.buckets.values()) {
      const m = b.mesh = new T.InstancedMesh(this.shapes[b.shape], this.looks[b.look], b.items.length), solid = b.look !== "glass" && b.look !== "water" && b.look !== "glow";
      m.castShadow = solid; m.receiveShadow = solid; m.frustumCulled = false; m.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
      b.items.forEach((it, n) => m.setColorAt(n, this.c.set(it.p.c))); this.group.add(m);
    }
    for (const t of this.things) this.place(t, 0, true);
    this.flush();
  }
  flush() { for (const b of this.buckets.values()) if (b.dirty) { b.mesh.instanceMatrix.needsUpdate = true; b.dirty = false; } }
  /* Where every part of a thing is at this moment. */
  place(t, clock, all) {
    const [W, A, R, B, S] = this.m, { q, e, p: v, s } = this, one = s.set(1, 1, 1), turn = (x, y, z) => q.setFromEuler(e.set(x, y, z, "YXZ")), D = Math.PI / 180;
    W.compose(v.set(t.x, t.y, t.z), turn(t.tilt, t.ry, 0), s.setScalar(t.scale));
    for (const it of t.inst) {
      const { p, i, k } = it; if (!all && !t.live && !p.m && t.born === null) continue;
      const w = clock * (p.v || 1), ph = t.seed * 9 + k * 0.7 + i * 0.9, mv = p.m; let grow = 1, drop = 0;
      if (t.born !== null) { const f = Math.min(1, Math.max(0, (t.born - (k + i * 0.15) * 0.09) / 0.55)), o = 1 - (1 - f) ** 3; grow = Math.max(0.001, o); drop = (1 - o) * 5; }
      // the copy: round the middle, or a step further along the row
      R.compose(v.set(p.d ? p.d[0] * i : 0, (p.d ? p.d[1] * i : 0) + drop, p.d ? p.d[2] * i : 0), turn(0, (p.n && !p.d ? (i / p.n) * Math.PI * 2 : 0) + (mv === "orbit" ? w * 0.6 : 0), 0), s.set(1, 1, 1));
      let y = p.a[1] + p.z[1] / 2, rx = 0, ryy = 0, rz = 0, k2 = 1;
      if (mv === "spin") ryy = w * 1.6 + ph; else if (mv === "bob") y += Math.sin(w * 2 + ph) * 0.14; else if (mv === "sway") { rz = Math.sin(w * 1.5 + ph) * 0.16; rx = Math.cos(w * 1.1 + ph) * 0.06; }
      else if (mv === "pulse") k2 = 1 + Math.sin(w * 2.4 + ph) * 0.12; else if (mv === "flicker") k2 = 0.82 + 0.18 * Math.sin(w * 17 + ph) * Math.sin(w * 7.3 + ph * 2); else if (mv === "flap") rz = Math.sin(w * 7 + t.seed * 9) * 0.55 * (p.a[0] < 0 ? -1 : 1);
      if (mv === "flap" || mv === "sway") { // these hang from an edge: wings from the side of the body, reeds from the ground
        const hx = mv === "flap" ? p.a[0] - Math.sign(p.a[0]) * p.z[0] / 2 : p.a[0], hy = mv === "flap" ? y : p.a[1];
        A.compose(v.set(hx, hy, p.a[2]), turn(rx, 0, rz), s.set(1, 1, 1)); S.makeTranslation(p.a[0] - hx, y - hy, 0); A.multiply(S);
      } else A.compose(v.set(p.a[0], y, p.a[2]), turn(0, ryy, 0), s.set(1, 1, 1));
      B.compose(v.set(0, 0, 0), p.t ? turn(p.t[0] * D, p.t[1] * D, p.t[2] * D) : turn(0, 0, 0), s.set(p.z[0] * grow * k2, p.z[1] * grow * k2, p.z[2] * grow * k2));
      S.multiplyMatrices(W, R).multiply(A).multiply(B); it.b.mesh.setMatrixAt(it.at, S); it.b.dirty = true;
    }
    s.copy(one);
  }
  /* A creature goes about on its own patch, each in its own way. */
  roam(t, clock, dt) {
    const g = t.model.gait, a = clock * (g === "fly" ? 0.34 : g === "hop" ? 0.2 : 0.13) + t.seed * 20, r = g === "fly" ? 7 : g === "float" ? 2.6 : 1.9, big = Math.min(1, 2 / t.top + 0.35);
    const x = t.home[0] + (Math.sin(a) + 0.45 * Math.sin(a * 2.3 + t.seed * 7)) * r * big, z = t.home[1] + (Math.cos(a * 0.8) + 0.45 * Math.cos(a * 1.9)) * r * big, dx = x - t.x, dz = z - t.z;
    if (Math.hypot(dx, dz) > 1e-4) { const to = Math.atan2(dx, dz), d = ((to - t.ry + Math.PI * 3) % (Math.PI * 2)) - Math.PI; t.ry += d * Math.min(1, dt * 3); }
    t.x = x; t.z = z; const b = clock * 6 + t.seed * 9;
    t.y = g === "fly" ? 5 + Math.sin(clock * 0.9 + t.seed * 9) * 1.2 : g === "float" ? 0.5 + Math.sin(clock * 1.2 + t.seed * 9) * 0.25 : g === "hop" ? Math.abs(Math.sin(b * 0.6)) * 0.5 : g === "walk" ? Math.abs(Math.sin(b)) * 0.05 : 0;
    t.tilt = g === "slither" || g === "crawl" ? 0 : g === "fly" ? 0.1 : Math.sin(b) * 0.025; if (g === "slither") t.ry += Math.sin(clock * 3 + t.seed) * 0.02;
  }
  tick(clock, dt) {
    let n = 0; const { T } = this, M = this.m[0], c = this.c;
    for (const t of this.things) {
      if (t.live && !this.calm) this.roam(t, clock, dt);
      if (t.born !== null) { t.born += dt; if (t.born > t.model.parts.length * 0.09 + 3) { t.born = null; this.place(t, clock, true); } }
      this.place(t, clock, false);
      (t.model.gives || []).forEach((g, j) => { // what it gives off
        const many = g.w === "smoke" || g.w === "mist" ? 6 : 9;
        for (let k = 0; k < many && n < 600; k++, n++) {
          const f = (clock * (g.w === "sparks" ? 0.9 : g.w === "mist" ? 0.1 : 0.22) + k / many + j * 0.31 + t.seed) % 1, u = k * 2.4 + j, cs = Math.cos(t.ry), sn = Math.sin(t.ry), X = g.a[0] * t.scale, Z = g.a[2] * t.scale;
          let x = t.x + cs * X + sn * Z, y = t.y + g.a[1] * t.scale, z = t.z - sn * X + cs * Z, s = 0.1;
          if (g.w === "smoke") { x += f * 1.6; y += f * 3.2; s = 0.22 + f * 0.9; } else if (g.w === "mist") { x += Math.cos(u) * (0.4 + f * 1.8); z += Math.sin(u) * (0.4 + f * 1.8); y += 0.1; s = 0.9 * Math.sin(f * Math.PI) + 0.05; }
          else if (g.w === "sparks") { x += Math.cos(u) * f * 1.1; z += Math.sin(u) * f * 1.1; y += f * 1.7 - f * f * 1.9; s = 0.09 * (1 - f) + 0.01; }
          else if (g.w === "bubbles") { x += Math.sin(u + clock) * 0.22; z += Math.cos(u + clock) * 0.22; y += f * 2.6; s = 0.06 + 0.13 * f; }
          else { x += Math.cos(u + f * 5) * (0.5 + f * 1.3); z += Math.sin(u + f * 5) * (0.5 + f * 1.3); y += 1.1 - f * 1.9; s = 0.11; }
          M.makeScale(s, g.w === "petals" ? s * 0.4 : g.w === "mist" ? s * 0.35 : s, s).setPosition(x, Math.max(0.05, y), z); this.puff.setMatrixAt(n, M); this.puff.setColorAt(n, c.set(g.c));
        }
      });
    }
    this.puff.count = n; if (n) { this.puff.instanceMatrix.needsUpdate = true; if (this.puff.instanceColor) this.puff.instanceColor.needsUpdate = true; }
    this.flush();
  }
  hit(ray) { const h = ray.intersectObjects(this.group.children, false)[0]; if (!h) return null; const b = [...this.buckets.values()].find((x) => x.mesh === h.object); return { distance: h.distance, ref: b.items[h.instanceId].t.ref }; }
  fade(on) { for (const [k, m] of Object.entries(this.looks)) { const own = k === "glass" || k === "water"; m.transparent = on || own; m.opacity = on ? 0.4 : k === "glass" ? 0.42 : k === "water" ? 0.78 : 1; m.needsUpdate = true; } }
};
