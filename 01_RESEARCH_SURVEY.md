# Phase 1 — Global Atmospheric & Volumetric Rendering Research Survey

## 1. AAA Games & Real-Time Engines

### 1.1 Guerrilla Games — *Horizon Zero Dawn*, *Forbidden West*, and *Nubis³*
- **Sources:** Andrew Schneider & Nathan Vos, SIGGRAPH 2015 (*Advances in Real-Time Rendering*); Andrew Schneider, SIGGRAPH 2023 (*"Nubis, Cubed: Methods (and madness) to model and render immersive real-time voxel-based clouds"*).
- **Key Findings [Established]:**
  - **Nubis (2015):** 2.5D weather maps + height profiles + tiled 3D Perlin-Worley / Worley noise + dual-lobe Henyey-Greenstein + Beer-Powder lighting + temporal reprojection.
  - **Nubis³ (2023):** Evolved to true 3D voxel grids (e.g. `512×512×64`, ~16.8 MB compressed) storing structural profiles (depth inside cloud, detail type, density scale) rather than full-resolution density. Real-time ray marching "up-rezzes" these with 3D tiling noise on the fly.
  - **Acceleration:** Uses compressed Signed Distance Fields (SDFs) for empty-space skipping, keeping console ray-marching cost bounded at **[Published]** ~2.2–4 ms on console hardware.
  - **Lighting:** Asynchronously updated voxel light cache avoids per-step multi-scattering shadow marches; captures dark edges and inner glow.
  - **Availability:** Guerrilla released the companion *Nubis Voxel Cloud Pack* (sample NVDFs, OpenVDB grids, Houdini HDAs).

### 1.2 Rockstar North — *Red Dead Redemption 2*
- **Source:** Fabian Bauer, SIGGRAPH 2019 (*"Creating the Atmospheric World of Red Dead Redemption 2: A Complete and Integrated Solution"*).
- **Key Findings [Established]:**
  - Unified, end-to-end atmospheric pipeline where sky, volumetric fog, clouds, and weather share a single energy-conserving lighting model targeting 30 fps consoles.
  - Distinctive **anvil-shaped cumulonimbus** storm formations driven by dynamic weather state rather than looping skyboxes.
  - Precomputed Rayleigh/Mie scattering lookup tables with multiple-scattering approximations to prevent sunrise/sunset blowouts.
  - Heavy reliance on multi-resolution rendering, temporal reprojection, and amortization across frames.

### 1.3 Asobo Studio — *Microsoft Flight Simulator (2020 & 2024)*
- **Sources:** Public developer disclosures (2020–2024) and community technical analyses.
- **Key Findings [Established]:**
  - Global meteorological data (via Meteoblue) ingested into a 3D multi-layered grid spanning up to ~65,000 ft containing humidity, pressure, and density.
  - Real-time ray marching with multiple-scattering approximation, dynamic cloud-on-cloud and cloud-on-terrain shadows, and temporal reconstruction.
  - **MSFS 2024** refined internal structural definition, reducing blocky/grainy edge artifacts seen in early MSFS 2020 builds.

### 1.4 Electronic Arts Frostbite & Epic Games Unreal Engine
- **Sources:** Sébastien Hillaire, SIGGRAPH 2015/2016 (Frostbite unified volumetrics) and EGSR 2020 (*"A Scalable and Production Ready Sky–and Atmosphere Rendering Technique"*), integrated into UE 4.26+ / UE5 `Sky Atmosphere`.
- **Key Findings [Established]:**
  - Replaced heavy 3D/4D precomputed Bruneton & Neyret (2008) LUTs with compact dynamic LUTs: Transmittance LUT, Multi-Scattering LUT, Sky-View LUT, and Aerial Perspective 3D LUT.
  - Fast, dynamic planet radius, atmosphere height, Rayleigh, Mie, and ozone parameters without offline rebaking.
  - Lightweight isotropic multiple-scattering approximation evaluated via second-order geometric series sum.

