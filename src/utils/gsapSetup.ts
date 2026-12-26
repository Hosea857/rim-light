import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { CustomEase } from 'gsap/CustomEase';
import { Flip } from 'gsap/Flip';

gsap.registerPlugin(useGSAP, Flip, CustomEase);

/** Smooth iOS 26 floating panel settle curve with gentle liquid overshoot */
export const LIQUID_PANEL_EASE = CustomEase.create(
  'liquid-panel',
  'M0,0 C0.18,0.88 0.24,1.032 0.58,1.01 0.78,0.997 0.88,1 1,1'
);

/** Crisp tactile capsule/indicator snap curve */
export const LIQUID_SNAP_EASE = CustomEase.create(
  'liquid-snap',
  'M0,0 C0.2,1.06 0.34,1.025 0.62,1.008 0.78,0.998 0.88,1 1,1'
);

export { gsap, useGSAP, Flip, CustomEase };
