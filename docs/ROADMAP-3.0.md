# Geometry Rush 3.0 — production roadmap

Status of this document: **living**. It is updated at the end of every milestone.
Last updated with the Genesis scene report (2026-12-06).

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

### M3 — Living world, camera, audio reactions — done (see "M3 report")
**Correction, 2026-12-06:** the first line below was not delivered. Background
structures and layers in front of the track were not written (the M3 report
says so under "Not done"). They are now part of the visual direction: see
"Visual direction" at the end and `docs/VISUAL-3.0.md`.

- Environment layers: animated background structures, wind-driven particles,
  energy fields; each tied to a gameplay or musical event, none decorative only.
- Environmental state transitions at song sections.
- Camera: speed-responsive look-ahead, limited impact feedback, section
  transitions. Rule: the safe viewing distance ahead of the player never
  shrinks below today's.
- Audio: everything is timed from the existing AudioClock and beat map; a
  per-song intensity map drives lighting states; interaction sounds; ambience.

### M4 — Music and audio engine — technically done; musical approval pending (see "M4 report" and "M4 follow-up")
Six soundtracks as data. The five existing ones are **reconstructed**: each
has its own instruments, drums and arrangement, and keeps what it is known by
(owner, 2026-12-06: substantial reconstruction, identity preserved where
appropriate; this refines decision 2). The sixth, **Eclipse**, is original. Each comes with
the section and intensity map M3's reactions read, now taken from the notes
that actually sound.

**Tempo and length are fixed here, as planned: at the values of 2.6.** Every
part of the five keeps its bar count. The levels are built on them bar for bar
and M5 builds on exactly this. Eclipse is 172 bpm, 56 bars, 78.1 s. The owner
confirmed on 2026-12-06 that tempo, key and bar structure of the five stay as
set here unless a concrete compatibility problem is shown.

**Status (owner, 2026-12-06).** The implementation stays. **The music is not
approved**: nobody has heard it, and it cannot be approved on measurements.
The owner listens first, in the listening room (`?listen`) and in the game.
**M5 does not start before that.**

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
- **Determinism on the devices** (concern 3 of 2026-12-06): the checklist
  includes opening the testing build with `?selftest` on the Chromebook and
  the phone, in each browser used there. Every line must read `same`.
- **Sounds by ear** (concern 5): the checklist includes playing the lab and
  every track with sound on, on the Chromebook's speakers and on the phone,
  against the list in "Engineering concerns" below. Until then no sound of
  3.0 counts as heard.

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
11. `?selftest` reads `same` on every line on the Acer Chromebook and the phone (M7).
12. Every sound of 3.0 has been heard on real speakers, and `npm run sounds` passes (M7).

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
   **Eclipse** (owner, 2026-12-06). In code its id is `eclipse`.
5. **Regression pass before M2.** Done; see "Regression pass after M1".
6. **Version and workflow.** 2.6.0 until the release; same branch; no pull
   request until the release.

## Engineering concerns (owner, 2026-12-06)

Raised after M2 and dealt with before M3's features were written. Each is a
tracked item: what was done, what stands open, and the milestone it belongs to.

| # | Concern | State | Open, and where |
|---|---------|-------|-----------------|
| 1 | Solver: platform and zone state missing from its state key | Done | `dev/verify.ts` is still not aware of dynamics: M5, before the first track uses them |
| 2 | Daily Remix: the channel restriction | Done | Bound joins reduce the orders a track has; watch the count per track in M5 |
| 3 | Ghost and replay determinism across attempts and devices | Done here; **devices open** | `?selftest` on the Chromebook and phone: M7 (release criterion 11) |
| 4 | Route strip: zones and moving pieces | Done | The sixth track's card: M6 |
| 5 | Sounds never heard | Measured; **hearing open** | Listening on real speakers: M7 (release criterion 12) |

**1. Solver.** The search key left out what only tracks with moving things
have: the platform a body stands on, the zone it is in, and the step at which
each channel fired. Two states that differed only in those were taken for the
same and one of them dropped. That could not make the solver accept a track
that cannot be cleared (every run it returns is replayed through the real
simulation), but it could make it give up on one that can. The key now
includes them (`dynamicKey` in `src/game/dev/solver.ts`), only for tracks
with dynamics: the five 2.6 tracks are searched exactly as before.
`tests/solver-dynamics.test.ts` (15 tests): a lift over a pit, a platform
that travels sideways, light and heavy gravity, a ship in draughts, and
combinations with a cracked platform, a node and a timer, each solved with
timing error to spare, replayed in the simulation, shifted early and late,
and solved twice to the same run; three tracks that cannot be cleared are
refused.

**2. Daily Remix.** M2 refused to remix any track in which a channel reached
across a join between two parts. That rule is gone. A join that a channel or
a moving piece crosses now **binds** the two parts: they move as one, and the
track is remixed around them (`remixBonds`, `isRemixOrder(order, count,
bonds)` in `src/game/levels/remix.ts`). A timer moves with its part. The
checker says how many joins a track leaves free
(`npm run level -- check <file>`); the lab binds 1 of 3. The 2.6 tracks bind
nothing, and `npm run remixes` regenerates their stored orders byte for byte:
V2 remixes are untouched. A level designer is now limited only in this: a
track whose every join is bound has no remix, and the checker says so.

