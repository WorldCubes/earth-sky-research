# EARTH SKY — Mathematical Intelligence for Clouds, Light and Atmosphere

> **Status:** Phase 1–5 Research Programme Established  
> **Location:** `C:\SPAWN\EARTH_SKY_RESEARCH\` (standalone; strictly independent of `SPAWN`, `JEN WORLD`, `Earth Pro`, and existing `Earth Sky` folders)  
> **Philosophy:** Mathematical intelligence, computational reuse, and alternative rendering architectures over brute-force increases in resolution or sampling.

## Programme Objectives

Discover exceptionally beautiful and computationally efficient methods for rendering:
- Volumetric clouds and dynamic weather systems
- Physically based atmospheric scattering (Rayleigh, Mie, ozone, multiple scattering)
- Cloud shadows, aerial perspective, and coupled sky-ground illumination
- Mobile, WebGL2, and WebGPU-compatible real-time pipelines

## Epistemic Standards

Every claim in this repository is tagged to preserve scientific rigor:
- **[Established]** — Well-known mathematical theorem, verified implementation pattern, or primary source specification.
- **[Published]** — Quantitative performance or quality evidence reported in a cited paper or conference talk (platform-specific).
- **[Hypothesis]** — Our own engineering estimate or proposed original combination awaiting experimental verification in the `EARTH SKY` studio.

Predicted savings are **never** presented as measured results.

## Directory Map

| Document | Phase | Contents |
| :--- | :--- | :--- |
| [01_RESEARCH_SURVEY.md](01_RESEARCH_SURVEY.md) | Phase 1 | Global discovery across AAA games, Shadertoy/indie, SIGGRAPH/EGSR 2008–2026, scientific volume rendering, and numerical integration. |
| [02_TECHNIQUE_LIBRARY.md](02_TECHNIQUE_LIBRARY.md) | Phase 2 | Structured catalogue (`ES-001`–`ES-026`) with all 14 required technical fields per technique. |
| [03_RANKINGS.md](03_RANKINGS.md) | Phase 3 | Seven independent rankings across speed, quality, balance, mathematical equivalence, originality, mobile fit, and SPAWN integration. |
| [04_EXPERIMENTAL_ROADMAP_AND_STUDIO.md](04_EXPERIMENTAL_ROADMAP_AND_STUDIO.md) | Phase 4 | Standalone HTML/WebGL2 (+ WebGPU) Research Studio specification and 14 isolated experiments (`EXP-01`–`EXP-14`). |
| [05_IMPLEMENTATION_PLAN.md](05_IMPLEMENTATION_PLAN.md) | Phase 5 | Prioritized first experiments, licensing hygiene, negative-results protocol, and non-interference checklist. |
| [experiments/NEGATIVE_RESULTS_LOG.md](experiments/NEGATIVE_RESULTS_LOG.md) | Ongoing | Permanent record of disproven hypotheses, failed optimizations, and visual regressions. |

## Non-Interference Guarantee

This project does **not** modify `JEN WORLD` (`SPAWN`), `Earth Pro`, or `C:\SPAWN\Earth Sky`. All third-party techniques are documented for research purposes; original clean-room implementations are planned wherever licences restrict reuse.
