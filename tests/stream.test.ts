import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDaily } from '../src/game/levels/daily.ts';
import { LEVEL_IDS, getLevel } from '../src/game/levels/index.ts';
import { levelSignature } from '../src/game/progression/ghosts.ts';
import { gateLayout } from '../src/game/render/gates.ts';
import { BUCKET, Kind } from '../src/game/sim/constants.ts';
import type { Level, Obj } from '../src/game/sim/level.ts';
import {
  CHUNK, ChunkState, DSPAN, HYSTERESIS, SAFE_AHEAD, SAFE_BEHIND, WorldStream, breakDelay, isLong, pieceLeft, pieceRight,
  settleDelay, tileCount, tileLeft, tileRight, type StreamView,
} from '../src/game/world/stream.ts';

/** The camera as the game holds it: the player a fixed share of the way across a view `w` cells wide. */
const VIEWS = [
  { name: 'desktop 1366×768', w: 20.45, anchor: 0.3 },
  { name: 'phone 844×390', w: 24.9, anchor: 0.3 },
  { name: 'portrait 390×844', w: 15, anchor: 0.22 },
  { name: 'very narrow', w: 9, anchor: 0.3 },
];
const view = (level: Level, focus: number, v = VIEWS[0], still = false): StreamView =>
  ({ level, focus, left: focus - v.w * v.anchor, right: focus + v.w * (1 - v.anchor), still });

const LEVELS: Level[] = [...LEVEL_IDS.map(getLevel), buildDaily('2026-12-04').level];

/** Every object the player could touch at `x`: whatever the collision index files within reach, and a wide margin. */
function near(level: Level, x: number, behind: number, ahead: number): Obj[] {
  const out = new Set<Obj>();
  const b0 = Math.floor((x - behind) / BUCKET) - level.bucketOrigin, b1 = Math.floor((x + ahead) / BUCKET) - level.bucketOrigin;
  for (let b = Math.max(0, b0); b <= Math.min(level.buckets.length - 1, b1); b++) for (const id of level.buckets[b]) out.add(level.objs[id]);
  return [...out];
}