**3. Determinism.** `src/game/dev/digest.ts` folds a run into two numbers: a
state hash (the exact bits of position, velocity, flags, speed, platform,
zone and channel times, every step) and an event hash (step, kind, values,
place and timing of every event, in order). The drawn angle is left out on
purpose: it is the one value that goes through `Math.atan2`, which engines
may round differently, and nothing reads it back. `tests/determinism.test.ts`
(16 tests) holds the five tracks and the lab to stored digests, attempt after
attempt on one simulation, after a crash, and resumed from a snapshot every
97 steps. That last test found a real fault, **present in 2.6 too**: a
snapshot did not keep how far off the beat the last action was, so events
after a practice checkpoint carried the wrong timing value until the next
press. Fixed (`lastOff` in `Snapshot`).
`?selftest` in the address of any build plays every reference run three times
on the device and compares them with the numbers of the development machine:
`same`, `DIFFERENT` (the device computes otherwise) or `UNSTEADY` (the device
disagrees with itself). Node and headless Chromium 158 agree. **No real
device has run it.**

**4. Route strip.** The level card and the pause screen now show the zones
the reference run passes through (tinted bands: light, heavy, up, down),
stretches with pieces that move (travelling, triggered, crumbling), small
size (thin) and the pair (doubled), and name them per part for screen
readers. Seen on the lab in a browser; the 2.6 tracks have none and look as
before.

**5. Sounds.** `npm run sounds` renders every effect through the game's own
code in a browser's offline audio context and measures it: not silent, not
clipping, starts at once, dies away, and the pairs a player must tell apart
differ in loudness curve, brightness or length. `-- --out sound-check` writes
WAV files for listening. It found two faults in M2's sounds: leaving a zone
peaked at 0.004, a quarter of the quietest sound of 2.6, and a platform
breaking could not be told from dying. Both were rewritten. It is a measuring
tool: **a pass says the sound exists and has the right shape, not that it
sounds right.** To be heard at M7, on speakers: trigger, crack, break, zone
in (rising and falling), zone out, bump (soft and hard), warn (both
pitches), the air of a zone (high and low).

## M3 report

**Rule kept throughout:** nothing in M3 reads a clock of its own or anything
measured from the sound card. The world's state is a function of the beat and
of the song as written; the camera's of the run. `src/game/sim` gained one
pure function (`arrival`) that the simulation itself does not call. The
golden run hashes and the digests of all tracks are unchanged.

**The music's map** (`src/game/world/mood.ts`). For each song, per sixteenth
note: an intensity (the section's energy pulled towards how many parts are
actually playing, eased over a bar into a louder section but not into a drop,
which lands all at once), the climb of a riser, the snare, and which section
it is. `moodAt(map, beat)` answers the same beat the same way whatever was
asked before, so a replay and a held frame look as the run looked. It is the
per-song intensity map of the plan; M4's new songs get theirs for free.

What follows it:
- the track line burns low in a quiet part and high in a loud one, and
  answers the kick more the more is going on;
- the sky's level follows it, swells through a riser and is fullest as a
  drop lands;
- the half beats of the ruler along the ground answer the snare, and every
  mark stands taller through a riser;
- when a section begins, a front of light runs out along the ruler from the
  player over two beats;
- dust in the air: more of it the more the music does, drawn upwards through
  a riser.

**Announcing** (`arrival` in `src/game/sim/level.ts`). What is about to
change the track says so two beats ahead: a piece that will appear shows its
outline, firming up and filling from the middle, whole at the moment it is
solid; a piece that will move shows the outline of where it will come to
rest; spikes do both in the colour of danger. A piece on a timer is announced
whatever the player does; one fired by touch from the touch on. By ear, a
tick on each of the two beats before, the second higher. The zone that has
hold of the player is fuller and its edge lit, and has an air of its own
while the player is in it.

**Unbuilt ground.** Ahead of where the track has been built, where the
ground will be is drawn as a faint line at track height, broken at the pits:
a gap is seen before the ground around it arrives.

**Camera** (`src/game/render/camera.ts`). Four additions and one rule over
them: the player never sees less of what is coming than in 2.6.
- Speed: the faster the track, the further left the player sits (up to 4.5%
  of the width more track ahead at 1.5×). Never the other way.
- Carrying: on a lift or in a draught the view leans up to 1.1 cells the way
  the player is being taken.
- Impact: a hard landing, a ship striking a surface or a platform giving way
  nudges the picture by at most 0.16 cells; it is back at rest within a third
  of a second at any frame rate. Under the Screen shake setting.
- Sections: the view opens by 3.5% (half that when the section is not a
  drop) and closes again. It never closes in.
Reduced motion turns all four off, and the camera is then identical to
2.6's to the bit (tested). `tests/living-world.test.ts` (9 tests) runs a
40-second run on five screen shapes through every speed, carry, kick and
breath against the 2.6 camera, frame by frame.

**Sounds added:** `warn` (two pitches) and the air of a zone (`Sfx.air`),
both measured by `npm run sounds`; neither heard.

**Measured before and after** (`npm run regress`, the whole pass, headless
Chromium on a software renderer, 2 at a time): M2 tree 42 of 42 checks in
36.2 minutes, M3 tree 42 of 42 in 35.5. Draw calls per frame are unchanged
(4 to 5 on Low, about 6.1 to 6.8 on High, never more than 8). A frame of
Genesis on High has 71 shapes on average where it had 62 (the dust and the
line over unbuilt ground); the heap stays flat at 9.5 to 10.7 MB. Frame
times on the software renderer moved within their noise and say nothing
about a device. `tsc` clean, 353 tests, build, and `npm run sounds` (39
sounds) pass.

