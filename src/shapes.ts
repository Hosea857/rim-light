import { ShapeId, Vec2 } from './types';

export const CONTOUR_SAMPLES = 96;

const STAGE_CONTOUR_CACHE_MAX = 24;
const stageContourCache = new Map<string, Vec2[]>();

/**
 * Generates a closed rounded polygon from clockwise vertices directly in stage `(width, height)` space.
 * Corners are replaced by true isotropic circular fillets of radius `cornerRadius`.
 */
function buildRoundedPolygon(vertices: Vec2[], cornerRadius: number, subSteps = 20): Vec2[] {
  const n = vertices.length;
  const pts: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const prev = vertices[(i - 1 + n) % n];
    const curr = vertices[i];
    const next = vertices[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-6 || len2 < 1e-6) {
      pts.push({ x: curr.x, y: curr.y });
      continue;
    }

    const u1x = v1x / len1;
    const u1y = v1y / len1;
    const u2x = v2x / len2;
    const u2y = v2y / len2;

    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y));
    const halfAngle = Math.acos(dot) * 0.5;
    const tanHalf = Math.tan(halfAngle);

    // Clamp fillet tangent length so adjacent corners never overlap
    const maxDist = Math.min(len1, len2) * 0.48;
    const dist = Math.min(maxDist, cornerRadius / Math.max(tanHalf, 0.001));
    const r = dist * tanHalf;

    // Tangent entry & exit points
    const p1x = curr.x + u1x * dist;
    const p1y = curr.y + u1y * dist;
    const p2x = curr.x + u2x * dist;
    const p2y = curr.y + u2y * dist;

    // Bisector from vertex toward fillet circle center
    const bx = u1x + u2x;
    const by = u1y + u2y;
    const bLen = Math.hypot(bx, by) || 1;
    const sinHalf = Math.sin(halfAngle) || 0.001;
    const centerDist = r / sinHalf;
    const cx = curr.x + (bx / bLen) * centerDist;
    const cy = curr.y + (by / bLen) * centerDist;

    const a1 = Math.atan2(p1y - cy, p1x - cx);
    const a2 = Math.atan2(p2y - cy, p2x - cx);

    let diff = a2 - a1;
    while (diff < -Math.PI) diff += Math.PI * 2;
    while (diff > Math.PI) diff -= Math.PI * 2;

    for (let s = 0; s <= subSteps; s++) {
      const t = s / subSteps;
      const a = a1 + diff * t;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  }

  return pts;
}

/**
 * Resamples a closed polyline into `count` uniform arc-length vertices,
 * ordered clockwise in y-down screen space and rotated so index 0 aligns closest to 12 o'clock (0, -y).
 */
function resampleUniformClockwise(raw: Vec2[], count: number): Vec2[] {
  const m = raw.length;
  let area = 0;
  for (let i = 0; i < m; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % m];
    area += a.x * b.y - b.x * a.y;
  }
  const ordered = area >= 0 ? raw : [...raw].reverse();

  const cumLen = new Float64Array(m + 1);
  let total = 0;
  for (let i = 0; i < m; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % m];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cumLen[i + 1] = total;
  }

  const sampled: Vec2[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total;
    while (seg < m - 1 && cumLen[seg + 1] < target) {
      seg++;
    }
    const segLen = cumLen[seg + 1] - cumLen[seg];
    const frac = segLen > 1e-9 ? (target - cumLen[seg]) / segLen : 0;
    const a = ordered[seg];
    const b = ordered[(seg + 1) % m];
    sampled.push({
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
    });
  }

  // Rotate starting index so vertex 0 aligns closest to 12 o'clock (0, -y)
  let bestIdx = 0;
  let bestScore = Infinity;
  for (let i = 0; i < count; i++) {
    const p = sampled[i];
    const ang = Math.abs(Math.atan2(p.x, -p.y));
    if (ang < bestScore) {
      bestScore = ang;
      bestIdx = i;
    }
  }

  const aligned: Vec2[] = new Array(count);
  for (let i = 0; i < count; i++) {
    aligned[i] = sampled[(bestIdx + i) % count];
  }
  return aligned;
}

