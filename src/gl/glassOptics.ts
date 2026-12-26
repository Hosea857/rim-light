/**
 * Self-contained WebGL2 Optical Glass Shader Library (zero external dependencies).
 *
 * Optical Liquid Glass primitives (rounded-rect/superellipse SDF, curved bevel refraction,
 * 9-tap Gaussian mipmap filter, 7-tap RGB dispersion weights, anti-banding adaptive LOD,
 * and Apple iOS 26.1 diagonal key+fill rim speculars) adapted from 0kzh/glisse
 * (https://github.com/0kzh/glisse) — src/internal/optics.ts & refraction.ts.
 * Copyright (c) 2026 Kelvin Zhang — MIT License (see THIRD_PARTY_LICENSES.md).
 *
 * Sub-pixel antialiased smoothFract (fwidth) and aspect-correct coordinate rotation adapted from
 * paper-design/shaders (https://github.com/paper-design/shaders) — Apache License 2.0
 * (see THIRD_PARTY_LICENSES.md).
 *
 * Two-stage optical architecture:
 * 1. `GLASS_OPTICS_GLSL` (Pass 3): True 3D Double-Interface Snell's Law Reeded Glass Engine
 *    (`Round | Fluted | Bevel`) sampling the 5-level 17-tap Separable Gaussian Blur Pyramid.
 * 2. `UI_LIQUID_GLASS_GLSL` (Pass 4): True Post-Artwork Apple iOS 26 Liquid Glass UI Engine
 *    sampling mipmapped `uArtworkTex` (complete Rim Light + Reeded Glass + Grain) across
 *    4 calibrated optical variants (`panel`, `clear`, `lens`, `droplet`) up to 8 GPU slots.
 */

const GLISSE_SDF_GLSL = `
// Normal of superellipse corner curve x^e + y^e = 1
vec2 glisseFacing(vec2 at, float e) {
  vec2 safeAt = max(at, vec2(1e-6));
  float most = max(max(safeAt.x, safeAt.y), 1e-6);
  vec2 p = pow(max(safeAt / most, vec2(1e-6)), vec2(max(e - 1.0, 1e-6)));
  return p / max(length(p), 1e-6);
}

// Radial projection onto x^e + y^e = 1
vec2 glisseOnto(vec2 at, float e) {
  vec2 safeAt = max(at, vec2(1e-6));
  float most = max(max(safeAt.x, safeAt.y), 1e-6);
  float eSafe = max(e, 1e-6);
  vec2 ratio = max(safeAt / most, vec2(1e-6));
  float sum = max(pow(ratio.x, eSafe) + pow(ratio.y, eSafe), 1e-6);
  float denom = max(most * pow(sum, 1.0 / eSafe), 1e-6);
  return safeAt / denom;
}

// Signed distance outside a rounded/superellipse box corner
float glisseOutside(vec2 corner, float r, float e) {
  if (abs(e - 2.0) < 1e-4 || r <= 1e-4 || corner.x <= 0.0 || corner.y <= 0.0) {
    return length(max(corner, vec2(0.0))) + min(max(corner.x, corner.y), 0.0) - r;
  }
  vec2 at = corner / max(r, 1e-6);
  vec2 near = glisseOnto(at, e);
  for (int i = 0; i < 6; i++) {
    vec2 along = glisseFacing(near, e).yx * vec2(-1.0, 1.0);
    near = glisseOnto(max(near + along * dot(at - near, along), vec2(1e-6)), e);
  }
  return sign(dot(at - near, glisseFacing(near, e))) * distance(at, near) * r;
}

vec3 adjustSaturationSrgb(vec3 c, float sat) {
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(grey), c, sat), 0.0, 1.0);
}
`;

