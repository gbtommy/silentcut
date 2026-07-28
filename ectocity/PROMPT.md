# The one-shot prompt

Copy everything below the line into a coding agent. It is written to be built in a single
pass with no follow-up questions: every ambiguous decision is already made, every number
is specified, and the failure modes that actually bite on this kind of game are called out
up front so they don't have to be discovered.

Swap the bracketed values if you want a different flavour. If you want a *different* game
in the same shape (bounty hunter, tow truck, exterminator, paramedic), change §1 and §5
and leave the rest — the skeleton is the point.

---

## BUILD: ECTOCITY — open-world first-person ghost-busting

### 0. Non-negotiables

- **Stack**: vanilla JS ES modules + three.js. No framework, no bundler, no build step,
  no TypeScript. Vendor three.js into `vendor/` — do not load it from a CDN and do not
  add a `package.json`. The game must run from any static file server, offline.
- **Assets**: zero binary assets. Every texture is a `<canvas>` drawn at runtime; every
  sound is synthesised with WebAudio oscillators and noise buffers. No sprite sheets, no
  `.mp3`, no `.glb`, no external fonts.
- **Output**: `index.html`, `styles.css`, `vendor/three.module.js`, and one module per
  system under `src/`. No file over ~600 lines. Every tunable number lives in
  `src/config.js` and nowhere else — no magic numbers scattered through the systems.
- **Done means playable.** The full loop — call → travel → weaken → trap → payout →
  upgrade → next call — must work end to end before you report finished. Not a demo scene,
  not a "framework for", not TODO stubs.
- **Original IP only.** Ghostbusters-*flavoured*, not Ghostbusters. No trademarked names,
  logos, characters, quotes, or theme music. Invent the brand, the equipment names, and
  the entity taxonomy.

### 1. The pitch

Grand Theft Auto's structure with Ghostbusters' job. A night city you can drive across.
Dispatch radios you an address. You show up, fight something that doesn't want to be
caught, and get paid minus what you broke. Money buys gear. Gear makes the next job
faster. The fantasy is *blue-collar contractor with a particle accelerator*, not superhero.

### 2. World

- 8×8 city blocks. Block footprint 64 m, road width 16 m, so the grid pitch is 80 m and
  the map is 640 m square. Invisible collision walls at the perimeter.
- Seeded PRNG (xorshift) so a given seed always produces the same city. No `Math.random()`
  in generation.
- Each block subdivides into 1, 2 or 4 lots; ~13% of lots stay empty as parking/park gaps.
  Building height rises toward the map centre: 9–24 m base plus up to 46 m of downtown
  bias, quantised to a 3.4 m floor height. Water towers on roofs above 34 m.
- **Merge all buildings into a handful of draw calls.** Three facade styles → three merged
  `BufferGeometry` meshes plus one for roofs. Per-building UV scaling so a window is
  always ~4 m wide and one floor tall regardless of building size — do not let the texture
  stretch. Facades get `map` + `emissiveMap` from the same canvas, where the emissive
  canvas contains only the lit windows, so the city glows at night without washing out.
- **Paint the streets into one 2048² canvas** — asphalt, kerbs, sidewalks, lane dashes,
  crosswalks — and stretch it over a single ground plane. Do not build street geometry.
- Street furniture: lamp posts at every intersection corner, parked cars along the kerbs
  (instanced, per-instance colour, solid). A firehouse HQ replacing one block, with a
  legible canvas-texture sign, garage door, sconces, and a sky beacon so you can find it.
- Collision is a uniform spatial hash of AABBs with circle-vs-box resolution that slides
  rather than sticks. One box list for buildings, cars, and bounds.

### 3. Movement

- **On foot**: pointer-locked FPS. 6.2 m/s walk, 10.4 m/s sprint, 22 m/s² gravity,
  7.4 m/s jump, 0.45 m radius, eye at 1.7 m. Acceleration + friction, not teleporting
  velocity. Head bob keyed to actual ground speed.
- **The van**: arcade handling — a scalar speed and a heading, not a rigid body. 26 m/s²
  accel, 30 m/s top speed, steering authority that falls off with speed so it isn't
  twitchy flat out. Collisions scrub speed proportional to how head-on they are. Chase
  camera behind and above that drifts back into line when you're moving forward, with
  mouse orbit. Headlights that actually light the road. `F` to enter/exit within 4.5 m,
  `Q` for a strobing siren.

### 4. The pack (the core verb)

The stream is a held beam, not a projectile, and this is where the feel lives:

- Ray from the wand muzzle down the aim vector, 34 m range, with a **forgiveness radius**
  of ~1.5 m around the ray so tracking a thrashing target is satisfying rather than
  precise. Nearest hit wins.
- **Heat, not ammo**: 26 heat/s while firing, 34/s cooling, force-vent at 100 down to 22
  before you can fire again. The cap on the fantasy is thermal.
- **Wrangle** on `RMB`: while streaming, drag the entity toward a hold point ~9 m in front
  of you, with pull force divided by the entity's mass. This is how you steer it over the
  trap. Heavier classes need the upgrade.
- **Property damage**: if the beam hits architecture instead of a ghost, bill the player
  $34/second against the current job's fee. This is the whole reason the fantasy has
  tension — missing costs money.
- Render the beam as a **camera-facing ribbon** whose vertices are rewritten in place each
  frame (no per-frame geometry allocation): a bright thin core, a wider warm outer, and a
  jittering secondary arc. Terminate it at the target's *surface*, not its centre.

