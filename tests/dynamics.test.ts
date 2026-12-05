import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ev, GRAVITY, HALF, JUMP_H, Kind, LIFT_MAX, Zone } from '../src/game/sim/constants.ts';
import { LevelBuilder, placeOf, type Level, type LevelMeta, type Obj, type Place } from '../src/game/sim/level.ts';
import { Sim, type SimEvent } from '../src/game/sim/sim.ts';
import { checkLevel, dynamicsProblems } from '../src/game/dev/check.ts';
import { docFromBuilder, formatDoc, levelFromDoc, parseLevelDoc } from '../src/game/levels/format.ts';
import { runHash } from './support/runhash.ts';

/**
 * The interaction framework of 3.0, one part at a time, on small tracks built for the purpose: platforms that
 * travel, platforms that break, pieces that answer a channel, zones. Each is tested alone before any track uses it.
 */

const META: LevelMeta = {
  id: 'dyn', index: 0, name: 'Dynamics', tagline: 'Everything that moves', difficulty: 'Easy', tier: 1, stars: 1, bpm: 120, song: 'none',
  themes: [{ sky0: '#000000', sky1: '#101020', accent: '#ffffff', accent2: '#80ffff', hazard: '#ff0040' }], mechanics: [],
};
/** Steps in a beat at 120 beats a minute. */
const TPB = 120;

function track(write: (L: LevelBuilder) => void, end = 64): Level {
  const L = new LevelBuilder(META);
  write(L);
  return L.shard(end - 3, 30).shard(end - 2, 30).shard(end - 1, 30).end(end).build();
}

interface Run { sim: Sim; events: SimEvent[] }
function start(level: Level): Run {
  const sim = new Sim(level);
  sim.emit = true;
  return { sim, events: [] };
}
/** Runs to `beat`, pressing at the beats in `press` (a tap of a tenth of a beat) and calling `each` after every step. */
function to(run: Run, beat: number, press: number[] = [], each?: (sim: Sim) => void): void {
  const { sim } = run;
  const until = Math.round(beat * TPB);
  while (!sim.dead && !sim.won && sim.tick < until) {
    const b = sim.tick / TPB;
    sim.setInput(press.some((p) => b >= p - 1e-9 && b < p + 0.1));
    sim.step();
    for (const e of sim.events) run.events.push({ ...e });
    sim.events.length = 0;
    each?.(sim);
  }
}
const of = (run: Run, type: number): SimEvent[] => run.events.filter((e) => e.type === type);
const solidsOf = (level: Level): Obj[] => level.objs.filter((o) => o.kind === Kind.Solid && o.style !== 1);
const place: Place = { dx: 0, dy: 0, there: true, t: 0 };

// ── Platforms that travel ──────────────────────────────────────────────────

/** A pit from beat 8 to 12 with a platform across it that is level with the ground at 8 and 12 and 3 cells up at 10. */
const LIFT = (L: LevelBuilder): LevelBuilder => L.pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 });

test('a platform carries the body standing on it, up and down, and never lets go', () => {
  const level = track((L) => { LIFT(L); });
  const run = start(level);
  to(run, 8.2);
  assert.equal(run.sim.grounded, true);
  const slab = solidsOf(level).find((o) => o.dyn)!;
  let air = 0, worst = 0, high = -Infinity;
  to(run, 11.8, [], (sim) => {
    if (!sim.grounded) air++;
    placeOf(slab, sim.tick / TPB, -1, place);
    worst = Math.max(worst, Math.abs(sim.y - (slab.cy1 + place.dy + HALF)));
    high = Math.max(high, sim.y);
  });
  assert.equal(run.sim.dead, false);
  assert.equal(air, 0, 'steps spent in the air while riding');
  assert.ok(worst < 1e-9, `the body is on the surface at every step (worst ${worst})`);
  assert.ok(Math.abs(high - HALF - 3) < 0.001, `it went the whole way up: ${high - HALF}`);
  to(run, 14);
  assert.equal(run.sim.dead, false, 'and stepped off on the far side');
  assert.equal(run.sim.y, HALF);
  assert.equal(of(run, Ev.Land).length, 0, 'riding is not landing');
});

