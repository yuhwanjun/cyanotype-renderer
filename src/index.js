import * as THREE from 'three';
import { EMULSIONS, bakeCurve, makeCurve, LOGH_MIN, LOGH_MAX } from './emulsions.js';
import { bakeInk, linearToHex } from './spectral.js';
import { filmMaterialFor, deform } from './film.js';
import { quadVertex, paperFragment, tileFragment, reachFragment, probeFragment, exposeFragment, printFragment } from './shaders.js';

export { EMULSIONS, makeCurve, deform };

const VIEWS = { print: 0, film: 1, exposure: 2, density: 3 };
const SOURCES = { photogram: 0, positive: 1, negative: 2 };
const SENSITIVITY = { pan: [.2126, .7152, .0722], ortho: [.02, .38, .6] };

export const DEFAULTS = {
  mode: 'photogram',      // 'photogram' | 'negative' | 'positive'
  emulsion: 'gelatin',    // key of EMULSIONS, or an array of [logH, density]
  exposure: 0,            // stops relative to full exposure of bare paper
  persistence: .06,       // seconds of light the paper integrates (0 = instant)
  lightSize: 1,           // angular diameter of the UV source in degrees (sun 0.5, lamp bed 60+)
  light: [0, 0],          // tangent of the light's tilt, x and y; shifts shadows by height
  opacity: 1,             // multiplies the UV density of every object
  paperDistance: null,    // camera to paper; null places the sheet just behind the scene
  gain: 1, gamma: .8,     // tone of the scene image in negative / positive mode
  linearize: 1,           // 1 = negative made with a correction curve, 0 = straight negative
  negativeRange: 1.4,     // density range of a straight negative
  sensitivity: 'pan',     // 'pan' | 'ortho' | [r, g, b]
  contactGap: 0,          // softening in CSS px between film and paper (negative / positive)
  bleach: 0, tannin: 0,   // toning: alkali, then tea or tannic acid
  warmth: .5, glare: .3,  // paper colour; surface reflection reaching the eye
  grain: 1, mottle: .5, relief: 1, bleed: .4, solarize: 0,
  coat: 'full',           // 'full' or { x, y, width, height, roughness } in CSS px
  seed: 1,
  view: 'print',          // 'print' | 'film' | 'exposure' | 'density'
  samples: 28,            // penumbra taps
  resolution: 1,          // internal resolution relative to the output
  exposeTime: 8, washTime: 5, oxidizeTime: 5, // seconds, for expose() and wash()
};

const quad = (fragmentShader, uniforms, defines) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: quadVertex, fragmentShader, uniforms, defines: defines || {},
  depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
});
const U = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));

