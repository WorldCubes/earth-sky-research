# Phase 2 — EARTH SKY Atmospheric Technique Library

All 26 catalogued techniques (`ES-001`–`ES-026`) span the full research taxonomy. Each entry separates **[Established]**, **[Published]**, and **[Hypothesis]** claims.

---

### ES-001 — Adaptive Ray Marching (Distance & Transmittance Driven)
- **Source / Date:** General volume rendering; popularized in real-time clouds by Schneider (2015) & Bauer (2019).
- **Mathematical Principles:** Step size $\Delta t(t)$ grows with distance $t$ from camera and when transmittance $T(t) \to 0$ or local density gradient is small.
- **Algorithm:** Use coarse probe steps in empty regions; on density hit, step back and switch to fine steps; terminate early when $T < \epsilon$ (e.g. 0.01).
- **Why It Helps:** Concentrates arithmetic on optically active boundaries and near-field silhouettes.
- **Compute / Memory:** Medium-Low ALU; ~0 extra memory.
- **GPU / Visual Limits:** Branch divergence within warps on mobile/tile GPUs; potential thin-wisp skipping if coarse step is too large.
- **Published Evidence:** **[Established]** Standard in AAA engines; exact savings depend on scene coverage.
- **Licence / Availability:** Public mathematical method; clean-room implementation.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** High — drop-in upgrade for any ray-marched sky pass.
- **Verification:** `EXP-01` — compare fixed vs adaptive step error at equal GPU time.

### ES-002 — Conservative Empty-Space Skipping (SDF Sphere Tracing)
- **Source / Date:** Hart (1996); applied to real-time voxel clouds in *Nubis³* (Schneider, SIGGRAPH 2023).
- **Mathematical Principles:** If $d(\mathbf{x})$ is a valid lower bound on distance to non-zero density, advancing $\mathbf{x} \leftarrow \mathbf{x} + d(\mathbf{x})\mathbf{r}$ cannot skip cloud matter.
- **Algorithm:** Query coarse compressed 3D SDF; jump by $d$ until $d < \tau$, then switch to fine density marching.
- **Why It Helps:** Eliminates wasted noise evaluations in clear sky and inter-cloud gaps.
- **Compute / Memory:** Low ALU per jump; 1–16 MB for 3D SDF texture (smaller if coarse 2D heightfield/weather-SDF).
- **GPU / Visual Limits:** Requires precomputed/updated SDF; dynamic weather requires fast async SDF rebuild or conservative dilation.
- **Published Evidence:** **[Published]** *Nubis³* achieved ~2.2–4 ms console cloud ray-march cost with compressed SDFs + 3D noise up-rezzing.
- **Licence / Availability:** Concept is open; *Nubis Voxel Cloud Pack* has its own terms (clean-room SDF builder recommended).
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓ (2D/coarse 3D SDF)
- **SPAWN Integration:** High — especially 2D weather-map SDF for fast WebGL2 skipping.
- **Verification:** `EXP-02` — measure step reduction and frame time vs uniform marching.

### ES-003 — Hierarchical Max-Density Mip / Brick Skipping
- **Source / Date:** Scientific volume rendering (Octree / 3D Mip-pyramid empty-space skipping).
- **Mathematical Principles:** A parent cell's maximum density is $\max(\text{children})$; if zero, the entire cell is mathematically guaranteed empty.
- **Algorithm:** Traverse 2D weather-coverage mipmap or 3D brick grid using DDA or mip-level stepping before evaluating noise.
- **Why It Helps:** Trivial to update dynamically when weather changes (unlike exact Euclidean SDFs).
- **Compute / Memory:** Very low ALU; +14% (3D mip) or +33% (2D mip) memory over base coverage texture.
- **GPU / Visual Limits:** More conservative than SDF (takes more steps near curved edges).
- **Published Evidence:** **[Established]** Widely used in medical/scientific GPU volume renderers.
- **Licence / Availability:** Public algorithm.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — dynamic weather safe and tiny memory footprint.
- **Verification:** `EXP-02` — compare mip-skipping vs SDF skipping on animated weather.

