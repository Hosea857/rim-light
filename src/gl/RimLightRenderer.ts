import { DEFAULT_GLASS_CONFIG } from '../presets';
import { CONTOUR_SAMPLES, buildTransformedContour } from '../shapes';
import { GlassConfig, GlassMode, RimLightParams, ShapeId } from '../types';
import { hexToRgb01 } from '../utils/color';
import {
  BLUR_FRAGMENT_SHADER,
  FULLSCREEN_VERTEX_SHADER,
  MAX_UI_GLASS,
  POST_FRAGMENT_SHADER,
  RIM_LIGHT_SCENE_SHADER,
  TRAIL_FRAGMENT_SHADER,
  UI_GLASS_FRAGMENT_SHADER,
} from './rimLightShader';

export const VIRTUAL_HEIGHT = 1200;
const DEFAULT_MAX_PIXEL_COUNT = 1920 * 1200 * 2.25;
const BLUR_LEVEL_COUNT = 4;

interface SceneUniforms {
  uVirtualSize: WebGLUniformLocation | null;
  uPoints: WebGLUniformLocation | null;
  uTopColor: WebGLUniformLocation | null;
  uBottomColor: WebGLUniformLocation | null;
  uHaloColor: WebGLUniformLocation | null;
  uLineColor: WebGLUniformLocation | null;
  uFillColor: WebGLUniformLocation | null;
  uLine: WebGLUniformLocation | null;
  uBlur: WebGLUniformLocation | null;
  uTint: WebGLUniformLocation | null;
  uHalo: WebGLUniformLocation | null;
  uIgnition: WebGLUniformLocation | null;
  uCharge: WebGLUniformLocation | null;
  uParallax: WebGLUniformLocation | null;
  uShapeCenter: WebGLUniformLocation | null;
  uWaveProgress: WebGLUniformLocation | null;
}

interface TrailUniforms {
  uSceneTex: WebGLUniformLocation | null;
  uPrevTrailTex: WebGLUniformLocation | null;
  uTrailDecay: WebGLUniformLocation | null;
}

interface BlurUniforms {
  uSrcTex: WebGLUniformLocation | null;
  uDirection: WebGLUniformLocation | null;
}

interface PostUniforms {
  uLevel0: WebGLUniformLocation | null;
  uLevel1: WebGLUniformLocation | null;
  uLevel2: WebGLUniformLocation | null;
  uLevel3: WebGLUniformLocation | null;
  uLevel4: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uStageCenterUv: WebGLUniformLocation | null;
  uPrism: WebGLUniformLocation | null;
  uGlassMode: WebGLUniformLocation | null;
  uGlassOptics: WebGLUniformLocation | null;
  uGlassPrism: WebGLUniformLocation | null;
  uGlassRegion: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uLightDir: WebGLUniformLocation | null;
  uHaloColor: WebGLUniformLocation | null;
  uLineColor: WebGLUniformLocation | null;
  uCharge: WebGLUniformLocation | null;
  uWaveProgress: WebGLUniformLocation | null;
  uGrain: WebGLUniformLocation | null;
  uGrainSeed: WebGLUniformLocation | null;
  uApplyGrain: WebGLUniformLocation | null;
}

interface UiGlassUniforms {
  uArtworkTex: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uLightDir: WebGLUniformLocation | null;
  uHaloColor: WebGLUniformLocation | null;
  uLineColor: WebGLUniformLocation | null;
  uGrain: WebGLUniformLocation | null;
  uGrainSeed: WebGLUniformLocation | null;
  uDropletHasLayers: WebGLUniformLocation | null;
  uDropletTrackRect: WebGLUniformLocation | null;
  uDropletFillRect: WebGLUniformLocation | null;
  uDropletTrackColor: WebGLUniformLocation | null;
  uDropletFillStart: WebGLUniformLocation | null;
  uDropletFillEnd: WebGLUniformLocation | null;
  uDropletFillGrad: WebGLUniformLocation | null;
  uUiGlassCount: WebGLUniformLocation | null;
  uUiGlassRect: WebGLUniformLocation | null;
  uUiGlassRadius: WebGLUniformLocation | null;
  uUiGlassCurve: WebGLUniformLocation | null;
  uUiGlassOpacity: WebGLUniformLocation | null;
  uUiGlassTintA: WebGLUniformLocation | null;
  uUiGlassStyle: WebGLUniformLocation | null;
}

export type UiGlassVariant = 'panel' | 'clear' | 'lens' | 'droplet';

