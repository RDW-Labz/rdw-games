# WebXR world-scale view modes for Shatterworld

Branch `feat/webxr` off `origin/main` (`bf4bb4b`). Shatterworld already shipped an immersive tabletop diorama
(`view 'table'`). This pass adds the two human-scale view modes beside it and makes third person the default;
the diorama is still selectable and still works.

## What was added

- `view/xr/worldview.js`: the shared first/third-person rig math, head-pose reader, comfort vignette, teleport
  marker and the emulated test driver (`window.__XRV`).
- `view/xr/rig.js`: `vrRig()` branches to the world-scale rig when `vrCfg.view !== 'table'`; the diorama path is
  untouched when it is.
- `view/xr/core.js`: persisted `view` (default `third`), `teleport`, `vignette`, `seated`.
- `view/xr/frame.js`: xr-standard sticks, X tap = view mode / hold = recentre, both grips 0.6 s recentre,
  teleport on the left trigger when enabled, snap turn moved to `XRV.baseYaw` in world modes.
- `view/xr/panels.js`: settings rows — VIEW (FIRST / THIRD / TABLE), MOVE (STICK / TELEPORT), SEATED / STANDING,
  VIGNETTE.
- `view/xr/session.js`: per-eye framebuffer at 1.0 (`vrlite` 0.85), `?xrtest=1` emulated entry.
- `data/tuning.js`: `fbScale` 0.9 → 1.0 (headset-recommended scale); lite tier retains 0.85.

First person: eye 1.6 m (1.2 seated) over the hero, headset look, hero mesh hidden. Third person: eye 3.0 m
behind and 1.2 m above, looking at the hero, head yaw orbits. Flat input, HUD, menus, touch and pad paths are
unchanged: the CTA shows only when `isSessionSupported('immersive-vr')` is true (or the test asks), and the
renderer already had `xr.enabled`.

## Measured proof (headless Chromium, emulated XR driver)

`tests/vr_webxr.mjs` against `http://127.0.0.1:8144`, full report in `shots/vr/vr-report.txt`.

| check | measured |
|---|---|
| session starts | presenting=true, default mode=third, phase=play |
| third-person eye | horizontal 3.000 m, +1.200 m, forward·toPlayer 1.0000 |
| first-person eye | horizontal 0.000 m, +1.600 m |
| left stick | 11.365 m in 1.5 s, 0.998 along head yaw |
| snap turn | −30.000° then −30.000° per flick |
| A/X | first → third |
| seated | +1.200 m |
| diorama | rig scale 12 still applied, no NaN |
| vignette | 0.50 while moving |
| exit | presenting=false, rig scale 1 |
| console errors | 0 |
| flat 390×844 | menu, then play, moved 11.28 m, 0 errors |
| flat 1280×720 | menu, then play, moved 11.28 m, 0 errors |

`tests/serve_vr.py` is the local static server with the game's two JSON endpoints and the shared pad path, so
the run has no environmental 404s.

The headless browser has no XR device: `?xrtest=1` supplies the same head-local pose and xr-standard gamepad a
headset does and runs the same rig code. The real `navigator.xr.requestSession` → `renderer.xr.setSession` path
is wired but was not exercised on hardware. Quest 3 frame time was not measured; the VR tier (1024 shadow map,
no composer/bloom/god rays, trimmed grass and cubes) and lite tier (512, 0.85 framebuffer) are the levers.

## Files

`view/xr/worldview.js` (new), `view/xr/{core,frame,rig,session,panels}.js`, `data/tuning.js`, `manifest.json`,
`tests/vr_webxr.mjs`, `tests/serve_vr.py`, `shots/vr/` (first, third, report).
