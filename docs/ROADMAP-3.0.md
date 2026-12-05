# Geometry Rush 3.0 — production roadmap

Status of this document: **living**. It is updated at the end of every milestone.
Last updated at the end of milestone M1.

## Scope (definitive, from the scope clarification)

Six tracks in the 3.0 catalogue, no more:

| # | Track | Level design | Soundtrack |
|---|---|---|---|
| 1 | Genesis | complete redesign | new or reworked |
| 2 | Velocity | complete redesign | new or reworked |
| 3 | Overdrive | complete redesign | new or reworked |
| 4 | Quantum | complete redesign | new or reworked |
| 5 | Apex | complete redesign | new or reworked |
| 6 | one new track | original, built on the 3.0 engine from the start | original |

The engine work is the seven systems of the 3.0 brief: rendering, physical
interaction, environmental simulation, camera, audio-reactive environments,
gameplay expansion, performance and compatibility.

Shipping: **one 3.0 release at the end.** Each milestone is committed on the
working branch and reported; the version stays 2.6.0, no release entry is
written and no pull request is opened until every release criterion below is
met.

### What the clarification overrides

The 3.0 brief said "preserve existing tracks and their layouts". The
clarification replaces that: all five tracks are redesigned. Two earlier
instructions are also superseded for 3.0: "no new song or new tracks" (one new
track and six soundtracks are now in scope). Still in force: **no level
editor**.

What a redesign costs, so that it is decided and not discovered:

- A stored best run and a run code replay inputs against a layout. They cannot
  be replayed on a redesigned track. `levelSignature` already detects this.
- Best percentages, clears and shard counts were earned on the old layouts.

See "Decisions needed" at the end.

## Milestones

Each milestone ends with: `tsc` clean, all tests passing, a build, the game
played in the browser, measurements where the milestone touches drawing or the
simulation, a commit, and a report.

### M0 — Inspection and roadmap — done
Architecture read; reusable systems identified (below); this document.

### M1 — Rendering foundation — done
Dynamic lights, lit materials with relief, a perspective floor, and the pass
and quality structure the later visual work plugs into. Detail and
measurements in "M1 report" below.

### M2 — Interaction framework (simulation)
Deterministic, at the fixed 240 Hz step, state inside the snapshot so that
replays, practice checkpoints and the solver keep working.

- Moving platforms: solids whose place is a function of the beat (as moving
  saws already are), carrying the player.
- Destructible platforms: crumble a fixed number of beats after first contact.
- Gravity and acceleration zones: regions that change gravity or vertical
  acceleration while the player is inside.
- Environmental triggers: reactive geometry that opens, closes or moves on a
  beat or when the player crosses a line.
- Events for each interaction (for sound, debris, light and camera).
- Level DSL operations, level-document operations, checker rules, solver
  support, drawing, debris from the particle pool.
- Proof: unit tests per mechanic, determinism tests (same inputs, same run,
  snapshot round trip), and a short development track played in the browser.
- Existing tracks must be bit-identical in behaviour until M5 replaces them.

### M3 — Living world, camera, audio reactions
- Environment layers: animated background structures, wind-driven particles,
  energy fields; each tied to a gameplay or musical event, none decorative only.
- Environmental state transitions at song sections.
- Camera: speed-responsive look-ahead, limited impact feedback, section
  transitions. Rule: the safe viewing distance ahead of the player never
  shrinks below today's.
- Audio: everything is timed from the existing AudioClock and beat map; a
  per-song intensity map drives lighting states; interaction sounds; ambience.

### M4 — Music
Six soundtracks as data for the existing synthesiser: five reworked, one new.
Each with a section and intensity map for M3's reactions. Length and tempo are
fixed here because level design is built on them.

### M5 — Level design
- Five tracks rebuilt and one new track, using M2's mechanics where they serve
  the track. The sixth is designed around them.
