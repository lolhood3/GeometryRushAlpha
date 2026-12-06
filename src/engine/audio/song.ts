/**
 * A song as data, and what it plays at each sixteenth note.
 *
 * Nothing in this file touches the sound card: it turns a song into a list of events per step (`eventsAt`), and the
 * synthesiser turns events into sound. The same song and step always give the same events, so the music can be
 * started anywhere (a resume, a checkpoint, a part of the track) and be exactly what it would have been.
 *
 * Pattern notation, sixteen characters to the bar, spaces ignored, repeated for the length of the section:
 *   kick    `x` hit, `o` soft hit, `.` rest
 *   snare   `x` hit, `o` ghost note
 *   hat     `x` closed, `o` soft, `X` open
 *   perc    `c` clap, `r` rim, `s` shaker, `t` `m` `l` high, middle and low tom
 *   notes   `0-9 a-e` scale degree, `-` hold the note, `.` rest
 *   stab    `x` the bar's chord, short
 * Bass and arp degrees are counted from the bar's chord, lead and counter degrees from the key.
 */

export type Wave = OscillatorType | readonly number[];

/** One oscillator voice: what a note of this instrument is made of. */
export interface Patch {
  /** A built-in shape, or the strengths of the harmonics of a shape of its own. */
  wave: Wave;
  /** Octaves above the song's root note. */
  octave: number;
  gain: number;
  /** Cents between two oscillators; left out, the voice has one. */
  detune?: number;
  /** Low-pass filter at the start of the note, in Hz. Left out, the voice is not filtered. */
  cutoff?: number;
  /** Where the filter falls to, and in how many seconds. */
  floor?: number;
  fall?: number;
  q?: number;
  attack?: number;
  release?: number;
  /** A plucked voice: every note dies away over this many seconds, however long it is written. */
  length?: number;
  echo?: boolean;
  rev?: boolean;
  /** Notes go left and right in turn. */
  spread?: boolean;
  /** Not ducked by the kick. */
  dry?: boolean;
}

export interface KickSpec { from: number; to: number; sweep: number; decay: number; click: number; drive: number; level: number }
export interface SnareSpec { tone: number; body: number; noise: number; decay: number; bright: number; level: number }
export interface HatSpec { bright: number; decay: number; open: number; metal: number; level: number }
export interface ClapSpec { tone: number; decay: number; level: number }
export interface TomSpec { tone: number; decay: number; level: number }

/** The drums of a song. Whatever is left out is the plain kit. */
export interface DrumKit {
  kick?: Partial<KickSpec>;
  snare?: Partial<SnareSpec>;
  hat?: Partial<HatSpec>;
  clap?: Partial<ClapSpec>;
  tom?: Partial<TomSpec>;
}

export interface Kit {
  drums: DrumKit;
  bass: Patch;
  arp: Patch;
  lead: Patch;
  pad: Patch;
  stab?: Patch;
  counter?: Patch;
  /** How far the kick ducks everything tonal, 0..1. */
  pump?: number;
  /** The whole song louder or quieter: what sets the six level with one another. */
  level?: number;
}

export type Fill = boolean | 'roll' | 'build' | 'toms';

export interface SongSection {
  name: string;
  bars: number;
  /** Scale degree of the chord root for each bar (cycled). */
  chords: number[];
  kick?: string;
  snare?: string;
  hat?: string;
  perc?: string;
  bass?: string;
  arp?: string;
  lead?: string;
  counter?: string;
  stab?: string;
  /** Level of the sustained chord under the section; left out, there is none. */
  pad?: number;
  /** 0..1 – how intense the visuals should be. */
  energy: number;
  /** Noise riser covering this many bars at the end of the section. */
  riser?: number;
  /** Crash + sub drop on the first beat. */
  impact?: boolean;
  /** What the drums do on the way out: a snare roll through the last bar, a build over the last two, or toms. */
  fill?: Fill;
  /** This many sixteenths at the end in which everything stops except the fill and the riser: the breath before a drop. */
  cut?: number;
  /** Noise falling away over the first bar: the way down into a quieter part. */
  down?: boolean;
  /** A low-pass over everything tonal, opening or closing across the section: Hz at its start and at its end. */
  sweep?: [number, number];
  /** Semitones the whole section is moved by. */
  transpose?: number;
  /** Scale steps of the chord's notes above its root, for the pad and the stabs. */
  voicing?: number[];
}

