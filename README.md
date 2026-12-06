# Geometry Rush V.2

A one-button rhythm platformer: five handcrafted tracks, three vehicles,
everything locked to the beat. Built on Rush Engine 2, with all music and sound
synthesised at runtime.

Created by Ankan Barik.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ on :4173
npm test           # simulation, level and progression tests
npm run replays    # re-verify every level and regenerate src/game/levels/replays.ts
npm run remixes    # find the part orders the Daily Remix may use; writes src/game/levels/remixes.ts
npm run level      # check, export or describe tracks written as JSON (see "Tracks as data")
npm run visual     # screenshots of every screen at desktop and phone sizes, with layout checks
```

Run `npm run replays` after changing a level or the simulation. It fails if a
level can no longer be completed with all three shards. Then run
`npm run remixes`: the Daily Remix replays parts of the reference runs, so its
stored orders have to be checked against the new ones.

## Releasing

Release notes live in `src/game/updates/releases.ts` and nowhere else. To ship a
version, bump `version` in `package.json` and add an entry at the top of
`RELEASES` with the same version. The Updates & News screen, the menu marker and
the What's New notice follow from that entry; `npm test` fails if the two
versions disagree.

## Controls

| Action | Keyboard | Touch / mouse | Gamepad |
| --- | --- | --- | --- |
| Jump / fly / hold | Space, ↑, W, X | Tap or hold anywhere | A, B, D-pad up |
| Pause / resume | Esc, P | Pause button | |
| Restart | R | Pause menu | |
| Remove checkpoint (practice) | Z | Button, bottom left | |

The keyboard column lists the defaults. Each of the four actions can be rebound under
Settings, Gameplay; a key belongs to one action at a time. Esc always pauses and goes back,
and Enter, Tab, Alt, Backspace, Delete and the function keys cannot be bound. Touch, mouse
and gamepad input is fixed.

## Save data

Progress and settings live in `localStorage` under `geometry_rush_v2_profile`. Settings, Save
data can export that save to a file and import one back; an import is shown beside the
current save before it replaces anything. The save replaced by an import, or erased by a
reset, is kept under `geometry_rush_v2_profile_backup` as a single restore point.

## Practice from a part

Each track is divided into the parts of its song. `src/game/levels/route.ts` plays the
level's reference replay once and keeps, for every part, a calm moment of that run shortly
before the part begins; a practice run from a part starts on that snapshot with its counters
cleared. The same pass measures the breakdown shown on the level select (vehicles, gravity
flips, speed range), so none of it is declared by hand. A run that starts part-way never
counts as a Practice clear.

## Daily Remix

Each day one track is cut into the parts of its song and rebuilt in another
order, with the song rearranged the same way (`src/game/levels/remix.ts`,
`daily.ts`). Nothing is downloaded: the date picks the track and the order, so
everyone gets the same remix on the same day. Only orders listed in
`src/game/levels/remixes.ts` are used. `npm run remixes` stores an order when
the rearranged reference run clears it with all shards and the solver clears
it inside the track's timing budget. The remix has its own record in the save
(`daily`), gives no stars or shards, and counts a streak of days cleared.

A channel or a moving piece that reaches across the join between two parts
binds them: they move as one (`remixBonds`). `npm run level -- check <file>`
says how many joins a track leaves free. The 2.6 tracks bind nothing.

## Install and offline play

`npm run build` writes `dist/sw.js` from the template in `src/pwa/sw.js`, filled in with the
list of built files and a fingerprint of their contents. The service worker saves the page,
script, styles, icons and Latin fonts on first load, serves hashed files from that copy, and
fetches the page itself from the network first so a new build is picked up when online. A
new build replaces the saved copy once every open copy of the game has been closed. It is
registered in production builds only, and browsers require HTTPS (or localhost) for it.
`public/manifest.webmanifest` asks for fullscreen and landscape when installed. All paths
are relative, so the game can be hosted in any folder.

## Phones are landscape only

On a phone held upright the whole app is covered by a rotate notice and switched off: the
frame loop stops, input is swallowed, audio is suspended, and a run in progress is paused.
Turning the phone sideways lifts the notice and re-measures the canvas, with no reload. A
paused run waits in the pause menu.

A phone is a touch device whose shortest screen side is under 600 CSS px
(`PHONE_MAX_SHORT_SIDE` in `src/engine/orientation.ts`). Tablets, laptops and desktops are
never restricted, whatever the window shape. Where the browser has the Screen Orientation
API the game also asks for a landscape lock on the first tap, on entering fullscreen, and
from the "Rotate for me" button, but nothing depends on that request being granted.

## Tracks as data

A track can be written as a JSON document instead of TypeScript. A document is
a description (`meta`), an optional list of speed changes, the beat the track
ends at, and a list of steps. Each step is one call of the level builder with
its arguments named, and positions are in beats:

```json
{ "op": "spikes", "beat": 4.5, "n": 2 }
```

`levels/example.json` is a small complete one.

```bash
npm run level -- ops                         # every step and its arguments
npm run level -- check levels/example.json   # is it valid, and can it be cleared?
npm run level -- export genesis              # write a built-in track as a document
npm run level -- export all --out some/dir
```

`check` first reads the document and lists every mistake with its place in the
file and, where it can, what was probably meant. Then it runs the checks the
built-in tracks pass: exactly three shards, a song that exists at the track's
tempo, a player who never presses must not win, and the solver must find a run
that clears it with all three shards and still clears when every press is
moved a little early and a little late. When that fails it says how far the
search got, which is where to look. `--jitter` and `--nodes` change the
tolerance and the size of the search; `--replay out.json` saves the run found.
The exit code is 1 when anything is wrong.

To play a document, start `npm run dev` and open
`http://localhost:5173/?level=/levels/example.json`. It starts in Practice
under the id `playtest`, and nothing done on it is saved. This works in the
development build only.