- Every track: solver-verified reference run, checker clean, three shards,
  practice sections and route regenerated.
- Daily Remix parts and stored orders regenerated from the new tracks.
- Difficulty curve across the six reviewed as a whole.

### M6 — Progression and save data
- Sixth track in level select, Records, career, achievements and practice.
- Save migration from 2.x, with a test that loads a 2.6 profile.
- Run codes: a new prefix for 3.0 layouts; a 2.x code is recognised and
  explained, never shown as "invalid".
- What happens to 2.x records is applied here (see decisions).

### M7 — Performance and compatibility
- Adaptive tiers for every 3.0 effect; particle budgets; culling.
- Long-session memory check, context-loss recovery, phone landscape sizes.
- **Real devices.** The sandbox has only headless Chromium with software
  rendering. An Acer Chromebook and a phone must be checked by a person; a
  checklist will be provided. 3.0 is not released on sandbox results alone.

### M8 — Release
Version 3.0.0, release notes, full visual run at three sizes, pull request.

## Release criteria

1. Six tracks, each with a solver-verified clear and a checker report with no problems.
2. Six soundtracks, each in sync by the existing sync tests.
3. Every M2 mechanic covered by determinism tests; snapshot save and load round-trips mid-interaction.
4. A 2.6 save loads; nothing earned is lost (per the decision below).
5. Sixth track present in level select, Records, career, achievements, practice and Daily Remix.
6. Each visual system has a reduced tier and an off tier, and follows Reduced motion.
7. No obstacle is ever hidden, dimmed or covered by an effect, light or camera move (checked in screenshots at gameplay speed on every track).
8. Measurements before and after for each drawing change; no claim without one.
9. Real-device checklist completed on the Acer Chromebook and a phone.
10. `tsc`, all tests, build and the full visual run pass.

## Reusable systems found in M0

- **Renderer** (`src/engine/gfx`): one instanced signed-distance quad pipeline,
  one full-screen background draw, ribbons. About four draw calls a frame.
  Glow is computed per shape, so there is no off-screen target and no
  post-processing pass today.
- **Background shader**: sky, light shafts, stars and two parallax skylines,
  already driven by the beat pulse and song energy.
- **Simulation** (`src/game/sim`): 240 Hz, beat time, `save()`/`load()`
  snapshots, per-attempt `used` slots, objects with beat-driven motion (saws).
- **Level triggers**: theme changes, text, zoom and flash by beat already exist.
- **World streaming** (2.6): chunks, fronts, pooled fragments.
- **Adaptive effects** (`src/engine/budget.ts`) and the particle pool.
- **Audio**: transport and beat map; `beatInfo.pulse` and song energy.
- **Solver, checker, level documents, run codes, ghosts.**

## Engineering decisions so far

- **WebGL2 stays.** Nothing in 3.0 so far needs another API.
- **No off-screen bloom pass in M1.** Glow is already computed per shape at no
  extra pass. A real bloom needs a second render target and two or more
  full-screen passes; on the software renderer available here its cost cannot
  be judged, and the Chromebook's earlier flicker was in exactly the
  compositing path such a pass touches. It is deferred to M7 and will only be
  built if it can be tested on the real Chromebook.
- **Lighting is done inside the existing shape pass**, not as a separate
  light-accumulation pass: same draw calls, no new render target.

## M1 report

**What was built**

