import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Particles } from '../src/engine/particles.ts';
import type { Renderer } from '../src/engine/gfx/renderer.ts';
import { Shape } from '../src/engine/gfx/renderer.ts';
import { readFileSync } from 'node:fs';
import { buildDaily } from '../src/game/levels/daily.ts';
import { loadLevel } from '../src/game/levels/format.ts';
import { LEVEL_IDS, getLevel } from '../src/game/levels/index.ts';
import { WorldRenderer, type WorldView } from '../src/game/render/world.ts';
import type { Palette } from '../src/game/render/theme.ts';
import { Kind } from '../src/game/sim/constants.ts';
import { beatAtX, type Level } from '../src/game/sim/level.ts';

/**
 * How the track hands its shapes to the renderer, checked over whole runs of every track. The renderer draws in
 * the order given and every change between lit and emissive shapes is a draw call, so the order is the picture and
 * the number of changes is the cost.
 */
const palette = {
  sky0: [0.02, 0.05, 0.05], sky1: [0.05, 0.2, 0.15], accent: [0.2, 1, 0.8], accent2: [0.4, 0.8, 1], hazard: [1, 0.2, 0.4],
} as unknown as Palette;

/** Writes down one frame as the track submits it. */
class Recorder {
  lighting = true;
  floorGrid = true;
  /** 'L' a light, 'l' a lit shape, 'e' an emissive one. */
  order = '';
  shapes: number[] = [];
  lights = 0;
  begin(): void { this.order = ''; this.shapes.length = 0; this.lights = 0; }
  light(): void { this.order += 'L'; this.lights++; }
  shape(shape: number): void { this.order += shape >= Shape.Floor ? 'l' : 'e'; this.shapes.push(shape); }
  flush(): void { this.order += '|'; }
}

/** The test bench of the interaction framework: platforms that travel and break, zones, triggers. */
const LAB = loadLevel(JSON.parse(readFileSync(new URL('../levels/lab.json', import.meta.url), 'utf8')));
const LEVELS: Level[] = [...LEVEL_IDS.map(getLevel), buildDaily('2026-12-04').level, LAB];
const CASES = [
  { name: 'full detail', detail: 2, still: false },
  { name: 'movement only', detail: 1, still: false },
  { name: 'reduced motion', detail: 0, still: false },
  { name: 'streaming off', detail: 2, still: true },
];

for (const level of LEVELS) {
  for (const c of CASES) {
    test(`${level.meta.id}, ${c.name}: lights first, then the floor, its line, the solids and everything else`, () => {
      const world = new WorldRenderer();
      world.attach(new Particles(256));
      const rec = new Recorder();
      const r = rec as unknown as Renderer;
      const used = new Uint8Array(level.objs.length + 8);
      const v: WorldView = { level, used, beat: 0, time: 0, pulse: 0.3, left: 0, right: 0, palette, focus: 0, still: c.still, detail: c.detail };
      let frames = 0, litFrames = 0, maxRuns = 0, lights = 0;
      for (let x = -6; x < level.endX + 4; x += 0.23) {
        v.focus = x; v.left = x - 6.2; v.right = x + 14.3; v.beat = beatAtX(level, x); v.time += 1 / 60;
        rec.begin();
        world.draw(r, v);
        frames++;
        lights += rec.lights;
        // Every light before the first shape: nothing is drawn before all that shines is known.
        assert.match(rec.order, /^L*[^L]*$/, `a light after a shape at x=${x.toFixed(2)}: ${rec.order}`);
        // The track never draws by itself: the frame's batches belong to the game.
        assert.ok(!rec.order.includes('|'), 'the track flushed the renderer');
        // At most four runs: the floor, its line and shade, the solids, everything else. (At the edge of the view
        // the floor's line can show without the floor: its glow reaches further.)
        const runs = rec.order.replace(/L/g, '').replace(/(.)\1*/g, '$1');
        assert.match(runs, /^l?e?l?e?$/, `material runs at x=${x.toFixed(2)}: ${runs}`);
        // Nothing lit after the first spike, saw, orb or gate sign: what a run depends on is never covered by a
        // lit shape.
        const first = rec.shapes.findIndex((sh) => sh === Shape.Tri || sh === Shape.Saw || sh === Shape.Circle);
        if (first >= 0) assert.ok(rec.shapes.slice(first).every((sh) => sh < Shape.Floor), `a lit shape over a hazard or an item at x=${x.toFixed(2)}`);
        maxRuns = Math.max(maxRuns, runs.length);
        if (runs.includes('l')) litFrames++;
      }
      assert.ok(frames > 500);
      assert.ok(litFrames > frames * 0.9, 'the floor is lit');
      assert.ok(maxRuns <= 4);
      const shining = level.objs.some((o) => o.kind === Kind.Orb || o.kind === Kind.Pad || o.kind === Kind.Gate || o.kind === Kind.Saw || o.kind === Kind.Shard);
      if (shining) assert.ok(lights > 0, 'nothing on the track shone');
    });
  }
}

test('with lighting off the track adds no lights', () => {
  const level = getLevel('apex');
  const world = new WorldRenderer();
  const rec = new Recorder();
  rec.lighting = false;
  const v: WorldView = { level, used: new Uint8Array(level.objs.length + 8), beat: 0, time: 0, pulse: 0.3, left: 0, right: 0, palette, focus: 0, still: false, detail: 2 };
  for (let x = -6; x < level.endX; x += 0.5) {
    v.focus = x; v.left = x - 6.2; v.right = x + 14.3; v.beat = beatAtX(level, x);
    rec.begin();
    world.draw(rec as unknown as Renderer, v);
    assert.equal(rec.lights, 0);
  }
});
