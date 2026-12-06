import { BUCKET, CELLS_PER_BEAT, Gate, Kind, Orb, Pad, React, Style, Zone } from './constants.ts';

export interface Theme {
  /** Sky gradient (top / horizon). */
  sky0: string;
  sky1: string;
  /** Structural colour: blocks, ground line. */
  accent: string;
  /** Secondary light: background geometry, pulses. */
  accent2: string;
  /** Everything that kills you. */
  hazard: string;
}

export type Difficulty = 'Easy' | 'Normal' | 'Hard' | 'Harder' | 'Insane';

export interface LevelMeta {
  id: string;
  index: number;
  name: string;
  tagline: string;
  difficulty: Difficulty;
  tier: number;
  stars: number;
  bpm: number;
  song: string;
  themes: Theme[];
  mechanics: string[];
}

export interface Obj {
  id: number;
  kind: number;
  /** Visual centre and full size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Collision box (already includes travel range for moving hazards). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sub: number;
  v: number;
  style: number;
  /** Index into the per-attempt `used` array, -1 when stateless. */
  slot: number;
  mx: number;
  my: number;
  period: number;
  phase: number;
  /**
   * Dynamics (3.0). True when the object's place or presence changes during a run, other than a saw's plain
   * travel: it moves to and fro, or answers a channel. Then `x0..y1` is everywhere it can ever be, and its
   * collision box at rest is `cx0..cy1`.
   */
  dyn: boolean;
  cx0: number;
  cy0: number;
  cx1: number;
  cy1: number;
  /** The channel it answers (a place in `Level.channels`), or -1. */
  chan: number;
  /** What it does when that channel fires: values of `React` added up. */
  react: number;
  /** How far it moves when the channel fires, over how many beats, and how many beats after the channel fired it starts. */
  tx: number;
  ty: number;
  over: number;
  after: number;
  /** The channel it fires when a body touches it, or -1. */
  fire: number;
}

/** How far above its surface a plate is felt, in cells. */
export const PLATE_REACH = 0.3;

/**
 * A channel carries one event of a run from what causes it to what answers it: a plate stood on opens a door, a
 * platform touched starts to crumble, a beat of the song lowers a bridge. It fires once in an attempt.
 */
export interface Channel {
  /** The beat it fires at by itself, or -1 when only a touch fires it. */
  beat: number;
  /** Objects that fire it when touched. */
  sources: number[];
  /** Objects that answer it. */
  members: number[];
  /** Beats from its firing until the last of its members has finished what it does. */
  span: number;
}

/** Where a dynamic object is, relative to its place at rest. */
export interface Place {
  dx: number;
  dy: number;
  /** False while it is not part of the track: not yet appeared, or gone. */
  there: boolean;
  /** How far through its reaction it is, 0..1. */
  t: number;
}

/**
 * Where a dynamic object is at `beat`. `firedBeat` is the beat at which the channel it answers fired, or -1 when
 * it has not fired or the object answers none. A pure function: the simulation and the picture both use it.
 */
export function placeOf(o: Obj, beat: number, firedBeat: number, out: Place): void {
  let dx = 0, dy = 0, t = 0;
  let there = true;
  if (o.mx !== 0 || o.my !== 0) {
    const w = wobble(beat / o.period + o.phase);
    dx = o.mx * w;
    dy = o.my * w;
  }
  if (o.chan >= 0) {
    if (firedBeat < 0) {
      if ((o.react & React.Appear) !== 0) there = false;
    } else {
      const since = beat - firedBeat - o.after;
      if (since < 0) {
        if ((o.react & React.Appear) !== 0) there = false;
      } else {
        t = o.over <= 0 || since >= o.over ? 1 : since / o.over;
        const e = t * t * (3 - 2 * t);
        dx += o.tx * e;
        dy += o.ty * e;
        if (t >= 1 && (o.react & React.Vanish) !== 0) there = false;
      }
    }
  }
  out.dx = dx; out.dy = dy; out.there = there; out.t = t;
}