export const GLASS_OPTICS_GLSL = `
vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 linearToSrgb(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}

// Strict 1:1 identity for linear values <= 1.0 (bit-exact calibrated Rim Light);
// pure hue-preserving luminance cap above 1.0 (zero white washout on bright specular peaks).
vec3 tonemapToeNeutral(vec3 lin) {
  vec3 safeLin = max(lin, vec3(0.0));
  float maxC = max(max(safeLin.r, safeLin.g), safeLin.b);
  if (maxC <= 1.0) return safeLin;
  return safeLin / maxC;
}

vec3 hdrToSrgb(vec3 lin) {
  return linearToSrgb(clamp(tonemapToeNeutral(lin), 0.0, 1.0));
}

${GLISSE_SDF_GLSL}

// Sub-pixel antialiased fract using fwidth() (adapted from paper-design/shaders, Apache-2.0)
float smoothFract(float x, float fw) {
  float f = fract(x);
  float w = max(fw, 1e-5);
  float edge = abs(f - 0.5) - 0.5;
  float band = smoothstep(-w, w, edge);
  return mix(f, 1.0 - f, band);
}

// 5-Level Separable Gaussian Linear HDR Blur Pyramid sampler (y-down screen UVs)
vec3 sampleHdrLevel(vec2 uv, int lvl) {
  if (lvl <= 0) return texture(uLevel0, uv).rgb;
  if (lvl == 1) return texture(uLevel1, uv).rgb;
  if (lvl == 2) return texture(uLevel2, uv).rgb;
  if (lvl == 3) return texture(uLevel3, uv).rgb;
  return texture(uLevel4, uv).rgb;
}

vec3 sampleHdrPyramid(vec2 uvDown, float level) {
  vec2 uv = vec2(clamp(uvDown.x, 0.0005, 0.9995), 1.0 - clamp(uvDown.y, 0.0005, 0.9995));
  float c = clamp(level, 0.0, 4.0);
  int i0 = int(floor(c));
  float f = fract(c);
  vec3 c0 = sampleHdrLevel(uv, i0);
  if (f < 0.001 || i0 >= 4) return c0;
  vec3 c1 = sampleHdrLevel(uv, i0 + 1);
  return mix(c0, c1, f);
}

// Noise-free silky HDR sample with subtle along-reed vertical column diffusion at medium-high frost
vec3 sampleSilkyHdr(
  vec2 posPx,
  vec2 invRes,
  float blurLvl,
  vec2 alongAxis,
  float frostAmt,
  float safeDpr
) {
  vec3 center = sampleHdrPyramid(posPx * invRes, blurLvl);
  if (frostAmt <= 0.25) {
    return center;
  }
  float streakMix = smoothstep(0.25, 0.95, frostAmt);
  vec2 stepAlong = alongAxis * (frostAmt * 18.0 * safeDpr);
  vec3 up = sampleHdrPyramid((posPx - stepAlong) * invRes, blurLvl);
  vec3 dn = sampleHdrPyramid((posPx + stepAlong) * invRes, blurLvl);
  vec3 streak = up * 0.22 + center * 0.56 + dn * 0.22;
  return mix(center, streak, streakMix);
}

vec3 adjustSaturationLinear(vec3 lin, float sat) {
  float luma = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  return max(mix(vec3(luma), lin, sat), vec3(0.0));
}

/**
 * True Double-Interface 3D Snell Ray Trace through a solid architectural glass slab:
 * - Interface 1 (Air -> Glass, eta1 = 1/nGlass): refracts across fluted/round/bevel front face
 *   and propagates through physical slab thickness (T + hSurf * 0.45 * T)
 * - Interface 2 (Flat Back Face Glass -> Air, eta2 = nGlass): exits across physical air-gap D
 *   with smooth physical Total Internal Reflection (TIR) detection near the critical angle.
 */
vec2 traceReededRay(
  vec3 N1,
  float nGlass,
  float hSurf,
  float slabThickPx,
  float airGapPx,
  out float outPathRatio,
  out float outTir
) {
  vec3 I = vec3(0.0, 0.0, -1.0);
  float nSafe = max(nGlass, 1.01);
  vec3 T1 = refract(I, N1, 1.0 / nSafe);
  float negT1z = max(-T1.z, 0.14);
  float t1Len = (slabThickPx + hSurf * slabThickPx * 0.45) / negT1z;
  vec2 shift1 = T1.xy * t1Len;
  outPathRatio = 1.0 / max(-T1.z, 0.25);

  float t1xyLen = length(T1.xy);
  float sinRatio = t1xyLen * nSafe;
  outTir = smoothstep(0.90, 1.04, sinRatio);

  vec3 T2;
  if (sinRatio > 0.98) {
    float clampedSin = min(sinRatio, 0.982);
    float k2 = max(0.035, 1.0 - clampedSin * clampedSin);
    vec2 dirXY = t1xyLen > 1e-6 ? (T1.xy / t1xyLen) : vec2(0.0);
    T2 = vec3(dirXY * clampedSin, -sqrt(k2));
  } else {
    T2 = refract(T1, vec3(0.0, 0.0, 1.0), nSafe);
  }
  vec2 shift2 = T2.xy * (airGapPx / max(-T2.z, 0.22));
  return shift1 + shift2;
}

/**
 * Cinema-Grade 3D Double-Interface Linear HDR Reeded Glass Curtain Engine.
 * - glassMode == 1 (Round): Convex half-round Moru lens array
 * - glassMode == 2 (Fluted): Concave architectural scallop glass
 * - glassMode == 3 (Bevel): Faceted V-prism crystal glass
 * Zero UV-noise speckles, zero box-mipmap blocks, pure 5-level HDR Gaussian optics.
 */
vec3 evaluateReededGlass(
  vec3 baseGrained,
  vec2 uv,
  vec2 resPx,
  float dpr,
  int glassMode,
  vec4 glassOptics,      // x=ribs(8..80), y=relief(0..1), z=depth(0..1), w=frost(0..1)
  vec4 glassPrism,       // x=dispersion(0..1), y=angleRad(0..PI), z=radiusPx, w=bevel(0..1)
  vec4 glassRegion,      // xy=widthFrac,heightFrac, zw=xFrac,yFrac
  float prismAmt,
  vec2 radialDir,
  float radialDist,
  vec2 lightDir,
  vec3 haloColor,
  vec3 lineColor,
  float chargeBoost,
  out float outGlassMask
) {
  vec2 px = uv * resPx;
  float safeDpr = max(dpr, 1.0);
  vec2 invRes = 1.0 / max(resPx, vec2(1.0));

  float ribs = clamp(glassOptics.x, 8.0, 80.0);
  float reliefAmt = clamp(glassOptics.y, 0.0, 1.0);
  float depthAmt = clamp(glassOptics.z, 0.0, 1.0);
  float frostAmt = clamp(glassOptics.w, 0.0, 1.0);

  float dispersionAmt = clamp(glassPrism.x, 0.0, 1.0);
  float angleRad = glassPrism.y;
  float radiusPx = glassPrism.z;
  float bevelAmt = clamp(glassPrism.w, 0.0, 1.0);

  // Compute rotated rib coordinate & screen-space derivative BEFORE any early-out
  // so fwidth() stays 100% uniform across 2x2 pixel quads right up to the curtain boundary!
  float aspect = resPx.x / max(resPx.y, 1.0);
  vec2 pCentered = uv - 0.5;
  pCentered.x *= aspect;
  float cA = cos(-angleRad);
  float sA = sin(-angleRad);
  vec2 pRot = vec2(cA * pCentered.x - sA * pCentered.y, sA * pCentered.x + cA * pCentered.y);
  float coord = (pRot.x / max(aspect, 1e-4) + 0.5) * ribs;
  float fwCoord = fwidth(coord);

  // 1. Curtain SDF, floating drop shadow & exposed-edge visibility
  vec2 curtainCenterPx = (vec2(0.5) + glassRegion.zw) * resPx;
  vec2 curtainSizePx = max(glassRegion.xy * resPx, vec2(16.0));
  vec2 curtainHalfPx = curtainSizePx * 0.5;
  float minCurtainHalf = min(curtainHalfPx.x, curtainHalfPx.y);
  float curtainR = min(max(radiusPx, 0.0), minCurtainHalf);

  vec2 curtainFrom = px - curtainCenterPx;
  float curtainEdge = glisseOutside(abs(curtainFrom) - curtainHalfPx + curtainR, curtainR, 2.0);
  float mask = clamp(0.5 - curtainEdge, 0.0, 1.0);
  outGlassMask = mask;

  float edgeCss = max(curtainEdge, 0.0) / safeDpr;
  float shadow = exp(-edgeCss * 0.034) * 0.28;
  vec3 bgShaded = baseGrained * (1.0 - shadow);
  if (mask <= 0.0005) {
    return bgShaded;
  }

  // Exposed curtain bevel geometry (0kzh/glisse thick curved glass lip)
  float edgeBevelPx = clamp(minCurtainHalf * 0.30, 24.0 * safeDpr, 54.0 * safeDpr) * (0.25 + 0.75 * bevelAmt);
  float turn = min(max(curtainR, edgeBevelPx), minCurtainHalf);
  vec2 round_ = abs(curtainFrom) - curtainHalfPx + turn;
  vec2 sgn = vec2(curtainFrom.x >= 0.0 ? 1.0 : -1.0, curtainFrom.y >= 0.0 ? 1.0 : -1.0);
  vec2 curtainOut;
  if (round_.x > 0.0 && round_.y > 0.0) {
    curtainOut = sgn * (round_ / max(length(round_), 1e-6));
  } else {
    curtainOut = (round_.x > round_.y) ? vec2(sgn.x, 0.0) : vec2(0.0, sgn.y);
  }

  float cLeft = curtainCenterPx.x - curtainHalfPx.x;
  float cRight = curtainCenterPx.x + curtainHalfPx.x;
  float cTop = curtainCenterPx.y - curtainHalfPx.y;
  float cBottom = curtainCenterPx.y + curtainHalfPx.y;
  float visL = smoothstep(0.5, 4.0 * safeDpr, cLeft);
  float visR = smoothstep(0.5, 4.0 * safeDpr, resPx.x - cRight);
  float visT = smoothstep(0.5, 4.0 * safeDpr, cTop);
  float visB = smoothstep(0.5, 4.0 * safeDpr, resPx.y - cBottom);
  vec2 sideVis = vec2(curtainOut.x < 0.0 ? visL : visR, curtainOut.y < 0.0 ? visT : visB);
  float cornerExposed = (curtainR > 1.0 && round_.x > 0.0 && round_.y > 0.0) ? 1.0 : 0.0;
  float edgeVis = clamp(max(dot(abs(curtainOut), sideVis), cornerExposed), 0.0, 1.0);

  vec2 curtainPullVec = vec2(0.0);
  vec2 curtainDispVec = vec2(0.0);
  if (edgeVis > 0.001 && -curtainEdge < edgeBevelPx) {
    float cx = clamp(-curtainEdge / max(edgeBevelPx, 1.0), 0.0, 1.0);
    float bevelCurve = (1.0 - sqrt(max(0.0, (2.0 - cx) * cx))) * edgeVis;
    curtainPullVec = curtainOut * (edgeBevelPx * 1.18 * (0.35 + 0.65 * bevelAmt) * bevelCurve);
    curtainDispVec = curtainOut * (edgeBevelPx * 0.64 * dispersionAmt * bevelAmt * bevelCurve);
  }

  float curtainZoom = 1.0 + 0.028 * bevelAmt * edgeVis;
  vec2 curtainBasePx = curtainCenterPx + curtainFrom / curtainZoom - curtainPullVec;

  // 2. Three exact analytical architectural cross-sections (Round / Fluted / Bevel)
  float uRib = smoothFract(coord, fwCoord);
  float s = uRib * 2.0 - 1.0;
  float absS = abs(s);

  vec2 ribAxis = vec2(cos(angleRad), sin(angleRad));
  vec2 alongAxis = vec2(-sin(angleRad), cos(angleRad));
  float reedWidthPx = resPx.x / max(ribs, 1.0);
  float H = 0.06 + reliefAmt * 1.25;

  float hSurf = 0.0;
  float slope = 0.0;
  float conv = 0.0;

  if (glassMode == 1) {
    // Round: Convex half-round Moru reeded glass
    float zCyl = sqrt(max(0.05, 1.0 - s * s * 0.92));
    hSurf = zCyl;
    slope = s / zCyl;
    conv = clamp(1.0 - absS * 0.75, 0.0, 1.0);
  } else if (glassMode == 2) {
    // Fluted: Concave architectural scallop glass
    float zFlu = sqrt(max(0.05, 1.0 - s * s * 0.90));
    hSurf = 1.0 - zFlu;
    slope = -s / zFlu;
    conv = smoothstep(0.35, 0.95, absS);
  } else {
    // Bevel: Faceted V-prism crystal glass with fwidth-safe filleted ridge
    float aaFillet = max(0.06, fwCoord * 2.2);
    float triArg = clamp(s / max(0.16, aaFillet), -8.0, 8.0);
    float triSlope = tanh(triArg) * (1.0 - smoothstep(0.86, 1.0, absS) * 0.65);
    hSurf = max(0.0, 1.0 - absS);
    slope = triSlope * 1.12;
    float dConv = absS / 0.22;
    conv = exp(-(dConv * dConv)) * 0.65;
  }

  vec3 N1 = normalize(vec3(slope * H, 0.0, 1.0));

  // 3. True Double-Interface 3D Snell Ray Trace driven by physical Depth (T + D)
  float slabThickPx = reedWidthPx * (0.45 + 0.85 * depthAmt + chargeBoost * 0.22);
  float airGapPx = reedWidthPx * (0.20 + 2.40 * depthAmt * depthAmt + chargeBoost * 0.40);
  vec2 prismSpreadVec = radialDir * (prismAmt * (0.0062 + radialDist * 0.0105) * resPx.x);

  float pathRatio0 = 1.0;
  float tir0 = 0.0;
  vec2 shift0 = traceReededRay(N1, 1.52, hSurf, slabThickPx, airGapPx, pathRatio0, tir0);

  // 4. Linear 5-Level Gaussian Pyramid Frost (sigma 0 -> 66px) + 0kzh/glisse 7-Tap Dispersion
  float frostLevel = pow(max(frostAmt, 1e-4), 0.95) * 3.85 * (0.76 + 0.34 * depthAmt);
  if (frostAmt <= 0.002) frostLevel = 0.0;
  float pathBlurScale = mix(0.90, 1.18, clamp(pathRatio0 - 1.0, 0.0, 1.0));

  float split = dispersionAmt * 0.62 * (1.0 + frostAmt * 0.55);
  // Note: traceReededRay returns shift0.x with opposite sign to N1.x;
  // negating shift0.x aligns both terms constructively AND matches Cauchy physics
  // (s0 red at +totalSpread bends less than s6 blue at -totalSpread, matching curtainDispVec).
  vec2 ribDisp = ribAxis * (
    -shift0.x * split +
    N1.x * reedWidthPx * (0.18 * dispersionAmt * (1.0 + frostAmt * 0.45))
  );
  vec2 totalSpread = ribDisp + curtainDispVec + prismSpreadVec;
  vec2 basePos = curtainBasePx + ribAxis * shift0.x;

  vec3 glassLin;
  float spreadSq = dot(totalSpread, totalSpread);
  if (spreadSq < 0.04) {
    float effLvl = clamp(frostLevel * pathBlurScale, 0.0, 4.0);
    glassLin = sampleSilkyHdr(basePos, invRes, effLvl, alongAxis, frostAmt, safeDpr);
  } else {
    float spreadLen = sqrt(max(spreadSq, 0.0));
    float effLvl = clamp(
      max(frostLevel * pathBlurScale, log2(max(spreadLen / 3.0, 1.0)) * 0.50),
      0.0,
      4.0
    );

    // Exact 0kzh/glisse 7-tap triangle RGB weights along totalSpread
    vec3 s0 = sampleSilkyHdr(basePos + totalSpread, invRes, effLvl, alongAxis, frostAmt, safeDpr);
    vec3 s1 = sampleSilkyHdr(basePos + totalSpread * 0.6667, invRes, effLvl, alongAxis, frostAmt, safeDpr);
    vec3 s2 = sampleSilkyHdr(basePos + totalSpread * 0.3333, invRes, effLvl, alongAxis, frostAmt, safeDpr);
    vec3 s3 = sampleSilkyHdr(basePos, invRes, effLvl, alongAxis, frostAmt, safeDpr);
    vec3 s4 = sampleSilkyHdr(basePos - totalSpread * 0.3333, invRes, effLvl, alongAxis, frostAmt, safeDpr);
    vec3 s5 = sampleSilkyHdr(basePos - totalSpread * 0.6667, invRes, effLvl, alongAxis, frostAmt, safeDpr);
    vec3 s6 = sampleSilkyHdr(basePos - totalSpread, invRes, effLvl, alongAxis, frostAmt, safeDpr);

    glassLin = vec3(
      (s0.r + s1.r * 0.6667 + s2.r * 0.3333) * 0.5,
      (s1.g * 0.3333 + s2.g * 0.6667 + s3.g + s4.g * 0.6667 + s5.g * 0.3333) / 3.0,
      (s4.b * 0.3333 + s5.b * 0.6667 + s6.b) * 0.5
    );
  }

  // 5. Beer-Lambert Ultra-Clear Glass Absorption + Caustic Energy Focus + Physical TIR Cusp
  vec3 beerLambert = exp(-vec3(0.042, 0.016, 0.010) * pathRatio0 * (0.20 + 0.80 * depthAmt));
  float causticBoost = 1.0 + 0.20 * reliefAmt * conv * (1.0 - frostAmt * 0.45);
  float tirAtten = 1.0 - tir0 * (0.28 * reliefAmt);
  glassLin *= beerLambert * causticBoost * tirAtten;
  glassLin = adjustSaturationLinear(glassLin * 1.05, mix(1.12, 1.46, dispersionAmt));

  // 6. Real Studio Fresnel Reflection + Frost-Coupled GGX Speculars (all in Linear HDR!)
  float omc = clamp(1.0 - clamp(N1.z, 0.0, 1.0), 0.0, 1.0);
  float omc2 = omc * omc;
  float fresnel = 0.04 + 0.96 * (omc2 * omc2 * omc);
  float lumaLin = dot(glassLin, vec3(0.2126, 0.7152, 0.0722));

  vec3 haloLin = srgbToLinear(haloColor);
  vec3 lineLin = srgbToLinear(lineColor);
  vec3 specTintLin = mix(vec3(0.90, 0.95, 1.0), mix(haloLin, lineLin, 0.62), 0.32);

  // Subtle studio softbox reflection gradient driven by Schlick Fresnel
  float softboxGrad = clamp(0.55 - (uv.x * 0.35 + uv.y * 0.55) * 0.55, 0.0, 1.0);
  vec3 envRefl = vec3(0.68, 0.78, 0.94) * (0.04 + 0.14 * softboxGrad * softboxGrad);
  glassLin += envRefl * fresnel * (0.35 + 0.65 * reliefAmt);

  // Dual studio + live Rim Light GGX speculars (sharp crystal ridges -> creamy satin cylinder glow)
  vec3 L1 = normalize(vec3(-0.56 + clamp(lightDir.x, -1.0, 1.0) * 0.34, -0.32, 0.76));
  vec3 L2 = normalize(vec3(0.58 - clamp(lightDir.x, -1.0, 1.0) * 0.20, 0.36, 0.72));
  vec3 H1 = normalize(L1 + vec3(0.0, 0.0, 1.0));
  vec3 H2 = normalize(L2 + vec3(0.0, 0.0, 1.0));

  float dNH1 = clamp(dot(N1, H1), 0.0, 1.0);
  float dNH2 = clamp(dot(N1, H2), 0.0, 1.0);
  float spec1 = dNH1 > 1e-4 ? pow(dNH1, mix(84.0, 7.0, frostAmt)) : 0.0;
  float sheen1 = dNH1 > 1e-4 ? pow(dNH1, mix(14.0, 3.2, frostAmt)) : 0.0;
  float spec2 = (dNH2 > 1e-4 ? pow(dNH2, mix(42.0, 6.0, frostAmt)) : 0.0) * 0.45;

  float lightCoupling = 0.032 + min(lumaLin, 2.2) * 0.24;
  glassLin +=
    specTintLin *
    (spec1 * lightCoupling + sheen1 * (0.016 + min(lumaLin, 2.0) * 0.08) + spec2 * (0.014 + min(lumaLin, 2.0) * 0.11)) *
    (0.25 + 0.75 * reliefAmt);

  // Physical TIR silver internal gleam along steep critical-angle flanks
  glassLin += vec3(0.88, 0.94, 1.0) * tir0 * fresnel * (0.04 + min(lumaLin, 2.0) * 0.16) * reliefAmt;

  // Exposed curtain edge: glowing internal edge-lit glass sidewall thickness in Linear HDR
  if (edgeVis > 0.001 && bevelAmt > 0.005) {
    float sideBand = clamp(1.0 + curtainEdge / max(7.0 * safeDpr, 1.0), 0.0, 1.0);
    float liveCatch = clamp(dot(curtainOut, lightDir), 0.0, 1.0);
    float oppCatch = clamp(dot(curtainOut, -lightDir), 0.0, 1.0) * 0.42;
    vec3 edgeLightLin = mix(haloLin, lineLin, 0.58);
    glassLin += edgeLightLin * (sideBand * sideBand) * (0.28 + liveCatch + oppCatch) * (0.24 * bevelAmt * edgeVis);
  }

  // Tone-map Linear HDR glass output -> perceptual sRGB
  vec3 glassCol = hdrToSrgb(glassLin);

  // Crisp Apple iOS 26 Key + Fill specular rim along exposed curtain border
  if (edgeVis > 0.001) {
    float lineW = max(1.65 * safeDpr, 1.0);
    float glowW = clamp(0.03 * min(curtainSizePx.x, curtainSizePx.y), 2.5 * safeDpr, 12.0 * safeDpr);
    float rimLine = clamp(1.0 + curtainEdge / lineW, 0.0, 1.0);
    float rimGlow = clamp(1.0 + curtainEdge / glowW, 0.0, 1.0);
    float keySpec = clamp(dot(curtainOut, vec2(-0.7071, -0.7071)), 0.0, 1.0);
    float fillSpec = clamp(dot(curtainOut, vec2(0.7071, 0.7071)), 0.0, 1.0);
    float lit =
      0.68 *
      (0.35 + 0.65 * bevelAmt) *
      edgeVis *
      (0.3 + 0.7 * max(keySpec, 0.6 * fillSpec)) *
      max(rimLine * rimLine, 0.30 * rimGlow * rimGlow);
    glassCol = glassCol * (1.0 - lit) + vec3(lit);
  }

  return mix(bgShaded, clamp(glassCol, 0.0, 1.0), mask);
}
`;