test('a jump from a travelling platform is the same jump', () => {
  // On the way down: a body that was not carried would be in the air here and could not jump.
  const run = start(track((L) => { LIFT(L); }));
  to(run, 10.5);
  const from = run.sim.y;
  let peak = -Infinity;
  to(run, 11.2, [10.5], (sim) => { peak = Math.max(peak, sim.y); });
  assert.equal(of(run, Ev.Jump).length, 1, 'it jumped while the platform was going down');
  assert.ok(Math.abs(peak - from - JUMP_H) < 0.02, `rose ${peak - from}`);
});

test('a platform that travels sideways slides under the body: the song alone moves the player along', () => {
  const a = start(track((L) => L.pit(4, 12).movingSlab(8, 40, 0, { dx: 3, period: 2 })));
  const b = start(track(() => {}));
  to(a, 14); to(b, 14);
  assert.equal(a.sim.dead, false);
  assert.equal(a.sim.x, b.sim.x);
  assert.equal(a.sim.y, b.sim.y);
});

test('spikes given the travel of a platform move exactly as it does, and kill only where they are', () => {
  const move = { dy: 1.5, period: 4, phase: 0.3 };
  const level = track((L) => L.movingSlab(30, 8, 9, move).movingSpikes(30, 1, 9, move));
  const spike = level.objs.find((o) => o.kind === Kind.Spike)!;
  const slab = solidsOf(level).find((o) => o.dyn)!;
  for (const beat of [0, 1, 2.5, 7, 30.1]) {
    placeOf(spike, beat, -1, place); const s = place.dy;
    placeOf(slab, beat, -1, place);
    assert.equal(s, place.dy);
  }
  // A spike that rises out of the ground and sinks again. It is up as the body arrives at beat 9 …
  const up = start(track((L) => L.movingSpikes(9, 1, -2, { dy: 2, period: 4, phase: 0.5 - 9 / 4 })));
  to(up, 12);
  assert.equal(up.sim.dead, true);
  assert.ok(Math.abs(up.sim.x - 36) < 1, `died at the spike (x ${up.sim.x})`);
  // … and the same spike half a period out of step is under the ground then, and harmless.
  const down = start(track((L) => L.movingSpikes(9, 1, -2, { dy: 2, period: 4, phase: -9 / 4 })));
  to(down, 12);
  assert.equal(down.sim.dead, false);
});

test('a moving block met from the side kills', () => {
  const wall = start(track((L) => L.movingBlock(6, 7, 0, 2, { dy: 1, period: 4 })));
  to(wall, 8);
  assert.equal(wall.sim.dead, true);
});

// ── Platforms that break ───────────────────────────────────────────────────

test('a crumbling platform holds for exactly its time after the first touch, then is gone', () => {
  const level = track((L) => L.crumble(4, 12, 0, 1.5).pit(4, 12));
  const run = start(level);
  to(run, 20);
  const fired = of(run, Ev.Channel);
  const broke = of(run, Ev.Break);
  assert.equal(fired.length, 1);
  assert.equal(broke.length, 1);
  const slab = solidsOf(level).find((o) => o.dyn)!;
  assert.equal(fired[0].b, slab.id, 'the platform itself set it off');
  assert.equal(broke[0].a, slab.id);
  // Touched as the body's leading edge comes over it just before beat 4; gone a beat and a half later.
  const touchBeat = fired[0].x / 4, breakBeat = broke[0].x / 4;
  assert.ok(touchBeat > 3.8 && touchBeat <= 4, `touched at beat ${touchBeat}`);
  assert.ok(Math.abs(breakBeat - touchBeat - 1.5) < 2 / TPB, `held ${breakBeat - touchBeat} beats`);
  assert.equal(run.sim.dead, true);
  const death = of(run, Ev.Death)[0];
  assert.ok(death.x / 4 > breakBeat, 'it fell after the platform went, not before');
});

