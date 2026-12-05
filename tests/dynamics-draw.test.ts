import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Lit, Shape, type Renderer } from '../src/engine/gfx/renderer.ts';
import { Particles } from '../src/engine/particles.ts';
import { checkLevel } from '../src/game/dev/check.ts';
import { loadLevel } from '../src/game/levels/format.ts';
import { levelSignature } from '../src/game/progression/ghosts.ts';
import type { Palette } from '../src/game/render/theme.ts';
import { WorldRenderer, type WorldView } from '../src/game/render/world.ts';
import { Ev, Kind } from '../src/game/sim/constants.ts';
import { placeOf, type Obj, type Place } from '../src/game/sim/level.ts';
import { Sim } from '../src/game/sim/sim.ts';
import { ChunkState, WorldStream, isLong } from '../src/game/world/stream.ts';

/**
 * The interaction framework in the picture: what is drawn is what is solid. Checked on the test bench
 * (levels/lab.json) over a whole run that clears it, frame by frame.
 */
const LAB = loadLevel(JSON.parse(readFileSync(new URL('../levels/lab.json', import.meta.url), 'utf8')));
const palette = {
  sky0: [0.02, 0.05, 0.05], sky1: [0.05, 0.2, 0.15], accent: [0.2, 1, 0.8], accent2: [0.4, 0.8, 1], hazard: [1, 0.2, 0.4],
} as unknown as Palette;

interface Drawn { shape: number; x: number; y: number; hw: number; hh: number }
class Recorder {
  lighting = true;
  floorGrid = true;
  shapes: Drawn[] = [];
  begin(): void { this.shapes.length = 0; }
  light(): void { /* not looked at here */ }
  shape(shape: number, x: number, y: number, hw: number, hh: number): void { this.shapes.push({ shape, x, y, hw, hh }); }
}

const report = checkLevel(LAB, { jitter: 0.06 });

test('the test bench passes the checks every track passes', () => {
  assert.deepEqual(report.problems, []);
  assert.ok(report.toggles);
  // It uses the whole framework.
  assert.ok(LAB.dynamic);
  assert.ok(LAB.zones.length >= 4);
  assert.ok(LAB.channels.length >= 5);
  assert.ok(LAB.channels.some((c) => c.beat >= 0) && LAB.channels.some((c) => c.sources.length > 0));
});

test('every platform is drawn exactly where it is solid, at every frame of a run', () => {
  const toggles = report.toggles!;
  const sim = new Sim(LAB);
  sim.emit = true;
  const world = new WorldRenderer();
  world.attach(new Particles(256));
  const rec = new Recorder();
  const place: Place = { dx: 0, dy: 0, there: true, t: 0 };
  const dyn = LAB.objs.filter((o) => o.kind === Kind.Solid && o.dyn);
  assert.ok(dyn.length >= 6);
  const broke = new Set<number>();
  let i = 0, held = false, frames = 0, checked = 0, hidden = 0, zones = 0, nodes = 0;
  const v: WorldView = {
    level: LAB, used: sim.used, beat: 0, time: 0, pulse: 0.3, left: 0, right: 0, palette, focus: 0,
    // Reduced motion: nothing shakes, so the place drawn is the place it is, to the last digit.
    still: true, detail: 0, fired: sim.fired, dB: sim.dB,
  };
  while (!sim.dead && !sim.won) {
    while (i < toggles.length && toggles[i] <= sim.tick) { held = !held; i++; }
    sim.setInput(held);
    sim.step();
    for (const e of sim.events) if (e.type === Ev.Break) broke.add(e.a);
    sim.events.length = 0;
    if (sim.tick % 4 !== 0) continue;
    v.beat = sim.beat; v.time = sim.tick / 240; v.focus = sim.x; v.left = sim.x - 6.2; v.right = sim.x + 14.3;
    rec.begin();
    world.draw(rec as unknown as Renderer, v);
    frames++;
    const lit = rec.shapes.filter((q) => q.shape === Shape.Box + Lit || q.shape === Shape.Block + Lit);
    for (const o of dyn) {
      const at = o.chan >= 0 ? sim.fired[o.chan] : -1;
      placeOf(o, sim.beat, at < 0 ? -1 : at * sim.dB, place);
      const x = (o.cx0 + o.cx1) / 2 + place.dx, y = (o.cy0 + o.cy1) / 2 + place.dy, hw = (o.cx1 - o.cx0) / 2, hh = (o.cy1 - o.cy0) / 2;
      const found = lit.filter((q) => Math.abs(q.x - x) < 1e-9 && Math.abs(q.y - y) < 1e-9 && Math.abs(q.hw - hw) < 1e-9 && Math.abs(q.hh - hh) < 1e-9);
      if (!place.there) {
        assert.equal(found.length, 0, `beat ${sim.beat.toFixed(2)}: the piece at x=${o.x} is not there and is drawn`);
        if (x + hw > v.left && x - hw < v.right) hidden++;
        continue;
      }
      // Wholly inside the view: at its edges a piece may be left out.
      if (x - hw < v.left + 1 || x + hw > v.right - 1) continue;
      assert.equal(found.length, 1, `beat ${sim.beat.toFixed(2)}: the piece at x=${o.x} is solid at (${x.toFixed(2)}, ${y.toFixed(2)}) and is not drawn there`);
      checked++;
    }
    zones += rec.shapes.filter((q) => q.shape === Shape.Box && LAB.zones.some((z) => q.x === z.x && q.y === z.y && q.hw === z.w / 2)).length;
    nodes += rec.shapes.filter((q) => q.shape === Shape.Hex).length;
  }
  assert.equal(sim.won, true, 'the run clears the bench');
  assert.ok(frames > 2000 && checked > 400, `${frames} frames, ${checked} pieces checked`);
  assert.equal(broke.size, 1, 'the platform that breaks broke');
  assert.ok(hidden > 20, 'and was not drawn after it had gone');
  assert.ok(zones > 400, 'the zones are drawn');
  assert.ok(nodes > 20, 'and the node');
});

