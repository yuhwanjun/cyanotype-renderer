import * as THREE from 'three';
import { CyanotypeRenderer, EMULSIONS, DEFAULTS, makeCurve } from '../src/index.js';
import { SPECIMENS } from './scenes.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'); const plate = $('plate'); const studio = $('studio');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const SUBJECTS = { algae: 'Algae', jellyfish: 'Jellyfish', fishes: 'Fish', movement: 'Clockwork' };
const MODES = { photogram: 'Photogram', negative: 'Negative', positive: 'Positive' };
const STAGES = { film: 'Film', exposure: 'Exposure', density: 'Density', print: 'Print' };
const PAPERS = { gelatin: 'Classic, gelatin-sized paper', herschel: 'Classic, Herschel 1842', newAcid: 'New, acid developed', newWater: 'New, water developed', dichromate: 'New, dichromate (shadows reverse)' };
const pct = (v) => `${Math.round(v * 100)}%`;
const SLIDERS = [
  ['exposure', 'Exposure', -4, 3, .1, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} stops`],
  ['lightSize', 'Light size', 0, 20, .1, (v) => `${v.toFixed(1)}°`],
  ['tilt', 'Light tilt', -1, 1, .01, (v) => `${Math.round(Math.atan(v) * 57.3)}°`],
  ['persistence', 'Afterimage', 0, 3, .01, (v) => `${v.toFixed(2)} s`],
  ['opacity', 'UV density', .2, 3, .01, (v) => `×${v.toFixed(2)}`],
  ['bleach', 'Alkali bleach', 0, 1, .01, pct],
  ['tannin', 'Tea toning', 0, 1, .01, pct],
  ['grain', 'Paper grain', 0, 2, .01, pct],
  ['bleed', 'Bleeding', 0, 1.5, .01, pct],
];
const START = { subject: 'jellyfish', mode: 'photogram', stage: 'print', emulsion: 'gelatin', tilt: 0, ...Object.fromEntries(SLIDERS.filter((s) => s[0] in DEFAULTS).map((s) => [s[0], DEFAULTS[s[0]]])) };
let state = { ...START };

let renderer; let cy;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  cy = new CyanotypeRenderer(renderer);
} catch (e) {
  $('note').textContent = 'This browser cannot render to floating-point WebGL 2 targets.';
  throw e;
}

// ---- scene -------------------------------------------------------------
const scene = new THREE.Scene();
const key = new THREE.DirectionalLight(0xffffff, 3.4); key.position.set(-3, 4, 6);
const rimLight = new THREE.DirectionalLight(0xffffff, 1.2); rimLight.position.set(4, -1, -3);
scene.add(key, rimLight, new THREE.AmbientLight(0xffffff, .45));
const turn = new THREE.Group(); scene.add(turn);
const camera = new THREE.PerspectiveCamera(24, 1, .1, 200);
const made = {};
let subject = null; let flat = null; // flat = a texture source instead of a scene

function show(s) {
  if (subject) turn.remove(subject.root);
  subject = s; flat = s.texture ? s : null;
  if (s.root) { turn.add(s.root); s.update?.(clock); }
  spin.set(0, 0); turn.rotation.set(0, 0, 0);
  cy.fitPaper(scene); frame();
}

// ---- layout ------------------------------------------------------------
let W = 0; let H = 0; let quality = 1;
function frame() {
  if (!subject) return;
  const wide = innerWidth > 860;
  W = studio.clientWidth; H = wide ? studio.clientHeight : plate.offsetHeight;
  const a = studio.getBoundingClientRect(); const b = plate.getBoundingClientRect();
  const pad = wide ? 0 : 22;
  const r = { x: b.left - a.left + pad, y: b.top - a.top + pad, width: b.width - pad * 2, height: b.height - pad * 2 };
  renderer.setPixelRatio(Math.min(devicePixelRatio, wide ? 2 : 1.75) * quality);
  renderer.setSize(W, H);
  const old = cy.options.coat;
  if (old === 'full' || ['x', 'y', 'width', 'height'].some((k) => old[k] !== r[k])) cy.set({ coat: { ...r, roughness: wide ? 34 : 16 } });
  const { distance, tilt } = subject.view || { distance: 14, tilt: 0 };
  const px = Math.min(r.height / ((subject.height || 5.6) * 1.04), r.width / ((subject.width || 5.9) * 1.02)); // CSS px per world unit
  camera.aspect = W / H;
  camera.fov = 2 * Math.atan(H / px / 2 / distance) * 180 / Math.PI;
  camera.position.set(0, Math.sin(tilt) * distance, Math.cos(tilt) * distance);
  camera.lookAt(0, 0, 0);
  camera.setViewOffset(W, H, W / 2 - (r.x + r.width / 2), H / 2 - (r.y + r.height / 2), W, H);
}
const watch = new ResizeObserver(frame); watch.observe(studio); watch.observe(plate);

// ---- controls ----------------------------------------------------------
function segment(id, names, get, set) {
  const box = $(id);
  box.innerHTML = Object.entries(names).map(([k, v]) => `<button type="button" data-k="${k}">${v}</button>`).join('');
  box.onclick = (e) => { const k = e.target.dataset?.k; if (k) set(k); };
  return () => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === get()));
}
const paint = [
  segment('subject', SUBJECTS, () => state.subject, (k) => { state.subject = k; show(made[k] ||= SPECIMENS[k]()); apply(); }),
  segment('mode', MODES, () => state.mode, (k) => { state.mode = k; live(); apply(); }),
  segment('stage', STAGES, () => state.stage, (k) => { state.stage = k; apply(); }),
];
$('emulsion').innerHTML = Object.entries(PAPERS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('emulsion').onchange = (e) => { state.emulsion = e.target.value; apply(); };
const MAIN = ['exposure', 'lightSize', 'persistence'];
const rows = (list) => list.map(([k, name, lo, hi, st]) => `<label class="sl" for="s-${k}"><span>${name}</span><input type="range" id="s-${k}" min="${lo}" max="${hi}" step="${st}"><output id="o-${k}" for="s-${k}"></output></label>`).join('');
$('sliders').innerHTML = rows(SLIDERS.filter((s) => MAIN.includes(s[0])));
$('extra').innerHTML = rows(SLIDERS.filter((s) => !MAIN.includes(s[0])));
for (const [k] of SLIDERS) $(`s-${k}`).oninput = (e) => { state[k] = +e.target.value; apply(); };
$('reset').onclick = () => { const { subject: s } = state; state = { ...START, subject: s }; live(); apply(); };
$('panel').onsubmit = (e) => e.preventDefault();

let inked = '';
function apply() {
  const { subject: s, stage, tilt, bleach, tannin, ...o } = state;
  cy.set({ ...o, view: stage, light: [tilt, tilt * -.35] });
  if (inked !== `${bleach},${tannin}`) { inked = `${bleach},${tannin}`; cy.set({ bleach, tannin }); document.documentElement.style.setProperty('--paper', cy.palette.paper); }
  for (const [k, , , , , f] of SLIDERS) { $(`s-${k}`).value = state[k]; $(`o-${k}`).textContent = f(state[k]); }
  $('emulsion').value = state.emulsion;
  paint.forEach((f) => f());
  drawCurve();
  try { localStorage.setItem('cyanotype', JSON.stringify(state)); } catch { /* storage may be blocked */ }
  dirty = true;
}

// ---- printing by hand ---------------------------------------------------
const note = (t) => { $('note').textContent = t; };
let slow = 1; let job = 0;
function live() { job++; slow = 1; cy.live(); note(''); $('process').textContent = 'Make a print'; dirty = true; }
$('process').onclick = async () => {
  if (cy.phase !== 'live') { live(); return; }
  const id = ++job;
  state.stage = 'print'; apply();
  if (innerWidth <= 860) canvas.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  $('process').textContent = 'Back to live view';
  slow = .05; // the specimen has to lie almost still, like a real one
  cy.coat(); note('Freshly coated paper');
  await new Promise((r) => { setTimeout(r, 1300); });
  if (id !== job) return;
  note('Exposing: blue builds up in the light'); await cy.expose();
  if (id !== job) return;
  note('Washing: yellow sensitizer rinses out'); const done = cy.wash();
  setTimeout(() => { if (id === job && cy.phase === 'washing') note('Oxidizing: the blue deepens'); }, 5200);
  await done;
  if (id === job) note('Finished print');
};
let playing = !still;
const setPlay = (v) => { playing = v; $('play').textContent = v ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', v); };
$('play').onclick = () => { setPlay(!playing); flat?.video?.[playing ? 'play' : 'pause'](); };

// ---- own files ----------------------------------------------------------
$('file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  live(); note('Opening the file');
  try {
    let next;
    if (/\.glb$/i.test(f.name)) next = await openModel(f);
    else if (f.type.startsWith('image/')) { const bmp = await createImageBitmap(f, { imageOrientation: 'flipY' }); const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; next = { texture: t }; }
    else if (f.type.startsWith('video/')) { const v = document.createElement('video'); Object.assign(v, { src: URL.createObjectURL(f), muted: true, loop: true, playsInline: true }); await v.play(); const t = new THREE.VideoTexture(v); t.colorSpace = THREE.SRGBColorSpace; next = { texture: t, video: v }; }
    else throw new Error('type');
    flat?.video?.pause();
    state.subject = 'file';
    if (next.texture && state.mode === 'photogram') state.mode = 'positive';
    show(next); apply(); note('');
  } catch (err) { console.error(err); note('Could not open that file. Choose a GLB, photo or video.'); }
};
async function openModel(f) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const g = await new GLTFLoader().parseAsync(await f.arrayBuffer(), '');
  const root = new THREE.Group(); root.add(g.scene);
  const box = new THREE.Box3().setFromObject(g.scene); const size = box.getSize(new THREE.Vector3());
  const k = 4.8 / Math.max(size.x, size.y, size.z);
  g.scene.position.sub(box.getCenter(new THREE.Vector3())); root.scale.setScalar(k);
  g.scene.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.userData.cyanotype ||= { kind: 'shell', density: .38 }; } });
  const mixer = g.animations.length ? new THREE.AnimationMixer(g.scene) : null;
  mixer?.clipAction(g.animations[0]).play();
  const t0 = clock;
  return { root, height: 5.4, update: (t) => { if (mixer) mixer.setTime(Math.max(0, t - t0)); else root.rotation.y = (t - t0) * .3; } };
}

// ---- turning and measuring ----------------------------------------------
const spin = new THREE.Vector2(); let drag = null; let probe = null; let probing = false; let lastProbe = 0;
canvas.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
canvas.onpointermove = (e) => {
  probe = [e.offsetX, e.offsetY];
  if (!drag) return;
  spin.x += (e.clientX - drag[0]) * .008; spin.y = THREE.MathUtils.clamp(spin.y + (e.clientY - drag[1]) * .006, -1.2, 1.2);
  drag = [e.clientX, e.clientY]; dirty = true;
};
canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
canvas.onpointerleave = () => { probe = null; reading = null; drawCurve(); };
canvas.onkeydown = (e) => {
  const d = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
  if (d) { spin.x += d[0]; spin.y = THREE.MathUtils.clamp(spin.y + d[1], -1.2, 1.2); e.preventDefault(); dirty = true; }
};
let reading = null;
async function measure(now) {
  if (!probe || probing || now - lastProbe < 90) return;
  probing = true; lastProbe = now;
  try { const c = cy.options.coat; const [x, y] = probe; const inside = x > c.x && y > c.y && x < c.x + c.width && y < c.y + c.height; const m = inside ? await cy.measure(x, y) : null; reading = probe ? m : null; drawCurve(); } catch { reading = null; } finally { probing = false; }
}

// One emphasised curve; the other papers stay behind it as context.
const LO = -3.3; const HI = .3;
const paths = {}; for (const k in EMULSIONS) { const f = makeCurve(EMULSIONS[k].points); paths[k] = Array.from({ length: 73 }, (_, i) => { const x = LO + i / 72 * (HI - LO); return [x, f(x)]; }); }
function drawCurve() {
  const svg = $('curve'); const w = svg.clientWidth; const h = 132; if (!w) return;
  const X = (v) => 28 + (v - LO) / (HI - LO) * (w - 34); const Y = (d) => h - 24 - d / 1.65 * (h - 34);
  const line = (k) => paths[k].map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join('');
  const m = reading && { x: X(THREE.MathUtils.clamp(reading.logH, LO, HI)), y: Y(reading.density) };
  svg.innerHTML = [0, .5, 1, 1.5].map((d) => `<line x1="28" x2="${w - 6}" y1="${Y(d)}" y2="${Y(d)}" stroke="#d5dde2"/><text x="0" y="${Y(d) + 4}">${d}</text>`).join('')
    + [-3, -2, -1, 0].map((l) => `<text x="${X(l)}" y="${h - 6}" text-anchor="middle">${l}</text>`).join('')
    + `<text x="34" y="${Y(1.5) - 5}">Density</text><text x="${w - 6}" y="${Y(0) - 6}" text-anchor="end">log exposure</text>`
    + Object.keys(paths).filter((k) => k !== state.emulsion).map((k) => `<path d="${line(k)}" fill="none" stroke="#c3ced6" stroke-width="1.2"/>`).join('')
    + `<path d="${line(state.emulsion)}" fill="none" stroke="#0d4a86" stroke-width="2.4"/>`
    + (m ? `<line x1="${m.x}" x2="${m.x}" y1="${Y(1.6)}" y2="${Y(0)}" stroke="#c8541c"/><circle cx="${m.x}" cy="${m.y}" r="5" fill="#c8541c" stroke="#fff" stroke-width="2"/>` : '');
  $('reading').textContent = reading ? `log exposure ${reading.logH.toFixed(2)}, density ${reading.density.toFixed(2)}` : 'Point at the print to measure its density.';
}

// ---- loop ---------------------------------------------------------------
let clock = 4; let last = 0; let visible = true; let dirty = true; let settle = 0; let slowFrames = 0; let frames = 0;
const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); seen.observe(canvas);
function tick(now) {
  requestAnimationFrame(tick);
  const real = (now - last) / 1000; last = now;
  if (!visible || !subject || document.hidden) return;
  const dt = Math.min(.05, real);
  // Drop resolution in steps when the device cannot keep up.
  if (++frames > 40 && real < .5 && cy.phase === 'live') { slowFrames = real > .024 ? slowFrames + 1 : Math.max(0, slowFrames - 1); if (slowFrames > 40 && quality > .5) { quality *= .8; slowFrames = 0; frames = 0; frame(); } }
  if (playing) clock += dt * slow;
  if (dirty) { settle = 1.5 + state.persistence * 4; dirty = false; }
  settle -= dt;
  const busy = playing || drag || settle > 0 || cy.phase === 'exposing' || cy.phase === 'washing';
  if (busy) {
    if (flat) cy.renderTexture(flat.texture, dt, { rect: cy.options.coat });
    else { subject.update?.(clock); turn.rotation.set(spin.y, spin.x, 0); cy.render(scene, camera, dt); }
  }
  measure(now);
}

// ---- start --------------------------------------------------------------
function start(saved) {
  let s = saved?.mode ? saved : null;
  if (!s) try { s = JSON.parse(localStorage.getItem('cyanotype')); } catch { /* first visit */ }
  if (s) for (const k in START) if (typeof s[k] === typeof START[k]) state[k] = s[k];
  if (!SUBJECTS[state.subject]) state.subject = START.subject;
  if (!MODES[state.mode]) state.mode = START.mode;
  if (!STAGES[state.stage]) state.stage = START.stage;
  if (!PAPERS[state.emulsion]) state.emulsion = START.emulsion;
  setPlay(playing); show(made[state.subject] = SPECIMENS[state.subject]()); apply(); note('');
  requestAnimationFrame(tick);
}
const curveWatch = new ResizeObserver(drawCurve); curveWatch.observe($('curve'));
$('copy').onclick = async (e) => { try { await navigator.clipboard.writeText($('snippet').textContent); e.target.textContent = 'Copied'; } catch { getSelection().selectAllChildren($('snippet')); e.target.textContent = 'Selected'; } };
const hot = window.claude?.hot;
hot?.snapshot?.(() => state);
if (hot?.ready) hot.ready(start); else start(hot?.data);
window.cyanotype = cy;