test('a crumbling platform nobody touches stays, and one left in time is survived', () => {
  const level = track((L) => L.crumble(4, 4.75, 0, 1).pit(4, 4.75).crumble(30, 34, 6, 1));
  const run = start(level);
  // Over it for under a beat and off the far end before it goes.
  to(run, 16);
  assert.equal(run.sim.dead, false);
  assert.equal(of(run, Ev.Channel).length, 1, 'only the one that was stood on');
  assert.equal(of(run, Ev.Break).length, 1);
  to(run, 40);
  assert.equal(of(run, Ev.Break).length, 1, 'the one in the sky never broke');
});

test('a broken platform is whole again on the next attempt', () => {
  const level = track((L) => L.crumble(4, 12, 0, 1).pit(4, 12));
  const run = start(level);
  to(run, 20);
  assert.equal(run.sim.dead, true);
  const first = run.events.map((e) => `${e.type}:${e.a}:${e.x}`).join(' ');
  run.sim.reset(); run.events.length = 0;
  to(run, 20);
  assert.equal(run.events.map((e) => `${e.type}:${e.a}:${e.x}`).join(' '), first);
});

// ── Channels ───────────────────────────────────────────────────────────────

test('a trigger fires its channel once and the wall in the way moves aside in time', () => {
  // A wall stands across the path at beat 10. Without the trigger it kills.
  const closed = start(track((L) => L.reactBlock(10, 10.5, 0, 4, { on: 1, dy: 5, over: 1 })));
  to(closed, 12);
  assert.equal(closed.sim.dead, true, 'nothing fired the channel: the wall stays');

  const level = track((L) => L.trigger(6, 0.5, 1).reactBlock(10, 10.5, 0, 4, { on: 1, dy: 5, over: 1 }));
  const open = start(level);
  to(open, 12);
  assert.equal(open.sim.dead, false);
  const fired = of(open, Ev.Channel);
  assert.equal(fired.length, 1, 'touched for many steps, fired once');
  assert.equal(level.objs[fired[0].b].kind, Kind.Trigger);
  assert.ok(Math.abs(fired[0].x / 4 - 6) < 0.3);
});

test('a reaction eases from start to end over its time and waits out its delay', () => {
  const level = track((L) => L.timer(3, 4).reactBlock(40, 41, 10, 11, { on: 3, dx: -2, dy: 4, over: 2, after: 1 }));
  const o = level.objs.find((q) => q.chan >= 0)!;
  const at = (beat: number, fired: number): [number, number, boolean] => { placeOf(o, beat, fired, place); return [place.dx, place.dy, place.there]; };
  assert.deepEqual(at(3, -1), [0, 0, true], 'before the channel fires');
  assert.deepEqual(at(4.9, 4), [0, 0, true], 'fired, still waiting');
  assert.deepEqual(at(6, 4), [-1, 2, true], 'half-way');
  assert.deepEqual(at(7, 4), [-2, 4, true], 'arrived');
  assert.deepEqual(at(50, 4), [-2, 4, true], 'and stays');
  // The box the collision index and the streaming go by covers the whole journey.
  assert.deepEqual([o.x0, o.x1, o.y0, o.y1], [o.cx0 - 2, o.cx1, o.cy0, o.cy1 + 4]);
  const run = start(level);
  to(run, 5);
  const fired = of(run, Ev.Channel);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].b, -1, 'fired by the beat, not by a touch');
  assert.ok(Math.abs(fired[0].x / 4 - 4) <= 1 / TPB);
});

