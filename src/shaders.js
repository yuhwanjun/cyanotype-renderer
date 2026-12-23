export const quadVertex = /* glsl */`
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const noise = /* glsl */`
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = .5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s / .97; }`;

// Paper sheet, baked once per resize.
//   R tooth height, G slope towards the light, B formation (cloudiness), A sensitizer coat
export const paperFragment = /* glsl */`
precision highp float;
uniform vec2 resolution; uniform float dpr; uniform vec4 coat; uniform bool fullCoat; uniform float roughness; uniform float seed;
in vec2 vUv; out vec4 outColor;
${noise}
float fibres(vec2 p) {
  float h = 0.0;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * .85 + .3; mat2 r = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec2 q = r * p + (vec2(fbm(p * .035 + float(i) * 9.0), fbm(p * .035 + 40.0 + float(i) * 5.0)) - .5) * 26.0;
    float n = vnoise(q * vec2(.045, .42) + float(i) * 31.0);
    h += pow(1.0 - abs(n * 2.0 - 1.0), 5.0) * smoothstep(.35, .7, vnoise(q * vec2(.03, .1) + 77.0));
  }
  return h;
}
float sheet(vec2 p) { return .62 * fbm(p * .42) + .3 * fbm(p * .085 + 11.0) + .13 * fibres(p); }

float stroke(vec2 p, float idx, float bh, float tooth) {
  float amp = roughness;
  float w = coat.z - coat.x;
  float bristle = vnoise(vec2(p.x * .004 + idx * 3.0, p.y * .55)) * .6 + vnoise(vec2(p.x * .01, p.y * .17 + idx)) * .4;
  float l = coat.x + (hash(vec2(idx, 1.0 + seed)) * .9 + bristle * .8 - .55) * amp;
  float r = coat.z - (hash(vec2(idx, 2.0 + seed)) * .9 + bristle * .9 - .55) * amp;
  float feather = amp * .32 + .5;
  float ragged = (tooth - .5) * feather * 1.6;
  float x = smoothstep(-feather, feather, min(p.x - l, r - p.x) + ragged);
  float wob = (fbm(vec2(p.x / w * 3.0 + idx * 5.0, idx + seed)) - .5) * bh * .26;
  float yc = coat.y + (idx + .5) * bh + wob * step(.5, idx);
  float ey = bh * .6 - abs(p.y - yc) + (vnoise(vec2(p.x * .02, idx * 7.0)) - .5) * amp * .18;
  return x * smoothstep(-1.2, 1.2 + amp * .03, ey + ragged * .25);
}
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * resolution / dpr;
  vec2 q = p + seed * 131.0;
  float h = sheet(q);
  float slope = (sheet(q + vec2(.7, .7)) - h);
  float formation = fbm(q * .012) * .65 + fbm(q * .05 + 3.0) * .35;
  float c = 1.0;
  if (!fullCoat) {
    float H = coat.w - coat.y;
    float n = max(3.0, floor(H / 92.0 + .5));
    float bh = H / n;
    float idx = floor((p.y - coat.y) / bh);
    float a = 0.0, sum = 0.0;
    for (int i = -1; i <= 1; i++) { float k = idx + float(i); if (k < 0.0 || k > n - 1.0) continue; float s = stroke(p, k, bh, h); a = max(a, s); sum += s; }
    c = a * (.92 + .05 * clamp(sum - 1.0, 0.0, 1.0));
    c *= .97 + .06 * vnoise(vec2(q.x * .006, q.y * .3));
  } else c = .93 + .06 * vnoise(vec2(q.x * .006, q.y * .3));
  outColor = vec4(h, .5 + slope * .8, formation, c);
}`;

// Light that gets through the film at one point, before any spreading.
const transmit = /* glsl */`
uniform sampler2D film; uniform sampler2D curve; uniform int source; uniform float gain; uniform float gamma; uniform float linearize; uniform float negativeRange; uniform vec4 imageFit; uniform vec3 sensitivity;
float tone(vec2 uv) {
  vec4 c = texture(film, (uv - .5) * imageFit.xy + .5 + imageFit.zw);
  float l = dot(max(c.rgb, 0.0), sensitivity) * gain;
  l = l / (1.0 + max(l - .6, 0.0) * .55);
  return pow(clamp(l, 0.0, 1.0), gamma);
}
// source 1: digital negative (scene highlights block the light). source 2: scene used as the film itself.
float imageLight(vec2 uv) {
  float t = tone(uv); if (source == 1) t = 1.0 - t;
  float lin = texture(curve, vec2(t, .5)).g;
  float raw = (t - 1.0) * negativeRange;
  return exp2(mix(raw, lin, linearize) * 3.321928);
}`;

// How far shadows reach, on a grid of 16 px tiles: first the largest penumbra inside each tile,
// then the largest one that can touch it from its neighbours. Keeps the taps where they matter.
export const tileFragment = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D film; uniform float spread; uniform float maxRadius;
out vec4 outColor;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy) * 16; ivec2 top = textureSize(film, 0) - 1; float m = 0.0;
  for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) {
    vec2 s = texelFetch(film, min(o + ivec2(x, y), top), 0).rg;
    if (s.r > 1e-3) m = max(m, clamp(s.g / s.r * spread, 0.0, maxRadius));
  }
  outColor = vec4(m);
}`;
export const reachFragment = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D tiles;
out vec4 outColor;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); ivec2 top = textureSize(tiles, 0) - 1; float m = 0.0;
  for (int y = -6; y <= 6; y++) for (int x = -6; x <= 6; x++) {
    ivec2 q = c + ivec2(x, y);
    if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, top))) continue;
    float r = texelFetch(tiles, q, 0).r;
    vec2 gap = max(abs(vec2(x, y)) - 1.0, 0.0) * 16.0;
    if (r >= length(gap)) m = max(m, r);
  }
  outColor = vec4(m);
}`;

// One texel of the exposure, copied into a format every WebGL 2 device can read back.
export const probeFragment = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D exposure; uniform vec2 at;
out vec4 outColor;
void main() { outColor = vec4(texelFetch(exposure, ivec2(at), 0).r, 0.0, 0.0, 1.0); }`;

