# Third-Party Licenses

This project's own source code is released under the MIT License (see `LICENSE`). It adapts optical shader math and interaction techniques from the open-source projects below and uses third-party npm packages governed by their own licenses.

## 0kzh/glisse

- **Repository**: https://github.com/0kzh/glisse
- **License**: MIT License
- **Adapted in**:
  - `src/gl/glassOptics.ts`: Rounded-rect/superellipse SDF (`glisseFacing`, `glisseOnto`, `glisseOutside`), curved bevel refraction profile, 9-tap Gaussian mipmap sampler, 7-tap RGB dispersion weights, anti-banding adaptive LOD, analytical slider track SDF refraction, and diagonal-extinction rim speculars adapted from `src/internal/optics.ts` and `src/internal/refraction.ts`.
  - `src/utils/useGlassPress.ts`: Tactile spring press-grow and directional stretch constants adapted from `src/internal/press.ts`.
  - `src/components/LiquidSegmented.tsx` and `src/components/CustomSlider.tsx`: Drag-to-scrub lifted lens behavior and track-mask exclusion patterns adapted from `src/internal/segments.tsx` and `src/slider.tsx`.

### Verbatim MIT License

```text
MIT License

Copyright (c) 2026 Kelvin Zhang

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## paper-design/shaders

- **Repository**: https://github.com/paper-design/shaders
- **License**: Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0)
- **Adapted in**:
  - `src/gl/glassOptics.ts`: Sub-pixel antialiased `smoothFract` using `fwidth(x)` and aspect-correct coordinate rotation adapted from `packages/shaders/src/shaders/fluted-glass.ts`.

### Apache License 2.0 Notice

```text
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

---

## Runtime Dependencies

- **React / React DOM**: MIT License (https://github.com/facebook/react)
- **GSAP (`gsap`, `@gsap/react`)**: GSAP Standard "No Charge" License (https://gsap.com/standard-license). Installed via npm and not vendored in this repository; users redistributing or building on this project must comply with the GSAP Standard License for those packages.