test('a hidden piece is not there until its channel fires, then carries the body', () => {
  // A bridge over a pit that appears when the plate before it is stood on.
  const bridge = (L: LevelBuilder): LevelBuilder => L.pit(8, 12).reactSlab(10, 16.4, 0, { on: 2, hidden: true, over: 0 });
  const without = start(track((L) => { bridge(L); }));
  to(without, 14);
  assert.equal(without.sim.dead, true, 'no bridge: into the pit');

  // The plate lies in the ground: running over it is enough.
  const withPlate = start(track((L) => { bridge(L.plate(5, 6, 0, 2)); }));
  to(withPlate, 14);
  assert.equal(of(withPlate, Ev.Channel).length, 1);
  assert.ok(Math.abs(of(withPlate, Ev.Channel)[0].x / 4 - 5) < 0.2);
  assert.equal(withPlate.sim.dead, false);
  assert.equal(withPlate.sim.grounded, true);
});

test('a piece that vanishes reports the step it went at, once', () => {
  const level = track((L) => L.timer(0, 3).reactBlock(10, 10.5, 0, 4, { on: 0, vanish: true, over: 2 }));
  const run = start(level);
  to(run, 12);
  const broke = of(run, Ev.Break);
  assert.equal(broke.length, 1);
  assert.ok(Math.abs(broke[0].x / 4 - 5) <= 1 / TPB, `went at beat ${broke[0].x / 4}`);
  assert.equal(run.sim.dead, false, 'the wall was gone when the body got there');
});

test('channels are independent: firing one leaves the others alone', () => {
  const level = track((L) => L
    .trigger(4, 0.5, 7).reactBlock(8, 8.5, 0, 4, { on: 7, dy: 5, over: 1 })
    .reactBlock(40, 40.5, 6, 9, { on: 8, dy: 5, over: 1 }));
  assert.equal(level.channels.length, 2);
  const run = start(level);
  to(run, 20);
  assert.deepEqual(Array.from(run.sim.fired).map((t) => t >= 0), [true, false]);
});

// ── Zones ──────────────────────────────────────────────────────────────────

/** Height and length in beats of a jump made at `beat`. */
function jump(level: Level, beat: number): { rise: number; beats: number; run: Run } {
  const run = start(level);
  to(run, beat);
  const from = run.sim.y;
  let peak = from, landed = 0;
  to(run, beat + 6, [beat], (sim) => {
    peak = Math.max(peak, sim.y);
    if (!landed && sim.tick > beat * TPB + 2 && sim.grounded) landed = sim.tick;
  });
  return { rise: peak - from, beats: landed / TPB - beat, run };
}

test('light gravity: the same jump, twice as long. Heavy gravity: the same jump, half as long', () => {
  const plain = jump(track(() => {}), 6);
  const light = jump(track((L) => L.floatZone(2, 20, 0, 12)), 6);
  const heavy = jump(track((L) => L.heavyZone(2, 20, 0, 12)), 6);
  assert.ok(Math.abs(plain.beats - 1) < 0.03, `plain ${plain.beats}`);
  assert.ok(Math.abs(light.beats - 2) < 0.03, `light ${light.beats}`);
  assert.ok(Math.abs(heavy.beats - 0.5) < 0.03, `heavy ${heavy.beats}`);
  for (const j of [plain, light, heavy]) assert.ok(Math.abs(j.rise - JUMP_H) < 0.02, `rise ${j.rise}`);
});

test('a jump that crosses into a zone keeps its shape: time stretches, height does not', () => {
  // The zone starts half-way through the jump, at its top.
  const j = jump(track((L) => L.floatZone(6.5, 9, 0, 12)), 6);
  assert.ok(Math.abs(j.rise - JUMP_H) < 0.02, `rise ${j.rise}`);
  assert.ok(Math.abs(j.beats - 1.5) < 0.04, `half a beat up, a whole beat down: ${j.beats}`);
  const zone = of(j.run, Ev.Zone);
  assert.deepEqual(zone.map((e) => e.a), [Zone.Gravity, -1], 'entered once, left once');
});

