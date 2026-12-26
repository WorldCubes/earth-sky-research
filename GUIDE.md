# EARTH SKY — Companion Guide: What We Built & What Happens Inside

This document explains the **EARTH SKY** research project in plain language alongside the real engineering underneath it—what exists in the repository today, how a cloud image is actually produced pixel by pixel, and how to explore or test each piece yourself.

---

## 1. What We Built So Far

Rather than jumping straight into a massive black-box shader, we built **EARTH SKY** in controlled, reproducible stages so every idea can be isolated, inspected, and measured independently.

| Stage | Location | Status | Purpose |
| :--- | :--- | :--- | :--- |
| **Phase 1–5 Research Foundation** | [README.md](README.md), [01_RESEARCH_SURVEY.md](01_RESEARCH_SURVEY.md)–[05_IMPLEMENTATION_PLAN.md](05_IMPLEMENTATION_PLAN.md) | Complete | Global survey of AAA cloud systems (*Horizon/Nubis³*, *RDR2*, *MSFS*, Frostbite/UE *Sky Atmosphere*, Unity HDRP), indie/Shadertoy methods, scientific volume rendering, and 2024–2026 Gaussian research. Catalogued **26 techniques (`ES-001`–`ES-026`)**, 7 independent rankings, and a 4-wave experimental roadmap. |
| **Studio v0.01 (Wave 1)** | [studio/EARTH_SKY_Studio_v0.01.html](studio/EARTH_SKY_Studio_v0.01.html) & [studio/src/](studio/src/) | **Frozen baseline** | Self-contained WebGL2 research studio (39.5 KiB) isolating **`EXP-01`** (uniform vs adaptive ray marching), **`EXP-04`** (Euler vs exact Beer-Lambert vs trapezoidal integration), and **`EXP-10`** (Single HG, Dual-Lobe HG + Beer-Powder, 3-Octave Multi-Scattering, Non-Exponential Clustered). Pure procedural 4-octave value noise (`fbm4`). Verified `13/13` checks. |
| **Three Independent R&D Branches** | [branches/](branches/) | Complete | Standalone WebGL2 demos exploring unconventional ideas without polluting the main studio: **`SKY-IL`** (inner-loop lattice caching & recurrence), **`SKY-N`** (positive/boundary/negative void guidance), and **`SKY-NX`** (deliberately nonphysical bent sampling paths & virtual thickness). Verified `10/10` checks. |
| **Studio v0.02 (Wave 2)** | [studio_v002/EARTH_SKY_Studio_v0.02.html](studio_v002/EARTH_SKY_Studio_v0.02.html) & [studio_v002/src/](studio_v002/src/) | **Current active studio** | Upgrades from pure procedural noise to a deterministic seeded **3D RGBA8 Noise Atlas (`ES-025`)** plus a **2D Weather Field (`ES-020`)** and isolates **`EXP-02`** (empty-space skipping: max-density mip vs conservative SDF), **`EXP-03`** (hierarchical LOD vs exact dual-bound detail rejection), and **`EXP-08`** (raw single-frame sampling sequences: uniform, white, Bayer, R2, IGN). Verified `21/21` checks. |
| **Negative Results Log** | [experiments/NEGATIVE_RESULTS_LOG.md](experiments/NEGATIVE_RESULTS_LOG.md) | Ready | Permanent log for disproven hypotheses, slow-downs, and visual artifacts so dead ends are never repeated. |

**Strict Isolation Rule:** `SPAWN` (`JEN WORLD`), `Earth Pro`, and `C:\SPAWN\Earth Sky` were never modified. `studio/` (`v0.01`) stays frozen as our historical baseline.

---

## 2. What Actually Happens Inside Studio v0.02 (Step by Step)

When you open [studio_v002/EARTH_SKY_Studio_v0.02.html](studio_v002/EARTH_SKY_Studio_v0.02.html) in a WebGL2 browser, every cloud frame goes through two stages: **startup preparation on the CPU** (deterministic from your seed) and **per-pixel rendering on the GPU**.