for (const level of LEVELS) {
  const id = level.meta.id;

  test(`${id}: everything within reach of the player is in place and whole, at every position and speed`, () => {
    const gates = gateLayout(level).x;
    for (const v of VIEWS) {
      // 0.07 cells a frame is 1× at 120 Hz; 2.5 is the top speed at 6 frames a second.
      for (const step of [0.07, 0.31, 2.5]) {
        const st = new WorldStream();
        for (let x = -12; x < level.endX + 6; x += step) {
          st.update(view(level, x, v));
          assert.ok(st.safeFrom <= x - SAFE_BEHIND + 1e-9 && st.safeTo >= x + SAFE_AHEAD - 1e-9, `${v.name}: safe zone at ${x}`);
          for (const o of near(level, x, 2, 4)) {
            if (isLong(o)) {
              const n = tileCount(o);
              for (let k = 0; k < n; k++) {
                const l = tileLeft(o, k), r = tileRight(o, k, n);
                if (r < x - 2 || l > x + 4) continue;
                assert.equal(st.build(l), 1, `${v.name}: tile ${k} of ${o.id} not built at ${x}`);
                assert.equal(st.dissolve(r), 0, `${v.name}: tile ${k} of ${o.id} broken at ${x}`);
              }
              continue;
            }
            const l = pieceLeft(o, gates), r = pieceRight(o, gates);
            if (r < x - 2 || l > x + 4) continue;
            assert.equal(st.build(l + settleDelay(o)), 1, `${v.name}: object ${o.id} not built at ${x}`);
            assert.equal(st.dissolve(r + breakDelay(o)), 0, `${v.name}: object ${o.id} broken at ${x}`);
          }
          // And the chunk the player is in is held, with the collision index under it.
          const here = st.loaded.find((c) => c.x0 <= x && x < c.x1);
          if (x >= level.bucketOrigin * BUCKET && x < level.bucketOrigin * BUCKET + level.buckets.length * BUCKET) {
            assert.ok(here, `${v.name}: no chunk at ${x}`);
            assert.ok(here.gameplayReady && here.state >= ChunkState.Building, `${v.name}: chunk ${here.key} not ready at ${x}`);
          }
        }
      }
    }
  });

  test(`${id}: the chunks hold the whole track exactly once and change nothing in it`, () => {
    const before = levelSignature(level);
    const frozen = JSON.stringify(level.objs);
    const st = new WorldStream();
    const count = new Map<number, number>();
    const tiles = new Map<number, number[]>();
    const seenChunks = new Set<number>();
    for (let x = level.bucketOrigin * BUCKET - 30; x < level.endX + 40; x += 0.5) {
      st.update(view(level, x));
      for (const c of st.loaded) {
        if (seenChunks.has(c.index)) continue;
        seenChunks.add(c.index);
        assert.equal(c.key, `${id}#${c.index}`);
        assert.equal(c.x1 - c.x0, CHUNK);
        for (const list of [c.solids, c.hazards, c.items]) for (let i = 0; i < list.n; i++) count.set(list.ids[i], (count.get(list.ids[i]) ?? 0) + 1);
        for (let i = 0; i < c.tiles.n; i++) { const a = tiles.get(c.tiles.ids[i]) ?? []; a.push(c.tiles.aux[i]); tiles.set(c.tiles.ids[i], a); }
      }
    }
    assert.equal(seenChunks.size, st.stats.total, 'every chunk was prepared once');
    for (const o of level.objs) {
      // Speed gates and the like that the collision index does not file are not drawn by the track renderer either.
      const filed = level.buckets.some((b) => b.includes(o.id));
      if (!filed) continue;
      if (isLong(o)) {
        const got = (tiles.get(o.id) ?? []).sort((a, b) => a - b);
        const n = tileCount(o);
        assert.deepEqual(got, Array.from({ length: n }, (_, k) => k), `tiles of ${o.id}`);
        // No gap in a continuous piece: the tiles meet edge to edge from one end to the other.
        assert.equal(tileLeft(o, 0), o.x0);
        assert.equal(tileRight(o, n - 1, n), o.x1);
        for (let k = 1; k < n; k++) assert.equal(tileLeft(o, k), tileRight(o, k - 1, n));
      } else {
        assert.equal(count.get(o.id), 1, `object ${o.id} (kind ${o.kind}) is in ${count.get(o.id) ?? 0} chunks`);
      }
    }
    assert.equal(levelSignature(level), before);
    assert.equal(JSON.stringify(level.objs), frozen);
  });

  test(`${id}: a run of any length holds a handful of chunks and reuses them`, () => {
    for (const v of VIEWS) {
      const st = new WorldStream();
      for (let lap = 0; lap < 3; lap++) for (let x = -12; x < level.endX + 6; x += 0.2) st.update(view(level, x, v));
      const s = st.stats;
      assert.equal(s.resets, 3);
      assert.ok(s.peak <= Math.ceil((v.w + 10 + HYSTERESIS + SAFE_BEHIND + DSPAN) / CHUNK) + 2, `${v.name}: held ${s.peak} at once`);
      assert.ok(s.pool <= s.peak + 1, `${v.name}: made ${s.pool} chunks for a peak of ${s.peak}`);
      assert.equal(s.prepared - s.released, s.loaded);
      assert.ok(s.prepared >= s.total * 3 * 0.8, 'the track was streamed again each lap');
    }
  });
}

test('the fronts only move forwards, and only with the player', () => {
  const level = getLevel('apex');
  const st = new WorldStream();
  let F = -Infinity, G = -Infinity, D = -Infinity;
  for (let x = 0; x < 200; x += 0.13) {
    // The view shakes and zooms a little, as the camera does.
    const wobble = Math.sin(x * 9) * 0.8;
    st.update({ level, focus: x, left: x - 6 + wobble, right: x + 14 + wobble, still: false });
    assert.ok(st.F >= F && st.G >= G && st.D >= D);
    assert.ok(st.F > st.G && st.G > x + SAFE_AHEAD && st.D <= x - SAFE_BEHIND);
    F = st.F; G = st.G; D = st.D;
  }
  // A pause shows the player a hair behind where the last frame drew it. That is not a restart: nothing moves.
  const resets = st.stats.resets, at = [st.F, st.G, st.D];
  for (const back of [0.01, 0.2, 0.9, 0.4, 0]) st.update(view(level, 199.9 - back));
  assert.equal(st.stats.resets, resets);
  assert.deepEqual([st.F, st.G, st.D], at);
  assert.ok(st.D <= 199.9 - 0.9 - 2, 'still clear of the player');
  // Standing still (a pause, a death) moves nothing: progress is distance travelled, never time.
  for (let i = 0; i < 500; i++) st.update(view(level, 199.9));
  const held = st.stats.prepared;
  for (let i = 0; i < 500; i++) st.update(view(level, 199.9));
  assert.equal(st.stats.prepared, held);
});

