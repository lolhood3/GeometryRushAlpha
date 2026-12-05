# Geometry Rush 3.0 — production roadmap

Status of this document: **living**. It is updated at the end of every milestone.
Last updated at the end of milestone M2 (2026-12-05).

The version stays at 2.6.0 on the working branch until the release itself
(M8): no version bump, release notes or pull request before then.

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
measurements in "M1 report" below. The regression pass the owner asked for
before M2 found a lighting fault in it, fixed in `cd6d5c3`: see "Regression
pass after M1".

### M2 — Interaction framework (simulation) — done
Report in "M2 report" below. What was planned:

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
Six soundtracks as data for the existing synthesiser. The five existing ones
are **written anew**: new compositions and arrangements made for the
redesigned tracks, their mechanics, atmosphere and pacing. Nothing obliges
them to stay recognisable (owner's decision 2). The sixth is original.
Each comes with a section and intensity map for M3's reactions. Length and
tempo are fixed here because level design is built on them.

The identity and direction of the sixth track are set here, and **its name is
proposed to the owner at the end of this milestone**, not before.

### M5 — Level design
- Five tracks rebuilt and one new track, using M2's mechanics where they serve
  the track. The sixth is designed around them.
- Every track: solver-verified reference run, checker clean, three shards,
  practice sections and route regenerated.
- Daily Remix parts and stored orders regenerated from the new tracks.
- Difficulty curve across the six reviewed as a whole.

### M6 — Progression and save data
- Sixth track in level select, Records, career, achievements and practice.
- Save migration from 2.x, with a test that loads a 2.6 profile. The rule
  (owner's decision 1): everything earned is kept — achievements, stars,
  shards, cosmetics and historical statistics — and each track's old best
  percentage stands as its record until it is beaten on the new layout.
- Stored best-run ghosts of the five redesigned tracks are dropped: they
  cannot be replayed on a new layout (`levelSignature` already tells). The
  first 3.0 runs set new bests and new ghosts.
- Run codes from 2.x are retired: a new prefix for 3.0 layouts; a 2.x code is
  recognised and explained, never shown as "invalid".

### M7 — Performance and compatibility
- Adaptive tiers for every 3.0 effect; particle budgets; culling.
- Long-session memory check, context-loss recovery, phone landscape sizes.
- **Real devices** (owner's decision 3). The sandbox has only headless
  Chromium with software rendering, and nothing measured there is a claim
  about a device. The owner tests on their Acer Chromebook and phone. For
  that, this milestone delivers:
  1. a **dedicated testing build** with the measurements on screen and a way
     to save them;
  2. a **test checklist**: what to play, on which settings, what to look for;
  3. a **performance report** of everything measurable here, saying plainly
     which figures come from the software renderer.
  3.0 is not released on sandbox results alone.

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
- **No light-accumulation pass.** Lit shapes are shaded as they are drawn, by
  a program of their own; there is no new render target.
- **Strict draw order.** Shapes reach the screen in the order the game queues
  them, one draw call per run of the same material. Every light of a frame is
  added before its first shape. (The first M1 build drew lit shapes as a batch
  of their own and added lights late; see "Regression pass after M1".)
- **What moves is a function of the beat.** A platform's place is computed
  from the beat and from the step its channel fired at, by one function that
  the simulation, the picture and the effects all call. Nothing that moves has
  hidden state of its own, so a snapshot, a replay and the solver cannot
  disagree about it.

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
- **Order of a frame.** Background; every light; the floor (lit); the floor's
  line and shade; blocks and slabs (lit); ruler, hazards, items; ribbons;
  particles and the player. Lit shapes run a program of their own (`LIT_FS`);
  each change of material is one draw call. (As first committed, lit shapes
  were collected into a batch drawn ahead of the rest. That was replaced after
  the regression pass.)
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

## Regression pass after M1

Asked for by the owner before M2. `npm run regress` (`scripts/regress.mjs`)
plays the game in a real browser page and fails loudly; its header lists every
check. 42 checks: the reference run of each of the five tracks on High,
Medium, Low, High at 25% effects and a phone-sized screen, plus Apex with
particles off, with world streaming off and on Auto; six held frames of each
track, each compared with the same frame drawn with lighting off, with wider
lights and with the floor grid off; and seven flows (deaths and restarts on
High, Low and phone, a practice checkpoint, a pause with the tab hidden,
restarts mid-run and from pause, two laps on one page).

**What it found.** The M1 commit (`fae764f`) added the lights of orbs, pads,
gates, saws and shards inside the functions that draw them, after the floor
and the blocks had already gone to the GPU. On Apex up to beat 40: 119 frames,
210 lit draws, 60 of them short of lights, 103 lights missing. The floor and
blocks were lit by the player's light and, at best, by last frame's others.
M1's own checks had looked at whole frames and at frame times; none of them
asked whether a light reached the surface it was meant for.

**The fix (`cd6d5c3`).** `world.ts` adds every light of the frame first
(`shine()`). The renderer no longer keeps a separate lit batch or `layer()`:
it draws in queue order, a draw call per material run, and counts lights that
arrive late (`lateLights`, which must be 0). Two test files hold this: the
order on a fake GL, and the order of every track at every beat.

**Result on the fixed tree.** 42 of 42, two of them only on a second run:

- *Apex, world streaming off* ran out of the script's 240 s wait in the full
  pass and passed alone in about 100 s (362 frames, 6.6 draw calls). **The
  cause of the first failure was not found.** The full pass runs two browsers
  on two processor cores with a software renderer; that is the likeliest
  reason and it is a guess. The wait is now 480 s and says where the run was
  when it gives up.
- *Velocity, held frame at beat 60* was the script's mistake: the player was
  high in a jump and no lit surface was within reach of any light, so
  switching the lights off changed nothing. The check now draws once more with
  lights reaching four times as far before it complains.

Every reference run cleared in one attempt at the reference step count. Draw
calls per frame: 4 to 5 on Low, 5.7 to 6.8 on High (8 at most). Lights: 1.3
to 2.1 on average, 6 at most. Heap flat at 9.5 to 10.1 MB. The pass prints
frame times of 240 to 375 ms; they are a software renderer with two browsers
sharing two cores and say nothing about performance.

## M2 report

**What was built** (the builder table and the rules are in `README.md`,
"Things that move")

- **Channels.** A channel is one event per attempt. It is fired by the beat
  (`timer`), by touch (`trigger`, a node in the air; `plate`, a strip on the
  ground) or by a crumbling platform when it is first stood on. Pieces answer
  it. The run remembers only the step each channel fired at.
- **Platforms that travel** (`movingSlab`, `liftSlab`, `movingBlock`,
  `movingSpikes`): to and fro on the beat, carrying the player up and down.
  Sideways they slide under the player: speed along the track still belongs
  to the song alone.
- **Platforms that break** (`crumble`, `crumbleAt`): whole until touched, gone
  a fixed number of beats later, whole again on the next attempt.
- **Pieces that answer** (`reactBlock`, `reactSlab`, `reactSpikes`): move over
  a set time, appear, or vanish when their channel fires.
- **Zones** (`floatZone`, `heavyZone`, `liftZone`, `zone`): light or heavy
  gravity stretches or shortens a jump in time and leaves its height alone, so
  a jump still lands on the beat grid; a lift zone pushes up or down, held to
  a top speed.
- **Events** for sound, debris, light and camera: channel fired, platform
  broken, zone entered or left, surface struck. `game.ts` answers each with a
  sound and particles from the existing pool.
- **Tools.** 16 new operations in the level document, checked by the same
  table as the old ones; checker rules (a platform no faster than 8 cells a
  beat, a reaction 12, no overlapping zones, no channel without a source and
  a listener); the solver steps through all of it unaided; world streaming
  holds a moving piece by the whole box it sweeps.
- **`levels/lab.json`, "Interaction Lab".** A test bench of 80 beats with one
  section per mechanic. Not a track, not in the menu: open the dev build with
  `?level=/levels/lab.json`.

**Is 2.6 unchanged?** The body of every reference run (five tracks and one
Daily Remix) is bit-identical: position, speed and state hashed at every
step, the same hashes before and after (`tests/golden.test.ts`). The level
signatures that stored best runs are matched by are the ones 2.6 computes.
Two things did change and are stated here rather than hidden:

- The simulation now also reports "surface struck" (`Ev.Bump`), and that
  happens on 2.6 tracks too (Overdrive 1, Quantum 2, Apex 7 times a run). It
  adds a spark and a sound where a ship scrapes a ceiling. It does not change
  any run.
- Daily Remix put a moved part's saws back in step by adding to their phase
  where it should have taken away. For 2.6's saws the two are the same thing
  (every part is a whole number of half swings long), which is why nothing was
  ever seen; for a platform with a five-beat swing it is not. Corrected, with
  a test; every stored remix order still clears with its stored run.

**Checked**

- 307 tests (300 before the last additions): 27 on the mechanics one at a
  time, 4 that the picture draws each moving piece exactly where it is solid
  (2322 frames of the lab run), 6 golden hashes, 7 on Daily Remix with
  channels and platforms, 10 on the document format. Same inputs give the
  same run step for step; a snapshot taken mid-air on a lift with a channel
  half-way through its move resumes to the identical run, which is what
  practice checkpoints use.
- `tsc` clean; `npm run build`.
- The lab played in the browser by the checker's own run, one held frame per
  section looked at: lift, light gravity with its node, the opened wall,
  the platform breaking, the plate and its bridge, the timed spikes, heavy
  gravity, the ship through both lift zones. No death, no late light, every
  expected event once, 3 to 5 draw calls a frame.
- Seen there and fixed: a wall that had sunk into the ground still showed
  through the floor (moving pieces are now drawn before the floor); a lift's
  rail was drawn across the platform itself.
- The regression pass again, on the tree with M2 in it: 42 of 42 in one go,
  36 minutes. Apex with world streaming off, which ran out of time once on
  the M1 tree, passed here in the full pass too. The pass plays the five
  2.6 tracks; the lab is not part of it.

**Limits and loose ends**

- Carrying is vertical only, by design. A platform that carried the player
  sideways would take the player off the beat.
- A channel fires once per attempt. There is no re-arming and no logic
  between channels; nothing planned for the six tracks needs either.
- A part of a track can only be moved by Daily Remix together with everything
  its channels touch; otherwise the remix refuses with a message naming the
  beat. The M5 tracks have to be written with that in mind.
- The route strip in the level card (`levels/route.ts`) does not show zones
  or moving pieces yet (it does not show mini or dual either). Left for M6.
- The effects and sounds were heard by nobody: there is no audio in the
  headless browser. The sounds are synthesised by the same code path as the
  existing ones, and that is all that can be said.
- Look and feel were judged from still frames on a software renderer.

## Decisions (owner, 2026-12-05)

1. **Records and progression.** Keep everything earned. The old best
   percentage of each track stands until it is beaten. Achievements, stars,
   shards, cosmetics and historical statistics are preserved. Stored best-run
   ghosts of the five redesigned tracks are dropped and old run codes are
   retired; new 3.0 runs set new bests and ghosts. Applied in M6.
2. **Soundtracks.** All five existing soundtracks may be rewritten freely:
   new compositions and arrangements that fit the redesigned tracks. They need
   not stay recognisable. The sixth track has its own. Done in M4.
3. **Real devices.** The owner tests on an Acer Chromebook and a phone at M7,
   with a dedicated testing build, a checklist and a performance report
   prepared for it. Headless results are never presented as device results.
4. **Name of the sixth track.** Proposed at M4, once its identity is set.
5. **Regression pass before M2.** Done; see "Regression pass after M1".
6. **Version and workflow.** 2.6.0 until the release; same branch; no pull
   request until the release.
