import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Renderer } from '../src/engine/gfx/renderer.ts';
import { HEAD_REACH, HEAD_WIDTH, headTaper, resolveLook, TrailRibbon } from '../src/game/render/player.ts';
import { Mode } from '../src/game/sim/constants.ts';

test('trail head: narrow at the player, full width a little way behind, smooth in between', () => {
  assert.equal(headTaper(0), HEAD_WIDTH);
  assert.equal(headTaper(HEAD_REACH), 1);
  assert.equal(headTaper(HEAD_REACH * 3), 1);
  let prev = headTaper(0);
  let steepest = 0;
  for (let d = 0.01; d <= HEAD_REACH + 0.2; d += 0.01) {
    const k = headTaper(d);
    assert.ok(k >= prev - 1e-12, `never narrows again going back (at ${d.toFixed(2)})`);
    steepest = Math.max(steepest, (k - prev) / 0.01);
    prev = k;
  }
  // No step anywhere: the width changes by well under the whole difference per cell.
  assert.ok(steepest < 0.7, `steepest change ${steepest} per cell`);
  // And it starts and ends flat, so there is no corner where the narrowing begins or stops.
  assert.ok(headTaper(0.02) - headTaper(0) < 0.001);
  assert.ok(1 - headTaper(HEAD_REACH - 0.02) < 0.001);
});

/** Draws a trail and returns the points it handed to the renderer. */
function drawn(trail: TrailRibbon, mode: number = Mode.Cube): { x: number; y: number; w: number; a: number }[] {
  const out: { x: number; y: number; w: number; a: number }[] = [];
  const r = { ribbon: (pts: Float32Array, n: number) => { if (out.length === 0) for (let i = 0; i < n; i++) out.push({ x: pts[i * 4], y: pts[i * 4 + 1], w: pts[i * 4 + 2], a: pts[i * 4 + 3] }); } };
  const look = resolveLook({ chassis: 'core', primary: 'cyan', secondary: 'ice', trail: 'ribbon' });
  trail.draw(r as unknown as Renderer, look, mode, 0, 1);
  return out;
}

test('trail: the ribbon keeps its body and narrows only into the player', () => {
  const trail = new TrailRibbon();
  let last = 0;
  for (let i = 0; i <= 600; i++) trail.push((last = i * 0.05), 0.5);
  const pts = drawn(trail);
  const body = 0.38;
  const head = pts.at(-1)!;
  assert.ok(Math.abs(head.x - last) < 1e-4, 'the newest point is where the player is');
  assert.ok(Math.abs(head.w - body * HEAD_WIDTH) < 1e-6, `width at the player ${head.w}`);
  assert.equal(head.a, 1, 'the head is as bright as before');
  // Behind the reach of the narrowing the ribbon is what it always was: full width fading to a quarter at the tail.
  const n = pts.length;
  pts.forEach((p, i) => {
    if (head.x - p.x < HEAD_REACH) return;
    const t = i / (n - 1);
    assert.ok(Math.abs(p.w - body * (0.25 + 0.75 * t)) < 1e-6, `point ${i} is ${p.w}`);
  });
  const widest = Math.max(...pts.map((p) => p.w));
  assert.ok(widest > body * 0.8, `the body still reaches ${widest}`);
  assert.ok(Math.abs(pts[0].w - body * 0.25) < 1e-6, 'the tail is as thin as before');
  // No abrupt change of width anywhere along it.
  for (let i = 1; i < n; i++) assert.ok(Math.abs(pts[i].w - pts[i - 1].w) < body * 0.12, `step at ${i}: ${pts[i - 1].w} to ${pts[i].w}`);
});

test('trail: the narrowing follows the player between two stored points', () => {
  // The player moves a little each frame; a new point is only stored every 0.22 cells. The width at any
  // fixed place behind the player must change gradually from frame to frame, with no jump when a point is stored.
  const trail = new TrailRibbon();
  for (let x = 0; x <= 20; x += 0.05) trail.push(x, 0.5);
  const widthAt = (pts: { x: number; w: number }[], x: number): number => {
    for (let i = 1; i < pts.length; i++) if (pts[i].x >= x) { const u = (x - pts[i - 1].x) / (pts[i].x - pts[i - 1].x || 1); return pts[i - 1].w + (pts[i].w - pts[i - 1].w) * u; }
    return pts.at(-1)!.w;
  };
  let prev = widthAt(drawn(trail), 19.4);
  for (let x = 20.01; x < 20.9; x += 0.01) {
    trail.push(x, 0.5);
    const now = widthAt(drawn(trail), 19.4);
    assert.ok(Math.abs(now - prev) < 0.012, `at player x=${x.toFixed(2)} the width at 19.4 went from ${prev} to ${now}`);
    prev = now;
  }
});

test('trail: the narrowing is measured along the path, so it holds through a jump', () => {
  const trail = new TrailRibbon();
  for (let x = 0; x <= 12; x += 0.05) trail.push(x, 0.5);
  // Straight up and over: steep, as at take-off.
  for (let x = 12.05; x <= 13; x += 0.05) trail.push(x, 0.5 + (x - 12) * 2.2);
  const pts = drawn(trail);
  const head = pts.at(-1)!;
  assert.ok(Math.abs(head.w - 0.38 * HEAD_WIDTH) < 1e-6);
  // Per cell of path the width never changes faster than on the flat, however far apart the points are.
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    assert.ok(Math.abs(pts[i].w - pts[i - 1].w) / len < 0.38 * 0.7, `step at ${i}: ${pts[i - 1].w} to ${pts[i].w} over ${len}`);
  }
  // Walking back along the path, the width has recovered once the reach is covered, however the path bends.
  let d = 0;
  for (let i = pts.length - 2; i >= 0; i--) {
    d += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (d >= HEAD_REACH) { const t = i / (pts.length - 1); assert.ok(Math.abs(pts[i].w - 0.38 * (0.25 + 0.75 * t)) < 1e-6); break; }
  }
});