/** How many beats before a piece arrives the track starts to say so. */
export const WARN_BEATS = 2;

/** True for a piece whose answer to its channel changes where the track is solid or dangerous: it appears, or it moves. */
export function announced(o: Obj): boolean {
  return o.chan >= 0 && ((o.react & React.Appear) !== 0 || o.tx !== 0 || o.ty !== 0);
}

/**
 * How close a piece is to answering its channel: 0 while nothing says when it will, climbing to 1 at the moment it
 * does (it appears, or starts to move). `channelBeat` is the beat its channel fires at by itself (-1 for one fired
 * by touch) and `firedBeat` the beat it did fire at in this attempt (-1 not yet), as for `placeOf`.
 *
 * A piece on a timer is announced `WARN_BEATS` ahead whatever the player does. One fired by touch cannot be
 * announced before it is touched (what fires it is the announcement); after that, a delay it was given is counted
 * down the same way. A piece that only breaks has nothing to announce (it shakes while its time runs): 0.
 */
export function arrival(o: Obj, beat: number, channelBeat: number, firedBeat: number): number {
  if (!announced(o)) return 0;
  const from = firedBeat >= 0 ? firedBeat : channelBeat;
  if (from < 0) return 0;
  const left = from + o.after - beat;
  if (left <= 0) return 1;
  return left >= WARN_BEATS ? 0 : 1 - left / WARN_BEATS;
}

export interface SpeedSeg {
  beat: number;
  x: number;
  speed: number;
}

export type Trigger =
  | { kind: 'theme'; beat: number; x: number; theme: number }
  | { kind: 'text'; beat: number; x: number; text: string; sub: string }
  | { kind: 'zoom'; beat: number; x: number; zoom: number }
  | { kind: 'flash'; beat: number; x: number };

export interface Level {
  meta: LevelMeta;
  bpm: number;
  beatDur: number;
  objs: Obj[];
  buckets: number[][];
  bucketOrigin: number;
  gates: Obj[];
  segs: SpeedSeg[];
  triggers: Trigger[];
  pits: [number, number][];
  endBeat: number;
  endX: number;
  slots: number;
  shards: Obj[];
  /** Smallest x that still has ground/scenery. */
  minX: number;
  maxX: number;
  /** Channels (3.0): see `Channel`. Empty on a track where nothing reacts. */
  channels: Channel[];
  /** Channels that fire by the beat, in the order they fire. */
  timed: number[];
  /** Zones, by their left edge. */
  zones: Obj[];
  /** True when anything on the track is dynamic. A track without is simulated exactly as before 3.0. */
  dynamic: boolean;
}

export function xAtBeat(level: { segs: SpeedSeg[] }, beat: number): number {
  const segs = level.segs;
  let i = segs.length - 1;
  while (i > 0 && segs[i].beat > beat) i--;
  const s = segs[i];
  return s.x + (beat - s.beat) * CELLS_PER_BEAT * s.speed;
}

export function beatAtX(level: { segs: SpeedSeg[] }, x: number): number {
  const segs = level.segs;
  let i = segs.length - 1;
  while (i > 0 && segs[i].x > x) i--;
  const s = segs[i];
  return s.beat + (x - s.x) / (CELLS_PER_BEAT * s.speed);
}

/** Deterministic, engine-independent smooth oscillation in [-1, 1] with period 1. */
export function wobble(t: number): number {
  const s = t - Math.floor(t);
  const u = s < 0.5 ? s * 2 : 2 - s * 2;
  return (u * u * (3 - 2 * u)) * 2 - 1;
}

export interface SawMove {
  dx?: number;
  dy?: number;
  /** Beats per full cycle. */
  period?: number;
  phase?: number;
}

/**
 * What a piece does when a channel fires. `on` is the channel: any whole number from 0 to 99 the level's author
 * picks; pieces, plates, triggers and timers that name the same number belong together.
 */
