import * as THREE from 'three';
import { deform } from '../src/index.js';

// Every specimen is procedural, so the demo ships without model files.

const rng = (seed) => () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Collects many small surfaces into one geometry with a per-vertex density. */
class Builder {
  pos = []; den = []; idx = [];
  grid(rows, cols, f) {
    const b = this.pos.length / 3;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const [p, d] = f(i / rows, j / cols);
      this.pos.push(p.x, p.y, p.z); this.den.push(d);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = b + i * (cols + 1) + j;
      this.idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
    }
    return this;
  }
  /** Flat blade along a curve: thick midrib, thin margin, optional ruffle. */
  blade(curve, width, { rib = 1.6, web = .7, edge = 0, ruffle = 0, waves = 6, rows = 24, cols = 8, side = V(0, 0, 1), phase = 0 } = {}) {
    const T = V(0, 0, 0); const P = V(0, 0, 0);
    return this.grid(rows, cols, (t, s) => {
      curve.getPoint(t, P); curve.getTangent(t, T);
      const S = side.clone().cross(T).normalize(); const N = T.clone().cross(S);
      const k = s * 2 - 1; const w = width(t);
      const wave = Math.sin(t * waves * 6.28 + phase + (k > 0 ? 1.3 : 0)) * ruffle * k * k;
      const p = P.clone().addScaledVector(S, k * w).addScaledVector(N, wave * w + .1 * w * k * k);
      return [p, web + rib * Math.exp(-((k * 5) ** 2)) + edge * k ** 6];
    });
  }
  tube(curve, radius, d = 1, rows = 20, cols = 6) {
    const T = V(0, 0, 0); const P = V(0, 0, 0);
    return this.grid(rows, cols, (t, s) => {
      curve.getPoint(t, P); curve.getTangent(t, T);
      const S = (Math.abs(T.z) < .9 ? V(0, 0, 1) : V(1, 0, 0)).cross(T).normalize(); const N = T.clone().cross(S);
      const a = s * Math.PI * 2; const r = radius(t);
      return [P.clone().addScaledVector(S, Math.cos(a) * r).addScaledVector(N, Math.sin(a) * r), d];
    });
  }
  ball(c, rx, ry, rz, d = 1, n = 12) {
    return this.grid(n, n, (u, v) => { const a = u * Math.PI; const b = v * Math.PI * 2; return [V(c.x + rx * Math.sin(a) * Math.cos(b), c.y + ry * Math.cos(a), c.z + rz * Math.sin(a) * Math.sin(b)), d]; });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('cyDensity', new THREE.Float32BufferAttribute(this.den, 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

const mesh = (geometry, cyanotype, color = 0xffffff) => {
  const m = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .55, side: THREE.DoubleSide }));
  m.userData.cyanotype = cyanotype;
  m.frustumCulled = false;
  return m;
};
const curve = (...p) => new THREE.CatmullRomCurve3(p);
const taper = (w, a = .5) => (t) => w * Math.max(.02, Math.sin(Math.PI * Math.min(1, t ** a)) ** .7);

