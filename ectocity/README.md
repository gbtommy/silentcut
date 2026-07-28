# ECTOCITY

An open-world, first-person paranormal-extermination game that runs in a browser tab.
Take the call, drive across town, weaken the entity with the proton stream, wrangle it
over the trap, get paid, spend it on better gear. Repeat until the pack is maxed.

It's *Ghostbusters* by way of *Grand Theft Auto*: dispatch calls instead of story missions,
a drivable van, an economy that punishes you for shooting the architecture, and a
firehouse you go back to between jobs.

No build step, no dependencies to install, no assets to download — three.js is vendored,
every texture and sound is generated at runtime.

## Play

```bash
cd ectocity
python3 -m http.server 8080
# open http://localhost:8080
```

Any static file server works. It must be served over HTTP — opening `index.html`
directly from disk will fail because ES modules can't load from `file://`.

To publish it: push the `ectocity/` directory to a repo and turn on GitHub Pages.
It's a static site; there's nothing else to configure.

## Controls

**On foot**

| Key | Action |
| --- | --- |
| `WASD` | Move · `Shift` sprint · `Space` jump |
| Mouse | Look · `LMB` proton stream |
| `RMB` | Wrangle — drag the entity while streaming |
| `G` | Throw the trap · `E` open it |
| `H` | Recall the trap (stand next to it) |
| `F` | Get in the Ecto-1 |
| `T` | Radio dispatch for a call |
| `M` | Mute · `Esc` pause |

**Driving**: `W`/`S` throttle and brake, `A`/`D` steer, `Space` handbrake, `Q` siren, `F` get out.

`Ctrl+Shift+R` wipes the save.

## The loop

1. **Call comes in.** Dispatch names an address and an estimated fee. A green beam
   marks the spot; the minimap arrow clamps to the rim so you always know which way to drive.
2. **Get there.** Walk or take the van. Wander more than 140 m from an active scene and
   the entities scatter — the job is lost.
3. **Weaken it.** Hold `LMB`. The pack builds heat and force-vents if you lean on the
   trigger; the stream is capped, not free. When an entity's cohesion hits zero it turns
   blue and sinks.
4. **Bag it.** `G` to throw the trap, `RMB` to drag the entity over it, `E` to open.
   The trap needs sustained pull to close — a moving target escapes the cone.
5. **Get paid.** Fee minus property damage. Every second of stream on a building is
   billed to you, capped at 60% of the job.
6. **Spend it.** Back at the firehouse, `E` opens the equipment sheet. Eight upgrade
   tracks; number keys buy.

Take too much slime and you wake up at the firehouse minus 15% of your cash and
whatever job you were on.

## Entity classes

| Class | HP | Speed | Payout | Notes |
| --- | --- | --- | --- | --- |
| I Wisp | 55 | 8.4 | $700 | Fast, fragile, hard to keep in the beam |
| II Vapor | 90 | 5.2 | $900 | The bread and butter |
| IV Poltergeist | 240 | 7.1 | $3,600 | Rare, fast, hits hard |
| V Slob | 190 | 4.1 | $2,100 | Slow, heavy to wrangle |
| VI Revenant | 320 | 6.0 | $4,800 | Bring the trap upgrades |

Classes IV and VI are held back until you have three jobs on the books. Job size scales
with your record, up to four entities at once.

## How it's built

```
index.html         canvas + HUD mount
styles.css         all HUD and overlay styling
vendor/            three.js r160, vendored (no CDN, no npm)
src/
  config.js        every tunable number, upgrade table, entity table
  util.js          seeded PRNG, math helpers
  input.js         keyboard, mouse, pointer lock
  world.js         procedural city, collision, lighting, firehouse
  player.js        FPS controller
  vehicle.js       Ecto-1 handling and chase camera
  ghosts.js        entity AI and rendering
  weapons.js       proton stream and trap
  dispatch.js      the job system
  shop.js          upgrade maths
  save.js          localStorage persistence
  hud.js           HUD, minimap, shop UI
  audio.js         WebAudio synthesis — no audio files
  main.js          wiring and the game loop
```

Notes on a few decisions:

- **The city is one seeded generation pass.** 8×8 blocks, subdivided into lots, merged
  into four draw calls (three facade styles plus roofs) with per-building UV scaling so
  windows stay a constant real-world size. The street layout is painted into a single
  2048² canvas and stretched over the ground plane.
- **Collision is a uniform spatial hash** of axis-aligned boxes with circle-vs-box
  resolution. Everything solid — buildings, parked cars, the map bounds — is one box list.
- **Lighting is the frame budget.** Forward rendering means every extra point light costs
  every pixel, so the 160-odd lamp posts share a pool of five real lights that chase the
  nearest posts. If the frame time slips past 26 ms the game sheds lamps and resolution
  automatically before it sheds frames.
- **The proton stream is a camera-facing ribbon** rewritten in place each frame, tapered
  toward the eye so it doesn't smear across the screen at point-blank range.

## Scope

This is a fan-flavoured original: the equipment, entity classes, firehouse and van are
built from scratch, and it ships no trademarked names, logos, characters or music.
