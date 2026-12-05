import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Lit, Renderer, Shape } from '../src/engine/gfx/renderer.ts';
import { LIT_FS, MAX_LIGHTS } from '../src/engine/gfx/shaders.ts';

/**
 * A WebGL context that draws nothing and writes down what it was asked: enough to check the order shapes are drawn
 * in, which program draws them and what each draw was given, without a browser.
 */
interface Draw { lit: boolean; first: number; count: number; lights: number; shapes: number[] }
function fake() {
  const draws: Draw[] = [];
  const uploads: number[] = [];
  const sources = new Map<object, string>();
  let program: { lit: boolean } = { lit: false };
  let pointer = 0;
  let data = new Float32Array(0);
  let lights = 0;
  const own: Record<string, unknown> = {
    createProgram: () => ({ lit: false }),
    createShader: () => ({}),
    shaderSource: (sh: object, src: string) => { sources.set(sh, src); },
    attachShader: (p: { lit: boolean }, sh: object) => { if (sources.get(sh) === LIT_FS) p.lit = true; },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (p: object, name: string) => ({ p, name }),
    getExtension: () => null,
    getParameter: () => null,
    getContextAttributes: () => ({}),
    useProgram: (p: { lit: boolean }) => { program = p; },
    // Attribute 1 of the shape program is the first per-instance one (stride 48); the ribbon has its own.
    vertexAttribPointer: (i: number, _s: number, _t: number, _n: boolean, stride: number, offset: number) => { if (i === 1 && stride === 48) pointer = offset / 48; },
    bufferSubData: (_t: number, _o: number, src: Float32Array, _so: number, len: number) => {
      // The ribbon uploads through the same call; only the instance buffer is 12 floats an instance.
      data = src.slice(0, len); uploads.push(len / 12);
    },
    uniform1i: (loc: { name: string }, v: number) => { if (loc.name === 'u_nl') lights = v; },
    drawArraysInstanced: (_m: number, _f: number, _c: number, n: number) => {
      const shapes: number[] = [];
      for (let i = 0; i < n; i++) shapes.push(data[(pointer + i) * 12 + 5]);
      draws.push({ lit: program.lit, first: pointer, count: n, lights: program.lit ? lights : 0, shapes });
    },
  };
  let constant = 1;
  const gl = new Proxy(own, {
    get(t, name: string) {
      if (!(name in t)) t[name] = /^[A-Z0-9_]+$/.test(name) ? constant++ : () => undefined;
      return t[name];
    },
  });
  const canvas = { width: 1, height: 1, getContext: () => gl, addEventListener: () => undefined };
  const r = new Renderer(canvas as unknown as HTMLCanvasElement);
  r.resize(800, 400, 1);
  return { r, draws, uploads };
}
const put = (r: Renderer, shape: number, x = 0) => r.shape(shape, x, 0, 1, 1, 0, 0xffffffff, 0xffffffff);

test('shapes are drawn in the order they are queued, one draw call for every run of one material', () => {
  const { r, draws, uploads } = fake();
  r.begin();
  put(r, Shape.Tri); put(r, Shape.Block + Lit); put(r, Shape.Circle); put(r, Shape.Floor); put(r, Shape.Box + Lit); put(r, Shape.Saw); put(r, Shape.Saw);
  r.end();
  assert.deepEqual(draws.map((d) => [d.lit, d.first, d.count]), [[false, 0, 1], [true, 1, 1], [false, 2, 1], [true, 3, 2], [false, 5, 2]]);
  assert.deepEqual(draws.flatMap((d) => d.shapes), [Shape.Tri, Shape.Block + Lit, Shape.Circle, Shape.Floor, Shape.Box + Lit, Shape.Saw, Shape.Saw]);
  assert.deepEqual(uploads, [7], 'one upload for the whole batch');
  assert.equal(r.lastRuns, 5);
  assert.equal(r.lastLit, 3);
  assert.equal(r.lastInstances, 7);
});

