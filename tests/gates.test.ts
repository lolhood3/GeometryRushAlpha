import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLevel } from '../src/game/dev/check.ts';
import { LEVEL_IDS, getLevel } from '../src/game/levels/index.ts';
import { entriesOf, partsOf, remixLevel } from '../src/game/levels/remix.ts';
import { REMIXES } from '../src/game/levels/remixes.ts';
import { REPLAYS } from '../src/game/levels/replays.ts';
import { getSong } from '../src/game/music/songs.ts';
import { GATE_PITCH, GATE_W, gateClashes, gateFrames, gateLayout } from '../src/game/render/gates.ts';
import { Gate, Kind } from '../src/game/sim/constants.ts';
import { LevelBuilder, type Level, type LevelMeta, type Obj } from '../src/game/sim/level.ts';

const META: LevelMeta = {
  id: 'gates', index: 0, name: 'Gates', tagline: '', difficulty: 'Easy', tier: 1, stars: 0, bpm: 120, song: 'none',
  themes: [{ sky0: '#000', sky1: '#000', accent: '#fff', accent2: '#fff', hazard: '#f00' }], mechanics: [],
};
/** A flat track with whatever `write` puts on it. */
function track(write: (L: LevelBuilder) => void, speeds: [number, number][] = []): Level {
  const L = new LevelBuilder(META, speeds);
  write(L);
  return L.shard(1, 1).shard(2, 1).shard(3, 1).end(64).build();
}
const gatesOf = (level: Level): Obj[] => level.objs.filter((o) => o.kind === Kind.Gate).sort((a, b) => a.x - b.x || a.id - b.id);
const drawn = (level: Level): { sub: number; x: number; y: number; at: number; up: number }[] => {
  const { x, y } = gateLayout(level);
  return gatesOf(level).map((g) => ({ sub: g.sub, x: g.x, y: g.y, at: x[g.id], up: y[g.id] })).sort((a, b) => a.at - b.at);
};
/** Gates whose drawn frames cover one another, with the gates drawn where the level puts them (`laidOut` false) or where the layout does. */
function covering(level: Level, laidOut: boolean): number {
  const { x, y } = gateLayout(level);
  const gates = gatesOf(level);
  const frames = gates.map((g) => (laidOut ? gateFrames(g, x[g.id], y[g.id]) : gateFrames(g)));
  let n = 0;
  for (let i = 0; i < gates.length; i++) for (let j = i + 1; j < gates.length; j++) {
    if (frames[i].some((a) => frames[j].some((b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-6))) n++;
  }
  return n;
}
/** Every level the game can show: the five tracks and each stored daily remix of them. */
function everyLevel(): [string, Level][] {
  const out: [string, Level][] = [];
  for (const id of LEVEL_IDS) {
    const src = getLevel(id);
    out.push([id, src]);
    const parts = partsOf(src, getSong(src.meta.song));
    const entries = entriesOf(src, REPLAYS[id], parts);
    for (const order of REMIXES[id]) {
      out.push([`${id} remix ${order}`, remixLevel(src, parts, entries, order.split('').map(Number), { ...src.meta, id: 'daily', index: -1, stars: 0 })]);
    }
  }
  return out;
}

test('gates: a gate with nothing in its way is drawn exactly where the level puts it', () => {
  const level = track((L) => L.gate(8, Gate.Ship).gate(16, Gate.Flip, 5).gate(16.5, Gate.Cube, 2));
  for (const g of drawn(level)) { assert.equal(g.at, g.x); assert.equal(g.up, g.y); }
  assert.deepEqual(gateClashes(level), []);
});

test('gates: a speed change on the beat of another gate gives two frames side by side, the speed gate first, centred on the place both act', () => {
  const level = track((L) => L.gate(16, Gate.Ship, 3), [[16, 1.25]]);
  assert.equal(covering(level, false), 1, 'the two gates are written at the same place');
  const [speed, ship] = drawn(level);
  assert.equal(speed.sub, Gate.Speed);
  assert.equal(ship.sub, Gate.Ship);
  assert.equal(speed.x, ship.x);
  assert.ok(Math.abs(ship.at - speed.at - GATE_PITCH) < 1e-9, 'one frame and a gap apart');
  assert.ok(Math.abs((speed.at + ship.at) / 2 - ship.x) < 1e-9, 'the pair is centred on where it acts');
  assert.ok(GATE_PITCH > GATE_W, 'there is a gap between the frames');
  assert.equal(speed.up, 3, 'the speed gate stands at the height of the gate beside it');
  assert.equal(covering(level, true), 0);
  assert.deepEqual(gateClashes(level), []);
});

test('gates: gates at different heights that do not touch are left alone, even at the same place', () => {
  // A flip gate drawn high in a ship corridor, and a speed gate on the ground under it.
  const level = track((L) => L.gate(16, Gate.Flip, 5), [[16, 1.25]]);
  for (const g of drawn(level)) { assert.equal(g.at, g.x); assert.equal(g.up, g.y); }
  assert.equal(covering(level, true), 0);
});

test('gates: three and four gates at one place make one row in the order they act', () => {
  const three = track((L) => L.gate(16, Gate.Cube).gate(16.004, Gate.Flip).gate(16.008, Gate.Mini));
  assert.deepEqual(drawn(three).map((g) => g.sub), [Gate.Cube, Gate.Flip, Gate.Mini]);
  const four = track((L) => L.gate(16, Gate.Cube).gate(16.004, Gate.Flip).gate(16.008, Gate.Mini), [[16, 1.5]]);
  const row = drawn(four);
  assert.deepEqual(row.map((g) => g.sub), [Gate.Speed, Gate.Cube, Gate.Flip, Gate.Mini]);
  for (let i = 1; i < row.length; i++) assert.ok(Math.abs(row[i].at - row[i - 1].at - GATE_PITCH) < 1e-9);
  for (const level of [three, four]) { assert.equal(covering(level, true), 0); assert.deepEqual(gateClashes(level), []); }
});

test('gates: a row that grows into the next gate takes it in, and the twin frame of a dual gate counts', () => {
  // Two at beat 16, a third a cell and a half later: laid out, the pair would reach it.
  const level = track((L) => L.gate(16, Gate.Cube).gate(16.375, Gate.Mini), [[16, 1.25]]);
  assert.equal(drawn(level).length, 3);
  assert.equal(covering(level, true), 0);
  // The twin's half of a dual gate is drawn mirrored in y = 5, at 8.5: a gate up there is in its way.
  const dual = track((L) => L.dual(16, 5).gate(16.1, Gate.Flip, 8.5));
  assert.ok(covering(dual, false) > 0);
  assert.equal(covering(dual, true), 0);
});

test('gates: a level with more gates at one place than a player can read, or a gate drawn over something, is reported', () => {
  const five = track((L) => L.gate(16, Gate.Cube).gate(16.002, Gate.Flip).gate(16.004, Gate.Mini).dual(16.006, 5), [[16, 1.5]]);
  assert.ok(gateClashes(five).some((p) => /too many gates share that place/.test(p)), gateClashes(five).join(' | '));
  const onBlock = track((L) => L.gate(16, Gate.Ship).blockAt(16, 2, 1, 2));
  assert.deepEqual(gateClashes(onBlock), ['The ship gate at beat 16 is drawn over a block.']);
  const onSpike = track((L) => L.gate(16, Gate.Wave).spikes(16.125));
  assert.deepEqual(gateClashes(onSpike), ['The wave gate at beat 16 is drawn over a spike.']);
  // The row a speed change makes is checked where it is drawn, not where it is written.
  const beside = track((L) => L.gate(16, Gate.Ship).spikes(16.25), [[16, 1.25]]);
  assert.ok(gateClashes(beside).some((p) => /ship gate at beat 16 is drawn over a spike/.test(p)), gateClashes(beside).join(' | '));
  // The level checker stops such a level from shipping.
  assert.ok(checkLevel(onBlock, { maxNodes: 2000 }).problems.includes('The ship gate at beat 16 is drawn over a block.'));
});

test('gates: the layout never touches what the simulation reads', () => {
  for (const id of LEVEL_IDS) {
    const level = getLevel(id);
    const before = JSON.stringify(level.objs);
    gateLayout(level);
    gateClashes(level);
    assert.equal(JSON.stringify(level.objs), before, id);
    assert.equal(gateLayout(level), gateLayout(level), 'worked out once for a level');
  }
});

test('gates: in every track and every stored daily remix no gate is drawn over another gate or over anything else', () => {
  let levels = 0;
  let written = 0;
  let moved = 0;
  for (const [name, level] of everyLevel()) {
    levels++;
    written += covering(level, false);
    assert.equal(covering(level, true), 0, name);
    assert.deepEqual(gateClashes(level), [], name);
    const { x } = gateLayout(level);
    for (const g of gatesOf(level)) {
      const off = Math.abs(x[g.id] - g.x);
      if (off > 1e-9) moved++;
      // The player's body is half a cell each way: a gate of a pair acts while the player is between the two frames.
      assert.ok(off <= GATE_PITCH * 1.5 + 1e-9, `${name}: a gate is drawn ${off.toFixed(2)} cells from where it acts`);
    }
  }
  assert.equal(levels, 105);
  // The fault this guards against: gates written on the same spot. If the levels stop doing that, this test has nothing left to check.
  assert.ok(written > 0 && moved > 0, 'no level has gates written on top of each other any more');
});

test('gates: the places known to have been wrong are right', () => {
  // Speed changes that share a beat with a vehicle gate: three in Quantum, six in Apex.
  const pairs: Record<string, number[]> = { quantum: [48, 64, 112], apex: [32, 64, 96, 128, 160, 176] };
  for (const [id, beats] of Object.entries(pairs)) {
    const level = getLevel(id);
    assert.equal(covering(level, false), beats.length, id);
    const row = drawn(level);
    for (const beat of beats) {
      const x = level.segs.find((s) => s.beat === beat)!.x;
      const here = row.filter((g) => Math.abs(g.x - x) < 1e-9);
      assert.equal(here.length, 2, `${id} beat ${beat}`);
      assert.equal(here[0].sub, Gate.Speed);
      assert.ok(Math.abs(here[0].at - (x - GATE_PITCH / 2)) < 1e-9 && Math.abs(here[1].at - (x + GATE_PITCH / 2)) < 1e-9, `${id} beat ${beat}`);
      assert.equal(here[0].up, here[1].y);
    }
  }
  for (const id of ['genesis', 'velocity', 'overdrive']) assert.equal(covering(getLevel(id), false), 0, id);
});
