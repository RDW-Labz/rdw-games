# Shatterworld controller proof (CDP, synthetic standard-mapping pad)

Shatterworld is a module tree, so the proof builds the shipped monolith from it with the
tree's own bundler and serves the result from the collection origin (so the shared
`/offline/shell/lib/cluer-pad.js` resolves exactly as it does on the site):

```
node tools/shatter-build/bundle.mjs \
  --src <checkout>/shatterworld \
  --out build/shatterworld.html
# 164 modules, 3 edited (shell/head, ui/markup, ui/input/gamepad-shim)
```

A headless Chromium (ANGLE/Vulkan on the RTX 5090) opens the bundle, the harness injects
a fake `navigator.getGamepads()` returning a standard-mapping pad
(`Xbox Wireless Controller`, 17 buttons, 4 axes) before any page script runs, and drives
it through `Runtime.evaluate`. State is read from the game's own `__dbg()` hook.

| Check | Before → after |
|---|---|
| A / Cross jumps | `stats.jumps` 0 → 1 |
| Left stick moves | 8.47 m travelled |
| RT punches | `stats.punches` 0 → 1 |
| Pad detected | `family: Xbox`, profile `shatterworld` |

Screenshots: `shatterworld-before.png` (title, hint visible), `shatterworld-after.png`
(in-game, hint visible).

The full harness is `offline/tests/pad-cdp.mjs` for the offline titles; the Shatterworld
half uses the same fake-pad injection pattern. See `docs/PAD.md` for the map and the
actions with no pad equivalent.
