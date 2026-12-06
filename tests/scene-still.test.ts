import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Renderer, SkyParams } from '../src/engine/gfx/renderer.ts';
import { GENESIS } from '../src/game/scene/genesis.ts';
import { newSceneFrame, newSwitches, newTrackLook, TIER_SWITCHES, type SceneFrame, type Tier } from '../src/game/scene/index.ts';

/**
 * A renderer that draws nothing and writes down everything it is asked to draw. What a scene draws can then be
 * compared between two frames without a graphics chip: it is the list of what it asked for.
 */
function recorder(): { r: Renderer; log: string[]; shapes: number; sky: number } {
  const log: string[] = [];
  const rec = {
    log, shapes: 0, sky: 0, r: null as unknown as Renderer,
  };
  const r = {
    lighting: true, solids: true, surface: 1, lastLights: new Float32Array(12),
    shape: (...a: number[]) => { rec.shapes++; log.push(`shape ${a.map((v) => (typeof v === 'number' ? +v.toFixed(5) : v)).join(',')}`); },
    setCamera: (...a: number[]) => { log.push(`camera ${a.map((v) => +v.toFixed(5)).join(',')}`); },
    setVanish: (...a: number[]) => { log.push(`vanish ${a.map((v) => +v.toFixed(5)).join(',')}`); },
    setKey: (x: number, y: number, k: number, c: number[], t: number) => { log.push(`key ${[x, y, k, ...c, t].map((v) => +v.toFixed(5)).join(',')}`); },
    sky: (p: SkyParams) => {
      rec.sky++;
      log.push(`sky ${[p.time, p.cell, p.horizon, p.scroll, ...p.state, p.pulse, p.level, +p.full, ...p.sun, ...p.col, ...p.ucol, ...p.glow, ...p.event].map((v) => +v.toFixed(5)).join(',')}`);
    },
  };
  rec.r = r as unknown as Renderer;
  return rec;
}

function frame(patch: Partial<SceneFrame> = {}): SceneFrame {
  const f = newSceneFrame();
  f.width = 1366; f.height = 768; f.scale = 768 / 11.5;
  const viewH = f.height / f.scale;
  f.restY = viewH / 2 - Math.max(2.6, viewH * 0.24);
  f.camX = 120; f.camY = f.restY + 1.2; f.beat = 70.4; f.pulse = 0.3; f.level = 0.8; f.arc = 0.5; f.time = 12.5;
  f.palette = { sky0: [0.02, 0.02, 0.06], sky1: [0.04, 0.16, 0.29], accent: [0, 0.9, 1], accent2: [0.49, 0.36, 1], hazard: [1, 0.24, 0.44] };
  f.playerX = 116; f.playerY = 0.5; f.laneTop = 10; f.landX = 115; f.landAge = 0.4;
  return Object.assign(f, patch);
}

function draw(f: SceneFrame): { log: string[]; shapes: number; sky: number } {
  const rec = recorder();
  GENESIS.back(rec.r, f);
  GENESIS.track(rec.r, f, newTrackLook());
  GENESIS.front(rec.r, f);
  return rec;
}

test('Genesis draws the same thing for the same frame, every time', () => {
  assert.deepEqual(draw(frame()).log, draw(frame()).log);
});

test('Genesis under Reduced motion: the place is all there and the clock moves nothing', () => {
  const moving = draw(frame());
  // The game gives a scene no clock under Reduced motion; and a scene must not move by itself even if it had one.
  const a = draw(frame({ motion: false, time: 0 }));
  const b = draw(frame({ motion: false, time: 99.7 }));
  assert.deepEqual(a.log, b.log);
  assert.equal(a.sky, 1);
  // Everything that is drawn with motion is drawn without it, standing still. (A mote near the eye may be on one
  // side of the lane's guard or the other.)
  assert.ok(Math.abs(a.shapes - moving.shapes) <= 3, `${a.shapes} against ${moving.shapes}`);
  const later = draw(frame({ time: 14.5 }));
  assert.notDeepEqual(moving.log, later.log, 'with motion allowed the place moves with the clock');
});

test('Genesis: each switch takes its part away and nothing else breaks', () => {
  const all = draw(frame());
  assert.equal(all.sky, 1);
  for (const key of Object.keys(newSwitches()) as (keyof ReturnType<typeof newSwitches>)[]) {
    const f = frame();
    f.sw = { ...newSwitches(), [key]: false };
    const got = draw(f);
    assert.ok(got.shapes <= all.shapes, `${key}: no switch adds shapes`);
    if (key === 'sky') assert.equal(got.sky, 0);
    if (key === 'far' || key === 'mid' || key === 'veil' || key === 'weather' || key === 'front') assert.ok(got.shapes < all.shapes, `${key} draws shapes`);
  }
});

test('Genesis: Low draws a fraction of what High draws, and Medium less than High', () => {
  const count = (tier: Tier): number => {
    const f = frame();
    f.sw = { ...TIER_SWITCHES[tier] };
    f.weather = tier === 'high' ? 1 : tier === 'medium' ? 0.5 : 0;
    return draw(f).shapes;
  };
  const high = count('high'), medium = count('medium'), low = count('low');
  assert.ok(medium < high && low < medium, `${low} < ${medium} < ${high}`);
  assert.ok(low <= 80, `Low draws ${low} shapes of scenery`);
  assert.ok(high <= 400, `High draws ${high} shapes of scenery`);
});

test('Genesis: what the place takes from the camera grows with nearness', () => {
  // The far row moves less than the near row when the camera moves, along the track and up.
  const cams = (f: SceneFrame): number[][] => draw(f).log.filter((l) => l.startsWith('camera')).map((l) => l.slice(7).split(',').map(Number));
  const a = cams(frame()), b = cams(frame({ camX: 130, camY: frame().camY + 2 }));
  // In order: the stars and the sun's road (the screen itself), far row, near row, mist, motes.
  const FAR = 1, MID = 2;
  assert.deepEqual(a[0], b[0], 'the stars and the road are laid out on the screen');
  const dxFar = b[FAR][0] - a[FAR][0], dxMid = b[MID][0] - a[MID][0];
  assert.ok(dxFar > 0 && dxMid > dxFar * 1.8, `along: ${dxFar} ${dxMid}`);
  const dyFar = b[FAR][1] - a[FAR][1], dyMid = b[MID][1] - a[MID][1];
  assert.ok(dyFar > 0 && dyMid > dyFar * 1.8 && dyMid < 2 * 0.3, `up: ${dyFar} ${dyMid}`);
  // With the camera's depth switched off, they move as one.
  const flat = (f: SceneFrame): SceneFrame => { f.sw = { ...newSwitches(), camera: false }; return f; };
  const c = cams(flat(frame())), d = cams(flat(frame({ camX: 130, camY: frame().camY + 2 })));
  assert.equal(+(d[FAR][0] - c[FAR][0]).toFixed(6), +(d[MID][0] - c[MID][0]).toFixed(6));
  assert.equal(d[FAR][1], c[FAR][1]);
});