test('a piece that moves is streamed whole and once, over everywhere it can be', () => {
  const st = new WorldStream();
  const seen = new Map<number, number>();
  for (let x = -6; x < LAB.endX + 4; x += 0.25) {
    st.update({ level: LAB, focus: x, left: x - 6.2, right: x + 14.3, still: false });
    for (const c of st.loaded) {
      if (c.state === ChunkState.Ready) continue;
      for (const list of [c.solids, c.hazards, c.items]) for (let k = 0; k < list.n; k++) {
        const o: Obj = LAB.objs[list.ids[k]];
        if (!o.dyn && o.kind !== Kind.Zone) continue;
        // While the player is anywhere it can be, it is held.
        if (x > o.x0 && x < o.x1) seen.set(o.id, (seen.get(o.id) ?? 0) + 1);
      }
      for (let k = 0; k < c.tiles.n; k++) assert.equal(LAB.objs[c.tiles.ids[k]].dyn, false, 'a moving piece was cut into tiles');
    }
  }
  for (const o of LAB.objs) {
    if (!o.dyn && o.kind !== Kind.Zone) continue;
    assert.equal(isLong(o), false);
    assert.ok((seen.get(o.id) ?? 0) > 0, `the piece at x=${o.x} was never held while the player was at it`);
  }
});

test('what a piece does is part of the layout a stored run is tied to', () => {
  const doc = JSON.parse(readFileSync(new URL('../levels/lab.json', import.meta.url), 'utf8'));
  const base = levelSignature(LAB);
  assert.equal(levelSignature(loadLevel(doc)), base, 'the same document, the same signature');
  const edit = (change: (steps: Record<string, unknown>[]) => void): string => {
    const copy = JSON.parse(JSON.stringify(doc));
    change(copy.steps);
    return levelSignature(loadLevel(copy));
  };
  const step = (op: string) => (steps: Record<string, unknown>[]): Record<string, unknown> => steps.find((q) => q.op === op)!;
  assert.notEqual(edit((s) => { step('crumble')(s).hold = 1.25; }), base, 'how long a platform holds');
  assert.notEqual(edit((s) => { (step('reactBlock')(s).react as Record<string, number>).over = 2; }), base, 'how fast a wall moves');
  assert.notEqual(edit((s) => { step('timer')(s).beat = 42.5; }), base, 'when a timer fires');
  assert.notEqual(edit((s) => { step('floatZone')(s).b1 = 18.5; }), base, 'where a zone ends');
});
