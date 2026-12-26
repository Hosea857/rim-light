import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { clamp } from '../utils/color';
import { Spring1D } from '../utils/physics';

export interface LiquidSegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  ariaLabel?: string;
  title?: string;
  dotColor?: string | null;
}

export interface SegmentedLensRect {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  radius: number;
  opacity: number;
}

interface LiquidSegmentedProps<T extends string> {
  options: ReadonlyArray<LiquidSegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  roleMode: 'tablist' | 'radiogroup';
  ariaLabel: string;
  className?: string;
  size?: 'tabs' | 'modes' | 'shapes';
  onLensChange?: (rect: SegmentedLensRect | null) => void;
}

const PAD_PX = 3;

function isReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function LiquidSegmented<T extends string>({
  options,
  value,
  onChange,
  roleMode,
  ariaLabel,
  className = '',
  size = 'tabs',
  onLensChange,
}: LiquidSegmentedProps<T>): React.ReactElement {
  const barRef = useRef<HTMLDivElement>(null);
  const indRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const activeIdxRef = useRef(activeIdx);
  const optionsRef = useRef(options);
  const onChangeRef = useRef(onChange);
  const onLensChangeRef = useRef(onLensChange);
  const sizeRef = useRef(size);

  activeIdxRef.current = activeIdx;
  optionsRef.current = options;
  onChangeRef.current = onChange;
  onLensChangeRef.current = onLensChange;
  sizeRef.current = size;

  const slotWRef = useRef(0);
  const xSpringRef = useRef(new Spring1D(0, 950, 54));
  const liftSpringRef = useRef(new Spring1D(0, 680, 44));
  const rafRef = useRef(0);
  const lastTimeRef = useRef(0);
  const lensActiveRef = useRef(false);
  const mountedRef = useRef(false);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    grabOffsetX: number;
    barRect: DOMRect;
    scrubbing: boolean;
  } | null>(null);

  const clearLens = useCallback(() => {
    if (lensActiveRef.current) {
      lensActiveRef.current = false;
      onLensChangeRef.current?.(null);
    }
  }, []);

  const paintIndicator = useCallback(
    (xPx: number, liftRaw: number, velX: number) => {
      const ind = indRef.current;
      const bar = barRef.current;
      const slotW = slotWRef.current;
      if (!ind || !bar || slotW <= 0) return;

      const lift = clamp(liftRaw, 0, 1);
      const speed = Math.abs(velX);
      const motionLift = clamp(Math.max(lift, speed / 900), 0, 1);
      const scaleX = 1 + 0.09 * lift + clamp(speed * 0.00018, 0, 0.08);
      const scaleY = 1 + 0.16 * lift;

      ind.style.width = `${slotW.toFixed(2)}px`;
      ind.style.transform = `translate3d(${xPx.toFixed(2)}px, 0, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;

      const isLifted = motionLift > 0.02 || dragRef.current !== null;
      ind.classList.toggle('is-lifted', isLifted);
      ind.style.setProperty('--seg-lift', motionLift.toFixed(3));

      if (isLifted && onLensChangeRef.current) {
        // Always read live bar rect while lifted so pill stays 100% locked even during panel height morphs
        const br = bar.getBoundingClientRect();
        const innerH = Math.max(8, br.height - PAD_PX * 2);
        const pillW = slotW * scaleX;
        const pillH = innerH * scaleY;
        const pillCx = br.left + PAD_PX + xPx + slotW * 0.5;
        const pillCy = br.top + br.height * 0.5;
        const pillR = sizeRef.current === 'shapes' ? 11 * scaleY : pillH * 0.5;

        lensActiveRef.current = true;
        onLensChangeRef.current({
          centerX: pillCx,
          centerY: pillCy,
          width: pillW,
          height: pillH,
          radius: pillR,
          opacity: clamp(motionLift * 1.4, 0, 1),
        });
      } else {
        clearLens();
      }
    },
    [clearLens]
  );

  const ensureLoop = useCallback(() => {
    if (rafRef.current) return;
    lastTimeRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.05);
      lastTimeRef.current = now;

      const mX = xSpringRef.current.step(dt);
      const mL = liftSpringRef.current.step(dt);
      const lift = liftSpringRef.current.value;
      const speed = Math.abs(xSpringRef.current.velocity);

      paintIndicator(
        xSpringRef.current.value,
        lift,
        xSpringRef.current.velocity
      );

      if (mX || mL || dragRef.current !== null || lift > 0.015 || speed > 15) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = 0;
        const finalX = activeIdxRef.current * slotWRef.current;
        xSpringRef.current.snap(finalX);
        liftSpringRef.current.snap(0);
        paintIndicator(finalX, 0, 0);
        clearLens();
      }
    };

    rafRef.current = requestAnimationFrame(step);
  }, [clearLens, paintIndicator]);

  // Measure slot width and keep synchronized on resize
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    const measure = () => {
      const w = bar.clientWidth;
      const innerW = Math.max(1, w - PAD_PX * 2);
      const slotW = innerW / Math.max(1, optionsRef.current.length);
      slotWRef.current = slotW;
      if (!dragRef.current) {
        const targetX = activeIdxRef.current * slotW;
        if (!mountedRef.current || rafRef.current === 0) {
          xSpringRef.current.snap(targetX);
          paintIndicator(targetX, liftSpringRef.current.value, 0);
        } else {
          xSpringRef.current.target = targetX;
        }
      }
      mountedRef.current = true;
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [options.length, paintIndicator]);

  // Glide to updated value whenever controlled value changes
  useEffect(() => {
    if (!mountedRef.current || slotWRef.current <= 0) return;
    const targetX = activeIdx * slotWRef.current;
    if (isReducedMotion()) {
      xSpringRef.current.snap(targetX);
      liftSpringRef.current.snap(0);
      paintIndicator(targetX, 0, 0);
      clearLens();
      return;
    }
    if (!dragRef.current) {
      xSpringRef.current.stiffness = 950;
      xSpringRef.current.damping = 54;
      xSpringRef.current.target = targetX;
      if (Math.abs(xSpringRef.current.value - targetX) > 0.5) {
        ensureLoop();
      }
    }
  }, [activeIdx, clearLens, ensureLoop, paintIndicator]);

  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      clearLens();
    };
  }, [clearLens]);

  const idxFromClientX = (clientX: number, barRect: DOMRect): number => {
    const slotW = Math.max(1, (barRect.width - PAD_PX * 2) / Math.max(1, optionsRef.current.length));
    return clamp(
      Math.floor((clientX - (barRect.left + PAD_PX)) / slotW),
      0,
      optionsRef.current.length - 1
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !barRef.current) return;
    const barRect = barRef.current.getBoundingClientRect();
    const innerW = Math.max(1, barRect.width - PAD_PX * 2);
    const slotW = innerW / Math.max(1, options.length);
    slotWRef.current = slotW;

    e.currentTarget.setPointerCapture(e.pointerId);

    const hitIdx = idxFromClientX(e.clientX, barRect);
    const onActive = hitIdx === activeIdxRef.current;
    const grabOffsetX = onActive
      ? e.clientX - (barRect.left + PAD_PX + xSpringRef.current.value)
      : slotW * 0.5;

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      grabOffsetX,
      barRect,
      scrubbing: onActive,
    };

    if (!onActive) {
      const opt = options[hitIdx];
      if (opt && opt.value !== value) {
        onChange(opt.value);
      }
    }

    if (isReducedMotion()) {
      const targetX = hitIdx * slotW;
      xSpringRef.current.snap(targetX);
      liftSpringRef.current.snap(0);
      paintIndicator(targetX, 0, 0);
      return;
    }

    liftSpringRef.current.target = 1;
    xSpringRef.current.stiffness = onActive ? 2200 : 1200;
    xSpringRef.current.damping = onActive ? 88 : 58;
    xSpringRef.current.target = hitIdx * slotW;
    ensureLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const { barRect } = drag;
    const innerW = Math.max(1, barRect.width - PAD_PX * 2);
    const slotW = innerW / Math.max(1, options.length);
    const maxOffset = Math.max(0, innerW - slotW);

    if (!drag.scrubbing && Math.abs(e.clientX - drag.startX) > 4) {
      drag.scrubbing = true;
    }

    if (drag.scrubbing) {
      const desiredX = clamp(e.clientX - (barRect.left + PAD_PX) - drag.grabOffsetX, 0, maxOffset);
      const centerSlotIdx = clamp(
        Math.round(desiredX / Math.max(1, slotW)),
        0,
        options.length - 1
      );

      if (isReducedMotion()) {
        xSpringRef.current.snap(centerSlotIdx * slotW);
        paintIndicator(centerSlotIdx * slotW, 0, 0);
      } else {
        xSpringRef.current.stiffness = 2200;
        xSpringRef.current.damping = 88;
        xSpringRef.current.target = desiredX;
        ensureLoop();
      }

      const opt = options[centerSlotIdx];
      if (opt && opt.value !== value) {
        onChange(opt.value);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const { barRect } = drag;
    const slotW = Math.max(1, (barRect.width - PAD_PX * 2) / Math.max(1, options.length));
    const finalIdx = drag.scrubbing
      ? clamp(Math.round(xSpringRef.current.target / slotW), 0, options.length - 1)
      : idxFromClientX(e.clientX, barRect);

    dragRef.current = null;

    const opt = options[finalIdx];
    if (opt && opt.value !== value) {
      onChange(opt.value);
    }

    const targetX = finalIdx * slotW;
    if (isReducedMotion()) {
      xSpringRef.current.snap(targetX);
      liftSpringRef.current.snap(0);
      paintIndicator(targetX, 0, 0);
      clearLens();
      return;
    }

    liftSpringRef.current.target = 0;
    xSpringRef.current.stiffness = 950;
    xSpringRef.current.damping = 54;
    xSpringRef.current.target = targetX;
    ensureLoop();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let nextIdx = activeIdx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (activeIdx + 1) % options.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (activeIdx - 1 + options.length) % options.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = options.length - 1;
    } else {
      return;
    }
    e.preventDefault();
    const opt = options[nextIdx];
    if (opt) {
      onChange(opt.value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  const itemRole = roleMode === 'tablist' ? 'tab' : 'radio';

  return (
    <div
      ref={barRef}
      className={`rl-liquid-seg rl-liquid-seg--${size}${className ? ` ${className}` : ''}`}
      role={roleMode}
      aria-label={ariaLabel}
      style={{ '--seg-count': options.length } as React.CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <div ref={indRef} className="rl-liquid-seg-indicator" aria-hidden="true" />
      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role={itemRole}
            tabIndex={isSelected ? 0 : -1}
            aria-selected={roleMode === 'tablist' ? isSelected : undefined}
            aria-checked={roleMode === 'radiogroup' ? isSelected : undefined}
            aria-label={opt.ariaLabel}
            title={opt.title}
            className={`rl-liquid-seg-btn${isSelected ? ' is-selected' : ''}`}
            onClick={(e) => {
              // Keyboard click fallback (pointer already handled via pointerdown/up)
              if (e.detail === 0 && !isSelected) {
                onChange(opt.value);
              }
            }}
          >
            {opt.label}
            {opt.dotColor && (
              <span
                className="rl-tab-dot"
                style={{
                  backgroundColor: opt.dotColor,
                  boxShadow: `0 0 8px ${opt.dotColor}`,
                }}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
