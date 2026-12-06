# Geometry Rush 3.0 — visual direction: audit and proposal

Status: **approved by the owner on 2026-12-06** (direction, all six places,
the engine work, the look room). **Genesis is built**: see section 6, which
also lists where the build departs from sections 3 and 4. The other five are
not begun. Sections 1 to 5 are the proposal as it was approved, unchanged.

It answers the owner's
finding that after M1–M4 the game "still resembles Geometry Rush 2.6 with
additional lighting, a perspective floor and slightly improved glow".

It has three parts: what the renderer is and does today (the audit), what 3.0
should look like and why that is one idea and not a list (the direction, with
all five tracks and Eclipse), and what it takes to build and how the cost of
each part is measured before it is kept.

The pictures are in `docs/visual-3.0/`:

- `comparison.jpg` — the same moment of each track: 2.6.0, today, proposed.
- `arcs.jpg` — each proposed place at three points of its song.
- `index.html` — the same, larger, with a button that moves the camera in a
  mock-up so the layers can be seen sliding. With the dev server running it is
  at `/docs/visual-3.0/index.html`.

![The same moment of each track: 2.6.0, today, and proposed](visual-3.0/comparison.jpg)

**The right-hand column is not the game.** A script (`visual-3.0/mockup.js`)
drew it with the browser's 2D canvas from the objects that were on screen in
the middle column. See "What the pictures are, and are not" at the end.

---

## 1. Audit

### 1.1 The finding is right, and the pictures show it

The left and middle columns above are 2.6.0 and the 3.0 branch at `563fd7b`,
at the same beat of the same run. Between them, what M1–M3 changed in the
picture is: a perspective grid on the floor, a bevel on blocks, and light
that pools on the floor near things that glow. The sky,
the skyline, the composition, the materials and the colour are the same.

That is not a tuning problem. Turning the lights up would not change it. The
reasons are structural, and they are these five.

**1. There is one place, in five colours.** The whole backdrop is one
full-screen shader (`BG_FS` in `src/engine/gfx/shaders.ts`): a sky gradient, a
glow at the horizon, slow diagonal shafts, stars, and two rows of stepped
blocks at parallax 0.10 and 0.26. Every track runs the same shader. The only
thing a track gives it is four colours (`sky0`, `sky1`, `accent`, `accent2`;
`src/game/render/theme.ts`). A track's "identity" is a palette.

**2. Nothing is lit except the floor and the faces of blocks.** M1's lights
(six a frame) reach the lit program only: the floor quad and blocks. The
backdrop has no light uniform. So a saw, the player or a gate can brighten the
ground under it and nothing else: no light on the skyline, none in the air.
There is also no light that belongs to the place: no sun, no source. The
lighting has nothing to say about where you are.

**3. There are two depths: the track and a wallpaper.** The frame is drawn
backdrop → track → particles → player (`Game.render`). There is no layer
between the far skyline and the track, and none in front of the track. The two
skylines slide sideways only; vertically everything moves as one sheet with
the horizon line.

**4. Solids have an outline, not a surface.** A block is a dark fill, a bright
line and a halo. M1 added a bevel from the slope of the distance field and M1's
own report says the relief is "faint next to their outline glow". There is no
top, no side, no thickness, no material: glass, iron and rock would all be the
same rectangle. The ground is a glowing line with a wall under it.

**5. The air is thin and the same everywhere.** The ambient effect is one kind
of mote, seven to thirteen a second with the music's level, taken from the
same pool of 1536 particles that play uses, in the track's second accent
colour, on every track.

### 1.2 What M1–M4 delivered that the picture can use

A good deal, and almost none of it is wasted. It is plumbing that has not been
given anything to carry.

| System | Where | What it can do today |
|---|---|---|
| Instanced shapes | `renderer.ts`, `SHAPE_FS` | 4096 a frame; box, circle, triangle, saw, soft blob, fade, block, hexagon; each with fill, line, glow. Drawn in the order given; `setCamera` can be called between groups. |
| Lit program | `LIT_FS` | Up to 6 lights with priorities; bevel and face shading on boxes and blocks; kept apart from the plain program because merging them cost a sixth of the frame on the software renderer (M1). |
| Floor | `Shape.Floor` | One quad: perspective grid and pools of light. |
| Living world | `world/stream.ts` | The track is built ahead of the player and broken behind, piece by piece, with detail levels 0–2. |
| The song as data | `world/mood.ts`, `audio/song.ts` | `intensity`, `rise`, `snare`, `sweep`, `drop`, section index and kind, for any beat, from the same pure function the music plays from. |
| Themes | `theme.ts`, `meta.themes` | Palettes cross-fade at `theme` triggers over 1.5 beats. |
| Camera | `render/camera.ts` | Look-ahead with speed, impact spring, a breath as a section lands, zoom by trigger, shake. |
| Quality | `engine/budget.ts`, `QUALITY` | Low / Medium / High / Auto; a governor that thins effects, then resolution; lighting off below a 0.4 share. |
| Reduced motion, flashes, shake | settings | Honoured throughout; reduced motion is bit-identical to 2.6. |

