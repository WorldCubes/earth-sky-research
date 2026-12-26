# EARTH SKY Studio v0.05 — Living Weather & 3D Fly-Through Volumetric Sky

> **Frozen Releases Preserved:** `v0.01`, `v0.02`, `v0.03`, and `v0.04` remain untouched.

## What's New in v0.05

1. **Full 3D Free-Fly Camera Through & Above the Clouds (`WASD` + `Q/E` + `Shift`):**
   - Replaced the ground-only ray-shell helper with a general 2-root **translation-invariant spherical shell interval (`cloudShellInterval`)** supporting observers **below (`0.12 km`)**, **inside (`3.2 km`)**, and **above (`6.8–10.8 km`, Sea of Clouds / Stratosphere)** the cloud deck with zero seams or pops.
   - 1-click altitude presets: `Ground (0.1k)` · `Low Fly (1.2k)` · `In Clouds (3.2k)` · `Sea of Clouds (6.8k)` · `Stratosphere (10.8k)`.
2. **Volumetric Crepuscular Sunbeams / God Rays (`ES-024`):**
   - Lightweight 10-step sub-cloud aerial scattering pass reusing `uWeather` shadow projections through cloud gaps, with a live `God Rays` pill and intensity slider.
3. **Full 24-Hour Day-to-Night Cycle (`-25°` to `+80°`) + Timelapse (`[T]`):**
   - Deep magenta/peach Chappuis ozone twilight belt, crisp procedural starfield naturally occluded by cloud transmittance `T`, lunar disc with subtle maria shading, and moonlit silver clouds at night.
4. **Living Storm Weather:**
   - **Cumulonimbus Anvil Tops (`uAnvil`):** Tall storm towers spread laterally and shear downwind at the tropopause.
   - **Localized Rain Shafts / Virga (`Rain Shafts`):** Vertically streaked dark precipitation curtains descending beneath dense storm cores.
   - **Internal Sheet Lightning (`Lightning`):** Deterministic double-flicker electric flashes illuminating storm clouds from inside.
5. **5 One-Click Weather Presets:** `Fair Cumulus`, `Golden Rays`, `Thunderstorm`, `Ozone Twilight`, `Moonlit Night`.

## Verification

Run `node build.mjs && node verify.mjs` in `studio_v005/`. Real GPU timings and RMSE are measured live in your WebGL2 browser via **Run Matrix → Download JSON Report**.