### 1.5 Unity HDRP Volumetric Clouds
- **Sources:** Unity HDRP documentation & `VolumetricCloudsUtilities.hlsl`.
- **Key Findings [Established]:**
  - Physically based ray marching over planetary shell bounds with dual-lobe Henyey-Greenstein phase function (forward silver lining + backward glow).
  - Beer-Lambert attenuation paired with powder effect and multi-scattering octaves.

## 2. Independent Developers, Shadertoy & Film Production

- **Shadertoy / Indie Graphics [Established]:**
  - Combining **Blue Noise** (or spatiotemporal blue noise masks) to jitter ray start offsets with **Temporal Reprojection** (EMA accumulation + neighborhood clamping) enables clean clouds with very few steps per frame.
  - Analytical segment integration assumes linear/piecewise-constant density over a step $\Delta t$, reducing banding at large step sizes.
  - Fast noise idioms: IQ-style value/gradient noise, folded Worley, octave skipping with distance-based LOD.
- **Film Production Foundations:**
  - **Bouthors et al. (2008)** — *Interactive Multiple Anisotropic Scattering in Clouds*: plane-parallel slab analysis and "collector area" approximation for lateral light diffusion.
  - **Wrenninge et al. (2013)** — *Oz: The Great and Volumetric* (Sony Pictures Imageworks): multi-scattering "octaves" summing repeated evaluations with reduced extinction ($\sigma_t$) and phase eccentricity ($g$).

## 3. Recent Research Breakthroughs (2024–2026)

### 3.1 Volumetric Ray-Traced Gaussians (*"Don't Splat your Gaussians"*, SIGGRAPH 2025)
- **Authors/Affiliations:** Meta Reality Labs & USI Lugano (SIGGRAPH 2025).
- **Key Findings [Published]:**
  - Replaces heuristic alpha-blending splatting of 3DGS with true kernel-based volumetric participating media.
  - Represents complex cloud datasets (e.g., Disney Cloud) using a few thousand anisotropic Gaussian primitives (fraction of a megabyte) instead of gigabyte-scale `1024³` voxel grids.
  - Enables **analytical transmittance** across Gaussian kernels and supports full volumetric path tracing with multiple scattering.

### 3.2 Hybrid Physics-Optical Gaussian Smoke (*GauSmoke*, SIGGRAPH 2026)
- **Key Findings [Published]:**
  - Couples divergence-free fluid dynamics (density, velocity) directly to Gaussian primitive distributions, achieving temporally coherent dynamic billowing without melting/dissolving artifacts.

### 3.3 Unified Gaussian Primitives & Production Advances (2025–2026)
- **Key Findings [Established / Emerging]:**
  - Growing convergence around Gaussian kernels as a unified primitive coexisting with triangle geometry, shadows, and global illumination (e.g., *Unified Gaussian Primitives*, 2026; *Smolder* real-time volumetric framework showcased at SIGGRAPH 2026).

## 4. Scientific Volume Rendering & Numerical Integration

- **Pre-Integrated Volume Rendering (Engel et al., 2001):** Stores 2D lookup table of exact line integrals between scalar start/end values `(s_front, s_back)` over step $\Delta t$, eliminating transfer-function aliasing at coarse steps.
- **Conservative Empty-Space Skipping:** Hierarchical max-density mipmaps (3D mip pyramids / brick maps / min-max octrees) or SDF sphere tracing allow skipping empty regions with exact mathematical safety.
- **Filter-Adapted & Low-Discrepancy Sampling:** Halton, R2 (Martin Roberts), and Spatiotemporal Blue Noise (STBN) minimize variance in the visible frequency spectrum compared to white noise or uniform grids.
- **Polynomial / Analytical Transmittance Integration:** Closed-form integration of piecewise linear or quadratic density profiles via `exp` differences, eliminating midpoint-rule banding.