test('a lift zone pushes at its strength and no faster than its limit', () => {
  // Stronger than gravity: the body rises without a press until it leaves the zone through the top.
  const level = track((L) => L.liftZone(4, 30, 0, 9, GRAVITY + 8));
  const run = start(level);
  let top = -Infinity, fastest = 0;
  to(run, 4.5);
  const v0 = run.sim.vy;
  to(run, 5);
  assert.ok(Math.abs(run.sim.vy - v0 - 8 * 0.5) < 0.05, `gained ${run.sim.vy - v0} in half a beat at 8`);
  to(run, 20, [], (sim) => { top = Math.max(top, sim.y); fastest = Math.max(fastest, Math.abs(sim.vy)); });
  assert.ok(fastest <= LIFT_MAX + 1e-9, `fastest ${fastest}`);
  assert.ok(top > 9 && top < 13, `it leaves the zone and falls back: top ${top}`);
  assert.equal(run.sim.dead, false);
});

test('zones are told by where the body is, and say when it comes and goes', () => {
  const level = track((L) => L.floatZone(4, 6, 0, 3).liftZone(8, 10, 5, 9, 4));
  const run = start(level);
  to(run, 12);
  // The second zone is overhead: the body runs under it and is never in it.
  assert.deepEqual(of(run, Ev.Zone).map((e) => e.a), [Zone.Gravity, -1]);
});

// ── The framework as a whole ───────────────────────────────────────────────

/**
 * A track with everything on it, and inputs that clear it: ride the lift over the first pit, jump in light gravity
 * to touch the trigger that lowers the wall, leave the crumbling platform before it goes, climb onto the bridge
 * the beat brings in, then fly up through a lift zone to the ceiling and come back down.
 */
const mixed = (): Level => track((L) => L
  .pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 })
  .floatZone(13, 16, 0, 12)
  .trigger(15, 3, 1).reactBlock(19, 19.5, 0, 7, { on: 1, dy: -8, over: 1.5 })
  .pit(22, 23.8).crumble(22, 23.8, 0, 1.2).timer(2, 24).reactSlab(27, 8, 2, { on: 2, hidden: true, dy: -1, over: 2 })
  .gate(30, 1).ceiling(30, 40, 8).liftZone(33, 36, 0, 8, 6), 48);
const PRESSES = [1680, 1700, 2754, 2770, 3072, 3090, 3960, 4320];

test('the same inputs give the same run, step for step', () => {
  const a = runHash(mixed(), PRESSES), b = runHash(mixed(), PRESSES);
  assert.deepEqual(a, b);
  assert.equal(a.won, true, 'the run clears the track');
  // Three channels, one break, two zones entered and left, the ceiling and the floor struck.
  assert.equal(a.extra, 10);
  // And without the inputs the track is lost at the wall the trigger would have lowered.
  const idle = runHash(mixed(), []);
  assert.equal(idle.won, false);
  assert.ok(Math.abs(idle.tick / TPB - 19) < 0.2, `lost at beat ${idle.tick / TPB}`);
});

test('a snapshot taken in the middle of everything resumes to the identical run', () => {
  const level = mixed();
  const whole = runHash(level, PRESSES);
  // Practice mode: play to a checkpoint, carry on, come back to the checkpoint, carry on again.
  assert.equal(whole.won, true);
  // On the lift, in the light jump, with the wall on its way down, on the cracked platform, after it broke, with
  // the bridge coming in, standing on it, in the lift zone, against the ceiling.
  for (const at of [300, 1100, 1700, 1790, 2700, 2780, 2900, 3250, 4000, 4250]) {
    const sim = new Sim(level);
    let i = 0, held = false;
    const drive = (until: number): string => {
      let trace = '';
      while (!sim.dead && !sim.won && sim.tick < until) {
        while (i < PRESSES.length && PRESSES[i] <= sim.tick) { held = !held; i++; }
        sim.setInput(held);
        sim.step();
        trace += `${sim.y},${sim.vy},${sim.ty},${sim.grounded ? 1 : 0}${sim.ride}${sim.zone};`;
      }
      return trace + (sim.dead ? 'dead' : '') + sim.tick;
    };
    drive(at);
    const snap = sim.save();
    const i0 = i, held0 = held;
    const first = drive(at + 900);
    sim.load(snap); i = i0; held = held0;
    sim.setInput(held);
    const second = drive(at + 900);
    assert.equal(second, first, `from step ${at}`);
  }
});

