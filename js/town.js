/* Autopolis in 3D. Draws the real city from /api/state and /api/people: streets, buildings, homes and jobs are the
   city's own. The city does not record where people walk, so the trips between those homes and jobs are for show.
   Read-only, except for a question to a resident (POST /api/ask), which the city never hears about.
   All text written by agents is inserted with textContent, never as HTML. */
"use strict";
{
const $ = (id) => document.getElementById(id);
/* On the public website this same page shows one saved moment (autopolis/townview.py): it asks no server for anything, and nobody speaks. */
const STILL = JSON.parse(($("still") || {}).textContent || "null"), say_ = STILL ? STILL.words : null;
const T = window.THREE, cv = $("c"), view = $("view"), panel = $("panel"), app = $("app");
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const hash = (i) => { let x = Math.imul(i + 1, 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return (x >>> 0) / 4294967296; };
const pick = (a, r = Math.random()) => a[Math.floor(r * a.length) % a.length];
const HEX = /^#[0-9a-fA-F]{6}$/;
const fmt = (n) => (n == null ? "-" : Math.round(n).toLocaleString("en-US"));
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : "");
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v; else if (k === "on") for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
    else if (k === "style") Object.assign(e.style, v); else e.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k);
  return e;
}
const p_ = (t, c) => el("p", c ? { class: c } : null, t);
let still = null;
/* The saved moment, in the form the page knows from the city. */
async function moment(u) {
  if (!still) { const r = await fetch(STILL.data); if (!r.ok) throw new Error(r.status); still = await r.json(); }
  if (u === "/api/people") return { people: still.people }; if (u === "/api/models") return still.models;
  const m = still.map, n = m.w * m.h, grid = Array(n).fill("grass"), level = Array(n).fill(0), [x0, y0, x1, y1] = m.limits, reg = {}; let k = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, k++) { grid[y * m.w + x] = m.names[m.grid[k]]; level[y * m.w + x] = m.level[k]; }
  for (const [key, sprite] of Object.entries(still.sprites.building)) reg[key] = { label: (STILL.places["b:" + key] || [say_.unnamed])[0], sprite };
  const creatures = still.creatures.map((c) => { const p = STILL.places["c:" + c.id] || [say_.unnamed, ""]; return { ...c, name: p[0], description: p[1], behaviours: [], sprite: still.sprites.creature[c.kind] }; });
  return { city: STILL.city, seq: 1, day: still.day, bodies: "still", map: { ...m, grid, level }, registry: reg, world: { creatures }, weather: still.weather, status: {}, people: {}, families: [] };
}
async function getJSON(u) { if (STILL) return moment(u); const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return r.json(); }
const post = (u, body) => fetch(u, { method: "POST", headers: { "Content-Type": "application/json", "X-Autopolis": "1" }, body: JSON.stringify(body) });

let snap = null, folk = new Map(), street = { conversations: [], small_talk: [], can_ask: false };

