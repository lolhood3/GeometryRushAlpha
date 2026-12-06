import type { Song, SongSection } from '../../engine/audio/music.ts';

/**
 * What the music is doing, as the world needs to know it.
 *
 * Everything here is worked out from the song as written (its sections and patterns) and from the beat, and from
 * nothing else: no clock of its own, nothing measured from the sound card, nothing random. Asked about the same
 * beat twice it gives the same answer, so a replay, a ghost and a held frame look the way the run looked, and the
 * world keeps time with the music by construction: the beat it is given is the audio clock's.
 */

const STEPS = 4; // sixteenth notes: steps in a beat
const BAR = 16;

export interface SongMap {
  /** Sixteenth notes in the song. */
  total: number;
  loop: boolean;
  /**
   * How much is going on, 0..1, per sixteenth: the energy the section was given, pulled a little towards how many
   * of its parts are actually playing. Eased over a bar where sections meet, except into a section that begins with
   * an impact: a drop arrives all at once.
   */
  intensity: Float32Array;
  /** 0 outside a riser; climbing from 0 to 1 through the bars a section spends winding up to the next. */
  rise: Float32Array;
  /** Which section each sixteenth belongs to. */
  section: Uint8Array;
  /** 1 where the snare (or a clap written in its place) hits. */
  snareAt: Uint8Array;
  /** The first sixteenth of each section, and one past the last. */
  starts: number[];
  /** True for a section that begins with an impact. */
  impact: boolean[];
  kinds: string[];
}

const clean = (p: string | undefined): string => (p ?? '').replace(/[\s|]/g, '');
const busy = (p: string | undefined): number => {
  const c = clean(p);
  if (!c) return 0;
  let n = 0;
  for (const ch of c) if (ch !== '.' && ch !== '-') n++;
  return n / c.length;
};

/** How full a section is, 0..1: drums count for most, then bass, then the tune. */
function density(s: SongSection): number {
  const d = Math.min(1, busy(s.kick) * 4) * 0.3 + Math.min(1, busy(s.snare) * 8) * 0.15 + Math.min(1, busy(s.hat) * 2) * 0.15 +
    Math.min(1, busy(s.bass) * 2) * 0.2 + Math.min(1, busy(s.arp) * 1.5) * 0.1 + Math.min(1, busy(s.lead) * 2) * 0.1;
  return Math.max(0, Math.min(1, d));
}

const maps = new WeakMap<Song, SongMap>();

export function songMap(song: Song): SongMap {
  const known = maps.get(song);
  if (known) return known;
  const starts: number[] = [];
  let total = 0;
  for (const s of song.sections) { starts.push(total); total += s.bars * BAR; }
  starts.push(total);
  const raw = new Float32Array(total + 1);
  const rise = new Float32Array(total + 1);
  const section = new Uint8Array(total + 1);
  const snareAt = new Uint8Array(total + 1);
  song.sections.forEach((s, i) => {
    const level = Math.max(0, Math.min(1, s.energy * 0.7 + density(s) * 0.3));
    const sn = clean(s.snare);
    const len = s.bars * BAR;
    for (let n = 0; n < len; n++) {
      const step = starts[i] + n;
      raw[step] = level;
      section[step] = i;
      if (sn && sn[n % sn.length] !== '.' && sn[n % sn.length] !== '-') snareAt[step] = 1;
      if (s.riser) {
        const from = len - s.riser * BAR;
        if (n >= from) rise[step] = (n - from + 1) / (s.riser * BAR);
      }
    }
  });
  raw[total] = raw[Math.max(0, total - 1)];
  section[total] = Math.max(0, song.sections.length - 1);
  const impact = song.sections.map((s) => !!s.impact);
  // Ease across the joins: the last bar of a section leans towards the next, unless the next lands with an impact
  // or is quieter (a break does not creep in early either: the music stops, and so does the world).
  const intensity = new Float32Array(raw);
  for (let i = 1; i < song.sections.length; i++) {
    const at = starts[i];
    const next = raw[at], prev = raw[at - 1];
    if (impact[i] || next <= prev) continue;
    const span = Math.min(BAR, at - starts[i - 1]);
    for (let n = 0; n < span; n++) {
      const k = (n + 1) / (span + 1);
      intensity[at - span + n] = prev + (next - prev) * k * k;
    }
  }
  const map: SongMap = { total, loop: !!song.loop, intensity, rise, section, snareAt, starts, impact, kinds: song.sections.map((s) => s.name) };
  maps.set(song, map);
  return map;
}

/** The state of the world at one beat. Filled in by `moodAt`. */
export interface Mood {
  /** 0..1: how much is going on. Drives how bright and how lively the world is. */
  intensity: number;
  /** 0..1 through a riser, else 0: the world draws breath before a drop. */
  rise: number;
  /** 1 on a snare hit, dying away over about a third of a beat. */
  snare: number;
  /** Which section of the song this is, and its kind (intro, build, drop, break, lift). */
  section: number;
  kind: string;
  /**
   * A new section has just begun: 0 at its first beat, 1 once `SWEEP_BEATS` have passed, and -1 otherwise (and
   * through the whole of the first section, which nothing came before).
   */
  sweep: number;
  /** True when the section that has just begun landed with an impact. */
  drop: boolean;
}

/** How long the world takes to change over when a section begins, in beats. */
export const SWEEP_BEATS = 2;

export const newMood = (): Mood => ({ intensity: 0.4, rise: 0, snare: 0, section: 0, kind: 'intro', sweep: -1, drop: false });

/** The world's state at `beat` of `map`. Before the first beat it is the state of the first beat, with nothing moving. */
export function moodAt(map: SongMap, beat: number, out: Mood): Mood {
  const pos = beat * STEPS;
  let step = Math.floor(pos);
  const last = map.total;
  const wrap = (n: number): number => (map.loop ? ((n % last) + last) % last : Math.max(0, Math.min(last, n)));
  const at = wrap(step);
  // Between two sixteenths the level is the line between them, so nothing steps except where the song does.
  const a = map.intensity[at], b = map.intensity[wrap(step + 1)];
  const f = Math.max(0, Math.min(1, pos - step));
  const sec = map.section[at];
  const jump = map.section[wrap(step + 1)] !== sec;
  out.intensity = jump ? a : a + (b - a) * f;
  out.rise = map.rise[at];
  out.section = sec;
  out.kind = map.kinds[sec] ?? 'intro';
  out.snare = 0;
  if (beat >= 0) {
    for (let back = 0; back < 8; back++, step--) {
      if (step < 0 && !map.loop) break;
      if (map.snareAt[wrap(step)]) {
        const since = (pos - step) / STEPS;
        out.snare = Math.max(0, 1 - since * 3);
        break;
      }
    }
  }
  const since = (pos - map.starts[sec]) / STEPS;
  const first = sec === 0 && (!map.loop || beat * STEPS < last);
  out.sweep = !first && beat >= 0 && since >= 0 && since < SWEEP_BEATS ? since / SWEEP_BEATS : -1;
  out.drop = out.sweep >= 0 && map.impact[sec];
  return out;
}