### ES-004 — Hierarchical Noise Evaluation (Frequency-Band LOD)
- **Source / Date:** Perlin/Worley fBM practices; Schneider (2015, 2023).
- **Mathematical Principles:** High-frequency octaves are attenuated below Nyquist limit at distance and vanish when base shape density is below a safe margin.
- **Algorithm:** Evaluate cheap base shape first. Only evaluate detail octaves if `baseDensity > -detailAmplitude` and pixel footprint supports the frequency.
- **Why It Helps:** **[Hypothesis]** Cuts 40–70% of 3D texture fetches in typical partly cloudy skies.
- **Compute / Memory:** Saves 3D texture bandwidth; 0 extra memory.
- **GPU / Visual Limits:** Needs conservative erosion threshold to avoid popping at cloud rims.
- **Published Evidence:** **[Established]** Core optimization in *Horizon Zero Dawn* and *Nubis³*.
- **Licence / Availability:** Public method.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — zero structural changes required.
- **Verification:** `EXP-03` — track texture fetches skipped and SSIM vs full evaluation.

### ES-005 — Dual-Bound Density Rejection
- **Source / Date:** Interval arithmetic / conservative density bounds (original synthesis for `EARTH SKY`).
- **Mathematical Principles:** Track lower and upper bounds `[d_min, d_max]` for the erosion/detail term; reject immediately if `base + d_max <= 0`, and accept saturated core if `base + d_min >= 1`.
- **Algorithm:** Before sampling expensive detail noise or lighting, check both empty rejection and opaque-core saturation bounds.
- **Why It Helps:** **[Hypothesis]** Skips detail noise both *outside* clouds and *deep inside* optically dense cores.
- **Compute / Memory:** Negligible ALU (2 comparisons); 0 extra memory.
- **GPU / Visual Limits:** Requires exact bound calibration for custom shaping curves.
- **Published Evidence:** **[Hypothesis]** Unbenchmarked specifically as dual-bound cloud rejection.
- **Licence / Availability:** Original `EARTH SKY` formulation.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — mathematically exact equivalence.
- **Verification:** `EXP-03` — verify bit-near-identical output (`RMSE < 1e-4`) vs baseline.

### ES-006 — Analytical / Polynomial Segment Integration
- **Source / Date:** Classic volumetric rendering; popularized in modern Shadertoy cloud shaders (Sebastien Hillaire / Wrenninge energy-conserving integration).
- **Mathematical Principles:** Over a step $\Delta t$ with constant scattering $S$ and extinction $\sigma$:
  $$L_{\text{int}} = \frac{S - S e^{-\sigma \Delta t}}{\sigma} = S \cdot \frac{1 - T_{\text{step}}}{\sigma}$$
  For linear density $\sigma(u) = \sigma_0 + (\sigma_1 - \sigma_0)u$, optical depth is exact: $\tau = \frac{\sigma_0 + \sigma_1}{2}\Delta t$.
- **Algorithm:** Replace naive `acc += S * dt * T` with exact Beer-Lambert segment integral.
- **Why It Helps:** Eliminates energy explosion and banding at large step sizes with near-zero extra cost.
- **Compute / Memory:** +1 `exp` and division (guarded for $\sigma \to 0$); 0 memory.
- **GPU / Visual Limits:** Requires tiny $\sigma$ epsilon guard (`max(sigma, 1e-5)`).
- **Published Evidence:** **[Established]** Hillaire (Frostbite/UE) standard; removes banding at low sample counts.
- **Licence / Availability:** Public mathematical identity.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — immediate visual quality win.
- **Verification:** `EXP-04` — compare banding error at 8, 16, 32, and 64 steps.

### ES-007 — Pre-Integrated Volume Rendering (2D LUT)
- **Source / Date:** Engel, Kraus & Ertl (2001), *High-Quality Pre-Integrated Volume Rendering*.
- **Mathematical Principles:** Precompute $I(s_0, s_1) = \int_0^1 C((1-u)s_0 + u s_1) e^{-\int \tau} du$ into a 2D texture indexed by front and back scalar values.
- **Algorithm:** Single 2D texture lookup replaces piecewise approximation of transfer function across a segment.
- **Why It Helps:** Preserves sharp density/color transitions even with coarse ray-march steps.
- **Compute / Memory:** 1 texture fetch; `128×128` RGBA16F = 128 KB.
- **GPU / Visual Limits:** Assumes monotonic/linear scalar variation across the segment.
- **Published Evidence:** **[Established]** Foundational in scientific/medical visualization.
- **Licence / Availability:** Public algorithm.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Medium — useful for stylized or high-contrast atmospheric ramps.
- **Verification:** `EXP-04` — test on sharp storm-anvil density ramps.

