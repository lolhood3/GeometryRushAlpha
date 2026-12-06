import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF } from '../src/game/sim/constants.ts';
import { LevelBuilder, placeOf, type Level, type LevelMeta, type Place } from '../src/game/sim/level.ts';
import { Sim } from '../src/game/sim/sim.ts';
import { dynamicKey, solve } from '../src/game/dev/solver.ts';
import { runDigest } from '../src/game/dev/digest.ts';

/**
 * The solver on things that move, one mechanic at a time and then together. What is asked of it each time: it finds
 * a run with timing error to spare, the run it returns really clears the track, it finds the same run every time,
 * and it does not find one where there is none.
 */

const META: LevelMeta = {
  id: 'solve', index: 0, name: 'Solve', tagline: 'What the solver must manage', difficulty: 'Easy', tier: 1, stars: 1, bpm: 120, song: 'none',
  themes: [{ sky0: '#000000', sky1: '#101020', accent: '#ffffff', accent2: '#80ffff', hazard: '#ff0040' }], mechanics: [],
};
const TPB = 120;
const SHIP = 1;
const build = (write: (L: LevelBuilder) => LevelBuilder, end: number): Level =>
  write(new LevelBuilder(META).shard(1, 1).shard(2, 1).shard(3, 1)).end(end).build();

const TRACKS: { name: string; level: () => Level; presses: number }[] = [
  {
    name: 'a lift across a pit',
    level: () => build((L) => L.pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 }).spikes(14, 2), 20), presses: 1,
  },
  {
    name: 'a platform that slides sideways over a pit wider than it reaches',
    level: () => build((L) => L.pit(8, 11).movingSlab(9.5, 8, 0, { dx: 3, period: 4 }).spikes(13.5, 2), 20), presses: 1,
  },
  {
    name: 'light gravity: a long jump over a long row of spikes',
    level: () => build((L) => L.floatZone(6, 14, 0, 10).spikes(9.25, 6).spikes(17, 2), 22), presses: 2,
  },
  {
    name: 'heavy gravity: short hops between spikes set too close for a full jump',
    level: () => build((L) => L.heavyZone(6, 14, 0, 10).spikes(8, 1).spikes(9.5, 1).spikes(11, 1).spikes(12.5, 1), 20), presses: 4,
  },
  {
    name: 'a ship through an up draught and a down draught',
    level: () => build((L) => L.gate(6, SHIP).ceiling(6, 30, 9).liftZone(10, 14, 0, 9, 8).block(16, 17, 0, 4).liftZone(19, 23, 0, 9, -8).block(25, 26, 5, 9), 32), presses: 2,
  },
  {
    name: 'a lift inside light gravity, then a jump from it',
    level: () => build((L) => L.floatZone(7, 15, 0, 12).pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 }).spikes(13.5, 3), 22), presses: 1,
  },
  {
    name: 'a cracked platform in heavy gravity, and the node behind it that opens the wall',
    level: () => build((L) => L.heavyZone(6, 12, 0, 8).pit(8, 9.25).crumble(8, 9.25, 0, 1).spikes(11, 1)
      .trigger(14, 2.5, 1).reactBlock(18, 18.5, 0, 6, { on: 1, dy: -7, over: 1 }), 24), presses: 2,
  },
  {
    name: 'a ship in a draught with a block that travels across the way, then a bridge on a timer',
    level: () => build((L) => L.gate(6, SHIP).ceiling(6, 22, 9).liftZone(9, 13, 0, 9, 8).movingBlock(15, 16, 2, 6, { dy: 2.5, period: 4 })
      .gate(22, 0).pit(25, 28).timer(2, 24).reactSlab(26.5, 12.4, 0, { on: 2, hidden: true, over: 0 }).spikes(30, 2), 36), presses: 2,
  },
];

for (const t of TRACKS) {
  test(`solver: ${t.name}`, () => {
    const level = t.level();
    assert.equal(level.dynamic, true);
    assert.equal(runDigest(level, []).won, false, 'doing nothing does not clear it');
    const a = solve(level, { jitter: 0.06, maxNodes: 2_000_000 });
    assert.ok(a.ok, `stuck at beat ${a.maxBeat.toFixed(1)}: ${a.death}`);
    assert.ok(a.toggles.length >= t.presses * 2, `${a.toggles.length / 2} presses`);
    // The run it found is a run: played back from nothing, it clears the track.
    assert.equal(runDigest(level, a.toggles).won, true);
    // And with every press a little early or late it still does, which is what the spare timing error means.
    for (const late of [-0.06, 0.06]) {
      const shifted = a.toggles.map((tick) => Math.max(0, Math.round(tick + late * TPB)));
      assert.equal(runDigest(level, shifted).won, true, `every press ${late} beat off`);
    }
    // The search is a calculation: asked again, on a level built again, it gives the same run.
    const b = solve(t.level(), { jitter: 0.06, maxNodes: 2_000_000 });
    assert.deepEqual(b.toggles, a.toggles);
    assert.equal(b.nodes, a.nodes);
  });
}