The five tracks are still built from `src/game/levels/*.ts`; `export` writes
them out as documents that build the identical level, as worked examples. The
format lives in `src/game/levels/format.ts` and the checks in
`src/game/dev/check.ts`.

## Run codes

After a Normal run that reaches the end, the results screen has **Copy run
code**. The code (`GR2.` and then letters and digits) holds which track it was
and when the button went down and up, nothing else. **Levels → Race a run
code** takes a pasted code, replays those presses in the simulation and shows
the result that comes out, so a code cannot claim more than the run did. A
checked run can be raced: it appears on the track as an outline beside you.
Your own best run is never drawn while you play; after a clear, **Watch best
run** on the results screen plays it back. A code is tied to the exact layout it was made on, and one for
a Daily Remix to its day. The format is in `src/game/replay/code.ts`.

## Sync and frame rate

**Sync calibration** (Settings → Audio) plays a click and asks for 14 taps.
The taps are treated as points on a circle, so a cluster is found wherever it
lies; that is what lets it measure the 200 to 400 ms that wireless audio can
add (`src/game/calibration.ts`). The offset setting runs from -150 to +400 ms.

**Frame rate** is kept by two governors in `src/engine/budget.ts`. One thins
particles when frames run long and brings them back when there is room; it
works at every quality setting. The skyline and stars are not part of it: they
follow the Quality setting only, so the backdrop never changes mid-run. The other, on Auto only,
lowers the render resolution after effects have given what they can, and
raises it again later. Both go back to full quality if cutting changes
nothing, as on a display held at 30 frames a second. The FPS readout (Settings
→ Video) shows the current share of effects.

## World streaming

The track is drawn from **chunks** (`src/game/world/stream.ts`): stretches of
eight cells, each with a stable identity (track id and index), its bounds, and
lists of the authored objects that start in it, sorted by drawing pass. A chunk
is prepared a little beyond the right edge of the view (one a frame), drawn
while it is near, and returned to a pool once the last of it has broken up
behind the player. Five or six are held at a time, whatever the track's length.

Only drawing is streamed. `Level`, with its collision index, is compiled once
when a track is opened and the simulation reads it directly, so nothing here
can change what the player hits or when. The guarantee runs the other way:
from `SAFE_BEHIND` (3 cells) behind the player to `SAFE_AHEAD` (6 cells) in
front, every piece is fully built and none has begun to break.

Four fronts move forwards with the player and never back: pieces start to build
at `F` (just off the right edge), are in place by `G`, start to break at `D`
and are gone 2.6 cells later. A piece's progress is where it lies between two
fronts, so it depends on distance travelled and never on the clock; a pause
holds the world still. A jump of the player (restart, checkpoint, new track)
starts the stream over with the whole view in place.

`src/game/render/world.ts` draws from the chunks. Every instance goes through
one `put`, which moves, fades and lights it as its progress says and leaves
out what is outside the view. Long solids (ground, ceilings) are one instance
between the fronts and separate two-cell tiles where they are being built or
broken. Fragments come from the existing particle pool, so their number
follows the effects governor above. `Game.streamDetail()` picks how much
shows: 0 fade only (Reduced motion), 1 movement, 2 light trails and sparks.