### 1.3 What the roadmap promised and where it stands

- M3's first line reads "Environment layers: animated background structures,
  wind-driven particles, energy fields", and the milestone is marked done. Its
  own report says: "Background structures that move, and layers in front of
  the track: not written." They were put off to M5 "with the new palettes and
  identities". **That bullet of M3 was not delivered**, and the roadmap now
  says so (see its "Visual direction" section).
- Block relief: put off to M5 in both the M1 and M3 reports.
- Off-screen bloom: put off to M7.
- So the roadmap already held the missing work, but as three loose items at
  the edges of other milestones, with no picture of what they add up to. This
  document is that picture.

### 1.4 What the existing systems can reach, and what they cannot

Sorted by what the owner asked for.

| Asked for | With what exists, unchanged | Needs engine work |
|---|---|---|
| 1. The environment rethought | New palettes. Props made of the existing shapes, drawn at their own distance by calling `setCamera` per group. | A sky that differs in **structure** per track: today one shader serves all. A scene description to replace "four colours". |
| 2. Layers, depth, parallax | Any number of layers of simple shapes behind the track; distance haze by mixing each shape's colour toward the haze on the CPU (no shader cost). Vertical parallax is arithmetic. | A pass **in front** of the track with a guard that keeps it off anything that matters. Complex silhouettes (ridges, cloud, aurora, windows by the thousand) belong in the sky shader, not in instances. |
| 3. Dimension, material, surface | Nothing more than today's bevel. | A solid with **faces**: top, side, underside. Surface patterns per material. Both are new shader work in the lit program. |
| 4. Light that reaches the world | The floor pools. | One **key light** per scene, known to the sky, the layers, the solids and the floor. The frame's strongest lights passed to the near backdrop. Floors that are something (water, wet steel, grating, mirror, cloud) instead of one grid. |
| 5. Particles, atmosphere, transitions | More kinds of particle from `Fx`; section changes through `mood`. | Weather as its own field with its own budget, so it never takes particles from play. Scene states that change the place, not only its colours. |
| 6. Camera and reactions | Zoom at sections (the trigger exists); layers that shake less the further they are. | Roll of a degree or two in ship and wave. Per-section framing. |
| 7. A look per track | No. | All of the above, as data per track. |
| 8. Eclipse in the same direction | — | Nothing extra: a sixth set of the same data. |

The plain answer to "what can the existing systems achieve": a better-dressed
version of today. Layers of flat shapes, new colours, more motes. The things
that make the mock-ups different — a sky that is a place, faces on solids, a
light everything agrees on, a floor that is something — are engine work. It is
a bounded amount, listed in section 3, and all of it hangs on one change:
**a track stops being a palette and becomes a scene.**

### 1.5 What is known about cost, and what is not

Known, from M1, on the software renderer, whole runs of Apex at 1366 × 768:
2.6 took 129.8 ms a frame; today's High 131.3; with lighting and grid forced
off 124.1; the Low preset 118.6. So everything that separates High from Low
— skyline, stars, shafts, lights, grid — is about 13 ms in 131, a tenth. Two
sessions of one build differed by about 4 ms.

Not known: anything on a GPU. Every figure this project has is from headless
Chromium on SwiftShader with both processors busy. They rank shaders against
each other; they are not frame times on a Chromebook or a phone. Not
re-measured on the M3 or M4 tree. No draw-call or instance counts were taken
for this audit.

---

## 2. The direction

> **Every track is a place, lit by one light you can see, and the place changes
> as its song does.**

That sentence is the whole proposal. Each clause removes one of the five
causes in 1.1, and each track is the same sentence with different nouns.

### 2.1 Six rules every scene follows

1. **A place.** Somewhere with a name, that could be described to someone who
   has not seen it. Not "blue", but "a railway over a city in the rain".
2. **A light you can see.** One source in the picture — a sun, a city, a
   river of metal, a star, an aurora, a black sun. Everything that has a
   surface is lit from its side: backdrop, solids, floor. The six play lights
   of M1 stay, and now have a world to fall on.
3. **Five distances.** Sky; far; middle; just behind the track; the track; in
   front. Each slides at its own rate, sideways and vertically, and the
   further it is the more of the air's colour it takes.