test('solver: where there is no way through, it says so and says where', () => {
  // The wall with nothing to open it.
  const wall = build((L) => L.timer(1, 40).reactBlock(12, 12.5, 0, 9, { on: 1, dy: -10, over: 1 }), 20);
  const r = solve(wall, { jitter: 0.06, maxNodes: 300_000 });
  assert.equal(r.ok, false);
  assert.ok(r.maxBeat > 11 && r.maxBeat < 13, `gave up at beat ${r.maxBeat}`);
  // The lift that is at the bottom of the pit when the player arrives, out of reach of any jump.
  const away = build((L) => L.pit(8, 14).movingSlab(11, 20, -6, { dy: 1, period: 4 }), 20);
  assert.equal(solve(away, { jitter: 0.06, maxNodes: 300_000 }).ok, false);
  // The cracked platform that is the only way and does not last the crossing.
  const brittle = build((L) => L.pit(8, 16).crumble(8, 16, 0, 0.5).ceiling(7, 17, 1.6), 22);
  assert.equal(solve(brittle, { jitter: 0.06, maxNodes: 300_000 }).ok, false);
});

test('solver: states that only differ in what moves are kept apart', () => {
  const level = TRACKS[5].level();
  const a = new Sim(level), b = new Sim(level);
  assert.equal(dynamicKey(a), dynamicKey(b));
  // Standing on a platform, and on the ground beside it at the same height.
  const lift = level.objs.find((o) => o.dyn)!;
  b.ride = lift.id;
  assert.notEqual(dynamicKey(a), dynamicKey(b));
  b.ride = -1;
  // Inside a zone, and a hair outside it.
  b.zone = level.zones[0].id;
  assert.notEqual(dynamicKey(a), dynamicKey(b));
  b.zone = -1;
  // The twin's platform and zone count only while there is a twin.
  b.tride = lift.id;
  assert.equal(dynamicKey(a), dynamicKey(b));
  a.dual = b.dual = true;
  assert.notEqual(dynamicKey(a), dynamicKey(b));
  a.dual = b.dual = false; b.tride = -1;
  // A channel that fired at another step.
  const wall = TRACKS[6].level();
  const c = new Sim(wall), d = new Sim(wall);
  d.fired[0] = 1200;
  assert.notEqual(dynamicKey(c), dynamicKey(d));
  d.fired[0] = 1201;
  const later = dynamicKey(d);
  d.fired[0] = 1200;
  assert.notEqual(dynamicKey(d), later, 'one step apart is a different state');
});

// ── The mechanics together, in the simulation itself ───────────────────────

function ride(level: Level, until: number, each: (sim: Sim) => void, press: number[] = []): Sim {
  const sim = new Sim(level);
  while (!sim.dead && !sim.won && sim.tick < until * TPB) {
    const beat = sim.tick / TPB;
    sim.setInput(press.some((p) => beat >= p - 1e-9 && beat < p + 0.1));
    sim.step();
    each(sim);
  }
  return sim;
}
const place: Place = { dx: 0, dy: 0, there: true, t: 0 };

test('together: a platform carries the same in light and in heavy gravity; a zone changes the body, not the platform', () => {
  const plain = build((L) => L.pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 }), 20);
  const heights = (level: Level): number[] => {
    const out: number[] = [];
    const lift = level.objs.find((o) => o.dyn)!;
    const sim = ride(level, 13, (s) => {
      if (s.tick < 8.2 * TPB || s.tick > 11.8 * TPB) return;
      assert.equal(s.ride, lift.id, `beat ${s.tick / TPB}: not carried`);
      placeOf(lift, s.tick * s.dB, -1, place);
      assert.ok(Math.abs(s.y - (lift.cy1 + place.dy + HALF)) < 1e-9, `beat ${s.tick / TPB}: ${s.y}`);
      out.push(s.y);
    });
    assert.equal(sim.dead, false);
    return out;
  };
  const base = heights(plain);
  assert.ok(Math.max(...base) > 3, 'the lift does rise');
  assert.deepEqual(heights(build((L) => L.floatZone(7, 13, 0, 12).pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 }), 20)), base);
  assert.deepEqual(heights(build((L) => L.heavyZone(7, 13, 0, 12).pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 }), 20)), base);
});

