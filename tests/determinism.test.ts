import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Ev } from '../src/game/sim/constants.ts';
import { LevelBuilder, type Level, type LevelMeta } from '../src/game/sim/level.ts';
import { Sim } from '../src/game/sim/sim.ts';
import { checkLevel } from '../src/game/dev/check.ts';
import { Digester, digestLine, runDigest } from '../src/game/dev/digest.ts';
import { DIGESTS } from '../src/game/dev/digests.ts';
import { selfTest, selfTestText } from '../src/game/dev/selftest.ts';
import { levelFromDoc, parseLevelDoc } from '../src/game/levels/format.ts';
import { getLevel, LEVEL_IDS } from '../src/game/levels/index.ts';
import { REPLAYS } from '../src/game/levels/replays.ts';

/**
 * The same inputs must give the same run: on the next attempt, after a crash, from a checkpoint, in a ghost, and on
 * another device. These tests hold the first four. The last can only be shown on the device, so the numbers a device
 * has to reproduce are kept here and `?selftest` compares them there.
 */

const labDoc = JSON.parse(readFileSync(new URL('../levels/lab.json', import.meta.url), 'utf8'));
const lab = ((): { level: Level; toggles: number[] } => {
  const parsed = parseLevelDoc(labDoc);
  assert.ok(parsed.ok);
  const level = levelFromDoc(parsed.doc);
  const report = checkLevel(level, {});
  assert.ok(report.toggles, report.problems.join('; '));
  return { level, toggles: report.toggles };
})();

const RUNS: { id: string; level: Level; toggles: number[] }[] = [
  ...LEVEL_IDS.map((id) => ({ id, level: getLevel(id), toggles: REPLAYS[id] })),
  { id: 'lab', ...lab },
];

test('the stored numbers are what this machine gets, and the self-test says so', () => {
  const result = selfTest(labDoc);
  const text = selfTestText(result);
  assert.equal(result.ok, true, `\n${text}\n\nIf the change was meant, src/game/dev/digests.ts has to say:\n${result.lines.map((l) => `  ${l.id}: '${l.got}',`).join('\n')}`);
  assert.deepEqual(result.lines.map((l) => l.id), [...LEVEL_IDS, 'lab']);
  assert.match(text, /every run went exactly/);
  for (const l of result.lines) assert.match(l.got, /^won \d+ [0-9a-f]{8} [0-9a-f]{8} \d+$/, l.id);
});

test('the self-test notices a run that went differently', () => {
  const real = DIGESTS.apex;
  try {
    DIGESTS.apex = real.replace(/[0-9a-f]{8}/, '00000000');
    const result = selfTest();
    assert.equal(result.ok, false);
    assert.equal(result.lines.find((l) => l.id === 'apex')!.ok, false);
    assert.match(selfTestText(result), /DIFFERENT {2}apex/);
  } finally { DIGESTS.apex = real; }
});

for (const { id, level, toggles } of RUNS) {
  test(`${id}: attempt after attempt on one simulation is the same run, also after a crash`, () => {
    const sim = new Sim(level);
    const first = runDigest(level, toggles, sim);
    assert.equal(first.won, true);
    // A crash in between: the inputs cut short, so the run ends somewhere in the middle of the track.
    const cut = runDigest(level, toggles.slice(0, Math.floor(toggles.length / 2)), sim);
    assert.equal(cut.won, false);
    assert.notEqual(cut.state, first.state);
    assert.deepEqual(runDigest(level, toggles, sim), first, 'the attempt after a crash');
    assert.deepEqual(runDigest(level, toggles, sim), first, 'and the one after that');
    assert.deepEqual(runDigest(level, toggles), first, 'a fresh simulation, as a ghost has');
  });

  test(`${id}: a run resumed from a snapshot goes on exactly as the run it was taken from`, () => {
    // One run straight through, keeping what the digest was after every step.
    const straight = new Sim(level);
    straight.emit = true;
    const whole = runDigest(level, toggles);
    // The same run, but every 97 steps the simulation is thrown away and a new one carries on from a snapshot.
    let sim = new Sim(level);
    sim.emit = true;
    const d = new Digester();
    let i = 0, held = false, swaps = 0;
    while (!sim.dead && !sim.won && sim.tick < 400000) {
      if (sim.tick > 0 && sim.tick % 97 === 0) {
        const snap = sim.save();
        sim = new Sim(level);
        sim.emit = true;
        sim.load(snap);
        swaps++;
      }
      while (i < toggles.length && toggles[i] <= sim.tick) { held = !held; i++; }
      sim.setInput(held);
      sim.step();
      d.step(sim);
      sim.events.length = 0;
    }
    assert.ok(swaps > 90, `${swaps} snapshots`);
    assert.equal(digestLine({ won: sim.won, tick: sim.tick, state: d.state, events: d.events, count: d.count }), digestLine(whole));
  });
}

