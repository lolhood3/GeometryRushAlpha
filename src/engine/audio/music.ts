import type { AudioEngine } from './engine.ts';
import { analyseSong, catchUpAt, eventsAt, getCompiled, newEventList, type Compiled, type Song } from './song.ts';
import { makeGroup, Voices, type Group } from './synth.ts';

export type { Song, SongSection, Kit, Patch, DrumKit } from './song.ts';
export { songBeats } from './song.ts';

export interface PlayOptions {
  /** Song position to start from, in seconds. */
  offset?: number;
  /** Seconds from now until that position is heard. */
  delay?: number;
  loop?: boolean;
  fadeIn?: number;
}

/**
 * How far ahead of the audio clock notes are scheduled, and how often the schedule is topped up. The page can stand
 * still for this long (a collected heap, a slow frame) without the music missing a note. 2.6 allowed 0.22 s; the
 * game re-starts the music at the simulation's position once it is 0.3 s behind, so nothing is ever dropped before
 * that happens.
 */
export const LOOKAHEAD = 0.32;
export const SCHEDULE_MS = 30;

/**
 * Plays every step of `c` whose time falls in `[from, to)` on the context's clock, where step 0 sounds at `t0`.
 * Returns the next step. One function for the game and for the renders the checks compare against, so the two
 * cannot schedule differently.
 */
export function scheduleSteps(c: Compiled, voices: Voices, t0: number, next: number, from: number, to: number, loop: boolean, list = newEventList()): number {
  for (;;) {
    const t = t0 + next * c.stepDur;
    if (t >= to) break;
    const idx = loop ? next % c.totalSteps : next;
    if (idx > c.totalSteps) break;
    // Never play notes whose time has already passed (after a stall).
    if (t >= from - 0.01) {
      eventsAt(c, idx, list);
      const at = Math.max(t, from);
      // A note that fails to schedule must not stall the sequencer on its step.
      for (let i = 0; i < list.n; i++) { try { voices.play(list.events[i], at); } catch { /* skip this note */ } }
    }
    next++;
  }
  return next;
}

/** What is already sounding when a song is entered at `step`: held notes and the chord under the bar. */
export function scheduleCatchUp(c: Compiled, voices: Voices, step: number, at: number, list = newEventList()): void {
  catchUpAt(c, step, list);
  for (let i = 0; i < list.n; i++) { try { voices.play(list.events[i], at); } catch { /* skip this note */ } }
}

/**
 * Sample-accurate step sequencer. Notes are scheduled on the audio clock a
 * short window ahead of time, so timing never depends on frame rate or timer
 * jitter, and the song position can be read back as the game's master clock.
 */
export class MusicPlayer {
  private readonly audio: AudioEngine;
  private cur: Compiled | null = null;
  private group: Group | null = null;
  private voices: Voices | null = null;
  private t0 = 0;
  private nextStep = 0;
  private loop = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly list = newEventList();
  /** Counted for the checks: how many times music was started, and how many steps were given up as too late. */
  /** Tones that are switched off (the listening room). Changing the set takes effect with the next notes scheduled. */
  muted: ReadonlySet<number> | null = null;
  starts = 0;
  skipped = 0;
  /** How long the scheduler was kept from running, the last time a step was given up (seconds), and when (`Date.now()`). */
  lastStall = 0;
  lastStallAt = 0;
  /**
   * How close the music has come to running dry since it was started: the least scheduled sound there was left
   * when the scheduler next ran (seconds; `LOOKAHEAD` less the scheduler's own interval when all is well, below
   * zero when notes were given up), and the longest the scheduler was kept waiting between two runs.
   */
  marginMin = LOOKAHEAD;
  waitMax = 0;
  private lastRun = 0;

  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  get playing(): boolean { return this.cur !== null; }
  get song(): Song | null { return this.cur ? this.cur.song : null; }
  /** The time on the audio clock at which position 0 of the song is, or would have been, played. */
  get origin(): number { return this.t0; }

