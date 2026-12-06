import type { AudioEngine } from './engine.ts';
import { DRUMS, drumKey, drumSamples, type DrumName } from './drums.ts';
import { Tone, type NoteEvent, type Patch, type Song, type Wave } from './song.ts';

/**
 * Destination nodes for one playing piece of music.
 *
 *   drums ─────────────────────────────────────────────► out ─► (the engine's music bus)
 *   voices ─┬─────────────────► pump ─► tone ─► out
 *           └─► left / right ─►  (kick ducks)  (low-pass a section may sweep)
 *   sends ──► rev, echo ─► (the engine's reverb and delay)
 */
export interface Group {
  /** Everything ends up here; fading this silences the whole group. */
  out: GainNode;
  /** Tonal parts go through the sidechain pump first. */
  pump: GainNode;
  /** A low-pass over everything tonal. Open unless a section sweeps it. */
  tone: BiquadFilterNode;
  left: GainNode;
  right: GainNode;
  /** Drum hits played softly. */
  ghost: GainNode;
  rev: GainNode;
  echo: GainNode;
}

export function midiHz(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** What every song is turned down by on its way to the music bus: it puts the six at the loudness 2.6 had, which the sound effects were balanced against. */
const TRIM = 0.7;

export function makeGroup(a: AudioEngine, level = 1): Group {
  const ctx = a.ctx!;
  const out = ctx.createGain();
  const trim = ctx.createGain();
  trim.gain.value = TRIM * level;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 18000;
  tone.Q.value = 0.9;
  const pump = ctx.createGain();
  pump.connect(tone);
  tone.connect(out);
  // Two sides, each mostly its own: a voice sent to one is heard from there and a little from the other. Summed
  // to one loudspeaker (a phone) the two are simply added, so nothing is lost and nothing cancels.
  const merge = ctx.createChannelMerger(2);
  merge.connect(pump);
  const side = (near: number, far: number): GainNode => {
    const g = ctx.createGain();
    const cross = ctx.createGain();
    cross.gain.value = 0.32;
    g.connect(merge, 0, near);
    g.connect(cross);
    cross.connect(merge, 0, far);
    return g;
  };
  const left = side(0, 1), right = side(1, 0);
  const ghost = ctx.createGain();
  ghost.gain.value = 0.45;
  ghost.connect(out);
  const rev = ctx.createGain();
  const echo = ctx.createGain();
  rev.gain.value = 0.22;
  echo.gain.value = 0.2;
  out.connect(trim);
  trim.connect(a.musicIn);
  rev.gain.value *= TRIM * level;
  echo.gain.value *= TRIM * level;
  rev.connect(a.reverbIn);
  echo.connect(a.delayIn);
  return { out, pump, tone, left, right, ghost, rev, echo };
}

const buffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
const waves = new WeakMap<BaseAudioContext, WeakMap<object, PeriodicWave>>();

function drumBuffer(a: AudioEngine, name: DrumName, song: Song): AudioBuffer {
  const ctx = a.ctx!;
  let map = buffers.get(ctx);
  if (!map) { map = new Map(); buffers.set(ctx, map); }
  const key = drumKey(name, song.kit.drums);
  let buf = map.get(key);
  if (!buf) {
    const data = drumSamples(name, song.kit.drums, ctx.sampleRate);
    buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.getChannelData(0).set(data);
    map.set(key, buf);
  }
  return buf;
}

function setWave(ctx: BaseAudioContext, o: OscillatorNode, wave: Wave): void {
  if (typeof wave === 'string') { o.type = wave; return; }
  let map = waves.get(ctx);
  if (!map) { map = new WeakMap(); waves.set(ctx, map); }
  let w = map.get(wave);
  if (!w) {
    const imag = new Float32Array(wave.length + 1);
    for (let i = 0; i < wave.length; i++) imag[i + 1] = wave[i];
    w = ctx.createPeriodicWave(new Float32Array(wave.length + 1), imag);
    map.set(wave, w);
  }
  o.setPeriodicWave(w);
}

function noiseSrc(a: AudioEngine, t: number, dur: number): AudioBufferSourceNode {
  const src = a.ctx!.createBufferSource();
  src.buffer = a.noise;
  src.loop = true;
  // Where in the noise it starts depends on the song, not on the clock: the same riser every time.
  src.start(t, (dur * 7.13) % 1.5);
  src.stop(t + dur + 0.05);
  return src;
}

/** Turns the events of a song into sound on one group. Made when a song starts; it holds that song's drums. */
export class Voices {
  private readonly a: AudioEngine;
  private readonly g: Group;
  private readonly song: Song;
  private readonly drums: (AudioBuffer | null)[] = DRUMS.map(() => null);
  private readonly depth: number;
  /** For measuring one instrument at a time: when set, only these tones sound. The kick still ducks the rest. */
  solo: ReadonlySet<number> | null = null;
  /** These tones do not sound (the listening room's switches). A muted kick still ducks the rest, as a solo does. */
  muted: ReadonlySet<number> | null = null;

  constructor(a: AudioEngine, g: Group, song: Song) {
    this.a = a;
    this.g = g;
    this.song = song;
    this.depth = song.kit.pump ?? 0.58;
  }

  /** The buffers this song's drums need, made now and not at the first hit. */
  prepare(): void {
    for (let i = 0; i < DRUMS.length; i++) this.drum(i);
  }

  private drum(i: number): AudioBuffer {
    return this.drums[i] ?? (this.drums[i] = drumBuffer(this.a, DRUMS[i], this.song));
  }

  /** Plays one event at `t` seconds on the context's clock. */
  play(e: NoteEvent, t: number): void {
    const kit = this.song.kit;
    t += e.late;
    const solo = this.solo;
    const muted = this.muted;
    const silent = (solo !== null && !solo.has(e.tone)) || (muted !== null && muted.has(e.tone));
    if (silent && e.tone !== Tone.Kick && e.tone !== Tone.Sweep) return;
    switch (e.tone) {
      case Tone.Kick: {
        if (!silent) this.hit(0, t, e.vel, false);
        // Sidechain: duck the tonal bus and let it swell back.
        const p = this.g.pump.gain;
        p.cancelScheduledValues(t);
        p.setValueAtTime(1 - this.depth * e.vel, t);
        p.linearRampToValueAtTime(1, t + 0.24);
        break;
      }
      case Tone.Snare: this.hit(1, t, e.vel, true); break;
      case Tone.Clap: this.hit(2, t, e.vel, true); break;
      case Tone.Hat: this.hit(3, t, e.vel, false); break;
      case Tone.Open: this.hit(4, t, e.vel, false); break;
      case Tone.Rim: this.hit(5, t, e.vel, true); break;
      case Tone.Shaker: this.hit(6, t, e.vel, false); break;
      case Tone.Tom: this.hit(7, t, e.vel, true, e.x); break;
      case Tone.Crash: this.hit(8, t, e.vel, true); break;
      case Tone.Riser: this.sweepNoise(t, e.dur, 300, 7000, 0.0001, 0.2); break;
      case Tone.Down: this.sweepNoise(t, e.dur, 6000, 250, 0.16, 0.0001); break;
      case Tone.Bass: this.note(kit.bass, e.midi, t, e.dur, e.vel, 0); break;
      case Tone.Arp: this.note(kit.arp, e.midi, t, e.dur, e.vel, e.x); break;
      case Tone.Lead: this.note(kit.lead, e.midi, t, e.dur, e.vel, 0); break;
      case Tone.Counter: if (kit.counter) this.note(kit.counter, e.midi, t, e.dur, e.vel, 1); break;
      case Tone.Pad: this.chord(kit.pad, e, t, e.dur, e.vel, true); break;
      case Tone.Stab: if (kit.stab) this.chord(kit.stab, e, t, e.dur, e.vel, false); break;
      case Tone.Sweep: {
        const f = this.g.tone.frequency;
        if (e.dur <= 0) { f.cancelScheduledValues(t); f.setValueAtTime(e.x, t); } else f.linearRampToValueAtTime(e.x, t + e.dur);
        break;
      }
      case Tone.End: {
        // Final hit: crash and the tonic chord ringing out.
        this.hit(8, t, 1, true);
        this.hit(0, t, 1, false);
        const pad = kit.pad;
        const root = e.midi;
        const sc = this.song.scale;
        e.n = 4;
        e.notes[0] = root; e.notes[1] = root + sc[2 % sc.length]; e.notes[2] = root + sc[4 % sc.length]; e.notes[3] = root + 12;
        this.chord(pad, e, t, e.dur, e.vel, true);
        break;
      }
    }
  }

  /** One drum hit: one node. Soft hits share a quieter bus; any other strength gets a gain of its own. */
  private hit(i: number, t: number, vel: number, rev: boolean, rate = 1): void {
    const ctx = this.a.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.drum(i);
    if (rate !== 1) src.playbackRate.value = rate;
    let tail: AudioNode = src;
    if (vel >= 0.999) src.connect(this.g.out);
    else if (Math.abs(vel - 0.45) < 0.001) src.connect(this.g.ghost);
    else {
      const g = ctx.createGain();
      g.gain.value = vel;
      src.connect(g).connect(this.g.out);
      tail = g;
    }
    if (rev) tail.connect(this.g.rev);
    src.start(t);
  }

  private sweepNoise(t: number, dur: number, f0: number, f1: number, g0: number, g1: number): void {
    const ctx = this.a.ctx!;
    const n = noiseSrc(this.a, t, dur);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(g0, t);
    amp.gain.exponentialRampToValueAtTime(g1, t + dur);
    amp.gain.linearRampToValueAtTime(0.0001, t + dur + 0.02);
    n.connect(f).connect(amp).connect(this.g.out);
    amp.connect(this.g.rev);
  }

  private shape(p: Patch, t: number, dur: number, vel: number): { amp: GainNode; input: AudioNode; end: number } {
    const ctx = this.a.ctx!;
    const amp = ctx.createGain();
    const peak = p.gain * vel;
    const attack = p.attack ?? 0.005;
    const release = p.release ?? 0.06;
    let end: number;
    amp.gain.setValueAtTime(0.0001, t);
    if (p.length) {
      // Plucked: up at once and away, whatever the written length.
      amp.gain.exponentialRampToValueAtTime(peak, t + attack);
      amp.gain.exponentialRampToValueAtTime(0.0008, t + p.length);
      end = t + p.length;
    } else {
      const hold = Math.max(attack + 0.004, dur);
      amp.gain.linearRampToValueAtTime(peak, t + Math.min(attack, hold * 0.5));
      amp.gain.setValueAtTime(peak, t + hold);
      amp.gain.exponentialRampToValueAtTime(0.0008, t + hold + release);
      end = t + hold + release;
    }
    let input: AudioNode = amp;
    if (p.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = p.q ?? 1;
      f.frequency.setValueAtTime(p.cutoff, t);
      if (p.floor && p.floor !== p.cutoff) f.frequency.exponentialRampToValueAtTime(p.floor, t + Math.max(0.02, Math.min(p.fall ?? 0.2, end - t)));
      f.connect(amp);
      input = f;
    }
    return { amp, input, end: end + 0.03 };
  }

  private send(p: Patch, amp: GainNode, side: number): void {
    const g = this.g;
    amp.connect(p.dry ? g.tone : p.spread ? (side ? g.right : g.left) : g.pump);
    if (p.echo) amp.connect(g.echo);
    if (p.rev) amp.connect(g.rev);
  }

  private note(p: Patch, midi: number, t: number, dur: number, vel: number, side: number): void {
    const ctx = this.a.ctx!;
    const { amp, input, end } = this.shape(p, t, dur, vel);
    const hz = midiHz(midi);
    const count = p.detune ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const o = ctx.createOscillator();
      setWave(ctx, o, p.wave);
      o.frequency.value = hz;
      if (p.detune) o.detune.value = i ? p.detune / 2 : -p.detune / 2;
      o.connect(input);
      o.start(t);
      o.stop(end);
    }
    this.send(p, amp, side);
  }

  /** A chord: one oscillator a note. Held chords are spread over the two sides, short ones stay in the middle. */
  private chord(p: Patch, e: NoteEvent, t: number, dur: number, vel: number, wide: boolean): void {
    const ctx = this.a.ctx!;
    const sides = wide ? 2 : 1;
    for (let s = 0; s < sides; s++) {
      const { amp, input, end } = this.shape(p, t, dur, vel);
      for (let i = s; i < e.n; i += sides) {
        const o = ctx.createOscillator();
        setWave(ctx, o, p.wave);
        o.frequency.value = midiHz(e.notes[i]);
        o.detune.value = (p.detune ?? 0) * (i % 2 ? 0.5 : -0.5);
        o.connect(input);
        o.start(t);
        o.stop(end);
      }
      if (wide) { amp.connect(s ? this.g.right : this.g.left); if (p.rev) amp.connect(this.g.rev); if (p.echo) amp.connect(this.g.echo); } else this.send(p, amp, 0);
    }
  }
}