export interface Song {
  id: string;
  bpm: number;
  /** MIDI note of the tonic in the bass register. */
  root: number;
  scale: number[];
  kit: Kit;
  sections: SongSection[];
  loop?: boolean;
  /** How late the off sixteenths of hats, shakers and arps are played, as a share of a sixteenth (0 to 0.4). */
  swing?: number;
  voicing?: number[];
}

/** What can sound. Drums first, then effects, then the voices that have a pitch. */
export const Tone = {
  Kick: 0, Snare: 1, Clap: 2, Hat: 3, Open: 4, Rim: 5, Shaker: 6, Tom: 7, Crash: 8,
  Riser: 9, Down: 10,
  Bass: 11, Arp: 12, Lead: 13, Counter: 14, Pad: 15, Stab: 16,
  Sweep: 17, End: 18,
} as const;

export const TONE_NAME = ['kick', 'snare', 'clap', 'hat', 'open hat', 'rim', 'shaker', 'tom', 'crash', 'riser', 'downlifter',
  'bass', 'arp', 'lead', 'counter', 'pad', 'stab', 'sweep', 'end'] as const;

/** One thing to play. Reused from step to step: read it, do not keep it. */
export interface NoteEvent {
  tone: number;
  /** Seconds after the step's own time (swing). */
  late: number;
  /** MIDI note; for a chord, `notes[0..n)`. */
  midi: number;
  /** Seconds. */
  dur: number;
  vel: number;
  /** Tom: playback rate. Sweep: Hz to reach by the end of the step. Arp: 0 or 1, the side it goes to. */
  x: number;
  notes: number[];
  n: number;
}

export interface EventList { events: NoteEvent[]; n: number }

export const newEventList = (): EventList => ({ events: [], n: 0 });

function push(out: EventList, tone: number, midi: number, dur: number, vel: number, x = 0, late = 0): NoteEvent {
  let e = out.events[out.n];
  if (!e) { e = { tone, late, midi, dur, vel, x, notes: [0, 0, 0, 0, 0, 0], n: 0 }; out.events[out.n] = e; }
  e.tone = tone; e.late = late; e.midi = midi; e.dur = dur; e.vel = vel; e.x = x; e.n = 0;
  out.n++;
  return e;
}

const clean = (s: string | undefined): string => (s ? s.replace(/[\s|]+/g, '') : '');

function degreeOf(ch: string): number {
  const c = ch.charCodeAt(0);
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 97 && c <= 122) return c - 87;
  return NaN;
}

interface Lanes {
  kick: string; snare: string; hat: string; perc: string; bass: string; arp: string; lead: string; counter: string; stab: string;
}

export interface Compiled {
  song: Song;
  stepDur: number;
  totalSteps: number;
  /** First step of each section. */
  starts: number[];
  kickAt: Uint8Array;
  energyAt: Float32Array;
  lanes: Lanes[];
}

const ROLL = 'x...x...x.x.xxxx';
const BUILD_A = 'x...x...x...x...';
const BUILD_B = 'x.x.x.x.xxxxxxxx';
const TOMS = '........t.t.mmll';
const OPEN_HZ = 18000;

/** True for a step in the breath before a drop. */
function inCut(sec: SongSection, n: number): boolean {
  return !!sec.cut && n >= sec.bars * 16 - sec.cut;
}