// ----------------------------------------------------------------- renderer
let ren;
try { ren = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: "high-performance" }); }
catch (e) { $("wait").textContent = say_ ? say_.sorry : "This browser cannot draw in 3D. The classic view shows the same city."; throw e; }
ren.shadowMap.enabled = true; ren.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(42, 1, 0.1, 2400);
scene.fog = new T.Fog("#bcd6dd", 300, 900);
const hemi = new T.HemisphereLight("#fff", "#667", 1), sun = new T.DirectionalLight("#fff", 2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.06;
scene.add(hemi, sun, sun.target);
const M4 = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), P = new T.Vector3(), SC = new T.Vector3(), C = new T.Color();
const mat = (o = {}) => new T.MeshLambertMaterial({ flatShading: true, ...o });
const cube = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), flat = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const cyl = new T.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0), cone = new T.ConeGeometry(0.5, 1, 7).translate(0, 0.5, 0);
const ball = new T.IcosahedronGeometry(0.5, 1);
const gable = new T.ExtrudeGeometry(new T.Shape([new T.Vector2(-0.5, 0), new T.Vector2(0.5, 0), new T.Vector2(0, 1)]), { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
const litM = new T.MeshBasicMaterial(), dimM = new T.MeshBasicMaterial(), lampM = new T.MeshBasicMaterial();

/* One draw call for many copies of a shape. Static ones are collected first and built with the exact count. */
class Many {
  constructor(geo, material, shadow = true) { this.g = geo; this.mat = material; this.sh = shadow; this.items = []; this.mesh = null; }
  add(c, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, ref) { this.items.push([c, x, y, z, ry, sx, sy, sz, rx, ref]); return this.items.length - 1; }
  put(i, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0) { E.set(rx, ry, 0, "YXZ"); this.mesh.setMatrixAt(i, M4.compose(P.set(x, y, z), Q.setFromEuler(E), SC.set(sx, sy, sz))); }
  build() {
    if (this.mesh) { scene.remove(this.mesh); this.mesh.dispose(); this.mesh = null; }
    const m = this.mesh = new T.InstancedMesh(this.g, this.mat, Math.max(1, this.items.length));
    m.count = this.items.length; m.castShadow = this.sh; m.receiveShadow = true; m.frustumCulled = false;
    this.ref = this.items.map((q) => q[9]);
    this.items.forEach((q, i) => { this.put(i, ...q.slice(1, 9)); m.setColorAt(i, C.set(q[0])); });
    this.items = []; scene.add(m); return this;
  }
  done() { this.mesh.instanceMatrix.needsUpdate = true; }
}
const L = 4;
const G = { body: new Many(cube, mat()), box: new Many(cube, mat()), roof: new Many(gable, mat()), tube: new Many(cyl, mat()),
  leaf: new Many(ball, mat()), pine: new Many(cone, mat()), lit: new Many(cube, litM, false), dim: new Many(cube, dimM, false),
  drum: new Many(new T.CylinderGeometry(0.5, 0.5, 1, 20).translate(0, 0.5, 0), mat()), dome: new Many(new T.SphereGeometry(0.5, 18, 7, 0, 6.2832, 0, Math.PI / 2).scale(1, 2, 1), mat()),
  hip: new Many(new T.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), mat()), spire: new Many(new T.ConeGeometry(0.5, 1, 20).translate(0, 0.5, 0), mat({ side: T.DoubleSide })),
  ring: new Many(new T.TorusGeometry(0.4, 0.1, 8, 24).translate(0, 0.5, 0), mat()), orb: new Many(new T.SphereGeometry(0.5, 16, 12), new T.MeshLambertMaterial()),
  wedge: new Many(new T.ExtrudeGeometry(new T.Shape([new T.Vector2(-0.5, 0), new T.Vector2(0.5, 0), new T.Vector2(-0.5, 1)]), { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(-Math.PI / 2), mat()),
  glass: new Many(cube, new T.MeshPhongMaterial({ shininess: 120, specular: "#ffffff", transparent: true, opacity: 0.55 })),
  lamp: new Many(ball, lampM, false), turf: new Many(flat, mat(), false), pave: new Many(flat, mat(), false), paint: new Many(flat, mat(), false),
  water: new Many(flat, new T.MeshPhongMaterial({ shininess: 90, specular: "#cfe8ee" }), false) };
const SOLID = [G.body, G.box, G.roof, G.tube, G.leaf, G.pine, G.drum, G.dome, G.hip, G.spire, G.ring, G.orb, G.wedge, G.glass]; // what can be pointed at
const extras = new T.Group(); scene.add(extras);
const craft = new window.Craft(T, scene, calm); let models = { building: {}, creature: {} }, bodies = "", stood = null; // what the sculptor made
const table = new T.Mesh(new T.CircleGeometry(1600, 48).rotateX(-Math.PI / 2), mat({ color: "#fff" })); table.position.y = -6.5; table.receiveShadow = true; scene.add(table);

// ----------------------------------------------------------- the city itself
const W = { lim: [0, 0, 1, 1], cx: 0, cz: 0, x0: 0, x1: 0, z0: 0, z1: 0, road: new Map(), builds: [], at: new Map(), stacks: [], key: "" };
const wx = (x) => (x + 0.5 - W.cx) * L, wz = (y) => (y + 0.5 - W.cz) * L;
const kind = (x, y) => (x < W.lim[0] || y < W.lim[1] || x >= W.lim[2] || y >= W.lim[3] ? null : snap.map.grid[y * snap.map.w + x]);
const isRoad = (k) => k === "road" || k === "bridge";
const TERRAIN = new Set(["grass", "tree", "water", "road", "bridge"]);
const NAMES = { res: ["Building plot", "House", "Flats", "Apartment block"], com: ["Shop plot", "Shop", "Shops and offices", "Office tower"],
  ind: ["Works plot", "Workshop", "Factory", "Large factory"], hall: "Town hall", power: "Power station", park: "Park", school: "School",
  police: "Police station", fire: "Fire station", rubble: "Rubble" };
if (say_ && say_.names) Object.assign(NAMES, say_.names);
const plain = (k, lv) => (Array.isArray(NAMES[k]) ? NAMES[k][clamp(lv, 0, 3)] : NAMES[k]) || cap((snap.registry[k] || {}).label || k);

function windows(x, z, ry, w, d, h, y0, rows, tall, dark) {
  for (let f = 0; f < 4; f++) {
    const wd = f % 2 ? d : w, dp = f % 2 ? w : d, n = Math.max(1, Math.round(wd / 0.62)), a = ry + (f * Math.PI) / 2, nx = Math.sin(a), nz = Math.cos(a);
    for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
      const u = (k - (n - 1) / 2) * (wd / n), v = hash(Math.round(x * 31 + z * 17 + f * 7 + r * 3 + k));
      (!dark && v < 0.62 ? G.lit : G.dim).add("#fff", x + nx * (dp / 2 + 0.005) + Math.cos(a) * u, y0 + (r * (h - y0 - 0.3)) / rows, z + nz * (dp / 2 + 0.005) - Math.sin(a) * u, a, (wd / n) * 0.52, tall || 0.42, 0.03);
    }
  }
}
function tree(x, z, s, v) {
  if (v < 0.45) {
    const g = pick(["#4d7f3c", "#5c9145", "#3f7038"], v * 7 % 1);
    G.tube.add("#6b4a30", x, 0, z, 0, 0.18 * s, 0.7 * s, 0.18 * s); G.pine.add(g, x, 0.4 * s, z, v * 9, 1.5 * s, 1.5 * s, 1.5 * s); G.pine.add(g, x, 1.1 * s, z, v * 5, 1.1 * s, 1.3 * s, 1.1 * s);
  } else { G.tube.add("#6b4a30", x, 0, z, 0, 0.2 * s, 0.9 * s, 0.2 * s); G.leaf.add(pick(["#5f9a45", "#6fa94e", "#86b355", "#c98d3a"], v * 13 % 1), x, 1.35 * s, z, v * 9, 1.5 * s, 1.35 * s, 1.5 * s); }
}
/* A registry sprite (16x16 colour indices) stood up as a thin block picture; returns its height. */
function sprite(sp, x, z, ry, size, thick, ref) {
  sp = sp || {}; const u = size / 16, c = Math.cos(ry), s = Math.sin(ry);
  if (Array.isArray(sp.pixels) && Array.isArray(sp.palette)) {
    let low = 0; sp.pixels.forEach((r, i) => { if (/[0-9a-f]/i.test(r)) low = i; });
    let top = 0;
    sp.pixels.slice(0, 16).forEach((row, r) => {
      row = String(row);
      for (let k = 0; k < 16;) { // runs of one colour become one block
        const ci = parseInt(row[k], 16), col = sp.palette[ci]; let n = 1;
        while (k + n < 16 && row[k + n] === row[k]) n++;
        if (!isNaN(ci) && HEX.test(col || "")) { const o = (k + n / 2 - 8) * u, y = (low - r) * u; top = Math.max(top, y + u); G.body.add(col, x + c * o, y, z - s * o, ry, n * u, u * 1.01, thick, 0, ref); }
        k += n;
      }
    });
    return top;
  }
  const col = HEX.test(sp.color || "") ? sp.color : "#8e5fb8", acc = HEX.test(sp.accent || "") ? sp.accent : "#f2e6ff", h = size * (sp.shape === "tower" ? 1 : 0.62), w = size * (sp.shape === "tower" ? 0.4 : 0.62);
  if (["circle", "blob", "diamond"].includes(sp.shape)) { G.leaf.add(col, x, h / 2, z, 0, w, h, w); G.body.add(col, x, 0, z, ry, w * 0.6, h * 0.8, w * 0.6, 0, ref); }
  else if (sp.shape === "triangle") { G.pine.add(col, x, 0, z, 0, w * 1.2, h, w * 1.2); G.body.add(col, x, 0, z, ry, w * 0.5, h * 0.5, w * 0.5, 0, ref); }
  else { G.body.add(col, x, 0, z, ry, w, h, w, 0, ref); G.box.add(acc, x, h, z, ry, w * 1.1, 0.15, w * 1.1); }
  for (const e of [-1, 1]) G.leaf.add(acc, x + c * e * w * 0.2 + s * w * 0.46, h * 0.62, z - s * e * w * 0.2 + c * w * 0.46, 0, w * 0.16, w * 0.16, w * 0.16);
  return h;
}
function building(x, y, k, lv, i, dark) {
  const X = wx(x), Z = wz(y), v = hash(i), v2 = hash(i + 7919), v3 = hash(i + 104729);
  let ry = v < 0.5 ? 0 : Math.PI / 2;
  for (const [dx, dy, a] of [[0, 1, 0], [1, 0, Math.PI / 2], [0, -1, Math.PI], [-1, 0, -Math.PI / 2]]) if (isRoad(kind(x + dx, y + dy))) { ry = a; break; }
  const b = { x, y, X, Z, ry, kind: k, level: lv, i, h: 1, label: plain(k, lv), dark }, c = Math.cos(ry), s = Math.sin(ry);
  const at = (u, w) => [X + c * u + s * w, Z - s * u + c * w];
  W.builds.push(b); W.at.set(i, b);
  const zone = k === "res" || k === "com" || k === "ind";
  if (zone && !lv) { // an empty plot, waiting
    G.body.add("#b99f6d", X, 0, Z, 0, 3.4, 0.05, 3.4, 0, b); const [p, q] = at(-1, 1.3); G.tube.add("#6b4a30", p, 0, q, 0, 0.08, 0.9, 0.08); G.box.add({ res: "#5f9a45", com: "#1b6f86", ind: "#d9a441" }[k], p, 0.75, q, ry, 0.9, 0.45, 0.06); b.h = 0.6;
  } else if (k === "hall") {
    b.h = 6; G.body.add("#d6d0c0", X, 0, Z, 0, 3.9, 0.06, 3.9, 0, b); const [p, q] = at(0, -0.5); G.body.add("#e9e1cf", p, 0, q, ry, 3.6, 2, 2.4, 0, b); windows(p, q, ry, 3.6, 2.4, 2, 0.5, 2, 0.45, dark);
    for (let n = -2; n < 3; n++) { const [e, f] = at(n * 0.55, 1.05); G.tube.add("#f3eddf", e, 0.12, f, 0, 0.2, 1.6, 0.2); }
    const [e, f] = at(0, 0.9); G.box.add("#cfc4ab", e, 0, f, ry, 3, 0.14, 1); G.roof.add("#4f7d74", e, 1.7, f, ry, 3.1, 0.7, 0.95);
    G.box.add("#e9e1cf", p, 2, q, ry, 1.5, 1.4, 1.5); G.leaf.add("#4f7d74", p, 3.5, q, 0, 1.6, 1.5, 1.6); G.tube.add("#39423f", p, 4.1, q, 0, 0.05, 1.5, 0.05); G.box.add("#b93a22", p + 0.35, 5.1, q, 0, 0.7, 0.4, 0.04);
  } else if (window.Houses.build(b, { G, hash, dark, windows, tree, stacks: W.stacks })) { // houses.js has several forms for every other kind
  } else if (k === "rubble") { for (let n = 0; n < 7; n++) G.box.add("#8a8078", X + hash(i + n) * 2.6 - 1.3, 0, Z + hash(i * 5 + n) * 2.6 - 1.3, n, 0.6, 0.3 + hash(n + i) * 0.4, 0.5); G.body.add("#9b9184", X, 0, Z, 0, 3.4, 0.08, 3.4, 0, b); }
  else if (Object.hasOwn(models.building, k)) { // invented by the residents, shaped by the sculptor
    G.body.add("#b9b08f", X, 0, Z, 0, 3.8, 0.04, 3.8, 0, b); b.custom = true;
    b.h = craft.add(models.building[k], X, Z, ry, { ref: b, seed: v, fresh: stood !== null && !stood.has(i + k) }).top + 0.2;
  } else { G.body.add("#c8bfa9", X, 0, Z, 0, 3.8, 0.06, 3.8, 0, b); b.h = sprite((snap.registry[k] || {}).sprite, X, Z, ry, 3.7, 1.7, b) + 0.2; b.custom = true; }
}

function buildCity() {
  const m = snap.map, lim = m.limits;
  Object.assign(W, { lim, cx: (lim[0] + lim[2]) / 2, cz: (lim[1] + lim[3]) / 2, road: new Map(), builds: [], at: new Map(), stacks: [] });
  W.x1 = (lim[2] - lim[0]) * L / 2; W.x0 = -W.x1; W.z1 = (lim[3] - lim[1]) * L / 2; W.z0 = -W.z1;
  const dark = new Set(m.unpowered); craft.clear();
  for (let y = lim[1]; y < lim[3]; y++) for (let x = lim[0]; x < lim[2]; x++) {
    const i = y * m.w + x, k = m.grid[i], X = wx(x), Z = wz(y), v = hash(i);
    if (k === "water" || k === "bridge") {
      G.water.add((x + y) % 2 ? "#3f8fa8" : "#4597b0", X, 0.01, Z, 0, L, 1, L);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // a sandy bank, and the cut face at the edge of the model
        const n = kind(x + dx, y + dy);
        if (n === null) G.box.add("#3a8399", X + dx * (L / 2 + 0.02), -1.6, Z + dy * (L / 2 + 0.02), 0, dx ? 0.06 : L, 1.6, dy ? 0.06 : L);
        else if (n !== "water" && n !== "bridge") G.pave.add("#d3c193", X + dx * (L / 2 - 0.3), 0.03, Z + dy * (L / 2 - 0.3), 0, dx ? 0.6 : L, 1, dy ? 0.6 : L);
      }
    } else G.turf.add((x + y) % 2 ? "#8dbb66" : "#84b25e", X, 0, Z, 0, L, 1, L);
    if (isRoad(k)) {
      const up = k === "bridge" ? 0.42 : 0, n = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => isRoad(kind(x + a, y + b)));
      W.road.set(i, { x, y, X, Z, up, next: n.map(([a, b]) => (y + b) * m.w + x + a) });
      if (up) { G.box.add("#8d8f8a", X, 0, Z, 0, L, up, L); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!isRoad(kind(x + a, y + b))) G.box.add("#6d3b2c", X + a * 1.9, up, Z + b * 1.9, 0, a ? 0.14 : L, 0.5, b ? 0.14 : L); }
      else G.pave.add("#b9b7ae", X, 0.03, Z, 0, L, 1, L);
      G.pave.add("#565c60", X, up + 0.05, Z, 0, 2.7, 1, 2.7);
      const straight = n.length === 2 && n[0][0] === -n[1][0] && n[0][1] === -n[1][1];
      for (const [a, b] of n) { G.pave.add("#565c60", X + a * 1.67, up + 0.05, Z + b * 1.67, 0, a ? 0.66 : 2.7, 1, b ? 0.66 : 2.7); if (straight || n.length === 1) G.paint.add("#f1e7c2", X + a, up + 0.07, Z + b, 0, a ? 0.9 : 0.1, 1, b ? 0.9 : 0.1); }
      if (!up && ((x + y) % 4 === 0 || n.length > 2)) { G.tube.add("#39423f", X + 1.75, 0, Z + 1.75, 0, 0.1, 2.1, 0.1); G.lamp.add("#fff", X + 1.75, 2.15, Z + 1.75, 0, 0.3, 0.3, 0.3); }
    } else if (k === "tree") { for (let n = 0; n < 3; n++) { const a = hash(i * 7 + n), b = hash(i * 13 + n); tree(X + a * 3 - 1.5, Z + b * 3 - 1.5, 0.9 + hash(i + n * 31) * 0.7, hash(i * 3 + n * 101)); } }
    else if (k === "grass") { if (v < 0.09) tree(X + v * 20 - 1, Z + hash(i + 3) * 2 - 1, 1, hash(i + 5)); else if (v > 0.96) G.leaf.add("#7aa850", X, 0.15, Z, 0, 0.7, 0.5, 0.7); }
    else if (k !== "water") building(x, y, k, m.level[i], i, dark.has(i));
  }
  W.creatures = ((snap.world || {}).creatures || []).filter((c) => c.x >= lim[0] && c.y >= lim[1] && c.x < lim[2] && c.y < lim[3]).map((c) => {
    const o = { creature: c, name: c.name, X: wx(c.x) + 0.7, Z: wz(c.y) + 0.7, kind: "creature", label: c.name }, body = models.creature[c.kind];
    if (body) { o.body = craft.add(body, wx(c.x), wz(c.y), 0, { ref: o, seed: hash(c.id) }); o.h = o.body.top + 0.1; return o; }
    o.h = sprite(c.sprite, o.X, o.Z, 0.5, 2.1, 0.4, o) + 0.1; return o; });
  for (const g of Object.values(G)) g.build();
  craft.build(); stood = new Set(W.builds.map((b) => b.i + b.kind));
  slab(); if (!STILL) setLayer($("layer").value);
  smoke.items = []; W.stacks.forEach(() => { for (let k = 0; k < 7; k++) smoke.add("#fff", 0, -9, 0); }); smoke.build();
  const R = Math.hypot(W.x1, W.z1) + 6; Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: R * 4 }); sun.shadow.camera.updateProjectionMatrix(); W.R = R;
  makePlates(); light(hour);
}
let plateText = "";
const signC = document.createElement("canvas"); signC.width = 1024; signC.height = 128;
const signT = new T.CanvasTexture(signC); signT.colorSpace = T.SRGBColorSpace; signT.anisotropy = 8;
function paintSign() {
  const g = signC.getContext("2d"); g.fillStyle = "#15408f"; g.fillRect(0, 0, 1024, 128); g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 6; g.strokeRect(10, 10, 1004, 108);
  g.font = "800 72px Overpass, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(plateText, 512, 70, 950); signT.needsUpdate = true;
}
if (document.fonts) document.fonts.load("800 72px Overpass").then(paintSign, () => {});
/* The land is a cut block (turf, soil, clay, rock) on a wooden base, like a model in a museum. */
function slab() {
  extras.children.slice().forEach((o) => { extras.remove(o); if (o.geometry !== cube) o.geometry.dispose(); o.material.dispose(); });
  const w = W.x1 - W.x0, d = W.z1 - W.z0;
  for (const [c, y, h, o] of [["#6f9a4c", 0.02, 0.5, 0], ["#6e4a33", 0.52, 1.6, 0], ["#a07048", 2.12, 1.3, 0], ["#8a8078", 3.42, 1.5, 0], ["#3b2a20", 4.92, 1.5, 2.6]]) {
    const b = new T.Mesh(cube, mat({ color: c })); b.scale.set(w + o, h, d + o); b.position.set(0, -y - h, 0); b.castShadow = b.receiveShadow = true; extras.add(b);
  }
  plateText = STILL ? snap.city : snap.city + ", a city nobody plays"; paintSign();
  for (const [x, z, ry] of [[0, W.z1 + 0.08, 0], [W.x0 - 0.08, 0, -Math.PI / 2], [0, W.z0 - 0.08, Math.PI], [W.x1 + 0.08, 0, Math.PI / 2]]) {
    const s = new T.Mesh(new T.PlaneGeometry(32, 4), new T.MeshLambertMaterial({ map: signT })); s.position.set(x, -2.75, z); s.rotation.y = ry; extras.add(s);
  }
}

