import * as THREE from 'three';

// The "film" pass: every object becomes an ultraviolet absorber lying above the paper.
// Additive blending accumulates, per pixel,
//   R = D   = optical density along the light path
//   G = D*h = density weighted by height above the paper (sets the penumbra)
//
// solid : closed volume, density per world unit. Front faces add, back faces subtract, so
//         the sum is the exact thickness and the exact height moment of that thickness.
// shell : thin skin or leaf, density per layer, divided by cos(theta) because the light
//         path through a tilted sheet is longer. This is what gives translucent rims.

const vertexShader = /* glsl */`
#include <common>
#include <batching_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
uniform float paperDepth;
uniform vec2 lightShear;
varying float vHeight;
varying vec3 vN;
varying vec3 vV;
varying float vLayer;
#ifdef CY_DENSITY_ATTR
  attribute float cyDensity;
#endif
#ifdef CY_MAP
  uniform mat3 cyMapTransform;
  varying vec2 vCyUv;
#endif
#ifdef CY_POINTS
  uniform float pointSize;
  uniform float pointScale;
#endif
//CY_DEFORM_PARS
void main() {
  #include <batching_vertex>
  #include <beginnormal_vertex>
  #include <begin_vertex>
  //CY_DEFORM
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vN = transformedNormal;
  vV = -mvPosition.xyz;
  vHeight = paperDepth + mvPosition.z;
  // Oblique light throws the shadow sideways in proportion to height above the paper.
  mvPosition.xy += lightShear * vHeight;
  gl_Position = projectionMatrix * mvPosition;
  vLayer = 1.0;
  #ifdef CY_DENSITY_ATTR
    vLayer = cyDensity;
  #endif
  #ifdef CY_MAP
    vCyUv = (cyMapTransform * vec3(uv, 1.0)).xy;
  #endif
  #ifdef CY_POINTS
    gl_PointSize = max(1.5, pointSize * pointScale / (isPerspectiveMatrix(projectionMatrix) ? -mvPosition.z : 1.0));
  #endif
}`;

const fragmentShader = /* glsl */`
#include <common>
#include <clipping_planes_pars_fragment>
uniform float density;
uniform float rim;
varying float vHeight;
varying vec3 vN;
varying vec3 vV;
varying float vLayer;
uniform bool perspective;
#ifdef CY_MAP
  uniform sampler2D cyMap;
  uniform float cyMapInvert;
  varying vec2 vCyUv;
#endif
void main() {
  #include <clipping_planes_fragment>
  float d = density * vLayer;
  #ifdef CY_MAP
    vec4 tx = texture2D(cyMap, vCyUv);
    float m = dot(tx.rgb, vec3(.2126, .7152, .0722));
    d *= mix(m, 1.0 - m, cyMapInvert) * tx.a;
  #endif
  float h = max(vHeight, 0.0);
  vec3 v = perspective ? normalize(vV) : vec3(0.0, 0.0, 1.0);
  #ifdef CY_SOLID
    float s = gl_FrontFacing ? 1.0 : -1.0;
    float path = 1.0 / max(v.z, .2);
    gl_FragColor = vec4(s * d * h * path, s * d * h * h * .5 * path, 0.0, 1.0);
  #else
    #ifdef CY_POINTS
      vec2 q = gl_PointCoord * 2.0 - 1.0;
      float rr = dot(q, q);
      if (rr > 1.0) discard;
      d *= mix(1.0, sqrt(1.0 - rr), .6);
    #elif !defined(CY_LINES)
      vec3 n = dot(vN, vN) > 1e-8 ? normalize(vN) : normalize(cross(dFdx(vV), dFdy(vV)));
      float c = abs(dot(n, v));
      d *= mix(1.0, 1.0 / max(c, .12), rim);
    #endif
    gl_FragColor = vec4(d, d * h, 0.0, 1.0);
  #endif
}`;

const worldScale = new THREE.Vector3();
const cache = new WeakMap();