**Not done, and why.**
- Background structures that move, and layers in front of the track: not
  written. The sky reacts through its existing level; new structures belong
  with the new palettes and identities of M5, and a layer in front of the
  track needs criterion 7 checked on finished tracks.
- The relief on blocks is still faint next to their outline glow: M5, with
  the palettes.
- The music itself does not react to the run (no filter by zone): it would
  stack with the muffling of pause and crash, and cannot be judged unheard.
- The five 2.6 tracks have no dynamics, so on them M3 shows only the music's
  map, the camera and the line over unbuilt ground. Announcing, zones and
  their sounds were seen only on the lab.

**Not verified.** No GPU, no Chromebook, no phone; frame times are a software
renderer's. No sound was heard. How the camera *feels* (the lean, the nudge,
the breath) was not judged by anyone: only its limits were tested. The
amounts are constants at the top of `camera.ts` and are expected to be tuned
at M7 on the real devices.

## M4 report

**What M4 is.** The five soundtracks rewritten, a sixth written, and the part
of the audio engine that plays them rebuilt so that they could be: the song
format, the sequencer, the synthesiser and the drums. Nothing in
`src/game/sim` changed. The golden run hashes, the level signatures and the
digests are those of M3.

**Decision taken here: tempo and length.** The five keep their tempo, their
key and the bar count of every part (`tests/music.test.ts` holds them). The
levels, the practice parts, the route and the remix are cut at those bars, and
a level ends where its song ends. Changing them now would have broken every
stored golden run a milestone before the levels are redesigned, for nothing
the music needed. M5 builds on these values. Everything else about the music
was free to change, and did.

### The engine

- **A song is a function.** `src/engine/audio/song.ts`: `eventsAt(song, step)`
  gives the notes that begin at a sixteenth, from the song and the step and
  nothing else. The player, the offline renderer, the world's reactions and
  the tests all ask it. In 2.6 the same logic lived inside the player and
  could only be heard, not asked.
- **The format grew** so that six tracks need not be one arrangement: an
  instrument set per song (`Kit`: oscillator shape or its own harmonics,
  filter and its fall, attack, release, plucked or held, echo, reverb, side),
  a drum kit per song, a percussion lane (clap, rim, shaker, three toms),
  chord stabs, a second melodic voice, swing, a transposed part, chord
  voicings, a filter swept across a part, a downward noise into a break,
  three kinds of fill, and the **cut**: a number of sixteenths at the end of a
  part in which everything stops but the fill and the riser.
- **Drums are samples now** (`drums.ts`). 2.6 built each hit from oscillators,
  noise and filters when it was played: six nodes a kick, three a hat. Each
  drum of a song is computed once as numbers and a hit is one node. Fewer
  nodes, less work a step, and the same drum on every browser.
- **Entering a song in its middle** (`catchUpAt`): a resume, a checkpoint and
  a practice part now begin with the chord under the bar and any note held
  across the point, for as long as each has left. 2.6 began with nothing
  until each part next came round.
- **Two faults of 2.6 found by capturing the live output, both fixed:**
  1. *The game's clock could sit up to three audio blocks from the music for a
     whole attempt.* The transport read the audio clock a second time after
     starting the music; if the audio thread had moved on in between, the two
     origins differed. Captured on 2.6: Velocity's first start, 8.7 ms apart,
     and the clock 8.6 ms off on average for that run. Now the transport takes
     the music's own origin: 0.000 ms in every start measured.
  2. *A paused game was not silent.* The echo and reverb rang on at a level of
     0.002 half a second into a pause. A pause now closes them (`hush`); a
     crash and a restart still let the tail ring, on purpose.
- The scheduler looks 0.32 s ahead where 2.6 looked 0.22: the page can stand
  still that long without a note being dropped, and the game re-starts the
  music at the simulation's position at 0.3 s anyway.
- The world's map (`mood.ts`) is built from `eventsAt`: the snare the picture
  answers is a snare or clap that sounds (fills included), and through a cut
  the world's level falls to 0.4 of the part's.

### Track by track

All six: a filtered opening that opens up, a first build that ends in a snare
roll and a cut, a break that thins to one slow voice, a second build, and
drops that differ from each other. None of that was in 2.6, where
every part of every track was one template with five sets of notes.