### ES-008 — Analytical Cloud Primitives (Ellipsoids / Capsules / Lobes)
- **Source / Date:** Classic impostor/blobby volume rendering; revitalized alongside modern neural/Gaussian primitives.
- **Mathematical Principles:** Ray-ellipsoid intersection yields exact entry/exit parameters `[t0, t1]` and closed-form Gaussian/polynomial optical depth along the chord.
- **Algorithm:** Compose cumulus clouds from small clusters of analytical density primitives perturbed slightly with screen/world detail.
- **Why It Helps:** Zero empty-space marching; exact analytical transmittance per primitive.
- **Compute / Memory:** Very low ALU; tiny uniform/buffer of primitive specs.
- **GPU / Visual Limits:** Can look "blobby" without careful silhouette perturbation or layering.
- **Published Evidence:** **[Established]** Proven ultra-fast in flight sims and mobile skies.
- **Licence / Availability:** Public mathematics.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓✓
- **SPAWN Integration:** High — strong mobile/distant-cloud tier.
- **Verification:** `EXP-05` — benchmark primitive cloud bank vs ray-marched noise bank.

### ES-009 — Volumetric Ray-Traced Gaussian Primitives
- **Source / Date:** *"Don't Splat your Gaussians"* (Meta Reality Labs & USI Lugano, SIGGRAPH 2025).
- **Mathematical Principles:** 3D anisotropic Gaussian kernels define continuous participating media; ray-Gaussian integral yields closed-form analytical transmittance using the error function (`erf`).
- **Algorithm:** BVH or screen-tile culling over Gaussian list + analytical transmittance & multi-scattering integration.
- **Why It Helps:** Replaces gigabyte-scale `1024³` voxel grids with a few thousand primitives (<1 MB).
- **Compute / Memory:** High efficiency for hero/sparse clouds; <1–4 MB per cloud asset.
- **GPU / Visual Limits:** Sorting/BVH overhead on WebGL2; ideal for WebGPU compute.
- **Published Evidence:** **[Published]** SIGGRAPH 2025 demonstrated Disney Cloud reconstruction using a few thousand Gaussians at a fraction of a megabyte.
- **Licence / Availability:** Research paper (check repo licence before reuse; clean-room math implementation).
- **Compatibility:** WebGL2 Partial | WebGPU ✓ | Mobile Partial
- **SPAWN Integration:** Medium (long-term R&D for WebGPU hero clouds).
- **Verification:** `EXP-06` — build minimal WebGL2/WebGPU 64-Gaussian cloud prototype.

### ES-010 — Hybrid Physics-Optical Gaussian Clouds (*GauSmoke*)
- **Source / Date:** *GauSmoke* (SIGGRAPH 2026).
- **Mathematical Principles:** Couples divergence-free advection/velocity fields directly to Gaussian primitive positions, covariances, and densities.
- **Algorithm:** Lightweight CPU/compute advection updates primitive parameters each frame instead of baking 3D voxel grids.
- **Why It Helps:** Enables real-time morphing dynamic clouds with temporal coherence.
- **Compute / Memory:** Medium compute; compact primitive buffers.
- **GPU / Visual Limits:** Requires stable covariance regularization during strong shear.
- **Published Evidence:** **[Published]** SIGGRAPH 2026 venue publication.
- **Licence / Availability:** Research paper; clean-room advection concept.
- **Compatibility:** WebGL2 Partial | WebGPU ✓ | Mobile Partial
- **SPAWN Integration:** Low-Medium (future dynamic weather R&D).
- **Verification:** `EXP-06` — extend Gaussian prototype with curl-noise advection.