export const UI_LIQUID_GLASS_GLSL = `
${GLISSE_SDF_GLSL}

// Exact 0kzh/glisse 9-tap Gaussian mipmap filter over final post-artwork texture uArtworkTex.
// Eliminates blocky box-mipmap artifacts while staying C1-smooth from level 0.0 to 4.5.
vec3 sampleArtworkSmooth(vec2 uvDown, float level) {
  vec2 uv = vec2(clamp(uvDown.x, 0.0005, 0.9995), 1.0 - clamp(uvDown.y, 0.0005, 0.9995));
  float safeLvl = max(level, 0.0);
  if (safeLvl <= 0.01) {
    return textureLod(uArtworkTex, uv, 0.0).rgb;
  }
  float finer = max(safeLvl - 1.0, 0.0);
  vec2 texSize = max(vec2(textureSize(uArtworkTex, 0)), vec2(1.0));
  vec2 step_ = exp2(finer) / texSize;

  vec3 center = textureLod(uArtworkTex, uv, finer).rgb;
  vec3 sum = center * 4.0;
  sum += (
    textureLod(uArtworkTex, clamp(uv + vec2(step_.x, 0.0), vec2(0.0005), vec2(0.9995)), finer).rgb +
    textureLod(uArtworkTex, clamp(uv - vec2(step_.x, 0.0), vec2(0.0005), vec2(0.9995)), finer).rgb +
    textureLod(uArtworkTex, clamp(uv + vec2(0.0, step_.y), vec2(0.0005), vec2(0.9995)), finer).rgb +
    textureLod(uArtworkTex, clamp(uv - vec2(0.0, step_.y), vec2(0.0005), vec2(0.9995)), finer).rgb
  ) * 2.0;
  sum +=
    textureLod(uArtworkTex, clamp(uv + step_, vec2(0.0005), vec2(0.9995)), finer).rgb +
    textureLod(uArtworkTex, clamp(uv - step_, vec2(0.0005), vec2(0.9995)), finer).rgb +
    textureLod(uArtworkTex, clamp(uv + vec2(step_.x, -step_.y), vec2(0.0005), vec2(0.9995)), finer).rgb +
    textureLod(uArtworkTex, clamp(uv + vec2(-step_.x, step_.y), vec2(0.0005), vec2(0.9995)), finer).rgb;
  vec3 filtered = sum * (1.0 / 16.0);

  if (safeLvl < 1.0) {
    return mix(center, filtered, smoothstep(0.0, 1.0, safeLvl));
  }
  return filtered;
}

// Exact 0kzh/glisse 7-tap triangle RGB chromatic dispersion over grain-free uArtworkTex
vec3 sampleArtworkDispersed(vec2 basePx, vec2 resPx, vec2 spreadPx, float baseLvl) {
  vec2 invRes = 1.0 / max(resPx, vec2(1.0));
  float safeLvl = clamp(baseLvl, 0.0, 4.5);
  float spreadSq = dot(spreadPx, spreadPx);
  if (spreadSq < 0.04) {
    return sampleArtworkSmooth(basePx * invRes, safeLvl);
  }
  float spreadLen = sqrt(max(spreadSq, 0.0));
  float wide = clamp(max(safeLvl, log2(max(spreadLen / 3.0, 1.0)) * 0.65), 0.0, 4.5);

  vec3 a = sampleArtworkSmooth((basePx + spreadPx) * invRes, wide);
  vec3 b = sampleArtworkSmooth((basePx + spreadPx * 0.6667) * invRes, wide);
  vec3 c = sampleArtworkSmooth((basePx + spreadPx * 0.3333) * invRes, wide);
  vec3 d = sampleArtworkSmooth(basePx * invRes, wide);
  vec3 e = sampleArtworkSmooth((basePx - spreadPx * 0.3333) * invRes, wide);
  vec3 f = sampleArtworkSmooth((basePx - spreadPx * 0.6667) * invRes, wide);
  vec3 g = sampleArtworkSmooth((basePx - spreadPx) * invRes, wide);

  return vec3(
    (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
    (b.g * 0.3333 + c.g * 0.6667 + d.g + e.g * 0.6667 + f.g * 0.3333) / 3.0,
    (e.b * 0.3333 + f.b * 0.6667 + g.b) * 0.5
  );
}

// Analytical scene under a lifted slider droplet:
// parent panel crystal-smoked backdrop + exact 0kzh/glisse SDF slider rail & gradient fill!
vec3 sampleDropletScene(vec2 samplePx, vec2 resPx, float level) {
  vec2 invRes = 1.0 / max(resPx, vec2(1.0));
  vec3 bg = sampleArtworkSmooth(samplePx * invRes, max(level, 1.15));
  bg = clamp(bg * 1.06, 0.0, 1.0);
  bg = adjustSaturationSrgb(bg, 1.38);
  float bgLuma = dot(bg, vec3(0.2126, 0.7152, 0.0722));
  float panelVeil = clamp(0.18 + smoothstep(0.55, 0.92, bgLuma) * 0.20, 0.0, 0.55);
  vec3 shown = mix(bg, vec3(0.035, 0.045, 0.075), panelVeil);

  if (uDropletHasLayers > 0.5) {
    float feather = max(1.0, exp2(clamp(level, 0.0, 3.0)) * 0.55);

    // Layer 1: Magnified analytical pill rail
    vec2 tHalf = max(uDropletTrackRect.zw, vec2(0.5));
    float tR = min(tHalf.x, tHalf.y);
    float tAway = glisseOutside(abs(samplePx - uDropletTrackRect.xy) - tHalf + tR, tR, 2.0);
    float tCover = clamp(0.5 - tAway / feather, 0.0, 1.0) * clamp(uDropletTrackColor.a, 0.0, 1.0);
    shown = mix(shown, uDropletTrackColor.rgb, tCover);

    // Layer 2: Magnified analytical active fill pill with horizontal gradient
    if (uDropletFillRect.z > 0.25 && uDropletFillRect.w > 0.25) {
      vec2 fHalf = max(uDropletFillRect.zw, vec2(0.5));
      float fR = min(fHalf.x, fHalf.y);
      float fAway = glisseOutside(abs(samplePx - uDropletFillRect.xy) - fHalf + fR, fR, 2.0);
      float fCover = clamp(0.5 - fAway / feather, 0.0, 1.0);
      float gradT = clamp((samplePx.x - uDropletFillGrad.x) / max(uDropletFillGrad.y, 1.0), 0.0, 1.0);
      vec3 fillCol = mix(uDropletFillStart, uDropletFillEnd, gradT);
      shown = mix(shown, fillCol, fCover);
    }
  }

  return shown;
}

// Exact 0kzh/glisse 7-tap triangle RGB dispersion through analytical slider droplet layers
vec3 sampleDropletDispersed(vec2 basePx, vec2 resPx, vec2 spreadPx, float baseLvl) {
  float safeLvl = clamp(baseLvl, 0.0, 4.0);
  float spreadSq = dot(spreadPx, spreadPx);
  if (spreadSq < 0.04) {
    return sampleDropletScene(basePx, resPx, safeLvl);
  }
  float spreadLen = sqrt(max(spreadSq, 0.0));
  float wide = clamp(max(safeLvl, log2(max(spreadLen / 3.0, 1.0)) * 0.65), 0.0, 4.0);

  vec3 a = sampleDropletScene(basePx + spreadPx, resPx, wide);
  vec3 b = sampleDropletScene(basePx + spreadPx * 0.6667, resPx, wide);
  vec3 c = sampleDropletScene(basePx + spreadPx * 0.3333, resPx, wide);
  vec3 d = sampleDropletScene(basePx, resPx, wide);
  vec3 e = sampleDropletScene(basePx - spreadPx * 0.3333, resPx, wide);
  vec3 f = sampleDropletScene(basePx - spreadPx * 0.6667, resPx, wide);
  vec3 g = sampleDropletScene(basePx - spreadPx, resPx, wide);

  return vec3(
    (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
    (b.g * 0.3333 + c.g * 0.6667 + d.g + e.g * 0.6667 + f.g * 0.3333) / 3.0,
    (e.b * 0.3333 + f.b * 0.6667 + g.b) * 0.5
  );
}

// True Apple iOS 26.1 / 0kzh/glisse diagonal-extinction specular rim:
// Peaks along top-left & bottom-right diagonals, vanishes cleanly at neutral corners.
vec3 computeAppleRim(
  vec3 glassCol,
  float edge,
  vec2 outNormal,
  float safeDpr,
  float rimStrength,
  float rimWidthBase,
  float stageKissCap,
  vec2 lightDir,
  vec3 haloColor,
  vec3 lineColor
) {
  if (rimStrength <= 0.001) return glassCol;
  float edgeDist = max(-edge, 0.0);

  float diag = abs(outNormal.x + outNormal.y);
  float diagClamped = min(1.0, diag);
  float diagPow = diagClamped > 1e-5 ? pow(diagClamped, 1.5) : 0.0;

  float rimWidth = rimWidthBase * sqrt(max(1.0, diag)) * safeDpr;
  float along = edgeDist / max(rimWidth, 1e-4);
  float sharpSpec = along < 1.0
    ? diagPow * (1.0 - pow(max(along, 1e-5), 1.5))
    : 0.0;

  float sheenW = 4.2 * safeDpr;
  float sheenDiag = diagClamped > 1e-5 ? pow(diagClamped, 1.3) : 0.0;
  float softBevelSheen = edgeDist < sheenW
    ? pow(max(1.0 - edgeDist / max(sheenW, 1e-4), 1e-5), 2.6) * 0.14 * sheenDiag
    : 0.0;

  float hairW = 0.70 * safeDpr;
  float hairline = edgeDist < hairW
    ? (1.0 - edgeDist / max(hairW, 1e-4)) * 0.075
    : 0.0;

  float whiteLit = clamp(rimStrength * (max(sharpSpec, softBevelSheen) + hairline), 0.0, 1.0);
  vec3 outCol = glassCol * (1.0 - whiteLit) + vec3(whiteLit);

  if (stageKissCap > 0.001) {
    float stageFacing = clamp(dot(outNormal, lightDir), 0.0, 1.0);
    float stageRim = clamp((sharpSpec * 0.60 + softBevelSheen * 1.15) * stageFacing * rimStrength * 0.24, 0.0, stageKissCap);
    vec3 stageTint = mix(haloColor, lineColor, 0.55);
    outCol = clamp(outCol + stageTint * stageRim, 0.0, 1.0);
  }
  return outCol;
}

/**
 * Pass 4 Post-Artwork Apple iOS 26 / 0kzh/glisse Liquid Glass Compositor (up to 8 GPU slots).
 * Refracts the complete final artwork (Rim Light + Reeded Glass + Grain) across 4 optical variants:
 *   0 = panel   (dual-zone clear bezel / silky interior crystal shell + adaptive bright protection)
 *   1 = clear   (authentic Apple clear crystal dock capsule + pointer press bloom)
 *   2 = lens    (spherical magnifying crystal dome bead with upper-left catchlight)
 *   3 = droplet (0kzh/glisse water-droplet lifted thumb / pill)
 */
vec3 compositeUiLiquidGlassPass4(
  vec3 color,
  vec2 uvDown,
  vec2 resPx,
  float dpr,
  int uiCount,
  vec4 uiRect[MAX_UI_GLASS],
  float uiRadius[MAX_UI_GLASS],
  float uiCurve[MAX_UI_GLASS],
  float uiOpacity[MAX_UI_GLASS],
  float uiTintA[MAX_UI_GLASS],
  vec4 uiStyle[MAX_UI_GLASS],
  vec2 lightDir,
  vec3 haloColor,
  vec3 lineColor,
  out float outUiMask
) {
  vec2 px = uvDown * resPx;
  float safeDpr = max(dpr, 1.0);
  float maxMask = 0.0;

  for (int i = 0; i < MAX_UI_GLASS; i++) {
    if (i >= uiCount) break;
    float opacity = uiOpacity[i];
    if (opacity <= 0.002) continue;

    vec2 centerPx = uiRect[i].xy;
    vec2 sizePx = uiRect[i].zw;
    if (sizePx.x < 2.0 || sizePx.y < 2.0) continue;

    vec4 style = uiStyle[i];
    int variantId = int(floor(style.x + 0.5));
    float pressAmt = clamp(style.y, 0.0, 1.0);
    vec2 pointerUv = style.zw;

    // Fast AABB early-reject (padded for GPU shadows on lens & lifted droplet)
    float aabbPad = variantId == 3 ? (14.0 * safeDpr) : (variantId == 2 ? (8.0 * safeDpr) : 1.5);
    vec2 dBox = abs(px - centerPx) - sizePx * 0.5;
    if (dBox.x > aabbPad || dBox.y > aabbPad) continue;

    vec2 halfSize = max(sizePx * 0.5, vec2(1.0));
    float minHalf = min(halfSize.x, halfSize.y);
    float minDim = min(sizePx.x, sizePx.y);
    float curve = max(uiCurve[i], 1.0);
    float r = (variantId == 2) ? minHalf : min(max(uiRadius[i], 0.0), minHalf);
    vec2 from = px - centerPx;

    float edge = (variantId == 2)
      ? (length(from) - r)
      : glisseOutside(abs(from) - halfSize + r, r, curve);

    // Subtle GPU elevation shadows outside lens & lifted slider droplet
    float contactShadow = 0.0;
    if (variantId == 3) {
      vec2 shadowFrom = from - vec2(0.0, 3.0 * safeDpr);
      float shadowEdge = glisseOutside(abs(shadowFrom) - halfSize + r, r, curve);
      if (shadowEdge > -1.0) {
        float shadowDist = max(shadowEdge, 0.0) / safeDpr;
        float shadowFalloff = clamp(1.0 - shadowDist / 10.0, 0.0, 1.0);
        contactShadow = (shadowFalloff * shadowFalloff) * exp(-shadowDist * 0.22) * 0.24 * clamp(opacity, 0.0, 1.0);
      }
      if (edge >= 0.5) {
        color *= (1.0 - contactShadow);
        continue;
      }
    } else if (variantId == 2) {
      if (edge > 0.0) {
        float shadowDist = edge / safeDpr;
        contactShadow = exp(-shadowDist * 0.52) * 0.22 * clamp(opacity, 0.0, 1.0);
      }
      if (edge >= 0.5) {
        color *= (1.0 - contactShadow);
        continue;
      }
    } else if (edge >= 0.5) {
      continue;
    }

    float mask = clamp(0.5 - edge, 0.0, 1.0) * clamp(opacity, 0.0, 1.0);
    if (mask <= 0.0005) {
      if (contactShadow > 0.0005) {
        color *= (1.0 - contactShadow);
      }
      continue;
    }

    float tintMul = clamp(uiTintA[i], 0.0, 2.5);
    vec3 uiGlass;

    if (variantId == 2) {
      // Variant 2: 'lens' — Spherical optical glass droplet bead handle
      float rLen = length(from);
      float rNorm = clamp(rLen / max(r, 1.0), 0.0, 1.0);
      vec2 outNormal = rLen > 1e-4 ? (from / rLen) : vec2(0.0, -1.0);

      float pull = r * 0.72 * pow(max(rNorm, 1e-5), 1.65);
      vec2 basePx = centerPx + from / 1.24 - outNormal * pull;
      vec2 spreadPx = outNormal * pull * 0.64;

      uiGlass = sampleArtworkDispersed(basePx, resPx, spreadPx, 0.0);
      uiGlass = clamp(uiGlass * 1.18, 0.0, 1.0);
      uiGlass = adjustSaturationSrgb(uiGlass, 1.65);

      float domeFresnel = pow(max(rNorm, 1e-5), 3.2) * 0.34;
      uiGlass = mix(uiGlass, vec3(0.95, 0.98, 1.0), domeFresnel);

      uiGlass = computeAppleRim(
        uiGlass,
        edge,
        outNormal,
        safeDpr,
        0.92,
        1.15,
        0.12,
        lightDir,
        haloColor,
        lineColor
      );

      // Photographic upper-left glass catchlight dot
      vec2 catchPos = vec2(-0.30 * r, -0.32 * r);
      float dCatch = length(from - catchPos) / max(0.22 * r, 1.0);
      float catchGleam = exp(-(dCatch * dCatch) * 2.2) * 0.58;
      uiGlass = clamp(uiGlass + vec3(1.0) * catchGleam, 0.0, 1.0);
    } else {
      // Rounded-rect / capsule variants (0 = panel, 1 = clear, 3 = droplet)
      float depth;
      float bend;
      float split;
      float zoom;
      if (variantId == 0) {
        depth = min(38.0 * safeDpr, minDim * 0.28);
        bend = depth * 1.48;
        split = 0.44;
        zoom = 1.032;
      } else if (variantId == 3) {
        // Exact 0kzh/glisse slider.tsx OPTIC calibration for trumpet meniscus wall flare
        depth = max(minHalf * 0.36, 2.0 * safeDpr);
        bend = depth * 2.55;
        split = 0.14;
        zoom = 1.08;
      } else {
        depth = min(24.0 * safeDpr, minDim * 0.46);
        bend = depth * 1.72;
        split = 0.54;
        zoom = 1.06;
      }

      float d = max(depth, 0.001);
      float turn = min(max(r, d), minHalf);
      vec2 round_ = abs(from) - halfSize + turn;
      vec2 sgn = vec2(from.x >= 0.0 ? 1.0 : -1.0, from.y >= 0.0 ? 1.0 : -1.0);
      vec2 outNormal;
      if (round_.x > 0.0 && round_.y > 0.0) {
        outNormal = sgn * (abs(curve - 2.0) < 1e-4
          ? round_ / max(length(round_), 1e-6)
          : glisseFacing(round_, curve));
      } else {
        outNormal = (round_.x > round_.y) ? vec2(sgn.x, 0.0) : vec2(0.0, sgn.y);
      }

      float x = clamp(-edge / d, 0.0, 1.0);
      float pull = bend * (1.0 - sqrt(max(0.0, (2.0 - x) * x)));
      vec2 basePx = centerPx + from / zoom - outNormal * pull;
      vec2 spreadPx = outNormal * pull * split;

      if (variantId == 0) {
        // Variant 0: 'panel' — Dual-zone clear bezel / silky interior + adaptive contrast veil
        float blurLvl = mix(0.28, 1.55, smoothstep(0.06, 0.62, x));
        uiGlass = sampleArtworkDispersed(basePx, resPx, spreadPx, blurLvl);
        uiGlass = clamp(uiGlass * 1.06, 0.0, 1.0);
        uiGlass = adjustSaturationSrgb(uiGlass, 1.42);
        float luma = dot(uiGlass, vec3(0.2126, 0.7152, 0.0722));
        float baseAlpha = clamp(0.18 * tintMul, 0.0, 0.45);
        float brightProtect = smoothstep(0.55, 0.92, luma) * 0.20;
        uiGlass = mix(uiGlass, vec3(0.035, 0.045, 0.075), clamp(baseAlpha + brightProtect, 0.0, 0.60));

        float yRel = clamp(0.5 - from.y / max(sizePx.y, 1.0), 0.0, 1.0);
        uiGlass = clamp(uiGlass + vec3(0.84, 0.91, 1.0) * (yRel * yRel * yRel * 0.025), 0.0, 1.0);

        uiGlass = computeAppleRim(
          uiGlass,
          edge,
          outNormal,
          safeDpr,
          0.80,
          1.25,
          0.16,
          lightDir,
          haloColor,
          lineColor
        );
      } else if (variantId == 3) {
        // Variant 3: 'droplet' — 0kzh/glisse analytical SDF meniscus slider droplet + 3D dome volume
        uiGlass = sampleDropletDispersed(basePx, resPx, spreadPx, 0.18);
        uiGlass = clamp(uiGlass * 1.08, 0.0, 1.0);
        uiGlass = adjustSaturationSrgb(uiGlass, 1.32);

        // 3D Liquid Glass dome internal volume shading
        float yNorm = from.y / max(halfSize.y, 1.0);
        float upperThickShadow = smoothstep(0.0, -0.95, yNorm) * (1.0 - x) * 0.08;
        uiGlass *= (1.0 - upperThickShadow);

        float lowerCaustic = pow(max(clamp(yNorm, 0.0, 1.0), 1e-5), 1.8) * 0.14;
        uiGlass = clamp(uiGlass + vec3(0.95, 0.98, 1.0) * lowerCaustic, 0.0, 1.0);

        float edgeDistDrop = max(-edge, 0.0);
        float topArcW = 2.2 * safeDpr;
        float topArcBand = edgeDistDrop < topArcW
          ? pow(max(1.0 - edgeDistDrop / max(topArcW, 1e-4), 1e-5), 1.6)
          : 0.0;
        float topFacing = smoothstep(-0.55, -0.95, outNormal.y);
        uiGlass = clamp(uiGlass + vec3(1.0) * (topArcBand * topFacing * 0.36), 0.0, 1.0);

        // Delicate crystal-clear internal glass glaze (never milky!)
        uiGlass = mix(uiGlass, vec3(0.97, 0.99, 1.0), clamp(0.045 * tintMul, 0.0, 0.14));

        if (pressAmt > 0.001 && pointerUv.x >= 0.0 && pointerUv.y >= 0.0) {
          vec2 ptrPx = (centerPx - halfSize) + pointerUv * sizePx;
          float dPtr = length(px - ptrPx) / max(72.0 * safeDpr, 1.0);
          float bloom = exp(-(dPtr * dPtr) * 2.4) * pressAmt * 0.14;
          uiGlass = clamp(uiGlass + vec3(0.96, 0.98, 1.0) * bloom, 0.0, 1.0);
        }

        uiGlass = computeAppleRim(
          uiGlass,
          edge,
          outNormal,
          safeDpr,
          0.92,
          1.15,
          0.0,
          lightDir,
          haloColor,
          lineColor
        );
      } else {
        // Variant 1: 'clear' — Authentic Apple iOS 26 clear crystal capsule + 3D plump volume + press bloom
        float blurLvl = mix(0.05, 0.52, smoothstep(0.08, 0.70, x));
        uiGlass = sampleArtworkDispersed(basePx, resPx, spreadPx, blurLvl);
        uiGlass = clamp(uiGlass * 1.12, 0.0, 1.0);
        uiGlass = adjustSaturationSrgb(uiGlass, 1.58);
        float luma = dot(uiGlass, vec3(0.2126, 0.7152, 0.0722));
        uiGlass = mix(uiGlass, vec3(0.92, 0.96, 1.0), clamp(0.075 * tintMul, 0.0, 0.22));
        float brightAnchor = smoothstep(0.56, 0.90, luma) * 0.30;
        uiGlass = mix(uiGlass, vec3(0.04, 0.05, 0.08), brightAnchor);

        // Subtle 3D convex volume sheen (upper cool glint + soft lower caustic lift)
        float yNormC = from.y / max(halfSize.y, 1.0);
        float upperGlint = smoothstep(-0.35, -0.96, yNormC) * (1.0 - x * 0.7) * 0.055;
        float lowerLift = pow(max(clamp(yNormC, 0.0, 1.0), 1e-5), 2.0) * 0.075;
        uiGlass = clamp(
          uiGlass + vec3(0.90, 0.95, 1.0) * upperGlint + vec3(0.95, 0.98, 1.0) * lowerLift,
          0.0,
          1.0
        );

        if (pressAmt > 0.001 && pointerUv.x >= 0.0 && pointerUv.y >= 0.0) {
          vec2 ptrPx = (centerPx - halfSize) + pointerUv * sizePx;
          float dPtr = length(px - ptrPx) / max(130.0 * safeDpr, 1.0);
          float bloom = exp(-(dPtr * dPtr) * 2.2) * pressAmt * 0.26;
          uiGlass = clamp(uiGlass + vec3(0.94, 0.97, 1.0) * bloom, 0.0, 1.0);
        }

        uiGlass = computeAppleRim(
          uiGlass,
          edge,
          outNormal,
          safeDpr,
          0.88 + pressAmt * 0.10,
          1.25,
          0.16,
          lightDir,
          haloColor,
          lineColor
        );
      }
    }

    vec3 bgCol = contactShadow > 0.0005 ? color * (1.0 - contactShadow) : color;
    color = mix(bgCol, clamp(uiGlass, 0.0, 1.0), mask);
    maxMask = max(maxMask, mask);
  }

  outUiMask = maxMask;
  return color;
}
`;
