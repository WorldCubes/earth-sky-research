# Phase 4 — Experimental Roadmap & Standalone Research Studio

## 1. Standalone HTML/WebGL2 Research Studio Architecture

Planned location: `C:\SPAWN\EARTH_SKY_RESEARCH\studio\` (zero external bundler required; pure ES modules + raw GLSL so every shader stays visible and inspectable).

### Required Studio Capabilities
- **Live atmospheric rendering** (WebGL2 core; isolated WebGPU lane for `EXP-06` Gaussian compute).
- **Accessible & editable shader source** — live in-browser GLSL editor with instant recompile and line-numbered error display.
- **Deterministic weather seeds** — PRNG-seeded noise generation and reproducible `time`/`wind` playback.
- **Fixed camera comparisons** — preset cameras (`horizon_sunset`, `low_cumulus`, `storm_anvil`, `high_altitude`, `zenith_silver_lining`).
- **Split-screen A/B view** — interactive draggable divider comparing Baseline vs Experiment shader side-by-side at identical seed and camera.
- **Quality controls** — step count, resolution scale (`0.25×`–`1.0×`), temporal blend weight, sun elevation/azimuth, cloud coverage.
- **Noise & sampling diagnostics** — toggleable heatmaps for step count, empty-space skips, detail-noise fetches, transmittance, and temporal history rejection.
- **GPU timings where supported** — `EXT_disjoint_timer_query_webgl2` with graceful fallback to CPU frame-time percentile tracking (`p50`/`p95`/`p99`).
- **Screenshot & benchmark export** — one-click PNG capture + JSON report (`seed`, `camera`, `params`, `gpuMs`, `stepStats`, `shaderHash`).
- **Mathematical explanations** — inline KaTeX/equation panel per active experiment.
- **Independent experiment selection** — dropdown/manifest loading isolated `EXP-XX` modules.

## 2. Isolated Experiment Programme (`EXP-01` – `EXP-14`)

| Experiment | Isolated Technique(s) | Primary Metric(s) | Reference Baseline |
| :--- | :--- | :--- | :--- |
| `EXP-01` | Baseline + Adaptive Ray Marching (`ES-001`, `ES-025`) | Steps/pixel, GPU ms, SSIM | Uniform 64-step march |
| `EXP-02` | Empty-Space Skipping: SDF vs Max-Mip (`ES-002`, `ES-003`) | Skipped steps %, dynamic rebuild ms | `EXP-01` baseline |
| `EXP-03` | Hierarchical + Dual-Bound Rejection (`ES-004`, `ES-005`) | Detail fetches saved, RMSE | Full octave eval |
| `EXP-04` | Analytical Integration vs Pre-Integrated LUT (`ES-006`, `ES-007`) | Banding RMSE at 8/16/32/64 steps | Naive midpoint Euler |
| `EXP-05` | Analytical Cloud Primitives (`ES-008`) | Mobile-tier GPU ms, visual fidelity | Low-step ray march |
| `EXP-06` | Volumetric Ray-Traced Gaussians (`ES-009`, `ES-010`) | Memory KB, analytical transmittance ms | `128³` voxel/noise cloud |
| `EXP-07` | Half-Res + Temporal Reprojection (`ES-011`, `ES-023`) | Ghosting score, GPU ms, effective spp | Native full-res |
| `EXP-08` | Sampling Sequences & Filter-Adapted (`ES-012`, `ES-013`) | Noise variance, temporal flicker | White noise / uniform |
| `EXP-09` | Cached Illumination / Light Grid (`ES-014`) | Shadow-march ALU saved, lag frames | Per-step 6-tap shadow |
| `EXP-10` | Multi-Scattering, Dual-Lobe HG, Non-Exp (`ES-015`, `ES-016`, `ES-026`) | Visual realism sweep, ALU cost | Single-scatter HG |
| `EXP-11` | Hillaire Sky LUTs vs Chapman (`ES-017`, `ES-018`) | Sunset accuracy, LUT memory, GPU ms | Static gradient sky |
| `EXP-12` | Persistent Weather + Cloud Shadows (`ES-019`, `ES-020`) | Seed determinism, shadow coupling ms | Uncoupled sky/ground |
| `EXP-13` | Hybrid 3D + Cirrus/Horizon Impostors (`ES-021`) | Far-field GPU ms, seam visibility | Full 3D horizon march |
| `EXP-14` | FP16 / Register Pressure Audit (`ES-022`) | Mobile precision error, ALU/reg count | Unoptimized FP32 |
