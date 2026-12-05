import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ev, Kind } from '../src/game/sim/constants.ts';
import { LevelBuilder, placeOf, type Level, type LevelMeta, type Place } from '../src/game/sim/level.ts';
import { Sim } from '../src/game/sim/sim.ts';
import { solve } from '../src/game/dev/solver.ts';
import { entriesOf, remixLevel, remixReplay, type Part } from '../src/game/levels/remix.ts';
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

test('a part cannot be moved away from something its channel reaches', () => {
  // The node is in the second part, the wall it opens in the third.
  const src = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1)
    .trigger(22, 0.5, 2).reactBlock(26, 26.5, 0, 4, { on: 2, dy: 5, over: 1 }).end(48).build();
  const entries = entriesOf(src, [], PARTS);
  assert.throws(() => remixLevel(src, PARTS, entries, [0, 2, 1, 3], { ...META, id: 'mixed' }), /reaches across the join at beat 24/);
  // The same for a timer whose beat is in one part and whose bridge is in the next.
  const late = new LevelBuilder(META).shard(2, 1).shard(4, 1).shard(6, 1)
    .timer(1, 23).pit(26, 28).reactSlab(27, 8.4, 0, { on: 1, hidden: true, over: 0 }).end(48).build();
  assert.throws(() => remixLevel(late, PARTS, entriesOf(late, [], PARTS), [0, 2, 1, 3], { ...META, id: 'mixed' }), /reaches across the join/);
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