```mermaid
flowchart TD
  S["Weather Seed (e.g. 42) + Coverage"] --> A["3D Noise Atlas (ES-025)<br/>64³ RGBA8: 1.0 MiB"]
  S --> W["2D Weather Field (ES-020)<br/>128² RGBA8: 64 KiB"]
  W --> M["Max-Density Mip Pyramid (ES-003)<br/>8 Levels (128² down to 1²)"]
  W --> D["Conservative Periodic 2D SDF (ES-002)<br/>Exact EDT - √2·Δx safety bias"]

  C["Camera Ray per Pixel"] --> I["Ray-Slab Intersection<br/>(Cloud Base 1.6 to Top 5.0)"]
  I --> J["Sampling Offset (EXP-08)<br/>Uniform / White / Bayer / R2 / IGN"]
  J --> K{"Empty-Space Skip (EXP-02)<br/>Mip == 0 or SDF > step?"}
  M -.-> K
  D -.-> K
  K -- "Yes (Empty Sky)" --> L["Leap Forward Across Void"]
  L --> K
  K -- "No (Possible Cloud)" --> B["Base Cloud Shape Fetch<br/>Weather × Height × 3D Atlas"]
  A -.-> B
  B --> DB{"Detail Rejection (EXP-03)<br/>LOD or Exact Dual-Bound?"}
  DB -- "Skip (Empty or Opaque Core)" --> LT
  DB -- "Fetch Detail" --> E["Erode Edges with High-Freq Worley"]
  E --> LT["4-Step Sun Shadow March<br/>+ 3-Octave Multi-Scatter + Dual-Lobe HG"]
  LT --> INT["Exact Beer-Lambert Segment Integral<br/>L = S·(1 - e^-σΔt), T *= e^-σΔt"]
  INT --> TM["Composite Over Sky + ACES-like Tonemap + sRGB"]
```

### Stage A — Startup Preparation (Runs Once per Seed)

1. **Deterministic Seed (`mulberry32` PRNG):** The same seed always generates the exact same clouds, bit for bit (`sha256=45b885eedc42` for our `32³` seed-`42` verification test).
2. **3D Seamless Noise Atlas (`ES-025`):**
   - Default **`64³` RGBA8 (`1,048,576 bytes` / `1.0 MiB`)**, generated in `282.6 ms` on CPU in our Node verification check. A smaller `32³` (`128 KiB`) option is built in for bandwidth testing.
   - **Channel `R`:** Periodic Perlin-Worley cumulus base shape.
   - **Channels `G / B / A`:** Seamless inverted Worley `F1` cellular noise at 4, 8, and 12 cells — gives puffy billow structure and crisp wispy rims with just **one 3D texture fetch** instead of dozens of procedural math calls.
3. **2D Periodic Weather Field (`ES-020`, `128²` RGBA8 = `64 KiB`):**
   - Stores cloud **coverage** (`R`), **cloud type** (`G` — flat stratus vs tall cumulus), **altitude bias** (`B`), and a reserved **precipitation** channel (`A`) for future Wave 3 coupling.
   - Shaped with a contrast curve so there are genuine **clear-sky corridors** (`45.4%` empty void at default seed `42`, coverage `0.46`).
4. **Two Empty-Space Acceleration Maps (Rebuilt Whenever Coverage or Seed Changes):**
   - **Max-Density Mip Pyramid (`ES-003`, 8 levels):** Every parent texel stores the `max` of its `2×2` children. If a parent cell reads `0`, the entire region underneath is **mathematically guaranteed empty**.
   - **Conservative Periodic 2D SDF (`ES-002`):** Exact separable Felzenszwalb-Huttenlocher Euclidean Distance Transform across the wrapped world torus, then **reduced by the full cell diagonal (`√2 · Δx ≈ 0.488u`) and floored to 8-bit**. That safety margin ensures bilinear filtering and quantization **never** jump into an occupied cloud.

### Stage B — Per-Pixel Rendering on the GPU

