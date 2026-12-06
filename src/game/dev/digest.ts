import type { Level } from '../sim/level.ts';
import { Sim } from '../sim/sim.ts';

/**
 * A run folded into two numbers, for answering one question: did this device, this attempt, this replay go exactly
 * the way that one did?
 *
 * `state` takes the exact bits of everything a run is decided by, at every step: where both bodies are and how fast
 * they move, their vehicle, gravity and size, what they stand on, the zone they are in, the step each channel
 * fired at, and the counts the result screen is made from (jumps, actions on the beat, streak). `events` takes every event in the order the simulation reported it, with the step it came at.
 *
 * The angle a body is drawn at is left out on purpose. It is the one thing in the simulation that goes through
 * `Math.atan2`, which browsers are free to round differently; nothing is decided by it, and a digest that included it
 * could differ between two devices whose runs were the same.
 */
export class Digester {
  private h = 0x811c9dc5 | 0;
  private e = 0x811c9dc5 | 0;
  /** Events seen so far. */
  count = 0;
  private readonly f64 = new Float64Array(1);
  private readonly u32 = new Uint32Array(this.f64.buffer);

  private mix(v: number): void {
    this.f64[0] = v;
    this.h = Math.imul(this.h ^ this.u32[0], 0x01000193);
    this.h = Math.imul(this.h ^ this.u32[1], 0x01000193);
  }

  private mixEvent(v: number): void {
    this.f64[0] = v;
    this.e = Math.imul(this.e ^ this.u32[0], 0x01000193);
    this.e = Math.imul(this.e ^ this.u32[1], 0x01000193);
  }

  /** Takes in the simulation as it stands after a step, and the events of that step (which it leaves in place). */
  step(s: Sim): void {
    this.mix(s.x); this.mix(s.y); this.mix(s.vy); this.mix(s.ty); this.mix(s.tvy);
    this.mix(s.mode + (s.grav > 0 ? 0 : 4) + (s.grounded ? 8 : 0) + (s.mini ? 16 : 0) + (s.dual ? 32 : 0) + (s.tgrounded ? 64 : 0) +
      (s.tgrav > 0 ? 0 : 128) + (s.dead ? 256 : 0) + (s.won ? 512 : 0) + s.shards * 1024);
    this.mix(s.speed);
    this.mix(s.jumps * 4096 + s.orbs * 64 + s.pads); this.mix(s.actions * 65536 + s.synced); this.mix(s.streak * 65536 + s.bestStreak);
    this.mix((s.ride + 1) * 65536 + (s.zone + 1));
    this.mix((s.tride + 1) * 65536 + (s.tzone + 1));
    for (let i = 0; i < s.fired.length; i++) this.mix(s.fired[i]);
    for (const ev of s.events) {
      this.mixEvent(s.tick); this.mixEvent(ev.type * 4096 + ev.a * 64 + ev.b + (ev.twin ? 0.5 : 0)); this.mixEvent(ev.x); this.mixEvent(ev.y); this.mixEvent(ev.off);
      this.count++;
    }
  }

  get state(): string { return (this.h >>> 0).toString(16).padStart(8, '0'); }
  get events(): string { return (this.e >>> 0).toString(16).padStart(8, '0'); }
}

export interface RunDigest {
  won: boolean;
  /** The step the run ended at. */
  tick: number;
  state: string;
  events: string;
  /** How many events the run reported. */
  count: number;
}

/**
 * Plays `toggles` (the steps at which the input changes, starting released) and returns the digest of the run.
 * Given a simulation, it is reset and used: that is how one attempt after another is compared.
 */
export function runDigest(level: Level, toggles: readonly number[], sim: Sim = new Sim(level)): RunDigest {
  sim.reset();
  sim.emit = true;
  sim.events.length = 0;
  const d = new Digester();
  let i = 0, held = false;
  const limit = Math.ceil((level.endBeat + 8) / sim.dB);
  while (!sim.dead && !sim.won && sim.tick < limit) {
    while (i < toggles.length && toggles[i] <= sim.tick) { held = !held; i++; }
    sim.setInput(held);
    sim.step();
    d.step(sim);
    sim.events.length = 0;
  }
  return { won: sim.won, tick: sim.tick, state: d.state, events: d.events, count: d.count };
}

/** One line per run, for comparing by eye or by `===`. */
export const digestLine = (d: RunDigest): string => `${d.won ? 'won' : 'lost'} ${d.tick} ${d.state} ${d.events} ${d.count}`;