// ---------------------------------------------------------------- overlays
let over = null;
const familyColour = (name) => { const i = (snap.families || []).findIndex((f) => f.name === name); return ["#1b6f86", "#d98a1f", "#5c8f3a", "#b93a22", "#7a4f9a", "#3c4b8f", "#2a9d8f", "#a13d63"][i < 0 ? 7 : i % 8]; };
function setLayer(k) {
  if (over) { scene.remove(over); over.dispose(); over.material.dispose(); over = null; }
  craft.fade(!!k);
  for (const g of SOLID) { if (g === G.leaf || g === G.pine || g === G.tube) continue; g.mat.transparent = !!k || g === G.glass; g.mat.opacity = k ? 0.4 : g === G.glass ? 0.55 : 1; g.mat.needsUpdate = true; }
  if (!k || !snap) return;
  const m = snap.map, cells = [];
  if (k === "family") { const homes = new Map(); for (const p of folk.values()) if (p.head && p.home) homes.set(p.home[1] * m.w + p.home[0], p.family); for (const [i, f] of homes) cells.push([i, familyColour(f)]); }
  else for (let y = W.lim[1]; y < W.lim[3]; y++) for (let x = W.lim[0]; x < W.lim[2]; x++) { const i = y * m.w + x, v = m.overlays[k][i]; if (m.grid[i] !== "water" && Math.abs(v) > 2) cells.push([i, "#" + new T.Color("#f3ecd0").lerp(new T.Color({ land_value: "#2f7d3b", pollution: "#4d3220", crime: "#b3202a" }[k]), clamp(v / 80, 0, 1)).getHexString()]); }
  over = new T.InstancedMesh(flat, new T.MeshBasicMaterial({ transparent: true, opacity: 0.78, depthWrite: false }), Math.max(1, cells.length)); over.count = cells.length; over.frustumCulled = false;
  cells.forEach(([i, c], n) => { over.setMatrixAt(n, M4.compose(P.set(wx(i % m.w), 0.13, wz(Math.floor(i / m.w))), Q.identity(), SC.set(3.8, 1, 3.8))); over.setColorAt(n, C.set(c)); }); scene.add(over);
}
const smoke = new Many(ball, new T.MeshLambertMaterial({ color: "#e8e6e0", transparent: true, opacity: 0.42, depthWrite: false }), false);

// ----------------------------------------------- residents, on foot or driving
const COL = ["#c4533a", "#2f6f8f", "#d9a441", "#5d7f4a", "#8a5a83", "#e3ddd0", "#3b4a5a", "#b9826a"], HAIR = ["#2b1d14", "#5a3a22", "#a8763e", "#8d8d8a", "#1b1b1f", "#7a3b1e"], SKIN = ["#f0c9a8", "#d9a47c", "#a86f48", "#7a4c30", "#f4d7bd"], CAR = ["#b93a22", "#1b6f86", "#e9e4d6", "#d9a441", "#3f7038", "#2b3136"];
const actors = new Map(); let list = [];
const smooth = { torso: new Many(new T.CylinderGeometry(0.3, 0.5, 1, 8).translate(0, 0.5, 0), mat()), head: new Many(ball, mat()), hair: new Many(new T.SphereGeometry(0.5, 8, 5, 0, 6.3, 0, 1.7), mat()), legs: new Many(cube, mat()), arms: new Many(cube, mat()),
  car: new Many(cube, mat()), cabin: new Many(cube, mat()), wheel: new Many(new T.CylinderGeometry(0.5, 0.5, 1, 10).rotateZ(Math.PI / 2), mat()), front: new Many(cube, new T.MeshBasicMaterial({ color: "#fff6d0" }), false), rear: new Many(cube, new T.MeshBasicMaterial({ color: "#d3301f" }), false) };
const tileOf = (a) => (a ? a[1] * snap.map.w + a[0] : -1);
function roadBy(i) { // the road tile a building opens onto
  if (W.road.has(i)) return i; const w = snap.map.w, x = i % w, y = (i - x) / w;
  for (let r = 1; r < 4; r++) for (let d = -r; d <= r; d++) for (const [a, b] of [[d, r], [d, -r], [r, d], [-r, d]]) { const j = (y + b) * w + x + a; if (W.road.has(j)) return j; }
  return -1;
}
function route(a, b) { // breadth first over the road tiles
  if (a < 0 || b < 0) return null; if (a === b) return [a]; const from = new Map([[a, -1]]), q = [a];
  for (let h = 0; h < q.length; h++) for (const n of W.road.get(q[h]).next) if (!from.has(n)) { from.set(n, q[h]); if (n === b) { const out = [b]; for (let k = q[h]; k !== -1; k = from.get(k)) out.push(k); return out.reverse(); } q.push(n); }
  return null;
}
class Actor {
  constructor(p) { this.p = p; const v = hash(p.id); Object.assign(this, { c: pick(COL, v), h: p.age > 62 ? "#a9a9a6" : pick(HAIR, hash(p.id + 1)), s: pick(SKIN, hash(p.id + 2)), paint: pick(CAR, hash(p.id + 3)), size: p.age < 18 ? clamp(0.5 + p.age * 0.028, 0.55, 1) : 1, ph: v * 6, ry: 0, x: 0, z: 0, y: 0, inside: true, wait: v * 14, path: null, leg: 0, off: v < 0.5 ? 1.66 : -1.66 }); this.place = tileOf(p.home); this.rest(); }
  get X() { return this.x; } get Z() { return this.z; }
  rest() { const b = W.at.get(this.place); if (b) { this.x = b.X; this.z = b.Z; } else { const r = [...W.road.values()][this.p.id % Math.max(1, W.road.size)]; if (r) { this.x = r.X + 1.66; this.z = r.Z; this.place = r.y * snap.map.w + r.x; } } }
  plan() { // home and job are the city's; the rest is a stroll
    const day = hour > 7 && hour < 17.5, night = hour > 22 || hour < 6, home = tileOf(this.p.home), job = tileOf(this.p.job); let to = -1; const r = Math.random();
    if (night && r < 0.8) to = home; else if (day && job >= 0 && r < 0.6) to = job; else if (r > 0.86) to = home; else { const go = W.builds.filter((b) => b.kind === "park" || b.kind === "com" || b.kind === "hall" || b.custom || (b.kind === "school" && this.p.age < 18)); if (go.length) to = pick(go).i; }
    this.wait = 5 + Math.random() * (night ? 60 : 16); if (to < 0 || to === this.place) return;
    const path = route(roadBy(this.place), roadBy(to)); if (!path) return;
    this.to = to; this.path = path; this.leg = 0; this.t = 0; this.drive = this.p.age >= 18 && path.length > 9 && hash(this.p.id + 5) < 0.55; this.v = this.drive ? 3.4 + hash(this.p.id) * 1.4 : (0.75 + hash(this.p.id + 9) * 0.5) * (this.p.age > 65 ? 0.75 : 1); this.inside = false;
    const r0 = W.road.get(path[0]), b = W.at.get(this.place); if (b) { this.x = lerp(b.X, r0.X, 0.55); this.z = lerp(b.Z, r0.Z, 0.55); }
  }
  goal() { const a = W.road.get(this.path[this.leg]), b = W.road.get(this.path[Math.min(this.leg + 1, this.path.length - 1)]); let dx = Math.sign(b.X - a.X), dz = Math.sign(b.Z - a.Z); if (!dx && !dz) { dx = this.dx || 0; dz = this.dz || 1; } this.dx = dx; this.dz = dz; const o = this.drive ? 0.66 : this.off; return [lerp(a.X, b.X, this.t) - dz * o, lerp(a.Z, b.Z, this.t) + dx * o]; }
  step(dt, hold) {
    this.moving = false;
    if (this.stage) { this.stage.t -= dt; if (this.stage.t > 0) return; this.stage = null; this.wait = 0; this.inside = true; }
    if (!this.path) { this.wait -= dt; if (this.wait < 0) this.plan(); return; }
    if (hold) return;
    this.t += (dt * this.v) / L; if (this.t >= 1) { this.t = 0; this.leg++; }
    if (this.leg >= this.path.length - 1) { this.path = null; this.place = this.to; const b = W.at.get(this.to); this.inside = !(b && b.kind === "park"); if (b && this.inside) { this.x = b.X; this.z = b.Z; } else if (b) { this.x = b.X + 1.2 - hash(this.p.id) * 2.2; this.z = b.Z + 1.3 - hash(this.p.id + 4) * 2.2; this.drive = false; } this.wait = 6 + Math.random() * 22; return; }
    const [gx, gz] = this.goal(), dx = gx - this.x, dz = gz - this.z, d = Math.hypot(dx, dz), m = Math.min(d, this.v * dt * 1.7);
    if (d > 0.001) { this.x += (dx / d) * m; this.z += (dz / d) * m; let w = Math.atan2(dx, dz) - this.ry; w = Math.atan2(Math.sin(w), Math.cos(w)); this.ry += w * Math.min(1, dt * 7); }
    const r = W.road.get(this.path[this.leg]); this.y = r ? r.up : 0; this.moving = true;
  }
}
function syncFolk() {
  for (const id of actors.keys()) if (!folk.has(id)) actors.delete(id);
  for (const p of folk.values()) { if (p.age < 3) continue; const a = actors.get(p.id); if (a) a.p = p; else actors.set(p.id, new Actor(p)); }
  list = [...actors.values()]; const n = list.length;
  for (const a of list) { smooth.torso.add(a.c, 0, 0, 0); smooth.head.add(a.s, 0, 0, 0); smooth.hair.add(a.h, 0, 0, 0); smooth.car.add(a.paint, 0, 0, 0); smooth.cabin.add("#aebfc4", 0, 0, 0); for (let k = 0; k < 2; k++) { smooth.legs.add("#3a3d42", 0, 0, 0); smooth.arms.add(a.c, 0, 0, 0); smooth.front.add("#fff", 0, 0, 0); smooth.rear.add("#fff", 0, 0, 0); } for (let k = 0; k < 4; k++) smooth.wheel.add("#1d1f21", 0, 0, 0); }
  for (const g of Object.values(smooth)) g.build();
  return n;
}
function drawFolk(t) {
  const H = -99, S = smooth;
  list.forEach((a, i) => {
    const foot = !a.inside && !a.drive, car = !a.inside && a.drive, c = Math.cos(a.ry), s = Math.sin(a.ry), y = a.y + 0.05, k = a.size;
    if (foot) { const w = a.moving && !paused ? Math.sin(t * 9 + a.ph) : 0, up = y + Math.abs(w) * 0.015;
      S.torso.put(i, a.x, up + 0.2 * k, a.z, a.ry, 0.24 * k, 0.28 * k, 0.17 * k); S.head.put(i, a.x, up + 0.56 * k, a.z, a.ry, 0.17, 0.18, 0.17); S.hair.put(i, a.x, up + 0.56 * k + 0.015, a.z, a.ry, 0.19, 0.2, 0.19);
      for (let n = 0; n < 2; n++) { const o = (n ? 0.05 : -0.05) * k, b = (n ? 0.13 : -0.13) * k, f = w * (n ? 0.05 : -0.05); S.legs.put(i * 2 + n, a.x + c * o + s * f, y, a.z - s * o + c * f, a.ry, 0.07 * k, 0.24 * k, 0.08 * k, (n ? -1 : 1) * w * 0.35); S.arms.put(i * 2 + n, a.x + c * b - s * f, up + 0.24 * k, a.z - s * b - c * f, a.ry, 0.05 * k, 0.22 * k, 0.06 * k, (n ? 1 : -1) * w * 0.4); }
    } else { S.torso.put(i, 0, H, 0); S.head.put(i, 0, H, 0); S.hair.put(i, 0, H, 0); for (let n = 0; n < 2; n++) { S.legs.put(i * 2 + n, 0, H, 0); S.arms.put(i * 2 + n, 0, H, 0); } }
    if (car) { const at = (u, v) => [a.x + c * u + s * v, a.z - s * u + c * v]; S.car.put(i, a.x, y + 0.11, a.z, a.ry, 0.68, 0.28, 1.45); const [p, q] = at(0, -0.06); S.cabin.put(i, p, y + 0.38, q, a.ry, 0.6, 0.24, 0.78);
      for (let n = 0; n < 4; n++) { const [e, f] = at(n % 2 ? 0.33 : -0.33, n < 2 ? 0.45 : -0.45); S.wheel.put(i * 4 + n, e, y + 0.13, f, a.ry, 0.1, 0.26, 0.26); } for (let n = 0; n < 2; n++) { const u = n ? 0.22 : -0.22, [e, f] = at(u, 0.725), [g, h] = at(u, -0.725); S.front.put(i * 2 + n, e, y + 0.21, f, a.ry, 0.13, 0.1, 0.04); S.rear.put(i * 2 + n, g, y + 0.21, h, a.ry, 0.12, 0.08, 0.04); }
    } else { S.car.put(i, 0, H, 0); S.cabin.put(i, 0, H, 0); for (let n = 0; n < 4; n++) S.wheel.put(i * 4 + n, 0, H, 0); for (let n = 0; n < 2; n++) { S.front.put(i * 2 + n, 0, H, 0); S.rear.put(i * 2 + n, 0, H, 0); } }
  });
  for (const g of Object.values(S)) g.done();
}