export interface DropletTrackLayers {
  active: boolean;
  trackCenterX: number; // backing canvas px (y-down)
  trackCenterY: number;
  trackHalfW: number;
  trackHalfH: number;   // magnified rail half-height (e.g. 4.2 * dpr)
  fillCenterX: number;
  fillCenterY: number;
  fillHalfW: number;
  fillHalfH: number;
  fillGradStartX: number; // backing px X where fill gradient begins
  fillGradSpanX: number;  // backing px total track width for smooth gradient
  trackColor: [number, number, number, number];
  fillColorStart: [number, number, number];
  fillColorEnd: [number, number, number];
}

export interface UiGlassBox {
  centerX: number; // backing pixels (y-down)
  centerY: number; // backing pixels (y-down)
  width: number;   // backing pixels
  height: number;  // backing pixels
  radius: number;  // backing pixels
  curve: number;   // 2.0 for CSS-matched circular corners & pills
  opacity: number; // 0..1 smooth fade
  tintA: number;   // optional override multiplier (1.0 = variant's native crystal tint)
  variant?: UiGlassVariant; // defaults to 'clear' if omitted
  pointerX?: number;        // optional normalized 0..1 pointer bloom X inside box (-1 = inactive)
  pointerY?: number;        // optional normalized 0..1 pointer bloom Y inside box (-1 = inactive)
  pressAmt?: number;        // optional 0..1 press illumination intensity
}

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
}

interface BlurPyramidLevel {
  w: number;
  h: number;
  tmp: FboTarget;
  dst: FboTarget;
}

export interface RenderState {
  fromShape: ShapeId;
  toShape: ShapeId;
  morphT: number;
  params: RimLightParams;
  animAngleOffset: number;
  stageCenterXRatio: number;
  stageCenterYRatio: number;
  grainSeed: number;
  glass?: GlassConfig;
  trailDecay?: number;
  ignition?: number;
  charge?: number;
  waveProgress?: number;
  parallaxX?: number;
  parallaxY?: number;
  scaleMul?: number;
  /** Backing pixels per CSS pixel for resolution-independent glass bevels & rim light */
  dpr?: number;
  /** Up to 8 live UI Liquid Glass panes (omit or pass [] for thumbnails) */
  uiGlassBoxes?: readonly UiGlassBox[];
  /** Analytical slider track + active fill SDF layers refracted inside Pass 4 'droplet' */
  dropletLayers?: DropletTrackLayers | null;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('Shader compile error:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vert);
  gl.attachShader(prog, frag);
  gl.linkProgram(prog);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error('Program link error:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function createFbo(gl: WebGL2RenderingContext, width: number, height: number, useHdr: boolean): FboTarget | null {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) return null;

  const internalFormat = useHdr ? gl.RGBA16F : gl.RGBA8;
  const texType = useHdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, texType, null);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  return { fbo, tex };
}

function createArtworkFbo(gl: WebGL2RenderingContext, width: number, height: number): FboTarget | null {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) return null;

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    return null;
  }
  return { fbo, tex };
}

function probeHalfFloatHdrSupport(gl: WebGL2RenderingContext): boolean {
  const extFloat = gl.getExtension('EXT_color_buffer_float');
  const extHalf = gl.getExtension('EXT_color_buffer_half_float');
  if (!extFloat && !extHalf) return false;
  const probe = createFbo(gl, 4, 4, true);
  if (!probe) return false;
  gl.deleteFramebuffer(probe.fbo);
  gl.deleteTexture(probe.tex);
  return true;
}

function destroyFbo(gl: WebGL2RenderingContext, target: FboTarget | null): void {
  if (!target) return;
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.tex);
}

const GLASS_MODE_INDEX: Record<GlassMode, number> = {
  off: 0,
  round: 1,
  fluted: 2,
  bevel: 3,
};

const UI_VARIANT_INDEX: Record<UiGlassVariant, number> = {
  panel: 0,
  clear: 1,
  lens: 2,
  droplet: 3,
};

