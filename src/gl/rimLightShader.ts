import { CONTOUR_SAMPLES } from '../shapes';
import { GLASS_OPTICS_GLSL, UI_LIQUID_GLASS_GLSL } from './glassOptics';

export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPosition;
out vec2 vUv;

void main() {
  // vUv.y = 0 at TOP, 1 at BOTTOM (screen-space)
  vUv = vec2(aPosition.x * 0.5 + 0.5, 0.5 - aPosition.y * 0.5);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

export const RIM_LIGHT_SCENE_SHADER = `#version 300 es
precision highp float;

#define NUM_POINTS ${CONTOUR_SAMPLES}

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uVirtualSize;
uniform vec4 uPoints[NUM_POINTS];

uniform vec3 uTopColor;
uniform vec3 uBottomColor;
uniform vec3 uHaloColor;
uniform vec3 uLineColor;
uniform vec4 uFillColor;

uniform float uLine;
uniform float uBlur;
uniform float uTint;
uniform float uHalo;
uniform float uIgnition;
uniform float uCharge;
uniform vec2 uParallax;
uniform vec2 uShapeCenter;
uniform float uWaveProgress;

float erfFast(float x) {
  float ax = abs(x);
  float p = 1.0 + ax * (0.278393 + ax * (0.230389 + ax * (0.000972 + ax * 0.078108)));
  float p2 = p * p;
  float y = 1.0 - 1.0 / (p2 * p2);
  return x < 0.0 ? -y : y;
}

float segGauss(float d2, float u0, float u1, float sigma) {
  float invS = 1.0 / sigma;
  float arg = -0.5 * d2 * invS * invS;
  if (arg < -11.5) return 0.0;
  float perp = exp(arg);
  float invSqrt2S = 0.70710678 * invS;
  float along = 0.5 * (erfFast(u1 * invSqrt2S) - erfFast(u0 * invSqrt2S));
  return perp * along;
}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 blendOpticalLinear(vec3 baseLin, vec3 emissionLin, float occlusion) {
  float eLum = dot(emissionLin, vec3(0.2126, 0.7152, 0.0722));
  float atten = exp(-eLum * occlusion);
  return baseLin * atten + emissionLin;
}

void main() {
  vec2 p = vUv * uVirtualSize + uParallax;
  float bgT = clamp(vUv.y + uParallax.y * 0.00018, 0.0, 1.0);

  float lineWeight = smoothstep(0.0, 1.8, uLine);
  float sigmaSharp = max(1.6, uLine * 0.42);
  float sigmaSoft = max(sigmaSharp + 1.0, uBlur * 1.18 + uLine * 0.34);
  float sigmaHaloInnerBase = max(13.0, uLine * 1.42);
  float sigmaHaloOuterBase = 50.0 + uLine * 1.20;

  float coreLineAcc = 0.0;
  float coreTintAcc = 0.0;
  float haloInnerAcc = 0.0;
  float haloOuterAcc = 0.0;

  bool hasFill = uFillColor.a > 0.01;
  float winding = 0.0;
  float minEdgeDist2 = 1e12;
  float nearestSoft = 0.0;

  for (int i = 0; i < NUM_POINTS; i++) {
    int j = (i + 1 == NUM_POINTS) ? 0 : (i + 1);
    vec4 ptA = uPoints[i];
    vec4 ptB = uPoints[j];

    vec2 a = ptA.xy;
    vec2 b = ptB.xy;
    vec2 ab = b - a;
    float segLen = length(ab);
    if (segLen < 1e-4) continue;

    vec2 tang = ab / segLen;
    vec2 rel = p - a;
    float proj = dot(rel, tang);
    vec2 perpVec = rel - proj * tang;
    float d2 = dot(perpVec, perpVec);

    float u0 = -proj;
    float u1 = segLen - proj;

    float s = 0.5 * (ptA.z + ptB.z);
    float sCurve = s * s * (3.0 - 2.0 * s);

    float sigmaCore = mix(sigmaSharp, sigmaSoft, sCurve);
    float gCore = segGauss(d2, u0, u1, sigmaCore);
    if (gCore > 0.0) {
      float spreadAtten = mix(1.0, 0.60 + 0.16 * (62.0 / max(uBlur, 28.0)), pow(max(sCurve, 1e-6), 0.62));
      float contrib = gCore * spreadAtten;
      float tintMix = clamp(sCurve * (uTint * 1.28), 0.0, 1.0);
      coreLineAcc += contrib * (1.0 - tintMix);
      coreTintAcc += contrib * tintMix;
    }

    if (uHalo > 0.001) {
      float sigmaH1 = sigmaHaloInnerBase + sCurve * uBlur * 0.78;
      float gH1 = segGauss(d2, u0, u1, sigmaH1);
      haloInnerAcc += gH1 * mix(0.68, 0.42, sCurve);

      float sigmaH2 = sigmaHaloOuterBase + sCurve * uBlur * 1.55;
      float gH2 = segGauss(d2, u0, u1, sigmaH2);
      haloOuterAcc += gH2 * mix(0.28, 0.48, sCurve);
    }

    if (hasFill) {
      float tClamp = clamp(proj / segLen, 0.0, 1.0);
      vec2 closest = a + ab * tClamp;
      vec2 diff = p - closest;
      float ed2 = dot(diff, diff);
      if (ed2 < minEdgeDist2) {
        minEdgeDist2 = ed2;
        nearestSoft = sCurve;
      }
      bool condA = a.y > p.y;
      bool condB = b.y > p.y;
      if (condA != condB) {
        float xCross = a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y);
        if (p.x < xCross) {
          winding += 1.0;
        }
      }
    }
  }

  vec3 bgLin = mix(srgbToLinear(uTopColor), srgbToLinear(uBottomColor), bgT);
  vec3 haloLin = srgbToLinear(uHaloColor);
  vec3 lineLin = srgbToLinear(uLineColor);
  vec3 colorLin = bgLin;

  if (hasFill) {
    bool inside = mod(winding, 2.0) > 0.5;
    float edgeDist = sqrt(max(minEdgeDist2, 0.0));
    float signedDist = inside ? edgeDist : -edgeDist;
    float feather = mix(max(2.0, sigmaSharp * 0.8), max(8.0, sigmaSoft * 0.9), nearestSoft);
    float fillMask = smoothstep(-feather, feather, signedDist) * uFillColor.a;
    colorLin = mix(colorLin, srgbToLinear(uFillColor.rgb), fillMask);
  }

  float energyMul = uIgnition * (1.0 + uCharge * 0.65);

  float haloEnergy = (haloInnerAcc * 0.82 + haloOuterAcc * 0.54) * uHalo * energyMul;
  colorLin = blendOpticalLinear(colorLin, haloLin * haloEnergy, 0.55);

  float coreBoost = (0.35 + 0.85 * lineWeight) * energyMul;
  vec3 coreRadiance =
    lineLin * (pow(max(coreLineAcc, 0.0), 1.25) * 1.18 * coreBoost) +
    haloLin * (coreTintAcc * 1.15 * coreBoost);

  float coreMax = max(max(coreRadiance.r, coreRadiance.g), coreRadiance.b);
  vec3 coreMapped = coreMax > 1e-5
    ? coreRadiance * ((1.0 - exp(-coreMax * 1.35)) / coreMax)
    : vec3(0.0);

  colorLin = blendOpticalLinear(colorLin, coreMapped, 0.85);

  float hotCore = clamp((coreLineAcc - 0.52) * 1.55, 0.0, 1.0) * lineWeight * energyMul;
  colorLin = mix(colorLin, lineLin, clamp(hotCore * 0.78, 0.0, 0.92));

  if (uWaveProgress > 0.001 && uWaveProgress < 0.999) {
    float waveDist = length(p - uShapeCenter);
    float waveRadius = 180.0 + uWaveProgress * 1250.0;
    float bandW = 24.0 + uWaveProgress * 70.0;
    float dW = (waveDist - waveRadius) / bandW;
    float ring = exp(-(dW * dW));
    float fade = pow(1.0 - uWaveProgress, 1.75);
    vec3 waveCol = mix(lineLin, haloLin, 0.45) * ring * fade * 0.92;
    colorLin = blendOpticalLinear(colorLin, waveCol, 0.35);
  }

  // Output 1:1 calibrated linear light into RGBA16F (or RGBA8 fallback) for band-free Gaussian blur
  fragColor = vec4(clamp(colorLin, 0.0, 1.0), 1.0);
}
`;

export const TRAIL_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform sampler2D uPrevTrailTex;
uniform float uTrailDecay;

void main() {
  vec2 texUv = vec2(vUv.x, 1.0 - vUv.y);
  vec3 curr = texture(uSceneTex, texUv).rgb;

  if (uTrailDecay <= 0.001) {
    fragColor = vec4(max(curr, vec3(0.0)), 1.0);
    return;
  }

  vec3 prev = texture(uPrevTrailTex, texUv).rgb;
  vec3 peakHold = max(curr, prev * 0.985);
  vec3 blended = mix(curr, peakHold, uTrailDecay);
  fragColor = vec4(max(blended, vec3(0.0)), 1.0);
}
`;

// Pass 2.5: Separable 17-Tap Gaussian Filter (sigma = 3.6) in 9 Hardware Bilinear Fetches
export const BLUR_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform vec2 uDirection; // (1/lvlW, 0) for H-pass, (0, 1/lvlH) for V-pass

void main() {
  const float W0 = 0.111220;
  const float W1 = 0.193091;
  const float O1 = 1.448801;
  const float W2 = 0.139464;
  const float O2 = 3.386051;
  const float W3 = 0.077201;
  const float O3 = 5.331687;
  const float W4 = 0.034634;
  const float O4 = 7.284899;

  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 d1 = uDirection * O1;
  vec2 d2 = uDirection * O2;
  vec2 d3 = uDirection * O3;
  vec2 d4 = uDirection * O4;

  vec3 sum = texture(uSrcTex, uv).rgb * W0;
  sum += (texture(uSrcTex, clamp(uv + d1, 0.0005, 0.9995)).rgb +
          texture(uSrcTex, clamp(uv - d1, 0.0005, 0.9995)).rgb) * W1;
  sum += (texture(uSrcTex, clamp(uv + d2, 0.0005, 0.9995)).rgb +
          texture(uSrcTex, clamp(uv - d2, 0.0005, 0.9995)).rgb) * W2;
  sum += (texture(uSrcTex, clamp(uv + d3, 0.0005, 0.9995)).rgb +
          texture(uSrcTex, clamp(uv - d3, 0.0005, 0.9995)).rgb) * W3;
  sum += (texture(uSrcTex, clamp(uv + d4, 0.0005, 0.9995)).rgb +
          texture(uSrcTex, clamp(uv - d4, 0.0005, 0.9995)).rgb) * W4;

  fragColor = vec4(max(sum, vec3(0.0)), 1.0);
}
`;

export const MAX_UI_GLASS = 8;

export const POST_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uLevel0;     // Native full-res linear scene
uniform sampler2D uLevel1;     // 1/2 Gaussian blur
uniform sampler2D uLevel2;     // 1/4 Gaussian blur
uniform sampler2D uLevel3;     // 1/8 Gaussian blur
uniform sampler2D uLevel4;     // 1/16 Gaussian blur
uniform vec2 uResolution;
uniform vec2 uStageCenterUv;
uniform float uPrism;          // 0..1 continuous anamorphic prism dispersion
uniform int uGlassMode;        // 0 = Off, 1 = Round, 2 = Fluted, 3 = Bevel
uniform vec4 uGlassOptics;     // x = ribs (8..80), y = relief (0..1), z = depth (0..1), w = frost (0..1)
uniform vec4 uGlassPrism;      // x = dispersion (0..1), y = angleRad (0..PI), z = radiusPx, w = bevel (0..1)
uniform vec4 uGlassRegion;     // xy = widthFrac, heightFrac, zw = xFrac, yFrac
uniform float uDpr;            // Backing pixels per CSS pixel
uniform vec2 uLightDir;        // Unit vector of current Soft Side light direction
uniform vec3 uHaloColor;
uniform vec3 uLineColor;
uniform float uCharge;
uniform float uWaveProgress;
uniform float uGrain;
uniform float uGrainSeed;
uniform float uApplyGrain;     // 1.0 for direct-to-screen thumbnails; 0.0 into grain-free artworkFbo

${GLASS_OPTICS_GLSL}

uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float hashFloat(uvec2 p, uint seed) {
  uint h = pcgHash(p.x + pcgHash(p.y + pcgHash(seed)));
  return float(h) * (1.0 / 4294967295.0);
}

vec3 sampleSharpLin(vec2 uvDown) {
  vec2 clamped = clamp(uvDown, vec2(0.0005), vec2(0.9995));
  return texture(uLevel0, vec2(clamped.x, 1.0 - clamped.y)).rgb;
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 toCenter = uv - uStageCenterUv;
  vec2 toCenterAspect = vec2(toCenter.x * aspect, toCenter.y);
  float dist = length(toCenterAspect);
  vec2 radialDir = dist > 1e-4 ? (toCenter / dist) : vec2(0.0);

  // Expanding shockwave physical lens refraction
  float waveDispBoost = 0.0;
  if (uWaveProgress > 0.001 && uWaveProgress < 0.999) {
    float waveR = 0.14 + uWaveProgress * 1.05;
    float wWidth = 0.045 + uWaveProgress * 0.04;
    float dWave = (dist - waveR) / wWidth;
    float ring = exp(-(dWave * dWave));
    float fade = pow(1.0 - uWaveProgress, 1.4);
    uv -= radialDir * ring * fade * 0.022;
    waveDispBoost = ring * fade * 0.014;
  }

  // 1. Base linear scene + continuous anamorphic Prism dispersion
  float prismSpread = uPrism * (0.0068 + dist * 0.0115) + uCharge * 0.0085 + waveDispBoost;
  vec3 baseLin;
  if (prismSpread > 0.0004) {
    vec2 dir = radialDir * prismSpread;
    vec3 cR = sampleSharpLin(uv + dir * 1.0);
    vec3 cY = sampleSharpLin(uv + dir * 0.45);
    vec3 cG = sampleSharpLin(uv);
    vec3 cC = sampleSharpLin(uv - dir * 0.45);
    vec3 cB = sampleSharpLin(uv - dir * 1.0);

    baseLin.r = cR.r * 0.65 + cY.r * 0.35;
    baseLin.g = cY.g * 0.22 + cG.g * 0.56 + cC.g * 0.22;
    baseLin.b = cC.b * 0.35 + cB.b * 0.65;
  } else {
    baseLin = sampleSharpLin(uv);
  }

  vec3 baseSrgb = hdrToSrgb(baseLin);

  if (uApplyGrain < 0.5) {
    // Grain-free Pass 3 into artworkFbo: store glassMask in alpha so Pass 4 applies grain ONLY outside UI glass!
    vec3 color = baseSrgb;
    float glassMask = 0.0;
    if (uGlassMode > 0) {
      color = evaluateReededGlass(
        baseSrgb,
        uv,
        uResolution,
        uDpr,
        uGlassMode,
        uGlassOptics,
        uGlassPrism,
        uGlassRegion,
        uPrism,
        radialDir,
        dist,
        uLightDir,
        uHaloColor,
        uLineColor,
        uCharge + waveDispBoost * 24.0,
        glassMask
      );
    }
    fragColor = vec4(clamp(color, 0.0, 1.0), clamp(glassMask, 0.0, 1.0));
    return;
  }

  // Direct-to-screen path (thumbnails / no UI): apply native PCG monochrome film grain
  uvec2 pix = uvec2(gl_FragCoord.xy);
  uint seedU = uint(uGrainSeed * 9973.0) + 17u;
  float r1 = hashFloat(pix, seedU);
  float r2 = hashFloat(pix, seedU + 31337u);
  float triNoise = (r1 + r2) - 1.0;

  vec3 baseGrained = baseSrgb;
  if (uGrain > 0.0001) {
    float luma = dot(baseSrgb, vec3(0.2126, 0.7152, 0.0722));
    float shadowEnv = mix(0.56, 1.0, smoothstep(0.0, 0.14, luma));
    float highEnv = mix(1.0, 0.52, smoothstep(0.68, 1.0, luma));
    baseGrained += vec3(triNoise * uGrain * 1.24 * shadowEnv * highEnv);
  } else {
    baseGrained += vec3(triNoise * (1.0 / 255.0));
  }

  vec3 color = baseGrained;
  if (uGlassMode > 0) {
    float glassMask = 0.0;
    color = evaluateReededGlass(
      baseGrained,
      uv,
      uResolution,
      uDpr,
      uGlassMode,
      uGlassOptics,
      uGlassPrism,
      uGlassRegion,
      uPrism,
      radialDir,
      dist,
      uLightDir,
      uHaloColor,
      uLineColor,
      uCharge + waveDispBoost * 24.0,
      glassMask
    );
    if (glassMask > 0.001) {
      if (uGrain > 0.0001) {
        float gLuma = dot(color, vec3(0.2126, 0.7152, 0.0722));
        float gShadow = mix(0.56, 1.0, smoothstep(0.0, 0.14, gLuma));
        float gHigh = mix(1.0, 0.52, smoothstep(0.68, 1.0, gLuma));
        color += vec3(triNoise * uGrain * 1.24 * gShadow * gHigh * 0.14 * glassMask);
      }
      color += vec3(triNoise * (1.0 / 255.0) * glassMask);
    }
  }

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

// Pass 4: Post-Artwork Apple iOS 26.1 / 0kzh/glisse Liquid Glass UI Compositor + Final Film Grain
export const UI_GLASS_FRAGMENT_SHADER = `#version 300 es
precision highp float;

#define MAX_UI_GLASS ${MAX_UI_GLASS}

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uArtworkTex; // Grain-free post-artwork sRGB texture (alpha = glassMask) with hardware mipmaps
uniform vec2 uResolution;
uniform float uDpr;
uniform vec2 uLightDir;
uniform vec3 uHaloColor;
uniform vec3 uLineColor;
uniform float uGrain;
uniform float uGrainSeed;

uniform float uDropletHasLayers;
uniform vec4 uDropletTrackRect;   // xy = centerPx, zw = halfSizePx
uniform vec4 uDropletFillRect;    // xy = centerPx, zw = halfSizePx
uniform vec4 uDropletTrackColor;  // rgba
uniform vec3 uDropletFillStart;   // rgb
uniform vec3 uDropletFillEnd;     // rgb
uniform vec2 uDropletFillGrad;    // x = gradStartX, y = gradSpanX

uniform int uUiGlassCount;
uniform vec4 uUiGlassRect[MAX_UI_GLASS];   // xy = centerPx, zw = sizePx (backing pixels, y-down)
uniform float uUiGlassRadius[MAX_UI_GLASS];
uniform float uUiGlassCurve[MAX_UI_GLASS];
uniform float uUiGlassOpacity[MAX_UI_GLASS];
uniform float uUiGlassTintA[MAX_UI_GLASS];
uniform vec4 uUiGlassStyle[MAX_UI_GLASS];  // x = variantId (0..3), y = pressAmt, zw = pointerXY (0..1 or -1)

${UI_LIQUID_GLASS_GLSL}

uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float hashFloat(uvec2 p, uint seed) {
  uint h = pcgHash(p.x + pcgHash(p.y + pcgHash(seed)));
  return float(h) * (1.0 / 4294967295.0);
}

void main() {
  vec2 texUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 art = texture(uArtworkTex, texUv);
  vec3 color = art.rgb;
  float uiMask = 0.0;

  if (uUiGlassCount > 0) {
    color = compositeUiLiquidGlassPass4(
      color,
      vUv,
      uResolution,
      uDpr,
      uUiGlassCount,
      uUiGlassRect,
      uUiGlassRadius,
      uUiGlassCurve,
      uUiGlassOpacity,
      uUiGlassTintA,
      uUiGlassStyle,
      uLightDir,
      uHaloColor,
      uLineColor,
      uiMask
    );
  }

  // Apply photographic PCG triangular film grain ONLY on exposed non-UI artwork pixels
  uvec2 pix = uvec2(gl_FragCoord.xy);
  uint seedU = uint(uGrainSeed * 9973.0) + 17u;
  float triNoise = (hashFloat(pix, seedU) + hashFloat(pix, seedU + 31337u)) - 1.0;

  float exposed = 1.0 - clamp(uiMask, 0.0, 1.0);
  float grainWeight = mix(1.0, 0.14, clamp(art.a, 0.0, 1.0)) * exposed;
  if (uGrain > 0.0001 && grainWeight > 0.001) {
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float shadowEnv = mix(0.56, 1.0, smoothstep(0.0, 0.14, luma));
    float highEnv = mix(1.0, 0.52, smoothstep(0.68, 1.0, luma));
    color += vec3(triNoise * uGrain * 1.24 * shadowEnv * highEnv * grainWeight);
  }
  color += vec3(triNoise * (1.0 / 255.0));

  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;