| | Kept | Changed in the music | Changed in how it meets the game |
|---|---|---|---|
| **Genesis** 124, A minor | chords, the plucked figure, the tune | Round kick, hand claps and shaker in place of the snare; triangle pluck, soft saw lead, organ pad. Intro grows from four notes a bar. Break: bells play the tune at half speed. Drop 2: the tune an octave up, the 2.6 arpeggio under it as a bell answer, chord stabs. | Cuts of 4 and 8 sixteenths before the two drops; claps on 2 and 4 are what the ruler answers. |
| **Velocity** 136, D minor | chords, rolling bass, the tune | Hollow quarter-pulse lead; a galloping hat in every part; break in half time (snare on 3) with a triangle voice; build 2 doubles the kick to eighths; drop 2 is the cross-rhythm figure with stabs; **the last four bars are a whole tone higher** and bring the tune back. | Cuts of 4 before both drops; the half-time break halves what the world answers. |
| **Overdrive** 144, E phrygian | chords, the riff | Driven kick, noisy snare, resonant bass, detuned lead, chord stabs between the beats, toms out of the drops. The riff starts low on a square under a closed filter, and reaches the lead only at the drop. Drop 2 (11 bars) alternates two kick and snare bars and has the riff in two octaves. | Cuts of 2 and 4; tom fills and a riser end the drops. |
| **Quantum** 152, F sharp harmonic minor | chords, the figure | **The kick falls 3+3+2 instead of on every beat** in builds and drops; metallic hats; the figure on a glass-like wave, bells answering from the sides; the lifts go back to four on the floor; the last part is a whole tone up. | The picture's pulse follows the kick, so it is syncopated too; cuts of 4, 6 and 4. |
| **Apex** 164, C minor | chords, the anthem, the falling figure | Long heavy kick, wide detuned lead, clap on the snare. Break: the falling figure at half speed. The anthem carries the drops, the falling figure the lifts and the counter voice. **The last three parts are a whole tone higher.** | Cuts of 4, 8, 4 and 2; tom fills. |
| **Eclipse** 172, G dorian (new) | – | **No kick on every beat**: a broken beat (kick on one and late in the bar, snare on two and four, ghost notes), off sixteenths played 14% late. Growling detuned bass, bell lead, organ chords with the seventh. Two breaks, a long lift, and the last 12 bars a minor third up. 56 bars, 78.1 s. | No level yet (M5). Kick, snare, bass and tune are never swung (tested): what a player times by is on the grid. |

**The sixth track's identity and a name.** What comes after the summit: the
only track not built on four kicks a bar, in the one mode of the six that is
neither minor-dark nor bright. Proposed name: **Eclipse**. Alternatives:
*Afterglow*, *Horizon*. (The owner chose Eclipse on 2026-12-06; the id in code
is now `eclipse`.)

### Synchronisation

- `npm run music`, offline: in every song the kicks of a part are found by
  laying the kick's samples against the render; each is on its sixteenth
  within 3 samples (0.07 ms). Proved able to fail: with the scheduler made 2 ms
  late it reports 89 samples.
- `npm run audio:live`, the game in a browser with a real-time audio context,
  its output recorded in the audio thread with the context's frame numbers and
  laid against a render of the song from the position the game started it at:

| Situation | Genesis | Apex |
|---|---|---|
| first start | agreement 1.000, 0 samples | 1.000, 0 |
| pause (1.5 s) | output level 0; simulation stands still | same |
| resume | started at the paused step; 1.000, 0 samples; count-in silent | 1.000, 0 |
| restart | from 0; 1.000, 0 | 1.000, 0 |
| crash and retry | from 0; 1.000, 0 | 0.977, 0 (the crash's tail still ringing) |
| restored from a checkpoint | at the checkpoint's step; 1.000, 0 | 1.000, 0 |
| practice from part 3 | at the part's snapshot; 1.000, 0 | 1.000, 0 |

  First start of all six, and again 5 s on: agreement 0.999 to 1.000, shift 0
  samples. The sixth also from the middle of a bar of its second drop: 1.000,
  0. Clock and music origins 0.000 ms apart in every start.
- While running, over 430 to 540 frames a track: the transport 2.2 to 2.4 ms
  from the audio clock on average (the audio clock moves in 2.9 ms blocks),
  99 frames in 100 within 4.8 to 6.4 ms; the simulation between 0.6 ms ahead
  and 6.5 ms behind the music when a frame is drawn (a step is 4.2 ms).
- **A finding left as it is, for the owner:** the mixer's limiter delays
  everything by 264 samples (5.99 ms), music and effects alike, and the
  game's clock does not know. It was so in 2.6. Compensating is one line, but
  a player who calibrated by ear has those 6 ms in their offset already, so it
  is a decision and not a fix.

### Tests

- `tests/music.test.ts`, 12 new: catalogue and 2.6 shape; notation;
  determinism of `eventsAt` (forwards, backwards, twice); grid and swing; the
  picture's kick is the kick that sounds; the cut; the world's snare; entering
  in the middle (every third sixteenth of every track); six different pieces;
  drums; transposition; the transport's origin. 365 tests in all, passing.
- `npm run music`: 7 songs, all checks pass. `npm run audio:live`: 97 checks
  (six tracks, situations on Genesis), and 51 with the situations on Apex.
- `tests/living-world.test.ts`: one assertion changed. It held that the level
  one beat before a drop equals the level just before it; with a cut the level
  has fallen by then. It now holds that the level never climbs into a drop.
- `tsc` clean; build 413.3 kB (gzip 143.6), was 390.9 (136.8); `npm run
  sounds` 39 pass.
- Full regression (`npm run regress`, the whole pass, 2 at a time): 42 of 42
  checks in 36.0 minutes (M3: 42 of 42 in 35.5).

### Performance

| Song | Audio nodes a second, 2.6 → 3.0 | Scheduling a step, µs (2.6: 233 to 286) | Level at default volume, 2.6 → 3.0 | Peak |
|---|---|---|---|---|
| Genesis | 79.2 → 60.9 | 258 | 0.102 → 0.111 | 0.67 |
| Velocity | 95.5 → 67.1 | 206 | 0.115 → 0.109 | 0.63 |
| Overdrive | 107.1 → 84.3 | 214 | 0.111 → 0.116 | 0.58 |
| Quantum | 117.1 → 61.8 | 149 | 0.121 → 0.114 | 0.62 |
| Apex | 127.5 → 103.4 | 202 | 0.117 → 0.118 | 0.56 |
| Eclipse | 61.3 | 145 | 0.110 | 0.65 |

Every track makes fewer audio nodes than in 2.6 although it plays more parts,
because of the drums. Loudness was set to 2.6's so the effects keep their
balance against the music; peaks are lower (2.6: 0.73 to 0.77). The live game
at 480x270 runs at 59.96 fps as before; the heap stays at 11.3 MB through the
whole of Apex. Each song renders 5 to 14 times faster than it plays; that
figure moved by 40% between runs here and is not a comparison.

### Limitations

- **Nobody has heard any of this.** Balance was set from measurements of each
  instrument alone (kick, bass, lead, pad, hats) to conventional proportions.
  Whether a lead is harsh, a bass muddy or a tune good cannot be measured.
  `npm run music -- --out music-check` writes the six as WAV files for it.
- No sound card, no real device: output latency, a phone's loudspeaker, a
  wireless headset are M7's. The live capture is taken inside the page.
- In about one live session in ten on this 2-CPU machine the audio thread or
  the page was kept waiting: once a hole in the recording, once one note given
  up after a stall, once a frame where the clock read 19 ms off. The live
  check's limits for the clock were set before any measurement and were
  changed after it: 99 frames in 100 within 16 ms (was: every frame), and the
  simulation less than one step ahead (was: 0.5 ms). **The owner did not
  accept that. All three events were investigated and every one of these
  limits was replaced or justified: see "M4 follow-up".**
- Rendering a song twice gives samples that differ by up to 8e-7 of full
  scale. The notes and times are identical; the difference is the browser's.
- The sixth track has no level, card or preview: M5 and M6. The five still
  play their 2.6 layouts, which were not written for the cuts and fills.
- Daily Remix reorders parts; a cut can now be followed by a part that does
  not land with an impact. Not wrong, not designed. M5 regenerates the parts.
- The menu piece has new instruments; its 2.6 loudness was never measured.
- Stored volume and calibration settings are untouched.

## Decisions (owner, 2026-12-06, after M4)

1. **The limiter's 6 ms stay uncompensated.** No global change to timing.
   Measuring output latency, and an optional calibration, are investigated
   separately and must not shift anybody's existing calibration.
2. **The sixth track is Eclipse.**
3. **The music is approved by listening, not by measurement.** Before M5
   depends on it the owner hears all five redesigned arrangements and Eclipse:
   arrangement, mix, transitions, drops, balance of the instruments, and how
   it sits with the gameplay.
4. **Stalls and dropped notes are investigated**, the machine's doing told
   apart from the scheduler's. Limits are not widened to make a check pass.
5. **Tempo, key and bars of the five stay** as M4 set them, unless a concrete
   compatibility problem is shown.
6. M4's implementation stays committed; the roadmap and the versioning
   workflow continue (2.6.0, this branch, no pull request).

## M4 follow-up

Done after the owner's review of M4, before M5. Four things: a way to hear the
music, the stalls, the limits that had been widened, and output latency.

### Hearing it: the listening room

`?listen` after the game's address opens the **listening room** in place of
the game (`src/listen/listen.ts`; in every build, loaded only when asked for,
13 kB). It plays the six soundtracks and the menu piece through the game's
own player and mixer with nothing else running:

- each song as a strip of its parts; a part starts the song there;
- an arrow at every join starts two bars before it: the cuts, the fills and
  the drops, which is where an arrangement works or does not;
- ten switches take instruments out (kick; snare, claps and toms; hats and
  shaker; bass; arpeggio; lead; second voice; chords; stabs; risers and
  crashes), to hear the balance and what each part does;
- the music volume, with 0.8 as a new player gets it;
- "Render to a WAV file" saves a song as the game's mixer gives it;
- "This device": what the browser reports about its sound (latencies,
  underruns) and how the scheduler is keeping up, with a Copy button.

The five tracks that have a level are heard **with their gameplay in the game
itself**: the levels are still the 2.6 layouts, so this is also the test of
whether the new arrangements fit the gameplay they have to keep. Eclipse has
no level and is heard only in the listening room.

Checked here: the page loads, every song starts at any part, the position
readout follows, and the switches work (Apex from 20 s: level 0.087 with
everything on, 0.00002 with everything off, 0.066 with the kick alone). **Not checked: how any of it sounds.** There is no 2.6
against 3.0 switch (the 2.6 songs are no longer in the tree): the released 2.6
in a second tab is the comparison.

### The stalls: what was measured

`npm run audio:stall` (`scripts/audio-stall.mjs`) plays 30 s of Apex under
each condition and watches four clocks: the page's thread (a 10 ms timer,
frames, the browser's own report of long tasks), the audio thread (when each
128-sample block was produced by the wall clock, and whether any was left
out), the machine (`/proc/stat` five times a second, and the script's own
timer, which no page can hold up), and the player's own account (new counters
in `music.ts`: the longest it waited, the least it had scheduled ahead).

33 runs (a 34th was void: an edit of mine reloaded the page under it):