function algae() {
  const root = new THREE.Group();
  const time = { value: 0 };
  const sway = `void cyDeform(inout vec3 p, inout vec3 n) {
    float h = max(p.y + 2.4, 0.0); float k = h * h * .015;
    p.x += k * (sin(cyTime * .7 + p.y * .8) + .45 * sin(cyTime * 1.31 + p.y * 1.9 + p.z * 2.0));
    p.z += k * 1.3 * cos(cyTime * .53 + p.y * .9 + p.x * .4);
  }`;
  const add = (b, o) => { const m = deform(mesh(b.geometry(), o), sway, { cyTime: time }); root.add(m); return m; };

  // Forked fan, after Dictyota: each ribbon splits in two, seven times.
  const r = rng(11);
  const fan = new Builder();
  const fork = (p, a, len, w, depth, z) => {
    const e = V(p.x + Math.sin(a) * len, p.y + Math.cos(a) * len, p.z + z * len);
    const mid = p.clone().lerp(e, .5).add(V(Math.cos(a) * len * .08 * (r() - .5) * 3, 0, (r() - .5) * .1));
    const last = depth === 0;
    fan.blade(curve(p, mid, e), (t) => w * (last ? Math.sqrt(Math.max(0, 1 - t ** 3)) + .02 : 1 + .25 * t * t), { rib: .9, web: .75, rows: 7, cols: 6, ruffle: .25, waves: 1, phase: r() * 6 });
    if (last) return;
    const s = .3 + r() * .22;
    for (const k of [-1, 1]) if (depth > 5 || r() > .06) fork(e.clone(), a + k * s * (k > 0 ? 1 : .9) + (r() - .5) * .2, len * (.8 + r() * .16), w * .87, depth - 1, (r() - .5) * .8);
  };
  fork(V(-.1, -2.45, 0), .02, .88, .1, 7, 0);
  fan.ball(V(-.1, -2.5, 0), .16, .1, .14, 1.4);
  add(fan, { density: .72, rim: .8 });

  // Gulfweed: wiry stem, toothed blades, gas bladders.
  const weed = new Builder();
  const stem = curve(V(-1.5, -2.5, .35), V(-1.75, -1.2, .5), V(-1.5, .2, .45), V(-1.85, 1.5, .55), V(-1.6, 2.5, .5));
  weed.tube(stem, (t) => .032 * (1 - t * .7), 2.2, 60);
  for (let i = 0; i < 26; i++) {
    const t = .06 + i / 27; const p = stem.getPoint(t); const k = i % 2 ? 1 : -1; const l = (.95 - t * .5) * (.75 + r() * .4); const z = (r() - .5) * .7;
    const tip = p.clone().add(V(k * l * .8, l * .55, z));
    weed.blade(curve(p, p.clone().lerp(tip, .5).add(V(0, l * .12, 0)), tip), (q) => taper(.095 * (1.15 - t * .5))(q) * (1 + .16 * Math.sin(q * 60)), { rib: 2, web: .85, rows: 40, cols: 6, ruffle: .3, waves: 2 });
    if (i % 3 !== 1) { const c = p.clone().add(V(-k * .2, .1, z * .5)); weed.tube(curve(p, c), () => .009, 1.6, 4, 5).ball(c, .072, .08, .072, 1); }
  }
  add(weed, { density: .85, rim: 1 });

  // Sugar kelp: one long blade with a frilled margin.
  const kelp = new Builder();
  const spine = curve(V(1.75, -2.5, -.6), V(1.6, -1.7, -.6), V(1.95, -.5, -.9), V(1.6, .9, -.5), V(1.95, 2.55, -.8));
  kelp.blade(spine, (t) => (t < .13 ? .035 : .035 + .33 * Math.sin(Math.PI * Math.min(1, ((t - .13) / .87) ** .62)) ** .75), { rib: .9, web: .75, edge: .35, ruffle: .42, waves: 15, rows: 220, cols: 18 });
  kelp.ball(V(1.75, -2.52, -.6), .13, .08, .12, 1.4);
  add(kelp, { density: .8, rim: .75 });

  return { root, view: { distance: 14, tilt: 0 }, height: 6.2, update: (t) => { time.value = t; root.rotation.y = Math.sin(t * .16) * .35; } };
}

