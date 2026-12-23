// Characteristic (D/logH) curves of real cyanotype sensitizers.
//
// Points are read from the vector artwork of Mike Ware, "Cyanomicon" (2014),
// Figs. 7.1, 7.2 and 9.1: [log10(relative exposure), red reflectance density].
// Reading accuracy is about +-0.01 density.

export const EMULSIONS = {
  herschel: {
    label: 'Herschel 1842',
    note: 'Fig. 9.1',
    points: [[-3.21, .138], [-2.91, .153], [-2.59, .168], [-2.19, .185], [-1.95, .232], [-1.71, .296], [-1.45, .394], [-1.29, .475], [-1.14, .568], [-.99, .67], [-.83, .777], [-.6, .96], [-.44, 1.066], [-.32, 1.164], [-.19, 1.241], [-.11, 1.279]],
  },
  gelatin: {
    label: 'Herschel, gelatin-sized paper',
    note: 'Fig. 9.1',
    points: [[-3.28, .051], [-2.74, .053], [-2.43, .06], [-2.11, .066], [-1.95, .075], [-1.71, .117], [-1.62, .156], [-1.45, .27], [-1.22, .5], [-1.14, .59], [-.99, .802], [-.83, 1.028], [-.76, 1.13], [-.6, 1.283], [-.44, 1.372], [-.32, 1.402], [-.2, 1.417], [-.11, 1.417]],
  },
  newAcid: {
    label: 'New cyanotype, acid developed',
    note: 'Fig. 7.1',
    points: [[-3.28, .127], [-2.98, .14], [-2.67, .17], [-2.35, .238], [-2.03, .357], [-1.88, .438], [-1.71, .54], [-1.54, .676], [-1.38, .83], [-1.22, .983], [-1.07, 1.128], [-.91, 1.26], [-.76, 1.362], [-.6, 1.46], [-.46, 1.528], [-.28, 1.557], [-.12, 1.562]],
  },
  newWater: {
    label: 'New cyanotype, water developed',
    note: 'Fig. 7.1',
    points: [[-3.28, .093], [-2.98, .102], [-2.67, .106], [-2.35, .127], [-2.03, .179], [-1.71, .246], [-1.38, .349], [-1.22, .4], [-1.07, .451], [-.91, .528], [-.76, .651], [-.6, .945], [-.46, 1.332], [-.28, 1.498], [-.12, 1.537]],
  },
  dichromate: {
    label: 'New cyanotype + dichromate, 4x exposure',
    note: 'Fig. 7.2 (density falls again past the peak)',
    points: [[-3.28, .115], [-2.98, .174], [-2.67, .264], [-2.35, .396], [-2.03, .557], [-1.71, .732], [-1.38, .894], [-1.22, 1.03], [-1.07, 1.217], [-.91, 1.371], [-.76, 1.409], [-.6, 1.426], [-.46, 1.43], [-.28, 1.417], [-.12, 1.392]],
  },
};

/** Monotone cubic (Fritsch-Carlson) interpolation: no overshoot between measured points. */
export function makeCurve(points) {
  const n = points.length;
  const x = points.map((p) => p[0]);
  const y = points.map((p) => p[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  m.push(d[n - 2]);
  const SETTLE = .25; // beyond the last measured step the slope dies away over this many log units
  return (v) => {
    if (v <= x[0]) return y[0];
    if (v >= x[n - 1]) return y[n - 1] + m[n - 1] * SETTLE * (1 - Math.exp(-(v - x[n - 1]) / SETTLE));
    let i = 0;
    while (v > x[i + 1]) i++;
    const h = x[i + 1] - x[i];
    const t = (v - x[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

export const LOGH_MIN = -3.4;
export const LOGH_MAX = .8;

/**
 * Bakes a curve into `size` samples:
 *   density[i]  D at logH = LOGH_MIN .. LOGH_MAX
 *   inverse[i]  logH that yields a perceptually even step t = 0 (paper) .. 1 (Dmax);
 *               this is the "linearisation curve" used when making digital negatives.
 */
export function bakeCurve(points, size = 512) {
  const f = makeCurve(points);
  const density = new Float32Array(size);
  let peak = 0;
  for (let i = 0; i < size; i++) {
    density[i] = f(LOGH_MIN + (i / (size - 1)) * (LOGH_MAX - LOGH_MIN));
    if (density[i] > density[peak] + 1e-4) peak = i;
  }
  const dmin = density[0];
  const dmax = density[peak];
  const Lstar = (D) => { const Y = 10 ** -D; return Y > .008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y; };
  const L0 = Lstar(dmin);
  const L1 = Lstar(dmax);
  const inverse = new Float32Array(size);
  let j = 0;
  for (let i = 0; i < size; i++) {
    const target = L0 + (i / (size - 1)) * (L1 - L0);
    while (j < peak && Lstar(density[j]) > target) j++;
    inverse[i] = LOGH_MIN + (j / (size - 1)) * (LOGH_MAX - LOGH_MIN);
  }
  return { density, inverse, dmin, dmax, peakLogH: LOGH_MIN + (peak / (size - 1)) * (LOGH_MAX - LOGH_MIN) };
}
