# Phase 3 — Independent Technique Rankings

> **Important Epistemic Note:** All rankings below distinguish between **[Established]** consensus, **[Published]** evidence, and **[Hypothesis]** predictions. Expected computational savings are **hypotheses** until measured inside the `EARTH SKY` Research Studio.

---

## 1. Strongest Expected Computational Savings [Hypothesis]

| Rank | ID | Technique | Why Expected Savings Are Highest |
| :--- | :--- | :--- | :--- |
| 1 | `ES-011` | Temporal Reprojection + Checkerboard | Amortizes ray marching over 4×–16× frames. |
| 2 | `ES-023` | Half/Quarter-Res Bilateral Upsample | Cuts raw fragment invocations by 4× immediately. |
| 3 | `ES-014` | Cached Illumination / Voxel Light Grid | Eliminates inner 4–6 tap shadow-march loop (often >40% of cost). |
| 4 | `ES-002` | SDF Empty-Space Skipping | Skips vast clear-sky & inter-cloud regions in large jumps. |
| 5 | `ES-004` | Hierarchical Noise Evaluation | Avoids 3D detail-noise fetches outside active cloud shells. |
| 6 | `ES-003` | Max-Density Mip / Brick Skipping | Fast conservative skipping for fully dynamic weather. |
| 7 | `ES-021` | Hybrid Volumetric + Impostor Layers | Eliminates heavy 3D marching on distant horizon & cirrus. |

## 2. Strongest Visual Quality Improvements

| Rank | ID | Technique | Primary Visual Gain |
| :--- | :--- | :--- | :--- |
| 1 | `ES-017` | Hillaire Dynamic Sky Atmosphere LUTs | Physically believable sunrises, sunsets, ozone, and aerial perspective. |
| 2 | `ES-015` | Multi-Scattering Octaves | Soft, luminous cumulus interiors instead of dark grey blobs. |
| 3 | `ES-016` | Dual-Lobe HG + Beer-Powder | Crisp silver linings, forward glow, and rim definition. |
| 4 | `ES-006` | Analytical Segment Integration | Eliminates banding and energy explosions at low step counts. |
| 5 | `ES-019` | Persistent 2D Cloud Shadows | Dramatically grounds sky and atmosphere onto terrain/water. |
| 6 | `ES-009` | Volumetric Ray-Traced Gaussians | Ultra-compact hero clouds with smooth analytical transmittance. |
| 7 | `ES-012` | STBN / R2 Jittering | Converts harsh banding into imperceptible high-frequency grain. |

## 3. Best Balance of Quality and Efficiency

1. `ES-006` — Analytical Segment Integration (near-zero cost, major quality jump).
2. `ES-017` — Hillaire Dynamic Sky Atmosphere LUTs (<2 MB, ground-to-orbit accuracy).
3. `ES-015` + `ES-016` — Multi-Scattering Octaves + Dual-Lobe HG/Beer-Powder (~25 FLOPs total).
4. `ES-011` + `ES-012` — Temporal Reprojection + STBN/R2 Jittering.
5. `ES-004` — Hierarchical Noise Evaluation.
6. `ES-003` — Max-Density Mip Skipping (dynamic weather friendly).
7. `ES-019` — Persistent 2D Cloud-Shadow Map.

## 4. Best Opportunities for Exact Mathematical Equivalence

1. `ES-005` — **Dual-Bound Density Rejection** (mathematically identical output when bounds are exact).
2. `ES-003` — **Max-Density Mip / Brick Skipping** (zero-density parent guarantees empty children).
3. `ES-002` — **Conservative SDF Sphere Tracing** (exact lower-bound distance cannot skip surfaces).
4. `ES-006` — **Analytical Beer-Lambert Segment Integration** (exact integral for piecewise-constant media).
5. `ES-009` — **Closed-Form Gaussian Transmittance (`erf`)** (exact optical depth along any ray chord).

## 5. Most Promising Original Research Directions

1. `ES-005` — **Dual-Bound Density Rejection** (skip detail noise both *outside* clouds and inside saturated opaque cores).
2. `ES-013` — **Filter-Adapted Sampling** (coupling jitter kernel directly to temporal variance clamp).
3. `ES-026` — **Non-Exponential Clustered Attenuation** (2-term sum-of-exponentials for cloud translucency at ~3 FLOPs).
4. `ES-009` + `ES-010` — **Hybrid Analytical Primitives + Lightweight Advected Gaussians** for WebGPU dynamic hero clouds.
5. **Combined `ES-003` + `ES-005` + `ES-006`** — Mathematically conservative dynamic cloud marcher needing zero offline SDF baking.

## 6. Best Mobile GPU Candidates

1. `ES-018` — Fast Chapman Optical-Depth Approximation (0 memory, minimal ALU).
2. `ES-008` — Analytical Cloud Primitives (ellipsoids/lobes, zero empty-space marching).
3. `ES-022` — FP16/Register Pressure Optimization + RGBA channel packing.
4. `ES-021` — Hybrid Volumetric + Rasterised Cirrus/Horizon Layers.
5. `ES-025` — Compact `64³` RGBA8 Precomputed Cloud Noise Atlas (~1 MB).
6. `ES-017` — Hillaire LUTs at reduced resolution (`128×32` transmittance, `128×64` sky-view).
7. `ES-023` + `ES-011` — Quarter-res + temporal accumulation.

## 7. Best Candidates for SPAWN Integration (Lowest Risk, Highest Impact)

1. `ES-017` — Hillaire Dynamic Sky Atmosphere LUTs (WebGL2/Three.js drop-in).
2. `ES-006` + `ES-015` + `ES-016` — Analytical segment integration + multi-scattering octaves + dual-lobe HG.
3. `ES-012` — R2 / Blue-noise jittering.
4. `ES-004` + `ES-005` — Hierarchical + dual-bound density evaluation.
5. `ES-019` + `ES-020` — Deterministic persistent weather field + 2D cloud shadows.
6. `ES-011` + `ES-023` — Half-res + temporal reprojection with camera-motion disocclusion handling.