function jellyfish() {
  const root = new THREE.Group();
  const jelly = (scale, seed) => {
    const g = new THREE.Group();
    const r = rng(seed);
    const U = { cyTime: { value: 0 } };
    const pulse = `void cyDeform(inout vec3 p, inout vec3 n) {
      float beat = sin(cyTime * 2.1); float low = smoothstep(.9, -.25, p.y);
      float s = 1.0 + low * (.16 * beat + .05 * sin(cyTime * 4.2 + .6)); p.xz *= s; p.y -= low * .1 * beat;
    }`;
    const drift = `void cyDeform(inout vec3 p, inout vec3 n) {
      float l = max(-p.y, 0.0); vec2 q = p.xz / max(length(p.xz), .2);
      float beat = sin(cyTime * 2.1 - l * .55); p.xz *= 1.0 + .17 * beat * exp(-l * .6);
      p.x += l * .13 * sin(cyTime * 1.05 - l * 1.1 + q.x * 1.9 + q.y) + .05 * l * sin(cyTime * .4);
      p.z += l * .13 * cos(cyTime * .9 - l * 1.0 + q.y * 2.1 - q.x); p.y += .12 * l * beat * .35;
    }`;
    const bell = new Builder();
    const shell = (R, H, th, lo) => bell.grid(48, 128, (u, v) => {
      const a = u * (Math.PI / 2) * 1.12; const b = v * Math.PI * 2;
      const scallop = 1 + .035 * Math.cos(b * 16) * u ** 8;
      const rad = R * Math.sin(Math.min(a, Math.PI / 2 + .02)) * scallop * (1 - .05 * Math.max(0, a - 1.5));
      const canal = Math.exp(-((Math.sin(b * 8) * 5) ** 2)) * u * lo;
      return [V(rad * Math.cos(b), H * Math.cos(a), rad * Math.sin(b)), th + canal + (u > .95 ? .8 * lo : 0)];
    });
    shell(1.25, .98, .75, .9); shell(1.08, .74, .5, 0);
    g.add(deform(mesh(bell.geometry(), { density: .34, rim: .9 }), pulse, U));

    const gonad = new Builder();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + .4; const c = V(Math.cos(a) * .4, .42, Math.sin(a) * .4);
      const pts = []; for (let k = 0; k <= 12; k++) { const b = a + .6 + k / 12 * 5.1; pts.push(V(c.x + .24 * Math.cos(b), c.y + .05 * Math.sin(b * 3), c.z + .24 * Math.sin(b))); }
      gonad.tube(curve(...pts), (t) => .052 * Math.sin(Math.PI * t) ** .4 + .006, 1, 40, 8);
    }
    g.add(deform(mesh(gonad.geometry(), { density: .7, rim: .7 }), pulse, U));

    const arms = new Builder();
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + .8; const c = Math.cos(a); const s = Math.sin(a); const l = 2.5 + r() * .8;
      arms.blade(curve(V(c * .1, .35, s * .1), V(c * .2, -.4, s * .2), V(c * .34, -l * .5, s * .3), V(c * .25, -l, s * .4)), (t) => .2 * (1 - t) ** .6 + .015, { rib: 1.2, web: .6, edge: .4, ruffle: .8, waves: 13, rows: 150, cols: 10, side: V(-s, 0, c), phase: i * 2 });
    }
    g.add(deform(mesh(arms.geometry(), { density: .6, rim: .7 }), drift, U));

    const threads = new Builder();
    for (let i = 0; i < 48; i++) {
      const a = i / 48 * Math.PI * 2; const c = Math.cos(a) * 1.22; const s = Math.sin(a) * 1.22; const l = 2.1 + r() * 2.2;
      threads.tube(curve(V(c, -.02, s), V(c * .98, -l * .35, s * .98), V(c * .86, -l * .7, s * .86), V(c * .9, -l, s * .9)), (t) => .013 * (1 - t * .6), 1, 40, 4);
    }
    g.add(deform(mesh(threads.geometry(), { density: .8, rim: 0 }), drift, U));
    g.scale.setScalar(scale);
    root.add(g);
    return { g, U };
  };
  const list = [[jelly(1.12, 3), V(-.35, .85, 0), 0, V(.16, 0, -.2)], [jelly(.62, 8), V(1.75, 1.75, 1.5), 1.9, V(-.2, 0, .42)], [jelly(.5, 21), V(-1.95, -.75, 2.3), 3.6, V(.3, 0, .5)]];
  return {
    root, view: { distance: 15, tilt: .12 }, height: 6.6,
    update(t) {
      for (const [{ g, U }, p, o, e] of list) {
        U.cyTime.value = t + o * 3;
        g.position.set(p.x + Math.sin(t * .23 + o) * .22, p.y + Math.sin(t * 2.1 + o * 6.3 - 1.2) * .05 + Math.sin(t * .31 + o) * .22, p.z);
        g.rotation.set(e.x + .08 * Math.sin(t * .4 + o), t * .12 + o, e.z + .09 * Math.sin(t * .33 + o));
      }
    },
  };
}

