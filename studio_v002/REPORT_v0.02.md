# EARTH SKY Studio v0.02 — Wave 2 Technical Report

> **Frozen Reference Preserved:** `C:\SPAWN\EARTH_SKY_RESEARCH\studio\EARTH_SKY_Studio_v0.01.html` (unchanged).  
> **Branches Preserved:** `branches/sky_il`, `branches/sky_n`, `branches/sky_nx` (unchanged).  
> **Non-Interference:** `SPAWN` (`JEN WORLD`), `Earth Pro`, and `C:\SPAWN\Earth Sky` remain untouched.

---

## 1. Scope Delivered

Wave 2 implements [EARTH_SKY_Studio_v0.02.html](EARTH_SKY_Studio_v0.02.html) (and clean editable ES modules under `src/`), addressing `v0.01`'s primary limitation (pure procedural `fbm4`) and isolating three core efficiency & sampling experiments:

1. **`ES-025` Precomputed 3D Noise Atlas** (`64³` RGBA8 = `1.00 MiB`, or toggleable `32³` = `128 KiB`) — deterministic seed-generated periodic Perlin-Worley base shape (`R`) + inverted Worley `F1` octaves (`G/B/A`, frequencies 4/8/12), plus toggle back to `v0.01`-style procedural `fbm4` for honest ALU vs bandwidth testing.
2. **`EXP-02` Empty-Space Skipping (`ES-003` vs `ES-002`)** — blind slab march vs **2D Max-Density Mip Pyramid** (`textureLod` hierarchy 8×8 → 4×4 → 2×2 → 1×1) vs **Periodic 2D Conservative Euclidean Distance Field (SDF)** built with a separable Felzenszwalb-Huttenlocher squared EDT on the torus.
3. **`EXP-03` Hierarchical & Dual-Bound Rejection (`ES-004` vs `ES-005`)** — full detail evaluation vs LOD/Nyquist skipping (`ES-004`) vs mathematically exact **Dual-Bound Rejection** (`ES-005`).
4. **`EXP-08` Sampling Sequences (`ES-012`)** — raw single-frame comparison (no temporal blur hiding artifacts) of Uniform, White Noise, `4×4` Bayer, **R2 Low-Discrepancy (plastic constant)**, and **Interleaved Gradient Noise (IGN blue-approx)**.

## 2. Mathematical Proofs & Conservative Guarantees

### `ES-003` — Max-Density Mip Soundness
Each parent texel at level $\ell$ stores $\max$ of its $2\times 2$ children at level $\ell-1$ over the active weather mask. By induction, `mip[l] == 0` **strictly guarantees** zero cloud density inside the entire $2^\ell \times 2^\ell$ cell.

### `ES-002` — Conservative Periodic SDF Lower Bound
For world cell width $\Delta x$, the exact torus Euclidean distance $d_{\text{raw}}$ is reduced by the full cell diagonal ($\sqrt{2}\,\Delta x \approx 1.42\,\Delta x$) and **floored** to 8-bit quantization:
$$d_{\text{safe}} = \frac{\lfloor \min(d_{\max}, \max(0, d_{\text{raw}} - 1.42\,\Delta x)) / d_{\max} \cdot 255 \rfloor}{255} d_{\max}$$
This prevents bilinear interpolation or byte rounding from ever overestimating distance into an occupied cloud cell.

### `ES-005` — Exact Dual-Bound Rejection
In `sampleCloudDensity`, the detail erosion term satisfies:
$$\text{erosionAmp} = 0.24(1 - 0.45h), \quad (1 - \text{detail}) \in [0, 1]$$
Thus detail can strictly only decrease `baseDensity` by at most $2.85 \cdot \text{erosionAmp}$:
- If `baseDensity <= 0.0`, final density is guaranteed `0.0` (empty skip).
- If `baseDensity - 2.85 * erosionAmp >= 1.0`, final density is guaranteed saturated `1.0` (opaque core skip).

Skipping the detail 3D texture fetch in either branch produces **mathematically identical** density output.

## 3. Verification & Honest Measurement Status

- **Automated CPU/Math Verification (`verify.mjs`):** **21/21 checks passed** (measured in Node on this machine):
  - `32³` atlas determinism: `sha256=45b885eedc42` (byte-identical across runs for seed `42`; differs for seed `99`).
  - `64³` RGBA8 atlas (`1,048,576 bytes`): `282.6 ms` CPU generation time.
  - Default weather field (`128²`, coverage `0.46`, seed `42`): `45.4%` empty clear-sky void available for skipping.
  - `ES-003` Max-Density Mip Pyramid: `0` violations across all `8` mip levels.
  - `ES-002` Conservative Periodic SDF: `0` lower-bound violations (`safetyBias=0.488u` subtracted and byte-floored).
  - Standalone bundle: `EARTH_SKY_Studio_v0.02.html` (`66,719 bytes`), zero external deps, no stray ES imports, all `26` techniques embedded.
  - Frozen `v0.01` baseline verified present and untouched.
- **Live GPU Timings & Image RMSE:** Must be captured inside a WebGL2 browser via **Run Wave 2 Matrix** → **Download JSON Report**. No synthetic GPU timings or RMSE numbers are fabricated here.

## 4. Known Limitations

- `EXP-02` currently accelerates in the horizontal 2D weather domain (`ES-002`/`ES-003`). Full 3D vertical overhangs and arches (like *Nubis³*) will need a 3D brick map or 3D SDF once hero voxel shapes are added.
- `EXP-08` shows raw single-frame jitter intentionally; pairing `R2`/IGN with Wave 3 temporal reprojection (`EXP-07`) is where perceptual quality leaps.
- The procedural `fbm4` toggle shares the same weather mask and dual-lobe lighting so ALU vs texture-fetch differences remain isolated.

## 5. Recommended Next Experiments (Wave 3)

1. **`EXP-07` Temporal Reprojection + Half-Res Bilateral Upsample (`ES-011`, `ES-023`)** paired directly with `EXP-08`'s R2/IGN jitter.
2. **`EXP-11` Hillaire Dynamic Sky Atmosphere LUTs (`ES-017`)** replacing the analytic gradient sky background.
3. **`EXP-12` Persistent 2D Cloud-Shadow Map (`ES-019`)** reusing the existing `uWeather` / density pass.
4. **Live GPU Benchmark Pass** comparing `v0.01`, `v0.02`, `SKY-IL`, `SKY-N`, and `SKY-NX` on identical hardware and recording any disproven hypotheses in `../experiments/NEGATIVE_RESULTS_LOG.md`.