function regularPolygonVertices(sides: number, radius: number, startAngleDeg = 0, yOffset = 0): Vec2[] {
  const verts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const rad = ((startAngleDeg + (i * 360) / sides) * Math.PI) / 180;
    verts.push({
      x: Math.sin(rad) * radius,
      y: -Math.cos(rad) * radius + yOffset,
    });
  }
  return verts;
}

// Normalized base vertices for polygonal & organic shapes (scaled into stage space before filleting)
const TRIANGLE_BASE: Vec2[] = [
  { x: 0, y: -0.51 },
  { x: 0.51, y: 0.43 },
  { x: -0.51, y: 0.43 },
];

const DIAMOND_BASE: Vec2[] = [
  { x: 0, y: -0.52 },
  { x: 0.52, y: 0 },
  { x: 0, y: 0.52 },
  { x: -0.52, y: 0 },
];

const HEXAGON_BASE: Vec2[] = regularPolygonVertices(6, 0.52, 0, 0);
const PENTAGON_BASE: Vec2[] = regularPolygonVertices(5, 0.525, 0, 0.035);

const BLOB_NORM_POINTS: Vec2[] = (() => {
  const pts: Vec2[] = [];
  for (let i = 0; i < 256; i++) {
    const theta = (i / 256) * Math.PI * 2;
    const r =
      0.46 +
      0.044 * Math.cos(2 * theta - 2.35) +
      0.038 * Math.cos(3 * theta - 0.65) +
      0.024 * Math.cos(theta - 2.25);
    pts.push({
      x: Math.sin(theta) * r,
      y: -Math.cos(theta) * r,
    });
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const scale = 1 / Math.max(maxX - minX, maxY - minY);
  return pts.map((p) => ({ x: (p.x - cx) * scale, y: (p.y - cy) * scale }));
})();

function scaleVerts(verts: Vec2[], width: number, height: number): Vec2[] {
  return verts.map((v) => ({ x: v.x * width, y: v.y * height }));
}

function createStageShapeContour(shape: ShapeId, width: number, height: number): Vec2[] {
  const w = Math.max(width, 2);
  const h = Math.max(height, 2);
  const minDim = Math.min(w, h);

  switch (shape) {
    case 'circle': {
      const halfW = w * 0.5;
      const halfH = h * 0.5;
      const pts: Vec2[] = new Array(256);
      for (let i = 0; i < 256; i++) {
        const a = (i / 256) * Math.PI * 2;
        pts[i] = { x: Math.sin(a) * halfW, y: -Math.cos(a) * halfH };
      }
      return resampleUniformClockwise(pts, CONTOUR_SAMPLES);
    }

    case 'roundedSquare': {
      // True isotropic Apple G2-continuous Superellipse Squircle corners (e = 2.8)
      const halfW = Math.max(w * 0.5, 1);
      const halfH = Math.max(h * 0.5, 1);
      const r = Math.min(minDim * 0.24, Math.min(halfW, halfH) * 0.96);
      const ix = halfW - r;
      const iy = halfH - r;
      const e = 2.8;
      const pExp = 2 / e;
      const steps = 24;
      const pts: Vec2[] = [];

      // Top-Right corner: (ix, -halfH) -> (halfW, -iy)
      for (let s = 0; s <= steps; s++) {
        const a = (s / steps) * (Math.PI * 0.5);
        const u = Math.pow(Math.max(0, Math.sin(a)), pExp);
        const v = Math.pow(Math.max(0, Math.cos(a)), pExp);
        pts.push({ x: ix + r * u, y: -iy - r * v });
      }
      // Bottom-Right corner: (halfW, iy) -> (ix, halfH)
      for (let s = 0; s <= steps; s++) {
        const a = (s / steps) * (Math.PI * 0.5);
        const u = Math.pow(Math.max(0, Math.cos(a)), pExp);
        const v = Math.pow(Math.max(0, Math.sin(a)), pExp);
        pts.push({ x: ix + r * u, y: iy + r * v });
      }
      // Bottom-Left corner: (-ix, halfH) -> (-halfW, iy)
      for (let s = 0; s <= steps; s++) {
        const a = (s / steps) * (Math.PI * 0.5);
        const u = Math.pow(Math.max(0, Math.sin(a)), pExp);
        const v = Math.pow(Math.max(0, Math.cos(a)), pExp);
        pts.push({ x: -ix - r * u, y: iy + r * v });
      }
      // Top-Left corner: (-halfW, -iy) -> (-ix, -halfH)
      for (let s = 0; s <= steps; s++) {
        const a = (s / steps) * (Math.PI * 0.5);
        const u = Math.pow(Math.max(0, Math.cos(a)), pExp);
        const v = Math.pow(Math.max(0, Math.sin(a)), pExp);
        pts.push({ x: -ix - r * u, y: -iy - r * v });
      }

      return resampleUniformClockwise(pts, CONTOUR_SAMPLES);
    }

    case 'pill': {
      // Exact stadium / semicircle capsule preserving Crimson Pill (720x620) proportion
      const halfW = Math.max(w * 0.5, 1);
      const halfH = Math.max(h * 0.26, 1);
      const r = Math.min(halfW, halfH);
      const steps = 32;
      const pts: Vec2[] = [];

      if (halfW >= halfH) {
        const cx = halfW - r;
        // Right semicircle: top (-PI/2) -> bottom (+PI/2)
        for (let s = 0; s <= steps; s++) {
          const a = -Math.PI * 0.5 + (s / steps) * Math.PI;
          pts.push({ x: cx + Math.cos(a) * r, y: Math.sin(a) * r });
        }
        // Left semicircle: bottom (+PI/2) -> top (+3PI/2)
        for (let s = 0; s <= steps; s++) {
          const a = Math.PI * 0.5 + (s / steps) * Math.PI;
          pts.push({ x: -cx + Math.cos(a) * r, y: Math.sin(a) * r });
        }
      } else {
        const cy = halfH - r;
        // Top semicircle: left (PI) -> right (2PI)
        for (let s = 0; s <= steps; s++) {
          const a = Math.PI + (s / steps) * Math.PI;
          pts.push({ x: Math.cos(a) * r, y: -cy + Math.sin(a) * r });
        }
        // Bottom semicircle: right (0) -> left (PI)
        for (let s = 0; s <= steps; s++) {
          const a = (s / steps) * Math.PI;
          pts.push({ x: Math.cos(a) * r, y: cy + Math.sin(a) * r });
        }
      }

      return resampleUniformClockwise(pts, CONTOUR_SAMPLES);
    }

    case 'triangle': {
      const scaled = scaleVerts(TRIANGLE_BASE, w, h);
      return resampleUniformClockwise(buildRoundedPolygon(scaled, 0.135 * minDim, 20), CONTOUR_SAMPLES);
    }

    case 'diamond': {
      const scaled = scaleVerts(DIAMOND_BASE, w, h);
      return resampleUniformClockwise(buildRoundedPolygon(scaled, 0.13 * minDim, 20), CONTOUR_SAMPLES);
    }

    case 'hexagon': {
      const scaled = scaleVerts(HEXAGON_BASE, w, h);
      return resampleUniformClockwise(buildRoundedPolygon(scaled, 0.095 * minDim, 20), CONTOUR_SAMPLES);
    }

    case 'pentagon': {
      const scaled = scaleVerts(PENTAGON_BASE, w, h);
      return resampleUniformClockwise(buildRoundedPolygon(scaled, 0.095 * minDim, 20), CONTOUR_SAMPLES);
    }

    case 'blob': {
      const scaled = scaleVerts(BLOB_NORM_POINTS, w, h);
      return resampleUniformClockwise(scaled, CONTOUR_SAMPLES);
    }
  }
}

/**
 * Generates (and LRU-caches) a uniformly arc-length-sampled stage-space contour directly
 * at `(width, height)` so corners remain 100% isotropic at every aspect ratio.
 */
export function getStageContour(shape: ShapeId, width: number, height: number): Vec2[] {
  const qw = Math.round(width * 2);
  const qh = Math.round(height * 2);
  const key = `${shape}|${qw}|${qh}`;
  const cached = stageContourCache.get(key);
  if (cached) {
    // Refresh LRU recency
    stageContourCache.delete(key);
    stageContourCache.set(key, cached);
    return cached;
  }

  const built = createStageShapeContour(shape, qw * 0.5, qh * 0.5);
  if (stageContourCache.size >= STAGE_CONTOUR_CACHE_MAX) {
    const oldest = stageContourCache.keys().next().value;
    if (oldest !== undefined) stageContourCache.delete(oldest);
  }
  stageContourCache.set(key, built);
  return built;
}

/**
 * Builds transformed stage-space contour vertices (optionally morphed between two shapes)
 * into virtual 1200px-height stage coordinates.
 */
export function buildTransformedContour(
  fromShape: ShapeId,
  toShape: ShapeId,
  morphT: number,
  width: number,
  height: number,
  tiltDeg: number,
  centerX: number,
  centerY: number,
  out: Float32Array
): void {
  const rad = (tiltDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  if (fromShape === toShape || morphT >= 1 - 1e-5) {
    const c = getStageContour(toShape, width, height);
    for (let i = 0; i < CONTOUR_SAMPLES; i++) {
      const sx = c[i].x;
      const sy = c[i].y;
      out[i * 2] = centerX + (sx * cosA - sy * sinA);
      out[i * 2 + 1] = centerY + (sx * sinA + sy * cosA);
    }
    return;
  }

  if (morphT <= 1e-5) {
    const c = getStageContour(fromShape, width, height);
    for (let i = 0; i < CONTOUR_SAMPLES; i++) {
      const sx = c[i].x;
      const sy = c[i].y;
      out[i * 2] = centerX + (sx * cosA - sy * sinA);
      out[i * 2 + 1] = centerY + (sx * sinA + sy * cosA);
    }
    return;
  }

  const cA = getStageContour(fromShape, width, height);
  const cB = getStageContour(toShape, width, height);

  for (let i = 0; i < CONTOUR_SAMPLES; i++) {
    const sx = cA[i].x + (cB[i].x - cA[i].x) * morphT;
    const sy = cA[i].y + (cB[i].y - cA[i].y) * morphT;
    out[i * 2] = centerX + (sx * cosA - sy * sinA);
    out[i * 2 + 1] = centerY + (sx * sinA + sy * cosA);
  }
}

/**
 * Finds the exact intersection of a ray starting at `(centerX, centerY)`
 * along `angleDeg` (0° = 12 o'clock, clockwise) with the transformed contour.
 * Used to pin the orbital drag handle accurately onto the rim of any shape.
 */
export function findContourPointAtAngle(
  contourXY: Float32Array,
  centerX: number,
  centerY: number,
  angleDeg: number
): Vec2 {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);

  let bestT = Infinity;

  for (let i = 0; i < CONTOUR_SAMPLES; i++) {
    const j = (i + 1) % CONTOUR_SAMPLES;
    const ax = contourXY[i * 2] - centerX;
    const ay = contourXY[i * 2 + 1] - centerY;
    const bx = contourXY[j * 2] - centerX;
    const by = contourXY[j * 2 + 1] - centerY;

    const sx = bx - ax;
    const sy = by - ay;

    // Solve t * (dx, dy) = (ax, ay) + u * (sx, sy), t >= 0, u in [0, 1]
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-8) continue;

    const t = (ax * sy - ay * sx) / denom;
    const u = (ax * dy - ay * dx) / denom;

    if (t > 0 && u >= -1e-4 && u <= 1 + 1e-4) {
      if (t < bestT) bestT = t;
    }
  }

  if (!Number.isFinite(bestT)) {
    bestT = 260;
  }

  return {
    x: centerX + dx * bestT,
    y: centerY + dy * bestT,
  };
}
