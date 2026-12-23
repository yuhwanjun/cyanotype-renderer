# cyanotype-renderer

English | [한국어](README.ko.md)

![Fish printed like an X-ray in Prussian blue](docs/screenshot.webp)

Prints a three.js scene, photo or video as a cyanotype negative, in real time (WebGL 2). It is not a blue colour filter: it computes ultraviolet transmission, exposure, a measured emulsion curve and the pigment's spectrum, in that order. The theory and sources are in [docs/RESEARCH.md](docs/RESEARCH.md).

[Open the demo](https://yuhwanjun.github.io/cyanotype-renderer/) (page text in Korean)

## Install

```sh
npm install yuhwanjun/cyanotype-renderer three
```

## Use

```js
import { CyanotypeRenderer } from 'cyanotype-renderer';

const cyanotype = new CyanotypeRenderer(renderer, { emulsion: 'gelatin', lightSize: 1 });

renderer.setAnimationLoop(() => cyanotype.render(scene, camera, dt)); // instead of renderer.render
```

`dt` is the frame time in seconds. Tested with SkinnedMesh, InstancedMesh, morph targets, Points, Line, material arrays, perspective and orthographic cameras, and render target output.

### How an object blocks ultraviolet

```js
mesh.userData.cyanotype = { kind: 'solid', density: 1.5 };
```

| Value | Meaning |
|---|---|
| `kind: 'shell'` | Default. A thin skin or sheet; `density` is optical density per layer |
| `kind: 'solid'` | A closed, filled mesh; `density` is per world unit of thickness. Not for meshes with holes |
| `kind: 'ignore'` | Not printed |
| `rim` | 0 to 1: how much tilted shells gain density |
| `map`, `mapInvert` | Texture that scales the density, such as leaf veins |
| `size` | Point size |

A float vertex attribute named `cyDensity` multiplies density per vertex. Density 1 blocks 90% of the light and 2 blocks 99%; clean whites need about 1.5.

### Meshes moved in the vertex shader

The film pass cannot see a displacement added with `onBeforeCompile`. Use `deform`, which applies to both the mesh's own material and the print.

```js
import { deform } from 'cyanotype-renderer';
const time = { value: 0 };
deform(mesh, 'void cyDeform(inout vec3 p, inout vec3 n) { p.x += sin(uTime + p.y); }', { uTime: time });
```

### Photos, video, canvas

```js
cyanotype.set({ mode: 'positive' });
cyanotype.renderTexture(videoTexture, dt, { fit: 'cover' });
```

### Options

Change any of them with `cyanotype.set({ ... })`. The full list with defaults is `DEFAULTS` in [src/index.js](src/index.js).

| Option | Effect |
|---|---|
| `mode` | `photogram`: shadows of the objects / `negative`: bright areas print blue / `positive`: bright areas stay white |
| `emulsion` | `gelatin`, `herschel`, `newAcid`, `newWater`, `dichromate`, or `[[logH, density], ...]` |
| `exposure` | Stops |
| `lightSize`, `light` | Diameter of the light in degrees; its tilt `[x, y]` |
| `persistence` | Seconds of light the paper remembers; long values give long exposures |
| `opacity` | Scales the density of every object |
| `bleach`, `tannin` | Toning with alkali and tannin |
| `grain`, `mottle`, `bleed`, `relief`, `solarize` | Paper texture, blotches, bleeding, surface relief, shadow reversal |
| `coat` | `'full'` or `{ x, y, width, height, roughness }`, the brushed area |
| `view` | Stage to show: `film`, `exposure`, `density`, `print` |
| `samples`, `resolution` | Quality against speed |

### Printing step by step

```js
cyanotype.coat();            // fresh yellow paper
await cyanotype.expose();    // gather light for exposeTime seconds
await cyanotype.wash();      // rinse, then oxidise
cyanotype.live();            // back to real time
```

Keep calling `render` while these run. `measure(x, y)` reads exposure and density at a point, and `palette.paper` is the paper colour for CSS. Call `fitPaper(scene)` when the scene changes size a lot.

## Performance

2.2 to 4.6 ms per frame at 2880×1800 (Apple M2 Ultra, Chrome, the four demo scenes as photograms). Not measured on other devices. If it is slow, lower `resolution` and the pixel ratio first.

## Limits

- `THREE.WebGLRenderer` only; WebGPURenderer (TSL) is not supported.
- Needs `EXT_color_buffer_float`. Without `EXT_float_blend`, `solid` objects lose precision.
- No refraction or scattering: glass is treated as an absorber of its thickness.

## Development

`npm install`, then `npm run dev` opens the demo. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credits

Code is [MIT](LICENSE). The emulsion curves were read from figures in Mike Ware's [*Cyanomicon*](https://www.mikeware.co.uk/downloads/-Cyanomicon.pdf) (2014). This project is not affiliated with the author.
