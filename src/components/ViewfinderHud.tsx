import React from 'react';
import { PRESETS } from '../presets';
import { GlassMode } from '../types';

export interface HudLiveRefs {
  angleEl: HTMLSpanElement | null;
  blurEl: HTMLSpanElement | null;
  fpsEl: HTMLSpanElement | null;
}

interface ViewfinderHudProps {
  activePresetId: string;
  haloColor: string;
  initialAngle: number;
  initialBlur: number;
  prism: number;
  glassMode: GlassMode;
  magnetic: boolean;
  spinning: boolean;
  charging: boolean;
  liveRefs: React.MutableRefObject<HudLiveRefs>;
}

export const ViewfinderHud: React.FC<ViewfinderHudProps> = React.memo(
  ({
    activePresetId,
    haloColor,
    initialAngle,
    initialBlur,
    prism,
    glassMode,
    magnetic,
    spinning,
    charging,
    liveRefs,
  }) => {
    const presetIdx = Math.max(
      0,
      PRESETS.findIndex((p) => p.id === activePresetId)
    );
    const preset = PRESETS[presetIdx] ?? PRESETS[1];
    const indexCode = String(presetIdx + 1).padStart(2, '0');

    const statusTag = charging
      ? 'CHARGING'
      : spinning
        ? 'SPIN'
        : magnetic
          ? 'MAGNETIC'
          : glassMode !== 'off'
            ? glassMode.toUpperCase()
            : prism > 0.5
              ? 'PRISM'
              : 'PURE';

    const isLive = glassMode !== 'off' || prism > 0.5 || magnetic || spinning || charging;

    return (
      <header className="rl-hud" aria-label="Optical telemetry">
        <div className="rl-hud-top">
          <span
            className="rl-hud-dot"
            style={{
              backgroundColor: haloColor,
              boxShadow: `0 0 10px ${haloColor}`,
            }}
          />
          <span className="rl-hud-brand">RIM LIGHT // {indexCode}</span>
          <span className="rl-hud-sep">·</span>
          <span className="rl-hud-preset">{preset.name.toUpperCase()}</span>
        </div>

        <div className="rl-hud-telemetry">
          <span
            ref={(el) => {
              liveRefs.current.angleEl = el;
            }}
          >
            {String(Math.round(initialAngle)).padStart(3, '0')}°
          </span>
          <span className="rl-hud-sep">/</span>
          <span
            ref={(el) => {
              liveRefs.current.blurEl = el;
            }}
          >
            σ{Math.round(initialBlur)}
          </span>
          <span className="rl-hud-sep">/</span>
          <span
            ref={(el) => {
              liveRefs.current.fpsEl = el;
            }}
          >
            60 FPS
          </span>
          <span className="rl-hud-sep">/</span>
          <span className={`rl-hud-badge${isLive ? ' is-live' : ''}`}>
            {statusTag}
          </span>
        </div>
      </header>
    );
  }
);