| Condition | Runs | Scheduler waited, at most | Least scheduled ahead (of 320 ms) | Steps given up | Audio blocks left out |
|---|---|---|---|---|---|
| The music alone | 3 | 44 ms | 284 ms | 0 | 0 |
| The game, Low, 480 × 270 | 7 | 54 ms | 273 ms | 0 | 0 |
| The game, High, 1366 × 768 (6.6 frames a second in software) | 2 | 31 ms | 291 ms | 0 | 0 |
| The music alone, 4 busy programs | 2 | 68 ms | 276 ms | 0 | 0 |
| The game, 1 busy program | 2 | 115 ms | 242 ms | 0 | 0 |
| The game, 2 busy programs | 3 | 139 ms | 226 ms | 0 | 0 |
| The game, 4 busy programs | 3 | 118 ms | 199 ms | 0 | 0 |
| The game, 8 busy programs | 2 | 123 ms | 191 ms | 0 | 0 |
| The game, this project's type check and tests alongside | 3 | 188 ms | 209 ms | 0 | 0 |
| The game, while the live check renders its reference in the page | 3 | 175 ms | 228 ms | 0 | 0 |

The host took 0.0 to 0.2% of the time and the script's own timer was never
more than 11 ms late: the machine as a whole did not stand still. With the
software renderer the two processors are 96 to 100% busy in every game run.

**The page held still on purpose** (the music alone): 50 to 340 ms, nothing
lost; 380 ms, one step; 450 ms, two; 600 ms, three. Each time the audio
thread went on undisturbed: sound that is already scheduled does not depend
on the page.

**No scheduling fault was found.** A step is given up only when the scheduler
was kept waiting longer than it schedules ahead; in no run was one given up
after a shorter wait. `tests/music.test.ts` now plays the scheduler against a
clock of its own with a stall at 40 alignments: up to the 0.3 s the game
rides out, not one note lost, moved or doubled; beyond, exactly the notes
whose time had passed, and nothing after them late.

### The three events of M4, one by one

1. **A hole in a recording: the check's fault.** The recorder stamped each
   8192 samples with the audio thread's frame counter. While the page makes
   audio nodes, that counter is now and then read **one block stale** and
   catches up on the next (0 to 21 times in 30 s; no sound is lost: the block
   count and the counter agree at the end of every run). One block in 64
   carried a stamp, so now and then a stamp was 2.9 ms early and looked like a
   hole. The recorder now counts its own blocks, and counts blocks the audio
   thread really left out: none in any run after the context has started. The
   old recordings no longer exist, so this explains the hole; it cannot be
   shown on it.
2. **A frame with the clock 19 ms off: the audio thread ran late, not the
   transport.** The audio clock advances a buffer at a time (10 ms here) and a
   buffer produced late holds it back. In all 25 runs that sampled the clocks,
   the furthest a frame found the transport from the audio clock is within
   half a buffer plus what the audio thread ran late in that run, measured
   independently in the audio thread: 5.8 to 16.3 ms on a quiet machine, 48 ms
   with eight busy programs where the audio thread ran 75 ms late. The average
   stays 2.1 to 2.5 ms everywhere (3.3 in that worst run). The M4 check also
   read the clock with a call that moves it; it now reads without.
3. **A note given up with 0.22 s scheduled ahead: not reproduced, not
   attributed.** No step was given up in 33 runs or in the live pass. The
   longest waits measured (188 ms with the type check and tests running
   alongside, 175 ms while the check's own render ran in the page) would have
   left 30 to 45 ms of 0.22 s: thin enough that one of them plus a little more
   explains it, and that is as far as the evidence goes. The run that lost
   the note recorded nothing but the count. Every loss now carries its
   evidence: how long the scheduler waited, the page's longest task, how late
   the script's own timer ran.

### The four limits that had been widened

| Limit | Before M4's failures | Widened to | Now | On what grounds |
|---|---|---|---|---|
| Transport against the audio clock | every frame, one fixed limit | 99 in 100 within 16 ms, worst 40 | average within a quarter of the audio buffer and 1 ms (3.5); worst within half a buffer, what the audio thread ran late in that session, and 2 ms (8.8 to 18.3 in the last pass) | derived from the audio thread's own timing, measured in the same session; holds in all 25 study runs, and is far tighter than 40 whenever the audio thread was on time |
| Simulation ahead of the music | 0.5 ms | less than one step (4.17 ms) | what the clock's smoothing can draw it back: 3% × 4 readings a frame × (half a buffer + lateness), 0.86 to 2.0 ms in the last pass | follows from `transport.ts`; measured 0.00 to 0.69 ms in the study |
| A kick on its sixteenth | 1 sample | 4 samples | **1 sample** | two causes found and removed in the check: it laid the bare drum samples against a kick the mixer had shaped (now: the kick as the same mixer gives it by itself), and in the first 50 ms of a context's life the limiter passes a soft kick 1 to 2 samples later (shown with a kick played by hand at 0, 128 and 1024 samples; now a quarter second of silence first). Five songs 0 samples, Eclipse and the menu 1 |
| Look-ahead of the scheduler | 0.22 s | 0.32 s | **0.32 s, kept** | not a limit of a check but the engine's margin, and it has a reason of its own: the game re-starts the music once the simulation is 0.3 s behind, and 0.32 s with the 30 ms interval is exactly what brings every note through a stall up to there. With 0.22 a stall of 0.2 to 0.3 s lost notes without a re-start (a test shows it). Cost: about a tenth of a second more notes scheduled ahead |

A note given up is never passed by the live check. It is `FAIL`, or
`DISTURBED` when the scheduler waited longer than the look-ahead and the page
had no long task of its own; the script then ends with status 3, which is not
a pass. The live pass on this tree: **97 of 97**.

### Found on the way, not changed

- **After a re-start of the music in mid-run the game waits out the output
  latency.** When the simulation falls 0.3 s behind, the music is re-started
  at its position with no lead, and the clock then reads that position less
  the output latency: the game stands for that long (31.7 ms here; on a
  wireless headset it would be the headset's whole latency). 2.6 does the
  same. It only follows a stall that is itself visible. Proposed for M7:
  start the music the latency further on. Not changed now: it is the game's
  clock.
- The game reads its clock up to four times a frame and each reading follows
  the audio clock by 3%: the smoothing therefore depends a little on what a
  frame does. Measured effect at most 0.69 ms.
- The scheduler runs on the page's thread. A sequencer in the audio thread
  would not care about the page at all. Not proposed for 3.0 unless a real
  device shows stalls beyond 0.3 s in play.
- The first Play after a page has loaded is followed by 0.2 s in which the
  page is busy (measured in the listening room). The game's lead-ins (0.6 to
  1.5 s) cover it; the listening room now gives its first start half a second.

### Output latency: investigation and proposal

**What the game does (unchanged).** The clock is the audio clock less a
latency: what the browser reports as `outputLatency` if that is between 0 and
0.5 s, else `baseLatency`, plus the player's own offset (`audioOffsetMs`, set
by hand or by tapping along to a click in Settings).