export class CyanotypeRenderer {
  constructor(renderer, options = {}) {
    if (!renderer.isWebGLRenderer) throw new Error('CyanotypeRenderer needs a THREE.WebGLRenderer (WebGL 2).');
    this.renderer = renderer;
    this.options = { ...DEFAULTS };
    this.phase = 'live'; // live | coated | exposing | washing | done
    this.progress = 0;
    this._size = new THREE.Vector2();
    this._bounds = new WeakMap();
    this._frame = 0;
    this._reset = true;
    this._swapped = [];
    this._none = new THREE.MeshBasicMaterial({ visible: false });
    this._clear = new THREE.Color();

    const gl = renderer.getContext();
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('CyanotypeRenderer needs EXT_color_buffer_float.');
    // Summing signed depths needs 32-bit floats; half floats still work but band on thick solids.
    // Shells only add, so scenes without solids take the cheaper format.
    this._floatBlend = !!gl.getExtension('EXT_float_blend');
    this._samplesOf = (type) => {
      const s = gl.getInternalformatParameter(gl.RENDERBUFFER, type === THREE.FloatType ? gl.RG32F : gl.RG16F, gl.SAMPLES);
      return s && s.length ? Math.min(4, Math.max(...s)) : 0;
    };

    this._scene = new THREE.Scene();
    this._camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this._mesh.frustumCulled = false;
    this._scene.add(this._mesh);

    const shared = U({
      film: null, curve: null, source: 0, gain: 1, gamma: 1, linearize: 1, negativeRange: 1.4,
      imageFit: new THREE.Vector4(1, 1, 0, 0), sensitivity: new THREE.Vector3(),
    });
    this._shared = shared;
    this._paper = quad(paperFragment, U({ resolution: new THREE.Vector2(), dpr: 1, coat: new THREE.Vector4(), fullCoat: true, roughness: 30, seed: 1 }));
    this._tile = quad(tileFragment, { film: shared.film, spread: { value: 0 }, maxRadius: { value: 1 } });
    this._reach = quad(reachFragment, U({ tiles: null }));
    this._probe = quad(probeFragment, U({ exposure: null, at: new THREE.Vector2() }));
    this._probeTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false });
    this._expose = quad(exposeFragment, { ...shared, ...U({ previous: null, reachMap: null, resolution: new THREE.Vector2(), spread: 0, maxRadius: 1, keep: 0, add: 1, frame: 0, contact: 0 }) }, { SAMPLES: DEFAULTS.samples });
    this._print = quad(printFragment, {
      ...shared,
      ...U({ exposure: null, paper: null, ink: null, resolution: new THREE.Vector2(), dpr: 1, ev: 0, grain: 1, mottle: 0, bleed: 0, relief: 1, solarize: 0, paperDensity: 0, wet: 0, wash: 0, oxidation: 0, view: 0, encode: true }),
    });
    this.set(options, true);
  }

  /** Change any option at run time. Unknown names throw, so typos do not pass silently. */
  set(options, first = false) {
    for (const k of Object.keys(options)) if (!(k in DEFAULTS)) throw new Error(`Unknown cyanotype option "${k}"`);
    const o = Object.assign(this.options, options);
    if (!(o.mode in SOURCES)) throw new Error(`Unknown mode "${o.mode}"`);
    if (!(o.view in VIEWS)) throw new Error(`Unknown view "${o.view}"`);
    const has = (...keys) => first || keys.some((k) => k in options);
    if (has('emulsion')) this._bakeCurve();
    if (has('warmth', 'bleach', 'tannin', 'glare')) this._bakeInk();
    if (has('coat', 'seed')) this._paperDirty = true;
    if (has('samples')) { this._expose.defines.SAMPLES = Math.max(4, Math.round(o.samples)); this._expose.needsUpdate = true; }
    if (has('mode')) this._reset = this.phase === 'live';
    return this;
  }

  _bakeCurve() {
    const { emulsion } = this.options;
    const points = Array.isArray(emulsion) ? emulsion : EMULSIONS[emulsion]?.points;
    if (!points) throw new Error(`Unknown emulsion "${emulsion}"`);
    const c = this.curve = bakeCurve(points);
    const half = new Uint16Array(c.density.length * 4);
    c.density.forEach((d, i) => { half[i * 4] = THREE.DataUtils.toHalfFloat(d); half[i * 4 + 1] = THREE.DataUtils.toHalfFloat(c.inverse[i]); });
    this._shared.curve.value?.dispose();
    this._shared.curve.value = this._table(half, c.density.length, 1);
  }

  _bakeInk() {
    const { warmth, bleach, tannin, glare } = this.options;
    const ink = bakeInk({ warmth, bleach, tannin, glare });
    const u = this._print.uniforms;
    u.ink.value?.dispose();
    u.ink.value = this._table(Uint16Array.from(ink.data, (v) => THREE.DataUtils.toHalfFloat(v)), ink.width, ink.height);
    u.paperDensity.value = ink.paperDensity;
    /** CSS colours of bare paper and deepest tone, for matching the page around the canvas. */
    this.palette = {
      paper: linearToHex(ink.data.slice(0, 3)),
      tone: (t) => linearToHex(ink.data.slice(Math.round(t * (ink.width - 1)) * 4, Math.round(t * (ink.width - 1)) * 4 + 3)),
    };
  }

  _table(data, w, h) {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }

  _resize(target) {
    if (target) this._size.set(target.width, target.height); else this.renderer.getDrawingBufferSize(this._size);
    const w = Math.max(1, Math.round(this._size.x * this.options.resolution));
    const h = Math.max(1, Math.round(this._size.y * this.options.resolution));
    if (this._w === w && this._h === h) return;
    this._w = w; this._h = h;
    this._disposeTargets();
    const make = (type, extra) => new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...extra });
    // 32-bit float textures are not filterable everywhere, so the density film is read unfiltered.
    this._film = null;
    this._makeFilm = (type) => make(type, { format: THREE.RGFormat, samples: this._samplesOf(type), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this._image = null; // made on first use by the camera modes
    this._makeImage = () => make(THREE.HalfFloatType, { samples: 4, depthBuffer: true });
    const mips = { format: THREE.RGFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };
    this._history = [make(THREE.HalfFloatType, mips), make(THREE.HalfFloatType, mips)];
    this._sheet = make(THREE.UnsignedByteType);
    const tile = () => new THREE.WebGLRenderTarget(Math.ceil(w / 16), Math.ceil(h / 16), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this._tiles = [tile(), tile()];
    this._paperDirty = true;
    this._reset = true;
  }

  _pass(material, target) {
    this._mesh.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this._scene, this._camera);
  }

  /** Recompute where the paper lies. Call after adding or removing large objects. */
  fitPaper(scene) {
    const box = new THREE.Box3();
    const one = new THREE.Box3();
    scene.updateMatrixWorld();
    scene.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isLine) && o.userData.cyanotype?.kind !== 'ignore') box.union(one.setFromObject(o, false)); });
    if (box.isEmpty()) box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const b = { center: box.getCenter(new THREE.Vector3()), half: box.getSize(new THREE.Vector3()).multiplyScalar(.5) };
    this._bounds.set(scene, b);
    return b;
  }

  _renderFilm(scene, camera) {
    const { renderer, options: o } = this;
    const { center, half } = this._bounds.get(scene) || this.fitPaper(scene);
    camera.updateMatrixWorld();
    const m = camera.matrixWorldInverse.elements;
    // How far the scene's box reaches along the view direction: the sheet touches its back.
    const reach = Math.abs(m[2]) * half.x + Math.abs(m[6]) * half.y + Math.abs(m[10]) * half.z;
    const paperDepth = o.paperDistance ?? -center.clone().applyMatrix4(camera.matrixWorldInverse).z + reach;
    const perspective = !!camera.isPerspectiveCamera;
    const pxPerUnit = this._h * camera.projectionMatrix.elements[5] * .5 / (perspective ? Math.max(1e-3, paperDepth) : 1);
    const frame = { opacity: o.opacity, paperDepth, perspective, lightShear: new THREE.Vector2(...o.light), pointScale: this._h * camera.projectionMatrix.elements[5] * .5 };

    this._spread = Math.tan(THREE.MathUtils.degToRad(Math.min(150, o.lightSize)) / 2) * pxPerUnit;
    this._maxRadius = THREE.MathUtils.clamp(this._spread * reach * 2.4, 0, 80);

    let solids = false;
    scene.traverseVisible((obj) => {
      if (!(obj.isMesh || obj.isPoints || obj.isLine || obj.isSprite)) return;
      solids ||= obj.userData.cyanotype?.kind === 'solid';
      this._swapped.push(obj, obj.material);
      obj.material = obj.isSprite || obj.userData.cyanotype?.kind === 'ignore' ? this._none : filmMaterialFor(obj, frame);
    });
    const type = solids && this._floatBlend ? THREE.FloatType : THREE.HalfFloatType;
    if (this._film?.texture.type !== type) { this._film?.dispose(); this._film = this._makeFilm(type); }
    const { background, overrideMaterial } = scene;
    const shadows = renderer.shadowMap.autoUpdate;
    scene.background = null; scene.overrideMaterial = null; renderer.shadowMap.autoUpdate = false;
    try {
      renderer.setRenderTarget(this._film);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      for (let i = 0; i < this._swapped.length; i += 2) this._swapped[i].material = this._swapped[i + 1];
      this._swapped.length = 0;
      scene.background = background; scene.overrideMaterial = overrideMaterial; renderer.shadowMap.autoUpdate = shadows;
    }
  }

  /** Expose a live three.js scene and draw the print. `target` null draws to the canvas. */
  render(scene, camera, dt = 1 / 60, target = null) {
    this._run(target, dt, () => {
      this._shared.imageFit.value.set(1, 1, 0, 0);
      if (this.options.mode === 'photogram') { this._renderFilm(scene, camera); return this._film.texture; }
      this._image ||= this._makeImage();
      this.renderer.setRenderTarget(this._image);
      this.renderer.setClearColor(0, 0);
      this.renderer.clear();
      this.renderer.render(scene, camera);
      return this._image.texture;
    }, SOURCES[this.options.mode]);
  }

  /**
   * Print any texture (photo, video, canvas). In photogram mode it is laid on the paper like a film.
   * `rect` ({ x, y, width, height } in CSS px) is the area to fill; the whole canvas by default.
   */
  renderTexture(texture, dt = 1 / 60, { fit = 'cover', rect = null, target = null } = {}) {
    this._run(target, dt, () => {
      const img = texture.image;
      const a = (img.videoWidth || img.naturalWidth || img.width) / (img.videoHeight || img.naturalHeight || img.height);
      const scale = (target ? 1 : this.renderer.getPixelRatio()) * this.options.resolution;
      const w = this._w / scale; const h = this._h / scale;
      const r = rect || { x: 0, y: 0, width: w, height: h };
      const b = r.width / r.height;
      const wide = fit === 'cover' ? a > b : a < b;
      const kx = (wide ? b / a : 1) * w / r.width; const ky = (wide ? 1 : a / b) * h / r.height;
      this._shared.imageFit.value.set(kx, ky, (.5 - (r.x + r.width / 2) / w) * kx, ((r.y + r.height / 2) / h - .5) * ky);
      return texture;
    }, SOURCES[this.options.mode === 'photogram' ? 'negative' : this.options.mode]);
  }

  _run(target, dt, draw, source) {
    const { renderer, options: o } = this;
    this._resize(target);
    const saved = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
    renderer.getClearColor(this._clear);
    renderer.autoClear = false;
    const dpr = target ? 1 : renderer.getPixelRatio();
    const scale = dpr * o.resolution;
    try {
      this._advance(dt);
      const s = this._shared;
      s.film.value = draw();
      s.source.value = source;
      s.gain.value = o.gain; s.gamma.value = o.gamma; s.linearize.value = o.linearize; s.negativeRange.value = o.negativeRange;
      s.sensitivity.value.fromArray(Array.isArray(o.sensitivity) ? o.sensitivity : SENSITIVITY[o.sensitivity]);
      renderer.autoClear = true;

      if (this._paperDirty) {
        const u = this._paper.uniforms;
        u.resolution.value.set(this._w, this._h); u.dpr.value = scale; u.seed.value = o.seed;
        u.fullCoat.value = o.coat === 'full';
        if (o.coat !== 'full') { const c = o.coat; u.coat.value.set(c.x, c.y, c.x + c.width, c.y + c.height); u.roughness.value = c.roughness ?? 34; }
        this._pass(this._paper, this._sheet);
        this._paperDirty = false;
      }

      const e = this._expose.uniforms;
      let keep; let add;
      if (this.phase === 'live') {
        keep = this._reset || o.persistence <= 0 ? 0 : Math.exp(-dt / o.persistence);
        add = 1 - keep;
      } else {
        keep = this._reset ? 0 : 1;
        add = this.phase === 'exposing' ? dt / o.exposeTime : 0;
      }
      this._reset = false;
      e.previous.value = this._history[0].texture;
      e.resolution.value.set(this._w, this._h);
      e.spread.value = this._spread || 0; e.maxRadius.value = Math.max(1, this._maxRadius || 1);
      e.keep.value = keep; e.add.value = add;
      e.frame.value = o.persistence > .1 || this.phase !== 'live' ? this._frame++ % 64 : 0;
      e.contact.value = o.contactGap * scale;
      if (source === 0) {
        const t = this._tile.uniforms;
        t.spread.value = this._spread; t.maxRadius.value = this._maxRadius;
        this._pass(this._tile, this._tiles[0]);
        this._reach.uniforms.tiles.value = this._tiles[0].texture;
        this._pass(this._reach, this._tiles[1]);
        e.reachMap.value = this._tiles[1].texture;
      }
      this._pass(this._expose, this._history[1]);
      this._history.reverse();

      const p = this._print.uniforms;
      p.exposure.value = this._history[0].texture; p.paper.value = this._sheet.texture;
      p.resolution.value.set(this._w, this._h); p.dpr.value = scale;
      p.ev.value = o.exposure;
      for (const k of ['grain', 'mottle', 'relief', 'bleed', 'solarize']) p[k].value = o[k];
      p.view.value = VIEWS[o.view];
      p.encode.value = !target && renderer.outputColorSpace === THREE.SRGBColorSpace;
      this._pass(this._print, target);
    } finally {
      renderer.setRenderTarget(saved.target);
      renderer.setClearColor(this._clear, saved.alpha);
      renderer.autoClear = saved.auto;
    }
  }

  _advance(dt) {
    const o = this.options;
    const p = this._print.uniforms;
    p.wet.value = this.phase === 'live' ? 0 : 1;
    if (this.phase === 'exposing') {
      this.progress = Math.min(1, this.progress + dt / o.exposeTime);
      p.wash.value = p.oxidation.value = 0;
      if (this.progress >= 1) this._to('exposed');
    } else if (this.phase === 'washing') {
      this.progress = Math.min(1, this.progress + dt / (o.washTime + o.oxidizeTime));
      const t = this.progress * (o.washTime + o.oxidizeTime);
      p.wash.value = Math.min(1, t / o.washTime);
      p.oxidation.value = THREE.MathUtils.smoothstep(t, o.washTime * .6, o.washTime + o.oxidizeTime);
      if (this.progress >= 1) this._to('done');
    } else if (this.phase === 'coated') p.wash.value = p.oxidation.value = 0;
  }

  _to(phase) {
    this.phase = phase;
    this.progress = 0;
    this._done?.(phase);
    this._done = null;
  }

  /** A fresh sheet of yellow, unexposed paper. */
  coat() { this._to('coated'); this._reset = true; return this; }
  /** Let light accumulate for `exposeTime` seconds. Resolves when the time is up. */
  expose() { if (this.phase !== 'coated') this.coat(); this._to('exposing'); return new Promise((r) => { this._done = r; }); }
  /** Rinse out the sensitizer and let the blue deepen in air. Resolves when finished. */
  wash() { this._to('washing'); return new Promise((r) => { this._done = r; }); }
  /** Back to continuous, real-time printing. */
  live() { this._to('live'); this._reset = true; return this; }

  /** Densitometer: exposure and density at a point given in CSS pixels from the top left. */
  async measure(x, y) {
    if (!this._history) return null;
    const scale = this.renderer.getPixelRatio() * this.options.resolution;
    const buf = new Float32Array(4);
    const px = THREE.MathUtils.clamp(Math.floor(x * scale), 0, this._w - 1);
    const py = THREE.MathUtils.clamp(this._h - 1 - Math.floor(y * scale), 0, this._h - 1);
    this._probe.uniforms.exposure.value = this._history[0].texture;
    this._probe.uniforms.at.value.set(px, py);
    const previous = this.renderer.getRenderTarget();
    this._pass(this._probe, this._probeTarget);
    this.renderer.setRenderTarget(previous);
    await this.renderer.readRenderTargetPixelsAsync(this._probeTarget, 0, 0, 1, 1, buf);
    const H = buf[0];
    const logH = Math.log10(Math.max(H, 1e-5)) + this.options.exposure * Math.log10(2);
    const t = THREE.MathUtils.clamp((logH - LOGH_MIN) / (LOGH_MAX - LOGH_MIN), 0, 1);
    return { logH, density: this.curve.density[Math.round(t * (this.curve.density.length - 1))] };
  }

  _disposeTargets() {
    for (const t of [this._film, this._image, this._sheet, ...(this._history || []), ...(this._tiles || [])]) t?.dispose();
  }

  dispose() {
    this._disposeTargets();
    this._shared.curve.value?.dispose();
    this._print.uniforms.ink.value?.dispose();
    for (const m of [this._paper, this._tile, this._reach, this._probe, this._expose, this._print, this._none]) m.dispose();
    this._probeTarget.dispose();
    this._mesh.geometry.dispose();
  }
}
