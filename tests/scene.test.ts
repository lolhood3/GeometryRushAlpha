import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skyFs, solidFs, SOLID_VS } from '../src/engine/gfx/shaders.ts';
import { getLevel, LEVEL_IDS } from '../src/game/levels/index.ts';
import { getSong } from '../src/game/music/songs.ts';
import { frontMotes, FRONT_MOTES, GENESIS, genesisState, sunHeight, SUN_RADIUS } from '../src/game/scene/genesis.ts';
import {
  ARC_HELD, arcAt, arcOf, clearOfLane, hash, newSceneFrame, newSwitches, sceneFor, SCENE_IDS, SWITCHES, TIER_SWITCHES,
  WEATHER_SHARE, type SwitchKey,
} from '../src/game/scene/index.ts';
import { songMap } from '../src/game/world/mood.ts';

const map = songMap(getSong('genesis'));

test('only the tracks that have been given a place have a scene', () => {
  assert.deepEqual(SCENE_IDS, ['genesis']);
  assert.equal(sceneFor('genesis'), GENESIS);
  for (const id of LEVEL_IDS) if (id !== 'genesis') assert.equal(sceneFor(id), null, id);
  assert.equal(sceneFor(undefined), null);
  assert.equal(sceneFor('daily'), null);
});

test('the arc runs from 0 to 1 through the song and never goes back', () => {
  const arc = arcOf(map);
  assert.equal(arc.length, map.total + 1);
  assert.equal(arc[0], 0);
  assert.ok(Math.abs(arc[map.total] - 1) < 1e-6);
  for (let i = 1; i <= map.total; i++) assert.ok(arc[i] >= arc[i - 1], `step ${i}`);
  assert.equal(arcAt(map, -3), 0);
  assert.ok(Math.abs(arcAt(map, 1000) - 1) < 1e-6);
});

test('the arc is the same every time it is asked, and is worked out from the song alone', () => {
  for (const beat of [0, 7.3, 31.99, 32, 33.5, 64, 96.25, 127.9]) assert.equal(arcAt(map, beat), arcAt(map, beat));
  assert.equal(arcOf(map), arcOf(songMap(getSong('genesis'))));
});

test('the arc moves most where the song does: a drop carries it, a break holds it', () => {
  // Genesis: intro 0-16, build 16-32, drop 32-64, break 64-80, build 80-96, drop 96-128.
  const over = (a: number, b: number): number => arcAt(map, b) - arcAt(map, a);
  const intro = over(0, 16), build = over(16, 32), drop = over(32, 64), brk = over(64, 80), last = over(96, 128);
  assert.ok(intro < 0.05, `intro ${intro}`);
  assert.ok(brk < 0.05, `break ${brk}`);
  assert.ok(build > intro * 2 && build < drop, `build ${build}`);
  assert.ok(drop > 0.3 && last > 0.3, `drops ${drop} ${last}`);
  // The landing of a drop is a step, taken over its first two beats and not in one frame.
  const landing = over(32, 34), after = over(34, 36);
  assert.ok(landing > after * 3, `landing ${landing} against ${after}`);
  assert.ok(over(32, 32.25) < landing / 4, 'the step is not instant');
});

test('Genesis: no sun before the first drop, breaking the horizon as it lands, up by the end', () => {
  const st = { day: 0, up: 0, warm: 0 };
  const top = (beat: number): number => sunHeight(genesisState(arcAt(map, beat), st).up) + SUN_RADIUS;
  assert.ok(top(0) < 0, 'night at the first beat');
  assert.ok(top(31.9) < 0.12, `still down at the end of the build: ${top(31.9)}`);
  assert.ok(top(36) > 0.15, `breaking the horizon two bars into the drop: ${top(36)}`);
  assert.ok(top(64) > top(36) && top(80) - top(64) < 0.25, 'the break holds it');
  assert.ok(top(128) > 2.5, `up at the end: ${top(128)}`);
  // The horizon warms through the build, before the sun shows.
  assert.ok(genesisState(arcAt(map, 30), st).warm > genesisState(arcAt(map, 8), st).warm + 0.3);
  let prev = -1;
  for (let b = 0; b <= 128; b += 0.5) { const up = genesisState(arcAt(map, b), st).up; assert.ok(up >= prev); prev = up; }
});

test('every part of a scene has a switch, and the settings only ever take parts away', () => {
  const keys = Object.keys(newSwitches()) as SwitchKey[];
  assert.deepEqual(SWITCHES.map((s) => s.key).sort(), keys.slice().sort());
  for (const k of keys) {
    assert.equal(TIER_SWITCHES.high[k], true, k);
    // What Medium drops, Low drops too.
    if (!TIER_SWITCHES.medium[k]) assert.equal(TIER_SWITCHES.low[k], false, k);
  }
  assert.deepEqual(keys.filter((k) => !TIER_SWITCHES.medium[k]).sort(), ['front', 'mid', 'surface']);
  // Low keeps the place: its sky, its light, what is under the track, its arc. It drops everything that costs.
  const low = TIER_SWITCHES.low;
  assert.ok(low.sky && low.key && low.under && low.arc && low.far);
  assert.ok(!low.skyDetail && !low.solids && !low.mirror && !low.weather && !low.front && !low.mid && !low.veil);
  assert.equal(WEATHER_SHARE.low, 0);
  assert.ok(ARC_HELD > 0 && ARC_HELD < 1);
});

