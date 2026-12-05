# Controllers (Xbox / DualSense / DualShock)

Every game in the collection loads **one** shared runtime:

```
./shell/lib/cluer-pad.js        (served once, relative to each game as ../../shell/lib/cluer-pad.js)
```

No game contains a copy and no game parses a gamepad itself. The module uses the
W3C **standard mapping**, which is the same button order on Xbox (XInput) and
DualSense/DualShock pads, so one map covers both.

## The standard map

| Button | Index | Action |
|---|---|---|
| A / Cross | 0 | primary (jump, fire, confirm, end turn) |
| B / Circle | 1 | back (close a panel, pause, cancel) |
| X / Square | 2 | reload / interact / use |
| Y / Triangle | 3 | swap (sidearm, camera, unit) |
| LB / L1 | 4 | modifier (usually sprint) |
| RB / R1 | 5 | modifier (wheel, build menu, skills chord) |
| LT / L2 | 6 | trigger action (aim, rewind) |
| RT / R2 | 7 | trigger action (fire, attack, click) |
| Back / Share | 8 | menu |
| Start / Options | 9 | pause / resume |
| L3 / R3 | 10 / 11 | spare verbs (crouch, recentre) |
| D-pad | 12-15 | movement, or pointer nudge in tap-driven games |
| Left stick | axes 0-1 | movement |
| Right stick | axes 2-3 | look, or a virtual pointer where the game aims/selects |

The runtime also guarantees:

* polling on `requestAnimationFrame` (`CluerPad.poll()` for XR loops, where window rAF is stopped)
* a **0.18 radial deadzone**, rescaled so full tilt still reaches 1.0
* **edge-triggered buttons** — one press fires once, a hold never repeats
* **reconnect handling** — a pad that appears mid-session is picked up, one that drops releases
  every held key, and blur/visibility clears too
* a small **"Controller connected" hint** with a dismiss button; the dismissal is remembered
* keyboard and touch are untouched: pad actions are delivered through the same keys, the same
  `GK.pad` state and the same `Input` fields the existing controls use

## Per-title wiring

| Title | Channel | A | B | X | Y | LB / RB | LT / RT | Start / Back |
|---|---|---|---|---|---|---|---|---|
| vaultbreak | keys | fire | back / craft toggle | craft | wait | — / — | — / fire | menu / back |
| tessera | keys | end turn | back | tech | next unit | — / — | — / end turn | menu / back |
| charterline | keys | end turn | back | tech | next unit | — / — | — / end turn | menu / back |
| siegehaus | keys | fire | back | craft | wait | — / — | — / fire | menu / back |
| wardenmarch | keys | attack | confirm / end turn | end turn | — | — / — | — / attack | pause / confirm |
| stormforge | keys | fire | drop / confirm | place | swap weapon | heal / build menu | — / fire | — / drop |
| galevault | keys | boost / start | back | start | — | — / — | — / boost | — / back |
| ember-drift | GK.pad | fire | back | dock | — | boost / — | — / fire | pause / map |
| lanternfall | GK.pad | fire | back | dock | — | boost / — | — / fire | pause / map |
| cinderhold | GK.pad | attack | back | — | roll | roll / — | — / attack | — / back |
| nulltrace | GK.pad | jump | back | grapple | — | — / — | — / jump | — / back |
| rift-nine | GK.pad | jump | back | grapple | — | — / — | — / jump | — / back |

`keys` means the pad emits the exact key events the game already listens for. `GK.pad` means the
pad drives the game's own on-screen stick state (`jump`, `dash`, `hook`, `use`), i.e. exactly what a
thumb press does.

In tap-driven titles (vaultbreak, tessera, charterline, siegehaus, wardenmarch, stormforge,
cinderhold, nulltrace, rift-nine) the right stick moves a visible pointer and **RT clicks** at it,
so tiles, units and the title screen can be reached without a mouse. In nulltrace/rift-nine and
cinderhold, RT's pointer click is also what starts a run (their title screens are pointer-only).

## Actions with no sensible pad equivalent

* **Renaming / text entry** (charterline, tessera seed entry): no dual-stick equivalent; the
  on-screen keypad and keyboard remain the only path.
* **Build-kind selection 1-5** (stormforge): five discrete build slots do not fit the standard
  pad without a radial menu, which the game does not have; they stay on 1-5 / the build bar.
* **Weapon slots 1-9** (dust, ember-drift, lanternfall): the pad exposes the wheel/cycle instead
  of nine discrete slots.
* **Crouch (dust), map (dust), quality/perf toggles**: deliberately left on the keyboard; the
  pad only covers the verbs a console player needs.
* **ember-drift / lanternfall swap**: there is no weapon-swap verb to bind (weapons are 1-4 slots).
* **wardenmarch Y, LB, RB, triggers**: the game has no verbs for them, so they are inert rather
  than inventing an action.
* **Pause in stormforge / galevault**: those titles have no pause screen; Start is a no-op there.

## Proof

`node tests/pad-cdp.mjs` serves this collection locally, injects a synthetic
standard-mapping pad through CDP, and asserts the runtime against three titles
(vaultbreak, nulltrace, ember-drift): pad detection, A start, D-pad movement, the 0.18
deadzone, one-shot edge triggers, disconnect/reconnect, and hint dismissal. Screenshots
and the JSON result are in `evidence/pad/`, together with the Shatterworld run
(`evidence/pad/SHATTERWORLD.md`).