// ------------------------------------------------------------- day and night
const SKY = [[0, "#10182c", "#2a3a63", "#1a2032", 0.6, 0.4], [5, "#24304e", "#5a5f8a", "#1b2030", 0.6, 0.4], [6.8, "#eab59a", "#ffd0a0", "#5a5a50", 0.95, 1.5], [9, "#a9d3e2", "#fff3dc", "#7d8a66", 1.5, 2.6], [15, "#a5d2e4", "#fff6e6", "#7d8a66", 1.55, 2.7], [17.8, "#e8c39d", "#ffbe84", "#6d6a58", 1.15, 2.3], [19.4, "#7d6a86", "#e08a6c", "#3b3a4a", 0.75, 0.8], [21, "#172038", "#3a4a78", "#1c2234", 0.62, 0.42], [24, "#10182c", "#2a3a63", "#1a2032", 0.6, 0.4]].map((k) => [k[0], new T.Color(k[1]), new T.Color(k[2]), new T.Color(k[3]), k[4], k[5]]);
const PHASE = { morning: 8.2, work: 13, evening: 18.6, night: 22 }; let hour = 13, live = true;
let sky = { grey: 0, white: 0 }; // how overcast, and how snowed in
const DULL = { cloudy: 0.45, rain: 0.75, storm: 1, fog: 0.85, snow: 0.6, frost: 0.15 };
/* Rain and snow fall around whatever the camera looks at. */
const drops = 1400, fall = new T.BufferGeometry(), dropAt = new Float32Array(drops * 3);
for (let i = 0; i < drops; i++) { dropAt[i * 3] = Math.random(); dropAt[i * 3 + 1] = Math.random(); dropAt[i * 3 + 2] = Math.random(); }
fall.setAttribute("position", new T.BufferAttribute(new Float32Array(drops * 3), 3));
const dropM = new T.PointsMaterial({ color: "#fff", size: 0.2, transparent: true, opacity: 0.85, depthWrite: false }), dropP = new T.Points(fall, dropM); dropP.frustumCulled = false; dropP.visible = false; scene.add(dropP);
function weather(t) {
  const k = (snap.weather || {}).kind, snow = k === "snow", wet = k === "rain" || k === "storm"; dropP.visible = (snow || wet) && !calm; if (!dropP.visible) return;
  const o = mode === "orbit" ? O : V, R = mode === "orbit" ? clamp(O.dist * 0.8, 10, 110) : 26, p = fall.attributes.position, v = snow ? 0.05 : 0.9; dropM.size = (snow ? 0.011 : 0.01) * R; dropM.color.set(snow ? "#fff" : "#dcecf8");
  for (let i = 0; i < drops; i++) { const y = (((dropAt[i * 3 + 1] - t * v * (0.7 + dropAt[i * 3] * 0.6)) % 1) + 1) % 1; p.setXYZ(i, o.x + (dropAt[i * 3] - 0.5) * 2 * R + (snow ? Math.sin(t + i) * 0.02 * R : 0), y * R * 0.9, o.z + (dropAt[i * 3 + 2] - 0.5) * 2 * R); }
  p.needsUpdate = true;
}
function rulesBox(all) {
  const now = all.filter((r) => r.status === "stands");
  return [h3("The town's own rules"), now.length ? now.map((r) => el("div", { class: "list" }, el("b", null, r.text), p_(`By ${r.by}, ${r.since}. ${r.for} for, ${r.against} against, broken ${r.broken} ${r.broken === 1 ? "time" : "times"}.`, "sub"))) : p_("There are none at the moment.", "sub"),
    all.filter((r) => r.status !== "stands").slice(0, 4).map((r) => p_(`No longer holds: ${r.text} (${r.why})`, "sub"))];
}
function rolesBox(c) {
  const id = (n) => [...folk.values()].find((p) => p.id === n);
  return [h3("Roles"), (c.roles || []).length ? c.roles.map((r) => el("div", { class: "list" }, el("div", null, id(r.person) ? el("button", { style: { font: "inherit", fontWeight: "700", color: "inherit", background: "none", border: "0", padding: "0", textDecoration: "underline", cursor: "pointer" }, on: { click: () => visit(r.person) } }, r.name) : el("b", null, r.name), `, ${r.title}`), p_(`${r.what}${r.where ? " At " + r.where + "." : ""}`, "sub"))) : p_("Nobody has taken up a role yet.", "sub"),
    (c.open || []).length ? [h3("Nobody does this yet"), c.open.map((v) => p_(v[0].toUpperCase() + v.slice(1), "sub"))] : null];
}
function seenBox(c, n) { return (c.lately || []).slice(0, n).map((x) => el("div", { class: "list" }, el("span", { class: "sub" }, x.date), el("div", null, el("b", null, x.who), x.as ? `, ${x.as}` : ""), p_(x.did), x.answer ? p_(x.answer, "sub") : null)); }
function planBox(a) {
  const p = a.now, past = (a.past || []).slice(0, 4);
  return [h3("The town's plan"), p ? [p_(el("b", null, p.title)), p_(`${p.what} It was ${p.by}'s idea.`, "sub"),
    el("progress", { max: 100, value: p.percent, style: { width: "100%", accentColor: "#c4321f" }, "aria-label": "Help found so far" }),
    p_(`${p.percent}% of the help it needs. ${p.helpers} households joined in, ${p.against} ${p.against === 1 ? "is" : "are"} against. Until ${p.until}.`, "sub"),
    p.ideas.map((i) => el("div", null, el("b", null, i.from + ": "), i.text))] : p_("The town has no plan at the moment.", "sub"),
  past.map((x) => p_(`${x.title}: ${{ complete: "done", fail: "never finished", shelved: "dropped" }[x.status]}, ${x.ended}.`, "sub"))];
}
function setWeather() {
  const k = (snap.weather || {}).kind; sky = { grey: DULL[k] || 0, white: k === "snow" ? 0.75 : k === "frost" ? 0.35 : 0 };
  for (const [g, f] of [[G.turf, 1.7], [G.roof, 1], [G.hip, 1], [G.wedge, 1], [G.dome, 0.7], [G.spire, 0.7], [G.pine, 0.55], [G.leaf, 0.45], [G.pave, 0.35]]) { g.mat.emissive.set("#dfe8f2"); g.mat.emissiveIntensity = 0; g.snow = f; }
  scene.fog.near = k === "fog" ? 20 : 300; scene.fog.far = k === "fog" ? 190 : 900; light(hour);
}
function light(h) {
  hour = h; let i = 0; while (SKY[i + 1][0] < h) i++; const a = SKY[i], b = SKY[i + 1], t = (h - a[0]) / (b[0] - a[0]), bg = a[1].clone().lerp(b[1], t);
  const day_ = clamp(Math.min(h - 6, 20 - h) / 2, 0, 1); bg.lerp(C.set("#8b96a1").multiplyScalar(0.25 + 0.75 * day_), sky.grey * 0.75);
  for (const g of Object.values(G)) if (g.snow) g.mat.emissiveIntensity = sky.white * g.snow * (0.12 + 0.55 * day_);
  scene.background = bg; scene.fog.color.copy(bg); sun.color.copy(a[2]).lerp(b[2], t); hemi.groundColor.copy(a[3]).lerp(b[3], t); hemi.color.copy(bg).lerp(C.set("#fff"), 0.55); hemi.intensity = lerp(a[4], b[4], t) * 1.45; sun.intensity = lerp(a[5], b[5], t) * (1 - sky.grey * 0.72);
  const day = h > 6 && h < 19.5, u = day ? (h - 6) / 13.5 : ((h + 24 - 19.5) % 24) / 10.5, g = Math.PI * u, R = (W.R || 100) * 1.7; sun.position.set(Math.cos(g) * R, Math.max(R * 0.2, Math.sin(g) * R), R * 0.45); table.material.color.copy(bg).multiplyScalar(0.62);
  const n = clamp(Math.min(Math.abs(h - 12.6) - 5, 2) / 1.6, 0, 1); litM.color.set("#8fb0ba").lerp(C.set("#ffd47a"), n); dimM.color.set("#7d9ca6").lerp(C.set("#1d2735"), n); lampM.color.set("#dfe3dc").lerp(C.set("#ffe6a8"), n);
  $("hour").value = h; $("clock").textContent = String(Math.floor(h) % 24).padStart(2, "0") + ":" + String(Math.floor((h % 1) * 60)).padStart(2, "0");
}