- **Lights.** `Renderer.light(x, y, radius, height, colour, intensity,
  priority)` adds a light to the frame; up to six are kept, the least
  important giving way. The player carries the brightest one, and it swells on
  the beat (the pulse comes from the AudioClock's beat map, as before). Orbs,
  pads, gates, saws and shards add their own while they are unused and in view.
- **Materials.** A shape is *emissive* unless `Lit` is added to its shape
  number. Hazards, the player and everything a run depends on stay emissive:
  they look the same everywhere. Blocks and slabs are *lit*: a bevel round the
  rim catches light on the side facing it, and the face catches it as a flat
  surface does. The normal comes from the slope of the shape's distance field;
  there are no textures in this engine, so there is no normal-map texture.
- **Floor.** The ground below the track line is a floor seen from a little
  above (`Shape.Floor`): a grid that spreads and passes faster the nearer it
  is, pools of light under whatever shines above it, and a pulse on the beat.
  It lies wholly below the line the game is played on.
- **Passes.** A frame is now: background, lit pass (floor), emissive pass
  (floor line and shade), lit pass (blocks), emissive pass (ruler, hazards,
  items), ribbons, emissive pass (particles, player). Lit shapes run a program
  of their own (`LIT_FS`).
- **Tiers.** High and Medium: lights and floor grid. Effects share under 40%:
  lights off, grid stays. Low: neither, and no lit pass at all; the frame is
  drawn as in 2.6.

**What profiling changed.** The first version put the lighting into the one
shape shader behind a per-shape flag. Measured on whole runs of Apex (software
renderer, the only one available here):

| build | 1366×768 | 844×390 at 2× |
|---|---|---|
| 2.6 | 129.8 ms/frame | 146.1 |
| lighting inside the one shader, lights on | 154.9 | 180.2 |
| the same, every light and the grid switched off | 150.1 | — |
| lit shapes in a program of their own (final), lights on | 131.3 | 152.2 |
| final, lighting and grid forced off | 124.1 | — |
| final, Low preset | 118.6 | — |

Quantum at 1366×768 with the final version: 135.8 ms with lights, 130.0 with
lighting and grid forced off in the same session (2.6 measured 125.8 in an
earlier session).

Switching the lights off barely helped the first version: every pixel of
every shape paid for the code being there. With a separate program only lit
pixels pay. What remains is the cost of the lighting itself: 6 to 7 ms a
frame on the software renderer, about 5%, against the same build with it
forced off. Two runs of the same build in different sessions have differed by
about 4 ms, so smaller differences than that mean nothing. These are
software-renderer times: they show relative shader cost, not what a GPU will
do. That has to be measured on the Chromebook and a phone at M7.

Draw calls per frame: 4.0 in 2.6, 6.6 to 6.7 with lighting, 4.0 on the Low
preset. Instances and upload per frame are unchanged (62 instances, 9.5 KB on
Apex). Preparing the track for drawing costs the processor 6.2 to 7.5 µs a
frame, as in 2.6. No GPU objects were created during any run and the heap
stayed at 9.5 MB.

**Checked.** 227 tests; build; reference runs of Apex and Quantum won on
every measured configuration; twelve deaths and restarts and a pause mid-run
with no unsafe frame; the `play`, `play-modes` and `menu` scenes of the visual
checks at desktop size and `play` at phone size. `src/game/sim` and
`src/game/levels` are untouched.

**Known and left for later.** The relief on blocks is faint next to their
own outline glow; it is to be tuned in M3 together with the new palettes
rather than now. The floor stops where the ground has not been built yet or
has broken up, as the ground did in 2.6; the depth layers of M3 are meant to
fill what lies beyond. Only the software renderer was available: no GPU, no
Chromebook, no phone.

**Not done in M1, by decision:** off-screen bloom (see above); foreground
layers in front of the track (M3, under criterion 7); lighting of hazards
(never: readability).

## Decisions needed from the owner

1. **2.x records on redesigned tracks.** Recommended: keep everything earned
   (stars, clears, shards, cosmetics, achievements, career); keep the old best
   percentage as the record until it is beaten on the new layout; drop stored
   best-run ghosts for the five tracks, since they cannot be replayed.
2. **Track names.** The five keep their names and order; the sixth needs a
   name. Proposal to follow with M4.
3. **Song direction.** "New or reworked" per track is decided in M4; say so if
   any existing song must be kept recognisable.
4. **Real-device testing.** Who checks the Chromebook and phone builds at M7.