export function compileSong(song: Song): Compiled {
  const starts: number[] = [];
  let total = 0;
  for (const s of song.sections) { starts.push(total); total += s.bars * 16; }
  const kickAt = new Uint8Array(total + 1);
  const energyAt = new Float32Array(total + 1);
  const lanes: Lanes[] = [];
  song.sections.forEach((s, i) => {
    const l: Lanes = {
      kick: clean(s.kick), snare: clean(s.snare), hat: clean(s.hat), perc: clean(s.perc), bass: clean(s.bass), arp: clean(s.arp),
      lead: clean(s.lead), counter: clean(s.counter), stab: clean(s.stab),
    };
    lanes.push(l);
    for (let n = 0; n < s.bars * 16; n++) {
      const step = starts[i] + n;
      energyAt[step] = s.energy;
      if (l.kick && l.kick[n % l.kick.length] !== '.' && !inCut(s, n)) kickAt[step] = 1;
    }
    if (s.impact) kickAt[starts[i]] = 1;
  });
  kickAt[total] = 1;
  energyAt[total] = 1;
  return { song, stepDur: 60 / song.bpm / 4, totalSteps: total, starts, kickAt, energyAt, lanes };
}

const compiled = new WeakMap<Song, Compiled>();
export function getCompiled(song: Song): Compiled {
  let c = compiled.get(song);
  if (!c) { c = compileSong(song); compiled.set(song, c); }
  return c;
}

export function songBeats(song: Song): number {
  return getCompiled(song).totalSteps / 4;
}

/** The MIDI note of scale degree `degree` of `song`, `octave` octaves above its root, moved by `transpose` semitones. */
export function noteOf(song: Song, degree: number, octave: number, transpose = 0): number {
  const sc = song.scale;
  const oct = Math.floor(degree / sc.length);
  const idx = ((degree % sc.length) + sc.length) % sc.length;
  return song.root + transpose + (octave + oct) * 12 + sc[idx];
}

/** The section a step belongs to. */
export function sectionAt(c: Compiled, step: number): number {
  let si = c.starts.length - 1;
  while (si > 0 && c.starts[si] > step) si--;
  return si;
}

/** How many steps the note at `n` of `pattern` is held, or 0 when no note begins there. */
function heldFrom(pattern: string, n: number): number {
  const len = pattern.length;
  if (Number.isNaN(degreeOf(pattern[n % len]))) return 0;
  let steps = 1;
  while (steps < 32 && pattern[(n + steps) % len] === '-') steps++;
  return steps;
}

/** The low-pass over the tonal parts at step `n` of a section (the value at the start of the step). */
function sweepAt(sec: SongSection, n: number): number {
  if (!sec.sweep) return OPEN_HZ;
  const k = Math.max(0, Math.min(1, n / (sec.bars * 16)));
  return sec.sweep[0] * Math.pow(sec.sweep[1] / sec.sweep[0], k);
}

function chordInto(e: NoteEvent, song: Song, sec: SongSection, chord: number, octave: number): void {
  const v = sec.voicing ?? song.voicing ?? [0, 2, 4];
  e.n = Math.min(v.length, e.notes.length);
  for (let i = 0; i < e.n; i++) e.notes[i] = noteOf(song, chord + v[i], octave, sec.transpose ?? 0);
  e.midi = e.notes[0];
}

/** Which fill pattern, if any, replaces the snare in bar `bar` of a section. */
function fillFor(sec: SongSection, bar: number): string {
  const f = sec.fill;
  if (!f) return '';
  const last = sec.bars - 1;
  if (f === 'build') return bar === last ? BUILD_B : bar === last - 1 && sec.bars > 1 ? BUILD_A : '';
  if (f === 'toms') return '';
  return bar === last ? ROLL : '';
}

/**
 * Everything that begins at `step` of the song, into `out` (emptied first). `step` equal to the song's length is the
 * final hit. Steps outside the song give nothing.
 */
