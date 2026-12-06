import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Ev, Kind } from '../src/game/sim/constants.ts';
import { LevelBuilder, placeOf, type Level, type LevelMeta, type Place } from '../src/game/sim/level.ts';
import { Sim } from '../src/game/sim/sim.ts';
import { solve } from '../src/game/dev/solver.ts';
import { entriesOf, isRemixOrder, partsOf, remixBonds, remixLevel, remixReplay, type Part } from '../src/game/levels/remix.ts';
import { checkLevel } from '../src/game/dev/check.ts';
import { getSong } from '../src/game/music/songs.ts';
import { levelFromDoc, parseLevelDoc } from '../src/game/levels/format.ts';
import { levelSignature } from '../src/game/progression/ghosts.ts';
import { getLevel, LEVEL_IDS } from '../src/game/levels/index.ts';

/**
 * Daily Remix moves whole parts of a track about. With 3.0 a part can hold things that move and things that wait for
 * a channel, and all of them have to arrive in the new place still in step with each other.
 */

const META: LevelMeta = {
  id: 'mix', index: 0, name: 'Mix', tagline: 'Parts that move', difficulty: 'Easy', tier: 1, stars: 1, bpm: 120, song: 'none',
  themes: [{ sky0: '#000000', sky1: '#101020', accent: '#ffffff', accent2: '#80ffff', hazard: '#ff0040' }], mechanics: [],
};
const TPB = 120;
const PARTS: Part[] = [{ beat: 0, endBeat: 12 }, { beat: 12, endBeat: 24 }, { beat: 24, endBeat: 36 }, { beat: 36, endBeat: 48 }];

/**
 * Four parts of twelve beats. The second holds a bridge that a timer raises over a pit, and a lift with a swing of
 * five beats (so twelve beats later it is somewhere else, unless the remix sees to it). The third holds a node and
 * the wall it opens.
 */
function source(): Level {
  return new LevelBuilder(META)
    .shard(2, 1).shard(4, 1).shard(6, 1)
    .timer(1, 13).pit(15, 18).reactSlab(16.5, 12.4, 0, { on: 1, hidden: true, over: 0 })
    .movingSlab(21, 4, 5, { dy: 2, period: 5, phase: 0.1 })
    .trigger(26, 0.5, 2).reactBlock(30, 30.5, 0, 4, { on: 2, dy: 5, over: 1 })
    .end(48).build();
}

interface Out { won: boolean; dead: boolean; beat: number; fired: { c: number; beat: number }[] }
function play(level: Level, toggles: number[], each?: (sim: Sim) => void): Out {
  const sim = new Sim(level);
  sim.emit = true;
  const fired: Out['fired'] = [];
  let i = 0, held = false;
  while (!sim.dead && !sim.won && sim.tick < 60 * TPB) {
    while (i < toggles.length && toggles[i] <= sim.tick) { held = !held; i++; }
    sim.setInput(held);
    sim.step();
    for (const e of sim.events) if (e.type === Ev.Channel) fired.push({ c: e.a, beat: sim.tick / TPB });
    sim.events.length = 0;
    each?.(sim);
  }
  return { won: sim.won, dead: sim.dead, beat: sim.beat, fired };
}

test('the track of this test needs its timer and its node: without them it cannot be finished', () => {
  const level = source();
  assert.equal(play(level, []).won, true, 'nothing to press: the bridge and the wall do the work');
  const noTimer = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1).pit(15, 18).end(48).build();
  assert.equal(play(noTimer, []).dead, true);
});

test('a part moved with its channels plays as it did: the timer fires at the same moment of its part', () => {
  const src = source();
  const entries = entriesOf(src, [], PARTS);
  const level = remixLevel(src, PARTS, entries, [0, 2, 1, 3], { ...META, id: 'mixed' });

  // Channels are numbered as the builder met them, not as the author wrote them: ask the pieces.
  const node = level.objs.find((o) => o.kind === Kind.Trigger)!;
  const wall = level.objs.find((o) => o.kind === Kind.Solid && o.ty === 5)!;
  const bridge = level.objs.find((o) => o.kind === Kind.Solid && o.chan >= 0 && o.ty === 0)!;
  assert.equal(node.fire, wall.chan);
  assert.notEqual(bridge.chan, wall.chan);

  // The timer's part now begins at beat 24, not 12; the node's at 12, not 24.
  assert.equal(src.channels.find((c) => c.beat >= 0)!.beat, 13);
  assert.equal(level.channels[bridge.chan].beat, 25);
  assert.equal(level.channels[wall.chan].beat, -1, 'a channel fired by touch has no beat of its own');
  const out = play(level, remixReplay(src, [], PARTS, [0, 2, 1, 3]));
  assert.equal(out.won, true, `died at beat ${out.beat.toFixed(1)}`);
  assert.deepEqual(out.fired.map((f) => f.c), [wall.chan, bridge.chan], 'the node first now, then the timer');
  assert.ok(Math.abs(out.fired[0].beat - 14) < 0.3, `node at beat ${out.fired[0].beat}`);
  assert.ok(Math.abs(out.fired[1].beat - 25) < 0.02, `timer at beat ${out.fired[1].beat}`);

  // The wall and the node went together, twelve beats (48 cells) earlier; the bridge twelve beats later.
  assert.equal(node.x, 26 * 4 - 48);
  assert.equal(wall.cx0, 30 * 4 - 48);
  assert.ok(Math.abs(bridge.cx0 - (16.5 * 4 - 6.2 + 48)) < 1e-9);
});