### ES-011 — Temporal Reprojection & Checkerboard / Sub-Res Amortization
- **Source / Date:** *Horizon Zero Dawn* (2015), *RDR2* (2019), *MSFS* (2020/2024).
- **Mathematical Principles:** Reproject previous frame's cloud color/transmittance using camera rotation/translation + parallax depth; blend with EMA (`alpha` ~0.05–0.15) and neighborhood clamping.
- **Algorithm:** Render 1/4 or 1/16 of pixels per frame (e.g. `4×4` Bayer or blue-noise pattern), reconstruct full resolution over 16 frames.
- **Why It Helps:** Multiplies effective sample count by 4×–16× with minimal per-frame cost.
- **Compute / Memory:** Low ALU; 2–3 ping-pong RGBA16F history textures.
- **GPU / Visual Limits:** Ghosting during rapid camera pans or fast wind; disocclusion artifacts near foreground geometry.
- **Published Evidence:** **[Established]** Essential to nearly every AAA 30–60 fps volumetric cloud engine.
- **Licence / Availability:** Public technique.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — biggest single frame-budget multiplier.
- **Verification:** `EXP-07` — measure ghosting and variance vs native frame rendering.

### ES-012 — Spatiotemporal Blue Noise (STBN) & R2 Jittering
- **Source / Date:** Wolfe et al. (NVIDIA STBN, 2022); Martin Roberts (R2 low-discrepancy sequence, 2018).
- **Mathematical Principles:** Pushes quantization/sampling error into high spatial *and* temporal frequencies where human vision and TAA filters attenuate it best.
- **Algorithm:** Offset ray start $t_0$ by `t0 += stepSize * stbn(pixel, frame)`.
- **Why It Helps:** Removes banding at low step counts without introducing snowy white-noise static.
- **Compute / Memory:** 1 tiny 2D/3D texture fetch (`64×64` or `128×128`).
- **GPU / Visual Limits:** Must pair with temporal accumulation or bilateral filter for best quality.
- **Published Evidence:** **[Established]** Widely used in real-time ray marching and path tracing.
- **Licence / Availability:** NVIDIA STBN (check licence); R2 sequence is pure math.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — trivial drop-in.
- **Verification:** `EXP-08` — compare white noise vs Bayer vs R2 vs Blue Noise at 16 steps.

### ES-013 — Filter-Adapted Sampling
- **Source / Date:** Reconstruction-aware sampling (original `EARTH SKY` synthesis).
- **Mathematical Principles:** Match sampling jitter kernel directly to the downstream temporal/spatial reconstruction filter's frequency response.
- **Algorithm:** Use variance-guided weighting where high-gradient edges receive tighter clamping and extra local samples while flat cloud interiors rely more on temporal history.
- **Why It Helps:** **[Hypothesis]** Reduces both blur and ghosting at identical average sample count.
- **Compute / Memory:** Low ALU; uses existing history variance channel.
- **GPU / Visual Limits:** Sensitive to tuning of variance threshold.
- **Published Evidence:** **[Hypothesis]** Requires studio A/B testing.
- **Licence / Availability:** Original `EARTH SKY` research.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** High.
- **Verification:** `EXP-08` — evaluate edge sharpness + temporal flicker metric.

### ES-014 — Cached Illumination / Asynchronous Voxel Light Grid
- **Source / Date:** *Nubis³* (Schneider, SIGGRAPH 2023).
- **Mathematical Principles:** Incident sunlight transmittance changes more slowly than high-frequency density silhouettes; store coarse transmittance in a 3D grid refreshed incrementally over several frames.
- **Algorithm:** Replace per-step 6-tap shadow ray march with 1 trilinear fetch into the cached light volume.
- **Why It Helps:** Eliminates the inner shadow-march loop (often 40–60% of total ALU/texture cost).
- **Compute / Memory:** Massive ALU reduction; ~0.5–4 MB for coarse `128×128×32` or `64×64×16` R16F/RGBA8 light grid.
- **GPU / Visual Limits:** Slight lighting lag during sudden sun/weather jumps unless invalidated.
- **Published Evidence:** **[Published]** Used in *Nubis³* to keep console lighting affordable.
- **Licence / Availability:** Public concept.
- **Compatibility:** WebGL2 ✓ (slice-updated 2D atlas/3D tex) | WebGPU ✓ | Mobile ✓ (2D cloud-shadow/light map)
- **SPAWN Integration:** High.
- **Verification:** `EXP-09` — compare per-step light march vs cached light grid.

