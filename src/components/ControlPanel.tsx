import React, { useMemo, useRef, useState } from 'react';
import {
  BEVEL_OPTICS_DEFAULTS,
  FLUTED_OPTICS_DEFAULTS,
  PRESETS,
  ROUND_OPTICS_DEFAULTS,
} from '../presets';
import {
  GLASS_MODES,
  GlassConfig,
  GlassMode,
  RimLightParams,
  SHAPE_IDS,
  ShapeId,
} from '../types';
import { getSliderTrackGradient } from '../utils/color';
import { LIQUID_PANEL_EASE, gsap, useGSAP } from '../utils/gsapSetup';
import { ColorSwatchRow } from './ColorSwatchRow';
import { CustomSlider, SliderDropletPayload } from './CustomSlider';
import { ShapeIcon } from './Icons';
import {
  LiquidSegmentOption,
  LiquidSegmented,
  SegmentedLensRect,
} from './LiquidSegmented';

type InspectorTab = 'light' | 'style' | 'glass';

interface ControlPanelProps {
  panelRef: React.RefObject<HTMLElement | null>;
  params: RimLightParams;
  glass: GlassConfig;
  activePresetId: string;
  presetThumbnails: string[];
  zenMode: boolean;
  onSelectPreset: (index: number) => void;
  onSelectShape: (shape: ShapeId) => void;
  onLiveChange: (patch: Partial<RimLightParams>) => void;
  onCommitChange: (patch: Partial<RimLightParams>) => void;
  onGlassModeChange: (mode: GlassMode) => void;
  onGlassLiveChange: (patch: Partial<GlassConfig>) => void;
  onGlassCommitChange: (patch: Partial<GlassConfig>) => void;
  onGlassReset: () => void;
  onPopoverElChange?: (el: HTMLDivElement | null) => void;
  onDropletChange?: (payload: SliderDropletPayload | null) => void;
  onLensChange?: (rect: SegmentedLensRect | null) => void;
  onGlassMotionTick?: () => void;
}

const TAB_ORDER: readonly InspectorTab[] = ['light', 'style', 'glass'];

const SHAPE_NAMES: Record<ShapeId, string> = {
  circle: 'Circle',
  roundedSquare: 'Rounded Square',
  pill: 'Pill',
  triangle: 'Triangle',
  diamond: 'Diamond',
  hexagon: 'Hexagon',
  pentagon: 'Pentagon',
  blob: 'Organic Blob',
};

const GLASS_MODE_LABELS: Record<GlassMode, string> = {
  off: 'Off',
  round: 'Round',
  fluted: 'Fluted',
  bevel: 'Bevel',
};

const GLASS_PROFILES: ReadonlyArray<{
  mode: Exclude<GlassMode, 'off'>;
  title: string;
  subtitle: string;
  path: string;
}> = [
  {
    mode: 'round',
    title: 'Round Moru',
    subtitle: 'Convex cylindrical ribs',
    path: 'M 2 15 A 6 6 0 0 1 14 15 A 6 6 0 0 1 26 15 A 6 6 0 0 1 38 15',
  },
  {
    mode: 'fluted',
    title: 'Fluted Scallop',
    subtitle: 'Concave studio flutes',
    path: 'M 2 6 A 6 6 0 0 0 14 6 A 6 6 0 0 0 26 6 A 6 6 0 0 0 38 6',
  },
  {
    mode: 'bevel',
    title: 'Bevel Prism',
    subtitle: 'Faceted V-prism dispersion',
    path: 'M 2 15 L 8 5 L 14 15 L 20 5 L 26 15 L 32 5 L 38 15',
  },
];