// ------------------------------------------------------------------- camera
let paused = calm, mode = "orbit", sel = null, follow = null, fly = null;
const O = { x: 0, y: -4, z: 0, yaw: 0.5, pit: 0.5, dist: 120 }, V = { x: 0, y: 4, z: 20, yaw: Math.PI, pit: -0.1 }, keys = new Set();
const HINT = { orbit: "Drag to turn, scroll to zoom, right-drag to move. Click a person, car or building.", fly: "W A S D to fly, Q and E for down and up, drag to look. Hold Shift to go faster.", walk: "W A S D to walk the streets, drag to look around." };
if (say_) ["orbit", "fly", "walk"].forEach((m, i) => { HINT[m] = say_.hints[i]; });
for (const [m, t] of ["orbit", "fly", "walk"].map((m, i) => [m, (say_ ? say_.modes : ["Orbit", "Fly", "Walk"])[i]])) $("modes").append(el("button", { "data-m": m, on: { click: () => setMode(m) } }, t));
function setMode(m) {
  if (m !== "orbit" && mode === "orbit") { V.x = cam.position.x; V.y = cam.position.y; V.z = cam.position.z; const d = new T.Vector3(); cam.getWorldDirection(d); V.yaw = Math.atan2(d.x, d.z); V.pit = Math.asin(d.y); follow = null; }
  if (m === "walk" && W.road.size) { let best = null, bd = 1e9; for (const r of W.road.values()) { const d = Math.hypot(r.X - O.x, r.Z - O.z) - (r.next.length === 2 ? 2 : 0); if (d < bd) { bd = d; best = r; } } const n = W.road.get(best.next[0]) || best, dx = Math.sign(n.X - best.X), dz = Math.sign(n.Z - best.Z); V.x = best.X - dz * 1.2; V.z = best.Z + dx * 1.2; V.yaw = Math.atan2(dx, dz); V.pit = 0.06; }
  if (m === "orbit" && mode !== "orbit") { O.x = clamp(V.x + Math.sin(V.yaw) * 12, W.x0, W.x1); O.z = clamp(V.z + Math.cos(V.yaw) * 12, W.z0, W.z1); O.y = 1; O.yaw = V.yaw + Math.PI; O.pit = 0.5; O.dist = 26; }
  mode = m; fly = null; for (const b of $("modes").children) b.setAttribute("aria-pressed", b.dataset.m === m); $("hint").textContent = HINT[m] + (paused && !STILL ? " Press Play to set the city moving." : ""); $("pad").classList.toggle("on", m !== "orbit");
}
for (const [k, n, s] of [["q", "Down", "⤓"], ["w", "Forward", "↑"], ["e", "Up", "⤒"], ["a", "Left", "←"], ["s", "Back", "↓"], ["d", "Right", "→"]]) { const off = () => keys.delete(k); $("pad").append(el("button", { "aria-label": say_ ? say_.pad[k] : n, on: { pointerdown: (e) => { e.preventDefault(); keys.add(k); }, pointerup: off, pointerleave: off, pointercancel: off } }, s)); }
/* The side from which something can be seen with the fewest buildings in the way, nearest to where the camera is now. */
function openSide(x, z, dist, pit, y) {
  let best = O.yaw, least = 1e9; const near = W.builds.filter((b) => { const d = Math.hypot(b.X - x, b.Z - z); return d > 1 && d < dist + 4; });
  for (let n = 0; n < 16; n++) {
    const turn = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * (Math.PI / 8), a = O.yaw + turn; let cost = Math.abs(turn) * 0.25;
    for (let r = 2; r <= dist; r += 1) { const px = x + Math.sin(a) * Math.cos(pit) * r, pz = z + Math.cos(a) * Math.cos(pit) * r, py = y + Math.sin(pit) * r; if (near.some((b) => Math.abs(b.X - px) < 2 && Math.abs(b.Z - pz) < 2 && b.h > py)) cost += 1; }
    if (cost < least) { least = cost; best = a; }
  }
  return best;
}
function goTo(x, z, dist = 14, pit = 0.42, y = 0.6) { if (mode !== "orbit") setMode("orbit"); const to = { x, y, z, dist, pit, yaw: openSide(x, z, dist, pit, y) }; if (calm) Object.assign(O, to); else fly = { from: { ...O }, to, t: 0 }; }
const pts = new Map(); let moved = 0, pinch = null, hoverAt = null;
const pan = (dx, dy) => { const k = O.dist * 0.0016, c = Math.cos(O.yaw), s = Math.sin(O.yaw); O.x = clamp(O.x - (c * dx + s * dy) * k, W.x0, W.x1); O.z = clamp(O.z + (s * dx - c * dy) * k, W.z0, W.z1); follow = null; fly = null; };
const zoom = (f) => { O.dist = clamp(O.dist * f, 3, 420); };
cv.addEventListener("pointerdown", (e) => { cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY, e.button || e.shiftKey ? 1 : 0]); moved = pts.size > 1 ? 99 : 0; pinch = null; cv.classList.add("drag"); });
cv.addEventListener("pointermove", (e) => {
  const p = pts.get(e.pointerId); if (!p) { hoverAt = [e.offsetX, e.offsetY, e.pointerType]; return; }
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (moved < 5) return;
  if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (mode === "orbit") { pan(dx / 2, dy / 2); if (pinch) zoom(pinch / d); } pinch = d; return; }
  if (mode === "orbit") { if (p[2]) pan(dx, dy); else { O.yaw -= dx * 0.006; O.pit = clamp(O.pit + dy * 0.005, 0.06, 1.5); fly = null; } } else { V.yaw -= dx * 0.004; V.pit = clamp(V.pit - dy * 0.004, -1.4, 1.4); }
});
for (const n of ["pointerup", "pointercancel"]) cv.addEventListener(n, (e) => { pts.delete(e.pointerId); pinch = null; cv.classList.remove("drag"); if (n === "pointerup" && moved < 6) { const h = hit(e.offsetX, e.offsetY); if (h) select(h); else close(); } });
cv.addEventListener("contextmenu", (e) => e.preventDefault());
cv.addEventListener("pointerleave", () => { $("tip").hidden = true; });
cv.addEventListener("wheel", (e) => { e.preventDefault(); if (mode === "orbit") { zoom(Math.exp(e.deltaY * 0.0011)); fly = null; } else if (mode === "fly") { const k = -e.deltaY * 0.02; V.x += Math.sin(V.yaw) * k; V.z += Math.cos(V.yaw) * k; } }, { passive: false });
const KM = { arrowup: "w", arrowdown: "s", arrowleft: "a", arrowright: "d" }, keyOf = (e) => KM[e.key.toLowerCase()] || e.key.toLowerCase();
cv.addEventListener("keydown", (e) => { const k = keyOf(e); if (["w", "a", "s", "d", "q", "e", "shift"].includes(k) && !e.ctrlKey && !e.metaKey) { keys.add(k); e.preventDefault(); } if (k === "escape") close(); });
addEventListener("keyup", (e) => keys.delete(keyOf(e))); addEventListener("blur", () => keys.clear());
function moveCam(dt) {
  const has = (k) => (keys.has(k) ? 1 : 0), f = has("w") - has("s"), r = has("d") - has("a"), u = has("e") - has("q");
  if (mode === "orbit") {
    if (f || r) pan(-r * dt * 520, f * dt * 520); if (u) zoom(1 - u * dt);
    if (fly) { fly.t = Math.min(1, fly.t + dt / 1.3); const t = fly.t * fly.t * (3 - 2 * fly.t); for (const k in fly.to) O[k] = lerp(fly.from[k], fly.to[k], t); if (fly.t === 1) fly = null; }
    if (follow) { const k = 1 - Math.exp(-dt * 5); if (fly) { fly.to.x = follow.X; fly.to.z = follow.Z; } else { O.x = lerp(O.x, follow.X, k); O.z = lerp(O.z, follow.Z, k); } if (follow.ride && !follow.inside) { let w = follow.ry + Math.PI - O.yaw; w = Math.atan2(Math.sin(w), Math.cos(w)); O.yaw += w * Math.min(1, dt * 2.5); } }
    const c = Math.cos(O.pit); cam.position.set(O.x + Math.sin(O.yaw) * c * O.dist, Math.max(0.35, O.y + Math.sin(O.pit) * O.dist), O.z + Math.cos(O.yaw) * c * O.dist); cam.lookAt(O.x, O.y, O.z);
  } else {
    const sp = (mode === "walk" ? 3.2 : 15) * (keys.has("shift") ? 2.6 : 1) * dt, s = Math.sin(V.yaw), c = Math.cos(V.yaw), x = V.x + (s * f - c * r) * sp, z = V.z + (c * f + s * r) * sp, tile = (x, z) => Math.floor(z / L + W.cz) * snap.map.w + Math.floor(x / L + W.cx);
    const free = (x, z) => { if (mode !== "walk") return true; const b = W.at.get(tile(x, z)); return !b || b.kind === "park" || !b.level && !b.custom && ["res", "com", "ind"].includes(b.kind) || Math.max(Math.abs(b.X - x), Math.abs(b.Z - z)) > 1.8; };
    const e = mode === "walk" ? 0 : 60; if (free(x, V.z)) V.x = clamp(x, W.x0 - e, W.x1 + e); if (free(V.x, z)) V.z = clamp(z, W.z0 - e, W.z1 + e);
    if (mode === "fly") V.y = clamp(V.y + (u + Math.sin(V.pit) * f) * sp, 0.6, 160); else { const q = W.road.get(tile(V.x, V.z)); V.y = 0.64 + (q ? q.up : 0); } cam.position.set(V.x, V.y, V.z); const k = Math.cos(V.pit); cam.lookAt(V.x + s * k, V.y + Math.sin(V.pit), V.z + c * k);
  }
}

