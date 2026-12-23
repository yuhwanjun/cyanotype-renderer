import type { Camera, IUniform, Mesh, Object3D, Scene, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';

export type CurvePoint = [logExposure: number, density: number];
export type EmulsionName = 'gelatin' | 'herschel' | 'newAcid' | 'newWater' | 'dichromate';
export interface Emulsion { label: string; note: string; points: CurvePoint[] }

/** Measured characteristic curves, digitised from Mike Ware's Cyanomicon (2014). */
export const EMULSIONS: Record<EmulsionName, Emulsion>;

/** Default value of every option. */
export const DEFAULTS: Required<CyanotypeOptions>;

/** Monotone interpolation through measured points: log exposure in, density out. */
export function makeCurve(points: CurvePoint[]): (logExposure: number) => number;

/**
 * Vertex animation shared by a mesh's own material and the cyanotype film pass.
 * `glsl` must define `void cyDeform(inout vec3 p, inout vec3 n)`.
 */
export function deform<T extends Mesh>(mesh: T, glsl: string, uniforms?: Record<string, IUniform>): T;

/** A rectangle in CSS pixels, measured from the top left of the canvas. */
export interface Rect { x: number; y: number; width: number; height: number }

/** How an object absorbs ultraviolet light. Assign to `object.userData.cyanotype`. */
export interface CyanotypeObject {
  /** `shell` (default): density per layer. `solid`: density per world unit through a closed mesh. */
  kind?: 'shell' | 'solid' | 'ignore';
  density?: number;
  /** 0..1, how much tilted shells gain density. */
  rim?: number;
  /** Texture whose luminance and alpha multiply the density. */
  map?: Texture | null;
  mapInvert?: boolean;
  /** Point size, for Points only. */
  size?: number;
}

export interface CyanotypeOptions {
  mode?: 'photogram' | 'negative' | 'positive';
  emulsion?: EmulsionName | CurvePoint[];
  /** Stops relative to full exposure of bare paper. */
  exposure?: number;
  /** Seconds of light the paper integrates. */
  persistence?: number;
  /** Angular diameter of the light source in degrees. */
  lightSize?: number;
  /** Tangent of the light's tilt along x and y. */
  light?: [number, number];
  /** Multiplies the density of every object. */
  opacity?: number;
  /** Camera to paper; null places the sheet just behind the scene. */
  paperDistance?: number | null;
  gain?: number;
  gamma?: number;
  /** 1 applies a digital-negative correction curve, 0 prints a straight negative. */
  linearize?: number;
  negativeRange?: number;
  sensitivity?: 'pan' | 'ortho' | [number, number, number];
  contactGap?: number;
  bleach?: number;
  tannin?: number;
  warmth?: number;
  glare?: number;
  grain?: number;
  mottle?: number;
  relief?: number;
  bleed?: number;
  solarize?: number;
  coat?: 'full' | (Rect & { roughness?: number });
  seed?: number;
  view?: 'print' | 'film' | 'exposure' | 'density';
  samples?: number;
  resolution?: number;
  exposeTime?: number;
  washTime?: number;
  oxidizeTime?: number;
}

export type Phase = 'live' | 'coated' | 'exposing' | 'exposed' | 'washing' | 'done';

export class CyanotypeRenderer {
  constructor(renderer: WebGLRenderer, options?: CyanotypeOptions);
  readonly renderer: WebGLRenderer;
  readonly options: Required<CyanotypeOptions>;
  readonly phase: Phase;
  /** 0..1 within the current phase. */
  readonly progress: number;
  /** CSS colours of the paper and of any tone, 0 (paper) to 1 (deepest). */
  readonly palette: { paper: string; tone(t: number): string };

  set(options: CyanotypeOptions): this;
  /** Draw the print of a scene. `dt` is in seconds; `target` null draws to the canvas. */
  render(scene: Scene, camera: Camera, dt?: number, target?: WebGLRenderTarget | null): void;
  renderTexture(texture: Texture, dt?: number, options?: { fit?: 'cover' | 'contain'; rect?: Rect | null; target?: WebGLRenderTarget | null }): void;
  /** Recompute where the paper lies after the scene changes size. */
  fitPaper(scene: Object3D): void;

  /** Start over with unexposed, yellow paper. */
  coat(): this;
  /** Resolves with the phase reached; another call may interrupt it. */
  expose(): Promise<Phase>;
  wash(): Promise<Phase>;
  live(): this;

  /** Densitometer reading at a point in CSS pixels; null before the first frame. */
  measure(x: number, y: number): Promise<{ logH: number; density: number } | null>;
  dispose(): void;
}