export function eventsAt(c: Compiled, step: number, out: EventList): EventList {
  out.n = 0;
  const song = c.song;
  const sd = c.stepDur;
  if (step < 0 || step > c.totalSteps) return out;
  if (step === c.totalSteps) {
    // The last chord is in the key the song ended in.
    push(out, Tone.End, noteOf(song, 0, song.kit.pad.octave, song.sections[song.sections.length - 1].transpose ?? 0), sd * 24, 1.6);
    return out;
  }
  const si = sectionAt(c, step);
  const sec = song.sections[si];
  const L = c.lanes[si];
  const n = step - c.starts[si];
  const bar = Math.floor(n / 16);
  const inBar = n % 16;
  const chord = sec.chords[bar % sec.chords.length];
  const tr = sec.transpose ?? 0;
  const kit = song.kit;
  const cut = inCut(sec, n);
  const steps = sec.bars * 16;
  const swing = n % 2 === 1 ? (song.swing ?? 0) * sd : 0;

  if (n === 0 && sec.impact) push(out, Tone.Crash, 0, 0, 1);
  if (n === 0 && sec.down) push(out, Tone.Down, 0, Math.min(16, steps) * sd, 1);
  if (sec.riser && inBar === 0 && bar === sec.bars - sec.riser) push(out, Tone.Riser, 0, sec.riser * 16 * sd, 1);
  // The low-pass over the tonal parts: set where a section begins, and moved step by step where it sweeps.
  if (sec.sweep || n === 0) push(out, Tone.Sweep, 0, sd, 1, sweepAt(sec, n + 1));

  if (!cut) {
    if (L.kick) { const ch = L.kick[n % L.kick.length]; if (ch !== '.') push(out, Tone.Kick, 0, 0, ch === 'o' ? 0.6 : 1); }
    if (L.hat) {
      const ch = L.hat[n % L.hat.length];
      if (ch === 'X') push(out, Tone.Open, 0, 0, 1, 0, swing);
      else if (ch !== '.') push(out, Tone.Hat, 0, 0, ch === 'o' ? 0.45 : 1, 0, swing);
    }
    if (L.perc) {
      const ch = L.perc[n % L.perc.length];
      if (ch === 'c') push(out, Tone.Clap, 0, 0, 1);
      else if (ch === 'r') push(out, Tone.Rim, 0, 0, 1);
      else if (ch === 's') push(out, Tone.Shaker, 0, 0, 1, 0, swing);
      else if (ch === 't') push(out, Tone.Tom, 0, 0, 1, 1.3);
      else if (ch === 'm') push(out, Tone.Tom, 0, 0, 1, 1);
      else if (ch === 'l') push(out, Tone.Tom, 0, 0, 1, 0.75);
    }
  }
  // The snare, or the fill that takes its place on the way out. Fills play through the cut.
  const fill = fillFor(sec, bar);
  if (fill) {
    if (fill[inBar] !== '.') {
      // A roll grows: quiet where the fill begins, full where the section ends.
      const first = sec.fill === 'build' && sec.bars > 1 ? steps - 32 : steps - 16;
      push(out, Tone.Snare, 0, 0, 0.4 + 0.6 * Math.max(0, Math.min(1, (n - first) / (steps - 1 - first))));
    }
  } else if (sec.fill === 'toms' && bar === sec.bars - 1 && inBar >= 8) {
    const ch = TOMS[inBar];
    if (ch !== '.') push(out, Tone.Tom, 0, 0, 1, ch === 't' ? 1.3 : ch === 'm' ? 1 : 0.75);
  } else if (L.snare && !cut) {
    const ch = L.snare[n % L.snare.length];
    if (ch !== '.') push(out, Tone.Snare, 0, 0, ch === 'o' ? 0.45 : 1);
  }
  if (cut) return out;

  // A held chord ends where the cut begins.
  const barLeft = Math.min(16, (sec.cut ? steps - sec.cut : steps) - bar * 16);
  if (sec.pad && inBar === 0 && barLeft > 0) chordInto(push(out, Tone.Pad, 0, sd * barLeft, sec.pad), song, sec, chord, kit.pad.octave);
  if (L.stab && kit.stab && L.stab[n % L.stab.length] === 'x') chordInto(push(out, Tone.Stab, 0, sd * 2, 1), song, sec, chord, kit.stab.octave);

  const room = (len: number): number => Math.min(len, (sec.cut ? steps - sec.cut : steps) - n);
  if (L.bass) {
    const len = heldFrom(L.bass, n);
    if (len) push(out, Tone.Bass, noteOf(song, chord + degreeOf(L.bass[n % L.bass.length]), kit.bass.octave, tr), room(len) * sd * 0.92, 1);
  }
  if (L.arp) {
    const len = heldFrom(L.arp, n);
    if (len) push(out, Tone.Arp, noteOf(song, chord + degreeOf(L.arp[n % L.arp.length]), kit.arp.octave, tr), room(len) * sd * 0.9, 1, (n >> 1) & 1, swing);
  }
  if (L.lead) {
    const len = heldFrom(L.lead, n);
    if (len) push(out, Tone.Lead, noteOf(song, degreeOf(L.lead[n % L.lead.length]), kit.lead.octave, tr), room(len) * sd * 0.9, 1);
  }
  if (L.counter && kit.counter) {
    const len = heldFrom(L.counter, n);
    if (len) push(out, Tone.Counter, noteOf(song, degreeOf(L.counter[n % L.counter.length]), kit.counter.octave, tr), room(len) * sd * 0.9, 1);
  }
  return out;
}