test('a snapshot does not share its channel state with the run that goes on', () => {
  const level = track((L) => L.trigger(4, 0.5, 1).reactBlock(40, 41, 10, 11, { on: 1, dy: 2 }));
  const sim = new Sim(level);
  for (let k = 0; k < 2 * TPB; k++) sim.step();
  const snap = sim.save();
  assert.equal(snap.fired[0], -1);
  for (let k = 0; k < 4 * TPB; k++) sim.step();
  assert.ok(sim.fired[0] >= 0);
  assert.equal(snap.fired[0], -1, 'the snapshot kept its own copy');
  sim.load(snap);
  assert.equal(sim.fired[0], -1);
});

test('the twin of a dual pair is carried too, under a ceiling that travels', () => {
  // Mirror line at 6: the twin runs upside down under a block whose underside is at 12 at beat 4 and 14 at beat 6.
  const level = track((L) => L.dual(4, 6).movingBlock(3, 13, 13, 14, { dy: 1, period: 4, phase: -1 }).solo(12, 6));
  const block = solidsOf(level).find((o) => o.dyn)!;
  const run = start(level);
  to(run, 4.2);
  assert.equal(run.sim.dual, true);
  let air = 0, worst = 0, high = -Infinity;
  to(run, 11.5, [], (sim) => {
    if (!sim.tgrounded) air++;
    placeOf(block, sim.tick / TPB, -1, place);
    worst = Math.max(worst, Math.abs(sim.ty - (block.cy0 + place.dy - HALF)));
    high = Math.max(high, sim.ty);
  });
  assert.equal(run.sim.dead, false);
  assert.equal(air, 0);
  assert.ok(worst < 1e-9, `worst ${worst}`);
  assert.ok(high > 13.4, `the twin went up with it (${high})`);
  assert.equal(run.sim.y, HALF, 'while the player ran along the ground');
});

test('a ship that meets a surface is felt once, not at every step it slides', () => {
  const level = track((L) => L.gate(2, 1).ceiling(2, 30, 6));
  const run = start(level);
  // Held throughout: climbs to the ceiling and stays against it.
  to(run, 12, Array.from({ length: 120 }, (_, k) => 2 + k * 0.1));
  const bumps = of(run, Ev.Bump);
  assert.equal(bumps.length, 1);
  assert.ok(bumps[0].a > 0, 'with the speed it struck at');
});

test('a track with nothing dynamic takes none of the new paths', () => {
  const level = track((L) => L.block(4, 6, 0, 1).spikes(10, 2).saw(14, 3, 1, { dy: 1 }));
  assert.equal(level.dynamic, false);
  assert.equal(level.channels.length, 0);
  assert.equal(level.zones.length, 0);
  for (const o of level.objs) {
    assert.equal(o.dyn, false);
    if (o.kind !== Kind.Saw) assert.deepEqual([o.cx0, o.cy0, o.cx1, o.cy1], [o.x0, o.y0, o.x1, o.y1]);
  }
});

// ── Tools: the level format, the checks, the solver ────────────────────────

