import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clamp } from '../utils/color';
import { Spring1D } from '../utils/physics';

export interface SliderDropletPayload {
  /** All coordinates in CSS viewport pixels */
  droplet: {
    centerX: number;
    centerY: number;
    width: number;
    height: number;
    radius: number;
    opacity: number;
  };
  track: {
    trackCenterX: number;
    trackCenterY: number;
    trackHalfW: number;
    trackHalfH: number;
    fillCenterX: number;
    fillCenterY: number;
    fillHalfW: number;
    fillHalfH: number;
    fillGradStartX: number;
    fillGradSpanX: number;
  };
}

interface CustomSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue?: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  onDropletChange?: (payload: SliderDropletPayload | null) => void;
}

const REST_W = 26;
const REST_H = 15;
const LIFT_W = 48;
const LIFT_H = 30;
const TRACK_THUMB_PAD = REST_W * 0.5; // 13px

function isReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export const CustomSlider: React.FC<CustomSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  defaultValue,
  onChange,
  onCommit,
  onDropletChange,
}) => {
  const controlRef = useRef<HTMLDivElement>(null);
  const bedRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const faceRef = useRef<HTMLSpanElement>(null);

  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const lastValueRef = useRef(value);
  const draggingRef = useRef(false);
  const liftSpringRef = useRef(new Spring1D(0, 1850, 68));
  const liftRafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const onDropletChangeRef = useRef(onDropletChange);
  const dropletActiveRef = useRef(false);

  lastValueRef.current = value;
  onDropletChangeRef.current = onDropletChange;

  const pct = clamp((value - min) / Math.max(1e-6, max - min), 0, 1);

  const syncDropletVisuals = useCallback(
    (val: number, liftRaw: number) => {
      const lift = clamp(liftRaw, 0, 1);
      const controlEl = controlRef.current;
      const bedEl = bedRef.current;
      const thumbEl = thumbRef.current;
      const faceEl = faceRef.current;

      if (lift <= 0.01 && !draggingRef.current) {
        if (thumbEl) {
          thumbEl.style.removeProperty('width');
          thumbEl.style.removeProperty('height');
          thumbEl.style.removeProperty('box-shadow');
        }
        if (faceEl) {
          faceEl.style.removeProperty('opacity');
        }
        if (bedEl) {
          bedEl.classList.remove('has-droplet-hole');
          bedEl.style.removeProperty('--hole-x');
          bedEl.style.removeProperty('--hole-w');
          bedEl.style.removeProperty('--hole-h');
        }
        if (dropletActiveRef.current) {
          dropletActiveRef.current = false;
          onDropletChangeRef.current?.(null);
        }
        return;
      }

      if (!controlEl) return;
      const rect = controlEl.getBoundingClientRect();
      const trackW = Math.max(1, rect.width);
      const usable = Math.max(1, trackW - TRACK_THUMB_PAD * 2);
      const ratio = clamp((val - min) / Math.max(1e-6, max - min), 0, 1);
      const thumbLocalX = TRACK_THUMB_PAD + ratio * usable;
      const thumbCx = rect.left + thumbLocalX;
      const trackCy = rect.top + rect.height * 0.5;

      const w = REST_W + (LIFT_W - REST_W) * lift;
      const h = REST_H + (LIFT_H - REST_H) * lift;
      const r = h * 0.5;

      if (thumbEl) {
        thumbEl.style.width = `${w.toFixed(2)}px`;
        thumbEl.style.height = `${h.toFixed(2)}px`;
        const a1 = (0.38 * lift).toFixed(3);
        const a2 = (0.12 * lift).toFixed(3);
        const a3 = (0.14 * lift).toFixed(3);
        const restA = (0.36 * (1 - lift)).toFixed(3);
        thumbEl.style.boxShadow =
          lift > 0.96
            ? `inset 0 1.5px 1px rgba(255,255,255,${a1}), inset 2px 6px 16px rgba(0,0,0,${a2}), inset -2px -6px 16px rgba(255,255,255,${a3})`
            : `0 2px 7px rgba(0,0,0,${restA}), inset 0 1.5px 1px rgba(255,255,255,${a1}), inset 2px 6px 16px rgba(0,0,0,${a2}), inset -2px -6px 16px rgba(255,255,255,${a3})`;
      }
      if (faceEl) {
        faceEl.style.opacity = String(clamp(1 - 0.98 * lift, 0.02, 1));
      }

      if (bedEl) {
        if (lift > 0.04) {
          bedEl.classList.add('has-droplet-hole');
          bedEl.style.setProperty('--hole-x', `${thumbLocalX.toFixed(2)}px`);
          bedEl.style.setProperty('--hole-w', `${w.toFixed(2)}px`);
          bedEl.style.setProperty('--hole-h', `${h.toFixed(2)}px`);
        } else {
          bedEl.classList.remove('has-droplet-hole');
        }
      }

      // Exact 0kzh/glisse edge rule: tapers cleanly to 0 at pct=0 and full track at pct=1,
      // terminating squarely under thumb center across the interior so the glowing fill
      // flares seamlessly up the curved droplet walls.
      const trackLeft = rect.left;
      const trackRight = rect.right;
      let fillRightX = thumbCx;
      if (ratio <= 0.08) {
        const t = clamp(ratio / 0.08, 0, 1);
        const smooth = t * t * (3 - 2 * t);
        fillRightX = trackLeft + (thumbCx - trackLeft) * smooth;
      } else if (ratio >= 0.92) {
        const t = clamp((ratio - 0.92) / 0.08, 0, 1);
        const smooth = t * t * (3 - 2 * t);
        fillRightX = thumbCx + (trackRight - thumbCx) * smooth;
      }
      const fillW = Math.max(0, fillRightX - trackLeft);
      const halfH = 2.1 + 2.3 * lift;

      dropletActiveRef.current = true;
      onDropletChangeRef.current?.({
        droplet: {
          centerX: thumbCx,
          centerY: trackCy,
          width: w,
          height: h,
          radius: r,
          opacity: clamp(lift * 1.4, 0, 1),
        },
        track: {
          trackCenterX: trackLeft + trackW * 0.5,
          trackCenterY: trackCy,
          trackHalfW: trackW * 0.5,
          trackHalfH: halfH,
          fillCenterX: trackLeft + fillW * 0.5,
          fillCenterY: trackCy,
          fillHalfW: fillW * 0.5,
          fillHalfH: halfH,
          fillGradStartX: trackLeft,
          fillGradSpanX: trackW,
        },
      });
    },
    [min, max]
  );

  const ensureLiftLoop = useCallback(() => {
    if (liftRafRef.current) return;
    lastFrameRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastFrameRef.current) / 1000, 0.05);
      lastFrameRef.current = now;

      const moving = liftSpringRef.current.step(dt);
      const lift = liftSpringRef.current.value;
      syncDropletVisuals(lastValueRef.current, lift);

      if (moving || draggingRef.current || lift > 0.01) {
        liftRafRef.current = requestAnimationFrame(step);
      } else {
        liftRafRef.current = 0;
        syncDropletVisuals(lastValueRef.current, 0);
      }
    };

    liftRafRef.current = requestAnimationFrame(step);
  }, [syncDropletVisuals]);

  // Clean up spring RAF & Pass 4 droplet cleanly if component unmounts mid-drag (e.g. tab switch)
  useEffect(() => {
    return () => {
      if (liftRafRef.current) {
        cancelAnimationFrame(liftRafRef.current);
        liftRafRef.current = 0;
      }
      draggingRef.current = false;
      if (dropletActiveRef.current) {
        dropletActiveRef.current = false;
        onDropletChangeRef.current?.(null);
      }
    };
  }, []);

  const computeFromClientX = useCallback(
    (clientX: number): number => {
      const el = controlRef.current;
      if (!el) return lastValueRef.current;
      const rect = el.getBoundingClientRect();
      const usable = Math.max(1, rect.width - TRACK_THUMB_PAD * 2);
      const ratio = clamp((clientX - (rect.left + TRACK_THUMB_PAD)) / usable, 0, 1);
      const raw = min + ratio * (max - min);
      const stepped = Math.round(raw / step) * step;
      return clamp(stepped, min, max);
    },
    [min, max, step]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    draggingRef.current = true;

    const next = computeFromClientX(e.clientX);
    if (next !== lastValueRef.current) {
      lastValueRef.current = next;
      onChange(next);
    }

    if (isReducedMotion()) {
      liftSpringRef.current.snap(1);
      syncDropletVisuals(next, 1);
    } else {
      liftSpringRef.current.target = 1;
      syncDropletVisuals(next, Math.max(liftSpringRef.current.value, 0.06));
      ensureLiftLoop();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const next = computeFromClientX(e.clientX);
    if (next !== lastValueRef.current) {
      lastValueRef.current = next;
      onChange(next);
    }
    syncDropletVisuals(next, liftSpringRef.current.value);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    draggingRef.current = false;

    if (isReducedMotion()) {
      liftSpringRef.current.snap(0);
      syncDropletVisuals(lastValueRef.current, 0);
    } else {
      liftSpringRef.current.target = 0;
      ensureLiftLoop();
    }
    onCommit?.(lastValueRef.current);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const bigStep = Math.max(step, Math.round((max - min) / 20));
    let next = value;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      next = clamp(value + (e.shiftKey ? bigStep : step), min, max);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      next = clamp(value - (e.shiftKey ? bigStep : step), min, max);
    } else if (e.key === 'Home') {
      next = min;
    } else if (e.key === 'End') {
      next = max;
    } else {
      return;
    }
    e.preventDefault();
    if (next !== value) {
      onChange(next);
      onCommit?.(next);
    }
  };

  const handleDoubleClick = () => {
    if (defaultValue !== undefined && defaultValue !== value) {
      onChange(defaultValue);
      onCommit?.(defaultValue);
    }
  };

  const startInlineEdit = () => {
    setDraft(String(Math.round(value)));
    setEditing(true);
  };

  const commitInlineEdit = () => {
    setEditing(false);
    const parsed = Number(draft.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(parsed)) {
      const clamped = clamp(Math.round(parsed / step) * step, min, max);
      if (clamped !== value) {
        onChange(clamped);
        onCommit?.(clamped);
      }
    }
  };

  const displayVal = `${Math.round(value)}${unit}`;
  const fillWidthCss =
    pct <= 0.001
      ? '0px'
      : pct >= 0.999
        ? '100%'
        : `calc(${pct} * (100% - 26px) + 13px)`;

  return (
    <div className={`rl-slider${dragging ? ' is-active' : ''}`}>
      <div className="rl-slider-header">
        <span
          className="rl-slider-label"
          onDoubleClick={handleDoubleClick}
          title="Double-click to reset"
        >
          {label}
        </span>
        {editing ? (
          <input
            type="text"
            className="rl-slider-inline-input"
            value={draft}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitInlineEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitInlineEdit();
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label={`Enter ${label} value`}
          />
        ) : (
          <button
            type="button"
            className="rl-slider-value-btn"
            onClick={startInlineEdit}
            title="Click to type exact value"
          >
            {displayVal}
          </button>
        )}
      </div>
      <div
        ref={controlRef}
        className={`rl-slider-control${dragging ? ' is-dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value)}
        aria-valuetext={displayVal}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        onDoubleClick={handleDoubleClick}
      >
        <div ref={bedRef} className="rl-slider-track-bed">
          <div className="rl-slider-track">
            <div className="rl-slider-fill" style={{ width: fillWidthCss }} />
          </div>
        </div>
        <div
          ref={thumbRef}
          className="rl-slider-thumb"
          style={{ left: `calc(${pct} * (100% - 26px) + 13px)` }}
        >
          <span ref={faceRef} className="rl-slider-thumb-face" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
};