export const ControlPanel: React.FC<ControlPanelProps> = React.memo(({
  panelRef,
  params,
  glass,
  activePresetId,
  presetThumbnails,
  zenMode,
  onSelectPreset,
  onSelectShape,
  onLiveChange,
  onCommitChange,
  onGlassModeChange,
  onGlassLiveChange,
  onGlassCommitChange,
  onGlassReset,
  onPopoverElChange,
  onDropletChange,
  onLensChange,
  onGlassMotionTick,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('light');

  const prevHeightRef = useRef<number | null>(null);
  const lastMeasuredHeightRef = useRef<number | null>(null);
  const tabDirectionRef = useRef<number>(1);
  const changeKindRef = useRef<'init' | 'tab' | 'glass'>('init');
  const onGlassMotionTickRef = useRef(onGlassMotionTick);
  onGlassMotionTickRef.current = onGlassMotionTick;

  const activePreset = PRESETS.find((p) => p.id === activePresetId) ?? PRESETS[1];
  const isGlassActive = glass.mode !== 'off';
  const activeGlassDefaults =
    glass.mode === 'bevel'
      ? BEVEL_OPTICS_DEFAULTS
      : glass.mode === 'fluted'
        ? FLUTED_OPTICS_DEFAULTS
        : ROUND_OPTICS_DEFAULTS;
  const sliderAccent = getSliderTrackGradient(params.haloColor, params.lineColor);

  const tabOptions = useMemo<ReadonlyArray<LiquidSegmentOption<InspectorTab>>>(
    () => [
      { value: 'light', label: 'Light' },
      { value: 'style', label: 'Style' },
      {
        value: 'glass',
        label: 'Glass',
        dotColor: isGlassActive ? params.haloColor : null,
      },
    ],
    [isGlassActive, params.haloColor]
  );

  const shapeOptions = useMemo<ReadonlyArray<LiquidSegmentOption<ShapeId>>>(
    () =>
      SHAPE_IDS.map((shape) => ({
        value: shape,
        label: <ShapeIcon shape={shape} className="rl-shape-icon" />,
        ariaLabel: SHAPE_NAMES[shape],
        title: SHAPE_NAMES[shape],
      })),
    []
  );

  const glassModeOptions = useMemo<ReadonlyArray<LiquidSegmentOption<GlassMode>>>(
    () =>
      GLASS_MODES.map((mode) => ({
        value: mode,
        label: GLASS_MODE_LABELS[mode],
        title: `Glass: ${GLASS_MODE_LABELS[mode]} (G)`,
      })),
    []
  );

  const handleSelectTab = (nextTab: InspectorTab) => {
    if (nextTab === activeTab) return;
    prevHeightRef.current = panelRef.current?.getBoundingClientRect().height ?? null;
    const prevIdx = TAB_ORDER.indexOf(activeTab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    tabDirectionRef.current = nextIdx >= prevIdx ? 1 : -1;
    changeKindRef.current = 'tab';
    onDropletChange?.(null);
    setActiveTab(nextTab);
  };

  const handleGlassModeSelect = (nextMode: GlassMode) => {
    if (nextMode === glass.mode) return;
    const wasOff = glass.mode === 'off';
    const willBeOff = nextMode === 'off';
    if (wasOff !== willBeOff) {
      prevHeightRef.current = panelRef.current?.getBoundingClientRect().height ?? null;
      changeKindRef.current = 'glass';
    }
    onGlassModeChange(nextMode);
  };

  // GSAP Liquid Panel Height Morph + Directional Content Choreography
  useGSAP(
    () => {
      const panel = panelRef.current;
      if (!panel) return;

      const kind = changeKindRef.current;
      if (kind === 'init') {
        changeKindRef.current = 'tab';
        lastMeasuredHeightRef.current = panel.getBoundingClientRect().height;
        return;
      }

      const dir = tabDirectionRef.current;
      const prevH = prevHeightRef.current ?? lastMeasuredHeightRef.current;
      prevHeightRef.current = null;
      const isGlassSwap = kind === 'glass';
      // Reset default kind to 'glass' if next dependency change comes externally (e.g. 'G' shortcut)
      changeKindRef.current = 'glass';

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // 1. Liquid Height Morph (symmetrical vertical breathing around top: 50%)
      gsap.killTweensOf(panel, 'height');
      panel.style.height = 'auto';
      const nextH = panel.getBoundingClientRect().height;
      lastMeasuredHeightRef.current = nextH;

      if (!reduceMotion && prevH !== null && Math.abs(nextH - prevH) > 2) {
        gsap.fromTo(
          panel,
          { height: prevH },
          {
            height: nextH,
            duration: 0.46,
            ease: LIQUID_PANEL_EASE,
            overwrite: 'auto',
            onUpdate: () => onGlassMotionTickRef.current?.(),
            onComplete: () => {
              gsap.set(panel, { clearProps: 'height' });
              lastMeasuredHeightRef.current = panel.getBoundingClientRect().height;
              onGlassMotionTickRef.current?.();
            },
          }
        );
      } else {
        onGlassMotionTickRef.current?.();
      }

      // 2. Directional Liquid Content Reveal
      const targets = panel.querySelectorAll(
        isGlassSwap ? '.rl-glass-body > *' : '.rl-tab-panel > *'
      );
      if (!reduceMotion && targets.length > 0) {
        gsap.fromTo(
          targets,
          {
            autoAlpha: 0,
            x: isGlassSwap ? 0 : dir * 16,
            y: isGlassSwap ? 10 : 0,
            scale: 0.978,
            filter: 'blur(3.5px)',
          },
          {
            autoAlpha: 1,
            x: 0,
            y: 0,
            scale: 1,
            filter: 'blur(0px)',
            duration: 0.36,
            stagger: 0.022,
            ease: 'power3.out',
            overwrite: 'auto',
            clearProps: 'transform,filter,opacity,visibility',
          }
        );
      }
    },
    { dependencies: [activeTab, isGlassActive], scope: panelRef }
  );

  return (
    <aside
      ref={panelRef}
      className={`rl-panel${zenMode ? ' is-zen-hidden' : ''}`}
      aria-label="Rim Light controls"
      aria-hidden={zenMode}
      style={
        {
          '--slider-fill-start': sliderAccent.start,
          '--slider-fill-end': sliderAccent.end,
          '--rim-halo': params.haloColor,
          '--rim-line': params.lineColor,
        } as React.CSSProperties
      }
    >
      <div className="rl-panel-inner">
        {/* Top 3-Tab Draggable Liquid Lens Segmented Bar */}
        <LiquidSegmented
          options={tabOptions}
          value={activeTab}
          onChange={handleSelectTab}
          roleMode="tablist"
          ariaLabel="Inspector sections"
          size="tabs"
          onLensChange={onLensChange}
        />

        {/* TAB 1: LIGHT (Geometry + Optics + Movement) */}
        {activeTab === 'light' && (
          <div className="rl-tab-panel" role="tabpanel" aria-label="Light controls">
            <LiquidSegmented
              options={shapeOptions}
              value={params.shape}
              onChange={onSelectShape}
              roleMode="radiogroup"
              ariaLabel="Shape"
              size="shapes"
              onLensChange={onLensChange}
            />

            <div className="rl-section-block">
              <div className="rl-section-head">
                <span className="rl-section-label">GEOMETRY</span>
              </div>
              <div className="rl-sliders-grid">
                <CustomSlider
                  label="Width"
                  value={params.width}
                  min={80}
                  max={2400}
                  defaultValue={activePreset.params.width}
                  onChange={(width) => onLiveChange({ width })}
                  onCommit={(width) => onCommitChange({ width })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Height"
                  value={params.height}
                  min={80}
                  max={2400}
                  defaultValue={activePreset.params.height}
                  onChange={(height) => onLiveChange({ height })}
                  onCommit={(height) => onCommitChange({ height })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="X"
                  value={params.x}
                  min={-100}
                  max={100}
                  unit="%"
                  defaultValue={activePreset.params.x}
                  onChange={(x) => onLiveChange({ x })}
                  onCommit={(x) => onCommitChange({ x })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Y"
                  value={params.y}
                  min={-100}
                  max={100}
                  unit="%"
                  defaultValue={activePreset.params.y}
                  onChange={(y) => onLiveChange({ y })}
                  onCommit={(y) => onCommitChange({ y })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Tilt"
                  value={params.tilt}
                  min={-180}
                  max={180}
                  unit="°"
                  defaultValue={activePreset.params.tilt}
                  onChange={(tilt) => onLiveChange({ tilt })}
                  onCommit={(tilt) => onCommitChange({ tilt })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Soft side"
                  value={params.softSide}
                  min={0}
                  max={360}
                  unit="°"
                  defaultValue={activePreset.params.softSide}
                  onChange={(softSide) => onLiveChange({ softSide })}
                  onCommit={(softSide) => onCommitChange({ softSide })}
                  onDropletChange={onDropletChange}
                />
              </div>
            </div>

            <div className="rl-section-block">
              <div className="rl-section-head">
                <span className="rl-section-label">OPTICS</span>
              </div>
              <div className="rl-sliders-grid">
                <CustomSlider
                  label="Line"
                  value={params.line}
                  min={0}
                  max={60}
                  defaultValue={activePreset.params.line}
                  onChange={(line) => onLiveChange({ line })}
                  onCommit={(line) => onCommitChange({ line })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Blur"
                  value={params.blur}
                  min={0}
                  max={140}
                  defaultValue={activePreset.params.blur}
                  onChange={(blur) => onLiveChange({ blur })}
                  onCommit={(blur) => onCommitChange({ blur })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Tint"
                  value={params.tint}
                  min={0}
                  max={100}
                  unit="%"
                  defaultValue={activePreset.params.tint}
                  onChange={(tint) => onLiveChange({ tint })}
                  onCommit={(tint) => onCommitChange({ tint })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Halo"
                  value={params.halo}
                  min={0}
                  max={100}
                  unit="%"
                  defaultValue={activePreset.params.halo}
                  onChange={(halo) => onLiveChange({ halo })}
                  onCommit={(halo) => onCommitChange({ halo })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Prism"
                  value={params.prism}
                  min={0}
                  max={100}
                  unit="%"
                  defaultValue={activePreset.params.prism}
                  onChange={(prism) => onLiveChange({ prism })}
                  onCommit={(prism) => onCommitChange({ prism })}
                  onDropletChange={onDropletChange}
                />
                <CustomSlider
                  label="Grain"
                  value={params.grain}
                  min={0}
                  max={12}
                  unit="%"
                  defaultValue={activePreset.params.grain}
                  onChange={(grain) => onLiveChange({ grain })}
                  onCommit={(grain) => onCommitChange({ grain })}
                  onDropletChange={onDropletChange}
                />
              </div>
            </div>

            <div className="rl-slider-full">
              <CustomSlider
                label="Movement"
                value={params.movement}
                min={0}
                max={100}
                defaultValue={activePreset.params.movement}
                onChange={(movement) => onLiveChange({ movement })}
                onCommit={(movement) => onCommitChange({ movement })}
                onDropletChange={onDropletChange}
              />
            </div>
          </div>
        )}

        {/* TAB 2: STYLE (Elevated Preset Gallery + Refined Palette) */}
        {activeTab === 'style' && (
          <div className="rl-tab-panel" role="tabpanel" aria-label="Style presets and palette">
            <div className="rl-section-block">
              <div className="rl-section-head">
                <span className="rl-section-label">PRESETS</span>
                <span className="rl-section-hint">1 – 8</span>
              </div>

              <div className="rl-presets-grid" role="group" aria-label="Presets">
                {PRESETS.map((preset, idx) => {
                  const isActive = preset.id === activePresetId;
                  const thumb = presetThumbnails[idx];
                  const idxCode = String(idx + 1).padStart(2, '0');
                  const rawFirst = preset.name.split(' ')[0];
                  const shortLabel = rawFirst === 'Monochrome' ? 'Mono' : rawFirst;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`rl-preset-card${isActive ? ' is-active' : ''}`}
                      style={
                        isActive
                          ? ({ '--preset-glow': preset.params.haloColor } as React.CSSProperties)
                          : undefined
                      }
                      onClick={() => onSelectPreset(idx)}
                      aria-label={`Preset: ${preset.name}`}
                      aria-pressed={isActive}
                      title={`${preset.name} (${idx + 1})`}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          draggable={false}
                          className="rl-preset-img"
                        />
                      ) : (
                        <span
                          className="rl-preset-fallback"
                          style={{
                            background: `linear-gradient(180deg, ${preset.params.top}, ${preset.params.bottom})`,
                          }}
                        />
                      )}
                      <span className="rl-preset-scrim" aria-hidden="true" />
                      <span className="rl-preset-idx" aria-hidden="true">
                        {idxCode}
                      </span>
                      <span className="rl-preset-caption">{shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rl-section-block">
              <div className="rl-section-head">
                <span className="rl-section-label">PALETTE</span>
              </div>
              <ColorSwatchRow
                params={params}
                zenMode={zenMode}
                onChange={onLiveChange}
                onCommit={onCommitChange}
                onPopoverElChange={onPopoverElChange}
                onGlassMotionTick={onGlassMotionTick}
              />
            </div>
          </div>
        )}

        {/* TAB 3: GLASS (Flagship Architectural Reeded Glass Studio) */}
        {activeTab === 'glass' && (
          <div className="rl-tab-panel" role="tabpanel" aria-label="Architectural glass controls">
            <div className="rl-section-head">
              <span className="rl-section-label">ARCHITECTURAL GLASS</span>
              {isGlassActive && (
                <button
                  type="button"
                  className="rl-glass-reset-btn"
                  onClick={onGlassReset}
                  title="Reset glass optics and curtain region"
                >
                  Reset
                </button>
              )}
            </div>

            <LiquidSegmented
              options={glassModeOptions}
              value={glass.mode}
              onChange={handleGlassModeSelect}
              roleMode="radiogroup"
              ariaLabel="Architectural glass mode"
              size="modes"
              onLensChange={onLensChange}
            />

            <div className="rl-glass-body">
              {!isGlassActive ? (
                <div className="rl-glass-profiles" role="group" aria-label="Choose a glass profile">
                  {GLASS_PROFILES.map((profile) => (
                    <button
                      key={profile.mode}
                      type="button"
                      className="rl-glass-profile-card"
                      onClick={() => handleGlassModeSelect(profile.mode)}
                    >
                      <span className="rl-glass-profile-wave" aria-hidden="true">
                        <svg
                          viewBox="0 0 40 20"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d={profile.path} />
                        </svg>
                      </span>
                      <span className="rl-glass-profile-copy">
                        <span className="rl-glass-profile-title">{profile.title}</span>
                        <span className="rl-glass-profile-sub">{profile.subtitle}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <div className="rl-section-block">
                    <div className="rl-section-head">
                      <span className="rl-section-label">REFRACTION</span>
                    </div>
                    <div className="rl-sliders-grid">
                      <CustomSlider
                        label="Ribs"
                        value={glass.ribs}
                        min={8}
                        max={80}
                        defaultValue={activeGlassDefaults.ribs}
                        onChange={(ribs) => onGlassLiveChange({ ribs })}
                        onCommit={(ribs) => onGlassCommitChange({ ribs })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Relief"
                        value={glass.relief}
                        min={0}
                        max={100}
                        unit="%"
                        defaultValue={activeGlassDefaults.relief}
                        onChange={(relief) => onGlassLiveChange({ relief })}
                        onCommit={(relief) => onGlassCommitChange({ relief })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Depth"
                        value={glass.depth}
                        min={0}
                        max={100}
                        unit="%"
                        defaultValue={activeGlassDefaults.depth}
                        onChange={(depth) => onGlassLiveChange({ depth })}
                        onCommit={(depth) => onGlassCommitChange({ depth })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Frost"
                        value={glass.frost}
                        min={0}
                        max={100}
                        unit="%"
                        defaultValue={activeGlassDefaults.frost}
                        onChange={(frost) => onGlassLiveChange({ frost })}
                        onCommit={(frost) => onGlassCommitChange({ frost })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Dispersion"
                        value={glass.dispersion}
                        min={0}
                        max={100}
                        unit="%"
                        defaultValue={activeGlassDefaults.dispersion}
                        onChange={(dispersion) => onGlassLiveChange({ dispersion })}
                        onCommit={(dispersion) => onGlassCommitChange({ dispersion })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Angle"
                        value={glass.angle}
                        min={0}
                        max={180}
                        unit="°"
                        defaultValue={activeGlassDefaults.angle}
                        onChange={(angle) => onGlassLiveChange({ angle })}
                        onCommit={(angle) => onGlassCommitChange({ angle })}
                        onDropletChange={onDropletChange}
                      />
                    </div>
                  </div>

                  <div className="rl-section-block">
                    <div className="rl-section-head">
                      <span className="rl-section-label">CURTAIN FRAME</span>
                    </div>
                    <div className="rl-sliders-grid">
                      <CustomSlider
                        label="Radius"
                        value={glass.radius}
                        min={0}
                        max={80}
                        unit="px"
                        defaultValue={0}
                        onChange={(radius) => onGlassLiveChange({ radius })}
                        onCommit={(radius) => onGlassCommitChange({ radius })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Bevel"
                        value={glass.bevel}
                        min={0}
                        max={100}
                        unit="%"
                        defaultValue={72}
                        onChange={(bevel) => onGlassLiveChange({ bevel })}
                        onCommit={(bevel) => onGlassCommitChange({ bevel })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Width"
                        value={glass.width}
                        min={20}
                        max={100}
                        unit="%"
                        defaultValue={100}
                        onChange={(width) => onGlassLiveChange({ width })}
                        onCommit={(width) => onGlassCommitChange({ width })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Height"
                        value={glass.height}
                        min={20}
                        max={100}
                        unit="%"
                        defaultValue={100}
                        onChange={(height) => onGlassLiveChange({ height })}
                        onCommit={(height) => onGlassCommitChange({ height })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="X"
                        value={glass.x}
                        min={-50}
                        max={50}
                        unit="%"
                        defaultValue={0}
                        onChange={(x) => onGlassLiveChange({ x })}
                        onCommit={(x) => onGlassCommitChange({ x })}
                        onDropletChange={onDropletChange}
                      />
                      <CustomSlider
                        label="Y"
                        value={glass.y}
                        min={-50}
                        max={50}
                        unit="%"
                        defaultValue={0}
                        onChange={(y) => onGlassLiveChange({ y })}
                        onCommit={(y) => onGlassCommitChange({ y })}
                        onDropletChange={onDropletChange}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