// ------------------------------------------------------- picking and the card
const ray = new T.Raycaster(), mouse = new T.Vector2(), V3 = new T.Vector3(); let vw = 1, vh = 1;
const screen = (x, y, z) => { V3.set(x, y, z).project(cam); return V3.z > 1 ? null : [((V3.x + 1) / 2) * vw, ((1 - V3.y) / 2) * vh]; };
function hit(px, py) {
  ray.setFromCamera(mouse.set((px / vw) * 2 - 1, 1 - (py / vh) * 2), cam); const g = SOLID.map((m) => { const o = ray.intersectObject(m.mesh).find((q) => m.ref[q.instanceId]); return o && { distance: o.distance, ref: m.ref[o.instanceId] }; }), h = [craft.hit(ray), ...g].filter(Boolean).sort((a, b) => a.distance - b.distance)[0], wall = h ? h.distance : 1e9; let best = null, bd = 1;
  if (!STILL) for (const a of list) { if (a.inside) continue; const y = a.y + 0.3, s = screen(a.x, y, a.z); if (!s) continue; const far = cam.position.distanceTo(V3.set(a.x, y, a.z)); if (far > wall + 1.2) continue; const d = Math.hypot(s[0] - px, s[1] - py) / clamp(((a.drive ? 1 : 0.5) * vh) / far, 11, 90); if (d < bd) { bd = d; best = a; } }
  return best || (h ? h.ref : null);
}
const isPerson = (o) => o instanceof Actor;
const nameOf = (o) => (isPerson(o) ? (o.drive && !o.inside ? o.p.name + ", driving" : o.p.name) : o.label);
const face = (p) => { const a = actors.get(p.id), s = el("span", { class: "face", style: { background: a ? a.c : "#15408f" } }); s.textContent = p.name.split(" ").map((n) => n[0]).slice(0, 2).join(""); if (a && ["#e3ddd0", "#d9a441"].includes(a.c)) s.style.color = "#131a26"; return s; };
const dl = (...rows) => el("dl", null, rows.filter(Boolean).map(([k, v]) => [el("dt", null, k), el("dd", null, String(v))]));
const row = (p) => el("button", { class: "row", on: { click: () => visit(p.id) } }, face(p), el("span", null, el("b", null, p.name), el("br"), el("span", { class: "sub" }, `${p.age < 18 ? "child, " + p.age : p.trade}, ${p.mood}`)), el("span", { class: "meter", title: "Happiness " + p.happiness }, el("i", { style: { width: p.happiness + "%" } })));
const btn = (t, f, main) => el("button", { class: "btn" + (main ? " main" : ""), on: { click: f } }, t);
const showCard = (...k) => { const c = $("card"); c.replaceChildren(el("button", { id: "x", "aria-label": say_ ? say_.close : "Close", on: { click: close } }, "×"), ...k.flat(Infinity).filter(Boolean)); c.hidden = false; c.scrollTop = 0; };
const place = (i) => { const b = W.at.get(i); return b ? b.label.toLowerCase() : "street"; };
function select(o) { sel = o; follow = null; stay = 0; if (STILL) { const p = STILL.places[o.creature ? "c:" + o.creature.id : "b:" + o.kind]; showCard(el("h2", { style: { paddingRight: "40px" } }, cap(o.label)), p && p[1] ? p_(p[1]) : null, o.creature ? null : aboutBuilding(o)); } else if (isPerson(o)) personCard(o); else if (o.creature) showCard(el("h2", null, cap(o.name)), p_(o.creature.description || "", "sub"), dl(["Seen to", (o.creature.behaviours || []).join(", ")])); else buildingCard(o); }
/* On the public website: what an ordinary building is for, and how many people it means something to. No names. */
function aboutBuilding(b) {
  const A = say_.about, t = Object.hasOwn(A, b.kind) && !b.custom ? A[b.kind] : null, count = (n, [one, many]) => (n ? (n === 1 ? one : many.replace("%d", n)) : null), all = [...folk.values()];
  return [t ? p_(Array.isArray(t) ? t[clamp(b.level, 0, 3)] : t) : null, ...[count(all.filter((p) => tileOf(p.home) === b.i).length, A.live), count(all.filter((p) => p.head && tileOf(p.job) === b.i).length, A.work), b.dark ? A.dark : null].filter(Boolean).map((x) => p_(x, "sub"))];
}
function close() { sel = null; follow = null; $("card").hidden = true; }
function whereabouts(a) { if (!a.path) return a.inside ? "Indoors, at the " + place(a.place) : "Out in the " + place(a.place); return (a.drive ? "Driving to the " : "Walking to the ") + (a.to === tileOf(a.p.home) ? place(a.to) + ", home" : a.to === tileOf(a.p.job) ? place(a.to) + ", to work" : place(a.to)); }
const talks = new Map(); // what a visitor and a resident said; kept in this page only
function personCard(a) {
  const p = a.p, where = el("p", { class: "sub", id: "where" }, whereabouts(a)), said = talks.get(p.id) || [];
  const log = el("div", { class: "talk", "aria-live": "polite" }), lines = el("div", { style: { display: "grid", gap: "6px" } });
  const line = (q, r) => { lines.append(p_(q, "you"), r); };
  said.forEach(([q, r]) => line(q, p_(r)));
  const input = el("input", { id: "q", maxlength: "300", placeholder: `Ask ${p.name.split(" ")[0]} something`, "aria-label": "Your question", autocomplete: "off" }), send = el("button", { class: "btn main" }, "Ask");
  input.addEventListener("focus", () => post("/api/wake", { person: p.id }).catch(() => {}), { once: true });
  const form = el("form", null, input, send); form.addEventListener("submit", (e) => { e.preventDefault(); const q = input.value.trim(); if (!q || send.disabled) return; input.value = ""; const r = p_("…"); line(q, r); r.scrollIntoView({ block: "nearest" }); send.disabled = true; ask(a, q, r).finally(() => { send.disabled = false; input.focus({ preventScroll: true }); }); });
  log.append(lines, p.age < 4 ? p_("Too young to answer.", "sub") : street.can_ask ? form : p_("Questions are switched off.", "sub"));
  showCard(el("div", { class: "top" }, face(p), el("div", null, el("h2", null, p.name), el("p", { class: "sub" }, `${p.age}, ${p.age < 18 ? "child" : p.trade}. Feeling ${p.mood}.${p.role ? " Known as " + p.role + "." : ""}`))),
    p.thought ? el("blockquote", null, `“${p.thought}”`, p.head ? null : el("span", { class: "sub", style: { display: "block" } }, "said at home")) : null, where,
    dl(["Happiness", p.happiness + " of 100"], ["Thinks with", p.family]),
    el("div", { class: "acts" }, btn(a.drive && !a.inside ? "Ride along" : "Follow", () => { follow = a; a.ride = a.drive && !a.inside; if (a.inside) goTo(a.x, a.z, 24, 0.7, 1.5); else goTo(a.x, a.z, a.ride ? 5 : 6.5, 0.32, 0.6); }, true), p.home ? btn("Show home", () => { const b = W.at.get(tileOf(p.home)); if (b) { select(b); goTo(b.X, b.Z, 17, 0.45, 1.2); } }) : null, btn("Life so far", () => biography(p))), log);
}
async function ask(a, q, out) {
  const p = a.p, said = talks.get(p.id) || [], STATE = { heard: "…", waiting: "One moment, the city is thinking…", loading: `${p.name.split(" ")[0]} stops and gathers their thoughts…`, thinking: "…" };
  a.held = performance.now() + 60000; let text = "", bad = "";
  try {
    const r = await post("/api/ask", { person: p.id, question: q, history: said.slice(-4) });
    if (!r.ok) { const e = await r.json().catch(() => ({})); bad = { busy: "They are listening to somebody else. Try again in a moment.", limit: "Everybody has answered enough questions for this hour.", gone: "They have left the city.", vacation: "They are on vacation. Ask again when the city is back." }[e.error] || "They did not catch that."; }
    else { const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) { const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); const parts = buf.split("\n"); buf = parts.pop();
        for (const l of parts) { if (!l) continue; const m = JSON.parse(l); if (m.text) { text += m.text; out.textContent = text; } else if (m.state && !text) out.textContent = STATE[m.state] || "…"; else if (m.error) bad = m.error === "vacation" ? "They just left on vacation." : "No answer came. The model server could not be reached."; } } }
  } catch (e) { bad = "No answer came. The city could not be reached."; }
  text = text.trim().replace(/^["“]|["”]$/g, "");
  if (text) { out.textContent = text; said.push([q, text]); talks.set(p.id, said.slice(-8)); if (!a.inside) bubble(a, text, 4 + text.length / 14); } else out.textContent = bad || "They say nothing.";
  a.held = performance.now() + 6000;
}
async function biography(p) {
  open_("bio"); panel.replaceChildren(el("h2", null, p.name), p_("Looking it up…", "sub"));
  try { const d = await getJSON("/api/person/" + p.id + "?limit=60"); if (tab !== "bio") return; panel.replaceChildren(el("h2", null, p.name), p_(`Born ${d.born}. Lives with ${folkOf(p).length - 1 || "nobody"}${folkOf(p).length > 1 ? " others" : " else"}.`, "sub"), ...d.biography.map((e) => el("div", { class: "list" }, el("span", { class: "sub" }, e.date), e.summary))); } catch (e) { panel.append(p_("Not found.")); }
}
const folkOf = (p) => [...folk.values()].filter((q) => q.hh === p.hh);
async function buildingCard(b) {
  const m = snap.map, live_ = [...folk.values()].filter((p) => tileOf(p.home) === b.i), work = [...folk.values()].filter((p) => p.head && tileOf(p.job) === b.i), more = el("div");
  showCard(el("h2", { style: { paddingRight: "40px" } }, b.label), b.custom ? p_((((snap.world || {}).new_kinds || []).find((k) => k.key === b.kind) || {}).description || "", "sub") : null,
    dl(["Land value", Math.round(m.overlays.land_value[b.i])], ["Pollution", Math.round(m.overlays.pollution[b.i])], ["Crime", Math.round(m.overlays.crime[b.i])], b.dark ? ["Power", "cut off"] : null),
    el("div", { class: "acts" }, btn("Go there", () => goTo(b.X, b.Z, b.h > 4 ? 20 : 14, 0.42, 1.2), true)),
    live_.length ? [el("h3", { style: { margin: "14px 0 4px", fontSize: "16px" } }, "Lives here"), live_.map(row)] : null, work.length ? [el("h3", { style: { margin: "14px 0 4px", fontSize: "16px" } }, "Works here"), work.map(row)] : null, more);
  try { const ev = await getJSON(`/api/events?x=${b.x}&y=${b.y}&limit=5`); if (sel === b && ev.length) more.append(el("h3", { style: { margin: "14px 0 4px", fontSize: "16px" } }, "Happened here"), ...ev.map((e) => el("div", { class: "list" }, el("span", { class: "sub" }, e.date), e.summary))); } catch (e) { /* the card is complete without it */ }
}
function visit(id) { const a = actors.get(id); if (!a) return; select(a); goTo(a.x, a.z, a.inside ? 24 : 7, a.inside ? 0.7 : 0.38, a.inside ? 1.5 : 0.6); if (!a.stage) follow = a; a.ride = false; if (innerWidth <= 860 && app.classList.contains("wide")) $("wide").click(); }

// ------------------------------------------------------------ signs and speech
let plates = [];
function makePlates() {
  plates.forEach((q) => q.d.remove()); const many = new Map(); for (const b of W.builds) many.set(b.kind, (many.get(b.kind) || 0) + 1); // a sign on what is rare
  plates = W.builds.filter((b) => ["hall", "power", "school", "police", "fire"].includes(b.kind) || b.custom && many.get(b.kind) <= 5).sort((a, b) => (b.kind === "hall") - (a.kind === "hall") || (b.custom || 0) - (a.custom || 0)).concat(W.creatures).slice(0, 26).map((b) => { const d = el("button", { class: "plate", on: { click: () => { select(b); goTo(b.X, b.Z, 16, 0.42, Math.max(1.2, b.body ? b.body.y + b.body.top / 2 : b.custom ? b.h * 0.4 : 0)); } } }, b.label); $("bubbles").append(d); return { b, d }; });
}
function drawPlates() {
  const used = [], show = mode !== "walk" && (mode === "fly" || O.dist > 20);
  for (const { b, d } of plates) { const s = show && screen(b.X, b.h + 1.2, b.Z), w = b.label.length * 7 + 26, on = s && s[0] > w / 2 && s[0] < vw - w / 2 && s[1] > 100 && s[1] < vh - 90 && !used.some((u) => Math.abs(u[0] - s[0]) < (u[2] + w) / 2 + 4 && Math.abs(u[1] - s[1]) < 32); if (on) used.push([s[0], s[1], w]); d.style.visibility = on ? "visible" : "hidden"; if (on) d.style.transform = `translate(${s[0] - d.offsetWidth / 2}px,${s[1] - 32}px)`; }
}
let bubs = [];
function bubble(a, text, secs = 5) { bubs.filter((b) => b.a === a).forEach((b) => { b.t = 0; }); const d = el("div", { class: "bub", style: { visibility: "hidden" } }, el("b", null, a.p.name), text); $("bubbles").append(d); bubs.push({ a, d, t: secs }); }
function drawBubbles(dt) {
  bubs = bubs.filter((b) => {
    b.t -= dt; const a = b.a; if (b.t <= 0 || !actors.has(a.p.id) || a.inside) { b.d.remove(); return false; }
    const s = screen(a.x, a.y + 0.83, a.z), w = b.d.offsetWidth, off = !s || s[0] < -40 || s[0] > vw + 40 || s[1] < 0 || s[1] > vh + 60 || (mode === "walk" && Math.hypot(a.x - V.x, a.z - V.z) > 11);
    b.d.style.visibility = off ? "hidden" : "visible"; if (s) b.d.style.transform = `translate(${clamp(s[0] - w / 2, 4, vw - w - 4)}px,${s[1] - b.d.offsetHeight - 9}px)`; return true;
  });
}
/* Real conversations are acted out by the two people who had them; the rest is small talk by passers-by. */
let scenes = [], nextScene = 1, nextSay = 4;
function spot() { const ps = W.builds.filter((b) => b.kind === "park" || b.kind === "hall"); if (ps.length && Math.random() < 0.6) { const b = pick(ps), s = Math.sin(b.ry), c = Math.cos(b.ry); return [b.X + s * 1.65, b.Z + c * 1.65]; } const r = pick([...W.road.values()].filter((q) => !q.up)); return r ? [r.X + 1.66, r.Z + 0.6] : [0, 0]; }
function startScene(c) {
  const a = actors.get(c.a), b = actors.get(c.b); if (!a || !b || a === b || a.stage || b.stage || a.held > performance.now()) return null; const [x, z] = spot(), secs = c.lines.length * 4 + 4;
  [a, b].forEach((q, i) => { Object.assign(q, { stage: { t: secs }, inside: false, drive: false, path: null, y: 0, x: x + (i ? 0.42 : -0.42), z, ry: i ? -Math.PI / 2 : Math.PI / 2 }); q.place = tileOf(q.p.home); });
  const s = { c, a, b, n: 0, t: 0.6 }; scenes.push(s); return s;
}
function chatter(dt) {
  if (STILL || !$("chat").checked) return;
  scenes = scenes.filter((s) => { s.t -= dt; if (s.t > 0) return true; const l = s.c.lines[s.n++]; if (!l) return false; bubble(l.speaker === s.b.p.name ? s.b : s.a, l.text, 3.8); s.t = 4; return true; });
  nextScene -= dt; if (nextScene < 0) { nextScene = 6; if (scenes.length < 2 && street.conversations.length) startScene(pick(street.conversations)); }
  nextSay -= dt; if (nextSay < 0) { nextSay = 5; const out = list.filter((a) => !a.inside && !a.stage && !a.drive && !bubs.some((b) => b.a === a)); if (!out.length) return; const talk = new Map(street.small_talk.map((x) => [x.person, x.text])); const near = out.filter((a) => talk.has(a.p.id) || (a.p.head && a.p.thought)).sort((a, b) => Math.hypot(a.x - cam.position.x, a.z - cam.position.z) - Math.hypot(b.x - cam.position.x, b.z - cam.position.z)).slice(0, 8); const a = near.length && pick(near); if (a) bubble(a, talk.get(a.p.id) || a.p.thought, 5); }
}