test('what stands in a scene is placed by number: the same every time, and spread out', () => {
  assert.equal(hash(12, 7), hash(12, 7));
  let sum = 0;
  const seen = new Set<number>();
  for (let i = -500; i < 500; i++) { const h = hash(i, 3); assert.ok(h >= 0 && h < 1); sum += h; seen.add(Math.floor(h * 10)); }
  assert.ok(Math.abs(sum / 1000 - 0.5) < 0.05);
  assert.equal(seen.size, 10);
});

test('the guard of the front layer: nothing that reaches into the lane is drawn', () => {
  assert.equal(clearOfLane(3, 1, -0.8, 9), 0);
  assert.equal(clearOfLane(-1.5, 1, -0.8, 9), 0, 'reaches up into the lane from below');
  assert.equal(clearOfLane(9.5, 1, -0.8, 9), 0, 'reaches down into the lane from above');
  assert.equal(clearOfLane(-2.5, 1, -0.8, 9), 1);
  assert.ok(clearOfLane(-2.0, 1, -0.8, 9) > 0 && clearOfLane(-2.0, 1, -0.8, 9) < 1);
  assert.equal(clearOfLane(11, 1, -0.8, 9), 1);
});

test('Genesis: the front layer stays out of the lane and off the player on every frame of the reference run', () => {
  const level = getLevel('genesis');
  const f = newSceneFrame();
  const out: number[] = [];
  let drawn = 0;
  for (const [w, h] of [[1366, 768], [844, 390], [390, 844], [2560, 1080]]) {
    f.width = w; f.height = h;
    f.scale = Math.min(h / 11.5, w / 15);
    const viewH = h / f.scale;
    f.restY = viewH / 2 - Math.min(viewH * 0.3, Math.max(2.6, viewH * 0.24));
    f.laneTop = 10; f.laneBottom = -0.8;
    for (let x = 0; x < level.endX; x += 0.37) {
      for (const rise of [0, 2.5, 6]) {
        f.camX = x + 4; f.camY = f.restY + rise; f.time = x * 0.13;
        f.playerX = x; f.playerY = 0.5 + rise;
        frontMotes(f, out);
        assert.ok(out.length <= FRONT_MOTES * 4);
        for (let i = 0; i < out.length; i += 4) {
          const [mx, my, r, a] = [out[i], out[i + 1], out[i + 2], out[i + 3]];
          if (a <= 0) continue;
          drawn++;
          assert.ok(my + r <= f.laneBottom + 1e-9 || my - r >= f.laneTop - 1e-9, `mote at y ${my} radius ${r} reaches the lane (${w}×${h}, x ${x})`);
          assert.ok(Math.hypot(mx - f.playerX, my - f.playerY) >= r + 0.8 - 1e-9, 'mote on the player');
        }
      }
    }
  }
  assert.ok(drawn > 1000, `the front layer draws something: ${drawn}`);
});

test('the front layer is switched off by its switch', () => {
  const f = newSceneFrame();
  f.width = 1366; f.height = 768; f.scale = 66; f.camY = 3; f.restY = 3;
  f.sw = { ...newSwitches(), front: false };
  assert.equal(frontMotes(f, []).length, 0);
});

test('a scene\'s shaders are built from the shared pieces and the scene\'s own', () => {
  const src = GENESIS.source;
  const sky = skyFs(src.sky, true), under = skyFs(src.under, true), solid = solidFs(src.material);
  for (const whole of [sky, under, solid, SOLID_VS]) assert.ok(whole.startsWith('#version 300 es'));
  assert.ok(/vec3 shade\(vec2 fc\)/.test(src.sky) && /vec3 shade\(vec2 fc\)/.test(src.under));
  for (const fn of ['vec4 front(', 'vec4 face(', 'vec4 mirror(']) assert.ok(src.material.includes(fn), fn);
  // Every uniform a scene's GLSL uses is one the shared part declares.
  for (const [body, whole] of [[src.sky, sky], [src.under, under], [src.material, solid]] as const) {
    for (const m of body.matchAll(/\bu_[a-z0-9]+/g)) assert.ok(new RegExp(`uniform [a-z0-9]+ ${m[0]}\\b`).test(whole), m[0]);
  }
  // No texture: nothing a WebGL 2 context without extensions lacks.
  assert.ok(!/texture\(|sampler/.test(sky + under + solid));
});

test('the plain form of a sky is a program of its own, and a smaller one', () => {
  const src = GENESIS.source;
  for (const body of [src.sky, src.under]) {
    assert.ok(skyFs(body, true).includes('#define FULL 1'));
    assert.ok(!skyFs(body, false).includes('#define FULL'));
    // What the plain form leaves out is fenced off, so that it is not compiled into it at all.
    assert.ok(/#ifn?def FULL/.test(body));
  }
  // The costly things belong to the whole form only: nothing calls them outside a FULL block.
  const outside = (body: string): string => body.replace(/#ifdef FULL[\s\S]*?(#else|#endif)/g, '$1');
  for (const body of [src.sky, src.under]) assert.ok(!/hash1|hash2|noise1|sqrt|exp\(|sin\(|pow\(/.test(outside(body).replace(/length\(/g, '')), 'plain form stays plain');
});
