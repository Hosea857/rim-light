import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ControlPanel } from './components/ControlPanel';
import { SliderDropletPayload } from './components/CustomSlider';
import {
  MagnetIcon,
  PanelToggleIcon,
  RedoIcon,
  ShuffleIcon,
  UndoIcon,
} from './components/Icons';
import { SegmentedLensRect } from './components/LiquidSegmented';
import {
  HandleGeometry,
  SoftSideOverlay,
  SoftSideOverlayHandle,
} from './components/SoftSideOverlay';
import { HudLiveRefs, ViewfinderHud } from './components/ViewfinderHud';
import {
  DropletTrackLayers,
  RimLightRenderer,
  UiGlassBox,
  UiGlassVariant,
  VIRTUAL_HEIGHT,
  renderPresetThumbnails,
} from './gl/RimLightRenderer';
import { MAX_UI_GLASS } from './gl/rimLightShader';
import {
  BEVEL_OPTICS_DEFAULTS,
  DEFAULT_GLASS_CONFIG,
  DEFAULT_PRESET_INDEX,
  FLUTED_OPTICS_DEFAULTS,
  PRESETS,
  ROUND_OPTICS_DEFAULTS,
} from './presets';
import { findContourPointAtAngle } from './shapes';
import {
  GLASS_MODES,
  GlassConfig,
  GlassMode,
  RimLightParams,
  SHAPE_IDS,
  ShapeId,
} from './types';
import {
  clamp,
  generateHarmoniousPalette,
  getSliderTrackGradient,
  hexToRgb01,
  lerpHex,
} from './utils/color';
import {
  Flip,
  LIQUID_PANEL_EASE,
  LIQUID_SNAP_EASE,
  gsap,
} from './utils/gsapSetup';
import { Spring1D, shortestAngleDelta, wrapAngle360 } from './utils/physics';
import { GlassPressState, useGlassPress } from './utils/useGlassPress';

interface HistoryEntry {
  params: RimLightParams;
  presetId: string;
  glass: GlassConfig;
}

interface SpringTransitionState {
  from: RimLightParams;
  to: RimLightParams;
  fromShape: ShapeId;
  toShape: ShapeId;
  spring: Spring1D;
}

function cloneParams(p: RimLightParams): RimLightParams {
  return { ...p };
}

function cloneGlass(g: GlassConfig): GlassConfig {
  return { ...g };
}

function lerpAngleShortest(a: number, b: number, t: number): number {
  const diff = shortestAngleDelta(a, b);
  return wrapAngle360(a + diff * t);
}

function lerpParams(a: RimLightParams, b: RimLightParams, t: number): RimLightParams {
  const colorT = clamp(t, 0, 1);
  return {
    shape: colorT < 0.5 ? a.shape : b.shape,
    width: Math.max(40, a.width + (b.width - a.width) * t),
    height: Math.max(40, a.height + (b.height - a.height) * t),
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    tilt: a.tilt + (b.tilt - a.tilt) * t,
    softSide: lerpAngleShortest(a.softSide, b.softSide, colorT),
    line: Math.max(0, a.line + (b.line - a.line) * colorT),
    blur: Math.max(0, a.blur + (b.blur - a.blur) * colorT),
    tint: clamp(a.tint + (b.tint - a.tint) * colorT, 0, 100),
    halo: clamp(a.halo + (b.halo - a.halo) * colorT, 0, 100),
    prism: clamp(a.prism + (b.prism - a.prism) * colorT, 0, 100),
    grain: clamp(a.grain + (b.grain - a.grain) * colorT, 0, 12),
    movement: clamp(a.movement + (b.movement - a.movement) * colorT, 0, 100),
    fill:
      a.fill && b.fill
        ? lerpHex(a.fill, b.fill, colorT)
        : colorT < 0.5
          ? a.fill
          : b.fill,
    top: lerpHex(a.top, b.top, colorT),
    bottom: lerpHex(a.bottom, b.bottom, colorT),
    haloColor: lerpHex(a.haloColor, b.haloColor, colorT),
    lineColor: lerpHex(a.lineColor, b.lineColor, colorT),
  };
}

function paramsEqual(a: RimLightParams, b: RimLightParams): boolean {
  return (
    a.shape === b.shape &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height) &&
    Math.round(a.x) === Math.round(b.x) &&
    Math.round(a.y) === Math.round(b.y) &&
    Math.round(a.tilt) === Math.round(b.tilt) &&
    Math.round(a.softSide) === Math.round(b.softSide) &&
    Math.round(a.line) === Math.round(b.line) &&
    Math.round(a.blur) === Math.round(b.blur) &&
    Math.round(a.tint) === Math.round(b.tint) &&
    Math.round(a.halo) === Math.round(b.halo) &&
    Math.round(a.prism) === Math.round(b.prism) &&
    Math.round(a.grain) === Math.round(b.grain) &&
    Math.round(a.movement) === Math.round(b.movement) &&
    a.fill === b.fill &&
    a.top === b.top &&
    a.bottom === b.bottom &&
    a.haloColor === b.haloColor &&
    a.lineColor === b.lineColor
  );
}

function glassEqual(a: GlassConfig, b: GlassConfig): boolean {
  return (
    a.mode === b.mode &&
    Math.round(a.ribs) === Math.round(b.ribs) &&
    Math.round(a.relief) === Math.round(b.relief) &&
    Math.round(a.depth) === Math.round(b.depth) &&
    Math.round(a.frost) === Math.round(b.frost) &&
    Math.round(a.dispersion) === Math.round(b.dispersion) &&
    Math.round(a.angle) === Math.round(b.angle) &&
    Math.round(a.radius) === Math.round(b.radius) &&
    Math.round(a.bevel) === Math.round(b.bevel) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height) &&
    Math.round(a.x) === Math.round(b.x) &&
    Math.round(a.y) === Math.round(b.y)
  );
}

function getGlassMaterialDefaults(mode: Exclude<GlassMode, 'off'>) {
  if (mode === 'bevel') return BEVEL_OPTICS_DEFAULTS;
  if (mode === 'fluted') return FLUTED_OPTICS_DEFAULTS;
  return ROUND_OPTICS_DEFAULTS;
}

