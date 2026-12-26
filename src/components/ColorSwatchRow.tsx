import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RimLightParams } from '../types';
import { clamp, hexToRgb, hsvToHex, normalizeHex, rgbToHsv } from '../utils/color';
import { LIQUID_PANEL_EASE, gsap, useGSAP } from '../utils/gsapSetup';

type SwatchKey = 'fill' | 'top' | 'bottom' | 'haloColor' | 'lineColor';

interface ColorSwatchRowProps {
  params: RimLightParams;
  zenMode?: boolean;
  onChange: (patch: Partial<RimLightParams>) => void;
  onCommit: (patch: Partial<RimLightParams>) => void;
  onPopoverElChange?: (el: HTMLDivElement | null) => void;
  onGlassMotionTick?: () => void;
}

const SWATCHES: Array<{ key: SwatchKey; label: string; nullable?: boolean }> = [
  { key: 'fill', label: 'No fill', nullable: true },
  { key: 'top', label: 'Top' },
  { key: 'bottom', label: 'Bottom' },
  { key: 'haloColor', label: 'Halo' },
  { key: 'lineColor', label: 'Line' },
];

export const ColorSwatchRow: React.FC<ColorSwatchRowProps> = ({
  params,
  zenMode = false,
  onChange,
  onCommit,
  onPopoverElChange,
  onGlassMotionTick,
}) => {
  const [openKey, setOpenKey] = useState<SwatchKey | null>(null);
  const [hexDraft, setHexDraft] = useState('');
  const [hsv, setHsv] = useState<[number, number, number]>([210, 0.8, 0.9]);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverElRef = useRef<HTMLDivElement | null>(null);
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const dragMode = useRef<'sv' | 'hue' | null>(null);
  const onGlassMotionTickRef = useRef(onGlassMotionTick);
  onGlassMotionTickRef.current = onGlassMotionTick;

  const activeColor = openKey ? params[openKey] : null;

  const setPopoverRef = useCallback(
    (el: HTMLDivElement | null) => {
      popoverElRef.current = el;
      onPopoverElChange?.(el);
    },
    [onPopoverElChange]
  );

  useEffect(() => {
    if (zenMode && openKey) {
      setOpenKey(null);
    }
  }, [zenMode, openKey]);

  useEffect(() => {
    return () => {
      onPopoverElChange?.(null);
    };
  }, [onPopoverElChange]);

  useLayoutEffect(() => {
    if (!openKey) {
      setPopoverStyle(null);
      return;
    }
    const updatePosition = () => {
      const container = containerRef.current;
      if (!container) return;
      const swatchRect = container.getBoundingClientRect();
      const panelEl = container.closest('.rl-panel');
      const panelRect = panelEl?.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      if (vw >= 920 && panelRect) {
        const popW = 264;
        const left = Math.max(16, panelRect.left - popW - 14);
        const bottom = clamp(vh - swatchRect.bottom, 16, Math.max(16, vh - 280));
        setPopoverStyle({
          position: 'fixed',
          left: `${Math.round(left)}px`,
          bottom: `${Math.round(bottom)}px`,
          width: `${popW}px`,
          right: 'auto',
        });
      } else {
        const popW = Math.min(312, vw - 24);
        const left = (vw - popW) * 0.5;
        const bottom = panelRect
          ? clamp(vh - panelRect.top + 10, 16, Math.max(16, vh - 270))
          : 16;
        setPopoverStyle({
          position: 'fixed',
          left: `${Math.round(left)}px`,
          bottom: `${Math.round(bottom)}px`,
          width: `${Math.round(popW)}px`,
          right: 'auto',
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [openKey]);

  useEffect(() => {
    if (openKey && popoverElRef.current) {
      onPopoverElChange?.(popoverElRef.current);
    }
  }, [openKey, popoverStyle, onPopoverElChange]);

  // GSAP shared-origin liquid bloom into place while keeping Pass 4 synced every frame
  const hasPopoverStyle = popoverStyle !== null;
  useGSAP(
    () => {
      const pop = popoverElRef.current;
      if (!openKey || !hasPopoverStyle || !pop) return;

      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) {
        onGlassMotionTickRef.current?.();
        return;
      }

      gsap.fromTo(
        pop,
        { autoAlpha: 0, x: 14, scale: 0.9, transformOrigin: 'right center' },
        {
          autoAlpha: 1,
          x: 0,
          scale: 1,
          duration: 0.34,
          ease: LIQUID_PANEL_EASE,
          overwrite: 'auto',
          onUpdate: () => onGlassMotionTickRef.current?.(),
          onComplete: () => onGlassMotionTickRef.current?.(),
        }
      );
    },
    { dependencies: [openKey, hasPopoverStyle] }
  );

  useEffect(() => {
    if (!openKey) return;
    const raw = params[openKey] ?? params.bottom;
    const [r, g, b] = hexToRgb(raw);
    setHsv(rgbToHsv(r, g, b));
    setHexDraft(normalizeHex(raw));
  }, [openKey]);

  useEffect(() => {
    if (!openKey) return;
    const onPointerDownDoc = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverElRef.current?.contains(target)
      ) {
        return;
      }
      setOpenKey(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenKey(null);
    };
    document.addEventListener('pointerdown', onPointerDownDoc);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDownDoc);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openKey]);

  const applyHsv = (nextH: number, nextS: number, nextV: number, commit = false) => {
    if (!openKey) return;
    setHsv([nextH, nextS, nextV]);
    const hex = hsvToHex(nextH, nextS, nextV);
    setHexDraft(hex);
    const patch = { [openKey]: hex } as Partial<RimLightParams>;
    onChange(patch);
    if (commit) onCommit(patch);
  };

  const updateSvFromEvent = (clientX: number, clientY: number, commit = false) => {
    const el = svRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = clamp((clientX - rect.left) / rect.width, 0, 1);
    const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
    applyHsv(hsv[0], s, v, commit);
  };

  const updateHueFromEvent = (clientX: number, commit = false) => {
    const el = hueRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const h = clamp((clientX - rect.left) / rect.width, 0, 1) * 360;
    applyHsv(h, hsv[1], hsv[2], commit);
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragMode.current = 'sv';
    updateSvFromEvent(e.clientX, e.clientY);
  };

  const handleSvPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragMode.current !== 'sv') return;
    updateSvFromEvent(e.clientX, e.clientY);
  };

  const handleSvPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragMode.current !== 'sv') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragMode.current = null;
    updateSvFromEvent(e.clientX, e.clientY, true);
  };

  const handleHuePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragMode.current = 'hue';
    updateHueFromEvent(e.clientX);
  };

  const handleHuePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragMode.current !== 'hue') return;
    updateHueFromEvent(e.clientX);
  };

  const handleHuePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragMode.current !== 'hue') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragMode.current = null;
    updateHueFromEvent(e.clientX, true);
  };

  const handleHexInput = (val: string) => {
    setHexDraft(val);
    if (!openKey) return;
    if (/^#?[0-9a-fA-F]{6}$/.test(val.trim())) {
      const hex = normalizeHex(val);
      const [r, g, b] = hexToRgb(hex);
      setHsv(rgbToHsv(r, g, b));
      const patch = { [openKey]: hex } as Partial<RimLightParams>;
      onChange(patch);
      onCommit(patch);
    }
  };

  const hueColor = hsvToHex(hsv[0], 1, 1);
  const portalHost = containerRef.current?.closest('.rl-app') ?? null;

  const popoverNode =
    openKey && popoverStyle ? (
      <div
        ref={setPopoverRef}
        className="rl-color-popover"
        style={popoverStyle}
        role="dialog"
        aria-label="Color picker"
      >
        <div className="rl-color-popover-head">
          <span className="rl-color-popover-title">
            {openKey === 'fill' ? 'Shape fill' : SWATCHES.find((s) => s.key === openKey)?.label}
          </span>
          {openKey === 'fill' && (
            <button
              type="button"
              className={`rl-nofill-toggle${activeColor === null ? ' is-active' : ''}`}
              onClick={() => {
                const next = activeColor === null ? hsvToHex(hsv[0], hsv[1], hsv[2]) : null;
                const patch = { fill: next };
                onChange(patch);
                onCommit(patch);
              }}
            >
              {activeColor === null ? 'No fill active' : 'Clear to No fill'}
            </button>
          )}
        </div>

        <div
          ref={svRef}
          className="rl-sv-pad"
          style={{ backgroundColor: hueColor }}
          onPointerDown={handleSvPointerDown}
          onPointerMove={handleSvPointerMove}
          onPointerUp={handleSvPointerUp}
          onPointerCancel={handleSvPointerUp}
        >
          <div className="rl-sv-white" />
          <div className="rl-sv-black" />
          <div
            className="rl-sv-cursor"
            style={{
              left: `${hsv[1] * 100}%`,
              top: `${(1 - hsv[2]) * 100}%`,
              backgroundColor: hsvToHex(hsv[0], hsv[1], hsv[2]),
            }}
          />
        </div>

        <div
          ref={hueRef}
          className="rl-hue-bar"
          onPointerDown={handleHuePointerDown}
          onPointerMove={handleHuePointerMove}
          onPointerUp={handleHuePointerUp}
          onPointerCancel={handleHuePointerUp}
        >
          <div className="rl-hue-cursor" style={{ left: `${(hsv[0] / 360) * 100}%` }} />
        </div>

        <div className="rl-hex-row">
          <span
            className="rl-hex-preview"
            style={{ backgroundColor: activeColor ?? 'transparent' }}
          />
          <input
            type="text"
            className="rl-hex-input"
            value={hexDraft}
            onChange={(e) => handleHexInput(e.target.value)}
            spellCheck={false}
            aria-label="Hex color value"
          />
        </div>
      </div>
    ) : null;

  return (
    <div ref={containerRef} className="rl-swatches-wrap">
      {popoverNode && (portalHost ? createPortal(popoverNode, portalHost) : popoverNode)}

      <div className="rl-swatch-grid">
        {SWATCHES.map(({ key, label, nullable }) => {
          const val = params[key];
          const isEmpty = nullable && val === null;
          const isOpen = openKey === key;
          const displayLabel = key === 'fill' && val !== null ? 'Fill' : label;

          return (
            <button
              key={key}
              type="button"
              className={`rl-swatch-item${isOpen ? ' is-open' : ''}`}
              onClick={() => setOpenKey(isOpen ? null : key)}
              aria-label={`${displayLabel} color${val ? `: ${val}` : ''}`}
              aria-expanded={isOpen}
            >
              <span
                className={`rl-swatch-chip${isEmpty ? ' is-empty' : ''}`}
                style={!isEmpty && val ? { backgroundColor: val } : undefined}
              />
              <span className="rl-swatch-label">{displayLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
