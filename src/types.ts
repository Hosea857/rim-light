export type ShapeId =
  | 'circle'
  | 'roundedSquare'
  | 'pill'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'pentagon'
  | 'blob';

export const SHAPE_IDS: readonly ShapeId[] = [
  'circle',
  'roundedSquare',
  'pill',
  'triangle',
  'diamond',
  'hexagon',
  'pentagon',
  'blob',
] as const;

export type GlassMode = 'off' | 'round' | 'fluted' | 'bevel';

export const GLASS_MODES: readonly GlassMode[] = ['off', 'round', 'fluted', 'bevel'] as const;

export interface GlassConfig {
  mode: GlassMode;
  ribs: number;       // 8..80
  relief: number;     // 0..100 (%) — surface curvature height H
  depth: number;      // 0..100 (%) — physical slab thickness T + air-gap distance D
  frost: number;      // 0..100 (%) — 5-level linear HDR Gaussian optical frost
  dispersion: number; // 0..100 (%) — 7-wavelength linear HDR Cauchy spectral dispersion
  angle: number;      // 0..180 (deg)
  radius: number;     // 0..80 (px)
  bevel: number;      // 0..100 (%) — 0kzh/glisse curtain curved bevel & edge-lit thickness
  width: number;      // 20..100 (%)
  height: number;     // 20..100 (%)
  x: number;          // -50..50 (%)
  y: number;          // -50..50 (%)
}

export interface RimLightParams {
  shape: ShapeId;
  width: number;      // 80..2400
  height: number;     // 80..2400
  x: number;          // -100..100 (%)
  y: number;          // -100..100 (%)
  tilt: number;       // -180..180 (deg)
  softSide: number;   // 0..360 (deg, 0 = top, clockwise)
  line: number;       // 0..60
  blur: number;       // 0..140
  tint: number;       // 0..100 (%)
  halo: number;       // 0..100 (%)
  prism: number;      // 0..100 (%)
  grain: number;      // 0..12 (%)
  movement: number;   // 0..100
  fill: string | null;
  top: string;
  bottom: string;
  haloColor: string;
  lineColor: string;
}

export interface PresetConfig {
  id: string;
  name: string;
  params: RimLightParams;
}

export interface Vec2 {
  x: number;
  y: number;
}