/**
 * What is already sounding when the music is started at `step` instead of from the beginning: the chord under the
 * bar and any note written before `step` and held across it, each for as long as it has left. Without this a
 * resume or a checkpoint in the middle of a bar would be missing them until they next begin.
 */
export function catchUpAt(c: Compiled, step: number, out: EventList): EventList {
  out.n = 0;
  const song = c.song;
  const sd = c.stepDur;
  if (step < 0 || step >= c.totalSteps) return out;
  const si = sectionAt(c, step);
  const sec = song.sections[si];
  const L = c.lanes[si];
  const n = step - c.starts[si];
  const kit = song.kit;
  const tr = sec.transpose ?? 0;
  const steps = sec.bars * 16;
  const end = sec.cut ? steps - sec.cut : steps;
  // Always: where the low-pass stands.
  push(out, Tone.Sweep, 0, 0, 1, sweepAt(sec, n));
  if (n === 0 || n >= end) return out;
  const bar = Math.floor(n / 16);
  const inBar = n % 16;
  const chord = sec.chords[bar % sec.chords.length];
  if (sec.pad && inBar > 0) {
    const left = Math.min(16, end - bar * 16) - inBar;
    if (left > 0) chordInto(push(out, Tone.Pad, 0, sd * left, sec.pad), song, sec, chord, kit.pad.octave);
  }
  const held = (pattern: string, tone: number, octave: number, gate: number): void => {
    if (!pattern) return;
    // The note that began before this step and is still held at it, for what is left of it as it was written.
    for (let back = 1; back < 32 && back <= n; back++) {
      const from = n - back;
      const len = heldFrom(pattern, from);
      if (len === 0) { if (pattern[from % pattern.length] !== '-') return; continue; }
      const left = Math.min(len, end - from) * gate - back;
      if (left >= 1.5) {
        // A bass note belongs to the chord of the bar it was played in.
        const at = tone === Tone.Bass ? sec.chords[Math.floor(from / 16) % sec.chords.length] : 0;
        push(out, tone, noteOf(song, at + degreeOf(pattern[from % pattern.length]), octave, tr), left * sd, 1);
      }
      return;
    }
  };
  held(L.bass, Tone.Bass, kit.bass.octave, 0.92);
  held(L.lead, Tone.Lead, kit.lead.octave, 0.9);
  if (kit.counter) held(L.counter, Tone.Counter, kit.counter.octave, 0.9);
  return out;
}

/** Beat-synchronous visual drivers for an arbitrary song position: the kick's pulse and the section's energy. */
export function analyseSong(song: Song, time: number, out: { pulse: number; energy: number }): void {
  const c = getCompiled(song);
  let step = Math.floor(time / c.stepDur);
  const last = c.totalSteps;
  const wrap = (n: number): number => (song.loop ? ((n % last) + last) % last : Math.max(0, Math.min(last, n)));
  out.energy = c.energyAt[wrap(step)];
  out.pulse = 0;
  for (let back = 0; back < 16; back++, step--) {
    if (step < 0 && !song.loop) break;
    if (c.kickAt[wrap(step)]) {
      const dt = time - step * c.stepDur;
      out.pulse = Math.exp(-dt * 7.5);
      return;
    }
  }
}