### ES-015 — Multi-Scattering Octaves (Wrenninge / Frostbite Approximation)
- **Source / Date:** Wrenninge et al. (2013), *Oz: The Great and Volumetric*; Hillaire (2016/2020).
- **Mathematical Principles:** Sum $N$ octaves (typically 2–4) with attenuated extinction $\sigma_n = \sigma_0 b^n$, attenuated contribution $a^n$, and softened phase eccentricity $g_n = g_0 c^n$.
- **Algorithm:** Simple loop over 3 octaves evaluating Beer's law and dual-lobe HG using a single pre-marched optical depth $\tau$.
- **Why It Helps:** Captures soft, luminous multiple scattering inside thick cumulus clouds at almost zero extra texture cost.
- **Compute / Memory:** ~10–15 FLOPs per sample; 0 extra memory.
- **GPU / Visual Limits:** Empirical approximation (requires tuning `a, b, c` for physical plausibility).
- **Published Evidence:** **[Established]** Industry standard across film and AAA games.
- **Licence / Availability:** Public mathematics.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High.
- **Verification:** `EXP-10` — compare single scattering vs 3-octave approximation vs Beer-Powder.

### ES-016 — Dual-Lobe Henyey-Greenstein + Beer-Powder Effect
- **Source / Date:** Schneider (2015); Unity HDRP `VolumetricCloudsUtilities.hlsl`.
- **Mathematical Principles:** $P_{\text{dual}}(\theta) = w P_{HG}(\theta, g_1) + (1-w) P_{HG}(\theta, -g_2)$; powder term $P_p = 1 - e^{-2\sigma d}$ boosts backscattered light near thin outer rims.
- **Algorithm:** Multiply direct sunlight term by dual-lobe phase and Beer-Powder factor.
- **Why It Helps:** Produces iconic silver linings and bright volumetric rims with minimal math.
- **Compute / Memory:** ~12 FLOPs; 0 memory.
- **GPU / Visual Limits:** Can over-brighten edges when viewed directly away from the sun if not view-angle attenuated.
- **Published Evidence:** **[Established]** Core of *Horizon* and Unity HDRP clouds.
- **Licence / Availability:** Public mathematics.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High.
- **Verification:** `EXP-10` — angle sweep benchmark looking toward/away from sun.

### ES-017 — Hillaire Dynamic Sky Atmosphere LUTs
- **Source / Date:** Sébastien Hillaire, EGSR 2020 (*"A Scalable and Production Ready Sky–and Atmosphere Rendering Technique"*); Unreal Engine `Sky Atmosphere`.
- **Mathematical Principles:** Separates optical transmittance $T(r, \mu)$, isotropic multi-scattering $\Psi_{ms}(r, \mu_s)$, and sky-view radiance into compact 2D LUTs plus a 3D aerial-perspective froxel LUT.
- **Algorithm:** Update small LUTs (`256×64` transmittance, `32×32` multi-scatter, `192×108` sky-view) whenever sun/atmosphere parameters change; sample once per sky pixel.
- **Why It Helps:** Physically accurate Rayleigh + Mie + Ozone + multiple scattering from ground to orbit at negligible per-pixel cost.
- **Compute / Memory:** Very low per-pixel ALU; <2 MB total LUT memory.
- **GPU / Visual Limits:** Horizon discontinuity requires careful non-linear latitude mapping in Sky-View LUT.
- **Published Evidence:** **[Established]** Production backbone of UE 4.26+ / UE5.
- **Licence / Availability:** Public paper & equations; clean-room WebGL2/WebGPU shader.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — far superior to static gradients or legacy Bruneton 4D LUTs.
- **Verification:** `EXP-11` — sunset/zenith/space-view accuracy and timing.

### ES-018 — Fast Optical-Depth Integration (Chapman Approximation)
- **Source / Date:** Chapman (1931); real-time approximations by Schüler / O'Neil.
- **Mathematical Principles:** Approximates the exponential-atmosphere optical depth integral along a slanted planetary ray analytically without ray marching.
- **Algorithm:** Closed-form expression using `erfc` approximation or rational polynomial.
- **Why It Helps:** Instant transmittance for sky/sun disc queries when LUTs are unavailable or memory-constrained.
- **Compute / Memory:** Very low ALU; 0 memory.
- **GPU / Visual Limits:** Assumes single exponential scale height (needs adjustment for ozone layer).
- **Published Evidence:** **[Established]** Well-known analytical atmosphere approximation.
- **Licence / Availability:** Public math.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓✓
- **SPAWN Integration:** High (especially mobile fallback).
- **Verification:** `EXP-11` — compare error vs numerical transmittance LUT.

