# EARTH SKY Studio v0.03 — Wave 3 Report

> **Frozen Baselines Preserved:** `studio/EARTH_SKY_Studio_v0.01.html` and `studio_v002/EARTH_SKY_Studio_v0.02.html` remain untouched.

## What Changed in v0.03

1. **Zero-Dropdown 1-Click Pill UI:**
   - Replaced all `<select>` menus with instant pill buttons for Look Presets, Experiments, Active Variants, Split A/B Left/Right, Camera Presets, Noise Source, Atlas Size, Steps (`8·16·32·64·128·256`), and Diagnostic Views (`Beauty·Steps·Skips·Detail·T·Map+SDF·Jitter`).
   - Added a **floating bottom pill bar** for Steps & View switching so you never have to dig through a sidebar.
   - Made the right-hand **Shader Editor / 26 Techniques** drawer collapsible (`Editor [E]`, collapsed by default) so the sky fills the screen with zero clipped header buttons.
2. **Free Mouse-Drag Orbit + Smart Split Divider:**
   - Drag anywhere on the canvas to look around and up at the clouds (inspired by `cloud_test_sky.glsl`).
   - When Split A/B (`[S]`) is enabled, dragging near the yellow vertical divider slides the comparison line.
3. **Dramatic Cloud Look & Live Contrast Controls:**
   - Taller sculpted cumulus layer (`CLOUD_BASE = 1.3`, `CLOUD_TOP = 5.2`, `WEATHER_WORLD_SIZE = 34.0`).
   - Span clamping (`min(t1, t0 + 26.0)`) + smooth horizon haze fade + crisp physical sun disc occluded behind clouds (inspired by `cloud_test_sky.glsl`).
   - Live sliders: **Exposure**, **Contrast**, **Cloud Density**, **Shadow Depth**, **Silver Lining**, **Detail Erosion**, **Horizon Fade**.
   - 5 one-click Look Presets: `Fair Cumulus`, `Golden Sunset`, `Storm Contrast`, `Silver Lining`, `High Overcast`.
4. **Wave 3 Features:**
   - **`EXP-07` Temporal Accumulation (`ES-011`)** — real WebGL2 ping-pong framebuffer EMA blend with shifted IGN jitter (auto-resets on camera/control changes).
   - **`EXP-11` Physical Sky Atmosphere (`ES-017` / `ES-018`)** — analytical Rayleigh + Mie + Chappuis Ozone scattering toggled against simple gradient baseline.
   - **`EXP-12` Ground Plane + Live Projected Cloud Shadows (`ES-019`)** — projects the exact same weather field along the sun vector onto the horizon ground.
5. **Keyboard Shortcuts:** `1–6` step counts · `Space` pause · `S` split A/B · `V` cycle diagnostic views · `E` toggle Shader Editor · `R` reset camera.

## Automated Verification

Run `node build.mjs && node verify.mjs` in `studio_v003/`. Live GPU timings and RMSE are captured inside your WebGL2 browser via **Run Matrix → JSON Report** (no synthetic GPU numbers fabricated).