test('together: a jump from a rising platform in light gravity takes about twice the time and reaches the same height above where it left', () => {
  const lift = (L: LevelBuilder): LevelBuilder => L.pit(8, 14).movingSlab(11, 24.4, 1, { dy: 1, period: 8, phase: -1 });
  const jump = (level: Level): { up: number; air: number } => {
    let from = NaN, top = -Infinity, left = -1, back = -1;
    ride(level, 14, (s) => {
      if (left < 0 && s.tick > 9 * TPB && !s.grounded) { left = s.tick; from = s.py; }
      if (left >= 0 && back < 0) {
        top = Math.max(top, s.y);
        if (s.grounded) back = s.tick;
      }
    }, [9]);
    assert.ok(left > 0 && back > left, 'it jumped and came down');
    return { up: top - from, air: (back - left) / TPB };
  };
  const plain = jump(build(lift, 20));
  const light = jump(build((L) => lift(L).floatZone(7, 15, 0, 14), 20));
  assert.ok(Math.abs(light.up - plain.up) < 0.05, `height ${plain.up} against ${light.up}`);
  // Not exactly twice: the platform has risen to meet it in the meantime, further in the longer jump.
  assert.ok(light.air > plain.air * 1.5 && light.air < plain.air * 2.05, `air time ${plain.air} against ${light.air}`);
});

test('together: a draught weaker than gravity leaves a rider on the platform, a stronger one takes it off', () => {
  const lift = (L: LevelBuilder): LevelBuilder => L.pit(8, 12).movingSlab(10, 16.4, 1.5, { dy: 1.5, period: 4, phase: -2 });
  const carried = (push: number): { always: boolean; top: number; dead: boolean } => {
    const level = build((L) => lift(L).liftZone(8.5, 11.5, 0, 12, push), 20);
    const id = level.objs.find((o) => o.dyn)!.id;
    let always = true, top = 0;
    const sim = ride(level, 13, (s) => {
      top = Math.max(top, s.y);
      if (s.tick > 8.7 * TPB && s.tick < 11.3 * TPB && s.ride !== id) always = false;
    });
    return { always, top, dead: sim.dead };
  };
  const weak = carried(8);
  assert.equal(weak.always, true, 'gravity wins: it stays on');
  assert.ok(Math.abs(weak.top - 3.5) < 0.01, `top ${weak.top}`);
  const strong = carried(30);
  assert.equal(strong.always, false, 'the draught wins: it is lifted off');
  assert.ok(strong.top > 4.5, `top ${strong.top}`);
  // Pushed down onto the platform it rides as if nothing were there.
  const down = carried(-20);
  assert.equal(down.always, true);
  assert.ok(Math.abs(down.top - 3.5) < 0.01);
});

test('together: two zones back to back hand the body over in one step, with no step in neither', () => {
  const level = build((L) => L.floatZone(6, 10, 0, 10).heavyZone(10, 14, 0, 10), 20);
  const [light, heavy] = level.zones;
  let none = 0, both = 0, order = '';
  ride(level, 15, (s) => {
    if (s.tick <= 6.1 * TPB || s.tick >= 13.9 * TPB) return;
    if (s.zone < 0) none++;
    if (s.zone !== light.id && s.zone !== heavy.id) both++;
    const tag = s.zone === light.id ? 'L' : s.zone === heavy.id ? 'H' : '-';
    if (!order.endsWith(tag)) order += tag;
  }, [7, 9.5, 11]);
  assert.equal(none, 0);
  assert.equal(both, 0);
  assert.equal(order, 'LH');
});

test('together: a platform that a channel moves carries its rider through the move', () => {
  // A plate on the platform itself: standing on it sends it up to the ledge.
  const level = build((L) => L.pit(8, 12).reactSlab(10, 16.4, 0, { on: 1, dy: 3, over: 2 }).plate(8.2, 9, 0, 1).slab(12, 16, 3), 20);
  const slab = level.objs.find((o) => o.chan >= 0)!;
  let top = 0, rode = 0;
  const sim = ride(level, 17, (s) => {
    top = Math.max(top, s.y);
    if (s.ride === slab.id) rode++;
  });
  assert.equal(sim.dead, false, 'carried up and stepped off onto the ledge');
  assert.ok(Math.abs(top - 3.5) < 1e-6, `top ${top}`);
  assert.ok(rode > 3 * TPB);
});