### ES-019 — Persistent 2D Cloud-Shadow & Ground-Coupling Map
- **Source / Date:** Standard AAA practice (*RDR2*, *Horizon*, *MSFS*).
- **Mathematical Principles:** Project cloud optical depth along sun direction into a world-space 2D shadow texture aligned to the cloud layer.
- **Algorithm:** Render/update a low-res (`256×256`–`512×512`) shadow map from the cloud layer once per frame (or amortized); sample on terrain, fog, and water.
- **Why It Helps:** Connects sky and world with dramatic rolling cloud shadows for <0.2 ms.
- **Compute / Memory:** Very low; 0.25–1 MB.
- **GPU / Visual Limits:** Single-height projection slightly smears tall cumulonimbus shadows at low sun angles.
- **Published Evidence:** **[Established]** Used across AAA open-world engines.
- **Licence / Availability:** Public method.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High — instantly grounds the atmosphere in the scene.
- **Verification:** `EXP-12` — visual & timing check with rolling cumulus.

### ES-020 — Persistent Weather Fields (Multi-Channel State Texture)
- **Source / Date:** *Horizon Zero Dawn* (2015), *RDR2* (2019), *MSFS* (2020).
- **Mathematical Principles:** Encode coverage, cloud type (cumulus/stratus/cumulonimbus), wetness/precipitation, and wind advection in a persistent RGBA 2D field.
- **Algorithm:** Advect and evolve deterministically from a weather seed + simulation time; reuse identically for clouds, shadows, rain, and fog.
- **Why It Helps:** Guarantees deterministic, reproducible weather with coherent multi-system coupling.
- **Compute / Memory:** Minimal; 0.25–1 MB (`256×256` or `512×512`).
- **GPU / Visual Limits:** Tile seams require periodic wrap or domain warping.
- **Published Evidence:** **[Established]** Core of dynamic open-world weather.
- **Licence / Availability:** Public architecture.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High.
- **Verification:** `EXP-12` — verify deterministic seed replay across frames.

### ES-021 — Hybrid Volumetric + Rasterised Impostor Layers
- **Source / Date:** Flight simulator & mobile engine hybrid architectures.
- **Mathematical Principles:** Use full 3D ray marching for near/mid-field dynamic clouds, high-altitude cirrus as a single analytical/2D layer, and distant horizon banks as cached impostors/billboards.
- **Algorithm:** Layer-split by altitude and distance; composite back-to-front with shared aerial perspective.
- **Why It Helps:** **[Hypothesis]** Cuts far-field pixel cost dramatically since horizon pixels cover huge optical distances.
- **Compute / Memory:** Low-Medium; small atlas/2D cirrus texture.
- **GPU / Visual Limits:** Needs smooth cross-fade at layer boundaries.
- **Published Evidence:** **[Established]** Common in flight sims and mobile games.
- **Licence / Availability:** Public architecture.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓✓
- **SPAWN Integration:** Very High.
- **Verification:** `EXP-13` — compare full 3D cirrus+horizon vs hybrid layer split.

### ES-022 — Shader Arithmetic & Register Pressure Optimization
- **Source / Date:** General GPU optimization; mobile tile-based renderer guidelines (ARM/Qualcomm/Apple).
- **Mathematical Principles:** Minimize live registers (prefer `mediump`/FP16 for colors, coverage, transmittance; reserve FP32 for planetary ray positions), replace `pow()` with multiplies, hoist invariants outside loops.
- **Algorithm:** Audit ALU/register footprint per shader pass; pack noise channels into RGBA textures; use fast `exp2()` with `log2(e)` pre-multiplied.
- **Why It Helps:** Improves occupancy on mobile/integrated GPUs and reduces power draw.
- **Compute / Memory:** Direct ALU/occupancy gain; 0 extra memory.
- **GPU / Visual Limits:** FP16 planetary positions overflow or lose precision—keep ray math FP32.
- **Published Evidence:** **[Established]** Documented in GPU vendor optimization guides.
- **Licence / Availability:** Public engineering practice.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓✓
- **SPAWN Integration:** High.
- **Verification:** `EXP-14` — FP16 vs FP32 lighting error & timing check.

