import { AudioEngine, type Volumes } from './engine.ts';
import { scheduleCatchUp, scheduleSteps } from './music.ts';
import { getCompiled, type Song } from './song.ts';
import { makeGroup, Voices } from './synth.ts';

export interface RenderOptions {
  rate?: number;
  /** Song position to begin at, and how much of it to render, in seconds. Left out: the whole song and its tail. */
  from?: number;
  seconds?: number;
  /** Silence before the music begins. */
  lead?: number;
  loop?: boolean;
  /** Volume settings. Left out: the game's own defaults, so that levels measured here are levels a player gets. */
  volumes?: Volumes;
  /** Only these instruments (`Tone` numbers): for measuring the balance of a song. */
  solo?: readonly number[];
}

export interface Rendered {
  left: Float32Array;
  right: Float32Array;
  rate: number;
  /** Seconds of silence before the song position `from`. */
  lead: number;
  /** How many audio nodes were made and how long the scheduling took: the cost of the song to the main thread. */
  nodes: number;
  scheduleMs: number;
  renderMs: number;
}

const BLOCK = 128;

/**
 * Renders a song to memory through the game's own mixing graph, scheduling it as the game does: a window at a time.
 *
 * It is what the checks compare the game's live output against, and what the measurements of loudness and of the
 * work a song costs are made on. Scheduling a whole song at once would build a graph of tens of thousands of live
 * nodes and is neither what the game does nor something a browser survives.
 */
export async function renderSong(song: Song, opts: RenderOptions = {}): Promise<Rendered> {
  const rate = opts.rate ?? 44100;
  const c = getCompiled(song);
  const from = Math.max(0, opts.from ?? 0);
  const lead = opts.lead ?? 0;
  const whole = c.totalSteps * c.stepDur;
  const seconds = opts.seconds ?? Math.max(0.5, whole - from + 5.5);
  const frames = Math.ceil((seconds + lead) * rate);
  const ctx = new OfflineAudioContext(2, frames, rate);
  const a = AudioEngine.offline(ctx, opts.volumes ?? { master: 0.8, music: 0.8, sfx: 0.8, muted: false });
  a.delay.delayTime.setValueAtTime((60 / song.bpm) * 0.75, 0);
  const group = makeGroup(a, song.kit.level ?? 1);
  const voices = new Voices(a, group, song);
  voices.prepare();
  if (opts.solo) voices.solo = new Set(opts.solo);

  let nodes = 0;
  let scheduleMs = 0;
  const count = <T extends object>(owner: T, name: keyof T): (() => void) => {
    const real = owner[name] as unknown as (...args: unknown[]) => unknown;
    (owner as Record<string, unknown>)[name as string] = function (this: unknown, ...args: unknown[]) { nodes++; return real.apply(this, args); };
    return () => { (owner as Record<string, unknown>)[name as string] = real; };
  };
  const proto = BaseAudioContext.prototype;
  const undo = (['createGain', 'createOscillator', 'createBufferSource', 'createBiquadFilter'] as const).map((n) => count(proto, n));

  const t0 = lead - from;
  const loop = opts.loop ?? !!song.loop;
  let next = Math.ceil(from / c.stepDur - 1e-6);
  const WINDOW = 0.2;
  const fill = (now: number): void => {
    const t = performance.now();
    next = scheduleSteps(c, voices, t0, next, now, now + WINDOW + 0.02, loop);
    scheduleMs += performance.now() - t;
  };
  try {
    scheduleCatchUp(c, voices, loop ? next % c.totalSteps : next, Math.max(0, t0 + next * c.stepDur));
    fill(0);
    for (let f = Math.round((WINDOW * rate) / BLOCK) * BLOCK; f < frames; f += Math.round((WINDOW * rate) / BLOCK) * BLOCK) {
      const at = f / rate;
      void ctx.suspend(at).then(() => { fill(at); void ctx.resume(); });
    }
    const t = performance.now();
    const buf = await ctx.startRendering();
    return {
      left: buf.getChannelData(0), right: buf.getChannelData(1), rate, lead, nodes, scheduleMs,
      renderMs: performance.now() - t - scheduleMs,
    };
  } finally {
    for (const u of undo) u();
  }
}