export const App: React.FC = () => {
  const initialPreset = PRESETS[DEFAULT_PRESET_INDEX];

  const [displayParams, setDisplayParams] = useState<RimLightParams>(() =>
    cloneParams(initialPreset.params)
  );
  const [displayGlass, setDisplayGlass] = useState<GlassConfig>(() =>
    cloneGlass(DEFAULT_GLASS_CONFIG)
  );
  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [presetThumbnails, setPresetThumbnails] = useState<string[]>([]);
  const [magnetic, setMagnetic] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [spinningUi, setSpinningUi] = useState(false);
  const [chargingUi, setChargingUi] = useState(false);
  const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const [shufflePulse, setShufflePulse] = useState(false);

  const [history, setHistory] = useState<HistoryEntry[]>([
    {
      params: cloneParams(initialPreset.params),
      presetId: initialPreset.id,
      glass: cloneGlass(DEFAULT_GLASS_CONFIG),
    },
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const leftGroupRef = useRef<HTMLDivElement>(null);
  const rightGroupRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const popoverElRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<SoftSideOverlayHandle>(null);
  const hudLiveRefs = useRef<HudLiveRefs>({ angleEl: null, blurEl: null, fpsEl: null });
  const rendererRef = useRef<RimLightRenderer | null>(null);

  // Authoritative 60fps simulation refs (zero React re-renders per frame!)
  const currentParamsRef = useRef<RimLightParams>(cloneParams(initialPreset.params));
  const targetParamsRef = useRef<RimLightParams>(cloneParams(initialPreset.params));
  const currentGlassRef = useRef<GlassConfig>(cloneGlass(DEFAULT_GLASS_CONFIG));
  const lastGlassMaterialRef = useRef<Exclude<GlassMode, 'off'>>('round');
  const transitionRef = useRef<SpringTransitionState | null>(null);
  const magneticRef = useRef(false);
  const zenModeRef = useRef(false);

  const animAngleOffsetRef = useRef(0);
  const spinVelocityRef = useRef(0);
  const scaleSpringRef = useRef(new Spring1D(1.0, 220, 18));
  const handleSizeSpringRef = useRef(new Spring1D(28, 320, 24));
  const centerXRatioSpringRef = useRef(new Spring1D(0.46, 150, 22));
  const parallaxXSpringRef = useRef(new Spring1D(0, 75, 16));
  const parallaxYSpringRef = useRef(new Spring1D(0, 75, 16));
  const uiAnimUntilRef = useRef(performance.now() + 350);
  const uiBoxesDirtyRef = useRef(true);

  const activeSliderDropletRef = useRef<SliderDropletPayload | null>(null);
  const activeSegLensRef = useRef<SegmentedLensRect | null>(null);
  const zenFlipStateRef = useRef<Flip.FlipState | null>(null);
  const leftPressRef = useRef<GlassPressState>({
    pressed: false,
    pointerX: -1,
    pointerY: -1,
    pressAmt: 0,
  });
  const rightPressRef = useRef<GlassPressState>({
    pressed: false,
    pointerX: -1,
    pointerY: -1,
    pressAmt: 0,
  });
  const zenDockPressRef = useRef<GlassPressState>({
    pressed: false,
    pointerX: -1,
    pointerY: -1,
    pressAmt: 0,
  });

  const pointerPosRef = useRef<{ x: number; y: number; active: boolean }>({
    x: window.innerWidth * 0.4,
    y: window.innerHeight * 0.5,
    active: false,
  });

  const chargingRef = useRef(false);
  const chargeLevelRef = useRef(0);
  const waveProgressRef = useRef(0);

  const bootStartRef = useRef(performance.now());
  const ignitionDoneRef = useRef(
    typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const canvasDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    mode: 'pending' | 'move' | 'charge';
    holdTimer: number | null;
    snappedX: boolean;
    snappedY: boolean;
  } | null>(null);

  const grainSeedRef = useRef(1);
  const needsRenderRef = useRef(true);
  const viewportRef = useRef({ w: window.innerWidth, h: window.innerHeight });
  const latestGeomRef = useRef<HandleGeometry>({
    centerXCss: 546,
    centerYCss: 585,
    handleXCss: 326,
    handleYCss: 805,
    dialRadiusCss: 340,
  });
  const lastContourRef = useRef<{
    contourXY: Float32Array;
    centerX: number;
    centerY: number;
  } | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);

  magneticRef.current = magnetic;
  zenModeRef.current = zenMode;

  useEffect(() => {
    const thumbs = renderPresetThumbnails(PRESETS.map((p) => p.params));
    setPresetThumbnails(thumbs);
  }, []);

  const pushHistory = useCallback(
    (nextParams: RimLightParams, presetId: string, nextGlass: GlassConfig = currentGlassRef.current) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const top = sliced[sliced.length - 1];
        if (
          top &&
          paramsEqual(top.params, nextParams) &&
          top.presetId === presetId &&
          glassEqual(top.glass, nextGlass)
        ) {
          return prev;
        }
        const next = [
          ...sliced,
          { params: cloneParams(nextParams), presetId, glass: cloneGlass(nextGlass) },
        ];
        const capped = next.length > 60 ? next.slice(next.length - 60) : next;
        setHistoryIndex(capped.length - 1);
        return capped;
      });
    },
    [historyIndex]
  );

  const startSpringTransition = useCallback(
    (toParams: RimLightParams, stiffness = 175, damping = 18) => {
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      spinVelocityRef.current = 0;
      setSpinningUi(false);

      if (prefersReduced) {
        transitionRef.current = null;
        currentParamsRef.current = cloneParams(toParams);
        targetParamsRef.current = cloneParams(toParams);
        if (toParams.movement === 0) animAngleOffsetRef.current = 0;
        setDisplayParams(cloneParams(toParams));
        needsRenderRef.current = true;
        return;
      }

      const from = cloneParams(currentParamsRef.current);
      const spring = new Spring1D(0, stiffness, damping);
      spring.target = 1;
      transitionRef.current = {
        from,
        to: cloneParams(toParams),
        fromShape: from.shape,
        toShape: toParams.shape,
        spring,
      };
      targetParamsRef.current = cloneParams(toParams);
      needsRenderRef.current = true;
    },
    []
  );

  const handleLiveChange = useCallback((patch: Partial<RimLightParams>) => {
    transitionRef.current = null;
    if (patch.softSide !== undefined) {
      spinVelocityRef.current = 0;
      setSpinningUi(false);
    }
    const next: RimLightParams = {
      ...currentParamsRef.current,
      ...patch,
    };
    if (patch.movement === 0) {
      animAngleOffsetRef.current = 0;
    }
    currentParamsRef.current = next;
    targetParamsRef.current = cloneParams(next);
    setDisplayParams(next);
    needsRenderRef.current = true;
  }, []);

  const handleCommitChange = useCallback(
    (patch: Partial<RimLightParams>) => {
      const committed: RimLightParams = {
        ...targetParamsRef.current,
        ...patch,
      };
      targetParamsRef.current = committed;
      currentParamsRef.current = cloneParams(committed);
      setDisplayParams(committed);
      needsRenderRef.current = true;
      pushHistory(committed, activePresetId, currentGlassRef.current);
    },
    [activePresetId, pushHistory]
  );

  const handleGlassModeChange = useCallback(
    (mode: GlassMode) => {
      const prev = currentGlassRef.current;
      let next: GlassConfig;
      if (mode === 'off') {
        next = { ...prev, mode: 'off' };
      } else {
        const switchingMaterial = mode !== lastGlassMaterialRef.current;
        const materialDefaults = getGlassMaterialDefaults(mode);
        lastGlassMaterialRef.current = mode;
        next = switchingMaterial
          ? {
              ...prev,
              mode,
              ...materialDefaults,
            }
          : { ...prev, mode };
      }
      currentGlassRef.current = next;
      setDisplayGlass(next);
      uiBoxesDirtyRef.current = true;
      needsRenderRef.current = true;
      pushHistory(targetParamsRef.current, activePresetId, next);
    },
    [activePresetId, pushHistory]
  );

  const handleGlassLiveChange = useCallback((patch: Partial<GlassConfig>) => {
    const next: GlassConfig = {
      ...currentGlassRef.current,
      ...patch,
    };
    currentGlassRef.current = next;
    setDisplayGlass(next);
    needsRenderRef.current = true;
  }, []);

  const handleGlassCommitChange = useCallback(
    (patch: Partial<GlassConfig>) => {
      const committed: GlassConfig = {
        ...currentGlassRef.current,
        ...patch,
      };
      currentGlassRef.current = committed;
      setDisplayGlass(committed);
      needsRenderRef.current = true;
      pushHistory(targetParamsRef.current, activePresetId, committed);
    },
    [activePresetId, pushHistory]
  );

  const handleGlassReset = useCallback(() => {
    const mode = currentGlassRef.current.mode;
    const defaults =
      mode === 'off' ? ROUND_OPTICS_DEFAULTS : getGlassMaterialDefaults(mode);
    const next: GlassConfig = {
      mode,
      ...defaults,
      radius: 0,
      bevel: 72,
      width: 100,
      height: 100,
      x: 0,
      y: 0,
    };
    currentGlassRef.current = next;
    setDisplayGlass(next);
    needsRenderRef.current = true;
    pushHistory(targetParamsRef.current, activePresetId, next);
  }, [activePresetId, pushHistory]);

  const handleSelectPreset = useCallback(
    (index: number) => {
      const preset = PRESETS[index];
      if (!preset) return;
      setActivePresetId(preset.id);

      if (preset.params.movement === 0 && animAngleOffsetRef.current !== 0) {
        currentParamsRef.current = {
          ...currentParamsRef.current,
          softSide: wrapAngle360(currentParamsRef.current.softSide + animAngleOffsetRef.current),
        };
        animAngleOffsetRef.current = 0;
      }
      scaleSpringRef.current.impulse(-0.52);
      // Presets never reset the user's active Glass mode/curtain!
      startSpringTransition(preset.params, 170, 18);
      pushHistory(preset.params, preset.id, currentGlassRef.current);
    },
    [pushHistory, startSpringTransition]
  );

  const handleSelectShape = useCallback(
    (shape: ShapeId) => {
      if (shape === targetParamsRef.current.shape) return;
      scaleSpringRef.current.impulse(-0.48);
      const next: RimLightParams = {
        ...targetParamsRef.current,
        shape,
      };
      setDisplayParams((prev) => ({ ...prev, shape }));
      startSpringTransition(next, 210, 18);
      pushHistory(next, activePresetId, currentGlassRef.current);
    },
    [activePresetId, pushHistory, startSpringTransition]
  );

  const handleUndo = useCallback(() => {
    if (historyIndex <= 0) return;
    const prevIdx = historyIndex - 1;
    const entry = history[prevIdx];
    setHistoryIndex(prevIdx);
    setActivePresetId(entry.presetId);
    const restoredGlass = cloneGlass(entry.glass);
    currentGlassRef.current = restoredGlass;
    if (restoredGlass.mode !== 'off') lastGlassMaterialRef.current = restoredGlass.mode;
    setDisplayGlass(restoredGlass);
    uiBoxesDirtyRef.current = true;
    if (entry.params.movement === 0) animAngleOffsetRef.current = 0;
    startSpringTransition(entry.params, 210, 22);
  }, [history, historyIndex, startSpringTransition]);

  const handleRedo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const entry = history[nextIdx];
    setHistoryIndex(nextIdx);
    setActivePresetId(entry.presetId);
    const restoredGlass = cloneGlass(entry.glass);
    currentGlassRef.current = restoredGlass;
    if (restoredGlass.mode !== 'off') lastGlassMaterialRef.current = restoredGlass.mode;
    setDisplayGlass(restoredGlass);
    uiBoxesDirtyRef.current = true;
    if (entry.params.movement === 0) animAngleOffsetRef.current = 0;
    startSpringTransition(entry.params, 210, 22);
  }, [history, historyIndex, startSpringTransition]);

  const handleShuffle = useCallback(() => {
    scaleSpringRef.current.impulse(-0.78);

    setShufflePulse(true);
    window.setTimeout(() => setShufflePulse(false), 360);

    const palette = generateHarmoniousPalette();
    const shape = SHAPE_IDS[Math.floor(Math.random() * SHAPE_IDS.length)];
    const isHorizon = Math.random() < 0.14;
    const baseSize = isHorizon ? 2100 : 540 + Math.floor(Math.random() * 200);
    const next: RimLightParams = {
      shape: isHorizon ? 'circle' : shape,
      width: shape === 'pill' ? baseSize + 120 : baseSize,
      height:
        shape === 'circle' && !isHorizon && Math.random() > 0.5
          ? Math.round(baseSize * 0.76)
          : baseSize,
      x: 0,
      y: isHorizon ? 74 : 0,
      tilt: shape === 'roundedSquare' || shape === 'diamond' ? Math.round((Math.random() - 0.5) * 30) : 0,
      softSide: isHorizon ? 0 : Math.floor(Math.random() * 360),
      line: 10 + Math.floor(Math.random() * 8),
      blur: 56 + Math.floor(Math.random() * 48),
      tint: 18 + Math.floor(Math.random() * 52),
      halo: 68 + Math.floor(Math.random() * 26),
      prism: targetParamsRef.current.prism,
      grain: 6 + Math.floor(Math.random() * 4),
      movement: targetParamsRef.current.movement,
      fill: null,
      top: palette.top,
      bottom: palette.bottom,
      haloColor: palette.haloColor,
      lineColor: palette.lineColor,
    };
    startSpringTransition(next, 175, 18);
    pushHistory(next, activePresetId, currentGlassRef.current);
  }, [activePresetId, pushHistory, startSpringTransition]);

  const triggerGlassSync = useCallback(() => {
    uiBoxesDirtyRef.current = true;
    needsRenderRef.current = true;
  }, []);

  const handlePopoverElChange = useCallback((el: HTMLDivElement | null) => {
    popoverElRef.current = el;
    uiBoxesDirtyRef.current = true;
    uiAnimUntilRef.current = Math.max(uiAnimUntilRef.current, performance.now() + 380);
    needsRenderRef.current = true;
  }, []);

  const handleDropletChange = useCallback((payload: SliderDropletPayload | null) => {
    activeSliderDropletRef.current = payload;
    needsRenderRef.current = true;
  }, []);

  const handleLensChange = useCallback((rect: SegmentedLensRect | null) => {
    activeSegLensRef.current = rect;
    needsRenderRef.current = true;
  }, []);

  const handleLeftPress = useCallback((state: GlassPressState) => {
    leftPressRef.current = state;
    uiBoxesDirtyRef.current = true;
    needsRenderRef.current = true;
  }, []);

  const handleRightPress = useCallback((state: GlassPressState) => {
    rightPressRef.current = state;
    uiBoxesDirtyRef.current = true;
    needsRenderRef.current = true;
  }, []);

  const handleZenDockPress = useCallback((state: GlassPressState) => {
    zenDockPressRef.current = state;
    uiBoxesDirtyRef.current = true;
    needsRenderRef.current = true;
  }, []);

  useGlassPress(leftGroupRef, {
    active: !zenMode,
    growPx: 4,
    stretch: true,
    onStateChange: handleLeftPress,
  });
  useGlassPress(rightGroupRef, {
    active: !zenMode,
    growPx: 4,
    stretch: true,
    onStateChange: handleRightPress,
  });
  useGlassPress(toolbarRef, {
    active: zenMode,
    growPx: 4,
    stretch: false,
    onStateChange: handleZenDockPress,
  });

  const handleDragStateChange = useCallback(() => {
    needsRenderRef.current = true;
  }, []);

  const handleToggleMagnetic = useCallback(() => {
    setMagnetic((prev) => {
      const next = !prev;
      magneticRef.current = next;
      if (next) {
        spinVelocityRef.current = 0;
        setSpinningUi(false);
      }
      needsRenderRef.current = true;
      return next;
    });
  }, []);

  const handleToggleZen = useCallback(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced && toolbarRef.current) {
      const targets = [toolbarRef.current, leftGroupRef.current, rightGroupRef.current].filter(
        (el): el is HTMLDivElement => el !== null
      );
      zenFlipStateRef.current = Flip.getState(targets);
    } else {
      zenFlipStateRef.current = null;
    }

    setZenMode((prev) => {
      const next = !prev;
      zenModeRef.current = next;
      uiBoxesDirtyRef.current = true;
      uiAnimUntilRef.current = performance.now() + 540;
      needsRenderRef.current = true;
      return next;
    });
  }, []);

  // GSAP Flip liquid mercury fusion/split for the centered Bottom Dock + preset orb pop-in
  useLayoutEffect(() => {
    const state = zenFlipStateRef.current;
    if (!state) return;
    zenFlipStateRef.current = null;

    Flip.from(state, {
      duration: 0.46,
      ease: LIQUID_PANEL_EASE,
      nested: true,
      simple: true,
      onUpdate: triggerGlassSync,
      onComplete: triggerGlassSync,
    });

    if (zenMode && toolbarRef.current) {
      const dots = toolbarRef.current.querySelectorAll('.rl-zen-dot');
      if (dots.length > 0) {
        gsap.fromTo(
          dots,
          { scale: 0.3, autoAlpha: 0 },
          {
            scale: 1,
            autoAlpha: 1,
            duration: 0.3,
            stagger: 0.018,
            ease: LIQUID_SNAP_EASE,
            clearProps: 'transform,opacity,visibility',
          }
        );
      }
    }
  }, [zenMode, triggerGlassSync]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key >= '1' && key <= '8') {
        handleSelectPreset(Number(key) - 1);
      } else if (key === 'h') {
        e.preventDefault();
        handleToggleZen();
      } else if (key === 'r') {
        e.preventDefault();
        handleShuffle();
      } else if (key === 'm') {
        e.preventDefault();
        handleToggleMagnetic();
      } else if (key === 'g') {
        e.preventDefault();
        const curIdx = GLASS_MODES.indexOf(currentGlassRef.current.mode);
        handleGlassModeChange(GLASS_MODES[(curIdx + 1) % GLASS_MODES.length]);
      } else if (key === ' ') {
        e.preventDefault();
        const curMov = targetParamsRef.current.movement;
        const nextMov = curMov > 0 ? 0 : 54;
        handleLiveChange({ movement: nextMov });
        handleCommitChange({ movement: nextMov });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleSelectPreset,
    handleToggleZen,
    handleShuffle,
    handleToggleMagnetic,
    handleGlassModeChange,
    handleLiveChange,
    handleCommitChange,
  ]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    if (Math.abs(spinVelocityRef.current) > 1) {
      spinVelocityRef.current = 0;
      setSpinningUi(false);
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    const holdTimer = window.setTimeout(() => {
      const drag = canvasDragRef.current;
      if (!drag || drag.mode !== 'pending') return;
      drag.mode = 'charge';
      chargingRef.current = true;
      setChargingUi(true);
      needsRenderRef.current = true;
    }, 160);

    canvasDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: currentParamsRef.current.x,
      origY: currentParamsRef.current.y,
      mode: 'pending',
      holdTimer,
      snappedX: false,
      snappedY: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointerPosRef.current = { x: e.clientX, y: e.clientY, active: true };
    const { w, h } = viewportRef.current;
    parallaxXSpringRef.current.target = (e.clientX / Math.max(1, w) - 0.5) * -14;
    parallaxYSpringRef.current.target = (e.clientY / Math.max(1, h) - 0.5) * -10;
    needsRenderRef.current = true;

    const drag = canvasDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (drag.mode === 'pending' && Math.hypot(dx, dy) >= 7) {
      if (drag.holdTimer !== null) window.clearTimeout(drag.holdTimer);
      drag.holdTimer = null;
      drag.mode = 'move';
    }

    if (drag.mode === 'move') {
      const rawX = clamp(drag.origX + (dx / Math.max(1, w)) * 100, -100, 100);
      const rawY = clamp(drag.origY + (dy / Math.max(1, h)) * 100, -100, 100);

      const snapX = Math.abs(rawX) < 1.8;
      const snapY = Math.abs(rawY) < 1.8;
      const finalX = snapX ? 0 : Math.round(rawX);
      const finalY = snapY ? 0 : Math.round(rawY);

      if (snapX !== drag.snappedX || snapY !== drag.snappedY) {
        drag.snappedX = snapX;
        drag.snappedY = snapY;
        setSnapGuides({ x: snapX, y: snapY });
      }
      handleLiveChange({ x: finalX, y: finalY });
    }
  };

  const finishCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = canvasDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.holdTimer !== null) window.clearTimeout(drag.holdTimer);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (drag.mode === 'move') {
      setSnapGuides({ x: false, y: false });
      handleCommitChange({ x: currentParamsRef.current.x, y: currentParamsRef.current.y });
    } else if (drag.mode === 'charge') {
      const releasedCharge = chargeLevelRef.current;
      chargingRef.current = false;
      chargeLevelRef.current = 0;
      setChargingUi(false);

      if (releasedCharge > 0.14) {
        waveProgressRef.current = 0.002;
        scaleSpringRef.current.target = 1.0;
        scaleSpringRef.current.impulse(1.6 + releasedCharge * 2.0);
        needsRenderRef.current = true;
      }
    }

    canvasDragRef.current = null;
  };

  const handleCanvasDoubleClick = () => {
    handleToggleZen();
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const delta = -e.deltaY;
    const p = currentParamsRef.current;

    if (e.shiftKey) {
      const nextTilt = clamp(Math.round(p.tilt + delta * 0.15), -180, 180);
      handleLiveChange({ tilt: nextTilt });
    } else if (e.altKey) {
      const nextBlur = clamp(Math.round(p.blur + delta * 0.12), 0, 140);
      handleLiveChange({ blur: nextBlur });
    } else {
      const factor = Math.exp(delta * 0.0011);
      const nextW = clamp(Math.round(p.width * factor), 80, 2400);
      const nextH = clamp(Math.round(p.height * factor), 80, 2400);
      handleLiveChange({ width: nextW, height: nextH });
    }

    if (wheelCommitTimerRef.current !== null) window.clearTimeout(wheelCommitTimerRef.current);
    wheelCommitTimerRef.current = window.setTimeout(() => {
      handleCommitChange({
        width: currentParamsRef.current.width,
        height: currentParamsRef.current.height,
        tilt: currentParamsRef.current.tilt,
        blur: currentParamsRef.current.blur,
      });
    }, 280);
  };

  // Persistent multi-pass WebGL2 engine + zero-rerender 60fps loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: RimLightRenderer;
    try {
      renderer = new RimLightRenderer(canvas);
      rendererRef.current = renderer;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Unable to initialize WebGL2.');
      return;
    }

    const computeTargetCenterXRatio = (cssW: number, isZen: boolean): number => {
      if (isZen || cssW < 920) return 0.5;
      return 0.46;
    };

    const updateSize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      viewportRef.current = { w, h };
      renderer.resize(w, h);
      centerXRatioSpringRef.current.target = computeTargetCenterXRatio(w, zenModeRef.current);
      uiBoxesDirtyRef.current = true;
      uiAnimUntilRef.current = Math.max(uiAnimUntilRef.current, performance.now() + 200);
      needsRenderRef.current = true;
    };

    centerXRatioSpringRef.current.snap(computeTargetCenterXRatio(window.innerWidth, false));
    updateSize();

    const ro = new ResizeObserver(updateSize);
    ro.observe(canvas);

    // Keep WebGL2 Pass 4 UI glass rects pixel-locked across tab height changes & Zen dock morphs
    const uiRo = new ResizeObserver(() => {
      uiBoxesDirtyRef.current = true;
      uiAnimUntilRef.current = Math.max(uiAnimUntilRef.current, performance.now() + 260);
      needsRenderRef.current = true;
    });
    if (panelRef.current) uiRo.observe(panelRef.current);
    if (toolbarRef.current) uiRo.observe(toolbarRef.current);
    if (leftGroupRef.current) uiRo.observe(leftGroupRef.current);
    if (rightGroupRef.current) uiRo.observe(rightGroupRef.current);

    const onVisibility = () => {
      if (!document.hidden) {
        renderer.resetTrail();
        uiBoxesDirtyRef.current = true;
        needsRenderRef.current = true;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let disposed = false;
    document.fonts?.ready.then(() => {
      if (!disposed) {
        uiBoxesDirtyRef.current = true;
        needsRenderRef.current = true;
      }
    });

    let rafId = 0;
    let lastTime = performance.now();
    let lastPanelSync = 0;
    let fpsFrames = 0;
    let fpsClock = performance.now();
    let trailTailFrames = 0;

    // Pre-allocated Pass 4 UI Liquid Glass pool (0 per-frame GC allocation!)
    const staticBoxPool: UiGlassBox[] = Array.from({ length: 4 }, () => ({
      centerX: 0,
      centerY: 0,
      width: 0,
      height: 0,
      radius: 0,
      curve: 2.0,
      opacity: 0,
      tintA: 1.0,
      variant: 'clear' as UiGlassVariant,
      pointerX: -1,
      pointerY: -1,
      pressAmt: 0,
    }));
    const lensUiBox: UiGlassBox = {
      centerX: 0,
      centerY: 0,
      width: 28,
      height: 28,
      radius: 14,
      curve: 2.0,
      opacity: 1,
      tintA: 1.0,
      variant: 'lens',
      pointerX: -1,
      pointerY: -1,
      pressAmt: 0,
    };
    const badgeUiBox: UiGlassBox = {
      centerX: 0,
      centerY: 0,
      width: 0,
      height: 0,
      radius: 0,
      curve: 2.0,
      opacity: 1,
      tintA: 1.0,
      variant: 'clear',
      pointerX: -1,
      pointerY: -1,
      pressAmt: 0,
    };
    const dropletUiBox: UiGlassBox = {
      centerX: 0,
      centerY: 0,
      width: 48,
      height: 30,
      radius: 15,
      curve: 2.0,
      opacity: 1,
      tintA: 1.0,
      variant: 'droplet',
      pointerX: -1,
      pointerY: -1,
      pressAmt: 1,
    };
    const dropletLayersPool: DropletTrackLayers = {
      active: false,
      trackCenterX: 0,
      trackCenterY: 0,
      trackHalfW: 0,
      trackHalfH: 0,
      fillCenterX: 0,
      fillCenterY: 0,
      fillHalfW: 0,
      fillHalfH: 0,
      fillGradStartX: 0,
      fillGradSpanX: 1,
      trackColor: [1.0, 1.0, 1.0, 0.16],
      fillColorStart: [0.3, 0.4, 0.5],
      fillColorEnd: [0.85, 0.93, 1.0],
    };
    const staticUiBoxes: UiGlassBox[] = [];
    const frameUiBoxes: UiGlassBox[] = [];
    let staticDock1Box: UiGlassBox | null = null;
    let staticDock2Box: UiGlassBox | null = null;
    let staticIsZenDock = false;

    const readUiBox = (
      el: HTMLElement | null,
      curve: number,
      variant: UiGlassVariant,
      tintA: number,
      slot: UiGlassBox,
      cssW: number,
      cssH: number,
      scaleX: number,
      scaleY: number
    ): boolean => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      if (r.right <= 0 || r.left >= cssW || r.bottom <= 0 || r.top >= cssH) return false;
      const cs = getComputedStyle(el);
      const opacity = parseFloat(cs.opacity);
      if (!Number.isFinite(opacity) || opacity <= 0.005) return false;
      const radiusCss = parseFloat(cs.borderTopLeftRadius) || 0;
      const minScale = Math.min(scaleX, scaleY);
      slot.centerX = (r.left + r.width * 0.5) * scaleX;
      slot.centerY = (r.top + r.height * 0.5) * scaleY;
      slot.width = r.width * scaleX;
      slot.height = r.height * scaleY;
      slot.radius = radiusCss * minScale;
      slot.curve = curve;
      slot.opacity = clamp(opacity, 0, 1);
      slot.tintA = tintA;
      slot.variant = variant;
      slot.pointerX = -1;
      slot.pointerY = -1;
      slot.pressAmt = 0;
      return true;
    };

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Direct DOM FPS readout (0 React setState)
      fpsFrames++;
      if (now - fpsClock >= 500) {
        const measured = Math.min(120, Math.max(1, Math.round((fpsFrames * 1000) / (now - fpsClock))));
        if (hudLiveRefs.current.fpsEl) {
          hudLiveRefs.current.fpsEl.textContent = `${measured} FPS`;
        }
        fpsFrames = 0;
        fpsClock = now;
      }

      // 1. Cinema boot ignition
      let ignition = 1.0;
      if (!ignitionDoneRef.current) {
        const tBoot = clamp((now - bootStartRef.current) / 680, 0, 1);
        ignition = 1 - Math.pow(1 - tBoot, 3);
        if (tBoot >= 1) ignitionDoneRef.current = true;
        needsRenderRef.current = true;
      }

      // 2. Smooth stage centering, optical handle size & parallax springs
      const { w: cssW, h: cssH } = viewportRef.current;
      centerXRatioSpringRef.current.target = computeTargetCenterXRatio(cssW, zenModeRef.current);
      if (centerXRatioSpringRef.current.step(dt)) needsRenderRef.current = true;
      if (parallaxXSpringRef.current.step(dt) || parallaxYSpringRef.current.step(dt)) needsRenderRef.current = true;

      const handleStatePre = overlayRef.current?.getHandleState();
      handleSizeSpringRef.current.target = handleStatePre?.sizeCss ?? 28;
      if (handleSizeSpringRef.current.step(dt)) needsRenderRef.current = true;

      if (now < uiAnimUntilRef.current) {
        needsRenderRef.current = true;
      }

      // 3. Hold-to-charge & shockwave
      if (chargingRef.current) {
        chargeLevelRef.current = Math.min(1, chargeLevelRef.current + dt * 1.15);
        scaleSpringRef.current.target = 1.0 - chargeLevelRef.current * 0.13;
        needsRenderRef.current = true;
      } else if (scaleSpringRef.current.target !== 1.0) {
        scaleSpringRef.current.target = 1.0;
      }

      if (scaleSpringRef.current.step(dt)) needsRenderRef.current = true;

      if (waveProgressRef.current > 0) {
        waveProgressRef.current += dt * 1.38;
        if (waveProgressRef.current >= 1) waveProgressRef.current = 0;
        needsRenderRef.current = true;
      }

      // 4. Conflict-free spring morph transition (Presets / Shapes / Shuffle)
      let fromShape = currentParamsRef.current.shape;
      let toShape = currentParamsRef.current.shape;
      let morphT = 1;

      const activeTrans = transitionRef.current;
      if (activeTrans) {
        const stillMoving = activeTrans.spring.step(dt);
        const val = activeTrans.spring.value;
        const interpolated = lerpParams(activeTrans.from, activeTrans.to, val);

        currentParamsRef.current = interpolated;
        fromShape = activeTrans.fromShape;
        toShape = activeTrans.toShape;
        morphT = val;
        needsRenderRef.current = true;

        if (!stillMoving) {
          transitionRef.current = null;
          currentParamsRef.current = cloneParams(activeTrans.to);
          setDisplayParams(cloneParams(activeTrans.to));
          if (activeTrans.to.movement === 0) animAngleOffsetRef.current = 0;
        } else if (!zenModeRef.current && now - lastPanelSync > 65) {
          lastPanelSync = now;
          setDisplayParams({ ...interpolated, shape: activeTrans.toShape });
        }
      }

      // 5. Angular motion (strictly skipped while activeTrans runs so angles NEVER collide!)
      const params = currentParamsRef.current;
      let dynamicSpeed = 0;

      if (!activeTrans && Math.abs(spinVelocityRef.current) > 2.5) {
        const deltaDeg = spinVelocityRef.current * dt;
        const nextSoft = wrapAngle360(params.softSide + deltaDeg);
        currentParamsRef.current = { ...params, softSide: nextSoft };
        targetParamsRef.current = { ...targetParamsRef.current, softSide: nextSoft };
        dynamicSpeed = Math.abs(spinVelocityRef.current);

        spinVelocityRef.current *= Math.exp(-1.85 * dt);

        if (Math.abs(spinVelocityRef.current) <= 2.5) {
          spinVelocityRef.current = 0;
          setSpinningUi(false);
          setDisplayParams((prev) => ({ ...prev, softSide: Math.round(nextSoft) }));
        } else if (!zenModeRef.current && now - lastPanelSync > 70) {
          lastPanelSync = now;
          setDisplayParams((prev) => ({ ...prev, softSide: Math.round(nextSoft) }));
        }
        needsRenderRef.current = true;
      } else if (!activeTrans && magneticRef.current && pointerPosRef.current.active && params.movement < 0.5) {
        const g = latestGeomRef.current;
        const dx = pointerPosRef.current.x - g.centerXCss;
        const dy = pointerPosRef.current.y - g.centerYCss;
        if (Math.hypot(dx, dy) > 8) {
          const targetDeg = wrapAngle360((Math.atan2(dx, -dy) * 180) / Math.PI);
          const diff = shortestAngleDelta(params.softSide, targetDeg);
          if (Math.abs(diff) > 0.15) {
            const stepDeg = diff * Math.min(1, dt * 8.5);
            const nextSoft = wrapAngle360(params.softSide + stepDeg);
            currentParamsRef.current = { ...params, softSide: nextSoft };
            targetParamsRef.current = { ...targetParamsRef.current, softSide: nextSoft };
            dynamicSpeed = Math.abs(stepDeg / Math.max(dt, 0.008));
            if (!zenModeRef.current && now - lastPanelSync > 70) {
              lastPanelSync = now;
              setDisplayParams((prev) => ({ ...prev, softSide: Math.round(nextSoft) }));
            }
            needsRenderRef.current = true;
          }
        }
      }

      if (params.movement > 0.05) {
        const degPerSec = params.movement * 2.15;
        animAngleOffsetRef.current = (animAngleOffsetRef.current + degPerSec * dt) % 360;
        dynamicSpeed = Math.max(dynamicSpeed, degPerSec);
        needsRenderRef.current = true;
      }

      // Dynamic long-exposure phosphor trail driven continuously by Prism + Glass + Motion
      const latestParams = currentParamsRef.current;
      const activeGlass = currentGlassRef.current;
      const prismNorm = clamp(latestParams.prism / 100, 0, 1);
      let trailDecay = 0;

      if (dynamicSpeed > 18 || waveProgressRef.current > 0 || activeTrans !== null) {
        const speedNorm = clamp(dynamicSpeed / 220, 0, 1);
        if (prismNorm > 0.01) {
          trailDecay = 0.45 + prismNorm * 0.34 + speedNorm * 0.12;
        } else if (activeGlass.mode !== 'off') {
          trailDecay = 0.34 + speedNorm * 0.22;
        } else {
          trailDecay = dynamicSpeed > 130 || waveProgressRef.current > 0 ? speedNorm * 0.56 : 0;
        }
        trailTailFrames = 24;
      } else if (trailTailFrames > 0) {
        trailTailFrames--;
        const tailBase = prismNorm > 0.01 ? 0.38 + prismNorm * 0.3 : activeGlass.mode !== 'off' ? 0.34 : 0.28;
        trailDecay = (trailTailFrames / 24) * tailBase;
        needsRenderRef.current = true;
      }

      if (!needsRenderRef.current) return;
      needsRenderRef.current = false;

      const stageCenterXRatio = centerXRatioSpringRef.current.value;
      const stageCenterYRatio = cssW >= 920 || zenModeRef.current ? 0.492 : 0.42;

      // Pixel-locked Apple iOS 26 UI Liquid Glass tracking (cached when stationary, curve = 2.0)
      const scaleX = canvas.width / Math.max(1, cssW);
      const scaleY = canvas.height / Math.max(1, cssH);
      const dpr = Math.min(scaleX, scaleY);

      if (uiBoxesDirtyRef.current || now < uiAnimUntilRef.current) {
        uiBoxesDirtyRef.current = false;
        staticUiBoxes.length = 0;
        staticDock1Box = null;
        staticDock2Box = null;

        // Slot 0: Right Floating Liquid Glass Inspector Island
        if (readUiBox(panelRef.current, 2.0, 'panel', 1.0, staticBoxPool[0], cssW, cssH, scaleX, scaleY)) {
          staticUiBoxes.push(staticBoxPool[0]);
        }

        const toolbarEl = toolbarRef.current;
        staticIsZenDock = Boolean(toolbarEl && toolbarEl.classList.contains('is-zen-dock'));
        if (staticIsZenDock) {
          // Slot 1: Unified centered Zen Clear Liquid Glass Pill Dock
          if (readUiBox(toolbarEl, 2.0, 'clear', 1.0, staticBoxPool[1], cssW, cssH, scaleX, scaleY)) {
            staticUiBoxes.push(staticBoxPool[1]);
            staticDock1Box = staticBoxPool[1];
          }
        } else {
          // Slot 1: Centered Dock Capsule 1 ([Undo | Redo | Shuffle])
          if (readUiBox(leftGroupRef.current, 2.0, 'clear', 1.0, staticBoxPool[1], cssW, cssH, scaleX, scaleY)) {
            staticUiBoxes.push(staticBoxPool[1]);
            staticDock1Box = staticBoxPool[1];
          }
          // Slot 2: Centered Dock Capsule 2 ([Magnet | Zen])
          if (readUiBox(rightGroupRef.current, 2.0, 'clear', 1.0, staticBoxPool[2], cssW, cssH, scaleX, scaleY)) {
            staticUiBoxes.push(staticBoxPool[2]);
            staticDock2Box = staticBoxPool[2];
          }
        }

        // Slot 3: Dynamic Portaled Color Picker Popover
        if (
          popoverElRef.current &&
          readUiBox(popoverElRef.current, 2.0, 'panel', 1.0, staticBoxPool[3], cssW, cssH, scaleX, scaleY)
        ) {
          staticUiBoxes.push(staticBoxPool[3]);
        }
      }

      // Sync live press illumination onto dock capsules (0 DOM reads!)
      if (staticDock1Box) {
        const ps = staticIsZenDock ? zenDockPressRef.current : leftPressRef.current;
        staticDock1Box.pointerX = ps.pointerX;
        staticDock1Box.pointerY = ps.pointerY;
        staticDock1Box.pressAmt = ps.pressAmt;
      }
      if (staticDock2Box) {
        const ps = rightPressRef.current;
        staticDock2Box.pointerX = ps.pointerX;
        staticDock2Box.pointerY = ps.pointerY;
        staticDock2Box.pressAmt = ps.pressAmt;
      }

      // Assemble Pass 4 frame boxes in exact visual back-to-front order (0 GC allocations!)
      frameUiBoxes.length = 0;

      const effAnglePre = wrapAngle360(latestParams.softSide + animAngleOffsetRef.current);
      const prevContour = lastContourRef.current;
      const cssPerVirtPre = cssH / VIRTUAL_HEIGHT;
      const handlePointPre = prevContour
        ? findContourPointAtAngle(
            prevContour.contourXY,
            prevContour.centerX,
            prevContour.centerY,
            effAnglePre
          )
        : null;

      // Stage Optical Magnifying Glass Lens Bead Handle (below panel/dock if ever intersecting)
      if (handleStatePre?.visible && handlePointPre && frameUiBoxes.length < MAX_UI_GLASS) {
        const lensDiam = handleSizeSpringRef.current.value;
        const hxCss = handlePointPre.x * cssPerVirtPre;
        const hyCss = handlePointPre.y * cssPerVirtPre;
        lensUiBox.centerX = hxCss * scaleX;
        lensUiBox.centerY = hyCss * scaleY;
        lensUiBox.width = lensDiam * scaleX;
        lensUiBox.height = lensDiam * scaleY;
        lensUiBox.radius = lensDiam * 0.5 * dpr;
        lensUiBox.curve = 2.0;
        lensUiBox.opacity = 1;
        lensUiBox.tintA = 1.0;
        lensUiBox.variant = 'lens';
        frameUiBoxes.push(lensUiBox);
      }

      // Static & portaled glass chrome (Panel, Dock 1, Dock 2, Color Popover)
      for (let i = 0; i < staticUiBoxes.length; i++) {
        if (frameUiBoxes.length < MAX_UI_GLASS) {
          frameUiBoxes.push(staticUiBoxes[i]);
        }
      }

      // Dynamic Floating Angle Pill (0-frame lag, 0 DOM layout reads!)
      const badgeState = overlayRef.current?.getBadgeState();
      if (badgeState?.visible && prevContour && handlePointPre && frameUiBoxes.length < MAX_UI_GLASS) {
        const cxCss = prevContour.centerX * cssPerVirtPre;
        const cyCss = prevContour.centerY * cssPerVirtPre;
        const hxCss = handlePointPre.x * cssPerVirtPre;
        const hyCss = handlePointPre.y * cssPerVirtPre;
        const vx = cxCss - hxCss;
        const vy = cyCss - hyCss;
        const vLen = Math.hypot(vx, vy) || 1;
        const badgeX = hxCss + (vx / vLen) * 54;
        const badgeY = hyCss + (vy / vLen) * 54;

        badgeUiBox.centerX = badgeX * scaleX;
        badgeUiBox.centerY = badgeY * scaleY;
        badgeUiBox.width = badgeState.width * scaleX;
        badgeUiBox.height = badgeState.height * scaleY;
        badgeUiBox.radius = badgeState.radius * dpr;
        badgeUiBox.curve = 2.0;
        badgeUiBox.opacity = 1;
        badgeUiBox.tintA = 1.0;
        badgeUiBox.variant = 'clear';
        badgeUiBox.pointerX = -1;
        badgeUiBox.pointerY = -1;
        badgeUiBox.pressAmt = 0;
        frameUiBoxes.push(badgeUiBox);
      }

      // Active Dragged Slider Meniscus Droplet OR Lifted LiquidSegmented Lens (topmost over panel!)
      let activeDropletLayers: DropletTrackLayers | null = null;
      const sliderDrop = activeSliderDropletRef.current;
      const segLens = activeSegLensRef.current;

      if (sliderDrop && frameUiBoxes.length < MAX_UI_GLASS) {
        const d = sliderDrop.droplet;
        dropletUiBox.centerX = d.centerX * scaleX;
        dropletUiBox.centerY = d.centerY * scaleY;
        dropletUiBox.width = d.width * scaleX;
        dropletUiBox.height = d.height * scaleY;
        dropletUiBox.radius = d.radius * dpr;
        dropletUiBox.curve = 2.0;
        dropletUiBox.opacity = d.opacity;
        dropletUiBox.tintA = 1.0;
        dropletUiBox.variant = 'droplet';
        dropletUiBox.pointerX = 0.5;
        dropletUiBox.pointerY = 0.5;
        dropletUiBox.pressAmt = d.opacity;
        frameUiBoxes.push(dropletUiBox);

        const t = sliderDrop.track;
        const grad = getSliderTrackGradient(latestParams.haloColor, latestParams.lineColor);
        const startRgb = hexToRgb01(grad.start);
        const endRgb = hexToRgb01(grad.end);
        dropletLayersPool.active = true;
        dropletLayersPool.trackCenterX = t.trackCenterX * scaleX;
        dropletLayersPool.trackCenterY = t.trackCenterY * scaleY;
        dropletLayersPool.trackHalfW = t.trackHalfW * scaleX;
        dropletLayersPool.trackHalfH = t.trackHalfH * scaleY;
        dropletLayersPool.fillCenterX = t.fillCenterX * scaleX;
        dropletLayersPool.fillCenterY = t.fillCenterY * scaleY;
        dropletLayersPool.fillHalfW = t.fillHalfW * scaleX;
        dropletLayersPool.fillHalfH = t.fillHalfH * scaleY;
        dropletLayersPool.fillGradStartX = t.fillGradStartX * scaleX;
        dropletLayersPool.fillGradSpanX = Math.max(1, t.fillGradSpanX * scaleX);
        dropletLayersPool.fillColorStart[0] = startRgb[0];
        dropletLayersPool.fillColorStart[1] = startRgb[1];
        dropletLayersPool.fillColorStart[2] = startRgb[2];
        dropletLayersPool.fillColorEnd[0] = endRgb[0];
        dropletLayersPool.fillColorEnd[1] = endRgb[1];
        dropletLayersPool.fillColorEnd[2] = endRgb[2];
        activeDropletLayers = dropletLayersPool;
      } else if (segLens && frameUiBoxes.length < MAX_UI_GLASS) {
        dropletUiBox.centerX = segLens.centerX * scaleX;
        dropletUiBox.centerY = segLens.centerY * scaleY;
        dropletUiBox.width = segLens.width * scaleX;
        dropletUiBox.height = segLens.height * scaleY;
        dropletUiBox.radius = segLens.radius * dpr;
        dropletUiBox.curve = 2.0;
        dropletUiBox.opacity = segLens.opacity;
        dropletUiBox.tintA = 1.0;
        dropletUiBox.variant = 'droplet';
        dropletUiBox.pointerX = 0.5;
        dropletUiBox.pointerY = 0.5;
        dropletUiBox.pressAmt = segLens.opacity * 0.7;
        frameUiBoxes.push(dropletUiBox);
        activeDropletLayers = null;
      }

      const res = renderer.render({
        fromShape,
        toShape,
        morphT,
        params: latestParams,
        animAngleOffset: animAngleOffsetRef.current,
        stageCenterXRatio,
        stageCenterYRatio,
        grainSeed: grainSeedRef.current,
        glass: activeGlass,
        trailDecay,
        ignition,
        charge: chargeLevelRef.current,
        waveProgress: waveProgressRef.current,
        parallaxX: parallaxXSpringRef.current.value,
        parallaxY: parallaxYSpringRef.current.value,
        scaleMul: scaleSpringRef.current.value,
        dpr,
        uiGlassBoxes: frameUiBoxes,
        dropletLayers: activeDropletLayers,
      });

      const hadPrevContour = lastContourRef.current !== null;
      lastContourRef.current = {
        contourXY: res.contourXY,
        centerX: res.centerX,
        centerY: res.centerY,
      };
      if (!hadPrevContour) {
        needsRenderRef.current = true;
      }

      const effAngle = wrapAngle360(latestParams.softSide + animAngleOffsetRef.current);

      // Direct DOM updates for HUD telemetry (0 React setState!)
      if (hudLiveRefs.current.angleEl) {
        hudLiveRefs.current.angleEl.textContent = `${String(Math.round(effAngle)).padStart(3, '0')}°`;
      }
      if (hudLiveRefs.current.blurEl) {
        hudLiveRefs.current.blurEl.textContent = `σ${Math.round(latestParams.blur)}`;
      }

      // Project handle & dial directly into SoftSideOverlay DOM refs (0 React setState!)
      const cssPerVirt = cssH / VIRTUAL_HEIGHT;

      const handleVirt = findContourPointAtAngle(
        res.contourXY,
        res.centerX,
        res.centerY,
        effAngle
      );

      const maxDimVirt = Math.max(latestParams.width, latestParams.height) * scaleSpringRef.current.value;
      const rawDialR = (maxDimVirt * 0.5 + 158) * cssPerVirt;
      const geom: HandleGeometry = {
        centerXCss: res.centerX * cssPerVirt,
        centerYCss: res.centerY * cssPerVirt,
        handleXCss: handleVirt.x * cssPerVirt,
        handleYCss: handleVirt.y * cssPerVirt,
        dialRadiusCss: Math.max(120, Math.min(rawDialR, Math.min(cssW, cssH) * 0.45)),
      };
      latestGeomRef.current = geom;
      overlayRef.current?.syncFrame(geom, effAngle, chargeLevelRef.current);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      uiRo.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  return (
    <main className={`rl-app${zenMode ? ' is-zen' : ''}${!webglError ? ' has-webgl-glass' : ''}`}>
      <canvas
        ref={canvasRef}
        className="rl-canvas"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={finishCanvasPointer}
        onPointerCancel={finishCanvasPointer}
        onDoubleClick={handleCanvasDoubleClick}
        onWheel={handleCanvasWheel}
      />

      {webglError && (
        <div className="rl-webgl-error" role="alert">
          {webglError}
        </div>
      )}

      {/* Restrained 2-line Industrial Viewfinder HUD */}
      <ViewfinderHud
        activePresetId={activePresetId}
        haloColor={displayParams.haloColor}
        initialAngle={displayParams.softSide}
        initialBlur={displayParams.blur}
        prism={displayParams.prism}
        glassMode={displayGlass.mode}
        magnetic={magnetic}
        spinning={spinningUi}
        charging={chargingUi}
        liveRefs={hudLiveRefs}
      />

      {/* Zero-rerender Orbital Handle + Radial Protractor + Snap Guides */}
      <SoftSideOverlay
        overlayRef={overlayRef}
        visible={displayParams.movement < 0.5 && !magnetic}
        spinning={spinningUi}
        haloColor={displayParams.haloColor}
        snapGuides={snapGuides}
        onDragStart={() => {
          spinVelocityRef.current = 0;
          setSpinningUi(false);
        }}
        onDragStateChange={handleDragStateChange}
        onChangeAngle={(softSide) => handleLiveChange({ softSide })}
        onCommitAngle={(softSide, throwVel) => {
          handleCommitChange({ softSide });
          if (Math.abs(throwVel) > 65) {
            spinVelocityRef.current = throwVel;
            setSpinningUi(true);
            needsRenderRef.current = true;
          }
        }}
      />

      {/* Minimal 2-Capsule iOS 26 Floating Showcase Dock (Unified in Zen Mode) */}
      <div
        ref={toolbarRef}
        className={`rl-bottom-toolbar${zenMode ? ' is-zen-dock' : ''}`}
        role="toolbar"
        aria-label="History and showcase controls"
      >
        {zenMode && (
          <div className="rl-zen-presets" role="group" aria-label="Quick presets">
            {PRESETS.map((preset, idx) => {
              const isActive = preset.id === activePresetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`rl-zen-dot${isActive ? ' is-active' : ''}`}
                  style={{
                    backgroundColor: preset.params.haloColor,
                    boxShadow: isActive ? `0 0 12px ${preset.params.haloColor}` : undefined,
                  }}
                  onClick={() => handleSelectPreset(idx)}
                  aria-label={`Preset: ${preset.name}`}
                  title={`${preset.name} (${idx + 1})`}
                />
              );
            })}
          </div>
        )}

        {/* Capsule 1: History & Shuffle */}
        <div ref={leftGroupRef} className="rl-tool-group rl-tool-group-left">
          {!zenMode && (
            <>
              <button
                type="button"
                className="rl-tool-btn rl-tool-icon-btn"
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label="Undo"
                title="Undo (⌘Z)"
              >
                <UndoIcon className="rl-tool-icon" />
              </button>
              <span className="rl-tool-divider" aria-hidden="true" />
              <button
                type="button"
                className="rl-tool-btn rl-tool-icon-btn"
                onClick={handleRedo}
                disabled={!canRedo}
                aria-label="Redo"
                title="Redo (⇧⌘Z)"
              >
                <RedoIcon className="rl-tool-icon" />
              </button>
              <span className="rl-tool-divider" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            className={`rl-tool-btn rl-tool-shuffle${shufflePulse ? ' is-pulsing' : ''}`}
            onClick={handleShuffle}
            title="Shuffle (R)"
          >
            <ShuffleIcon className="rl-tool-icon" />
            <span>Shuffle</span>
          </button>
        </div>

        {/* Capsule 2: Utilities (Magnet, Zen) */}
        <div ref={rightGroupRef} className="rl-tool-group rl-tool-group-right">
          <button
            type="button"
            className={`rl-tool-btn rl-tool-icon-btn${magnetic ? ' is-toggled' : ''}`}
            onClick={handleToggleMagnetic}
            aria-pressed={magnetic}
            aria-label="Magnetic cursor light"
            title="Magnetic cursor follow (M)"
            style={
              magnetic
                ? { color: displayParams.lineColor }
                : undefined
            }
          >
            <MagnetIcon className="rl-tool-icon" />
          </button>
          <span className="rl-tool-divider" aria-hidden="true" />
          <button
            type="button"
            className={`rl-tool-btn rl-tool-icon-btn${zenMode ? ' is-toggled' : ''}`}
            onClick={handleToggleZen}
            aria-pressed={zenMode}
            aria-label={zenMode ? 'Show inspector panel' : 'Enter Zen showcase mode'}
            title={zenMode ? 'Show inspector (H)' : 'Zen showcase mode (H)'}
          >
            <PanelToggleIcon collapsed={zenMode} className="rl-tool-icon" />
          </button>
        </div>
      </div>

      {/* Right compact floating 3-tab Liquid Glass inspector island */}
      <ControlPanel
        panelRef={panelRef}
        params={displayParams}
        glass={displayGlass}
        activePresetId={activePresetId}
        presetThumbnails={presetThumbnails}
        zenMode={zenMode}
        onSelectPreset={handleSelectPreset}
        onSelectShape={handleSelectShape}
        onLiveChange={handleLiveChange}
        onCommitChange={handleCommitChange}
        onGlassModeChange={handleGlassModeChange}
        onGlassLiveChange={handleGlassLiveChange}
        onGlassCommitChange={handleGlassCommitChange}
        onGlassReset={handleGlassReset}
        onPopoverElChange={handlePopoverElChange}
        onDropletChange={handleDropletChange}
        onLensChange={handleLensChange}
        onGlassMotionTick={triggerGlassSync}
      />
    </main>
  );
};
