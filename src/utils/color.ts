export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeHex(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return (
      '#' +
      clean[0] + clean[0] +
      clean[1] + clean[1] +
      clean[2] + clean[2]
    ).toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return '#' + clean.toLowerCase();
  }
  return '#ffffff';
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex);
  const n = parseInt(norm.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [r / 255, g / 255, b / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toH = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

export function lerpHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(
    r1 + (r2 - r1) * t,
    g1 + (g2 - g1) * t,
    b1 + (b2 - b1) * t
  );
}

export function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 100) / 100;
  const ll = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === rf) h = ((gf - bf) / d + (gf < bf ? 6 : 0)) * 60;
    else if (max === gf) h = ((bf - rf) / d + 2) * 60;
    else h = ((rf - gf) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * Derives the subtle luminous gradient accent for the active slider track,
 * dynamically harmonizing with the current Halo & Line colors just like the video.
 */
export function getSliderTrackGradient(haloColor: string, lineColor: string): {
  start: string;
  end: string;
} {
  const [hr, hg, hb] = hexToRgb(haloColor);
  const [lr, lg, lb] = hexToRgb(lineColor);
  // Subtle dark-tinted start fading to bright luminous line/halo tint at thumb
  const sr = Math.round(hr * 0.32 + lr * 0.22 + 30);
  const sg = Math.round(hg * 0.32 + lg * 0.22 + 34);
  const sb = Math.round(hb * 0.32 + lb * 0.22 + 40);

  const er = Math.round(hr * 0.22 + lr * 0.78);
  const eg = Math.round(hg * 0.22 + lg * 0.78);
  const eb = Math.round(hb * 0.22 + lb * 0.78);

  return {
    start: rgbToHex(sr, sg, sb),
    end: rgbToHex(er, eg, eb),
  };
}

/**
 * Generates a cohesive dark-mode Rim Light palette for Shuffle.
 */
export function generateHarmoniousPalette(): {
  top: string;
  bottom: string;
  haloColor: string;
  lineColor: string;
} {
  const baseHue = Math.floor(Math.random() * 360);
  const analogShift = (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 45);
  const bgHue = (baseHue + analogShift + 360) % 360;

  return {
    top: hslToHex(bgHue, 55 + Math.random() * 25, 4 + Math.random() * 4),
    bottom: hslToHex(bgHue, 58 + Math.random() * 25, 16 + Math.random() * 14),
    haloColor: hslToHex(baseHue, 78 + Math.random() * 18, 52 + Math.random() * 10),
    lineColor: hslToHex(baseHue, 70 + Math.random() * 25, 92 + Math.random() * 6),
  };
}