export interface Reaction {
  on: number;
  /** How far it moves, in cells. */
  dx?: number;
  dy?: number;
  /** Beats the move takes (default 1). */
  over?: number;
  /** Beats between the channel firing and the move starting (default 0). */
  after?: number;
  /** True for a piece that breaks up and is gone once it has finished. */
  vanish?: boolean;
  /** True for a piece that is not there until the channel fires. */
  hidden?: boolean;
}

/** One call made on a `LevelBuilder` while a level was being written: the method and what it was given. */
export interface BuilderCall { op: string; args: unknown[] }
/** Everything one builder was asked to do, from `new LevelBuilder(...)` to `build()`. */
export interface BuilderTrace { meta: LevelMeta; speeds: [number, number][]; calls: BuilderCall[] }

let tracing: BuilderTrace[] | null = null;

/**
 * Runs `fn` and returns what every `LevelBuilder` made inside it was asked to
 * do. Only the calls the level's author wrote are listed, not the ones the
 * builder makes on itself. This is how a level written in TypeScript is
 * turned into a level document (see levels/format.ts).
 */
export function traceBuilders<T>(fn: () => T): { result: T; traces: BuilderTrace[] } {
  const before = tracing;
  const traces: BuilderTrace[] = [];
  tracing = traces;
  try {
    return { result: fn(), traces };
  } finally {
    tracing = before;
  }
}

/**
 * Level authoring DSL. Horizontal positions are given in *beats* – the builder
 * resolves them to cells through the speed map, so every object is placed
 * exactly where the player will be at that moment of the song.
 */
export class LevelBuilder {
  private objs: Obj[] = [];
  private pitsList: [number, number][] = [];
  private triggers: Trigger[] = [];
  readonly segs: SpeedSeg[] = [{ beat: 0, x: 0, speed: 1 }];
  private shardCount = 0;
  private endBeat = 0;
  private readonly meta: LevelMeta;
  /** Channels so far, and which the author's numbers stand for. */
  private chans: { beat: number }[] = [];
  private chanOf = new Map<number, number>();

  constructor(meta: LevelMeta, speeds: [number, number][] = []) {
    this.meta = meta;
    for (const [beat, speed] of speeds) {
      const prev = this.segs[this.segs.length - 1];
      if (beat <= prev.beat) throw new Error('speed changes must be ascending and after beat 0');
      const x = prev.x + (beat - prev.beat) * CELLS_PER_BEAT * prev.speed;
      this.segs.push({ beat, x, speed });
      this.push(Kind.Gate, x, 1.5, 1.2, 3, Gate.Speed, speed);
    }
    if (tracing) {
      const trace: BuilderTrace = { meta, speeds: speeds.map(([b, v]) => [b, v]), calls: [] };
      tracing.push(trace);
      // Calls reach the builder through this wrapper, so a method that uses another one is seen from the outside only.
      let depth = 0;
      return new Proxy(this, {
        get(target, key, self) {
          const value = Reflect.get(target, key, self);
          if (typeof value !== 'function' || typeof key !== 'string') return value;
          return (...args: unknown[]) => {
            if (depth === 0) trace.calls.push({ op: key, args });
            depth++;
            try {
              return (value as (...a: unknown[]) => unknown).apply(self, args);
            } finally {
              depth--;
            }
          };
        },
      });
    }
  }

  /** Cell x of the player's centre at `beat`. */
  x(beat: number): number {
    return xAtBeat(this, beat);
  }

  private push(kind: number, x: number, y: number, w: number, h: number, sub = 0, v = 0, style = 0): Obj {
    const o = makeObj(kind, x, y, w, h, sub, v, style);
    this.objs.push(o);
    return o;
  }

  /** Solid from beat `b0` to `b1`, between heights y0..y1. */
  block(b0: number, b1: number, y0: number, y1: number, style: number = Style.Block): this {
    return this.rect(this.x(b0), this.x(b1), y0, y1, style);
  }

  /** Solid centred on `beat`, `w` cells wide. */
  blockAt(beat: number, w: number, y0: number, y1: number, style: number = Style.Block): this {
    const c = this.x(beat);
    return this.rect(c - w / 2, c + w / 2, y0, y1, style);
  }

