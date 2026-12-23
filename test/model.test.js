import test from 'node:test';
import assert from 'node:assert/strict';
import { EMULSIONS, makeCurve, bakeCurve, LOGH_MIN, LOGH_MAX } from '../src/emulsions.js';
import { bakeInk, linearToHex, DENSITY_MAX } from '../src/spectral.js';

for (const [name, { points }] of Object.entries(EMULSIONS)) {
  test(`${name}: curve passes through every measured point without overshoot`, () => {
    const f = makeCurve(points);
    for (const [x, y] of points) assert.ok(Math.abs(f(x) - y) < 1e-9);
    for (let i = 0; i < points.length - 1; i++) for (let k = 1; k < 10; k++) {
      const v = f(points[i][0] + (k / 10) * (points[i + 1][0] - points[i][0]));
      const [a, b] = [points[i][1], points[i + 1][1]];
      assert.ok(v >= Math.min(a, b) - 1e-9 && v <= Math.max(a, b) + 1e-9);
    }
  });
  test(`${name}: linearisation table runs from paper to peak`, () => {
    const c = bakeCurve(points);
    for (let i = 1; i < c.inverse.length; i++) assert.ok(c.inverse[i] >= c.inverse[i - 1]);
    assert.ok(Math.abs(c.inverse.at(-1) - c.peakLogH) < .05);
    assert.ok(c.inverse[0] >= LOGH_MIN - 1e-6 && c.inverse.at(-1) <= LOGH_MAX + 1e-6);
  });
}

test('the dichromate paper loses density past its peak, as measured', () => {
  const f = makeCurve(EMULSIONS.dichromate.points);
  assert.ok(f(-.46) > f(-.12));
});

test('print colour darkens steadily and is blue', () => {
  const { data, width } = bakeInk();
  const at = (D) => [...data.slice(Math.round((D / DENSITY_MAX) * (width - 1)) * 4)].slice(0, 3);
  const Y = (c) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  for (let D = .1; D < 1.6; D += .1) assert.ok(Y(at(D)) < Y(at(D - .1)));
  for (const D of [.5, 1, 1.4]) { const [r, g, b] = at(D); assert.ok(b > g && g > r); }
});

test('typed-array colours convert to CSS hex', () => {
  assert.match(linearToHex(bakeInk().data.slice(0, 3)), /^#[0-9a-f]{6}$/);
});

test('unexposed sensitizer is yellow-green', () => {
  const { data, width, height } = bakeInk();
  const [r, g, b] = data.slice((height - 1) * width * 4);
  assert.ok(r > b * 2 && g > b * 2);
});