`tests/stream.test.ts` sweeps every track at several view sizes and speeds and
checks the safe zone, that the chunks hold each object exactly once, that
ground tiles meet edge to edge, and that the pool does not grow.

## Lighting and the floor (3.0, in progress)

`docs/ROADMAP-3.0.md` is the plan for 3.0 and records what each milestone
measured.

A frame can hold six lights (`Renderer.light`). The player carries one; orbs,
pads, gates, saws and shards add their own. A shape is **emissive** unless
`Lit` is added to its shape number. Hazards and the player are emissive: they
look the same everywhere. Blocks and slabs are lit, with a bevel that gives
them relief, and the ground is `Shape.Floor`: a floor in perspective below the
track line with pools of light on it. Lit shapes are drawn by a program of
their own (`LIT_FS` in `src/engine/gfx/shaders.ts`) so that nothing else pays
for the lighting. The Low preset draws neither lights nor the grid.

The renderer draws shapes in exactly the order they are given. Every change
between lit and emissive shapes is one draw call, so the track hands them over
in groups: all lights, pieces that move and the floor (lit), the floor's line
and shade (emissive), slabs and blocks (lit), then hazards, items and
everything else (emissive). Pieces that move come before the floor so that one
which sinks below the track line goes into the ground instead of lying on it. Every
light has to be added before the first shape of a frame; `renderer.lateLights`
counts the ones that were not and must stay 0.

```bash
npm run regress                       # the whole pass: about 40 checks, slow
npm run regress -- --only frames      # runs | frames | flows
npm run regress -- --tracks apex --jobs 2
npm run regress -- --match "streaming off"   # checks whose name contains the text
```

`scripts/regress.mjs` plays every track in a headless browser on every quality
preset and lighting configuration, compares what was drawn with a second
drawing made one shape at a time, and walks deaths, restarts, practice
checkpoints, pause and laps. It writes `regress-report/report.md`. It needs
Chrome or Chromium (`CHROME_PATH`), as the visual checks do.

## Things that move (3.0, in progress)

The simulation can now change the track during a run. All of it happens in the
fixed 240 Hz step and all of its state is in the snapshot, so replays,
practice checkpoints and the solver treat it like everything else. A track
that uses none of it is simulated exactly as in 2.6 (`tests/golden.test.ts`
holds the proof: a hash of every step of every reference run).

| In the builder | What it is |
|---|---|
| `movingSlab`, `liftSlab`, `movingBlock`, `movingSpikes` | Pieces that travel to and fro in time with the song. A platform carries whoever stands on it, up and down. Sideways it slides underneath: the song alone moves the player along. |
| `crumble`, `crumbleAt` | A platform that breaks up a set number of beats after it is first touched. |
| `trigger`, `plate`, `timer` | What fires a **channel**: a node touched in the air, a plate stood on, or a beat of the song. A channel fires once in an attempt. |
| `reactBlock`, `reactSlab`, `reactSpikes` | Pieces that answer a channel: they move (`dx`, `dy` over `over` beats, `after` a delay), appear (`hidden`) or break up (`vanish`). |
| `floatZone`, `heavyZone`, `zone` | Gravity zones stretch time for everything vertical: at 2 a jump rises as high as ever and lasts two beats; at 0.5, half a beat. |
| `liftZone` | A steady push up or down. |

Where a moving piece is at any beat is one pure function (`placeOf` in
`src/game/sim/level.ts`) that the simulation and the picture both use, so what
is drawn is what is solid. The simulation reports what happened as events
(`Ev.Channel`, `Ev.Break`, `Ev.Zone`, `Ev.Bump`); sound, debris and sparks
hang off those and nothing else. Every builder method above is also a step of
the level format, and `npm run level -- check` reports a channel nothing
fires, a trigger nothing answers, overlapping zones and platforms too fast to
follow.

`levels/lab.json` is a test bench with one section for each of these. It is
not one of the tracks: open
`http://localhost:5173/?level=/levels/lab.json` in a development build.

## The world, the camera and the music (3.0, in progress)

Nothing here keeps time by itself. `src/game/world/mood.ts` works out from
the song as written, per sixteenth note, how much is going on, where the
risers climb, where the snare falls and where the sections begin;
`moodAt(map, beat)` gives the same answer for the same beat every time. The
track line, the sky, the ruler along the ground and the dust in the air
follow it.

What is about to change the track is announced two beats (`WARN_BEATS`)
ahead: the outline of a piece that will appear, or of where a moving piece
will come to rest, and a tick on each of the two beats (`arrival` in
`src/game/sim/level.ts`). Ground that has not been built yet is drawn as a
faint line, broken at the pits.