function fishes() {
  const root = new THREE.Group();
  const top = (x) => .62 * Math.sin(Math.PI * Math.min(1, ((1.7 - x) / 3.3) ** .62)) ** .85 + .095; // half height along the body, nose at +x
  const make = (scale, seed) => {
    const g = new THREE.Group(); const r = rng(seed);
    const U = { cyTime: { value: 0 } };
    const swim = 'void cyDeform(inout vec3 p, inout vec3 n) { float a = .035 + .11 * pow(max(1.5 - p.x, 0.0) / 3.2, 1.8); p.z += a * 1.7 * sin(p.x * 1.9 + cyTime * 4.2); }';
    const put = (b, o) => g.add(deform(mesh(b.geometry(), o), swim, U));
    const body = new Builder();
    body.grid(80, 28, (u, v) => {
      const x = 1.7 - u * 3.3; const h = top(x); const a = v * Math.PI * 2; const cy = Math.cos(a);
      return [V(x, cy * h * (cy < 0 ? 1.06 : .92), Math.sin(a) * h * .42), 1];
    });
    put(body, { density: .25, rim: .75 });

    const bone = new Builder();
    const spineY = (x) => .06 * Math.sin((x + 1.6) * .9);
    for (let i = 0; i < 34; i++) {
      const x = .82 - i * .072; const h = top(x); const y = spineY(x); const s = 1 - i * .013;
      bone.grid(6, 8, (u, v) => { const rr = .034 * s * (1 + .5 * (2 * u - 1) ** 2); const a = v * 6.2832; return [V(x + (u - .5) * .062, y + rr * Math.cos(a), rr * Math.sin(a)), 1]; });
      const lean = .16 + .04 * i / 34;
      bone.tube(curve(V(x, y, 0), V(x - lean * .6, y + h * .45, 0), V(x - lean, y + h * .78, 0)), (t) => .009 * (1 - t * .6), .8, 8, 4);
      if (i < 17) for (const k of [-1, 1]) bone.tube(curve(V(x, y, 0), V(x - .08, y - h * .42, k * h * .3), V(x - .24, y - h * .86, k * h * .13)), (t) => .0095 * (1 - t * .6), .8, 12, 4);
      else bone.tube(curve(V(x, y, 0), V(x - lean * .6, y - h * .45, 0), V(x - lean, y - h * .82, 0)), (t) => .009 * (1 - t * .6), .8, 8, 4);
    }
    // skull, jaw, gill cover, eye
    bone.ball(V(1.16, .06, 0), .4, .2, .13, .5, 16).ball(V(1.0, .12, 0), .24, .19, .12, .45, 14).ball(V(1.27, .13, .1), .085, .085, .02, 1.6).ball(V(1.27, .13, -.1), .085, .085, .02, 1.6);
    bone.tube(curve(V(1.64, -.03, 0), V(1.38, -.17, .04), V(1.02, -.24, .08)), () => .02, 1).tube(curve(V(1.67, .02, 0), V(1.45, .03, .05), V(1.2, -.08, .1)), () => .018, 1);
    for (const k of [-1, 1]) bone.blade(curve(V(.98, .3, k * .16), V(.8, 0, k * .22), V(.98, -.36, k * .14)), taper(.16, .8), { rib: .2, web: .5, edge: .5, rows: 20, side: V(0, 0, k) });
    put(bone, { density: .95, rim: .5 });

    const fin = new Builder();
    const fan = (base, tip, rays, n = 60) => fin.grid(14, n, (t, s) => { const p = base(s).lerp(tip(s), t); return [p, .42 + 1.3 * Math.exp(-((Math.sin(s * rays * Math.PI) * 3) ** 2)) * (1 - t * .5)]; });
    fan((s) => V(-1.52, .05 - s * .1, 0), (s) => V(-2.28 + .42 * Math.sin(s * Math.PI) ** 1.5, .66 - s * 1.32, 0), 18, 110);
    fan((s) => V(.55 - s * 1.35, top(.55 - s * 1.35) * .88, 0), (s) => V(.35 - s * 1.5, top(.55 - s * 1.35) * .88 + .42 * (1 - s) ** .6 * Math.min(1, s * 9 + .25) + .06, 0), 20, 120);
    fan((s) => V(-.55 - s * .6, -top(-.55 - s * .6) * .98, 0), (s) => V(-.72 - s * .66, -top(-.55 - s * .6) - .3 * (1 - s) - .05, 0), 11, 70);
    for (const k of [-1, 1]) fan((s) => V(.68, -.12 - s * .1, k * .22), (s) => V(.12 + s * .16, -.12 - s * .5 + .08, k * (.42 - s * .08)), 11, 70);
    put(fin, { density: 1.15, rim: .2 });
    g.scale.setScalar(scale); root.add(g);
    return { g, U, phase: r() * 6 };
  };
  const list = [[make(1.28, 1), V(0, .15, 0), 0], [make(.72, 2), V(-1.1, 1.75, 1.9), Math.PI], [make(.62, 5), V(1.2, -1.75, 2.6), Math.PI], [make(.45, 6), V(1.75, 1.45, -1.3), 0]];
  return {
    root, view: { distance: 15, tilt: .05 }, height: 5.6,
    update(t) {
      for (const [{ g, U, phase }, p, yaw] of list) {
        U.cyTime.value = t + phase;
        g.position.set(p.x + .28 * Math.sin(t * .27 + phase), p.y + .1 * Math.sin(t * .5 + phase), p.z);
        g.rotation.set(.1 * Math.sin(t * .4 + phase), yaw + .3 * Math.sin(t * .31 + phase), .05 * Math.sin(t * .47 + phase));
      }
    },
  };
}