  rect(x0: number, x1: number, y0: number, y1: number, style: number = Style.Block): this {
    this.push(Kind.Solid, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 0, 0, style);
    return this;
  }

  /** Thin platform (half a cell thick) whose top surface is at `top`. */
  slab(b0: number, b1: number, top: number): this {
    return this.block(b0, b1, top - 0.5, top, Style.Slab);
  }

  slabAt(beat: number, w: number, top: number): this {
    return this.blockAt(beat, w, top - 0.5, top, Style.Slab);
  }

  ceiling(b0: number, b1: number, y: number): this {
    return this.block(b0, b1, y, y + 16, Style.Ceiling);
  }

  /** `n` floor spikes centred on `beat`, standing on height `y`. */
  spikes(beat: number, n = 1, y = 0, small = false): this {
    return this.spikeRow(this.x(beat), n, y, 0, small);
  }

  /** `n` spikes hanging from a ceiling at height `y`. */
  spikesDown(beat: number, n = 1, y = 0, small = false): this {
    return this.spikeRow(this.x(beat), n, y, 1, small);
  }

  private spikeRow(cx: number, n: number, y: number, dir: number, small: boolean): this {
    const h = small ? 0.5 : 1;
    for (let i = 0; i < n; i++) {
      const x = cx - n / 2 + i + 0.5;
      const o = this.push(Kind.Spike, x, dir === 0 ? y + h / 2 : y - h / 2, 1, h, dir);
      const hh = small ? 0.28 : 0.56;
      o.x0 = x - 0.16;
      o.x1 = x + 0.16;
      if (dir === 0) { o.y0 = y; o.y1 = y + hh; } else { o.y0 = y - hh; o.y1 = y; }
    }
    return this;
  }

  /** Continuous strip of small spikes from beat b0..b1 (pit floors, corridor walls). */
  spikeStrip(b0: number, b1: number, y: number, down = false): this {
    const x0 = this.x(b0);
    const n = Math.max(1, Math.round(this.x(b1) - x0));
    return this.spikeRow(x0 + n / 2, n, y, down ? 1 : 0, true);
  }

  saw(beat: number, y: number, r = 1, move?: SawMove): this {
    const x = this.x(beat);
    const o = this.push(Kind.Saw, x, y, r * 2, r * 2, 0, r);
    if (move) {
      o.mx = move.dx ?? 0;
      o.my = move.dy ?? 0;
      o.period = move.period ?? 2;
      o.phase = move.phase ?? 0;
    }
    const ax = Math.abs(o.mx), ay = Math.abs(o.my);
    o.x0 = x - r - ax; o.x1 = x + r + ax; o.y0 = y - r - ay; o.y1 = y + r + ay;
    return this;
  }

  /**
   * Saw that bobs vertically in time with the music. It sits at `ySafe` at the
   * exact moment the player arrives and swings `2 * amp` away in between.
   */
  bobSaw(beat: number, ySafe: number, r = 1, amp = 1.3, period = 2): this {
    return this.saw(beat, ySafe - amp, r, { dy: amp, period, phase: 0.5 - beat / period });
  }

  pad(beat: number, y = 0, kind: number = Pad.Jump, ceiling = false): this {
    const o = this.push(Kind.Pad, this.x(beat), ceiling ? y - 0.15 : y + 0.15, 1, 0.3, kind, ceiling ? 1 : 0);
    o.x0 = o.x - 0.45; o.x1 = o.x + 0.45;
    if (ceiling) { o.y0 = y - 0.35; o.y1 = y; } else { o.y0 = y; o.y1 = y + 0.35; }
    return this;
  }

  gravPad(beat: number, y = 0, ceiling = false): this {
    return this.pad(beat, y, Pad.Gravity, ceiling);
  }

  orb(beat: number, y: number, kind: number = Orb.Jump): this {
    const o = this.push(Kind.Orb, this.x(beat), y, 1, 1, kind);
    o.x0 = o.x - 0.85; o.x1 = o.x + 0.85; o.y0 = y - 0.85; o.y1 = y + 0.85;
    return this;
  }