test('the next batch starts at the start of the buffer again', () => {
  const { r, draws } = fake();
  r.begin();
  put(r, Shape.Tri); put(r, Shape.Floor);
  r.flush();
  put(r, Shape.Circle); put(r, Shape.Circle);
  r.end();
  assert.deepEqual(draws.map((d) => [d.lit, d.first, d.count]), [[false, 0, 1], [true, 1, 1], [false, 0, 2]]);
  assert.deepEqual(draws[2].shapes, [Shape.Circle, Shape.Circle]);
});

test('without lighting a lit shape is an ordinary one and the frame is one draw call', () => {
  const { r, draws } = fake();
  r.lighting = false; r.floorGrid = false;
  r.begin();
  put(r, Shape.Floor); put(r, Shape.Tri); put(r, Shape.Block + Lit); put(r, Shape.Box + Lit); put(r, Shape.Saw);
  r.end();
  assert.equal(draws.length, 1);
  assert.equal(draws[0].lit, false);
  assert.deepEqual(draws[0].shapes, [Shape.Box, Shape.Tri, Shape.Block, Shape.Box, Shape.Saw]);
  assert.equal(r.lastLit, 0);
});

test('with the grid on and lights off only the floor is lit, by no lights', () => {
  const { r, draws } = fake();
  r.lighting = false; r.floorGrid = true;
  r.begin();
  r.light(0, 0, 5, 1, [1, 1, 1], 1);
  put(r, Shape.Floor); put(r, Shape.Block + Lit); put(r, Shape.Tri);
  r.end();
  assert.deepEqual(draws.map((d) => [d.lit, d.count, d.lights]), [[true, 1, 0], [false, 2, 0]]);
  assert.equal(r.lightCount, 0);
});

test('a frame keeps the most important lights and every lit draw gets all of them', () => {
  const { r, draws } = fake();
  r.begin();
  for (let i = 0; i < MAX_LIGHTS + 3; i++) r.light(i, 0, 3, 1, [1, 1, 1], 1, i);
  put(r, Shape.Floor); put(r, Shape.Tri); put(r, Shape.Block + Lit);
  r.flush();
  put(r, Shape.Block + Lit);
  r.end();
  assert.equal(r.lightCount, MAX_LIGHTS);
  assert.deepEqual(draws.filter((d) => d.lit).map((d) => d.lights), [MAX_LIGHTS, MAX_LIGHTS, MAX_LIGHTS]);
  assert.equal(r.lateLights, 0);
  // The three least important gave way.
  const kept = Array.from((r as unknown as { lightRank: Float64Array }).lightRank).sort((a, b) => a - b);
  assert.deepEqual(kept, Array.from({ length: MAX_LIGHTS }, (_, i) => i + 3));
});

test('a light added after something lit was drawn is counted as late', () => {
  const { r } = fake();
  r.begin();
  r.light(0, 0, 3, 1, [1, 1, 1], 1);
  put(r, Shape.Floor);
  r.flush();
  r.light(1, 0, 3, 1, [1, 1, 1], 1);
  put(r, Shape.Block + Lit);
  r.end();
  assert.equal(r.lateLights, 1);
  r.begin();
  r.light(0, 0, 3, 1, [1, 1, 1], 1);
  put(r, Shape.Tri);
  r.flush();
  r.light(1, 0, 3, 1, [1, 1, 1], 1);
  put(r, Shape.Floor);
  r.end();
  assert.equal(r.lateLights, 0, 'nothing lit had been drawn yet');
});

test('more changes of material than a batch holds are still drawn, in order', () => {
  const { r, draws } = fake();
  r.begin();
  const want: number[] = [];
  for (let i = 0; i < 150; i++) { const s = i % 2 ? Shape.Block + Lit : Shape.Tri; want.push(s); put(r, s, i); }
  r.end();
  assert.deepEqual(draws.flatMap((d) => d.shapes), want);
  assert.equal(draws.length, 150);
  assert.ok(draws.every((d, i) => d.lit === (i % 2 === 1)));
});