1. **Cast a Camera Ray:** Each pixel fires a ray through the horizontal cloud slab (`y = 1.6` to `y = 5.0`).
2. **Apply Initial Step Offset (`EXP-08`):** Shifts the starting position `t₀` by a fraction of step size `Δt` using Uniform (`0.5`), White Noise, `4×4` Bayer, **R2 (Roberts plastic-constant sequence)**, or **Interleaved Gradient Noise (IGN blue-approx)**. No temporal blur is applied in `v0.02`, so you see the honest single-frame banding vs grain tradeoff.
3. **Skip Empty Space (`EXP-02`):**
   - *Blind:* marches straight across clear sky anyway.
   - *Max-Density Mip:* tests `8×8 → 4×4 → 2×2 → 1×1` cells and jumps directly to the next cell boundary when empty.
   - *Conservative SDF:* leaps horizontally by `dSafe / horizSpeed` in a single step.
4. **Shape Base Density:** Multiplies the 2D weather coverage, cloud-type height profile, and `uNoiseAtlas` base shape (or `v0.01`-style procedural `fbm4` when toggled off).
5. **Reject Unnecessary Detail Fetches (`EXP-03`):**
   - *Full Detail:* always evaluates high-frequency Worley erosion inside the weather footprint.
   - *Hierarchical LOD (`ES-004`):* skips detail outside the base cloud or beyond Nyquist distance (`dist > 24`).
   - *Dual-Bound Rejection (`ES-005`):* because erosion only **subtracts** density by up to `minDelta = -2.85 · erosionAmp`, the shader skips detail both when `baseDensity <= 0` (guaranteed empty) **and** when `baseDensity + minDelta >= 1.0` (guaranteed saturated opaque core). That produces **mathematically identical** density with fewer texture fetches.
6. **Light the Cloud (`ES-015` + `ES-016`):**
   - Takes a 4-step coarse shadow march toward the sun to estimate optical depth `τ_L`.
   - Evaluates **3-octave multi-scattering** (softens light inside thick clouds) with a **dual-lobe Henyey-Greenstein phase function** (bright forward silver lining + subtle backward glow) and **Beer-Powder rim boost**.
7. **Integrate Along the Step (`ES-006`):**
   - Uses the exact piecewise-constant Beer-Lambert segment integral: `stepT = exp(-σ·Δt)`, `acc += T·S·(1 - stepT)`, `T *= stepT` — preventing energy explosions and reducing banding at low step counts.
8. **Sky Composite & Tonemap:** Blends clouds over the sky background using remaining transmittance `T`, applies ACES-like filmic tonemapping, and converts to sRGB.

---

## 3. What Happens Inside the Other Files & Branches

- **Studio v0.01 ([studio/EARTH_SKY_Studio_v0.01.html](studio/EARTH_SKY_Studio_v0.01.html)):** Frozen reference built around pure procedural math (`fbm4`) so you can isolate **integration math (`EXP-04`)** and **lighting models (`EXP-10`)** without texture memory variables.
- **SKY-IL ([branches/sky_il/index.html](branches/sky_il/index.html)):** Tests *inner-loop* CPU/GPU savings inside each ray step — caching the 8 corners of a 3D noise cell across consecutive steps (`CellCache`), dual-bound detail skipping, and incremental ray stepping (`pos += dPos`).
- **SKY-N ([branches/sky_n/index.html](branches/sky_n/index.html)):** Visualizes a cooperative **three-field model** — positive cloud core, active boundary shell, and negative empty void — with a tunable safety margin and 3-field diagnostic overlay.
- **SKY-NX ([branches/sky_nx/index.html](branches/sky_nx/index.html)):** Deliberately **nonphysical** R&D. Gently bends rays along `-∇SDF` near cloud rims to pull sparse (4–12 step) samples toward silhouettes, scales virtual cloud thickness, and includes a live **2D sampling-path cross-section** showing the curved rays.

---

## 4. What the Diagnostic Views & Metrics Actually Show

Inside `v0.02`, the **Diagnostic View** dropdown lets you inspect the math live instead of guessing:

