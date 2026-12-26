# EARTH SKY — Experimental Branches Report (SKY-IL, SKY-N, SKY-NX)

> **Frozen Reference Release:** `C:\SPAWN\EARTH_SKY_RESEARCH\studio\EARTH_SKY_Studio_v0.01.html` (preserved untouched).  
> **Non-Interference:** None of the branches below are merged into `v0.01`, `SPAWN`, `Earth Pro`, or `C:\SPAWN\Earth Sky`.

---

## 1. SKY-IL — Inner Loop Intelligence
- **Demo:** [sky_il/index.html](sky_il/index.html)
- **Hypotheses Tested:**
  - *Shared Lattice Corner Cache:* Neighboring ray steps frequently occupy the same coarse 3D integer lattice cell; caching the 8 corner hashes gives **exact mathematical equivalence** while eliminating redundant hash evaluations.
  - *Dual-Bound Detail Rejection (`ES-005`):* Skip 3 remaining detail octaves both outside clouds (`base + detailMax < threshold`) and inside opaque cores (`base > coreThreshold`).
  - *Incremental Ray Recurrence:* Advance `pos += dPos` instead of `ro + rd * t` inside the loop.
- **Evaluation Axes:** Physical accuracy (exact for cache & conservative bounds) | Visual plausibility | GPU time (`EXT_disjoint_timer_query_webgl2`) & hash-op heatmap.
- **Known Risk / Potential Failure Mode:** On wide SIMD warps, divergent cache misses between neighboring pixels in a tile can serialize execution and increase register pressure (8 extra floats live per thread).

## 2. SKY-N — Negative-Space Guided Rendering
- **Demo:** [sky_n/index.html](sky_n/index.html)
- **Hypotheses Tested:**
  - Cooperative three-field representation: **Positive core** (`sdf < -0.15`), **Boundary shell** (`|sdf| <= 0.15`), and **Negative void** (`sdf > margin`).
  - Advance void skipping leaps directly across guaranteed empty sky while keeping fine steps exclusively near the boundary shell.
- **Evaluation Axes:** Physical accuracy (conservative when `margin > 0`) | Visual plausibility | Steps-taken heatmap & 3-field visualization.
- **Known Risk / Potential Failure Mode:** If `margin` is set to `0.0` with non-exact analytical displacement, rays can graze and clip thin wisps.

## 3. SKY-NX — Nonphysical Guided Rendering
- **Demo:** [sky_nx/index.html](sky_nx/index.html)
- **Original Hypotheses Tested:**
  - *Gradient-Steered Sampling Paths:* Gently bend ray directions along `-∇SDF` near cloud rims to pull sparse samples (8–12 steps) toward optically important silhouettes.
  - *Virtual Cloud Thickness Gain:* Compensate sparse sampling depth by scaling effective extinction (`uThick`).
  - Includes a **2D Sampling-Path Cross-Section** view (`diag = 2`) showing how rays visibly curve toward the cloud geometry as `Path Bend Strength` increases.
- **Evaluation Axes:** Physical accuracy (**deliberately nonphysical** — deviates from straight-line radiative transfer) | Visual plausibility | Computational efficiency at very low step counts (4–12).
- **Known Failure Modes (to monitor):** Excessive bend strength (`> 0.7`) causes visible "gravitational lensing" halos, silhouette inflation, and parallax warping during camera rotation.

---

## Live GPU Measurement Protocol

Open each standalone `index.html` in a WebGL2 browser and inspect the top-left HUD (`EXT_disjoint_timer_query_webgl2`). No synthetic GPU benchmark numbers are fabricated in this report. Record disproven variants and unexpected slow-downs in [../experiments/NEGATIVE_RESULTS_LOG.md](../experiments/NEGATIVE_RESULTS_LOG.md).