test('events come in a fixed order: by step, and within a step as the simulation met them', () => {
  // Every kind of event the lab can give, and the order of the first of each.
  const sim = new Sim(lab.level);
  sim.emit = true;
  const seen: { tick: number; type: number; a: number; b: number }[] = [];
  let i = 0, held = false;
  while (!sim.dead && !sim.won) {
    while (i < lab.toggles.length && lab.toggles[i] <= sim.tick) { held = !held; i++; }
    sim.setInput(held);
    sim.step();
    for (const e of sim.events) seen.push({ tick: sim.tick, type: e.type, a: e.a, b: e.b });
    sim.events.length = 0;
  }
  for (let k = 1; k < seen.length; k++) assert.ok(seen[k].tick >= seen[k - 1].tick);
  const kinds = new Set(seen.map((e) => e.type));
  for (const need of [Ev.Jump, Ev.Land, Ev.Shard, Ev.Gate, Ev.Win, Ev.Channel, Ev.Break, Ev.Zone]) assert.ok(kinds.has(need), `no event of kind ${need}`);
  // A channel fires before the platform it cracks breaks, and a zone is entered before it is left.
  const channels = seen.filter((e) => e.type === Ev.Channel);
  assert.equal(channels.length, lab.level.channels.length, 'every channel once');
  assert.equal(new Set(channels.map((e) => e.a)).size, channels.length);
  const broke = seen.find((e) => e.type === Ev.Break)!;
  const cracked = channels.find((e) => e.b === broke.a)!;
  assert.ok(cracked && cracked.tick < broke.tick, 'cracked, then broken');
  const zones = seen.filter((e) => e.type === Ev.Zone);
  for (let k = 0; k < zones.length; k += 2) {
    assert.ok(zones[k].a >= 0, 'entered');
    assert.equal(zones[k + 1].a, -1, 'then left');
  }
  // The win is the last thing a run says.
  assert.equal(seen[seen.length - 1].type, Ev.Win);
});

test('two things in one step are reported in the same order every time', () => {
  // A node touched in the very step a timed channel fires: both channels fire in that step, and always in this order.
  const META: LevelMeta = {
    id: 'order', index: 0, name: 'Order', tagline: 'Two at once', difficulty: 'Easy', tier: 1, stars: 1, bpm: 120, song: 'none',
    themes: [{ sky0: '#000000', sky1: '#101020', accent: '#ffffff', accent2: '#80ffff', hazard: '#ff0040' }], mechanics: [],
  };
  const level = new LevelBuilder(META).shard(2, 1).shard(3, 1).shard(4, 1)
    .timer(1, 8).reactSlab(12, 4, 6, { on: 1, dy: 1, over: 1 })
    .trigger(8, 0.5, 2).reactSlab(14, 4, 6, { on: 2, dy: 1, over: 1 })
    .end(20).build();
  const order = (): string => {
    const sim = new Sim(level);
    sim.emit = true;
    const out: string[] = [];
    while (!sim.dead && !sim.won) {
      sim.step();
      for (const e of sim.events) if (e.type === Ev.Channel) out.push(`${sim.tick}:${e.a}`);
      sim.events.length = 0;
    }
    return out.join(' ');
  };
  const first = order();
  assert.equal(first.split(' ').length, 2);
  for (let k = 0; k < 5; k++) assert.equal(order(), first);
  assert.deepEqual(runDigest(level, []), runDigest(level, []));
});