### 5. The trap

Three-step capture, because one-button kills would make the pack the whole game:

1. Stream until cohesion hits zero — the entity turns blue, sinks, and slows.
2. `G` throws the trap; it settles ballistically on the ground.
3. `E` opens it for 4.2 s. Weakened entities inside a 7.5 m radius get pulled down and in.
   1.35 s of sustained pull closes the bag. Then a 2.5 s cycle before it can open again,
   and `H` picks it back up.

### 6. Entities

Five classes on a weighted table, differing in HP, speed, aggro range, contact damage,
payout, colour and size — from a 55 HP fast Wisp to a 320 HP Revenant. Hold the two
nastiest classes back until the player has three jobs on the books.

Behaviour is a small state machine, not a nav mesh: **idle** (wander, tethered to the
call address so they don't wander into the next borough), **hunt** (circle-strafe at a
menacing distance, commit to a telegraphed lunge on a cooldown), **streamed** (thrash
away from the player, jittering), **weakened** (sink, sluggish, trappable). They collide
with the world — a ghost that phases through walls is a ghost you can never hit.

Render them as an emissive core with an additive halo, a tapered tail, and two dark eyes
that always face the camera, plus a coloured point light so they light the street.

### 7. Jobs and economy

- Dispatch offers a call: a generated address (`"{number} {street} St — {venue}"`), an
  entity manifest, and an estimated fee. Marked by a vertical light beam and a minimap
  arrow that **clamps to the rim** when off-screen.
- Arrive within 22 m → entities spawn → radio confirms. Wander 140 m from an active scene,
  or take longer than 150 s, and they scatter: job lost.
- Payout = fee − property damage, damage capped at 60% of the fee. Reputation and job
  count go up; difficulty scales with jobs completed, to four entities at once.
- Idle for 26 s and dispatch nags you. `T` requests one on demand.
- Death: respawn at the firehouse minus 15% of cash and whatever job you were on.
- Eight upgrade tracks with 3–5 levels and a ~1.85× cost curve: stream damage, cooling,
  trap radius/speed, wrangle force, move speed, van top speed, damage resistance, minimap
  detection range. Bought at the firehouse with number keys. Persist everything to
  `localStorage` and restore it on load.

### 8. HUD

Diegetic, monospace, corner-anchored, no chrome in the middle of the screen: cash and
record top-left; the current call top-centre; a round canvas minimap top-right that draws
blocks, the firehouse, the van, the trap, and entities inside detection range; a scrolling
radio log bottom-left; vitals and pack-heat bars bottom-left; a contextual key prompt
above centre. Crosshair changes colour when the stream is on a target and again when the
target is weakened. Slime splatter and a damage vignette as CSS overlays, not shaders.
Pause and death overlays, and an equipment sheet that reads like a parts catalogue.

### 9. Audio

All synthesised: a filtered-noise + detuned-saw stream that rises in pitch on contact, an
engine whose oscillator frequency tracks speed, a descending sweep for a capture, a radio
double-blip, a cash arpeggio, and a low three-oscillator drone bed. Initialise the
`AudioContext` on first click, never before — browsers will block it otherwise.

### 10. Traps to avoid (these will bite you, handle them up front)

- **Light units.** Modern three.js is physically-correct by default: a point light with
  `decay: 2` needs an intensity around `distance²` to read at all. A value that looks
  right on a lamp 7 m up will nuke the screen on a trap 1.5 m up. Calibrate per light by
  its actual distance to the surface it's lighting, and keep `distance` tight so pools
  stay local.
- **Additive geometry near the camera.** A beam ribbon or a light cone that passes within
  a metre of the eye will white out the frame. Fade ribbon width toward the camera, and
  make the cross-product that orients it degenerate-safe — looking straight down the beam
  is exactly the degenerate case.
- **Overlays eat the click that starts the game.** A full-screen pause overlay with
  `pointer-events: auto` swallows the click meant for the canvas, so pointer lock never
  engages and nothing moves. Listen for the click on `document`, and bind mouse buttons on
  `window` rather than the canvas.
- **State transitions that only fire inside the active branch.** If death handling lives
  inside `if (!paused && !dead)`, it never runs on the frame after death. Handle
  terminal-state UI outside the active block.
- **Forward rendering is light-bound, not triangle-bound.** This whole city is ~3k
  triangles; the frame cost is the light loop. Pool a handful of real lights that chase
  the nearest lamp posts rather than instantiating 160, and degrade light count and
  pixel ratio automatically when frame time slips past ~26 ms.
- Release all held keys on window `blur`, or the player will walk into a wall forever
  after alt-tabbing.

### 11. Acceptance criteria

Do not report finished until you have verified, by driving the game (headless Chromium
with an injected input script is fine — expose the game objects on `window` for probing):

1. The page loads with zero console errors and builds the city in one pass.
2. `T` produces a call; walking or driving to the marker spawns the manifest.
3. Holding `LMB` drops the target's HP, overheats the pack, and forces a vent.
4. A weakened entity can be wrangled over a thrown trap and captured.
5. The job pays out, the cash counter and job count move, and the state survives a reload.
6. Buying an upgrade deducts cash and measurably changes the stat it claims to change.
7. Death shows the overlay, and clicking respawns you at the firehouse minus the fee.
8. Screenshots at each stage show a legible night city — not a black screen, not a
   white-out.

Ship a `README.md` with the controls, the loop, the entity table, and a short note on why
the city is generated the way it is.