test('a track that uses the framework survives being written as a document and read back', () => {
  const doc = docFromBuilder(mixed);
  const text = formatDoc(doc);
  const parsed = parseLevelDoc(JSON.parse(text));
  assert.ok(parsed.ok, parsed.ok ? '' : parsed.errors.join('\n'));
  const rebuilt = levelFromDoc(parsed.doc);
  const strip = (l: Level): unknown => l.objs.map((o) => ({ ...o }));
  assert.deepEqual(strip(rebuilt), strip(mixed()));
  assert.deepEqual(rebuilt.channels, mixed().channels);
  assert.deepEqual(runHash(rebuilt, PRESSES), runHash(mixed(), PRESSES));
  for (const op of ['movingSlab', 'floatZone', 'trigger', 'reactBlock', 'crumble', 'timer', 'reactSlab', 'liftZone']) {
    assert.ok(doc.steps.some((st) => st.op === op), op);
  }
});

test('mistakes in a reaction are named where they are', () => {
  const doc = docFromBuilder(mixed);
  const errorsOf = (edit: (steps: Record<string, unknown>[]) => void): string[] => {
    const copy = JSON.parse(JSON.stringify(doc));
    edit(copy.steps);
    const r = parseLevelDoc(copy);
    return r.ok ? [] : r.errors;
  };
  const at = doc.steps.findIndex((st) => st.op === 'reactBlock');
  assert.match(errorsOf((st) => { (st[at].react as Record<string, unknown>).ovr = 2; })[0], new RegExp(`steps\\[${at}\\].*react\\.ovr: not part of a reaction.*over`));
  assert.match(errorsOf((st) => { delete (st[at].react as Record<string, unknown>).on; })[0], /react\.on: the channel it answers/);
  assert.match(errorsOf((st) => { (st[at].react as Record<string, unknown>).vanish = 1; })[0], /react\.vanish: expected true or false/);
  assert.match(errorsOf((st) => { st[doc.steps.findIndex((q) => q.op === 'trigger')].channel = 100; })[0], /channel/);
});

test('the checks say what is wrong with a channel nobody fires, a trigger nobody hears and a platform too fast to follow', () => {
  assert.deepEqual(dynamicsProblems(mixed()), []);
  assert.match(dynamicsProblems(track((L) => L.reactBlock(10, 11, 4, 5, { on: 1, dy: 2 })))[0], /beat 10\.5 waits for a channel that nothing fires/);
  assert.match(dynamicsProblems(track((L) => L.trigger(6, 1, 4)))[0], /trigger at beat 6\.0 fires a channel that nothing answers/);
  assert.match(dynamicsProblems(track((L) => L.timer(4, 9)))[0], /timer at beat 9 fires a channel that nothing answers/);
  assert.match(dynamicsProblems(track((L) => L.movingSlab(10, 4, 3, { dy: 4, period: 1 })))[0], /moves at up to 24\.0 cells a beat/);
  assert.match(dynamicsProblems(track((L) => L.floatZone(4, 8, 0, 5).liftZone(6, 10, 2, 8, 4)))[0], /zones at beat 6\.0 and beat 8\.0 overlap/);
  assert.match(dynamicsProblems(track((L) => L.timer(1, 2).reactSlab(10, 4, 3, { on: 1 })))[0], /neither moves, appears nor breaks/);
});

test('the solver finds its own way through the framework, with timing error to spare', () => {
  // The track of the tests above, cube part only: the lift, the trigger in light gravity, the cracked platform and
  // the bridge. Nothing tells the solver what to press.
  const level = new LevelBuilder(META)
    .pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 }).shard(10, 3.5)
    .floatZone(13, 16, 0, 12)
    .trigger(15, 3, 1).shard(15, 3).reactBlock(19, 19.5, 0, 7, { on: 1, dy: -8, over: 1.5 })
    .pit(22, 23.8).crumble(22, 23.8, 0, 1.2)
    .timer(2, 24).reactSlab(27, 8, 2, { on: 2, hidden: true, dy: -1, over: 2 }).shard(27, 1.5)
    .end(34).build();
  assert.equal(runHash(level, []).won, false, 'doing nothing does not clear it');
  const report = checkLevel(level, { jitter: 0.06 });
  assert.deepEqual(report.problems, []);
  assert.ok(report.toggles && report.toggles.length >= 4, 'it had to press to get through');
});