  play(song: Song, opts: PlayOptions = {}): void {
    this.stop(0.03);
    const a = this.audio;
    if (!a.ctx) return;
    const ctx = a.ctx;
    const c = getCompiled(song);
    const offset = Math.max(0, opts.offset ?? 0);
    const delay = opts.delay ?? 0.06;
    const group = makeGroup(a, song.kit.level ?? 1);
    const voices = new Voices(a, group, song);
    voices.muted = this.muted;
    voices.prepare();
    // The clock is read once, after everything that takes time: this is the origin the game's clock uses too.
    const now = ctx.currentTime;
    this.cur = c;
    this.loop = opts.loop ?? !!song.loop;
    this.t0 = now + delay - offset;
    this.nextStep = Math.ceil(offset / c.stepDur - 1e-6);
    this.starts++;
    this.marginMin = LOOKAHEAD;
    this.waitMax = 0;
    this.lastRun = 0;

    if (opts.fadeIn) {
      group.out.gain.setValueAtTime(0.0001, now);
      group.out.gain.exponentialRampToValueAtTime(1, now + opts.fadeIn);
    }
    this.group = group;
    this.voices = voices;
    a.delay.delayTime.setValueAtTime((60 / song.bpm) * 0.75, now);
    a.unhush(now + delay);

    const step = this.loop ? this.nextStep % c.totalSteps : this.nextStep;
    scheduleCatchUp(c, voices, step, Math.max(now, this.t0 + this.nextStep * c.stepDur), this.list);
    this.schedule();
    this.timer = setInterval(() => this.schedule(), SCHEDULE_MS);
  }

  /** Stops the music over `fade` seconds. With `hush` its reverb and echo stop with it (a pause). */
  stop(fade = 0.08, hush = false): void {
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    const g = this.group;
    const ctx = this.audio.ctx;
    if (g && ctx) {
      const t = ctx.currentTime;
      for (const n of [g.out, g.rev, g.echo]) {
        n.gain.cancelScheduledValues(t);
        n.gain.setValueAtTime(n.gain.value, t);
        n.gain.linearRampToValueAtTime(0, t + fade);
      }
      setTimeout(() => { g.out.disconnect(); g.rev.disconnect(); g.echo.disconnect(); }, fade * 1000 + 700);
    }
    if (hush) this.audio.hush(Math.max(fade, 0.1));
    this.group = null;
    this.voices = null;
    this.cur = null;
  }

  /**
   * Position of the sound currently *leaving the speakers*, in seconds.
   * NaN when nothing is playing or the context is not running.
   */
  songTime(): number {
    const a = this.audio;
    if (!this.cur || !a.running) return NaN;
    return a.now - this.t0 - a.latency;
  }

  /** Beat-synchronous visual drivers for an arbitrary song position. */
  analyse(song: Song, time: number, out: { pulse: number; energy: number }): void {
    analyseSong(song, time, out);
  }

  private schedule(): void {
    const c = this.cur;
    const v = this.voices;
    const a = this.audio;
    if (!c || !v || !a.ctx || a.ctx.state !== 'running') return;
    const now = a.ctx.currentTime;
    // Steps that a stall has put behind the clock are not played late: the music stays where the clock says it is.
    const due = Math.floor((now - 0.01 - this.t0) / c.stepDur) + 1;
    // Bookkeeping for the checks: a handful of arithmetic per run, nothing kept.
    const wall = performance.now();
    if (this.lastRun > 0) {
      const waited = (wall - this.lastRun) / 1000;
      if (waited > this.waitMax) this.waitMax = waited;
      const margin = this.t0 + this.nextStep * c.stepDur - now;
      if (margin < this.marginMin && (this.loop || this.nextStep <= c.totalSteps)) this.marginMin = margin;
    }
    this.lastRun = wall;
    if (due > this.nextStep) { this.skipped += due - this.nextStep; this.lastStall = now - this.t0 - this.nextStep * c.stepDur + LOOKAHEAD; this.lastStallAt = Date.now(); }
    this.nextStep = scheduleSteps(c, v, this.t0, this.nextStep, now, now + LOOKAHEAD, this.loop, this.list);
    const idx = this.loop ? 0 : this.nextStep;
    if (idx > c.totalSteps && this.timer !== null) { clearInterval(this.timer); this.timer = null; }
  }
}