function movement() {
  const root = new THREE.Group();
  const MOD = .078; // gear module: pitch radius = teeth * MOD / 2
  const gear = (n, depth, spokes) => {
    const R = n * MOD / 2; const s = new THREE.Shape();
    for (let i = 0; i < n; i++) for (const [f, k] of [[-.27, -1.15], [-.13, 1], [.13, 1], [.27, -1.15]]) { const a = (i + f) / n * Math.PI * 2; const q = R + k * MOD; s[i || f > -.27 ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); }
    s.closePath();
    const hub = Math.max(.07, R * .2); const rimR = R - MOD * 2.6;
    if (spokes) for (let i = 0; i < spokes; i++) {
      const w = Math.PI * 2 / spokes; const a = i * w; const g0 = .06 / hub * .6; const g1 = .05 / rimR; const h = new THREE.Path();
      h.absarc(0, 0, rimR, a + g1, a + w - g1, false); h.absarc(0, 0, hub * 1.5, a + w - g0, a + g0, true); h.closePath(); s.holes.push(h);
    }
    const c = new THREE.Path(); c.absarc(0, 0, hub * .42, 0, Math.PI * 2, true); s.holes.push(c);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 48 });
    g.translate(0, 0, -depth / 2);
    return g;
  };
  const solid = (g, density) => mesh(g, { kind: 'solid', density });
  const wheels = [];
  const wheel = (n, x, y, z, speed, phase, spokes = 5, depth = .16, density = 10) => {
    const g = new THREE.Group(); g.add(solid(gear(n, depth, spokes), density));
    const pin = solid(new THREE.CylinderGeometry(.045, .045, .75, 20), 6); pin.rotation.x = Math.PI / 2; g.add(pin);
    g.position.set(x, y, z); root.add(g); wheels.push([g, speed, phase]); return g;
  };
  // A meshes with B and C; pinions ride on the same arbors.
  const mesh2 = (a, n, ang) => { const [x, y, na, sp, ph] = a; const d = (na + n) * MOD / 2; const s2 = -sp * na / n; return [x + Math.cos(ang) * d, y + Math.sin(ang) * d, n, s2, ang + Math.PI + Math.PI / n - (ph - ang) * -na / n]; };
  const A = [-.85, -.6, 44, .22, 0];
  const B = mesh2(A, 26, .62); const C = mesh2(A, 18, -.95); const D = mesh2(A, 22, 2.15);
  wheel(A[2], A[0], A[1], 0, A[3], A[4], 6); wheel(B[2], B[0], B[1], 0, B[3], B[4], 5); wheel(C[2], C[0], C[1], 0, C[3], C[4], 4); wheel(D[2], D[0], D[1], 0, D[3], D[4], 4);
  const B2 = [B[0], B[1], 10, B[3], .2]; const E = mesh2(B2, 30, 1.75);
  wheel(10, B[0], B[1], .5, B[3], .2, 0, .26, 6); wheel(E[2], E[0], E[1], .5, E[3], E[4], 5, .12, 12);

  // Balance wheel with hairspring, and a glass lens standing high off the paper.
  const bal = new THREE.Group(); bal.position.set(1.72, -1.5, .5); root.add(bal);
  bal.add(solid(new THREE.TorusGeometry(.78, .065, 16, 96), 13));
  for (let i = 0; i < 3; i++) { const b = solid(new THREE.BoxGeometry(1.52 / 2, .07, .07), 16); b.position.set(Math.cos(i * 2.094) * .38, Math.sin(i * 2.094) * .38, 0); b.rotation.z = i * 2.094; bal.add(b); }
  for (let i = 0; i < 12; i++) { const b = solid(new THREE.CylinderGeometry(.04, .04, .12, 12), 16); const a = i / 12 * 6.283; b.position.set(Math.cos(a) * .88, Math.sin(a) * .88, 0); b.rotation.z = a - Math.PI / 2; bal.add(b); }
  const coil = { cyTwist: { value: 0 } };
  const sp = []; for (let i = 0; i <= 300; i++) { const a = i / 300 * Math.PI * 2 * 7; const q = .07 + .42 * i / 300; sp.push(V(Math.cos(a) * q, Math.sin(a) * q, .16)); }
  const spring = deform(mesh(new THREE.TubeGeometry(curve(...sp), 900, .011, 5), { density: 1.8, rim: 0 }), 'void cyDeform(inout vec3 p, inout vec3 n) { float q = length(p.xy); float a = cyTwist * (1.0 - smoothstep(.07, .5, q)); p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy * (1.0 - .06 * cyTwist * smoothstep(.07, .3, q) * (1.0 - smoothstep(.3, .5, q))); }', coil);
  spring.position.copy(bal.position); root.add(spring);
  const lens = solid(new THREE.SphereGeometry(.82, 96, 64), 1.5); lens.scale.z = .45; root.add(lens);
  const ring = solid(new THREE.TorusGeometry(.86, .06, 16, 96), 9); root.add(ring);
  return {
    root, view: { distance: 14, tilt: 0 }, height: 7,
    update(t) {
      for (const [g, s, p] of wheels) g.rotation.z = t * s * 1.6 + p;
      const b = Math.sin(t * 3.4) * 1.5; bal.rotation.z = b; coil.cyTwist.value = b * .6;
      lens.position.set(-1.2 + .3 * Math.sin(t * .4), 1.3 + .2 * Math.cos(t * .33), 1.0); lens.rotation.set(.3 * Math.sin(t * .5), .55 * Math.sin(t * .37), 0);
      ring.position.copy(lens.position); ring.rotation.copy(lens.rotation);
      root.rotation.set(-.3 + .1 * Math.sin(t * .17), .34 * Math.sin(t * .21), 0);
    },
  };
}

export const SPECIMENS = { algae, jellyfish, fishes, movement };