test('a platform that travels is where it was at the same moment of its part, whatever the length of its swing', () => {
  const src = source();
  const level = remixLevel(src, PARTS, entriesOf(src, [], PARTS), [0, 2, 1, 3], { ...META, id: 'mixed' });
  const before = src.objs.find((o) => o.my !== 0)!;
  const after = level.objs.find((o) => o.my !== 0)!;
  assert.equal(after.cx0 - before.cx0, 48);
  const a: Place = { dx: 0, dy: 0, there: true, t: 0 }, b: Place = { dx: 0, dy: 0, there: true, t: 0 };
  let spread = 0;
  for (let beat = 12; beat <= 24; beat += 0.125) {
    placeOf(before, beat, -1, a);
    placeOf(after, beat + 12, -1, b);
    assert.ok(Math.abs(a.dy - b.dy) < 1e-9, `beat ${beat}: ${a.dy} against ${b.dy}`);
    spread = Math.max(spread, Math.abs(a.dy));
  }
  assert.ok(spread > 1.5, 'and it does travel in that time');
});

// ── Parts that belong together ─────────────────────────────────────────────

const FIVE: Part[] = [{ beat: 0, endBeat: 12 }, { beat: 12, endBeat: 24 }, { beat: 24, endBeat: 36 }, { beat: 36, endBeat: 48 }, { beat: 48, endBeat: 60 }];
/**
 * Five parts. A node near the end of the second opens a wall at the start of the third; a timer in the second
 * raises a bridge in the third. Nothing in the fourth. So the second and third belong together and the rest is free.
 */
const tied = (): Level => new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1)
  .trigger(22, 0.5, 2).reactBlock(26, 26.5, 0, 4, { on: 2, dy: 5, over: 1 })
  .timer(1, 23).pit(28, 30).reactSlab(29, 8.4, 0, { on: 1, hidden: true, over: 0 })
  .spikes(40, 1)
  .end(60).build();

test('a channel that reaches across a join binds the two parts, and only those', () => {
  assert.deepEqual(remixBonds(tied(), FIVE), [false, true, false, false]);
  assert.deepEqual(remixBonds(source(), PARTS), [false, false, false], 'channels that stay inside their part bind nothing');
  // A platform whose travel crosses a join binds it too: it would hang into whatever came next.
  const across = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1).movingSlab(24, 6, 5, { dx: 3, period: 4 }).end(48).build();
  assert.deepEqual(remixBonds(across, PARTS), [false, true, false]);
  // One that moves up and down beside the join does not.
  const beside = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1).movingSlab(22, 6, 5, { dy: 3, period: 4 }).end(48).build();
  assert.deepEqual(remixBonds(beside, PARTS), [false, false, false]);
  // The 2.6 tracks have nothing that binds: every order they ever had is still an order.
  for (const id of LEVEL_IDS) {
    const level = getLevel(id);
    const parts = partsOf(level, getSong(level.meta.song));
    assert.equal(remixBonds(level, parts).some(Boolean), false, id);
  }
});

test('bound parts move as one: an order that keeps them together is a remix, one that parts them is not', () => {
  const src = tied();
  const bound = remixBonds(src, FIVE);
  assert.equal(isRemixOrder([0, 3, 1, 2, 4], 5, bound), true);
  assert.equal(isRemixOrder([0, 2, 1, 3, 4], 5, bound), false, 'the wall before its node');
  assert.equal(isRemixOrder([0, 1, 3, 2, 4], 5, bound), false, 'something put between them');
  assert.equal(isRemixOrder([0, 2, 1, 3, 4], 5), true, 'without the bonds it would pass');

  const jump = [Math.round(39.5 * TPB), Math.round(39.6 * TPB)];
  const entries = entriesOf(src, jump, FIVE);
  assert.throws(() => remixLevel(src, FIVE, entries, [0, 2, 1, 3, 4], { ...META, id: 'mixed' }), /parts what belongs together at beat 24.*parts 1 and 2 move as one/);

  // Kept together, the pair goes twelve beats later with everything in step: node, wall, timer, bridge.
  assert.equal(play(src, []).won, false, 'the spike in the fourth part needs a jump');
  assert.equal(play(src, jump).won, true);
  const level = remixLevel(src, FIVE, entries, [0, 3, 1, 2, 4], { ...META, id: 'mixed' });
  assert.equal(level.channels.find((c) => c.beat >= 0)!.beat, 35, 'the timer of beat 23, twelve beats on');
  const out = play(level, remixReplay(src, jump, FIVE, [0, 3, 1, 2, 4]));
  assert.equal(out.won, true, `died at beat ${out.beat.toFixed(1)}`);
  assert.equal(out.fired.length, 2);
  assert.ok(Math.abs(out.fired[0].beat - 34) < 0.3, `node at ${out.fired[0].beat}`);
  assert.ok(Math.abs(out.fired[1].beat - 35) < 0.02, `timer at ${out.fired[1].beat}`);
  const node = level.objs.find((o) => o.kind === Kind.Trigger)!;
  const wall = level.objs.find((o) => o.kind === Kind.Solid && o.ty === 5)!;
  assert.equal(wall.cx0 - node.x, (26 - 22) * 4, 'the wall is as far behind its node as it was');
});

