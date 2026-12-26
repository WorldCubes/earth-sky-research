# EARTH SKY Studio v0.04 — Spherical Multi-Layer, Motion Reprojection & Cached Sun Light

> **Frozen Releases Preserved:** `studio/` (`v0.01`), `studio_v002/` (`v0.02`), and `studio_v003/` (`v0.03`) remain untouched.

## Problems Diagnosed from v0.03 Screenshots & Solved in v0.04

1. **"Empty upper sky + one long flat cloud shelf across the horizon":**
   - Replaced the flat horizontal slab with a **cancellation-free spherical planetary cloud shell** (`R_EARTH = 320 km`, cumulus `1.8–5.4 km`, altocumulus `6.4 km`, cirrus `9.5 km`). Clouds now fill the dome overhead and curve naturally toward the horizon with true perspective instead of piling into one thin horizon ribbon.
   - Replaced the 3-blob Perlin weather field with **discrete multi-scale cellular Worley cumulus islands** modulated by fronts (`5×5` hero towers + `9×9` fair-weather puffs), creating dozens of distinct, separate puffy clouds with clean blue-sky gaps between them.
2. **Lack of multi-layer sky richness:**
   - Added **3 independently toggleable cloud layers (`ES-021`)**:
     - **Layer 1 (`Cumulus 3D`):** Full volumetric ray-marched, curl-warped cumulus domes with varying island heights (`wType`).
     - **Layer 2 (`Altocumulus`):** Scattered mid-altitude mackerel puffs (`6.4 km`) with directional self-shadowing.
     - **Layer 3 (`Ice Cirrus`):** Wind-sheared high-altitude feathery ice streaks (`9.5 km`) curving across the upper sky.
3. **Washed-out default exposure:**
   - Recalibrated `physicalSky` (deep azure zenith, warm golden horizon) and coupled cloud ambient light directly to the live sky zenith/horizon colors so `Exposure = 1.00` looks rich immediately.
4. **High GPU cost at 2K+ (`15.93 ms` in v0.03 at `2248×1227`, 64 steps):**
   - Added **`EXP-09` Cached Sun Light (`ES-014`)** — a `128×128` GPU pre-pass computing 3 altitude slices of sun optical depth, replacing the 5-step inner-loop shadow march with **1 lookup**.
   - Upgraded **`EXP-07`** to **true camera-rotation motion reprojection + 3×3 neighborhood color clamping (`ES-011`)** so **16–32 steps** stay silky-smooth even while orbiting with zero reset-flash.
5. **UX Polish:**
   - Live auto-updating **Avg RM Step Score** in the top-left HUD (~every 1.2s) + on-demand **Score Steps** button.
   - Lifted bottom floating Steps/View pill bar (`bottom: 16px`) so it never clips at the bottom edge.

## Verification

Run `node build.mjs && node verify.mjs` inside `studio_v004/`. Real GPU timings (`EXT_disjoint_timer_query_webgl2`) and RMSE are measured live in your WebGL2 browser via **Run Matrix → Download JSON Report**.