export class RimLightRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private useHdr = false;
  private sceneProg: WebGLProgram | null = null;
  private trailProg: WebGLProgram | null = null;
  private blurProg: WebGLProgram | null = null;
  private postProg: WebGLProgram | null = null;
  private uiGlassProg: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;

  private sceneUniforms: SceneUniforms | null = null;
  private trailUniforms: TrailUniforms | null = null;
  private blurUniforms: BlurUniforms | null = null;
  private postUniforms: PostUniforms | null = null;
  private uiGlassUniforms: UiGlassUniforms | null = null;

  private sceneFbo: FboTarget | null = null;
  private trailFboA: FboTarget | null = null;
  private trailFboB: FboTarget | null = null;
  private artworkFbo: FboTarget | null = null;
  private blurLevels: BlurPyramidLevel[] = [];
  private fboWidth = 0;
  private fboHeight = 0;
  private trailPing = 0;
  private trailPrimed = false;

  private contextLost = false;
  private maxPixelCount: number;

  private contourXY = new Float32Array(CONTOUR_SAMPLES * 2);
  private pointUniformBuf = new Float32Array(CONTOUR_SAMPLES * 4);
  private uiRectBuf = new Float32Array(MAX_UI_GLASS * 4);
  private uiRadiusBuf = new Float32Array(MAX_UI_GLASS);
  private uiCurveBuf = new Float32Array(MAX_UI_GLASS);
  private uiOpacityBuf = new Float32Array(MAX_UI_GLASS);
  private uiTintABuf = new Float32Array(MAX_UI_GLASS);
  private uiStyleBuf = new Float32Array(MAX_UI_GLASS * 4);

  constructor(canvas: HTMLCanvasElement, options?: { preserveDrawingBuffer?: boolean; maxPixelCount?: number }) {
    this.canvas = canvas;
    this.maxPixelCount = options?.maxPixelCount ?? DEFAULT_MAX_PIXEL_COUNT;

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: options?.preserveDrawingBuffer ?? false,
    });

    if (!gl) {
      throw new Error('WebGL2 is required to render Rim Light.');
    }

    this.gl = gl;
    this.useHdr = probeHalfFloatHdrSupport(gl);
    this.initPipeline();

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    this.fboWidth = 0;
    this.fboHeight = 0;
    this.trailPrimed = false;
    this.sceneFbo = null;
    this.trailFboA = null;
    this.trailFboB = null;
    this.artworkFbo = null;
    this.blurLevels = [];
    if (this.gl) {
      this.useHdr = probeHalfFloatHdrSupport(this.gl);
    }
    this.initPipeline();
  };

  private initPipeline(): void {
    const gl = this.gl;
    if (!gl) return;

    this.sceneProg = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, RIM_LIGHT_SCENE_SHADER);
    this.trailProg = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, TRAIL_FRAGMENT_SHADER);
    this.blurProg = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, BLUR_FRAGMENT_SHADER);
    this.postProg = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, POST_FRAGMENT_SHADER);
    this.uiGlassProg = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, UI_GLASS_FRAGMENT_SHADER);

    if (!this.sceneProg || !this.trailProg || !this.blurProg || !this.postProg || !this.uiGlassProg) {
      return;
    }

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) return;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.vao = vao;
    this.vbo = vbo;

    const sp = this.sceneProg;
    this.sceneUniforms = {
      uVirtualSize: gl.getUniformLocation(sp, 'uVirtualSize'),
      uPoints: gl.getUniformLocation(sp, 'uPoints'),
      uTopColor: gl.getUniformLocation(sp, 'uTopColor'),
      uBottomColor: gl.getUniformLocation(sp, 'uBottomColor'),
      uHaloColor: gl.getUniformLocation(sp, 'uHaloColor'),
      uLineColor: gl.getUniformLocation(sp, 'uLineColor'),
      uFillColor: gl.getUniformLocation(sp, 'uFillColor'),
      uLine: gl.getUniformLocation(sp, 'uLine'),
      uBlur: gl.getUniformLocation(sp, 'uBlur'),
      uTint: gl.getUniformLocation(sp, 'uTint'),
      uHalo: gl.getUniformLocation(sp, 'uHalo'),
      uIgnition: gl.getUniformLocation(sp, 'uIgnition'),
      uCharge: gl.getUniformLocation(sp, 'uCharge'),
      uParallax: gl.getUniformLocation(sp, 'uParallax'),
      uShapeCenter: gl.getUniformLocation(sp, 'uShapeCenter'),
      uWaveProgress: gl.getUniformLocation(sp, 'uWaveProgress'),
    };

    const tp = this.trailProg;
    this.trailUniforms = {
      uSceneTex: gl.getUniformLocation(tp, 'uSceneTex'),
      uPrevTrailTex: gl.getUniformLocation(tp, 'uPrevTrailTex'),
      uTrailDecay: gl.getUniformLocation(tp, 'uTrailDecay'),
    };

    const bp = this.blurProg;
    this.blurUniforms = {
      uSrcTex: gl.getUniformLocation(bp, 'uSrcTex'),
      uDirection: gl.getUniformLocation(bp, 'uDirection'),
    };

    const pp = this.postProg;
    this.postUniforms = {
      uLevel0: gl.getUniformLocation(pp, 'uLevel0'),
      uLevel1: gl.getUniformLocation(pp, 'uLevel1'),
      uLevel2: gl.getUniformLocation(pp, 'uLevel2'),
      uLevel3: gl.getUniformLocation(pp, 'uLevel3'),
      uLevel4: gl.getUniformLocation(pp, 'uLevel4'),
      uResolution: gl.getUniformLocation(pp, 'uResolution'),
      uStageCenterUv: gl.getUniformLocation(pp, 'uStageCenterUv'),
      uPrism: gl.getUniformLocation(pp, 'uPrism'),
      uGlassMode: gl.getUniformLocation(pp, 'uGlassMode'),
      uGlassOptics: gl.getUniformLocation(pp, 'uGlassOptics'),
      uGlassPrism: gl.getUniformLocation(pp, 'uGlassPrism'),
      uGlassRegion: gl.getUniformLocation(pp, 'uGlassRegion'),
      uDpr: gl.getUniformLocation(pp, 'uDpr'),
      uLightDir: gl.getUniformLocation(pp, 'uLightDir'),
      uHaloColor: gl.getUniformLocation(pp, 'uHaloColor'),
      uLineColor: gl.getUniformLocation(pp, 'uLineColor'),
      uCharge: gl.getUniformLocation(pp, 'uCharge'),
      uWaveProgress: gl.getUniformLocation(pp, 'uWaveProgress'),
      uGrain: gl.getUniformLocation(pp, 'uGrain'),
      uGrainSeed: gl.getUniformLocation(pp, 'uGrainSeed'),
      uApplyGrain: gl.getUniformLocation(pp, 'uApplyGrain'),
    };

    const up = this.uiGlassProg;
    this.uiGlassUniforms = {
      uArtworkTex: gl.getUniformLocation(up, 'uArtworkTex'),
      uResolution: gl.getUniformLocation(up, 'uResolution'),
      uDpr: gl.getUniformLocation(up, 'uDpr'),
      uLightDir: gl.getUniformLocation(up, 'uLightDir'),
      uHaloColor: gl.getUniformLocation(up, 'uHaloColor'),
      uLineColor: gl.getUniformLocation(up, 'uLineColor'),
      uGrain: gl.getUniformLocation(up, 'uGrain'),
      uGrainSeed: gl.getUniformLocation(up, 'uGrainSeed'),
      uDropletHasLayers: gl.getUniformLocation(up, 'uDropletHasLayers'),
      uDropletTrackRect: gl.getUniformLocation(up, 'uDropletTrackRect'),
      uDropletFillRect: gl.getUniformLocation(up, 'uDropletFillRect'),
      uDropletTrackColor: gl.getUniformLocation(up, 'uDropletTrackColor'),
      uDropletFillStart: gl.getUniformLocation(up, 'uDropletFillStart'),
      uDropletFillEnd: gl.getUniformLocation(up, 'uDropletFillEnd'),
      uDropletFillGrad: gl.getUniformLocation(up, 'uDropletFillGrad'),
      uUiGlassCount: gl.getUniformLocation(up, 'uUiGlassCount'),
      uUiGlassRect: gl.getUniformLocation(up, 'uUiGlassRect'),
      uUiGlassRadius: gl.getUniformLocation(up, 'uUiGlassRadius'),
      uUiGlassCurve: gl.getUniformLocation(up, 'uUiGlassCurve'),
      uUiGlassOpacity: gl.getUniformLocation(up, 'uUiGlassOpacity'),
      uUiGlassTintA: gl.getUniformLocation(up, 'uUiGlassTintA'),
      uUiGlassStyle: gl.getUniformLocation(up, 'uUiGlassStyle'),
    };
  }

  private destroyBlurLevels(gl: WebGL2RenderingContext): void {
    for (const lvl of this.blurLevels) {
      destroyFbo(gl, lvl.tmp);
      destroyFbo(gl, lvl.dst);
    }
    this.blurLevels = [];
  }

  private ensureFbos(width: number, height: number): boolean {
    const gl = this.gl;
    if (!gl) return false;
    if (
      this.fboWidth === width &&
      this.fboHeight === height &&
      this.sceneFbo &&
      this.trailFboA &&
      this.trailFboB &&
      this.artworkFbo &&
      this.blurLevels.length === BLUR_LEVEL_COUNT
    ) {
      return true;
    }

    destroyFbo(gl, this.sceneFbo);
    destroyFbo(gl, this.trailFboA);
    destroyFbo(gl, this.trailFboB);
    destroyFbo(gl, this.artworkFbo);
    this.destroyBlurLevels(gl);

    this.sceneFbo = createFbo(gl, width, height, this.useHdr);
    this.trailFboA = createFbo(gl, width, height, this.useHdr);
    this.trailFboB = createFbo(gl, width, height, this.useHdr);
    this.artworkFbo = createArtworkFbo(gl, width, height);

    // 4 downsampled separable Gaussian blur levels (1/2, 1/4, 1/8, 1/16) in Linear HDR
    let lw = width;
    let lh = height;
    const levels: BlurPyramidLevel[] = [];
    for (let i = 0; i < BLUR_LEVEL_COUNT; i++) {
      lw = Math.max(4, Math.floor(lw / 2));
      lh = Math.max(4, Math.floor(lh / 2));
      const tmp = createFbo(gl, lw, lh, this.useHdr);
      const dst = createFbo(gl, lw, lh, this.useHdr);
      if (!tmp || !dst) {
        destroyFbo(gl, tmp);
        destroyFbo(gl, dst);
        for (const created of levels) {
          destroyFbo(gl, created.tmp);
          destroyFbo(gl, created.dst);
        }
        return false;
      }
      levels.push({ w: lw, h: lh, tmp, dst });
    }
    this.blurLevels = levels;

    this.fboWidth = width;
    this.fboHeight = height;
    this.trailPrimed = false;
    this.trailPing = 0;

    return Boolean(
      this.sceneFbo &&
        this.trailFboA &&
        this.trailFboB &&
        this.artworkFbo &&
        this.blurLevels.length === BLUR_LEVEL_COUNT
    );
  }

  public resetTrail(): void {
    this.trailPrimed = false;
  }

  public resize(cssWidth: number, cssHeight: number, explicitScale?: number): void {
    const dpr = explicitScale ?? Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    let pw = Math.max(1, Math.round(cssWidth * dpr));
    let ph = Math.max(1, Math.round(cssHeight * dpr));

    const pixelCount = pw * ph;
    if (pixelCount > this.maxPixelCount) {
      const scale = Math.sqrt(this.maxPixelCount / pixelCount);
      pw = Math.max(1, Math.round(pw * scale));
      ph = Math.max(1, Math.round(ph * scale));
    }

    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  public setExactPixelSize(width: number, height: number): void {
    const pw = Math.max(1, Math.round(width));
    const ph = Math.max(1, Math.round(height));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  public render(state: RenderState): {
    virtualW: number;
    virtualH: number;
    centerX: number;
    centerY: number;
    contourXY: Float32Array;
  } {
    const gl = this.gl;
    const pw = this.canvas.width;
    const ph = this.canvas.height;
    const aspect = pw / Math.max(1, ph);
    const virtualH = VIRTUAL_HEIGHT;
    const virtualW = virtualH * aspect;

    const { params, fromShape, toShape, morphT, animAngleOffset } = state;
    const scaleMul = state.scaleMul ?? 1;

    const baseCx = virtualW * state.stageCenterXRatio;
    const baseCy = virtualH * state.stageCenterYRatio;
    const centerX = baseCx + (params.x / 100) * virtualW;
    const centerY = baseCy + (params.y / 100) * virtualH;

    buildTransformedContour(
      fromShape,
      toShape,
      morphT,
      params.width * scaleMul,
      params.height * scaleMul,
      params.tilt,
      centerX,
      centerY,
      this.contourXY
    );

    if (
      !gl ||
      !this.sceneProg ||
      !this.trailProg ||
      !this.blurProg ||
      !this.postProg ||
      !this.uiGlassProg ||
      !this.vao ||
      !this.sceneUniforms ||
      !this.trailUniforms ||
      !this.blurUniforms ||
      !this.postUniforms ||
      !this.uiGlassUniforms ||
      this.contextLost
    ) {
      return { virtualW, virtualH, centerX, centerY, contourXY: this.contourXY };
    }

    if (!this.ensureFbos(pw, ph) || !this.sceneFbo || !this.trailFboA || !this.trailFboB || !this.artworkFbo) {
      return { virtualW, virtualH, centerX, centerY, contourXY: this.contourXY };
    }

    const effAngleRad = ((params.softSide + animAngleOffset) * Math.PI) / 180;
    const softDx = Math.sin(effAngleRad);
    const softDy = -Math.cos(effAngleRad);

    for (let i = 0; i < CONTOUR_SAMPLES; i++) {
      const px = this.contourXY[i * 2];
      const py = this.contourXY[i * 2 + 1];
      const rx = px - centerX;
      const ry = py - centerY;
      const rLen = Math.hypot(rx, ry) || 1;
      const align = (rx / rLen) * softDx + (ry / rLen) * softDy;
      const t = Math.max(0, Math.min(1, (align + 0.16) / 1.12));
      const smooth = t * t * (3 - 2 * t);
      const softW = Math.pow(smooth, 1.48);

      const base = i * 4;
      this.pointUniformBuf[base] = px;
      this.pointUniformBuf[base + 1] = py;
      this.pointUniformBuf[base + 2] = softW;
      this.pointUniformBuf[base + 3] = 0;
    }

    gl.viewport(0, 0, pw, ph);
    gl.bindVertexArray(this.vao);

    // ===== PASS 1: Render Linear HDR Rim Light Scene into sceneFbo =====
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo.fbo);
    gl.useProgram(this.sceneProg);

    const su = this.sceneUniforms;
    gl.uniform2f(su.uVirtualSize, virtualW, virtualH);
    gl.uniform4fv(su.uPoints, this.pointUniformBuf);

    const topRgb = hexToRgb01(params.top);
    const botRgb = hexToRgb01(params.bottom);
    const haloRgb = hexToRgb01(params.haloColor);
    const lineRgb = hexToRgb01(params.lineColor);

    gl.uniform3f(su.uTopColor, topRgb[0], topRgb[1], topRgb[2]);
    gl.uniform3f(su.uBottomColor, botRgb[0], botRgb[1], botRgb[2]);
    gl.uniform3f(su.uHaloColor, haloRgb[0], haloRgb[1], haloRgb[2]);
    gl.uniform3f(su.uLineColor, lineRgb[0], lineRgb[1], lineRgb[2]);

    const fillRgb = params.fill ? hexToRgb01(params.fill) : null;
    if (fillRgb) {
      gl.uniform4f(su.uFillColor, fillRgb[0], fillRgb[1], fillRgb[2], 1.0);
    } else {
      gl.uniform4f(su.uFillColor, 0, 0, 0, 0);
    }

    gl.uniform1f(su.uLine, params.line);
    gl.uniform1f(su.uBlur, params.blur);
    gl.uniform1f(su.uTint, params.tint / 100);
    gl.uniform1f(su.uHalo, params.halo / 100);
    gl.uniform1f(su.uIgnition, state.ignition ?? 1.0);
    gl.uniform1f(su.uCharge, state.charge ?? 0.0);
    gl.uniform2f(su.uParallax, state.parallaxX ?? 0.0, state.parallaxY ?? 0.0);
    gl.uniform2f(su.uShapeCenter, centerX, centerY);
    gl.uniform1f(su.uWaveProgress, state.waveProgress ?? 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ===== PASS 2: Linear HDR Optical Persistence / Trail Ping-Pong =====
    const requestedDecay = state.trailDecay ?? 0;
    const effectiveDecay = this.trailPrimed ? requestedDecay : 0;

    const readTrail = this.trailPing === 0 ? this.trailFboA : this.trailFboB;
    const writeTrail = this.trailPing === 0 ? this.trailFboB : this.trailFboA;

    gl.bindFramebuffer(gl.FRAMEBUFFER, writeTrail.fbo);
    gl.useProgram(this.trailProg);

    const tu = this.trailUniforms;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.tex);
    gl.uniform1i(tu.uSceneTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, readTrail.tex);
    gl.uniform1i(tu.uPrevTrailTex, 1);

    gl.uniform1f(tu.uTrailDecay, effectiveDecay);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.trailPing = 1 - this.trailPing;
    this.trailPrimed = true;

    // ===== PASS 2.5: 5-Level Separable 17-Tap Linear Gaussian Blur Pyramid (only when Reeded Glass active) =====
    const glass = state.glass ?? DEFAULT_GLASS_CONFIG;
    const uiBoxes = state.uiGlassBoxes;
    const uiCount = Math.min(MAX_UI_GLASS, uiBoxes ? uiBoxes.length : 0);
    const runBlurPyramid = glass.mode !== 'off';

    if (runBlurPyramid) {
      gl.useProgram(this.blurProg);
      const bu = this.blurUniforms;
      gl.uniform1i(bu.uSrcTex, 0);
      gl.activeTexture(gl.TEXTURE0);

      let srcTex = writeTrail.tex;

      for (let i = 0; i < BLUR_LEVEL_COUNT; i++) {
        const lvl = this.blurLevels[i];
        gl.viewport(0, 0, lvl.w, lvl.h);

        // Horizontal 17-tap Gaussian in 9 bilinear fetches (downsampled octave stride)
        gl.bindFramebuffer(gl.FRAMEBUFFER, lvl.tmp.fbo);
        gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.uniform2f(bu.uDirection, 1.0 / lvl.w, 0.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // Vertical 17-tap Gaussian (true octave doubling: 7px -> 16px -> 33px -> 66px)
        gl.bindFramebuffer(gl.FRAMEBUFFER, lvl.dst.fbo);
        gl.bindTexture(gl.TEXTURE_2D, lvl.tmp.tex);
        gl.uniform2f(bu.uDirection, 0.0, 1.0 / lvl.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        srcTex = lvl.dst.tex;
      }

      // Restore full canvas viewport for Pass 3
      gl.viewport(0, 0, pw, ph);
    }

    // ===== PASS 3: Complete Final Artwork (Prism + Grain + 3D Double-Interface Reeded Glass) =====
    // Renders directly to screen when uiCount === 0 (e.g. thumbnails), or into artworkFbo for Pass 4.
    gl.bindFramebuffer(gl.FRAMEBUFFER, uiCount > 0 ? this.artworkFbo.fbo : null);
    gl.useProgram(this.postProg);

    const pu = this.postUniforms;
    const dprSafe = Math.max(1.0, state.dpr ?? 1.0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, writeTrail.tex);
    gl.uniform1i(pu.uLevel0, 0);

    for (let i = 0; i < BLUR_LEVEL_COUNT; i++) {
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, runBlurPyramid ? this.blurLevels[i].dst.tex : writeTrail.tex);
    }
    gl.uniform1i(pu.uLevel1, 1);
    gl.uniform1i(pu.uLevel2, 2);
    gl.uniform1i(pu.uLevel3, 3);
    gl.uniform1i(pu.uLevel4, 4);

    gl.uniform2f(pu.uResolution, pw, ph);
    gl.uniform2f(pu.uStageCenterUv, centerX / virtualW, centerY / virtualH);
    gl.uniform1f(pu.uPrism, Math.max(0, Math.min(1, params.prism / 100)));
    gl.uniform1i(pu.uGlassMode, GLASS_MODE_INDEX[glass.mode]);
    gl.uniform4f(
      pu.uGlassOptics,
      glass.ribs,
      glass.relief / 100,
      glass.depth / 100,
      glass.frost / 100
    );
    gl.uniform4f(
      pu.uGlassPrism,
      glass.dispersion / 100,
      (glass.angle * Math.PI) / 180,
      glass.radius * dprSafe,
      glass.bevel / 100
    );
    gl.uniform4f(
      pu.uGlassRegion,
      glass.width / 100,
      glass.height / 100,
      glass.x / 100,
      glass.y / 100
    );
    gl.uniform1f(pu.uDpr, dprSafe);

    gl.uniform2f(pu.uLightDir, softDx, softDy);
    gl.uniform3f(pu.uHaloColor, haloRgb[0], haloRgb[1], haloRgb[2]);
    gl.uniform3f(pu.uLineColor, lineRgb[0], lineRgb[1], lineRgb[2]);
    gl.uniform1f(pu.uCharge, state.charge ?? 0.0);
    gl.uniform1f(pu.uWaveProgress, state.waveProgress ?? 0.0);
    gl.uniform1f(pu.uGrain, params.grain / 100);
    gl.uniform1f(pu.uGrainSeed, state.grainSeed);
    gl.uniform1f(pu.uApplyGrain, uiCount > 0 ? 0.0 : 1.0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ===== PASS 4: Post-Artwork Apple iOS 26.1 / 0kzh/glisse Liquid Glass UI + Final Grain =====
    if (uiCount > 0 && uiBoxes) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.artworkFbo.tex);
      gl.generateMipmap(gl.TEXTURE_2D);

      gl.useProgram(this.uiGlassProg);

      const uu = this.uiGlassUniforms;
      gl.uniform1i(uu.uArtworkTex, 0);
      gl.uniform2f(uu.uResolution, pw, ph);
      gl.uniform1f(uu.uDpr, dprSafe);
      gl.uniform2f(uu.uLightDir, softDx, softDy);
      gl.uniform3f(uu.uHaloColor, haloRgb[0], haloRgb[1], haloRgb[2]);
      gl.uniform3f(uu.uLineColor, lineRgb[0], lineRgb[1], lineRgb[2]);
      gl.uniform1f(uu.uGrain, params.grain / 100);
      gl.uniform1f(uu.uGrainSeed, state.grainSeed);

      const dl = state.dropletLayers;
      if (dl && dl.active) {
        gl.uniform1f(uu.uDropletHasLayers, 1.0);
        gl.uniform4f(
          uu.uDropletTrackRect,
          dl.trackCenterX,
          dl.trackCenterY,
          dl.trackHalfW,
          dl.trackHalfH
        );
        gl.uniform4f(
          uu.uDropletFillRect,
          dl.fillCenterX,
          dl.fillCenterY,
          dl.fillHalfW,
          dl.fillHalfH
        );
        gl.uniform4f(
          uu.uDropletTrackColor,
          dl.trackColor[0],
          dl.trackColor[1],
          dl.trackColor[2],
          dl.trackColor[3]
        );
        gl.uniform3f(
          uu.uDropletFillStart,
          dl.fillColorStart[0],
          dl.fillColorStart[1],
          dl.fillColorStart[2]
        );
        gl.uniform3f(
          uu.uDropletFillEnd,
          dl.fillColorEnd[0],
          dl.fillColorEnd[1],
          dl.fillColorEnd[2]
        );
        gl.uniform2f(uu.uDropletFillGrad, dl.fillGradStartX, dl.fillGradSpanX);
      } else {
        gl.uniform1f(uu.uDropletHasLayers, 0.0);
      }

      gl.uniform1i(uu.uUiGlassCount, uiCount);
      for (let i = 0; i < uiCount; i++) {
        const b = uiBoxes[i];
        const o = i * 4;
        this.uiRectBuf[o] = b.centerX;
        this.uiRectBuf[o + 1] = b.centerY;
        this.uiRectBuf[o + 2] = b.width;
        this.uiRectBuf[o + 3] = b.height;
        this.uiRadiusBuf[i] = b.radius;
        this.uiCurveBuf[i] = b.curve;
        this.uiOpacityBuf[i] = b.opacity;
        this.uiTintABuf[i] = b.tintA;
        this.uiStyleBuf[o] = UI_VARIANT_INDEX[b.variant ?? 'clear'];
        this.uiStyleBuf[o + 1] = b.pressAmt ?? 0;
        this.uiStyleBuf[o + 2] = b.pointerX ?? -1;
        this.uiStyleBuf[o + 3] = b.pointerY ?? -1;
      }
      gl.uniform4fv(uu.uUiGlassRect, this.uiRectBuf);
      gl.uniform1fv(uu.uUiGlassRadius, this.uiRadiusBuf);
      gl.uniform1fv(uu.uUiGlassCurve, this.uiCurveBuf);
      gl.uniform1fv(uu.uUiGlassOpacity, this.uiOpacityBuf);
      gl.uniform1fv(uu.uUiGlassTintA, this.uiTintABuf);
      gl.uniform4fv(uu.uUiGlassStyle, this.uiStyleBuf);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.bindVertexArray(null);

    return { virtualW, virtualH, centerX, centerY, contourXY: this.contourXY };
  }

  public getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  public dispose(releaseContext = false): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      destroyFbo(gl, this.sceneFbo);
      destroyFbo(gl, this.trailFboA);
      destroyFbo(gl, this.trailFboB);
      destroyFbo(gl, this.artworkFbo);
      this.destroyBlurLevels(gl);
      if (this.sceneProg) gl.deleteProgram(this.sceneProg);
      if (this.trailProg) gl.deleteProgram(this.trailProg);
      if (this.blurProg) gl.deleteProgram(this.blurProg);
      if (this.postProg) gl.deleteProgram(this.postProg);
      if (this.uiGlassProg) gl.deleteProgram(this.uiGlassProg);
      if (this.vbo) gl.deleteBuffer(this.vbo);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (releaseContext) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
    this.gl = null;
    this.sceneProg = null;
    this.trailProg = null;
    this.blurProg = null;
    this.postProg = null;
    this.uiGlassProg = null;
    this.sceneFbo = null;
    this.trailFboA = null;
    this.trailFboB = null;
    this.artworkFbo = null;
    this.blurLevels = [];
    this.vao = null;
    this.vbo = null;
  }
}