  gravOrb(beat: number, y: number): this {
    return this.orb(beat, y, Orb.Gravity);
  }

  /** Full-height gate that switches vehicle, gravity or size. `y` is only where the frame is drawn. */
  gate(beat: number, kind: number, y = 1.5): this {
    this.push(Kind.Gate, this.x(beat), y, 1.2, 3, kind);
    return this;
  }

  /**
   * Starts dual mode: a twin appears as the player's reflection in the line
   * y = `mirror`, falls the other way and answers the same button. Close it
   * with a `Gate.Solo` gate.
   */
  dual(beat: number, mirror: number, y = 1.5): this {
    this.push(Kind.Gate, this.x(beat), y, 1.2, 3, Gate.Dual, mirror);
    return this;
  }

  /** Ends dual mode. `mirror` is only used to draw the twin's half of the gate. */
  solo(beat: number, mirror: number, y = 1.5): this {
    this.push(Kind.Gate, this.x(beat), y, 1.2, 3, Gate.Solo, mirror);
    return this;
  }

  shard(beat: number, y: number): this {
    const o = this.push(Kind.Shard, this.x(beat), y, 0.9, 0.9, 0, this.shardCount++);
    o.x0 = o.x - 0.7; o.x1 = o.x + 0.7; o.y0 = y - 0.7; o.y1 = y + 0.7;
    return this;
  }

  // ── Dynamics (3.0) ─────────────────────────────────────────────────────────

  /** The place of the author's channel `n` among the level's channels. */
  private channel(n: number): number {
    if (!Number.isInteger(n) || n < 0 || n > 99) throw new Error(`${this.meta.id}: a channel is a whole number from 0 to 99, not ${n}`);
    let i = this.chanOf.get(n);
    if (i === undefined) { i = this.chans.length; this.chans.push({ beat: -1 }); this.chanOf.set(n, i); }
    return i;
  }

  /** Makes `o` travel to and fro like a saw does. Its box at rest must be final. */
  private travel(o: Obj, move: SawMove): Obj {
    o.mx = move.dx ?? 0;
    o.my = move.dy ?? 0;
    o.period = move.period ?? 2;
    o.phase = move.phase ?? 0;
    if (!(o.period > 0)) throw new Error(`${this.meta.id}: a period must be more than 0`);
    return sweep(o);
  }

  /** Makes `o` answer a channel. Its box at rest must be final. */
  private answer(o: Obj, r: Reaction): Obj {
    o.chan = this.channel(r.on);
    o.tx = r.dx ?? 0;
    o.ty = r.dy ?? 0;
    o.over = r.over ?? 1;
    o.after = r.after ?? 0;
    if (o.over < 0 || o.after < 0) throw new Error(`${this.meta.id}: "over" and "after" cannot be negative`);
    o.react = (r.vanish ? React.Vanish : 0) | (r.hidden ? React.Appear : 0);
    return sweep(o);
  }

  /** Platform half a cell thick, `w` cells wide and centred on `beat`, that travels to and fro. `top` is its upper surface at rest. */
  movingSlab(beat: number, w: number, top: number, move: SawMove): this {
    const c = this.x(beat);
    this.travel(this.push(Kind.Solid, c, top - 0.25, w, 0.5, 0, 0, Style.Slab), move);
    return this;
  }

  /**
   * Platform that goes up and down between two heights and is at `from` at the moment the player arrives at
   * `beat`: step on at one end of its travel and it carries you to the other, half a `period` later.
   */
  liftSlab(beat: number, w: number, from: number, to: number, period = 4): this {
    // The travel is -1 at a whole number of periods and +1 half-way between.
    return this.movingSlab(beat, w, (from + to) / 2, { dy: (to - from) / 2, period, phase: -beat / period });
  }

