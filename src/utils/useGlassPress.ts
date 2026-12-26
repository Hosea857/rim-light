/**
 * Tactile Apple iOS 26 / 0kzh/glisse spring press-grow, directional rubber stretch,
 * and live pointer illumination hook (zero external dependencies).
 *
 * Spring feel constants and directional rubber-stretch math adapted from
 * 0kzh/glisse (https://github.com/0kzh/glisse) — src/internal/press.ts.
 * Copyright (c) 2026 Kelvin Zhang — MIT License (see THIRD_PARTY_LICENSES.md).
 */
import { useEffect, useRef, type RefObject } from 'react';
import { clamp } from './color';
import { Spring1D } from './physics';

export interface GlassPressState {
  pressed: boolean;
  pointerX: number; // normalized 0..1 inside element (-1 when inactive)
  pointerY: number; // normalized 0..1 inside element (-1 when inactive)
  pressAmt: number; // smooth 0..1 GPU illumination intensity
}

export interface UseGlassPressOptions {
  active?: boolean;
  growPx?: number;
  stretch?: boolean;
  onStateChange?: (state: GlassPressState) => void;
}

interface Feel {
  grow: number;
  press: readonly [number, number];
  release: readonly [number, number];
}

const KEY_HELD_MS = 120;

export function useGlassPress(
  ref: RefObject<HTMLElement | null>,
  options: UseGlassPressOptions = {}
): void {
  const { active = true, growPx = 4, stretch = true, onStateChange } = options;
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;

    const pointerFeel: Feel = {
      grow: growPx,
      press: [417.6, 29.2],
      release: [230, 23.7],
    };
    const touchFeel: Feel = {
      grow: Math.max(growPx, 9),
      press: [515, 27.3],
      release: [250, 11.8],
    };

    const isReducedMotion = () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const sx = new Spring1D(1, pointerFeel.release[0], pointerFeel.release[1]);
    const sy = new Spring1D(1, pointerFeel.release[0], pointerFeel.release[1]);
    const tx = new Spring1D(0, pointerFeel.release[0], pointerFeel.release[1]);
    const ty = new Spring1D(0, pointerFeel.release[0], pointerFeel.release[1]);

    const state: GlassPressState = {
      pressed: false,
      pointerX: -1,
      pointerY: -1,
      pressAmt: 0,
    };

    let rafId = 0;
    let lastTime = 0;
    let pointer: {
      id: number;
      startX: number;
      startY: number;
      box: DOMRect;
      feel: Feel;
    } | null = null;
    let keyState: { key: string; since: number; timer: number } | null = null;

    const tuneSprings = (
      nextSx: number,
      nextSy: number,
      nextTx: number,
      nextTy: number,
      [stiffness, damping]: readonly [number, number]
    ) => {
      const springs = [sx, sy, tx, ty];
      const targets = [nextSx, nextSy, nextTx, nextTy];
      for (let i = 0; i < 4; i++) {
        springs[i].stiffness = stiffness;
        springs[i].damping = damping;
        springs[i].target = targets[i];
      }
    };

    const emit = () => {
      onStateChangeRef.current?.({ ...state });
    };

    const stopRaf = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
      lastTime = now;

      const reduced = isReducedMotion();
      let moving = false;

      if (!reduced) {
        const m1 = sx.step(dt);
        const m2 = sy.step(dt);
        const m3 = tx.step(dt);
        const m4 = ty.step(dt);
        moving = m1 || m2 || m3 || m4;
        el.style.scale = `${sx.value.toFixed(4)} ${sy.value.toFixed(4)}`;
        el.style.translate = `${tx.value.toFixed(2)}px ${ty.value.toFixed(2)}px`;
      } else {
        sx.snap(1);
        sy.snap(1);
        tx.snap(0);
        ty.snap(0);
      }

      const targetAmt = state.pressed ? 1 : 0;
      if (state.pressAmt !== targetAmt) {
        const rate = targetAmt > state.pressAmt ? 11.5 : 5.2; // ~85ms in, ~195ms out
        const delta = targetAmt - state.pressAmt;
        const step = Math.sign(delta) * Math.min(Math.abs(delta), dt * rate);
        state.pressAmt = clamp(state.pressAmt + step, 0, 1);
        if (Math.abs(targetAmt - state.pressAmt) < 0.004) {
          state.pressAmt = targetAmt;
        } else {
          moving = true;
        }
      }

      if (!state.pressed && state.pressAmt <= 0.001) {
        state.pressAmt = 0;
        state.pointerX = -1;
        state.pointerY = -1;
      }

      emit();

      if (moving || state.pressed || state.pressAmt > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
        lastTime = 0;
        if (!reduced) {
          el.style.removeProperty('scale');
          el.style.removeProperty('translate');
        }
      }
    };

    const ensureLoop = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    const trackPointer = (event: PointerEvent) => {
      if (!pointer) return;
      const { box, feel } = pointer;
      const u = clamp((event.clientX - box.left) / Math.max(box.width, 1), 0, 1);
      const v = clamp((event.clientY - box.top) / Math.max(box.height, 1), 0, 1);
      el.style.setProperty('--lg-x', `${(u * 100).toFixed(1)}%`);
      el.style.setProperty('--lg-y', `${(v * 100).toFixed(1)}%`);

      state.pressed = true;
      state.pointerX = u;
      state.pointerY = v;

      if (!isReducedMotion()) {
        const width = Math.max(box.width, 1);
        const height = Math.max(box.height, 1);
        const base = 1 + feel.grow / Math.max(width, height);
        const aspect = width / height;
        const dx = (event.clientX - pointer.startX) / aspect;
        const dy = event.clientY - pointer.startY;
        const len = Math.hypot(dx, dy);

        if (!len || !stretch) {
          tuneSprings(base, base, 0, 0, feel.press);
        } else {
          const nx = dx / len;
          const ny = dy / len;
          const rubber = 1 - 1 / (1 + len / height / (5 * aspect));
          const stretchFactor = 1 + (5.5 / height) * rubber * Math.abs(Math.abs(nx) - Math.abs(ny));
          const horizontal = Math.abs(nx) > Math.abs(ny);
          tuneSprings(
            base * (horizontal ? stretchFactor : 1 / stretchFactor),
            base * (horizontal ? 1 / stretchFactor : stretchFactor),
            nx * 6 * rubber,
            ny * 6 * rubber,
            feel.press
          );
        }
      }

      emit();
      ensureLoop();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (pointer && event.pointerId === pointer.id) {
        trackPointer(event);
      }
    };

    const endPointer = (event?: PointerEvent) => {
      if (event && event.pointerId !== pointer?.id) return;
      const feel = pointer?.feel ?? pointerFeel;
      pointer = null;
      delete el.dataset.pressed;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endPointer);
      window.removeEventListener('pointercancel', endPointer);
      state.pressed = false;
      tuneSprings(1, 1, 0, 0, feel.release);
      emit();
      ensureLoop();
    };

    const liftKey = () => {
      if (!keyState) return;
      clearTimeout(keyState.timer);
      keyState = null;
      window.removeEventListener('keyup', onKeyUp);
      if (pointer) return;
      delete el.dataset.pressed;
      state.pressed = false;
      tuneSprings(1, 1, 0, 0, pointerFeel.release);
      emit();
      ensureLoop();
    };

    const onKeyUp = (event?: KeyboardEvent) => {
      if (!keyState || (event && event.key !== keyState.key)) return;
      clearTimeout(keyState.timer);
      keyState.timer = window.setTimeout(
        liftKey,
        Math.max(0, KEY_HELD_MS - (performance.now() - keyState.since))
      );
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || pointer) return;
      const targetEl = event.target as HTMLElement | null;
      const btn = targetEl?.closest('button');
      if (btn && (btn.disabled || btn.getAttribute('aria-disabled') === 'true')) return;

      liftKey();
      pointer = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        box: el.getBoundingClientRect(),
        feel: event.pointerType === 'mouse' ? pointerFeel : touchFeel,
      };
      el.dataset.pressed = '';
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', endPointer);
      window.addEventListener('pointercancel', endPointer);
      trackPointer(event);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || keyState || pointer || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const at = (event.target as Element | null)?.closest<HTMLElement>("button, [role='button']");
      if (!at || !el.contains(at) || at.matches(":disabled, [aria-disabled='true']")) return;

      const box = el.getBoundingClientRect();
      const mid = at.getBoundingClientRect();
      const u = clamp((mid.left + mid.width * 0.5 - box.left) / Math.max(box.width, 1), 0, 1);
      const v = clamp((mid.top + mid.height * 0.5 - box.top) / Math.max(box.height, 1), 0, 1);
      el.style.setProperty('--lg-x', `${(u * 100).toFixed(1)}%`);
      el.style.setProperty('--lg-y', `${(v * 100).toFixed(1)}%`);
      el.dataset.pressed = '';

      state.pressed = true;
      state.pointerX = u;
      state.pointerY = v;

      if (!isReducedMotion()) {
        const grown = 1 + pointerFeel.grow / Math.max(box.width, box.height, 1);
        tuneSprings(grown, grown, 0, 0, pointerFeel.press);
      }

      keyState = { key: event.key, since: performance.now(), timer: 0 };
      window.addEventListener('keyup', onKeyUp);
      emit();
      ensureLoop();
    };

    const onBlur = () => {
      endPointer();
      liftKey();
    };

    const onFocusOut = () => {
      onKeyUp();
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('focusout', onFocusOut);
    window.addEventListener('blur', onBlur);

    return () => {
      stopRaf();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endPointer);
      window.removeEventListener('pointercancel', endPointer);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      if (keyState) clearTimeout(keyState.timer);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('focusout', onFocusOut);
      delete el.dataset.pressed;
      el.style.removeProperty('scale');
      el.style.removeProperty('translate');
      onStateChangeRef.current?.({
        pressed: false,
        pointerX: -1,
        pointerY: -1,
        pressAmt: 0,
      });
    };
  }, [ref, active, growPx, stretch]);
}