**Why the limiter's 6 ms are rightly left alone.** The click of the
calibration goes through the same mixer and the same limiter as the music. A
player who calibrated by tapping has the 6 ms in their offset already; adding
them globally would count them twice for those players and move everyone
else's timing by 6 ms. Nothing is changed.

**What a browser can say** (browser-compat-data of MDN, read 2026-12-06):

| Reading | Chrome | Firefox | Safari | What it is |
|---|---|---|---|---|
| `baseLatency` | 58 | 70 | 14.1 | the browser's own buffer |
| `outputLatency` | 102 | 70 | **18.4** | what the system says the output adds |
| `getOutputTimestamp()` | 57 | 70 | 14.1 | which sample is at the output now, with the page's clock at that moment |
| `playbackStats` | 146 | no | no | measured latency and **underruns** |

On Safari before 18.4 the game falls back to `baseLatency` and so compensates
too little by whatever the device's output adds. That is 2.6's behaviour too.

**Measured here** (a browser with no sound card playing into nothing: it shows
the readings exist and agree with each other, nothing about a real device):
base 10.0 ms; output latency 32.0 ms; output timestamp 34.8 ms behind the
audio clock (30.0 to 39.6); playback statistics 34.9 ms on average, no
underruns.

**What no browser can say:** how long the sound takes from the system to the
ear (a wireless headset may add far more than is reported), how late the
screen shows a frame, how late a press arrives. Only a person can close that
gap: by tapping (which is right for play precisely because it contains the
press and the person), or by sliding a flash against a click until they meet
(no press in it; says only sound against picture). A microphone would measure
output and input together, cannot tell them apart, and needs permission: not
proposed.

**Proposal. Nothing of it is built; none of it touches `audioOffsetMs` or
what it means, and no stored offset is ever changed by the game.**

1. *Readings from the real devices first.* The listening room's "This
   device" panel shows all four readings and the underruns, with a Copy
   button. The Chromebook's and the phone's figures, on speakers and on a
   headset, are the first facts this question gets. Goes into M7's checklist.
2. *Remember what the device reported when a calibration was made* (a new,
   optional field next to the offset; absent in old saves, which stay as they
   are). If the reported latency is later more than 40 ms from it (a headset
   was connected), Settings says so and offers the tap test. The offset is
   never moved without the player.
3. *The limiter stays uncompensated.* New tap calibrations contain it; old
   ones already do; untouched players are not moved.
4. *`getOutputTimestamp()` as the game's clock source,* instead of a clock
   that advances a buffer at a time and is smoothed: against it the transport
   sits 0.3 to 1.1 ms away on average here (1.6 in the most loaded run),
   against the stepped clock 2.1 to 2.5 (3.3). It would change the game's clock, so it is tried on the devices in M7
   and not introduced blind.
5. *Underruns in M7's testing build* where the browser reports them (Chrome
   146 on): the one direct sign that a device's sound card was not fed in
   time.
6. *Not proposed:* an offset per output device. Browsers do not reliably say
   which output is in use (`setSinkId` and `sinkId` are Chrome only).

### Changes

- `src/listen/listen.ts` (new), `src/main.tsx` (`?listen`).
- `src/engine/audio/synth.ts`, `music.ts`: `muted` (the switches);
  `marginMin`, `waitMax`, `lastStallAt` (bookkeeping, a few additions a run).
- `src/game/music/songs.ts`: the sixth track is `eclipse`.
- `scripts/audio-stall.mjs` (new, `npm run audio:stall`);
  `scripts/audio-live.mjs` (recorder counts its own blocks and times the
  audio thread; derived limits; reads the clock without moving it; `FAIL`
  against `DISTURBED`); `scripts/music.mjs` (kick laid against the mixer's
  kick; one sample).
- `tests/music.test.ts`: two tests of the scheduler under a stall, the name.

### Checks on this tree

- `tsc` clean; **367 tests** pass (365 at M4).
- Build: main script 414.06 kB (gzip 143.78; M4: 413.28 / 143.56); the
  listening room is a separate 13.25 kB, loaded only by `?listen`.
- `npm run music`: all pass, with the kick limit back at one sample.
- `npm run audio:live`: 97 of 97 with the derived limits.
- `npm run audio:stall`: 33 runs and the deliberate stalls, as above.
- Full regression pass: **42 of 42**, 35.6 minutes (M4: 36.0).
- Not run again: `npm run sounds` (the effects were not touched).

