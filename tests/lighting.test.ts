import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIT_FS, MAX_LIGHTS, SHAPE_FS, SHAPE_VS } from '../src/engine/gfx/shaders.ts';

test('the ordinary shape shader carries no lighting', () => {
  // Measured in 3.0 M1: with lighting in this shader every pixel of every shape paid for it, lit or not
  // (a sixth more time per frame on the software renderer with all lights off). It lives in the lit program only.
  for (const name of ['u_light', 'u_lcol', 'u_nl', 'u_env', 'dFdx', 'MAX_LIGHTS']) {
    assert.ok(!SHAPE_FS.includes(name), `${name} is in the ordinary shader`);
  }
});

test('the lit shader loops over a small, fixed number of lights', () => {
  assert.ok(MAX_LIGHTS >= 4 && MAX_LIGHTS <= 8);
  assert.ok(LIT_FS.includes(`#define MAX_LIGHTS ${MAX_LIGHTS}`));
  assert.equal(LIT_FS.match(/for \(int i = 0; i < MAX_LIGHTS; i\+\+\)/g)?.length, 2);
  assert.equal(LIT_FS.match(/if \(i >= u_nl\) break;/g)?.length, 2);
});

test('both shape shaders end with the same stroke and glow, and read what the vertex shader writes', () => {
  const tail = (src: string) => src.slice(src.indexOf('float band = stroke'), src.lastIndexOf('  o = vec4('));
  assert.ok(tail(SHAPE_FS).length > 200);
  assert.equal(tail(SHAPE_FS), tail(LIT_FS));
  for (const fs of [SHAPE_FS, LIT_FS]) {
    for (const m of fs.matchAll(/^(?:flat )?in (\w+) (\w+);/gm)) {
      assert.ok(new RegExp(`out ${m[1]} ${m[2]};`).test(SHAPE_VS), `${m[2]} is not written by the vertex shader`);
    }
  }
});