/** Absorption settings of one object. Explicit userData wins, the rest is guessed from its material. */
function describe(object) {
  const own = object.userData.cyanotype || {};
  const mat = Array.isArray(object.material) ? object.material[0] : object.material;
  const kind = own.kind || 'shell';
  let density = own.density;
  if (density === undefined) {
    if (kind === 'solid') {
      if (!object.geometry.boundingSphere) object.geometry.computeBoundingSphere();
      object.getWorldScale(worldScale);
      density = 1.1 / Math.max(1e-6, object.geometry.boundingSphere.radius * worldScale.x);
    } else {
      const glass = mat.transmission || 0;
      density = .8 * (mat.transparent ? Math.max(.1, mat.opacity) : 1) * (1 - .7 * glass);
    }
  }
  return { ...own, kind, density, rim: own.rim ?? 1, map: own.map || null };
}

export function filmMaterialFor(object, frame) {
  const o = describe(object);
  const deform = object.userData.cyanotypeDeform;
  const key = [o.kind, !!o.map, !!object.geometry.attributes.cyDensity, deform ? deform.id : 0].join();
  let entry = cache.get(object);
  if (!entry || entry.key !== key) {
    entry?.material.dispose();
    const defines = {};
    if (o.kind === 'solid') defines.CY_SOLID = 1;
    if (o.map) defines.CY_MAP = 1;
    if (object.geometry.attributes.cyDensity) defines.CY_DENSITY_ATTR = 1;
    if (object.isPoints) defines.CY_POINTS = 1;
    if (object.isLine) defines.CY_LINES = 1;
    const material = new THREE.ShaderMaterial({
      name: 'CyanotypeFilm',
      defines,
      vertexShader: deform ? vertexShader.replace('//CY_DEFORM_PARS', deform.pars).replace('//CY_DEFORM', 'cyDeform(transformed, objectNormal);') : vertexShader,
      fragmentShader,
      uniforms: {
        density: { value: 1 }, rim: { value: 1 }, paperDepth: { value: 0 }, perspective: { value: true }, lightShear: { value: new THREE.Vector2() },
        cyMap: { value: null }, cyMapInvert: { value: 0 }, cyMapTransform: { value: new THREE.Matrix3() },
        pointSize: { value: .05 }, pointScale: { value: 1 },
        ...(deform ? deform.uniforms : null),
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      toneMapped: false,
      clipping: true,
    });
    material.forceSinglePass = true; // a two-pass double-sided draw would flip gl_FrontFacing
    entry = { key, material };
    cache.set(object, entry);
  }
  const u = entry.material.uniforms;
  const src = Array.isArray(object.material) ? object.material[0] : object.material;
  u.density.value = o.density * frame.opacity;
  u.paperDepth.value = frame.paperDepth;
  u.lightShear.value.copy(frame.lightShear);
  u.perspective.value = frame.perspective;
  u.pointScale.value = frame.pointScale;
  u.rim.value = o.rim;
  u.cyMap.value = o.map;
  u.cyMapInvert.value = o.mapInvert ? 1 : 0;
  if (o.map) { o.map.updateMatrix(); u.cyMapTransform.value.copy(o.map.matrix); }
  if (object.isPoints) u.pointSize.value = o.size ?? src.size;
  entry.material.clippingPlanes = src.clippingPlanes;
  return entry.material;
}

let deformId = 0;

/**
 * Gives a mesh a vertex animation that both its normal material and the film pass follow.
 * `glsl` must define `void cyDeform(inout vec3 p, inout vec3 n)`.
 */
export function deform(mesh, glsl, uniforms = {}) {
  const decl = Object.entries(uniforms).map(([k, u]) => {
    const v = u.value;
    const type = typeof v === 'number' ? 'float' : v.isVector2 ? 'vec2' : v.isVector3 ? 'vec3' : v.isVector4 ? 'vec4' : v.isTexture ? 'sampler2D' : null;
    if (!type) throw new Error(`deform(): unsupported uniform "${k}"`);
    return `uniform ${type} ${k};`;
  }).join('\n');
  const pars = `${decl}\n${glsl}`;
  const id = ++deformId;
  mesh.userData.cyanotypeDeform = { id, pars, uniforms };
  mesh.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${pars}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 cyP = position; cyDeform(cyP, objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = cyP;');
  };
  mesh.material.customProgramCacheKey = () => `cydeform${id}`;
  return mesh;
}
