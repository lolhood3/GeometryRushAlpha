import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkLevel } from '../src/game/dev/check.ts';
import { levelFromDoc, parseLevelDoc } from '../src/game/levels/format.ts';
import { LEVEL_IDS } from '../src/game/levels/index.ts';
import { MOVE_NAME, ZONE_NAME, routeOf, traceRoute } from '../src/game/levels/route.ts';
import { Kind } from '../src/game/sim/constants.ts';

/** The strip on the level card: zones, pieces that move, size and pair, as the reference run meets them. */

const parsed = parseLevelDoc(JSON.parse(readFileSync(new URL('../levels/lab.json', import.meta.url), 'utf8')));
assert.ok(parsed.ok);
const lab = levelFromDoc(parsed.doc);
const toggles = checkLevel(lab, {}).toggles!;
const route = traceRoute(lab, toggles);

test('route: the zones of the lab, in the order the run passes through them, where they are', () => {
  assert.deepEqual(route.zones.map((z) => z.kind), ['light', 'heavy', 'up', 'down']);
  const zones = lab.objs.filter((o) => o.kind === Kind.Zone);
  route.zones.forEach((z, i) => {
    assert.ok(z.end > z.start, `${z.kind} has a length`);
    // Inside the zone's own box, give or take the half body the centre is from the edge.
    assert.ok(z.start >= zones[i].x0 / lab.endX - 0.002 && z.end <= zones[i].x1 / lab.endX + 0.002, `${z.kind}: ${z.start}..${z.end}`);
    if (i > 0) assert.ok(z.start >= route.zones[i - 1].end);
  });
});

test('route: every piece of the lab that moves lies in a stretch of its kind, and nothing else does', () => {
  const movers = lab.objs.filter((o) => o.dyn && o.kind !== Kind.Zone && o.kind !== Kind.Trigger);
  assert.equal(route.moving.reduce((n, m) => n + m.count, 0), movers.length);
  assert.deepEqual([...new Set(route.moving.map((m) => m.kind))].sort(), ['answer', 'break', 'travel']);
  for (const o of movers) {
    const mid = (o.x0 + o.x1) / 2 / lab.endX;
    assert.ok(route.moving.some((m) => mid >= m.start && mid <= m.end), `piece at ${mid.toFixed(3)}`);
  }
  for (const m of route.moving) assert.ok(m.end > m.start && m.start >= 0 && m.end <= 1);
  // Stretches of one kind do not overlap: neighbours were joined.
  for (const kind of ['travel', 'answer', 'break'] as const) {
    const of = route.moving.filter((m) => m.kind === kind);
    for (let i = 1; i < of.length; i++) assert.ok(of[i].start > of[i - 1].end);
  }
});

test('route: each part of the lab names what it has', () => {
  const all = route.sections.flatMap((s) => s.features);
  for (const name of [ZONE_NAME.light, ZONE_NAME.heavy, ZONE_NAME.up, ZONE_NAME.down, MOVE_NAME.travel, MOVE_NAME.answer, MOVE_NAME.break]) {
    assert.ok(all.includes(name), name);
  }
  for (const s of route.sections) assert.equal(new Set(s.features).size, s.features.length, `${s.name} names nothing twice`);
  // The lift and light gravity are the first things on the lab.
  assert.ok(route.sections[0].features.includes(MOVE_NAME.travel));
  assert.ok(route.sections[0].features.includes(ZONE_NAME.light));
});

test('route: the 2.6 tracks show no zones and nothing that moves, and now show where the player is small or two', () => {
  let mini = 0, dual = 0;
  for (const id of LEVEL_IDS) {
    const r = routeOf(id);
    assert.deepEqual(r.zones, [], id);
    assert.deepEqual(r.moving, [], id);
    for (const s of r.sections) assert.deepEqual(s.features, [], `${id} ${s.name}`);
    // Back to back from 0 to 1, as before.
    assert.equal(r.spans[0].start, 0);
    assert.equal(r.spans[r.spans.length - 1].end, 1);
    for (let i = 1; i < r.spans.length; i++) assert.ok(Math.abs(r.spans[i].start - r.spans[i - 1].end) < 1e-9, `${id}: span ${i}`);
    mini += r.spans.filter((s) => s.mini).length;
    dual += r.spans.filter((s) => s.dual).length;
  }
  assert.ok(mini > 0, 'some track makes the player small');
  assert.ok(dual > 0, 'some track has a pair');
});
