import type { Level } from '../../src/game/sim/level.ts';
import { Sim } from '../../src/game/sim/sim.ts';
import { Ev } from '../../src/game/sim/constants.ts';

/** The last kind of event that existed in 2.6. */
const LAST_2_6 = Ev.Speed;

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/**
 * Plays a list of input toggles and folds everything the simulation did into one number: the exact bits of the
 * position, speed and rotation of both bodies at every step, the flags, and every event. Two runs with the same
 * hash went the same way step for step.
 *
 * Only the kinds of event the game had in 2.6 go into the hash and into `events`. The kinds 3.0 adds (a channel
 * fired, a piece broke, a zone entered, a surface struck) report things that happened and change nothing, and are
 * counted in `extra`; the hash of a 2.6 track is therefore the same number it was in 2.6.
 */
export function runHash(level: Level, toggles: readonly number[]): { won: boolean; tick: number; hash: string; events: number; extra: number } {
  const s = new Sim(level);
  s.emit = true;
  let h = 0x811c9dc5 | 0;
  const mix = (v: number): void => { f64[0] = v; h = Math.imul(h ^ u32[0], 0x01000193); h = Math.imul(h ^ u32[1], 0x01000193); };
  let i = 0, held = false, events = 0, extra = 0;
  const limit = Math.ceil((level.endBeat + 8) / s.dB);
  while (!s.dead && !s.won && s.tick < limit) {
    while (i < toggles.length && toggles[i] <= s.tick) { held = !held; i++; }
    s.setInput(held);
    s.step();
    mix(s.x); mix(s.y); mix(s.vy); mix(s.rot); mix(s.ty); mix(s.tvy); mix(s.trot);
    mix(s.mode + s.grav * 8 + (s.grounded ? 16 : 0) + (s.mini ? 32 : 0) + (s.dual ? 64 : 0) + (s.tgrounded ? 128 : 0) + s.shards * 256);
    for (const e of s.events) {
      if (e.type > LAST_2_6) { extra++; continue; }
      mix(e.type * 4096 + e.a * 64 + e.b); mix(e.x); mix(e.y); mix(e.off); events++;
    }
    s.events.length = 0;
  }
  return { won: s.won, tick: s.tick, hash: (h >>> 0).toString(16).padStart(8, '0'), events, extra };
}