export const exposeFragment = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D previous; uniform sampler2D reachMap; uniform vec2 resolution; uniform float spread; uniform float maxRadius; uniform float keep; uniform float add; uniform float frame; uniform float contact;
in vec2 vUv; out vec4 outColor;
${transmit}
const float GOLDEN = 2.39996323;
void main() {
  vec2 px = 1.0 / resolution;
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + frame * 5.588238, vec2(.06711056, .00583715))));
  float E;
  if (source == 0) {
    float R = texture(reachMap, vUv).r;
    if (R < 1.0) E = exp2(-3.321928 * max(texture(film, vUv).r, 0.0));
    else {
      // Every absorbing point spreads its shadow evenly over a disc of its own radius r.
      // Sampling radius uniformly makes each sample stand for an area 2*dist*R/N, so its
      // share here is that area over r*r. The shares add up to the shaded fraction.
      float shade = 0.0, cover = 0.0;
      for (int i = 0; i < SAMPLES; i++) {
        float dist = (float(i) + fract(ign * 7.13)) / float(SAMPLES) * (R + 1.0);
        float a = float(i) * GOLDEN + ign * 6.2831853;
        vec2 s = textureLod(film, vUv + vec2(cos(a), sin(a)) * dist * px, 0.0).rg;
        if (s.r < 1e-3) continue;
        float r = clamp(s.g / s.r * spread, 1.0, maxRadius);
        float w = clamp(r - dist + .5, 0.0, 1.0) * 2.0 * dist * (R + 1.0) / (float(SAMPLES) * r * r);
        shade += w * (1.0 - exp2(-3.321928 * s.r)); cover += w;
      }
      // Snap nearly full cover to full so deep whites stay free of sampling noise.
      float full = cover * (1.0 + .12 * smoothstep(.55, .9, cover));
      E = 1.0 - shade / max(cover, 1e-4) * min(1.0, full);
    }
  } else {
    E = imageLight(vUv);
    if (contact > .3) {
      float sum = E, n = 1.0;
      for (int i = 0; i < SAMPLES; i++) { float a = float(i) * GOLDEN + ign * 6.2831853; sum += imageLight(vUv + vec2(cos(a), sin(a)) * sqrt((float(i) + .5) / float(SAMPLES)) * contact * px); n++; }
      E = sum / n;
    }
  }
  float H = texture(previous, vUv).r;
  outColor = vec4(H * keep + E * add, E, 0.0, 1.0);
}`;

export const printFragment = /* glsl */`
precision highp float; precision highp sampler2D;
uniform sampler2D exposure; uniform sampler2D paper; uniform sampler2D ink;
uniform vec2 resolution; uniform float dpr; uniform float ev; uniform float grain; uniform float mottle; uniform float bleed; uniform float relief; uniform float solarize; uniform float paperDensity;
uniform float wet; uniform float wash; uniform float oxidation; uniform int view; uniform bool encode;
in vec2 vUv; out vec4 outColor;
${noise}
${transmit}
const float LMIN = -3.4, LMAX = .8;
float density(float logH) { return texture(curve, vec2((logH - LMIN) / (LMAX - LMIN), .5)).r; }
float toLog(float H) { return log2(max(H, 1e-5)) * .30103 + ev * .30103; }
vec3 srgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - .055, step(.0031308, c)); }
// The mip chain is coarse; a jittered lookup hides its texels under the paper grain.
float softH(vec2 uv, float lod, vec2 j) { return textureLod(exposure, uv + j * exp2(lod) / resolution, lod).r; }
void main() {
  vec4 pap = texture(paper, vUv);
  vec2 fibre = (vec2(pap.r, pap.b) - .5) * grain * 1.8 * dpr / resolution;
  float H = texture(exposure, vUv + fibre).r;
  vec3 col;
  if (view == 1) {
    float T = source == 0 ? exp2(-3.321928 * max(texture(film, vUv).r, 0.0)) : imageLight(vUv);
    col = vec3(pow(T, .8));
  } else if (view == 2) {
    col = vec3(pow(clamp(H, 0.0, 1.0), .8));
  } else {
    float logH = toLog(H) + (pap.r - .5) * grain * .16;
    float D = density(logH);
    // Loose pigment washed out of the shadows settles in nearby highlights.
    vec2 j = vec2(hash(gl_FragCoord.xy), hash(gl_FragCoord.yx + 19.0)) - .5;
    float near = density(toLog(softH(vUv, 4.0, j)));
    float wide = density(toLog(softH(vUv, 6.0, j)));
    D += bleed * .3 * max(mix(near, wide, .5) - D, 0.0) * (.5 + pap.b);
    if (view == 3) col = vec3(1.0 - D / 1.6);
    else {
      float formation = smoothstep(.2, .8, pap.b);
      float image = max(D - paperDensity, 0.0);
      float local = smoothstep(0.0, .4, wash * 1.75 - (1.0 - vUv.y) * .8 - formation * .55);
      float w = mix(1.0, local, wet);
      float ox = mix(1.0, oxidation, wet);
      // Past full exposure Prussian blue is photoreduced to colourless Prussian white;
      // air or peroxide turns it back, so in a finished print this is optional.
      float white = smoothstep(-.8, .25, logH) * mix(solarize, .62, wet) * mix(1.0, 1.0 - ox, wet);
      image *= (1.0 - white) * mix(.72, 1.0, ox);
      float coat = pap.a;
      image *= coat * (1.0 + (pap.r - .5) * grain * .26 + (pap.b - .5) * mottle * .42);
      image *= 1.0 - mottle * .35 * smoothstep(.70, .78, vnoise(gl_FragCoord.xy / dpr * .16 + 300.0)) * smoothstep(.55, .7, pap.r);
      float used = smoothstep(-2.2, -.3, logH);
      float s = wet * (1.0 - w) * coat * (1.0 - .75 * used);
      vec2 size = vec2(textureSize(ink, 0));
      col = texture(ink, (vec2(clamp(image / 1.7, 0.0, 1.0), clamp(s, 0.0, 1.0)) * (size - 1.0) + .5) / size).rgb;
      col *= 1.0 + (pap.g - .5) * relief * mix(1.0, .45, clamp(image, 0.0, 1.0));
      col *= 1.0 + (pap.b - .5) * .03 * relief;
    }
  }
  float n = hash(gl_FragCoord.xy + 5.0) + hash(gl_FragCoord.xy + 71.0) - 1.0;
  if (encode) col = srgb(max(col, 0.0)) + n / 255.0;
  outColor = vec4(col, 1.0);
}`;