The camera (`src/game/render/camera.ts`) sits further back at speed, leans
the way a lift or a draught carries the player, gives a little on an impact
and opens for a moment when a section lands. The amounts are the constants
at the top of that file. One rule, tested frame by frame in
`tests/living-world.test.ts`: the player never sees less of the track ahead
than in 2.6. Reduced motion turns all of it off.

## Checking that every device plays the same run

Add `?selftest` to the address of any build (also the installed one). The
game plays the reference run of every track three times without drawing and
compares position, velocity and every event, bit for bit, with the numbers of
the development machine (`src/game/dev/digests.ts`). Each line reads `same`,
`DIFFERENT` or `UNSTEADY`. A ghost or a run code made on one device replays
on another only where every line is `same`.

When a track or the simulation is changed on purpose, `npm test` fails in
`tests/determinism.test.ts` and prints the lines to put in `digests.ts`.

## Checking the sounds

```
npm run sounds                      # measure every effect
npm run sounds -- --out sound-check # also write a WAV of each, to listen to
npm run sounds -- --only warn,air
```

Every effect is rendered through the game's own code in a browser's offline
audio context and measured: it is not silent, does not clip, starts at once,
dies away, and the pairs a player must tell apart by ear differ. It needs a
Chrome (`CHROME_PATH`). It cannot tell whether a sound is pleasant: that
takes ears.

## The music (3.0, in progress)

Six soundtracks (Genesis, Velocity, Overdrive, Quantum, Apex and the new
**Eclipse**), the menu piece and the click of the calibration tool, all in
`src/game/music/songs.ts` as data: a tempo, a key, a set of instruments, and
parts made of patterns written sixteen characters to the bar. The notation is
at the top of `src/engine/audio/song.ts`.

What a song plays at each sixteenth is a function of the song and the step and
of nothing else (`eventsAt`). The player (`music.ts`) asks it a third of a
second ahead of the audio clock and hands the notes to the synthesiser
(`synth.ts`); the world's reactions (`world/mood.ts`) ask the same function, so
the picture answers the notes that sound. Started in the middle (a resume, a
checkpoint, a practice part) a song also gets what was already sounding there
(`catchUpAt`): the chord under the bar and any note held across the point.

Drums are worked out once per song as samples (`drums.ts`) and a hit is one
audio node. The five tracks of 2.6 keep their tempo and the length of every
part, because the levels are built on them.

### Listening to it

Add `?listen` to the game's address (`http://localhost:5173/?listen`, or the
same on a build). The **listening room** plays every soundtrack through the
game's own player and mixer with nothing else running: start at any part,
hear the two bars that lead into any part (the cuts and the drops), switch
instruments off, change the volume, and save a song as a WAV file. At its foot
it shows what the device reports about its audio (latency, underruns) and how
the scheduler is keeping up; the Copy button puts that on the clipboard.

The five tracks that have a level are heard with their gameplay in the game
itself. Eclipse has no level yet and is heard only there.

### Checking it

```
npm run music                      # render every song, measure it
npm run music -- --out music-check # also write a WAV of each, to listen to
npm run audio:live                 # the game in a browser, its sound captured live
npm run audio:live -- --deep apex --out audio-check
npm run audio:stall                # where the time goes when the music stumbles
```

`npm run music` renders each song through the game's own mixer and checks that
it does not clip, that drops are louder than breaks, that the breath before a
drop is one, that both loudspeakers and one alone carry it, that every kick is
on its sixteenth, that a song started in its middle is the same music, and what
it costs in audio nodes against 2.6.

`npm run audio:live` runs the game with a real-time audio context, records
what leaves the page, and lays it against a render of the song after a first
start, a pause and resume, a restart, a crash and retry, a checkpoint and a
practice part: what sounds must be the song, at the position the game's clock
gives, to within half a millisecond.

How far the game's clock may be from the audio clock is not a chosen number
there. The recorder notes, in the audio thread, when each block was produced
by the wall clock; a frame may find the two clocks apart by half the audio
buffer and by as much as the audio thread ran late in that session, and no
more. A note given up as late is never passed: it fails, or, when the
scheduler was kept waiting longer than it schedules ahead and the page had no
long task of its own, it is reported as `DISTURBED` and the script ends with
status 3.