  /** Solid block that travels to and fro. */
  movingBlock(b0: number, b1: number, y0: number, y1: number, move: SawMove, style: number = Style.Block): this {
    const x0 = this.x(b0), x1 = this.x(b1);
    this.travel(this.push(Kind.Solid, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 0, 0, style), move);
    return this;
  }

  /** Spikes that travel to and fro: give them the travel of the platform they stand on and they stay on it. */
  movingSpikes(beat: number, n: number, y: number, move: SawMove, down = false, small = false): this {
    const first = this.objs.length;
    this.spikeRow(this.x(beat), n, y, down ? 1 : 0, small);
    for (let i = first; i < this.objs.length; i++) this.travel(this.objs[i], move);
    return this;
  }

  /**
   * Platform that breaks up `hold` beats after a body first touches it. It shakes and cracks from the touch on,
   * so the time left can be read.
   */
  crumble(b0: number, b1: number, top: number, hold = 1): this {
    const x0 = this.x(b0), x1 = this.x(b1);
    return this.crumbling((x0 + x1) / 2, x1 - x0, top, hold);
  }

  crumbleAt(beat: number, w: number, top: number, hold = 1): this {
    return this.crumbling(this.x(beat), w, top, hold);
  }

  private crumbling(cx: number, w: number, top: number, hold: number): this {
    if (!(hold > 0)) throw new Error(`${this.meta.id}: a crumbling platform holds for more than 0 beats`);
    const o = this.push(Kind.Solid, cx, top - 0.25, w, 0.5, 0, 0, Style.Slab);
    // A channel of its own: the platform fires it when touched and answers it by breaking up.
    const c = this.chans.length;
    this.chans.push({ beat: -1 });
    o.fire = c; o.chan = c; o.over = hold; o.react = React.Vanish;
    sweep(o);
    return this;
  }

  /** Fires channel `channel` at `beat`, whatever the player does. */
  timer(channel: number, beat: number): this {
    const c = this.chans[this.channel(channel)];
    if (c.beat >= 0) throw new Error(`${this.meta.id}: channel ${channel} already fires at beat ${c.beat}`);
    if (beat < 0) throw new Error(`${this.meta.id}: a timer cannot fire before beat 0`);
    c.beat = beat;
    return this;
  }

  /** A node in the air that fires a channel when a body touches it. */
  trigger(beat: number, y: number, channel: number): this {
    const o = this.push(Kind.Trigger, this.x(beat), y, 1.4, 1.4);
    o.fire = this.channel(channel);
    return this;
  }

  /**
   * A plate set into a surface at height `y` that fires a channel when a body stands on it or skims it. It is
   * not solid: it lies on whatever is there, and is felt from a third of a cell above it.
   */
  plate(b0: number, b1: number, y: number, channel: number): this {
    const x0 = this.x(b0), x1 = this.x(b1);
    const o = this.push(Kind.Trigger, (x0 + x1) / 2, y + PLATE_REACH / 2, x1 - x0, PLATE_REACH, 1);
    o.fire = this.channel(channel);
    return this;
  }

  /** Solid block that answers a channel: it moves, appears or breaks up when the channel fires. */
  reactBlock(b0: number, b1: number, y0: number, y1: number, react: Reaction, style: number = Style.Block): this {
    const x0 = this.x(b0), x1 = this.x(b1);
    this.answer(this.push(Kind.Solid, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, 0, 0, style), react);
    return this;
  }

  /** Thin platform centred on a beat that answers a channel. */
  reactSlab(beat: number, w: number, top: number, react: Reaction): this {
    this.answer(this.push(Kind.Solid, this.x(beat), top - 0.25, w, 0.5, 0, 0, Style.Slab), react);
    return this;
  }

  /** Spikes that answer a channel. */
  reactSpikes(beat: number, n: number, y: number, react: Reaction, down = false, small = false): this {
    const first = this.objs.length;
    this.spikeRow(this.x(beat), n, y, down ? 1 : 0, small);
    for (let i = first; i < this.objs.length; i++) this.answer(this.objs[i], react);
    return this;
  }