4. **One material.** What the track is made of on this track: glass, steel,
   iron, crystal, obsidian, polished stone. Solids have a top, a side and an
   underside, and the key light decides which is bright.
5. **One weather.** What is in the air: motes, rain, sparks, lattice points,
   snow, ash. It moves the way the place says and answers the song.
6. **An arc.** The place at the last bar is not the place at the first. The
   change is tied to the song's sections, which `mood.ts` already knows.

### 2.2 What does not change: the contract with play

The game stays the game. These hold on every scene, and each has a check.

- **Collision is untouched.** Scenes are drawing only. The golden run hashes
  stay as they are. Everything a mock-up shows under or behind the track is
  scenery.
- **The track is the brightest, sharpest thing on screen.** The backdrop
  behind the lane stays below a set contrast. *Check:* from screenshots of
  reference runs, the luminance contrast of every hazard against the pixels
  around it must be no lower than it is today on the same frame.
- **Danger owns its colour.** No scene uses the track's hazard hue for
  anything else.
- **Nothing in front of the track covers play.** The front layer lives below
  the floor line, above the ceiling line and in the corners, never over the
  lane ahead of the player. *Check:* no front-layer pixel inside the box of
  any hazard, item or the player, on every frame of the reference runs.
- **The safe viewing distance ahead never shrinks** (M3's rule, kept).
- **Flashes are a setting.** Lightning and the eclipse's flare obey `flashes`
  and reduced motion, and are never more than three a second.
- **Reduced motion keeps the place and stops what moves by itself.**
- **Low stays cheap.** Low draws the sky, the key light and the material's
  flat colours: a different place from the others, at today's Low cost.

Honest note: the mock-ups do not all meet the second rule yet. Quantum's saws
sit on a brighter backdrop than today's and read less strongly. That is what
the check is for.

### 2.3 The five tracks

Each row of `comparison.jpg` is one of these. The arcs are in `arcs.jpg`.

![Each place at three points of its song](visual-3.0/arcs.jpg)

#### Genesis — First light
*124 bpm, A minor. The first track anyone plays.*

- **Place.** A still sea before sunrise. Standing stones hang over the water,
  some still in pieces, as if the world were being put up.
- **Light.** The sun, on the horizon. Every stone has a thin lit edge on the
  sun's side; the sea carries its road of light; slabs are bright on top.
- **Distances.** Sky and stars → far shore in haze → two rows of stones, each
  with its picture in the water → mist on the water → the track → a few motes
  near the eye.
- **Material.** Glass. Slabs that float, bright along the top edge, see-through
  enough to take the sky's colour, each with a broken reflection below. A pit
  is a gap between slabs with the sea under it.
- **Weather.** Slow motes of light rising.
- **Arc.** First bars: night, stars, no sun, the stones dark. Build: the
  horizon warms. First drop: the sun breaks the horizon. Break: it holds.
  Last drop: it is up, the stars are gone, the sea is gold.
- **Reactions.** A landing sends a ring across the water under the slab.
  Stones' loose pieces settle on the bar.
- **Why this for Genesis.** It is the calmest, clearest scene, for the track
  that teaches; and a sunrise is the plainest possible arc.

#### Velocity — Night line
*136 bpm, D minor. The track about speed.*

- **Place.** A raised line through a city at night, in the rain.
- **Light.** The city itself, from below and behind: windows, signs, the
  lamps on the gantries. The clouds are lit from underneath.
- **Distances.** Cloud → far towers, windows as dots, red lamps on the tall
  ones → near towers with lit floors and signs → a second line lower down,
  its traffic streaks going the other way → gantries just behind the track →
  the track → the wire overhead and a mast, out of focus.
- **Material.** Steel deck, a strip of light along its edge, wet on top, on a
  truss with the city visible far below. Height is the point: today's ground
  is a wall; here it is a bridge.
- **Weather.** Rain, slanted by the speed of travel. Splashes on the deck.
- **Arc.** Tied to the speed gates more than to the sections: faster means
  flatter rain, gantries closer together in time, the far city drawn out into
  streaks. The break goes through a tunnel (lamps passing overhead, the city
  gone); the drop comes out onto the open bridge.
- **Reactions.** **A gantry stands on every bar line.** The scenery is a
  ruler for the rhythm, which is what M3 meant by "none decorative only".
- **Not shown.** The tunnel and the streaking are described, not drawn: the
  three Velocity pictures in `arcs.jpg` differ only in the rain.

#### Overdrive — The foundry
*144 bpm, E phrygian. Ship sections, saws, the heaviest sound of the first three.*

- **Place.** A furnace hall: wheels, rods, columns, smoke.
- **Light.** **From underneath.** A river of molten metal runs below the
  walkway. Undersides glow, tops are dark, columns brighten toward their feet.
  It is the one scene lit from below, and that alone sets it apart.
- **Distances.** The dark of the roof → far furnaces with lit mouths, in smoke
  → great wheels and rods → riveted columns → the track → pipework, low, out
  of focus.
- **Material.** Iron plate, riveted, in courses. The face that looks down is
  the bright one.
- **Weather.** Sparks rising; smoke.
- **Arc.** First bars: a cold hall, pilot lights. Build: the furnaces light
  one after another. First drop: the pour — the river comes up to full
  brightness and the hall with it. Break: it dulls and crusts. Last drop:
  full blast.
- **Reactions.** Wheels turn a tooth a beat. Rods come down on the kick. A
  spray of sparks where a rod lands.
- **Changed after the first draft.** The wheels were bright red and the saw
  was hard to see against them. They are now dark shapes with a lit rim, and
  the light is kept below the walkway.

#### Quantum — The lattice
*152 bpm, F♯ harmonic minor. Wave mode, gravity flips.*

- **Place.** Nowhere with a ground or a sky: the inside of a crystal. Lines
  run to a point of light at its heart; six-sided columns hang at angles;
  stacks of cubes sit beside fainter copies of themselves.
- **Light.** The heart: a white point with a cross of rays and a ring split
  into its colours. Every facet that faces it is the bright one.
- **Distances.** The lattice receding to the heart → far crystals → cube
  stacks and their doubles → the track and its mirror → shards in the
  corners, out of focus.
- **Material.** Crystal: faces cut on the slant, thin bright edges split into
  two colours. The floor is a mirror: what stands on it shows in it.
- **Weather.** Points that travel the lattice a cell at a time and turn
  corners.
- **The rule of this place: nothing glides.** Scenery moves in steps, on the
  beat. It is here, then there. No other scene moves like it.
- **Arc.** First bars: the lattice whole and orderly. Build: it brightens in
  waves. Drop: it comes apart — columns tilt, doubles drift further from
  their originals. A gravity flip turns the whole place over, mirror and all.
  Last bars: it snaps back into order.
- **Not shown.** The pictures show the tilt only faintly. The flip is not
  drawn at all.

#### Apex — Above the storm
*164 bpm, C minor. The hardest of the five.*

- **Place.** The top of the world: black rock over a sea of cloud, peaks
  coming up through it.
- **Light.** Two: the aurora overhead, and lightning inside the cloud below.
  Rock is edged green on top; cloud lights from within on the snare.
- **Distances.** Stars and aurora → far peaks → the cloud sea in rolls →
  spires with snow → basalt columns just behind the track → the track → cloud
  blowing through, low.
- **Material.** Obsidian: black, glossy, veined with green, snow lying on
  whatever faces up and blowing off the lee edge.
- **Weather.** Snow on a hard wind, in gusts.
- **Arc.** The strongest of the five. First bars: inside the cloud; nothing
  beyond the track can be seen. Build: climbing out; peaks appear. First
  drop: above it — the sky opens and the aurora lights. Middle: the storm,
  lightning under the track. Last bars: the aurora across the whole sky.
- **Reactions.** Lightning on the snare (subject to `flashes`). The veins
  pulse with the bass. The wind turns at section changes.

#### Eclipse — Totality
*172 bpm, G dorian, swung. Song exists; no level yet.*

![Eclipse: the place only](visual-3.0/intended-eclipse.jpg)

- **Place.** A plain under a total eclipse. Broken arches and rings.
- **Light.** The black sun and its corona. It is the only scene where the
  light is a ring round a darkness: everything is drawn by a thin edge of
  light coming round it, and the horizon glows all the way round, as it does
  in a real totality.
- **Material.** Polished black stone with a line of gold let into it (the
  bell lead's colour).
- **Weather.** Ash hanging, drifting up. Bands of shadow rippling over the
  ground.
- **Arc.** Each drop is the "diamond ring": a bead of sun flares at the edge
  of the disc and for those bars the world has hard light. Breaks fall back
  into totality. The corona's streamers sway on the swung beat.
- **How it joins.** It is not a special case. It is the sixth set of the same
  six things, and it is built when its level is (M5), on whatever the first
  five have proved. The picture has no hazards or player in it because there
  is no level to take them from; inventing one would be showing a game that
  does not exist.

### 2.4 The camera

- **Layers part vertically as well as sideways.** A jump lifts the camera and
  the far world barely moves: depth for free, on every jump.
- **A wider frame as a drop lands** (a few per cent, through the zoom that
  exists). It only ever shows more ahead, so the viewing-distance rule holds.
- **A degree or two of roll** in ship and wave, following the climb. Off with
  reduced motion.
- **Shake that falls off with distance.** The track shakes; the far world
  does not. Today the whole picture shakes as one sheet.

---

## 3. What it takes

One change carries the rest: a **scene** per track, in place of four colours.

| # | Work | Kind | Serves |
|---|---|---|---|
| S1 | **Scene description.** Key light, layers, material, weather, states by section, as data per track. `meta.themes` keeps the colours. | new, small | all |
| S2 | **A sky program per scene.** Each track's own shader, built from shared pieces (haze, key light, noise), compiled on entering the track. Only one is ever bound, so a scene pays only for its own sky. Replaces today's shared one rather than adding to it. | engine | 1, 2, 7 |
| S3 | **Layer passes.** Groups of existing shapes drawn at their own distance, before and after the track; haze mixed into their colours on the CPU. | existing renderer, new caller | 2 |
| S4 | **Solids with faces, and materials.** Top, side and underside in the lit program; a surface pattern per material, chosen when the program is built so that no pixel pays for a material it is not. | engine | 3 |
| S5 | **The key light.** One direction and colour, given to the sky, the solids and the floor. The two strongest play lights also reach the near backdrop. | engine, small | 4 |
| S6 | **What is under the track.** Per scene: water, a truss over a drop, a river of light, a mirror, cloud. **Replaces M1's grid floor** on these tracks. | engine | 1, 3, 4 |
| S7 | **Weather field.** Its own instances and its own budget; positions from a seed and the clock, so it holds nothing and never takes from play's 1536. | new, small | 5 |
| S8 | **Front layer and its guard.** Drawn last; kept off the lane by rule and by test. | new | 2, 6 |
| S9 | **Scene states.** The arc: values that follow `mood`'s sections and blend, as palettes do now. | existing `mood`, new use | 5 |
| S10 | **Camera.** Vertical parallax, section framing, falling-off shake; roll needs one new term in the camera transform. | mostly existing | 6 |
| — | Off-screen buffer (true bloom, heat haze, refraction). | **not proposed**; stays in M7 | — |

On the last line: no scene here depends on a second render target. Every
mock-up is made of flat fills, gradients and added light. If M7 measures an
off-screen pass as affordable, heat over the foundry and true reflection on
the wet deck are where it would go. The direction does not wait for it, and it
is not a way to get there by turning bloom up.

---

## 4. Measuring cost before keeping anything

The owner's rule: no expensive effect without its cost measured. The plan:

**Every part has a switch.** S2–S8 and each layer of each scene can be turned
off alone. Nothing is built that cannot be.

**A look room, `?look`,** made the way the listening room was: each scene
alone, moving, with its switches, the song's arc on a slider, and a "This
device" panel showing frame time (median and worst 1%), instances, draw calls
and, where the browser offers it, time on the GPU, with Copy. It is how the
owner sees the look on the Chromebook and the phone **before** levels are
built on it, instead of at M7.

**A cost script here,** `scripts/look-cost.mjs`: each scene, each switch on
and off in alternation inside one session (sessions differ by about 4 ms, so
only same-session pairs count), reporting milliseconds a frame on the software
renderer. It ranks; it does not predict a device.

| Part | What could make it dear | Measured by | If it is over |
|---|---|---|---|
| Sky program (S2) | Every pixel runs it. Cloud, aurora and windows are the heavy ones. | Switch against today's sky, per scene. | Fewer octaves or rows at Medium; gradient and key light only at Low. |
| Layers (S3) | Overdraw: large shapes over large shapes. | Instances, and switch per layer. | Drop the middle layer at Medium. |
| Solids with faces (S4) | More pixels per solid; pattern maths in the lit program, which M1 showed is sensitive. | Switch faces and pattern separately. | Faces without pattern; then today's blocks. |
| Key light (S5) | A few more operations per lit pixel. | Switch. | It is the last thing to go: without it there is no scene. |
| Under the track (S6) | Replaces a full-width quad with another. | Against today's grid floor. | A flat gradient of the same colours. |
| Weather (S7) | Instances and overdraw; rain and snow are the many. | Count halved and doubled. | Count follows the tier; off at Low. |
| Front layer (S8) | Large, soft, over everything. | Switch. | Off at Medium and below. |

**Proposed limits, for the owner to set:**

- On the owner's devices, at the tier the device runs: a full run of the
  heaviest scene holds 60 frames a second at the median, with no more than
  1% of frames over 25 ms. A part that breaks this drops a tier or goes.
- Here, as a tripwire only: High, whole frame, no more than 15% over today's
  tree in the same session; any one switch worth more than 5% is argued for
  or cut.
- Low costs no more than today's Low.

Nothing in this document claims a cost. The mock-ups were drawn by a 2D
canvas and their speed means nothing.

---

## 5. Order of work, and what needs deciding

**Proposed order.** One track finished before any other is begun, so that what
is judged is a whole place and not a set of features.

1. **The scene foundation and one track, complete** (S1–S10 as that track
   needs them), in the look room and in the game on its present layout.
   Measured here; looked at and measured on the owner's devices.
2. **A second track chosen to be the heaviest**, as the stress test.
3. The other three.
4. Eclipse's scene with its level, in M5.

It can go ahead of M5 and alongside the listening: a scene follows the song's
sections, which decision 5 fixed, and does not depend on the layouts. M5 then
designs levels into finished places — a tunnel where Velocity's break is, the
flips where Quantum turns over.

**Decisions asked of the owner:**

1. **Is this the direction?** A place, a visible light, an arc — and are these
   the five places? Any of them can be changed now for the price of a
   paragraph.
2. **The engine work** in section 3, in particular a shader per scene (S2),
   solids with faces (S4), and replacing M1's grid floor (S6).
3. **Which track first.** Suggested: Genesis (the first thing a player sees,
   and it uses every part once), then Apex (the heaviest sky).
4. **Trying it on the Chromebook and phone early**, through the look room,
   rather than waiting for M7. Without that, every cost stays a
   software-renderer figure.
5. **The limits** in section 4.

Musical approval of M4 is still open and is separate from this.

---

## What the pictures are, and are not

- **Left and middle columns:** the game, in headless Chromium on the software
  renderer, 1366 × 768, High, paused nine beats into the first drop with the
  pause dialog hidden. 2.6.0 is commit `2ce61f8`; today is `563fd7b`.
- **Right column and all of `arcs.jpg`:** drawn by `visual-3.0/mockup.js` with
  the 2D canvas, from the camera, palette, player and objects recorded at that
  moment (`visual-3.0/states.js`). The solids, spikes, saws and player are
  where the game had them.
- The heads-up display is left out of the mock-ups. The trail is made up; it
  was not recorded.
- **The mock-ups use things the game does not have.** The out-of-focus shapes
  in front are the canvas's blur; the game has none, and soft-edged shapes
  would stand in for it. Windows and rivets are thousands of small rectangles;
  in the game they would be worked out in a shader, as today's skyline cells
  are. Reflections are approximations drawn by hand.
- They are stills of things meant to move. `index.html` can sway the camera,
  which shows the layers parting and nothing else: nothing is played.
- The arc is shown well for Genesis and Apex, partly for Overdrive, and
  hardly at all for Velocity and Quantum, whose main changes (tunnel, flip)
  are described and not drawn.
- **Whether the game can draw these at speed is not known.** That is what
  section 4 is for.

---

## 6. Genesis, as built

Built on the approval of 2026-12-06: the scene foundation, Genesis complete
with its arc, a switch for every part, and the look room. The other tracks
still draw as they did. Layouts, collision and the music are untouched.

![Genesis: 2.6.0, before scenes, the proposal, and the game as built](visual-3.0/built-genesis.jpg)

The fourth picture is the game, in play, at the moment the other three show
(nine beats into the first drop). Below: the arc through the song, and the
Medium and Low settings.

![Genesis as built: four moments of the song, then Medium and Low](visual-3.0/built-genesis-arc.jpg)

**Every figure below is from headless Chromium on a software renderer
(SwiftShader), 1366 × 768. None says what a Chromebook or a phone does.**
That is what the look room is for, and it has not been opened on either yet.

### 6.1 What is there

| # | Built | Where |
|---|---|---|
| S1 | A scene is an object with three calls (`back`, `track`, `front`), its GLSL, and a state worked out from the song's arc. Tracks without one draw as before. | `src/game/scene/scene.ts`, `index.ts` |
| S2 | Genesis's own sky: night to day in four bands, the sun with its light, the far shore, haze on the horizon. Stars are drawn as shapes. | `scene/genesis.ts` (`SKY`), `skyFs` |
| S3 | Two rows of standing stones at their own distances, each stone with a lit edge on the sun's side, a side face, some with a loose piece and a window; mist on the water. | `genesis.ts` (`stones`, `back`) |
| S4 | Solids with a top, an underside and sides that run back to a vanishing point, in the scene's material (glass: bright top edge, joins between panes, a sheen). | `SOLID_VS`, `solidFs`, `world.ts` |
| S5 | One sun: the sky draws it, stones and solids are lit from where it stands, and it rises with the song. | `renderer.setKey`, `genesis.ts` |
| S6 | The sea in place of the grid floor: a deck of glass over water, the slabs' broken reflections, the sun's road, the pools the player's lights put on the water. Pits are gaps with the sea under them. | `genesis.ts` (`UNDER`), `world.ts` |
| S7 | Motes of light rising, placed by number and clock: nothing is stored, and the count follows the tier and the frame budget. | `genesis.ts` (`back`) |
| S8 | Seven large soft motes near the eye, kept out of the lane and off the player by `clearOfLane`. | `genesis.ts` (`front`) |
| S9 | The arc: 0 to 1 from the song's sections (`arcOf`), driving how light it is, how high the sun stands and how warm the horizon is. | `scene.ts`, `genesisState` |
| S10 | Each distance takes its own share of the camera's movement, along the track and up, and of its shake. | `genesis.ts` (`layer`) |

The arc of Genesis, from its 128 beats: night and stars with no sun in the
intro; the horizon warms through the first build; the sun breaks the horizon
as the first drop lands (arc 0.25 at beat 38); it holds through the break
(0.51 at beat 69); it is up, with the stars gone, in the last drop (0.87 at
beat 114). A landing sends a ring across the water; loose pieces of stone
settle on each bar.

### 6.2 Where it departs from the proposal

- **Two sky programs, not one.** The sky and what is under the track are
  separate programs that meet at the horizon, so that neither pays for the
  other. Each has a plain form for Low, built as its own program.
- **A third program for scenery.** Stones, mist, motes, stars and the sun's
  road go through a shader of a dozen lines (`SCENERY_FS`), not the shape
  shader. This was not in section 3 and came out of measuring: see 6.4.
- **A dark keyline under every hazard** in a scene (a tenth of a cell, darker
  as the sky gets lighter). It is not a switch: it is what keeps the second
  rule of section 2.2 true against a bright sky. Drawing only; the hazard's
  collision box is what it was.
- **S10 is the parallax only.** Camera roll and section framing were not
  needed by Genesis and are not built.
- **Not built:** flashes (Genesis has none). Moving platforms get faces in a
  scene, but Genesis has none on its present layout, so that has not been
  seen on screen.

### 6.3 The contract with play, checked

`npm run look:check` plays Genesis in the look room and measures pictures.
Last run, all passed:

| Rule (section 2.2) | How it is checked | Result |
|---|---|---|
| Hazards read no worse than before | Stroke of each spike against what is just outside it, same frame with the scene and without, 17 frames across all six parts, and again with the sky forced to its brightest | 16 spikes; lowest contrast 1.89 with the scene, 1.56 without; none lower with the scene |
| Nothing in front covers play | Pixels the front layer changes, against the lane and the player's box, three frames | 47 626 pixels drawn, 0 in the lane or on the player |
| Reduced motion keeps the place and stops it | A held frame with the clock pushed on 5.3 s, scene against no scene | 14 of 14 parts drawn; 7 pixels changed by the scene alone (75 403 with motion allowed) |
| Low stays cheap | Instances and draw calls per tier | High 394 and 13; Medium 294 and 11; Low 81 and 6; Low before scenes 44 and 4 |

Also in `npm test` (17 tests in `tests/scene.test.ts` and
`tests/scene-still.test.ts`): the arc and the sun are monotonic where they
should be; the front motes stay clear of the lane and the player at four
screen sizes; the same frame draws the same thing; under Reduced motion the
clock moves nothing; each switch removes its part; Low draws less than Medium
and Medium less than High; the plain form of the sky uses none of the costly
functions. The golden runs are unchanged (collision is untouched).

Not checked by a program: that danger owns its colour. The sky's rose and the
motes' magenta are in the same quarter of the wheel as the hazard red, though
far less saturated. It reads clearly in the pictures here; it should be
looked at on a real screen.

### 6.4 Cost, measured here

`npm run look:cost` presses the look room's own two buttons, so the method is
the same here and on a device.

**First measurement, as first written:** High with the scene cost 178 ms a
frame against 116 ms before scenes (+54%), and Low 136 ms against 99 ms
(+38%). Both broke the limits of section 4. The scene sky alone was 31 ms.

**What was changed because of it:**

1. Colours that are the same for the whole frame are mixed on the processor
   and handed over, instead of being mixed again for every pixel.
2. The sky and the sea became two programs (6.2), and the plain form a
   program of its own with no `exp`, `sin`, `sqrt` or noise in it.
3. Stones, mist and motes left the shape shader for the scenery shader.
4. Stars and the sun's road became a couple of hundred small shapes instead
   of being worked out for every pixel of the screen. (The gain from this one
   was about 5 ms, which is no more than the noise here.)
5. `exp` and `sin` in the glass and its reflection were replaced by cheaper
   curves of the same shape.

**After, one held frame of the first drop, 3 s × 2 each in turns:**

| Drawn as | ms a frame | Against the same before scenes |
|---|---|---|
| High, scene | 97.6 | −18% (119.3) |
| High, as 2.6 drew | 113.3 | |
| Medium, scene | 92.1 | −21% (117.2) |
| Low, scene | 64.6 | −34% (98.0) |

| Part switched off alone, at High | Worth |
|---|---|
| Sky detail (stars, far shore, sun's road) | 12.0 ms, 12% |
| Solid faces | 11.9 ms, 12% |
| Reflections | 10.7 ms, 11% |
| Middle layer | 5.7 ms, 6% |
| Far layer | 5.4 ms, 6% |
| Weather | 4.8 ms, 5% |
| Mist, front layer, key light, surface, arc, camera depth | 2 to 5 ms each |
| Scene sky, against the backdrop it replaces | −24.6 ms: the old backdrop is the dearer of the two |

Two parts that cost nothing per pixel (the arc, the camera's depth) measure
3 to 5 ms, so that is the size of the noise: only the first three lines are
certainly real.

**The run as played from the first drop, in turns:** middle frame 99 ms with
the scene, 122 ms before scenes. **Against the real 2.6.0** (commit
`2ce61f8`, the same reference run, beats 34 to 62): 2.6.0 133 ms, this tree
117 ms, 12.5% less.

**Against the limits of section 4:**

- *High no more than 15% over today's tree:* met; it is under it.
- *Low costs no more than today's Low:* met.
- *Any one switch worth more than 5% is argued for or cut:* three are, and
  two are on the line. They are kept, for the owner to overrule: sky detail,
  the faces and the reflections are most of what makes this a place and not
  a backdrop; each is already dropped at a lower tier (reflections and sky
  detail at Low, the middle layer at Medium); and the whole frame is cheaper
  than the one it replaces.
- *60 frames a second on the owner's devices at the tier the device runs:*
  **not known.** Nothing here can say.

A caution about the software renderer in particular: it charges for every
pixel a shader touches and almost nothing else, so it rewards exactly the
changes made above. A graphics chip may find the old backdrop cheap and
blending dear, and rank the parts differently.

### 6.5 The look room

Add `?look` to the game's address. It runs the game's own picture with its
own run going through it, with no sound and no save.

- **View:** the track; hold the frame; Reduced motion; start at any of the
  song's parts; let the arc follow the song or set it by hand.
- **Drawn as:** High, Medium or Low with the scene; each of them as it was
  before scenes; and High as 2.6 drew it.
- **Parts of the scene:** a switch for each of S2 to S10's parts (14).
- **This device:** frame time, instances, draw calls and, where the browser
  offers it, time on the graphics chip. **Smoothness** plays the run from the
  first drop, scene against no scene in turns, and reports the middle frame,
  the worst 1% and the share over 25 ms. **Cost** holds one frame and times
  every way of drawing it, then the scene without each part. **Copy** puts
  the results on the clipboard.

What is wanted from the Chromebook and the phone: Smoothness and Cost at the
setting the device normally runs, copied back. Until then no cost in this
section is a device's.

### 6.6 The regression pass

`npm run regress`: 42 checks. 41 passed as they stood or with the first two
changes below; the held frames of Genesis failed on rules written for the
grid floor, and passed once those rules were given their meaning in a scene
(the five held-frame checks were then run again: all passed). Every
reference run still clears at the same step with the same objects used, on
every track and setting.

Three rules were written for the renderer as it was and now say the same
thing of a scene:

- *Lit surfaces on nine frames in ten* counts a scene's solids, which take
  the scene's light, as lit.
- *No more than 8 changes of material in a frame* is 14 on a track with a
  scene: each distance is drawn with its own camera, which is a draw of its
  own, and 12 were counted on Genesis at High. Tracks without a scene keep 8.
- *Lighting changes nothing outside lit surfaces*, on held frames: in a scene
  the lit surfaces are the lit shapes, the solids, and everything under the
  horizon, since what lies under the track takes the light of play by
  design; scenery is not one. *The floor grid changes something* is not asked
  of a scene, which has no grid; that the grid setting changes nothing there
  is asked instead.

The checks that needed no change and hold in the scene: a frame drawn twice
is the same picture to the pixel; drawn one shape at a time it is the same as
batched; nothing lit is drawn over a hazard; no graphics error, nothing
created during play, no lost context.

### 6.7 Not verified

- Any real device, any graphics chip, any screen but a 1366 × 768 and an
  844 × 390 window at one pixel per pixel.
- The look room's Copy button and its buttons pressed by hand (the scripts
  call the same functions).
- Daily Remix of Genesis and moving platforms inside a scene, by eye.
- How it looks in motion: everything here was judged from stills.