`npm run audio:stall` is a study, not a check. It plays the music alone, the
game at its plainest and heaviest, the game with other programs fighting for
the processors, and the page held still on purpose, and watches four clocks:
the page's thread, the audio thread, the machine (`/proc/stat` and its own
timer) and the music player's account of itself. It then says whose doing
each stall was. The player schedules 0.32 s ahead, which with its 30 ms
interval is exactly what covers the 0.3 s the game itself rides out before it
re-starts the music; `tests/music.test.ts` holds that.

None of this has ears. A song can pass all of it and be dull or harsh; that
takes the listening room and a person, and the game on a real device.

## Scenes and the look room (3.0, in progress)

In 3.0 a track is a place and not four colours: its own sky, things standing
at several distances, a material for its solids, one light that everything is
lit from, weather, and an arc that changes it with its song. So far **Genesis**
has one ("First light": a still sea before sunrise); the others draw as they
did. The direction, and what was built and measured, is `docs/VISUAL-3.0.md`.

A scene lives in `src/game/scene/`. It only draws: collision and the runs are
what they were. Every part of it has a switch, the quality settings take parts
away (Low keeps the sky, the light and flat colours), and Reduced motion keeps
the place and stops it moving.

Add `?look` to the game's address for the **look room**: the game's own
picture with its own run going through it, no sound, no save. Start at any
part of the song, set the arc by hand, draw it at any setting with the scene
or as it was before, switch each part off, and measure on the device in
front of you: **Smoothness** plays the run with the scene and without in
turns, **Cost** times one held frame every way and then without each part,
**Copy results** puts it on the clipboard.

```
npm run look:check                 # the contract with play, measured on pictures
npm run look:cost                  # what each part costs, by the look room's own buttons
npm run look:cost -- --only cost --seconds 3
npm run look:cost -- --size 844x390
```

Both need the development server running (`npm run dev`) and Chrome or
Chromium (`CHROME_PATH`), and write to `look-report/`. `look:check` exits
with 1 when a rule is broken: a hazard that reads worse with the scene than
without, anything of the front layer in the lane or on the player, a scene
that moves under Reduced motion. In a headless browser the picture is drawn
by a software renderer, so `look:cost` ranks the parts against each other on
that machine and says nothing about a graphics chip: that is what the look
room on the device is for.

## Visual checks

```bash
npm run visual                      # every size, every scene
npm run visual -- --size phone      # desktop, phone or phone-small
npm run visual -- --only settings   # scenes whose name contains this
```

The script starts the development server, walks the game in a headless
browser, and writes a screenshot of every screen, dialog and moment of play to
`visual-report/`, with an `index.html` to look through them. On each one it
checks that nothing was logged as an error, the page does not scroll sideways,
every control is on the screen or inside something that scrolls to it, a
dialog covers and fits the screen with its buttons in reach, and the stage is
being drawn. The exit code is 1 when a rule is broken.

It needs Chrome or Chromium. An installed one is found by itself; otherwise
set `CHROME_PATH`. It does not compare against stored pictures, so looking
through the report is still part of the job. A full run is about 100
screenshots.

## Layout

- `src/engine/` — WebGL2 renderer, particles, input, loop, Web Audio synth and sequencer, and the landscape-only gate (`orientation.ts`).
- `src/game/sim/` — deterministic 240 Hz simulation and the level-building DSL.
- `src/game/levels/` — the five tracks, their generated reference replays, and the route read from them (`route.ts`: parts, vehicles, section starts).
- `src/game/onboarding.ts` — the guided intro shown over the opening of the first track.
- `src/game/music/` — the soundtrack, written as data and synthesised at runtime.
- `src/game/progression/` — save profile, key bindings (`keys.ts`), cosmetics, achievements, and the read-only views the Records screen is built from (`career.ts`, `achievementInfo.ts`).
- `src/game/updates/` — the changelog behind Updates & News and the What's New notice.
- `src/game/render/` — themes, camera, world, player and effects drawing.
- `src/game/scene/` — the places of 3.0: what a scene is (`scene.ts`), and one file per track that has one (`genesis.ts`).
- `src/look/` — the look room (`?look`).
- `src/game/world/` — world streaming: the chunks of a track that are held ready to draw, and how far each piece is through being built or broken.
- `src/game/dev/` — solver and verifier used by the tests and `npm run replays`, the checks behind `npm run level` (`check.ts`), and play-testing a document (`playtest.ts`).
- `src/game/replay/` — run codes.
- `scripts/` — the command-line tools above; `levels/` holds track documents.
- `src/ui/` — Preact screens, components and styles.
- `src/pwa/sw.js` — service worker template; `public/` holds the web manifest and icons.
