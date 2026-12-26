import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { clamp } from '../utils/color';
import { AngularThrowTracker, wrapAngle360 } from '../utils/physics';

export interface HandleGeometry {
  centerXCss: number;
  centerYCss: number;
  handleXCss: number;
  handleYCss: number;
  dialRadiusCss: number;
}

export interface BadgeState {
  visible: boolean;
  width: number;
  height: number;
  radius: number;
}

export interface HandleLensState {
  visible: boolean;
  dragging: boolean;
  spinning: boolean;
  sizeCss: number;
}

export interface SoftSideOverlayHandle {
  /** Direct 60fps DOM update — zero React reconciliation overhead */
  syncFrame: (geom: HandleGeometry, angleDeg: number, chargeLevel: number) => void;
  /** Zero-layout-read cached angle pill state for WebGL2 Pass 4 Clear Liquid Glass */
  getBadgeState: () => BadgeState;
  /** Zero-layout-read optical lens bead state for WebGL2 Pass 4 Lens Liquid Glass */
  getHandleState: () => HandleLensState;
}

interface SoftSideOverlayProps {
  overlayRef: React.Ref<SoftSideOverlayHandle>;
  visible: boolean;
  spinning: boolean;
  haloColor: string;
  snapGuides: { x: boolean; y: boolean };
  onDragStart: () => void;
  onDragStateChange?: (dragging: boolean) => void;
  onChangeAngle: (angle: number) => void;
  onCommitAngle: (angle: number, throwVelocityDegPerSec: number) => void;
}

const TICK_COUNT = 72;

function describeArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const sRad = (startDeg * Math.PI) / 180;
  const eRad = (endDeg * Math.PI) / 180;
  const x1 = cx + Math.sin(sRad) * r;
  const y1 = cy - Math.cos(sRad) * r;
  const x2 = cx + Math.sin(eRad) * r;
  const y2 = cy - Math.cos(eRad) * r;
  const sweep = endDeg - startDeg;
  const largeArc = Math.abs(sweep) > 180 ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export const SoftSideOverlay: React.FC<SoftSideOverlayProps> = React.memo(
  ({
    overlayRef,
    visible,
    spinning,
    haloColor,
    snapGuides,
    onDragStart,
    onDragStateChange,
    onChangeAngle,
    onCommitAngle,
  }) => {
    const [dragging, setDragging] = useState(false);

    // Direct DOM refs updated inside the 60fps RAF loop (0 React re-renders)
    const handleBtnRef = useRef<HTMLButtonElement>(null);
    const badgeElRef = useRef<HTMLDivElement>(null);
    const badgeValRef = useRef<HTMLSpanElement>(null);
    const chargeRingRef = useRef<HTMLDivElement>(null);
    const snapVRef = useRef<HTMLDivElement>(null);
    const snapHRef = useRef<HTMLDivElement>(null);
    const dialArcRef = useRef<SVGPathElement>(null);
    const tickLineRefs = useRef<Array<SVGLineElement | null>>([]);

    const geomRef = useRef<HandleGeometry>({
      centerXCss: 546,
      centerYCss: 585,
      handleXCss: 326,
      handleYCss: 805,
      dialRadiusCss: 340,
    });
    const lastAngleRef = useRef(225);
    const visibleRef = useRef(visible);
    const draggingRef = useRef(false);
    const spinningRef = useRef(false);
    const badgeMetricsRef = useRef({ width: 56, height: 30, radius: 15 });
    const throwTrackerRef = useRef(new AngularThrowTracker());

    visibleRef.current = visible;
    draggingRef.current = dragging;
    spinningRef.current = spinning;

    const dialVisible = dragging || spinning;

    // Cache badge dimensions once on drag/spin visibility change (zero per-frame layout reads!)
    useEffect(() => {
      if (dialVisible) {
        const el = badgeElRef.current;
        if (el) {
          const w = el.offsetWidth;
          const h = el.offsetHeight;
          const r = Math.min(h * 0.5, parseFloat(getComputedStyle(el).borderTopLeftRadius) || h * 0.5);
          if (w > 4 && h > 4) {
            badgeMetricsRef.current = { width: w, height: h, radius: r };
          }
        }
      }
      onDragStateChange?.(dialVisible);
    }, [dialVisible, spinning, dragging, onDragStateChange]);

    const ticks = useMemo(() => {
      return Array.from({ length: TICK_COUNT }, (_, i) => {
        const deg = i * 5;
        const rad = (deg * Math.PI) / 180;
        const isMajor = deg % 15 === 0;
        const isCardinal = deg % 90 === 0;
        return { deg, sin: Math.sin(rad), cos: -Math.cos(rad), isMajor, isCardinal };
      });
    }, []);

    useImperativeHandle(
      overlayRef,
      () => ({
        syncFrame(geom: HandleGeometry, angleDeg: number, chargeLevel: number) {
          geomRef.current = geom;
          lastAngleRef.current = angleDeg;

          // 1. Update orbital handle position directly on GPU compositor layer
          const btn = handleBtnRef.current;
          if (btn) {
            btn.style.transform = `translate3d(${geom.handleXCss.toFixed(1)}px, ${geom.handleYCss.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }

          // 2. Update hairline snap guide positions if active
          if (snapVRef.current) snapVRef.current.style.left = `${geom.centerXCss.toFixed(1)}px`;
          if (snapHRef.current) snapHRef.current.style.top = `${geom.centerYCss.toFixed(1)}px`;

          // 3. Update Hold-to-Charge ring directly
          const cRing = chargeRingRef.current;
          if (cRing) {
            if (chargeLevel > 0.02) {
              const size = (1 - chargeLevel * 0.42) * Math.min(280, geom.dialRadiusCss * 0.72);
              cRing.style.opacity = String(Math.min(0.85, chargeLevel * 1.15));
              cRing.style.width = `${size.toFixed(1)}px`;
              cRing.style.height = `${size.toFixed(1)}px`;
              cRing.style.transform = `translate3d(${geom.centerXCss.toFixed(1)}px, ${geom.centerYCss.toFixed(1)}px, 0) translate(-50%, -50%)`;
            } else if (cRing.style.opacity !== '0') {
              cRing.style.opacity = '0';
            }
          }

          // 4. Only update radial protractor SVG & angle pill when actively dragging or inertia-spinning!
          const isDrag = draggingRef.current;
          const isSpin = spinningRef.current;
          if (!isDrag && !isSpin) return;

          const vx = geom.centerXCss - geom.handleXCss;
          const vy = geom.centerYCss - geom.handleYCss;
          const vLen = Math.hypot(vx, vy) || 1;
          const badgeX = geom.handleXCss + (vx / vLen) * 54;
          const badgeY = geom.handleYCss + (vy / vLen) * 54;

          if (badgeElRef.current) {
            badgeElRef.current.style.transform = `translate3d(${badgeX.toFixed(1)}px, ${badgeY.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }
          if (badgeValRef.current) {
            badgeValRef.current.textContent = `${Math.round(angleDeg)}°`;
          }

          if (dialArcRef.current) {
            dialArcRef.current.setAttribute(
              'd',
              describeArcPath(
                geom.centerXCss,
                geom.centerYCss,
                geom.dialRadiusCss + 8,
                angleDeg - 38,
                angleDeg + 38
              )
            );
          }

          for (let i = 0; i < TICK_COUNT; i++) {
            const line = tickLineRefs.current[i];
            if (!line) continue;
            const t = ticks[i];
            let diff = Math.abs(t.deg - angleDeg);
            if (diff > 180) diff = 360 - diff;
            const prox = clamp(1 - diff / 68, 0, 1);
            const smoothProx = prox * prox * (3 - 2 * prox);

            const outerR = geom.dialRadiusCss;
            const len = (t.isCardinal ? 13 : t.isMajor ? 10 : 7) + smoothProx * 5;
            const innerR = outerR - len;
            const opacity =
              (isDrag ? 0.14 : 0.08) +
              (t.isMajor ? 0.08 : 0) +
              smoothProx * (isDrag ? 0.75 : 0.55);
            const strokeW = (t.isCardinal ? 1.55 : 1.25) + smoothProx * 0.65;

            line.setAttribute('x1', (geom.centerXCss + t.sin * innerR).toFixed(1));
            line.setAttribute('y1', (geom.centerYCss + t.cos * innerR).toFixed(1));
            line.setAttribute('x2', (geom.centerXCss + t.sin * outerR).toFixed(1));
            line.setAttribute('y2', (geom.centerYCss + t.cos * outerR).toFixed(1));
            line.setAttribute('stroke', `rgba(255,255,255,${opacity.toFixed(3)})`);
            line.setAttribute('stroke-width', strokeW.toFixed(2));
          }
        },
        getBadgeState(): BadgeState {
          return {
            visible: draggingRef.current || spinningRef.current,
            width: badgeMetricsRef.current.width,
            height: badgeMetricsRef.current.height,
            radius: badgeMetricsRef.current.radius,
          };
        },
        getHandleState(): HandleLensState {
          const isDrag = draggingRef.current;
          const isSpin = spinningRef.current;
          return {
            visible: visibleRef.current,
            dragging: isDrag,
            spinning: isSpin,
            sizeCss: isDrag || isSpin ? 38 : 28,
          };
        },
      }),
      [overlayRef, ticks]
    );

    const computeAngleFromPointer = (clientX: number, clientY: number, shiftKey: boolean): number => {
      const g = geomRef.current;
      const dx = clientX - g.centerXCss;
      const dy = clientY - g.centerYCss;
      let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      deg = shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      return wrapAngle360(deg);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
      draggingRef.current = true;
      onDragStart();
      onDragStateChange?.(true);
      throwTrackerRef.current.reset(lastAngleRef.current, performance.now());
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!draggingRef.current) return;
      const next = computeAngleFromPointer(e.clientX, e.clientY, e.shiftKey);
      throwTrackerRef.current.push(next, performance.now());

      if (next !== lastAngleRef.current) {
        lastAngleRef.current = next;
        onChangeAngle(next);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!draggingRef.current) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragging(false);
      draggingRef.current = false;
      onDragStateChange?.(false);
      const vel = e.shiftKey ? 0 : throwTrackerRef.current.getVelocity(performance.now());
      onCommitAngle(lastAngleRef.current, vel);
    };

    return (
      <div className="rl-stage-overlay" aria-hidden={!visible}>
        {snapGuides.x && <div ref={snapVRef} className="rl-snap-guide rl-snap-guide-v" />}
        {snapGuides.y && <div ref={snapHRef} className="rl-snap-guide rl-snap-guide-h" />}

        <div
          ref={chargeRingRef}
          className="rl-charge-ring"
          style={{ borderColor: haloColor, opacity: 0 }}
        />

        {/* Mount 72-tick SVG protractor ONLY while actively dragging or flick-spinning */}
        {dialVisible && (
          <svg className="rl-radial-dial is-visible" width="100%" height="100%">
            <g>
              <path
                ref={dialArcRef}
                fill="none"
                stroke={haloColor}
                strokeWidth={dragging ? 2.2 : 1.6}
                strokeLinecap="round"
                opacity={dragging ? 0.72 : 0.45}
              />
              {ticks.map((t, i) => (
                <line
                  key={t.deg}
                  ref={(el) => {
                    tickLineRefs.current[i] = el;
                  }}
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth={1.3}
                  strokeLinecap="round"
                />
              ))}
            </g>
          </svg>
        )}

        <div
          ref={badgeElRef}
          className={`rl-angle-badge${dialVisible ? ' is-visible' : ''}`}
        >
          <span ref={badgeValRef}>{Math.round(lastAngleRef.current)}°</span>
          {spinning && !dragging && <span className="rl-angle-spin-tag">SPIN</span>}
        </div>

        <button
          ref={handleBtnRef}
          type="button"
          className={`rl-soft-handle${dragging ? ' is-dragging' : ''}${spinning ? ' is-spinning' : ''}${visible ? '' : ' is-hidden'}`}
          aria-label="Soft side angle handle. Drag or flick to spin."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <span className="rl-lens-reticle" aria-hidden="true" />
        </button>
      </div>
    );
  }
);