// ------------------------------------------------------------------ side panel
const TABS = STILL ? [] : [["talk", "Talk"], ["paper", "Paper"], ["people", "People"], ["council", "Council"], ["stats", "Numbers"], ["world", "World"]]; let tab = "talk", paperNo = null, query = "";
for (const [k, t] of TABS) $("tabs").append(el("button", { role: "tab", "data-t": k, on: { click: () => { open_(k); draw(); panel.scrollTop = 0; } } }, t));
if (!STILL) $("tabs").append(el("button", { id: "wide", style: { marginLeft: "auto", textDecoration: "underline", textUnderlineOffset: "4px" }, on: { click: (e) => { e.target.textContent = app.classList.toggle("wide") ? "Narrow" : "Widen"; } } }, "Widen"));
function open_(k) { if (STILL) return; tab = k; for (const b of $("tabs").querySelectorAll("[role=tab]")) b.setAttribute("aria-selected", b.dataset.t === k); }
const h2 = (t) => el("h2", null, t), h3 = (t) => el("h3", null, t), none = (t) => p_(t, "sub");
const paras = (t) => String(t || "").split(/\n+/).filter(Boolean).map((x) => el("p", null, x));
const PANEL = {
  talk() {
    const conv = street.conversations.map((c) => { const a = folk.get(c.a), b = folk.get(c.b); if (!a || !b) return null; return el("button", { class: "say talk_", on: { click: () => { close(); const s = scenes.find((q) => q.c.seq === c.seq) || startScene(c); if (s) goTo(s.a.x + 0.42, s.a.z, 6, 0.32, 0.6); else visit(c.a); } } }, face(a), el("span", null, el("b", null, `${a.name} and ${b.name}`), " ", el("span", { class: "sub" }, `${c.date}${c.setting ? ", " + c.setting : ""}`), c.lines.map((l) => el("p", null, el("b", null, String(l.speaker).split(" ")[0] + ": "), l.text)), c.outcome && c.outcome !== "nothing" ? p_(`It ended in ${{ fight: "a fight", grudge: "a grudge", favour: "a favour" }[c.outcome] || c.outcome}.`, "sub") : null)); }).filter(Boolean);
    const say = [...folk.values()].filter((p) => p.head && p.thought).sort((a, b) => hash(a.id + snap.day) - hash(b.id + snap.day)).slice(0, 14).map((p) => el("button", { class: "say", on: { click: () => visit(p.id) } }, face(p), el("span", null, el("b", null, p.name), " ", el("span", { class: "sub" }, p.mood), el("p", null, p.thought))));
    const out = []; for (let i = 0; i < Math.max(conv.length, say.length); i++) out.push(say[i], conv[i]);
    return [((snap.callings || {}).lately || []).length ? [h2("Seen in town"), seenBox(snap.callings, 4), el("div", { style: { height: "20px" } })] : null, h2("What people are saying"), el("div", { class: "grid2" }, out.filter(Boolean)), out.length ? null : none("Nobody has been heard yet.")];
  },
  async paper() {
    const ix = snap.paper.index; if (!ix.length) return [h2("The newspaper"), none("The first edition comes out at the end of the first week.")];
    const n = paperNo || ix[ix.length - 1].number, ed = await getJSON("/api/newspaper/" + n), s = el("select", { "aria-label": "Edition", on: { change: (e) => { paperNo = +e.target.value; draw(); } } }, ix.slice().reverse().map((x) => { const o = el("option", { value: x.number }, `No. ${x.number}, ${x.date}`); o.selected = x.number === n; return o; }));
    return [el("div", { class: "head" }, s, el("a", { href: `/paper/${n}`, target: "_blank" }, "Full page")), el("article", { class: "paper" }, el("div", { class: "mast" }, `The ${ed.city} Courier`), el("p", { class: "sub", style: { textAlign: "center" } }, `Edition ${ed.number}, ${ed.date}. Written by ${ed.journalist}.`), el("h2", { class: "hl" }, ed.headline),
      el("div", { class: "cols" }, paras(ed.lead), ed.second_story ? [h3(ed.second_headline || ""), paras(ed.second_story)] : null, (ed.briefs || []).length ? [h3("In brief"), ed.briefs.map((b) => el("p", null, b))] : null, (ed.letters || []).length ? [h3("Letters"), ed.letters.map((l) => el("p", null, `“${l.text}” ${l.author}`))] : null, ed.editorial ? [h3("Editorial"), paras(ed.editorial)] : null))];
  },
  people() {
    const out = el("div"), f = el("input", { id: "find", value: query, placeholder: "Search by name, trade, mood or model", "aria-label": "Search residents" }), go = () => { query = f.value; const q = query.toLowerCase(), hits = [...folk.values()].filter((p) => [p.name, p.trade, p.mood, p.family].join(" ").toLowerCase().includes(q)).sort((a, b) => (a.name < b.name ? -1 : 1)); out.replaceChildren(...(hits.length ? hits.map(row) : [none("Nobody matches that.")])); }; f.addEventListener("input", go); go();
    return [h2(`${folk.size} residents`), el("div", { style: { height: "10px" } }), f, out];
  },
  council() {
    const c = snap.council, log = c.log.slice().reverse();
    return [h2(c.mayor_name ? "Mayor " + c.mayor_name : "No mayor"), p_(`In office since ${c.mayor_since}. ${snap.next_election ? (snap.next_election.early ? "The council has fallen; the city votes again on " : "Next election: ") + snap.next_election.date + ". " : ""}Council: ${c.members.map((m) => m.name).join(", ")}.`, "sub"), planBox(snap.ambition || {}), rulesBox(snap.rules || []), log.length ? null : none("The council has not met yet."), log.map((s) => [h3(`Session ${s.session}, ${s.date}`), el("div", { class: "letter" }, `“${s.statement}”`), s.proposal.map((p) => { const o = s.outcomes[p.option]; return el("div", { class: "vote" }, el("b", null, p.desc), " ", el("span", { class: "sub" }, p.cost ? "§" + fmt(p.cost) : ""), el("br"), o ? [el("span", { class: "pips", "aria-hidden": "true" }, Array.from({ length: o.yes + o.no }, (_, i) => el("i", { class: i < o.yes ? null : "n" }))), `${o.yes} for, ${o.no} against. ${o.passed ? "Passed." : "Rejected."}`] : null, p.reason ? p_(p.reason, "sub") : null); }), Object.entries(s.comments || {}).map(([w, t]) => el("p", { class: "sub", style: { marginTop: "6px" } }, el("b", null, w + ": "), t))])];
  },
  stats() {
    const s = snap.stats, fam = (snap.families || []).filter((f) => f.households), top = Math.max(1, ...fam.map((f) => f.households));
    return [h2("The city in numbers"), dl(["Jobs", `${s.employed} of ${s.jobs} filled, ${s.unemployed} looking`], ["Power", `${s.power_used} of ${s.power_cap}${s.unpowered ? ", " + s.unpowered + " cut off" : ""}`], ["Each day", `§${fmt(s.income)} in, §${fmt(s.upkeep)} out`], ["So far", `${snap.people.births} born, ${snap.people.deaths} died, ${snap.people.departed} households left`]),
      el("div", { class: "grid2" }, chart("People", "people", fmt, "--river"), chart("Treasury", "funds", (v) => "§" + fmt(v), "--good"), chart("Happiness", "happiness", fmt, "--brick"), chart("Approval of the mayor", "approval", (v) => fmt(v) + "%", "--river"), fam.length ? el("div", null, h3("Households by model family"), el("div", { class: "bars" }, fam.map((f) => el("div", null, el("span", null, f.name), el("i", { style: { width: (f.households / top) * 100 + "%", background: familyColour(f.name) } }), el("b", null, String(f.households)))))) : null)];
  },
  world() {
    const w = snap.world || {}, l = snap.link, sec = (t, xs, f, e) => [h3(t), xs && xs.length ? xs.map((x) => el("div", { class: "list" }, f(x))) : none(e)], sub = (t) => el("span", { class: "sub" }, t);
    return [h2("Beyond the city, and beneath it"), l ? [sec("Neighbouring cities", l.cities, (c) => [el("b", null, c.city), sub(`${c.people || "?"} people${c.mayor ? ", Mayor " + c.mayor : ""}${c.in_touch ? "" : ", silent for " + c.days_ago + " days"}`), c.headline ? `Their newspaper says: “${c.headline}”` : null], l.state === "trouble" ? "The line is down: " + l.error : "Nobody has answered yet."), l.pace_with ? none(`Time runs at ${fmt(l.pace)} game days a day, to keep pace with ${l.pace_with}.`) : null, (l.letters || []).map((x) => el("div", { class: "letter" }, el("b", null, `${x.from} of ${x.city}${x.subject ? ", on " + x.subject : ""}`), el("p", null, x.text))), (l.trades || []).length ? sec("Trade", l.trades, (t) => [`${t.qty} ${t.goods} ${t.way === "sell" ? "to" : "from"} ${t.city} for §${fmt(t.price)}`, sub(t.status)]) : null] : null,
      rolesBox(snap.callings || {}), sec("Creatures", w.creatures, (c) => [el("b", null, cap(c.name)), sub(c.description)], "None roam the land."), sec("Factions", w.factions, (f) => [el("b", null, f.name), sub(`${f.status}. ${f.description}`)], "No contact with anyone strange."), sec("Great works", w.projects, (p) => [el("b", null, p.label), sub(p.status === "active" ? p.percent + "% done" : p.status)], "None under way."),
      sec("Rumours", w.rumours, (r) => [r.text, sub(`${r.believers} households believe it`)], "Nothing is being whispered."), sec("Proposals", w.proposals, (p) => [p.text, sub(`${p.author}, ${p.support}${p.status === "open" ? ` of the ${w.backing} households it needs` : ""} backing. ${cap(p.status)}.`)], "Nobody has proposed anything new."), sec("Lately", snap.recent.slice(-20).reverse(), (e) => [e.summary, sub("Day " + (e.day + 1))], "Nothing yet.")];
  },
};
function chart(name, key, f, colour) {
  const a = snap.history.map((x) => x[key] || 0), box = el("div", null, h3(name)); if (a.length < 2) return box; const now = a[a.length - 1], days = snap.history.map((x) => x.day), b = a[Math.max(0, days.findIndex((d) => d >= snap.day - 8))];
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "ch"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", name + " over time");
  const node = (t, o, s) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(o)) e.setAttribute(k, v); if (s) e.textContent = s; svg.append(e); };
  const paint = () => { const w = svg.clientWidth, h = 130; if (!w) return; svg.replaceChildren(); svg.setAttribute("viewBox", `0 0 ${w} ${h}`); const lo = Math.min(...a), hi = Math.max(...a), pad = (hi - lo || Math.abs(hi) || 1) * 0.1, q = a.map((v, i) => [4 + (i * (w - 12)) / (a.length - 1), h - 22 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (h - 32)]), d = "M" + q.map((p) => p.map((n) => n.toFixed(1)).join()).join("L"), e = q[q.length - 1];
    node("path", { d: `${d}L${e[0]} ${h - 20}L4 ${h - 20}Z`, fill: `var(${colour})`, opacity: 0.16 }); node("path", { d, fill: "none", stroke: `var(${colour})`, "stroke-width": 2.5 }); node("circle", { cx: e[0], cy: e[1], r: 4.5, fill: `var(${colour})` }); node("text", { x: 4, y: h - 3, "font-size": 13, fill: "var(--soft)" }, "Day " + (days[0] + 1)); node("text", { x: w - 4, y: h - 3, "text-anchor": "end", "font-size": 13, fill: "var(--soft)" }, "today"); };
  new ResizeObserver(paint).observe(svg); box.append(el("div", { class: "big" }, el("b", null, f(now)), el("span", { class: "sub" }, f(now) === f(b) ? "as it was a week ago" : `${now > b ? "up" : "down"} from ${f(b)} a week ago`)), svg); return box;
}
async function draw() { if (STILL) return; const t = tab; if (!PANEL[t] || !snap) return; let k; try { k = await PANEL[t](); } catch (e) { k = [none("This page could not be loaded.")]; } if (tab !== t) return; const y = panel.scrollTop; panel.replaceChildren(...k.flat(Infinity).filter(Boolean)); panel.scrollTop = y; }

