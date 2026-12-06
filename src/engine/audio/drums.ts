import type { ClapSpec, DrumKit, HatSpec, KickSpec, SnareSpec, TomSpec } from './song.ts';

/**
 * The drums, worked out as samples.
 *
 * In 2.6 every drum hit was built from oscillators, noise and filters at the moment it was played: six audio nodes
 * for a kick, three for a hat, some of them sixteen times a bar. Here each drum of a song is computed once, as
 * plain numbers, and a hit is one node playing that buffer. It costs less on the audio thread, puts less work on
 * the main thread per step, and a drum sounds the same on every device because no browser's filter is involved.
 *
 * Everything is arithmetic on a fixed pseudo-random sequence: the same spec and sample rate give the same samples.
 */

const KICK: KickSpec = { from: 170, to: 46, sweep: 0.045, decay: 0.14, click: 0.25, drive: 0, level: 1 };
const SNARE: SnareSpec = { tone: 190, body: 0.5, noise: 0.6, decay: 0.07, bright: 0.5, level: 1 };
const HAT: HatSpec = { bright: 0.5, decay: 0.014, open: 0.075, metal: 0.35, level: 1 };
const CLAP: ClapSpec = { tone: 1300, decay: 0.07, level: 1 };
const TOM: TomSpec = { tone: 120, decay: 0.12, level: 1 };

export const DRUMS = ['kick', 'snare', 'clap', 'hat', 'open', 'rim', 'shaker', 'tom', 'crash'] as const;
export type DrumName = (typeof DRUMS)[number];

function noise(seed: number): () => number {
  let s = seed | 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 8) / 8388608 - 1; };
}

/** One-pole low-pass coefficient for a cutoff. */
const pole = (hz: number, rate: number): number => 1 - Math.exp((-2 * Math.PI * Math.min(hz, rate * 0.45)) / rate);

/** The last few milliseconds brought to nothing, so that a buffer never ends on a step. */
function close(d: Float32Array, rate: number): Float32Array {
  const n = Math.min(d.length, Math.round(rate * 0.004));
  for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  return d;
}

function kick(rate: number, spec: Partial<KickSpec> | undefined): Float32Array {
  const k = { ...KICK, ...spec };
  const d = new Float32Array(Math.round(rate * Math.min(0.7, k.decay * 5.5 + 0.02)));
  const rnd = noise(0x1b3);
  const lp = pole(2500, rate);
  const norm = k.drive > 0 ? Math.tanh(1 + 4 * k.drive) : 1;
  let phase = 0, low = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    phase += (2 * Math.PI * (k.to + (k.from - k.to) * Math.exp(-t / k.sweep))) / rate;
    let y = Math.sin(phase) * Math.exp(-t / k.decay) * Math.min(1, t / 0.0015);
    if (k.drive > 0) y = Math.tanh(y * (1 + 4 * k.drive)) / norm;
    // The click: a few milliseconds of the top of the noise.
    const x = rnd();
    low += lp * (x - low);
    d[i] = (y + (x - low) * k.click * 0.6 * Math.exp(-t / 0.004)) * k.level;
  }
  return close(d, rate);
}

function snare(rate: number, spec: Partial<SnareSpec> | undefined): Float32Array {
  const s = { ...SNARE, ...spec };
  const d = new Float32Array(Math.round(rate * Math.min(0.5, s.decay * 5 + 0.03)));
  const rnd = noise(0x5a17);
  const hp = pole(500 + 2600 * s.bright, rate), lp = pole(5000 + 7000 * s.bright, rate);
  let low = 0, top = 0, phase = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const x = rnd();
    low += hp * (x - low);
    top += lp * (x - low - top);
    phase += (2 * Math.PI * s.tone * (1 + 0.6 * Math.exp(-t / 0.012))) / rate;
    const body = (Math.sin(phase) + 0.45 * Math.sin(phase * 1.52)) * Math.exp(-t / 0.045) * s.body;
    d[i] = (body + top * 1.6 * s.noise * Math.exp(-t / s.decay)) * s.level * Math.min(1, t / 0.0006);
  }
  return close(d, rate);
}

function clap(rate: number, spec: Partial<ClapSpec> | undefined): Float32Array {
  const c = { ...CLAP, ...spec };
  const d = new Float32Array(Math.round(rate * Math.min(0.5, c.decay * 5 + 0.05)));
  const rnd = noise(0xc1a9);
  const hp = pole(c.tone * 0.55, rate), lp = pole(c.tone * 2.8, rate);
  let low = 0, top = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const x = rnd();
    low += hp * (x - low);
    top += lp * (x - low - top);
    // Three quick hands, then the room.
    let env = 0;
    for (let b = 0; b < 3; b++) { const u = t - b * 0.0105; if (u >= 0) env = Math.max(env, Math.exp(-u / 0.0045)); }
    if (t >= 0.03) env = Math.max(env, 0.8 * Math.exp(-(t - 0.03) / c.decay));
    d[i] = top * 2.2 * env * c.level;
  }
  return close(d, rate);
}

