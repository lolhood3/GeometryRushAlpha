import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glErrorName, LONG_FRAME_MS, RenderDiagnostics, STALL_MS } from '../src/engine/gfx/diagnostics.ts';
import { CONTEXT_ATTRIBUTES } from '../src/engine/gfx/renderer.ts';

test('context: the canvas is never asked to bypass the compositor', () => {
  // With `desynchronized` on, ChromeOS shows the buffer the game is still drawing into: the picture flickers.
  assert.equal(CONTEXT_ATTRIBUTES.desynchronized, false);
  // The frame is drawn straight to the canvas in one go and never read back.
  assert.equal(CONTEXT_ATTRIBUTES.preserveDrawingBuffer, false);
  assert.equal(CONTEXT_ATTRIBUTES.alpha, false);
  assert.equal(CONTEXT_ATTRIBUTES.antialias, false);
});

test('diagnostics: frames are counted, long ones and held-up ones apart', () => {
  const d = new RenderDiagnostics();
  for (let i = 0; i < 100; i++) d.frame(16.7);
  assert.equal(d.frames, 100);
  assert.equal(d.longFrames, 0);
  assert.equal(d.events.length, 0);
  d.frame(LONG_FRAME_MS);
  assert.equal(d.longFrames, 0, 'exactly at the limit is not long');
  d.frame(80);
  assert.equal(d.longFrames, 1);
  assert.equal(Math.round(d.worstMs), 80);
  d.frame(STALL_MS);
  assert.equal(d.stalls, 1);
  assert.equal(d.longFrames, 1, 'a held-up frame is not a slow one');
  assert.equal(Math.round(d.worstMs), 80, 'and is not the longest frame either');
});

test('diagnostics: a slow device cannot flood the log', () => {
  let clock = 0;
  const d = new RenderDiagnostics(() => clock);
  // A minute at 12 frames a second: every frame is long.
  for (let i = 0; i < 720; i++) { clock += 0.083; d.frame(83); }
  assert.equal(d.longFrames, 720);
  const lines = d.events.filter((e) => e.kind === 'long-frames');
  assert.equal(lines.length, 8, 'the log keeps the latest eight timing lines');
  // One line every five seconds, and between two lines every long frame is accounted for.
  assert.ok(Math.abs(lines[1].at - lines[0].at - 5) < 0.2, `${lines[0].at} then ${lines[1].at}`);
  assert.match(lines[1].detail, /^6[01] over 50 ms, the last 83 ms$/);
});

test('diagnostics: slow frames never push a fault out of the log', () => {
  let clock = 0;
  const d = new RenderDiagnostics(() => clock);
  clock = 2; d.note('context-lost', 'at 1366×768');
  clock = 4.5; d.note('context-restored', 'at 1366×768');
  // Ten minutes of a struggling device, with the page held up now and then.
  for (let i = 0; i < 6000; i++) { clock += 0.1; d.frame(i % 40 === 0 ? 250 : 100); }
  assert.equal(d.stalls, 150);
  assert.equal(d.longFrames, 5850);
  assert.deepEqual(d.events.slice(0, 2).map((e) => [e.at, e.kind]), [[2, 'context-lost'], [4.5, 'context-restored']]);
  assert.equal(d.events.length, 10);
  assert.match(d.events.at(-1)!.detail, /^\d+ over 50 ms, \d+ held up for 250 ms or more, the last \d+ ms$/);
});

test('diagnostics: a single hold-up is logged as one, with the time it happened', () => {
  let clock = 0;
  const d = new RenderDiagnostics(() => clock);
  for (let i = 0; i < 600; i++) { clock += 1 / 60; d.frame(16.7); }
  // The tab is hidden for a minute; the first frame back is a long one.
  clock += 60;
  d.frame(250);
  assert.equal(d.events.length, 1);
  assert.equal(d.events[0].kind, 'stall');
  assert.ok(Math.abs(d.events[0].at - 70) < 0.01, `logged at ${d.events[0].at}`);
  assert.equal(d.events[0].detail, '1 held up for 250 ms or more, the last 250 ms');
});

test('diagnostics: faults are counted by kind and the log keeps the latest', () => {
  const d = new RenderDiagnostics();
  d.note('context-lost', 'at 1366×768');
  d.note('context-restored', 'at 1366×768');
  d.note('gl-error', glErrorName(0x0502));
  for (let i = 0; i < 40; i++) d.note('resize', `${1000 + i}×600`);
  assert.equal(d.contextLost, 1);
  assert.equal(d.contextRestored, 1);
  assert.equal(d.glErrors, 1);
  assert.equal(d.resizes, 40);
  assert.equal(d.events.length, 24);
  assert.equal(d.events.at(-1)!.detail, '1039×600');
});

test('diagnostics: WebGL error codes are named', () => {
  assert.equal(glErrorName(0x0502), 'INVALID_OPERATION');
  assert.equal(glErrorName(0x0505), 'OUT_OF_MEMORY');
  assert.equal(glErrorName(0x0506), 'INVALID_FRAMEBUFFER_OPERATION');
  assert.equal(glErrorName(0x1234), '0x1234');
});

test('diagnostics: the report says what the graphics system gave', () => {
  const d = new RenderDiagnostics();
  d.gpu = {
    renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 600 (GLK 2), OpenGL ES 3.2)', vendor: 'Google Inc. (Intel)',
    version: 'WebGL 2.0 (OpenGL ES 3.0 Chromium)', shading: 'WebGL GLSL ES 3.00', maxTextureSize: 16384, maxViewport: [16384, 16384],
    attributes: { alpha: false, antialias: false, preserveDrawingBuffer: false, desynchronized: false, powerPreference: 'high-performance' },
  };
  for (let i = 0; i < 200; i++) d.frame(i % 50 === 0 ? 70 : 16.7);
  d.note('resize', '1366×768');
  const text = d.report(['Geometry Rush 0.0.0']).join('\n');
  assert.match(text, /^Geometry Rush 0\.0\.0\n/);
  assert.match(text, /Graphics: ANGLE \(Intel, Mesa Intel\(R\) UHD Graphics 600/);
  assert.match(text, /low latency no/);
  assert.match(text, /Frames: 200, over 50 ms: 4 \(2\.0%\), longest 70 ms, held up: 0/);
  assert.match(text, /Context lost: 0, restored: 0/);
  assert.match(text, /Canvas resized: 1/);
  assert.match(text, /WebGL errors: 0/);
  assert.match(text, /resize {2}1366×768/);
  // Without a context to describe, it still reports.
  assert.match(new RenderDiagnostics().report().join('\n'), /Graphics: not read/);
});