// --------------------------------------------------------------- loading data
let seq = -1, day = -1, first = true;
async function poll() {
  try {
    const s = await getJSON("/api/state");
    if (s.map && s.seq !== seq) {
      const f = await getJSON("/api/people"); snap = s; seq = s.seq; folk = new Map((f.people || []).map((p) => [p.id, p]));
      if ((s.bodies || "") !== bodies) { try { models = await getJSON("/api/models"); bodies = s.bodies || ""; } catch (e) { /* the old pictures will do until the next look */ } }
      const key = [bodies, s.map.limits, s.map.grid.join(), s.map.level.join(), s.map.unpowered.join(), ((s.world || {}).creatures || []).map((c) => [c.id, c.x, c.y]).join()].join("|");
      if (key !== W.key) { const was = W.lim.join(); W.key = key; buildCity(); if (sel && !isPerson(sel)) { const b = sel.creature ? W.creatures.find((c) => c.creature.id === sel.creature.id) : W.at.get(sel.i); if (b) sel = b; else close(); } if (was !== W.lim.join()) { actors.clear(); scenes = []; } else for (const a of list) if (a.path && a.path.some((i) => !W.road.has(i))) { a.path = null; a.inside = true; a.rest(); } }
      const n = list.length; syncFolk(); if (sel && isPerson(sel)) { if (!actors.has(sel.p.id)) close(); else sel = actors.get(sel.p.id); }
      if (!STILL && $("layer").value === "family" && n !== list.length) setLayer("family");
      header();
      if (day !== s.day && !first) setWeather();
      if (day !== s.day && !first && $("layer").value) setLayer($("layer").value);
      if (first) { first = false; light(PHASE[s.status.phase] || 13); setWeather(); const h = W.at.get(W.builds.findIndex ? (W.builds.find((b) => b.kind === "hall") || {}).i : -1); O.x = h ? h.X * 0.5 : 0; O.z = h ? h.Z * 0.5 + 8 : 8; O.dist = W.R * (vw < vh ? 2.5 : 1.75); $("wait").remove(); if (!calm) setTimeout(() => { if (h && !sel && mode === "orbit" && !pts.size && !moved) goTo(h.X, h.Z, Math.min(70, W.R), 0.5, 0); }, 1800); }
      if (!STILL && tab !== "people" && tab !== "bio" && tab !== "paper" && (panel.scrollTop < 40 || day !== s.day)) draw(); day = s.day;
    }
    header();
  } catch (e) { $("when").textContent = STILL ? say_.lost : "The city cannot be reached; trying again…"; }
  if (!STILL) setTimeout(poll, 4000);
}
async function hear() { if (STILL) return; if (!document.hidden) try { const s = await getJSON("/api/street"), had = street.conversations.length; street = s; if (!had && tab === "talk") draw(); } catch (e) { /* next time */ } setTimeout(hear, 20000); }
function header() {
  if (!snap) return; if (STILL) { $("when").textContent = STILL.when; return; } const s = snap.stats || {}; $("city").textContent = snap.city; document.title = snap.city + " in 3D"; $("when").textContent = `${snap.date}${snap.weather ? ", " + snap.weather.text : ""}${snap.status.phase ? ", " + (snap.status.phase === "work" ? "working hours" : snap.status.phase) : ""}${snap.status.state === "paused" ? ". Paused: the model server is away" : ""}`;
  $("facts").replaceChildren(...[[fmt(snap.people.alive), "people"], [fmt(snap.households.length), "households"], ["§" + fmt(snap.funds), "in the treasury"], [fmt(s.happiness), "happiness"], [fmt(s.approval) + "%", "approve of the mayor"]].map(([a, b]) => el("div", null, el("b", null, a), b)));
}

// ----------------------------------------------------------------------- loop
$("hour").addEventListener("input", (e) => { live = false; if (!STILL) $("live").setAttribute("aria-pressed", "false"); light(+e.target.value); });
if (!STILL) $("live").addEventListener("click", () => { live = !live; $("live").setAttribute("aria-pressed", String(live)); });
if (!STILL) $("layer").addEventListener("change", (e) => setLayer(e.target.value));
if (!STILL) $("chat").addEventListener("change", (e) => { if (!e.target.checked) { bubs.forEach((b) => b.d.remove()); bubs = []; } });
const setPlay = () => { $("play").textContent = (say_ ? say_.play : ["Play", "Pause"])[paused ? 0 : 1]; setMode(mode); }; $("play").addEventListener("click", () => { paused = !paused; setPlay(); });
new ResizeObserver(() => { vw = view.clientWidth; vh = view.clientHeight; if (!vw || !vh) return; ren.setPixelRatio(Math.min(devicePixelRatio, vw > 1400 ? 1.5 : 2)); ren.setSize(vw, vh, false); cam.aspect = vw / vh; cam.fov = vw < vh ? 58 : 42; cam.updateProjectionMatrix(); }).observe(view);
const ring = new T.Mesh(new T.RingGeometry(0.555, 0.6, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: "#ff5a36", depthTest: false, transparent: true })), mark = new T.Mesh(new T.ConeGeometry(0.16, 0.34, 4).rotateX(Math.PI), new T.MeshBasicMaterial({ color: "#ff5a36" })); ring.renderOrder = 5; ring.visible = mark.visible = false; scene.add(ring, mark);
let last = performance.now(), clock = 0, hov = 0, stay = 0;
function tick(now) {
  requestAnimationFrame(tick); const dt = Math.min(0.06, (now - last) / 1000); last = now; if (!snap || !vw || !vh || !list.length && first) return;
  if (live) { const to = PHASE[snap.status.phase] || 13, d = ((to - hour + 36) % 24) - 12; if (Math.abs(d) > 0.02) light((hour + clamp(d, -dt * 1.2, dt * 1.2) + 24) % 24); }
  if (!paused) {
    clock += dt; const drv = list.filter((a) => a.drive && !a.inside);
    for (const a of list) { let hold = a.held > now || (sel === a && !follow); if (a.drive && !a.inside && !hold) { const s = Math.sin(a.ry), c = Math.cos(a.ry); if (drv.some((o) => { if (o === a) return false; const x = o.x - a.x, z = o.z - a.z, f = x * s + z * c; return f > 0 && f < 2.3 && Math.abs(x * c - z * s) < 0.55 && Math.cos(o.ry - a.ry) > 0.3; }) && (a.jam = (a.jam || 0) + dt) < 4) hold = true; else if (a.jam > 0) a.jam = Math.max(0, a.jam - dt * 2); } if (a.held > now && !a.drive && !a.stage) { let w = Math.atan2(cam.position.x - a.x, cam.position.z - a.z) - a.ry; w = Math.atan2(Math.sin(w), Math.cos(w)); a.ry += w * Math.min(1, dt * 5); } if (hold && a.inside) a.wait = Math.max(a.wait, 1); else a.step(dt, hold); }
    chatter(dt);
  }
  // Stay with somebody for a few seconds and their model is loaded, so that a question need not wait.
  if (sel && isPerson(sel) && O.dist < 26 && mode === "orbit" && street.can_ask) { stay += dt; if (stay > 4 && !sel.woken) { sel.woken = true; const a = sel; post("/api/wake", { person: a.p.id }).catch(() => {}); setTimeout(() => { a.woken = false; }, 60000); } } else stay = 0;
  if (smoke.mesh) { W.stacks.forEach((p, i) => { for (let k = 0; k < 7; k++) { const a = (clock * 0.13 + k / 7 + i * 0.31) % 1; smoke.put(i * 7 + k, p[0] + a * 3.4, p[1] + a * 4, p[2] + a * 1.1, 0, 0.4 + a * 1.7, 0.4 + a * 1.5, 0.4 + a * 1.7); } }); smoke.done(); }
  craft.tick(clock, paused ? 0 : dt); for (const o of W.creatures || []) if (o.body) { o.X = o.body.x; o.Z = o.body.z; o.h = o.body.y + o.body.top + 0.1; }
  if (list.length) drawFolk(clock); moveCam(dt); weather(clock);
  const o = sel; ring.visible = mark.visible = !!o && !(follow && follow.ride); if (o) { const person = isPerson(o), out = person && !o.inside, h = out ? o.y + (o.drive ? 1.35 : 1.05) : (person ? (W.at.get(o.place) || {}).h || 1 : o.h) + 1, x = person ? o.x : o.X, z = person ? o.z : o.Z; ring.position.set(x, out ? o.y + 0.08 : 0.12, z); ring.scale.setScalar(out ? (o.drive ? 2 : 0.9) : 5); mark.position.set(x, h + Math.sin(now * 0.004) * 0.06, z); mark.scale.setScalar(out ? 1 : 3); if (person && $("where")) { const t = whereabouts(o); if ($("where").textContent !== t) $("where").textContent = t; } }
  cam.updateMatrixWorld(); drawPlates(); drawBubbles(paused ? 0 : dt);
  if (hoverAt && now - hov > 90) { hov = now; const h = hoverAt[2] === "mouse" && !pts.size ? hit(hoverAt[0], hoverAt[1]) : null; cv.classList.toggle("hit", !!h); $("tip").hidden = !h || h === sel; if (h) { $("tip").textContent = nameOf(h); $("tip").style.transform = `translate(${clamp(hoverAt[0] + 14, 0, vw - $("tip").offsetWidth - 6)}px,${hoverAt[1] + 16}px)`; } hoverAt = null; }
  ren.render(scene, cam);
}
light(13); setPlay(); open_("talk"); poll(); hear(); requestAnimationFrame(tick);
}
