# Phase 5 — Implementation Plan & Research Governance

## 1. Strongest First Experiments (Recommended Order)

Start with **high-signal, low-complexity WebGL2 experiments** inside `C:\SPAWN\EARTH_SKY_RESEARCH\studio\`:

1. **Wave 1 — Core Studio & Baseline (`EXP-01`, `EXP-04`, `EXP-10`):**
   - Build the standalone HTML/WebGL2 Research Studio shell (split-screen, live GLSL editor, deterministic seed, fixed cameras, GPU timer, JSON/PNG export).
   - Establish the uniform 64-step baseline (`EXP-01`).
   - Immediately test **Analytical Segment Integration (`ES-006`)** and **Multi-Scattering + Dual-Lobe HG (`ES-015`, `ES-016`)** because they deliver large visual gains for near-zero complexity.
2. **Wave 2 — Exact & Near-Exact Efficiency (`EXP-03`, `EXP-02`, `EXP-08`):**
   - Measure **Dual-Bound Density Rejection (`ES-005`)** and **Hierarchical Noise LOD (`ES-004`)**.
   - Compare **Max-Density Mip Skipping (`ES-003`)** vs **2D/3D SDF Skipping (`ES-002`)** with animated weather.
   - Compare **R2 vs Blue Noise vs White Noise (`ES-012`)**.
3. **Wave 3 — Amortization & Ground Coupling (`EXP-07`, `EXP-11`, `EXP-12`, `EXP-09`):**
   - Implement **Half-Res + Temporal Reprojection (`ES-011`, `ES-023`)**.
   - Add **Hillaire Dynamic Sky LUTs (`ES-017`)** and **Persistent Weather + Cloud Shadows (`ES-019`, `ES-020`)**.
   - Test **Cached Illumination Light Grid (`ES-014`)**.
4. **Wave 4 — Alternative Architectures (WebGPU / Mobile Lane) (`EXP-05`, `EXP-06`, `EXP-13`, `EXP-14`):**
   - Analytical Cloud Primitives (`ES-008`) & Hybrid Layers (`ES-021`) for mobile.
   - Prototype **Volumetric Ray-Traced Gaussians (`ES-009`)** in WebGPU.

## 2. Negative Results Preservation Protocol

Every failed hypothesis, visual regression, or surprising slow-down MUST be logged in [experiments/NEGATIVE_RESULTS_LOG.md](experiments/NEGATIVE_RESULTS_LOG.md) with:
- Experiment ID, date, GPU/browser, shader hash, seed.
- Hypothesis tested vs observed result (quantitative where available).
- Root cause diagnosis and decision (`abandoned`, `deferred`, or `re-scoped`).

Negative results prevent future wasted cycles and are treated as valuable scientific output.

## 3. Licensing & Clean-Room Hygiene

- All third-party references (SIGGRAPH talks, papers, HLSL/GLSL snippets, asset packs) are cited for mathematical concepts only.
- **No proprietary game shaders or restricted asset packs** are copied into `EARTH_SKY_RESEARCH`.
- All WebGL2/WebGPU studio shaders and LUT generators will be original clean-room implementations.

## 4. Non-Interference Checklist

- [x] `C:\SPAWN\JEN WORLD` (`SPAWN`) — untouched.
- [x] `C:\SPAWN\Earth Sky` (existing folder) — untouched.
- [x] `Earth Pro` — untouched.
- [x] New standalone project isolated at `C:\SPAWN\EARTH_SKY_RESEARCH\`.