export function renderPresetThumbnails(presets: RimLightParams[], width = 188, height = 156): string[] {
  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;

  let renderer: RimLightRenderer | null = null;
  try {
    renderer = new RimLightRenderer(offscreen, { preserveDrawingBuffer: true, maxPixelCount: width * height * 2 });
    renderer.setExactPixelSize(width, height);

    return presets.map((p, idx) => {
      const isHorizon = p.width > 1400;
      const thumbParams: RimLightParams = isHorizon
        ? { ...p, width: 2900, height: 2900, y: 118, line: 22, blur: 138, tint: 62, halo: 90 }
        : {
            ...p,
            width: p.width * 1.24,
            height: p.height * 1.24,
            line: Math.max(14, p.line * 1.25),
            blur: p.blur * 1.18,
            grain: Math.min(12, p.grain + 1),
          };

      renderer!.resetTrail();
      renderer!.render({
        fromShape: thumbParams.shape,
        toShape: thumbParams.shape,
        morphT: 1,
        params: thumbParams,
        animAngleOffset: 0,
        stageCenterXRatio: 0.5,
        stageCenterYRatio: 0.5,
        grainSeed: 1 + idx * 0.37,
        glass: DEFAULT_GLASS_CONFIG,
        trailDecay: 0,
        dpr: 1,
        uiGlassBoxes: [],
      });

      return offscreen.toDataURL('image/png');
    });
  } catch (err) {
    console.error('Failed to render preset thumbnails:', err);
    return presets.map(() => '');
  } finally {
    renderer?.dispose(true);
  }
}