test('the same position gives the same world whatever the frame rate', () => {
  const level = getLevel('quantum');
  const at = (step: number) => {
    const st = new WorldStream();
    let x = -12;
    for (; x < 300; x += step) st.update(view(level, x));
    st.update(view(level, 300));
    return [st.F, st.G, st.D, st.loaded.map((c) => c.index).join()];
  };
  const a = at(0.05), b = at(1.7);
  assert.equal(a[0], b[0]); assert.equal(a[1], b[1]); assert.equal(a[2], b[2]);
  // A slow frame may hold one chunk fewer far ahead (it prepares one a frame); what is near is the same.
  assert.ok(String(a[3]).startsWith(String(b[3])) || String(b[3]).startsWith(String(a[3])));
});

test('preparation is spread: one chunk a frame, more only when one is about to be shown', () => {
  const level = getLevel('overdrive');
  const st = new WorldStream();
  st.update(view(level, 0));
  const start = st.stats.prepared;
  const hurried = st.stats.urgent;
  assert.ok(start >= 3, 'a restart prepares the whole view at once');
  let last = st.stats.prepared, worst = 0;
  for (let x = 0.1; x < level.endX; x += 0.1) {
    st.update(view(level, x));
    worst = Math.max(worst, st.stats.prepared - last);
    last = st.stats.prepared;
  }
  assert.equal(worst, 1);
  assert.equal(st.stats.urgent, hurried, 'in steady travel nothing is prepared in a hurry');
});

test('an edge of the view that wavers does not load and unload', () => {
  const level = getLevel('apex');
  const st = new WorldStream();
  for (let x = 0; x < 120; x += 0.2) st.update(view(level, x));
  const { prepared, released } = st.stats;
  for (let i = 0; i < 400; i++) {
    const w = Math.sin(i) * 3.5;
    st.update({ level, focus: 120, left: 120 - 6 - w, right: 120 + 14 + w, still: false });
  }
  assert.ok(st.stats.prepared - prepared <= 1, `prepared ${st.stats.prepared - prepared} more`);
  assert.equal(st.stats.released, released);
});

test('a restart, a checkpoint or a new track starts over with the view in place', () => {
  const apex = getLevel('apex'), genesis = getLevel(LEVEL_IDS[0]);
  const st = new WorldStream();
  for (let x = 0; x < 150; x += 0.2) st.update(view(apex, x));
  for (const [level, x] of [[apex, 40], [apex, -8], [genesis, 90], [apex, 90.5]] as const) {
    st.update(view(level, x));
    const v = view(level, x);
    assert.ok(st.G >= v.right && st.D <= v.left, 'nothing in view is building or breaking');
    assert.ok(st.loaded.every((c) => c.track === level.meta.id && c.gameplayReady));
    assert.ok(st.loaded.some((c) => c.x0 <= Math.max(x, 0) && Math.max(x, 0) < c.x1));
    assert.ok(st.loaded.length > 0 && st.loaded[0].x0 <= Math.max(v.left, level.bucketOrigin * BUCKET));
  }
  assert.equal(st.stats.resets, 5);
});

test('with streaming off the track in view is simply there', () => {
  const level = getLevel('apex');
  const gates = gateLayout(level).x;
  const st = new WorldStream();
  for (let x = -10; x < level.endX; x += 0.6) {
    const v = view(level, x, VIEWS[1], true);
    st.update(v);
    for (const o of near(level, x, v.focus - v.left, v.right - v.focus)) {
      if (o.kind === Kind.Solid && isLong(o)) continue;
      const l = pieceLeft(o, gates), r = pieceRight(o, gates);
      if (r < v.left || l > v.right) continue;
      assert.equal(st.build(l + settleDelay(o)), 1);
      assert.equal(st.dissolve(r + breakDelay(o)), 0);
    }
    assert.ok(st.loaded.length <= 8);
  }
  // Turning it on mid-run starts over rather than leaving the fronts out of reach.
  st.update(view(level, level.endX - 5, VIEWS[1], false));
  assert.ok(Number.isFinite(st.F) && Number.isFinite(st.G));
});