function hat(rate: number, spec: Partial<HatSpec> | undefined, open: boolean): Float32Array {
  const h = { ...HAT, ...spec };
  const tau = open ? h.open : h.decay;
  const d = new Float32Array(Math.round(rate * Math.min(0.6, tau * 5 + 0.01)));
  const rnd = noise(open ? 0x0be7 : 0x4a7);
  const hp = pole(5200 + 3600 * h.bright, rate);
  // Six square waves that share no harmonics: the ring of metal.
  const ratios = [2.0, 3.0, 4.16, 5.43, 6.79, 8.21];
  const ph = ratios.map(() => 0);
  let l1 = 0, l2 = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    let m = 0;
    for (let k = 0; k < ratios.length; k++) { ph[k] += (ratios[k] * 540) / rate; m += ph[k] % 1 < 0.5 ? 1 : -1; }
    const x = rnd() * (1 - h.metal) + (m / ratios.length) * h.metal * 1.6;
    l1 += hp * (x - l1);
    const a = x - l1;
    l2 += hp * (a - l2);
    d[i] = (a - l2) * 1.5 * Math.exp(-t / tau) * h.level * Math.min(1, t / 0.0004);
  }
  return close(d, rate);
}

function rim(rate: number): Float32Array {
  const d = new Float32Array(Math.round(rate * 0.07));
  const rnd = noise(0x71f);
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    d[i] = (Math.sin(2 * Math.PI * 1650 * t) * Math.exp(-t / 0.007) + 0.6 * Math.sin(2 * Math.PI * 470 * t) * Math.exp(-t / 0.011)
      + rnd() * 0.5 * Math.exp(-t / 0.0015)) * 0.3;
  }
  return close(d, rate);
}

function shaker(rate: number): Float32Array {
  const d = new Float32Array(Math.round(rate * 0.13));
  const rnd = noise(0x54a);
  const hp = pole(4800, rate);
  let low = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const x = rnd();
    low += hp * (x - low);
    d[i] = (x - low) * Math.min(1, t / 0.009) * Math.exp(-t / 0.028) * 0.2;
  }
  return close(d, rate);
}

function tom(rate: number, spec: Partial<TomSpec> | undefined): Float32Array {
  const s = { ...TOM, ...spec };
  const d = new Float32Array(Math.round(rate * Math.min(0.6, s.decay * 5 + 0.02)));
  const rnd = noise(0x70a);
  let phase = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    phase += (2 * Math.PI * s.tone * (1 + 0.7 * Math.exp(-t / 0.022))) / rate;
    d[i] = (Math.sin(phase) * Math.exp(-t / s.decay) * Math.min(1, t / 0.001) + rnd() * 0.25 * Math.exp(-t / 0.003)) * s.level;
  }
  return close(d, rate);
}

/** What lands on the first beat of a drop: a wash of noise closing down, over a falling sub. */
function crash(rate: number): Float32Array {
  const d = new Float32Array(Math.round(rate * 1.5));
  const rnd = noise(0xc7a5);
  let low = 0, phase = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    low += pole(400 + 8600 * Math.exp(-t / 0.42), rate) * (rnd() - low);
    phase += (2 * Math.PI * (32 + 78 * Math.exp(-t / 0.16))) / rate;
    d[i] = low * 0.55 * Math.exp(-t / 0.36) + Math.sin(phase) * 0.6 * Math.exp(-t / 0.2) * Math.min(1, t / 0.002);
  }
  return close(d, rate);
}

/** Peak of each drum when its spec gives no `level`. */
const PEAK: Record<DrumName, number> = { kick: 0.8, snare: 0.55, clap: 0.45, hat: 0.15, open: 0.15, rim: 0.3, shaker: 0.085, tom: 0.55, crash: 0.55 };

function shape(name: DrumName, kit: DrumKit, rate: number): Float32Array {
  switch (name) {
    case 'kick': return kick(rate, kit.kick);
    case 'snare': return snare(rate, kit.snare);
    case 'clap': return clap(rate, kit.clap);
    case 'hat': return hat(rate, kit.hat, false);
    case 'open': return hat(rate, kit.hat, true);
    case 'rim': return rim(rate);
    case 'shaker': return shaker(rate);
    case 'tom': return tom(rate, kit.tom);
    case 'crash': return crash(rate);
  }
}

/**
 * The samples of one drum of a kit at a sample rate. Whatever its shape, its loudest sample is the level its spec
 * asks for: a brighter hat or a harder kick changes the sound and not how loud it is.
 */
export function drumSamples(name: DrumName, kit: DrumKit, rate: number): Float32Array {
  const d = shape(name, kit, rate);
  const spec = name === 'kick' ? kit.kick : name === 'snare' ? kit.snare : name === 'clap' ? kit.clap : name === 'hat' || name === 'open' ? kit.hat : name === 'tom' ? kit.tom : undefined;
  const want = spec?.level ?? PEAK[name];
  let peak = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
  if (peak > 0) { const k = want / peak; for (let i = 0; i < d.length; i++) d[i] *= k; }
  return d;
}

/** What tells one kit's drum from another's: the part of the kit that drum is made from. */
export function drumKey(name: DrumName, kit: DrumKit): string {
  const part = name === 'kick' ? kit.kick : name === 'snare' ? kit.snare : name === 'clap' ? kit.clap : name === 'hat' || name === 'open' ? kit.hat : name === 'tom' ? kit.tom : undefined;
  return `${name}:${part ? JSON.stringify(part) : ''}`;
}
