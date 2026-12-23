// Colour of the print, computed from spectra instead of picked from a gradient.
//
// Prussian blue: the band shape follows the measured intervalence charge-transfer
// band (peak 1.68 eV, FWHM 0.80 eV; arXiv:2307.03883, Table 1, sample Ps) plus the
// weaker 400 nm band (Ware, Cyanomicon, App. II.5). Kubelka-Munk turns pigment load
// into reflectance; a small surface reflection limits the deepest density.

const STEP = 5;
const WL = [];
for (let l = 380; l <= 780; l += STEP) WL.push(l);

const D65_10NM = [49.98, 54.65, 82.75, 91.49, 93.43, 86.68, 104.86, 117.01, 117.81, 114.86, 115.92, 108.81, 109.35, 107.8, 104.79, 107.69, 104.41, 104.05, 100, 96.33, 95.79, 88.69, 90.01, 89.6, 87.7, 83.29, 83.7, 80.03, 80.21, 82.28, 78.28, 69.72, 71.61, 74.35, 61.6, 69.89, 75.09, 63.59, 46.42, 66.81, 63.38];
const d65 = (l) => { const t = (l - 380) / 10; const i = Math.min(Math.floor(t), 39); return D65_10NM[i] + (t - i) * (D65_10NM[i + 1] - D65_10NM[i]); };

// CIE 1931 fits: Wyman, Sloan & Shirley, JCGT 2(2), 2013.
const lobe = (l, mu, s1, s2) => { const t = (l - mu) * (l < mu ? s1 : s2); return Math.exp(-.5 * t * t); };
const xbar = (l) => .362 * lobe(l, 442, .0624, .0374) + 1.056 * lobe(l, 599.8, .0264, .0323) - .065 * lobe(l, 501.1, .049, .0382);
const ybar = (l) => .821 * lobe(l, 568.8, .0213, .0247) + .286 * lobe(l, 530.9, .0613, .0322);
const zbar = (l) => 1.217 * lobe(l, 437, .0845, .0278) + .681 * lobe(l, 459, .0385, .0725);

const eV = (l) => 1239.84 / l;
const band = (l, peak, fwhm) => { const t = (eV(l) - peak) / (fwhm / 2.3548); return Math.exp(-.5 * t * t); };

// Relative absorption coefficients.
const prussianBlue = WL.map((l) => (eV(l) / 1.68) * band(l, 1.68, .80) + .08 * band(l, 3.1, .7));
const sensitizer = WL.map((l) => 1.5 * band(l, 2.95, .55) + .9 * Math.exp((430 - l) / 26) + .05 * band(l, 1.75, .5)); // ferricyanide 420 nm + ferric citrate edge
const ferricHydroxide = WL.map((l) => .55 / (1 + Math.exp((l - 505) / 24)) + .02);
const ferricTannate = WL.map((l) => .42 * band(l, 2.15, .9) + .34 * Math.exp((400 - l) / 170) + .1);

const SURFACE = .021;
const kmReflectance = (ks) => 1 + ks - Math.sqrt(ks * ks + 2 * ks);
const reflect = (ks, surface = SURFACE) => surface + (1 - surface) * kmReflectance(ks);

const paperKS = (warmth) => WL.map((l) => .0022 + (.004 + .03 * warmth) * Math.exp((400 - l) / 60));

// Densitometer red channel (Status A red peaks near 620 nm).
const RED = WL.map((l) => Math.exp(-.5 * ((l - 620) / 14) ** 2));
const RED_SUM = RED.reduce((a, b) => a + b);
const redDensity = (R) => -Math.log10(R.reduce((a, r, i) => a + r * RED[i], 0) / RED_SUM);

const CMF = WL.map((l) => { const e = d65(l); return [xbar(l) * e, ybar(l) * e, zbar(l) * e]; });
const WHITE = CMF.reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]);
const D65_XYZ = [.95047, 1, 1.08883];

export function spectrumToLinearSRGB(R) {
  let X = 0; let Y = 0; let Z = 0;
  for (let i = 0; i < R.length; i++) { X += R[i] * CMF[i][0]; Y += R[i] * CMF[i][1]; Z += R[i] * CMF[i][2]; }
  X *= D65_XYZ[0] / WHITE[0]; Y *= D65_XYZ[1] / WHITE[1]; Z *= D65_XYZ[2] / WHITE[2];
  return [
    3.2406 * X - 1.5372 * Y - .4986 * Z,
    -.9689 * X + 1.8758 * Y + .0415 * Z,
    .0557 * X - .204 * Y + 1.057 * Z,
  ].map((v) => Math.max(0, v));
}

export const DENSITY_MAX = 1.7;

/**
 * Bakes the print colour table.
 *   x: red reflectance density above bare paper, 0 .. DENSITY_MAX
 *   y: unreacted sensitizer left in the paper, 0 .. 1
 * `glare` is how much of the surface reflection reaches the eye: 1 is what a densitometer sees,
 * lower values are a print lit from the side, the way prints are normally viewed.
 * Returns linear sRGB RGBA floats.
 */
export function bakeInk({ warmth = .5, bleach = 0, tannin = 0, width = 256, height = 16, glare = .3 } = {}) {
  const base = paperKS(warmth);
  const paperDensity = redDensity(base.map((k) => reflect(k)));
  const densityOf = (c) => redDensity(base.map((k, i) => reflect(k + c * prussianBlue[i]))) - paperDensity;

  // Toned stock: Prussian blue -> ferric hydroxide (alkali) -> ferric tannate (tannin).
  const pigment = WL.map((_, i) => (1 - bleach) * prussianBlue[i] + bleach * ((1 - tannin) * .5 * ferricHydroxide[i] + tannin * 1.25 * ferricTannate[i]) + (1 - bleach) * tannin * .28 * ferricTannate[i]);
  const stain = ferricTannate.map((k, i) => tannin * (.05 * k + .05 * ferricHydroxide[i]));

  const data = new Float32Array(width * height * 4);
  let lo = 0;
  for (let x = 0; x < width; x++) {
    const target = (x / (width - 1)) * DENSITY_MAX;
    let hi = 1e4;
    for (let k = 0; k < 48; k++) { const mid = (lo + hi) / 2; if (densityOf(mid) < target) lo = mid; else hi = mid; }
    const c = Math.min(lo, 400);
    for (let y = 0; y < height; y++) {
      const s = y / (height - 1);
      const rgb = spectrumToLinearSRGB(base.map((k, i) => reflect(k + stain[i] + c * pigment[i] + s * .9 * sensitizer[i], SURFACE * glare)));
      data.set([...rgb, 1], (y * width + x) * 4);
    }
  }
  return { data, width, height, paperDensity };
}

export const linearToHex = (rgb) => '#' + Array.from(rgb, (v) => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055)).toString(16).padStart(2, '0'); }).join('');
