// Compiled, never run: checks that the published types match how the library is used.
import * as THREE from 'three';
import { CyanotypeRenderer, DEFAULTS, EMULSIONS, deform, makeCurve, type CyanotypeObject } from 'cyanotype-renderer';

const cy = new CyanotypeRenderer(new THREE.WebGLRenderer(), { emulsion: 'gelatin', light: [0, .2] });
const mesh = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshStandardMaterial());
mesh.userData.cyanotype = { kind: 'solid', density: 1.5 } satisfies CyanotypeObject;
deform(mesh, 'void cyDeform(inout vec3 p, inout vec3 n) {}', { uTime: { value: 0 } });
cy.set({ coat: { x: 0, y: 0, width: 10, height: 10 }, emulsion: [[-3, .1], [0, 1.4]] }).render(new THREE.Scene(), new THREE.PerspectiveCamera(), 1 / 60);
cy.renderTexture(new THREE.Texture(), .016, { fit: 'contain' });
const phase: string = await cy.coat().expose();
const reading = await cy.measure(1, 2);
const density: number | undefined = reading?.density;
const curve: number = makeCurve(EMULSIONS.herschel.points)(-1);
const paper: string = cy.palette.paper;
const size: number = DEFAULTS.lightSize;
// @ts-expect-error unknown mode
cy.set({ mode: 'sepia' });
export { phase, density, curve, paper, size };
