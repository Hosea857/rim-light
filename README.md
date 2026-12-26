# Rim Light

Real-time WebGL2 optical rim light studio with a 3D double-interface reeded glass curtain and refractive Liquid Glass UI controls.

**[Live Demo](https://hosea857.github.io/rim-light/)**

![Fluted architectural glass with 100% spectral dispersion and refractive Liquid Glass controls](docs/preview-fluted.png)

## What it does

Rim Light renders analytical contour lighting on the GPU across eight isotropic shapes, layers an optional 3D reeded glass curtain over the scene, and composites every floating UI surface in a final WebGL2 refraction pass over the live canvas.

| Default light stage | Style gallery and refractive color picker |
| --- | --- |
| ![Default Arctic Square stage and floating Light inspector](docs/preview-light.png) | ![Style presets and HSV color picker refracting the rim edge](docs/preview-style.png) |

![Zen showcase mode with centered Clear Liquid Glass dock](docs/preview-zen.png)

### Optical rendering pipeline

The renderer runs a multi-pass WebGL2 pipeline inside a zero-allocation `requestAnimationFrame` loop (`src/gl/RimLightRenderer.ts`):

1. **Pass 1 (Linear HDR scene)**. Evaluates analytical distance and angular falloff across 8 stage-space contours (circle, G2 superellipse rounded square, semicircle pill, triangle, diamond, hexagon, pentagon, and organic blob) into an `RGBA16F` half-float buffer with graceful `RGBA8` fallback.
2. **Pass 2 (Optical persistence)**. Ping-pong trail feedback driven by motion velocity, prism dispersion, and charge shockwaves.
3. **Pass 2.5 (5-level separable Gaussian blur pyramid)**. 17-tap Gaussian filter in 9 bilinear fetches per pass (`sigma = 0` to `66px`), eliminating box-mipmap blocking and UV noise speckles on frosted glass.
4. **Pass 3 (3D double-interface reeded glass)**. Traces air-to-glass and glass-to-air Snell refraction through three analytical rib profiles (`Round` convex Moru, `Fluted` concave scallop, `Bevel` faceted V-prism) with 7-tap triangle RGB spectral dispersion, Beer-Lambert absorption, total internal reflection, GGX speculars, and a movable rounded glass curtain frame.
5. **Pass 4 (Post-artwork Liquid Glass UI)**. Samples the clean, grain-free artwork buffer through a 9-tap smooth mipmap filter to refract the actual rim light and fluted glass ribs behind up to 8 GPU UI slots (floating inspector, centered bottom dock, optical lens bead handle, color popover, angle pill, and dragged slider droplet with analytical SDF meniscus refraction). Film grain is applied last to exposed canvas pixels only.

### Interactive controls

- **3-tab floating inspector (`Light`, `Style`, `Glass`)**. Auto-height GSAP liquid morphing synced frame-by-frame with the WebGL2 bezel, directional tab transitions, and press-and-drag segmented lens controls.
- **Refractive droplet sliders**. Pressing any slider lifts the resting pearl pill into a `48x30px` magnifying droplet that masks the flat DOM rail and bends the active fill bar inside Pass 4.
- **Direct stage manipulation**. Drag the canvas to reposition with magnetic center snap guides, scroll to resize (`Shift` + scroll to tilt, `Alt` + scroll to blur), hold on the canvas to charge and release a shockwave lens ripple, or drag and flick the spherical optical lens bead to spin the soft-side angle with angular inertia.
- **Zen mode**. Collapses the inspector and fuses the bottom capsules into a single centered Clear Liquid Glass dock with quick preset orbs via GSAP Flip.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `1` - `8` | Switch preset |
| `G` | Cycle architectural glass mode (`Off`, `Round`, `Fluted`, `Bevel`) |
| `R` | Shuffle harmonious palette and geometry |
| `M` | Toggle magnetic cursor light tracking |
| `H` or double-click canvas | Toggle Zen mode |
| `Space` | Toggle continuous rotation movement |
| `Cmd/Ctrl + Z` | Undo |
| `Shift + Cmd/Ctrl + Z` | Redo |

## Local development

Requires Node.js 20+ and a browser with WebGL2 support.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`.

To run type checks and build for production:

```bash
npx tsc --noEmit
npm run build
npm run preview
```

## Project structure

```text
src/
  App.tsx                     # 60/120fps WebGL2 loop, physics springs, GSAP Flip dock
  shapes.ts                   # Stage-space isotropic contour generator with LRU cache
  presets.ts                  # 8 presets and optical defaults for Round, Fluted, Bevel
  gl/
    RimLightRenderer.ts       # Multi-pass WebGL2 FBO and uniform manager
    rimLightShader.ts         # Pass 1 scene, Pass 2 trail, Pass 2.5 blur, Pass 3 & 4 shaders
    glassOptics.ts            # 3D Snell reeded glass and Pass 4 Liquid Glass shader library
  components/
    ControlPanel.tsx          # 3-tab GSAP liquid-morphing inspector island
    CustomSlider.tsx          # Magnifying droplet slider with SVG rail exclusion mask
    LiquidSegmented.tsx       # Press-and-drag lifted lens segmented control
    ColorSwatchRow.tsx        # 5-swatch palette row and portaled HSV picker
    SoftSideOverlay.tsx       # Optical lens handle, 72-tick protractor, snap guides
    ViewfinderHud.tsx         # Live angle, blur, FPS, and mode readout
  utils/
    gsapSetup.ts              # GSAP plugin registration and liquid easing curves
    useGlassPress.ts          # Pointer bloom and spring stretch hook for glass capsules
    physics.ts                # 1D spring integrator and angular throw tracker
    color.ts                  # Palette generator and color conversions
```

## License and attributions

This repository's source code is licensed under the [MIT License](LICENSE).

Optical glass algorithms and interaction mechanics adapt work from [0kzh/glisse](https://github.com/0kzh/glisse) (MIT) and [paper-design/shaders](https://github.com/paper-design/shaders) (Apache-2.0). Runtime animation uses `gsap` and `@gsap/react`, which are governed by the [GSAP Standard License](https://gsap.com/standard-license). Full notices live in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