test('the checker says how much of a track Daily Remix can still move', () => {
  // The lab ties some of its sections together; the note names those joins and no others.
  const parsed = parseLevelDoc(JSON.parse(readFileSync(new URL('../levels/lab.json', import.meta.url), 'utf8')));
  assert.ok(parsed.ok);
  const lab = levelFromDoc(parsed.doc);
  const song = getSong(lab.meta.song);
  const parts = partsOf(lab, song);
  const bound = remixBonds(lab, parts);
  const note = checkLevel(lab, { song }).notes.find((n) => n.startsWith('Daily Remix'));
  if (!bound.some(Boolean)) { assert.equal(note, undefined); return; }
  assert.ok(note, 'a note about the joins');
  bound.forEach((b, k) => assert.equal(note.includes(`beat ${parts[k + 1].beat}`), b, `join at beat ${parts[k + 1].beat}`));
  // A track with no channels and nothing that moves gets no such note.
  const plain = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1).end(48).build();
  assert.equal(checkLevel(plain, { song }).notes.some((n) => n.startsWith('Daily Remix')), false);
});

test('a remixed track with a lift, a node and a cracked platform is still solved with timing error to spare', () => {
  const src = new LevelBuilder(META)
    .shard(2, 1).shard(4, 1).shard(6, 1)
    .pit(14, 18).movingSlab(16, 16.4, 1.5, { dy: 1.5, period: 5, phase: 0.3 })
    .pit(27, 28.8).crumble(27, 28.8, 0, 1.2).trigger(31, 0.5, 3).reactBlock(34, 34.5, 0, 6, { on: 3, dy: -7, over: 1 })
    .end(48).build();
  const first = solve(src, { jitter: 0.06, maxNodes: 2_000_000 });
  assert.ok(first.ok, `source stuck at beat ${first.maxBeat.toFixed(1)}: ${first.death}`);
  const level = remixLevel(src, PARTS, entriesOf(src, first.toggles, PARTS), [0, 2, 1, 3], { ...META, id: 'mixed' });
  const r = solve(level, { jitter: 0.06, maxNodes: 2_000_000 });
  assert.ok(r.ok, `remix stuck at beat ${r.maxBeat.toFixed(1)}: ${r.death}`);
  // And the reference run of the source, rearranged the same way, clears it: nothing drifted out of step.
  const out = play(level, remixReplay(src, first.toggles, PARTS, [0, 2, 1, 3]));
  assert.equal(out.won, true, `rearranged run died at beat ${out.beat.toFixed(1)}`);
});

test('a track that changes what moves or when a channel fires is a different track to a stored run', () => {
  const base = source();
  const sig = levelSignature(base);
  const laterTimer = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1)
    .timer(1, 13.5).pit(15, 18).reactSlab(16.5, 12.4, 0, { on: 1, hidden: true, over: 0 })
    .movingSlab(21, 4, 5, { dy: 2, period: 5, phase: 0.1 })
    .trigger(26, 0.5, 2).reactBlock(30, 30.5, 0, 4, { on: 2, dy: 5, over: 1 }).end(48).build();
  const slowerLift = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1)
    .timer(1, 13).pit(15, 18).reactSlab(16.5, 12.4, 0, { on: 1, hidden: true, over: 0 })
    .movingSlab(21, 4, 5, { dy: 2, period: 6, phase: 0.1 })
    .trigger(26, 0.5, 2).reactBlock(30, 30.5, 0, 4, { on: 2, dy: 5, over: 1 }).end(48).build();
  assert.equal(levelSignature(source()), sig, 'the same track gives the same signature');
  assert.notEqual(levelSignature(laterTimer), sig);
  assert.notEqual(levelSignature(slowerLift), sig);
});

// The signatures the 2.6 release gives its five tracks. A stored best run is kept only while this matches, so the
// framework must not disturb it: these change in M5, with the tracks, and not before.
const SIGNATURES_2_6: Record<string, string> = {
  genesis: 'genesis:83:egotvd', velocity: 'velocity:155:qsgj7', overdrive: 'overdrive:241:blmir9',
  quantum: 'quantum:208:1b7ax4h', apex: 'apex:328:16pvxyj',
};

test('the framework leaves the signature of every 2.6 track as 2.6 computed it', () => {
  for (const id of LEVEL_IDS) assert.equal(levelSignature(getLevel(id)), SIGNATURES_2_6[id], id);
});