### Not verified

- **Nothing was heard.** The listening room exists so that the owner can.
- No real device: every latency figure above is a null device's; every stall
  figure is this 2-processor machine with a software renderer. How long a
  Chromebook or a phone keeps the page waiting in play is not known.
- The hole and the lost note of M4 are explained as far as the evidence
  reaches (above); neither old run can be replayed.
- What browsers do to a page's timers when its tab is in the background was
  not tested. The game pauses when hidden; the listening room does not.

## Visual direction (owner, 2026-12-06)

**The owner's finding, after looking at M1–M4 in the game:** the systems are
there but the difference is far too subtle. The game "still resembles
Geometry Rush 2.6 with additional lighting, a perspective floor and slightly
improved glow". 3.0 has to be a new visual experience, not 2.6 lit better.

**Asked for:** the environment rethought, not brighter; several background
layers with real depth and parallax; solids with dimension, material and
surface; light that visibly reaches the world; richer particles, atmosphere
and transitions; a more immersive camera and a world that reacts; a
recognisable look for each of the five tracks; Eclipse in the same direction
when its level is made.

**Not wanted:** more bloom, brightness, glow or particles; a different genre;
effects whose cost has not been measured; another set of unconnected
rendering features. Audit first, then one proposal.

**Done in answer: an audit and a proposal, no implementation.**
`docs/VISUAL-3.0.md`, with pictures in `docs/visual-3.0/`.

- *Audit.* The finding is confirmed, with 2.6.0 and today's tree pictured at
  the same moment of every track. The cause is structural: one backdrop
  shader serves every track and takes four colours from it; only the floor
  and block faces are lit; there are two depths; solids are an outline; the
  air is one mote. M3's "environment layers" were never written (corrected
  above).
- *Direction.* Every track is a place, lit by one light that can be seen, and
  the place changes as its song does. Genesis: first light over a still sea.
  Velocity: a raised line through a city in the rain. Overdrive: a foundry
  lit from below. Quantum: the inside of a crystal, where nothing glides.
  Apex: black rock above a storm, under an aurora. Eclipse: totality.
- *What it takes.* A scene per track in place of a palette (S1–S10 in the
  document). Layers, weather, scene states and most of the camera work use
  what exists; a sky program per scene, solids with faces and materials, the
  key light, and what lies under the track are engine work. No off-screen
  buffer is proposed: that stays in M7.
- *Cost.* Nothing is claimed. Every part gets a switch; a look room (`?look`)
  shows each scene with its switches and the device's frame times, so that the
  owner can see and measure it on the Chromebook and phone before levels are
  built on it; a script here ranks the parts against each other.
- *The mock-ups are not the game.* They were drawn by a script with the 2D
  canvas from the objects on screen in the real pictures.

**Where it would sit:** before M5, as its own piece of work, one track
finished before the next is begun. It does not depend on the layouts or on
the music's approval, which is still open.

**Answered by the owner (2026-12-06):** the direction, all six places, the
engine work and the look room are approved. Genesis first, and only Genesis.

## Genesis scene report (2026-12-06)

The first place is built: **Genesis, "First light"**, with the scene
foundation under it, a switch for every part and the look room. The full
account, with the measurements, is `docs/VISUAL-3.0.md` section 6.

**What changed in the game.** Genesis is a still sea before sunrise: its own
sky, two rows of standing stones at their own distances, glass slabs with
faces over water with their reflections, a sun that every lit thing takes its
light from, rising motes, and an arc that takes it from night to day with the
song (the sun breaks the horizon as the first drop lands). The grid floor is
gone from this track. The other four tracks draw as they did. Layout,
collision, music and version (2.6.0) are untouched.

**Engine.** A scene interface (`src/game/scene/`); a sky program and an
under-the-track program per scene, each with a plain form for Low; solids
with faces and a material per scene; a small program for scenery; the key
light; a dark keyline under hazards in a scene. A scene whose programs fail
to build is dropped and the track draws as before.

**Checks.** `npm run look:check` (the contract with play, on pictures): all
passed. Hazard contrast is no lower with the scene on any of 16 spikes
measured; the front layer puts no pixel in the lane or on the player;
Reduced motion keeps all 14 parts and stops them. 17 new tests (384 in all,
0 failing). Typecheck and build clean. Regression: 42 checks, all passing
after three of its rules were restated for a track with a scene (section
6.6 says which and why); every reference run clears at the same step.

**Cost, on the software renderer only.** As first written the scene broke
both limits (High +54%, Low +38% against the same frame before scenes). After
the changes listed in section 6.4 it is under what it replaces: High 97.6 ms
against 119.3 ms, Low 64.6 ms against 98.0 ms, and 12.5% under the real
2.6.0 on the reference run. Three parts are each worth more than the 5% that
calls for an argument (sky detail, solid faces, reflections, 11 to 12%
each); they are kept, with the reasons, for the owner to overrule.

**Not known, and not claimed:** anything about the Chromebook, the phone or
any graphics chip. The look room (`?look`) has Smoothness and Cost buttons
for exactly that; their results copied back are what is needed next.

**Waiting on the owner:** the look of Genesis on a real screen and in motion;
the look room's figures from the devices; whether the three parts over 5%
stay. The second place (suggested: Apex, as the heaviest) is not begun.
Musical approval of M4 is still open and separate.