| View | Meaning |
| :--- | :--- |
| **Beauty Pass** | Final tonemapped sky and clouds. |
| **Active Steps Heatmap** | Blue = few density steps evaluated; Red = hit `maxSteps`. |
| **Skipped Steps Ratio Heatmap** | Red = high percentage of steps skipped via `ES-003` mip or `ES-002` SDF. |
| **Detail Noise Fetches Heatmap** | Shows where `EXP-03` LOD / Dual-Bound actually saved high-frequency 3D fetches. |
| **Transmittance (`T`)** | White = clear sky (`T=1`), Black = optically opaque cloud (`T=0`). |
| **Top-Down Weather + SDF Field** | Green/White = occupied clouds; Blue rings = conservative SDF void distance. |
| **Sampling Jitter Pattern (4× zoom)** | Raw grayscale tile of the `EXP-08` sequence (Uniform, White, Bayer, R2, IGN). |

### Epistemic Integrity: What Is Measured vs Still Pending
- **Already Measured & Verified (in Node):**
  - `v0.01`: `13/13` checks passed (`verify.mjs`).
  - `branches`: `10/10` checks passed (`verify_branches.mjs`).
  - `v0.02`: `21/21` checks passed (`verify.mjs`), including byte-identical atlas SHA-256 determinism, `0` max-mip violations across `8` levels, and `0` SDF lower-bound violations (`safetyBias=0.488u`).
- **Pending Browser Measurements (No Fake Numbers):**
  - Real GPU frame times (`EXT_disjoint_timer_query_webgl2`) and pixel RMSE/PSNR tables are **not** fabricated in docs. Open `EARTH_SKY_Studio_v0.02.html` in a WebGL2 browser and click **Run Wave 2 Matrix → Download JSON Report** to capture genuine hardware results.

---

## 5. How to Use & Explore It

1. **Open any HTML directly** (no bundler or server needed):
   - [studio/EARTH_SKY_Studio_v0.01.html](studio/EARTH_SKY_Studio_v0.01.html) (Wave 1 frozen baseline)
   - [studio_v002/EARTH_SKY_Studio_v0.02.html](studio_v002/EARTH_SKY_Studio_v0.02.html) (Wave 2 active studio)
   - [branches/sky_il/index.html](branches/sky_il/index.html), [branches/sky_n/index.html](branches/sky_n/index.html), [branches/sky_nx/index.html](branches/sky_nx/index.html)
2. **Try a quick visual check in `v0.02`:**
   - Pick **Clear-Sky Corridor (Skip Test)**, enable **Split Divider**, set Left = `Blind` / Right = `Conservative Weather SDF`, and switch Diagnostic View to **Skipped Steps Ratio Heatmap**.
   - Switch to **`EXP-03`**, set Left = `Full Detail` / Right = `Dual-Bound Rejection`, and click **Error vs Ref** to verify exact equivalence.
   - Switch to **`EXP-08`**, set **Max Steps = `8` or `16`**, and switch Diagnostic View to **Sampling Jitter Pattern** to see how R2 and IGN compare to White Noise and Bayer.
3. **Edit source & rebuild (if modifying `src/`):**
   ```powershell
   node "C:\SPAWN\EARTH_SKY_RESEARCH\studio_v002\build.mjs"
   node "C:\SPAWN\EARTH_SKY_RESEARCH\studio_v002\verify.mjs"
   ```

---

## 6. What Comes Next (Wave 3 & Wave 4)

- **Wave 3 (Real-Time Quality & Grounding):**
  - `EXP-07`: Half-res bilateral upsample + **temporal reprojection** paired with `EXP-08`'s R2/IGN jitter.
  - `EXP-11`: **Hillaire Dynamic Sky Atmosphere LUTs (`ES-017`)** for physically accurate sunrises, sunsets, ozone, and aerial perspective.
  - `EXP-12`: **Persistent 2D Cloud-Shadow Map (`ES-019`)** coupling sky shadows onto terrain/water.
  - `EXP-09`: **Cached Illumination Light Grid (`ES-014`)** removing per-step shadow marches.
- **Wave 4 (Alternative Architectures & Mobile):**
  - `EXP-05` / `EXP-13`: Analytical cloud primitives & hybrid 3D + 2D cirrus/horizon layers.
  - `EXP-06`: **WebGPU** prototype of **Volumetric Ray-Traced Gaussians (`ES-009`, SIGGRAPH 2025)**.
  - `EXP-14`: FP16 / register-pressure audit for mobile tile GPUs.
