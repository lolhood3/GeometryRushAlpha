import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDaily } from '../src/game/levels/daily.ts';
import { getLevel } from '../src/game/levels/index.ts';
import { REPLAYS } from '../src/game/levels/replays.ts';
import { runHash } from './support/runhash.ts';

/**
 * What the five tracks of 2.6 do, step for step, recorded on 2.6 before the interaction framework of 3.0 was
 * written (see tests/support/runhash.ts for what a hash covers). The framework adds to the simulation; it must not
 * change one bit of a track that uses none of it. These numbers change when a track is redesigned (milestone 5)
 * and for no other reason.
 */
const GOLDEN: Record<string, { replay: [number, string, number]; idle: [number, string]; held: [number, string, number] }> = {
  genesis: { replay: [14865, '2b654337', 140], idle: [738, '8b6f3c16'], held: [6112, '9f8a74a7', 103] },
  velocity: { replay: [15248, 'ad227676', 166], idle: [461, 'e8211e9a'], held: [1203, 'c8ddfbfc', 22] },
  overdrive: { replay: [16000, '57a2fbe9', 132], idle: [336, '043347e9'], held: [595, '28b15f47', 12] },
  quantum: { replay: [16674, '97c9a229', 135], idle: [223, '6b7c0cb6'], held: [471, '7ed840c8', 10] },
  apex: { replay: [18264, 'e3c2be4e', 157], idle: [196, '80c6a860'], held: [436, 'f1c5bfcd', 10] },
};

for (const [id, want] of Object.entries(GOLDEN)) {
  test(`${id} is simulated exactly as it was in 2.6`, () => {
    const level = getLevel(id);
    assert.equal(level.dynamic, false, 'a 2.6 track has nothing dynamic on it');

    const replay = runHash(level, REPLAYS[id]);
    assert.equal(replay.won, true);
    assert.deepEqual([replay.tick, replay.hash, replay.events], want.replay, 'the reference run');

    // Deaths are behaviour too: a run with no input, and one that holds the button throughout.
    const idle = runHash(level, []);
    assert.equal(idle.won, false);
    assert.deepEqual([idle.tick, idle.hash], want.idle, 'no input');
    const held = runHash(level, [1]);
    assert.deepEqual([held.tick, held.hash, held.events], want.held, 'button held');
  });
}

test('a daily remix is simulated exactly as it was in 2.6', () => {
  const d = buildDaily('2026-12-04') as unknown as { level: Parameters<typeof runHash>[0]; toggles?: number[]; replay?: number[] };
  const run = runHash(d.level, d.toggles ?? d.replay ?? []);
  assert.deepEqual([run.won, run.tick, run.hash, run.events], [true, 16674, 'f636dce7', 139]);
});