### ES-023 — Computational Reuse Across Rays (Half/Quarter-Res Bilateral Upsample)
- **Source / Date:** Standard real-time post/volume rendering.
- **Mathematical Principles:** Cloud radiance is largely low-frequency; depth-aware bilateral upsampling preserves crisp foreground geometry silhouettes while computing clouds at 0.25× pixel count.
- **Algorithm:** Render clouds at half-res (or quarter-res); upsample with depth-edge rejection against scene depth buffer.
- **Why It Helps:** Up to 4× raw fragment reduction before temporal amortization.
- **Compute / Memory:** Very low; 0.25× render target.
- **GPU / Visual Limits:** Thin silhouettes (wires, foliage) require careful alpha/depth edge fallback.
- **Published Evidence:** **[Established]** Widely used in AAA and WebGL engines.
- **Licence / Availability:** Public technique.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Very High.
- **Verification:** `EXP-07` — combined with temporal reprojection.

### ES-024 — Epipolar / Radial Sky-Ray Reuse
- **Source / Date:** Engelhardt & Dachsbacher (2010), *Epipolar Sampling for Shadows and Crepuscular Rays*.
- **Mathematical Principles:** Sun/sky lighting gradients vary smoothly along epipolar lines radiating from the sun's screen position.
- **Algorithm:** Sample densely near depth discontinuities along radial lines from sun; interpolate smooth regions.
- **Why It Helps:** Drastically accelerates volumetric god rays / crepuscular shafts.
- **Compute / Memory:** Low; small 1D/2D epipolar buffer.
- **GPU / Visual Limits:** Less effective when sun is directly overhead or behind camera (singularities).
- **Published Evidence:** **[Established]** Proven in volumetric light-shaft passes.
- **Licence / Availability:** Public algorithm.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** Medium — great for sunbeam/crepuscular shaft pass.
- **Verification:** Future `EXP-15` extension.

### ES-025 — Precomputed Curl-Warped Cloud Noise Atlas (Channel Packing)
- **Source / Date:** *Horizon* (2015) / procedural texture packing.
- **Mathematical Principles:** Bake seamless 3D Perlin-Worley + 3 Worley octaves into one RGBA 3D texture (`128³`) and detail Worley into one RGB 3D texture (`32³`).
- **Algorithm:** Generate once at startup deterministically from seed; sample with single fetch per octave group.
- **Why It Helps:** Eliminates expensive runtime procedural noise math during ray marching.
- **Compute / Memory:** High runtime savings; ~8 MB (`128³` RGBA8) or ~1 MB (`64³` RGBA8 for mobile).
- **GPU / Visual Limits:** Memory bandwidth on very low-end mobile if `128³` is uncompressed.
- **Published Evidence:** **[Established]** Standard in *Horizon*, *RDR2*, and *Unity HDRP*.
- **Licence / Availability:** Public procedural generation.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓ (`64³`)
- **SPAWN Integration:** Very High.
- **Verification:** `EXP-01` baseline asset.

### ES-026 — Non-Exponential Free-Flight / Clustered Media Attenuation (Research Direction)
- **Source / Date:** Bitterli et al. (2018), *A Radiative Transfer Framework for Non-Exponential Media*; Wrenninge (2013).
- **Mathematical Principles:** Real clouds exhibit correlated droplet clustering; modeling transmittance as a weighted sum of exponentials (or rational decay) captures realistic soft shadows without heavy multi-bounce tracing.
- **Algorithm:** Replace single `exp(-tau)` with parameterized 2-term sum `w*exp(-tau) + (1-w)*exp(-k*tau)`.
- **Why It Helps:** **[Hypothesis]** Richer internal cloud contrast and soft translucency for ~3 extra FLOPs.
- **Compute / Memory:** Negligible ALU; 0 extra memory.
- **GPU / Visual Limits:** Needs energy conservation check against reference path tracer.
- **Published Evidence:** **[Published]** Theoretical foundation in offline rendering (Bitterli et al., 2018).
- **Licence / Availability:** Public theory.
- **Compatibility:** WebGL2 ✓ | WebGPU ✓ | Mobile ✓
- **SPAWN Integration:** High (low-cost shading experiment).
- **Verification:** `EXP-10` — compare alongside multi-scattering octaves.