  /** A region that changes how a body moves while it is inside (see `Zone`). */
  zone(b0: number, b1: number, y0: number, y1: number, kind: number, v: number): this {
    const x0 = this.x(b0), x1 = this.x(b1);
    if (kind === Zone.Gravity && !(v >= 0.25 && v <= 4)) throw new Error(`${this.meta.id}: a gravity zone stretches airtime by 0.25 to 4, not ${v}`);
    if (kind === Zone.Lift && !(Math.abs(v) <= 60)) throw new Error(`${this.meta.id}: a lift zone pushes by at most 60, not ${v}`);
    this.push(Kind.Zone, (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, kind, v);
    return this;
  }

  /** Light gravity: a jump rises as high as ever and lasts two beats. */
  floatZone(b0: number, b1: number, y0: number, y1: number): this {
    return this.zone(b0, b1, y0, y1, Zone.Gravity, 2);
  }

  /** Heavy gravity: a jump rises as high as ever and lasts half a beat. */
  heavyZone(b0: number, b1: number, y0: number, y1: number): this {
    return this.zone(b0, b1, y0, y1, Zone.Gravity, 0.5);
  }

  /** A steady push upwards of `push` cells per beat squared (negative: downwards). Gravity is 17.6. */
  liftZone(b0: number, b1: number, y0: number, y1: number, push: number): this {
    return this.zone(b0, b1, y0, y1, Zone.Lift, push);
  }

  /** Hole in the ground between two beats. */
  pit(b0: number, b1: number): this {
    this.pitsList.push([this.x(b0), this.x(b1)]);
    return this;
  }

  pitAt(beat: number, w: number): this {
    const c = this.x(beat);
    this.pitsList.push([c - w / 2, c + w / 2]);
    return this;
  }

  theme(beat: number, theme: number): this {
    this.triggers.push({ kind: 'theme', beat, x: this.x(beat), theme });
    return this;
  }

  text(beat: number, text: string, sub = ''): this {
    this.triggers.push({ kind: 'text', beat, x: this.x(beat), text, sub });
    return this;
  }

  zoom(beat: number, zoom: number): this {
    this.triggers.push({ kind: 'zoom', beat, x: this.x(beat), zoom });
    return this;
  }

  flash(beat: number): this {
    this.triggers.push({ kind: 'flash', beat, x: this.x(beat) });
    return this;
  }

  end(beat: number): this {
    this.endBeat = beat;
    return this;
  }

  build(): Level {
    if (this.endBeat <= 0) throw new Error(`${this.meta.id}: level has no end`);
    if (this.shardCount !== 3) throw new Error(`${this.meta.id}: expected 3 shards, got ${this.shardCount}`);
    return compileLevel({
      meta: this.meta, objs: this.objs, pits: this.pitsList, segs: this.segs, triggers: this.triggers, endBeat: this.endBeat,
      channels: this.chans,
    });
  }
}

/** Everything a level is made of before it is indexed for the simulation. Ground is not listed: it is whatever is not a pit. */
export interface LevelParts {
  meta: LevelMeta;
  objs: Obj[];
  pits: [number, number][];
  segs: SpeedSeg[];
  triggers: Trigger[];
  endBeat: number;
  /** Channels the objects' `chan` and `fire` point into. Left out on a track where nothing reacts. */
  channels?: { beat: number }[];
}

/**
 * Marks an object as dynamic: keeps its box at rest and widens `x0..y1` to everywhere its travel and its
 * reaction can take it, which is what the collision index and the streaming of the track go by.
 */
export function sweep(o: Obj): Obj {
  o.cx0 = o.x0; o.cy0 = o.y0; o.cx1 = o.x1; o.cy1 = o.y1;
  const ax = Math.abs(o.mx), ay = Math.abs(o.my);
  o.x0 = o.cx0 - ax + Math.min(0, o.tx); o.x1 = o.cx1 + ax + Math.max(0, o.tx);
  o.y0 = o.cy0 - ay + Math.min(0, o.ty); o.y1 = o.cy1 + ay + Math.max(0, o.ty);
  o.dyn = true;
  return o;
}

/** A blank object of the given kind, centred on (x, y). */
export function makeObj(kind: number, x: number, y: number, w: number, h: number, sub = 0, v = 0, style = 0): Obj {
  return {
    id: 0, kind, x, y, w, h,
    x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2,
    sub, v, style, slot: -1, mx: 0, my: 0, period: 1, phase: 0,
    dyn: false, cx0: x - w / 2, cy0: y - h / 2, cx1: x + w / 2, cy1: y + h / 2,
    chan: -1, react: 0, tx: 0, ty: 0, over: 0, after: 0, fire: -1,
  };
}

/** Lays the ground, numbers the objects and builds the lookup tables the simulation runs on. */
export function compileLevel(parts: LevelParts): Level {
  const segs = parts.segs;
  const endX = xAtBeat({ segs }, parts.endBeat);
  const minX = -40;
  const maxX = endX + 48;
  const all = parts.objs.slice();

  // Ground = everything that is not a pit.
  const pits = parts.pits.slice().sort((a, b) => a[0] - b[0]);
  const ground = (x0: number, x1: number): void => {
    all.push(makeObj(Kind.Solid, (x0 + x1) / 2, -7, x1 - x0, 14, 0, 0, Style.Ground));
  };
  let cursor = minX;
  for (const [p0, p1] of pits) {
    if (p0 > cursor) ground(cursor, p0);
    cursor = Math.max(cursor, p1);
  }
  if (cursor < maxX) ground(cursor, maxX);

  const objs = all.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
  let slots = 0;
  objs.forEach((o, i) => {
    o.id = i;
    if (o.kind === Kind.Pad || o.kind === Kind.Orb || o.kind === Kind.Shard) o.slot = slots++;
  });

  const bucketOrigin = Math.floor(minX / BUCKET);
  const count = Math.ceil(maxX / BUCKET) - bucketOrigin + 1;
  const buckets: number[][] = Array.from({ length: count }, () => []);
  for (const o of objs) {
    const b0 = Math.max(0, Math.floor(o.x0 / BUCKET) - bucketOrigin);
    const b1 = Math.min(count - 1, Math.floor(o.x1 / BUCKET) - bucketOrigin);
    for (let b = b0; b <= b1; b++) buckets[b].push(o.id);
  }

  const gates = objs.filter((o) => o.kind === Kind.Gate && o.sub !== Gate.Speed).sort((a, b) => a.x - b.x);
  const shards = objs.filter((o) => o.kind === Kind.Shard).sort((a, b) => a.v - b.v);
  const triggers = parts.triggers.slice().sort((a, b) => a.x - b.x);

  // Dynamics: who fires and who answers each channel, and how long each stays busy.
  const channels: Channel[] = (parts.channels ?? []).map((c) => ({ beat: c.beat, sources: [], members: [], span: 0 }));
  for (const o of objs) {
    // An object that stays put has one box: its box at rest is its box.
    if (!o.dyn) { o.cx0 = o.x0; o.cy0 = o.y0; o.cx1 = o.x1; o.cy1 = o.y1; }
    if (o.fire >= 0) channels[o.fire].sources.push(o.id);
    if (o.chan >= 0) {
      const c = channels[o.chan];
      c.members.push(o.id);
      c.span = Math.max(c.span, o.after + o.over);
    }
  }
  const timed = channels.map((_, i) => i).filter((i) => channels[i].beat >= 0).sort((a, b) => channels[a].beat - channels[b].beat || a - b);
  const zones = objs.filter((o) => o.kind === Kind.Zone);
  const dynamic = channels.length > 0 || zones.length > 0 || objs.some((o) => o.dyn);

  return {
    meta: parts.meta,
    bpm: parts.meta.bpm,
    beatDur: 60 / parts.meta.bpm,
    objs, buckets, bucketOrigin, gates,
    segs, triggers, pits,
    endBeat: parts.endBeat, endX, slots, shards, minX, maxX,
    channels, timed, zones, dynamic,
  };
}
