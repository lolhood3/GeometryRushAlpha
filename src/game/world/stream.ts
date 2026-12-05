import { BUCKET, Kind, Style } from '../sim/constants.ts';
import { beatAtX, xAtBeat, type Level, type Obj } from '../sim/level.ts';
import { gateLayout } from '../render/gates.ts';

/**
 * World streaming: which part of a track is held ready to draw, and how far
 * each piece of it is through being built or taken apart.
 *
 * A track is cut into chunks of `CHUNK` cells. A chunk is prepared a little
 * before the camera reaches it: its objects are looked up in the track, sorted
 * by the pass they are drawn in, and long pieces (the ground, ceilings) are cut
 * into tiles. It is drawn while the player is near it and released once it has
 * been taken apart behind the player. Released chunks go back to a pool and
 * are filled again for the track ahead, so a run of any length holds the same
 * handful of chunks and makes no garbage.
 *
 * What is streamed is only what is drawn. The track itself (`Level`: the
 * objects, the collision index, the speed map) is compiled once when the
 * track is opened, exactly as before, and the simulation reads it directly.
 * Nothing here can change what the player collides with or when. The other
 * way round is guaranteed instead: around the player there is a zone in which
 * every piece is fully built and none has started to break (see `SAFE_AHEAD`,
 * `SAFE_BEHIND`), so what can be touched is always drawn where it is.
 *
 * Building and breaking are driven by four fronts that only ever move
 * forwards along the track:
 *
 *        E      D        player              G        F
 *   gone │breaking│  everything in place   │ building │ not shown yet
 *
 * A piece's progress is where it lies between two fronts, so it depends on
 * how far the player has travelled and never on the clock: the world stands
 * still when the run does, and a piece is always in place by the same distance
 * ahead of the player whatever the speed.
 */

/** Width of a chunk in cells: two collision buckets. */
export const CHUNK_BUCKETS = 2;
export const CHUNK = BUCKET * CHUNK_BUCKETS;
/** A solid wider than `LONG` is built and broken in tiles `TILE` cells wide instead of in one piece. */
export const LONG = 6;
export const TILE = 2;

/** Ahead of the player's centre, everything is in place at least this far (cells). */
export const SAFE_AHEAD = 6;
/** Behind the furthest the player's centre has been, nothing starts to break nearer than this (cells). The player is never more than one cell behind that mark without the stream starting over. */
export const SAFE_BEHIND = 3;
/** A piece starts to build this far beyond the right edge of the view. */
export const LEAD = 0.6;
/** The stretch along which a piece breaks up, in cells. */
export const DSPAN = 2.6;
/** Pieces do not all land at once: each settles up to this much later than the front reaches it. */
export const J_MAX = 0.9;
/** Chunks are prepared this far beyond the right edge of the view... */
export const PREPARE_AHEAD = 10;
/** ...and one prepared too far ahead (the view moved back) is only let go this much further out, so an edge that wavers does not load and unload. */
export const HYSTERESIS = 8;
/** Chunks prepared in one frame, unless one is about to be shown. */
export const PREPARE_PER_FRAME = 1;
/** A chunk this close to the building front is prepared at once, whatever the frame's allowance. */
const URGENT = 2;
/** A move of the player by more than this in one frame is a jump (a restart, a checkpoint, a new track), not travel. */
const JUMP = 12;
/** A move back by more than this is a jump too. Less is slack: the fronts stay where they are. */
const BACK = 1;
/** After a jump the breaking front starts off screen and closes on the player at this many cells per cell travelled. */
const CATCH_UP = 2.5;

export const ChunkState = { Free: 0, Ready: 1, Building: 2, Live: 3, Dissolving: 4 } as const;
export const CHUNK_STATE_NAME = ['free', 'ready', 'building', 'live', 'dissolving'] as const;

/** Per-entry marks: seen while still in the air, has landed, has broken up. */
export const SEEN_MOVING = 1;
export const LANDED = 2;
export const BROKEN = 4;

/**
 * A growable list of entries: an id, one extra whole number, a byte of marks, and the two positions that decide its
 * progress. `from` is where the settled front must be for the entry to be in place; `to` is where the breaking front
 * starts on it. Both are worked out once, when the chunk is prepared. Cleared and refilled, never reallocated once
 * large enough.
 */
export class IdList {
  ids = new Int32Array(8);
  aux = new Int32Array(8);
  marks = new Uint8Array(8);
  from = new Float64Array(8);
  to = new Float64Array(8);
  n = 0;

  clear(): void { this.n = 0; }

  push(id: number, aux: number, from: number, to: number): void {
    if (this.n === this.ids.length) {
      const size = this.n * 2;
      const ids = new Int32Array(size); ids.set(this.ids); this.ids = ids;
      const more = new Int32Array(size); more.set(this.aux); this.aux = more;
      const marks = new Uint8Array(size); marks.set(this.marks); this.marks = marks;
      const from2 = new Float64Array(size); from2.set(this.from); this.from = from2;
      const to2 = new Float64Array(size); to2.set(this.to); this.to = to2;
    }
    const i = this.n++;
    this.ids[i] = id; this.aux[i] = aux; this.marks[i] = 0; this.from[i] = from; this.to[i] = to;
  }
}

/** One stretch of a track, prepared for drawing. Instances are pooled: the fields are refilled, the lists reused. */
export class Chunk {
  /** Stable identity: the track's id and the chunk's place along it. The same stretch of the same track always has the same two. */
  track = '';
  index = -1;
  get key(): string { return `${this.track}#${this.index}`; }
  /** World-space bounds in cells. */
  x0 = 0;
  x1 = 0;
  state: number = ChunkState.Free;
  /**
   * The track's collision index covers this stretch. It always does: the index is built for the whole track when
   * it is opened and is never streamed. It is recorded here so that a chunk can never be shown without it.
   */
  gameplayReady = false;
  /** Short solids (blocks, slabs) that start in this chunk. */
  readonly solids = new IdList();
  /** Long solids (ground, ceilings) that pass through this chunk; drawn once whichever chunk meets them first. */
  readonly spans = new IdList();
  /** Tiles of long solids that start in this chunk: the solid's id and the tile's number along it. */
  readonly tiles = new IdList();
  /** Spikes and saws. */
  readonly hazards = new IdList();
  /** Pads, orbs, gates and shards. */
  readonly items = new IdList();
  /** Marks of the beat ruler on the ground: the half-beat each stands for, and its place along the track in 1/1024 cell. */
  readonly ticks = new IdList();
  /** The furthest any entry waits before it is in place, as a position of the settled front. */
  settleAt = 0;
  /** Where the breaking front first reaches an entry, and where the last entry is gone. */
  breakAt = 0;
  goneAt = 0;
  /** Entries in all lists. */
  size = 0;
}

const hash01 = (id: number, salt: number): number => ((Math.imul(id * 31 + salt, 2654435761) >>> 9) & 0xffff) / 0xffff;

/** How much later than the front a piece settles, by what it is: structure first, then hazards, then what the player presses. */
export function settleDelay(o: Obj): number {
  const h = hash01(o.id, 1);
  if (o.kind === Kind.Solid) return h * 0.4;
  if (o.kind === Kind.Spike || o.kind === Kind.Saw) return 0.3 + h * 0.4;
  return 0.4 + h * 0.5;
}
/** How much later than the front a piece starts to break. */
export const breakDelay = (o: Obj): number => hash01(o.id, 2) * 0.5;
/** A number in 0..1 that is always the same for the same piece: for the height it falls from and the like. */
export const pieceSeed = (id: number, salt = 3): number => hash01(id, salt);

/** Tiles a long solid is cut into. The cuts are whole cells from its left edge, so the cell grid drawn inside a block lines up across them. */
export const tileCount = (o: Obj): number => Math.max(1, Math.round((o.x1 - o.x0) / TILE));
export const tileLeft = (o: Obj, k: number): number => o.x0 + k * TILE;
export const tileRight = (o: Obj, k: number, n: number): number => (k === n - 1 ? o.x1 : o.x0 + (k + 1) * TILE);
/** A piece that moves is one piece however long it is: only what stays put is cut into tiles. */
export const isLong = (o: Obj): boolean => o.kind === Kind.Solid && !o.dyn && o.x1 - o.x0 > LONG;

/** The stretch of the track a piece occupies for streaming: it starts to build as its left edge comes up and to break once its right edge is behind. */
export function pieceLeft(o: Obj, gateX: Float64Array): number {
  // A piece that moves, a zone and a plate take up their whole box: for a moving piece that is everywhere it can be.
  if (o.dyn || o.kind === Kind.Zone || o.kind === Kind.Trigger) return o.x0;
  return o.kind === Kind.Solid || o.kind === Kind.Saw ? o.x0 : o.kind === Kind.Spike ? o.x - 0.5 : o.kind === Kind.Gate ? gateX[o.id] - 0.6 : o.x - 0.7;
}
export function pieceRight(o: Obj, gateX: Float64Array): number {
  if (o.dyn || o.kind === Kind.Zone || o.kind === Kind.Trigger) return o.x1;
  return o.kind === Kind.Solid || o.kind === Kind.Saw ? o.x1 : o.kind === Kind.Spike ? o.x + 0.5 : o.kind === Kind.Gate ? gateX[o.id] + 0.6 : o.x + 0.7;
}

/** Ruler marks keep their place in whole 1/1024ths of a cell: far finer than a pixel. */
export const TICK_UNIT = 1024;

export interface StreamView {
  level: Level;
  /** True to show the track without building or breaking it: only what is drawn is still limited to what is near. */
  still: boolean;
  /** The player's centre along the track. */
  focus: number;
  /** Edges of the camera's view. */
  left: number;
  right: number;
}

export interface StreamStats {
  /** Chunks the track has in all, and how many are held now, by state. */
  total: number;
  loaded: number;
  ready: number;
  building: number;
  live: number;
  dissolving: number;
  /** Entries (objects, tiles, ruler marks) in the chunks held now. */
  entries: number;
  /** Counted since the stream was made. */
  prepared: number;
  released: number;
  /** Prepared at once because they were about to be shown, instead of in a frame's allowance. */
  urgent: number;
  /** Times the player jumped (restart, checkpoint, new track) and the stream started over. */
  resets: number;
  /** Chunk objects ever made: the pool's size. */
  pool: number;
  /** Most chunks held at once. */
  peak: number;
}

export class WorldStream {
  level: Level | null = null;
  /** Where pieces start to build, and where they are in place. */
  F = 0;
  G = 0;
  /** Where pieces start to break. They are gone `DSPAN` further back. */
  D = 0;
  /** The furthest along the track the player has been since the stream last started over. */
  focus = 0;
  /** Chunks held now, in track order. */
  readonly loaded: Chunk[] = [];
  readonly stats: StreamStats = {
    total: 0, loaded: 0, ready: 0, building: 0, live: 0, dissolving: 0, entries: 0,
    prepared: 0, released: 0, urgent: 0, resets: 0, pool: 0, peak: 0,
  };

  private readonly pool: Chunk[] = [];
  private originX = 0;
  private count = 0;
  private d0 = 0;
  private focus0 = 0;
  /** Chunks below this index have been taken apart and are not prepared again until the player jumps. */
  private releasedBelow = 0;
  private seen = new Int32Array(0);
  private stamp = 0;
  private still = false;
  /** Scratch for `prepare`. */
  private settle = 0;
  private first = 0;
  private last = 0;

  /** Left edge of chunk `i`. */
  chunkX(i: number): number { return this.originX + i * CHUNK; }
  private indexOf(x: number): number { return Math.floor((x - this.originX) / CHUNK); }

  /** How far a piece that waits for the settled front at `xb` is through being built: 0 not started, 1 in place. */
  build(xb: number): number {
    return xb <= this.G ? 1 : xb >= this.F ? 0 : (this.F - xb) / (this.F - this.G);
  }

  /** How far a piece the breaking front reaches at `xd` is through breaking up: 0 whole, 1 gone. */
  dissolve(xd: number): number {
    return xd >= this.D ? 0 : this.D - xd >= DSPAN ? 1 : (this.D - xd) / DSPAN;
  }

  /** Everything between these two positions is fully built and unbroken, whatever it is. */
  get safeFrom(): number { return this.D; }
  get safeTo(): number { return this.G - J_MAX; }

  /** Lets every chunk go. The next `update` starts over. */
  clear(): void {
    while (this.loaded.length > 0) this.release(this.loaded.pop()!);
    this.level = null;
  }

  /** Call once a frame, before drawing. Moves the fronts, prepares chunks ahead and releases chunks behind. */
  update(v: StreamView): void {
    const L = v.level;
    if (L !== this.level || v.still !== this.still || v.focus < this.focus - BACK || v.focus > this.focus + JUMP) this.reset(v);
    // The furthest the player has been. A small step back (a pause shows the player where the simulation has it,
    // a hair behind where the last frame drew it) is not a restart and undoes nothing.
    if (v.focus > this.focus) this.focus = v.focus;
    if (v.still) {
      // Nothing builds and nothing breaks: the building fronts are out of reach and the breaking front stays off screen.
      this.F = this.G = Infinity;
      this.D = Math.max(this.D, Math.min(v.left - 1.5, this.focus - SAFE_BEHIND));
    } else {
      this.fronts(v);
    }
    this.stream(v);
  }

  private fronts(v: StreamView): void {

    // The fronts. Each is the furthest it has ever been: a view that moves back (a zoom, a shake) undoes nothing.
    const ahead = v.right - v.focus;
    const band = Math.min(3, Math.max(2.2, ahead * 0.2));
    this.F = Math.max(this.F, v.right + LEAD);
    this.G = Math.max(this.G, v.right - band, this.focus + SAFE_AHEAD + J_MAX);
    if (this.F < this.G + 1) this.F = this.G + 1;
    this.D = Math.max(this.D, Math.min(this.focus - SAFE_BEHIND, this.d0 + CATCH_UP * (this.focus - this.focus0)));
  }

  private stream(v: StreamView): void {
    const L = v.level;
    // Behind: a chunk whose last piece is gone is released.
    const held = this.loaded;
    while (held.length > 0 && held[0].goneAt <= this.D) {
      this.releasedBelow = held[0].index + 1;
      this.release(held.shift()!);
    }
    // Ahead: one too far out is let go, but only well past where it would be prepared.
    while (held.length > 0 && held[held.length - 1].x0 > v.right + PREPARE_AHEAD + HYSTERESIS) this.release(held.pop()!);

    // Prepare what is coming, a little each frame. Only a chunk about to be shown is prepared whatever the allowance.
    const want = Math.min(this.count - 1, this.indexOf(v.right + PREPARE_AHEAD));
    let next = held.length > 0 ? held[held.length - 1].index + 1 : Math.max(this.releasedBelow, 0);
    let allowance = PREPARE_PER_FRAME;
    while (next <= want) {
      const urgent = this.chunkX(next) < (v.still ? v.right + LEAD : this.F) + URGENT;
      if (!urgent && allowance <= 0) break;
      if (urgent) this.stats.urgent++; else allowance--;
      const c = this.prepare(L, next++);
      // A chunk with nothing left to show (it lies wholly behind the breaking front) is not held.
      if (held.length === 0 && c.goneAt <= this.D) { this.releasedBelow = c.index + 1; this.release(c); } else held.push(c);
    }

    const s = this.stats;
    s.loaded = held.length; s.ready = s.building = s.live = s.dissolving = s.entries = 0;
    for (let i = 0; i < held.length; i++) {
      const c = held[i];
      c.state = this.D > c.breakAt ? ChunkState.Dissolving : this.G >= c.settleAt ? ChunkState.Live : this.F > c.x0 ? ChunkState.Building : ChunkState.Ready;
      if (c.state === ChunkState.Dissolving) s.dissolving++; else if (c.state === ChunkState.Live) s.live++; else if (c.state === ChunkState.Building) s.building++; else s.ready++;
      s.entries += c.size;
    }
    if (held.length > s.peak) s.peak = held.length;
  }

  /** The player is somewhere new: everything in view is simply there, and the fronts start from the edges of the view. */
  private reset(v: StreamView): void {
    const L = v.level;
    while (this.loaded.length > 0) this.release(this.loaded.pop()!);
    if (L !== this.level) {
      this.level = L;
      this.originX = L.bucketOrigin * BUCKET;
      this.count = Math.ceil(L.buckets.length / CHUNK_BUCKETS);
      if (this.seen.length < L.objs.length) this.seen = new Int32Array(L.objs.length);
      this.stats.total = this.count;
    }
    this.stats.resets++;
    this.still = v.still;
    this.focus = this.focus0 = v.focus;
    this.F = this.G = v.right + LEAD;
    this.d0 = this.D = Math.min(v.left - 1.5, v.focus - SAFE_BEHIND);
    // One chunk further back than the front: a piece that starts in it can still reach past the front.
    this.releasedBelow = Math.max(0, this.indexOf(this.D - DSPAN) - 1);
  }

  private release(c: Chunk): void {
    c.state = ChunkState.Free;
    c.gameplayReady = false;
    this.pool.push(c);
    this.stats.released++;
  }

  private note(from: number, to: number): void {
    if (from > this.settle) this.settle = from;
    if (to < this.first) this.first = to;
    if (to > this.last) this.last = to;
  }

  /** Fills a chunk from the track. The track is only read. */
  private prepare(L: Level, index: number): Chunk {
    let c = this.pool.pop();
    if (!c) { c = new Chunk(); this.stats.pool++; }
    const x0 = this.chunkX(index);
    const x1 = x0 + CHUNK;
    c.index = index; c.track = L.meta.id; c.x0 = x0; c.x1 = x1;
    c.solids.clear(); c.spans.clear(); c.tiles.clear(); c.hazards.clear(); c.items.clear(); c.ticks.clear();
    this.settle = x0; this.first = Infinity; this.last = -Infinity;
    const gates = gateLayout(L).x;
    const stamp = ++this.stamp;
    const b0 = index * CHUNK_BUCKETS;
    const b1 = Math.min(L.buckets.length, b0 + CHUNK_BUCKETS);
    for (let b = b0; b < b1; b++) {
      const list = L.buckets[b];
      for (let i = 0; i < list.length; i++) {
        const o = L.objs[list[i]];
        if (this.seen[o.id] === stamp) continue;
        this.seen[o.id] = stamp;
        if (isLong(o)) {
          c.spans.push(o.id, 0, o.x0, o.x1);
          const n = tileCount(o);
          for (let k = Math.max(0, Math.ceil((x0 - o.x0) / TILE)); k < n && tileLeft(o, k) < x1; k++) {
            const left = tileLeft(o, k), right = tileRight(o, k, n);
            c.tiles.push(o.id, k, left, right);
            this.note(left, right);
          }
          continue;
        }
        // Everything else belongs to the chunk its left edge is in, so it is listed exactly once along the track.
        if (o.x0 < x0 && index > 0) continue;
        const from = pieceLeft(o, gates) + settleDelay(o), to = pieceRight(o, gates) + breakDelay(o);
        (o.kind === Kind.Solid ? c.solids : o.kind === Kind.Spike || o.kind === Kind.Saw ? c.hazards : c.items).push(o.id, 0, from, to);
        this.note(from, to);
      }
    }
    // The beat ruler: a mark on the ground every half beat, where there is ground.
    const k0 = Math.max(0, Math.ceil(beatAtX(L, x0) * 2 - 1e-9));
    const k1 = Math.min(L.endBeat * 2, Math.ceil(beatAtX(L, x1) * 2 - 1e-9) - 1);
    for (let k = k0; k <= k1; k++) {
      const x = xAtBeat(L, k / 2);
      let inPit = false;
      for (const pit of L.pits) if (x > pit[0] - 0.1 && x < pit[1] + 0.1) { inPit = true; break; }
      if (!inPit) c.ticks.push(k, Math.round(x * TICK_UNIT), x + 0.3, x + 0.3);
    }
    c.size = c.solids.n + c.tiles.n + c.hazards.n + c.items.n + c.ticks.n;
    c.settleAt = this.settle;
    c.breakAt = this.first === Infinity ? x0 : this.first;
    c.goneAt = (this.last === -Infinity ? x1 : Math.max(this.last, x1)) + DSPAN;
    // The collision index is whole and was built with the track. Checked, not assumed: a chunk past the end of it would have nothing to stand on.
    c.gameplayReady = b0 < L.buckets.length && L.objs.length > 0;
    c.state = ChunkState.Ready;
    this.stats.prepared++;
    return c;
  }
}

/** Whether a solid is ground: it is drawn differently and its ruler marks follow it. */
export const isGround = (o: Obj): boolean => o.kind === Kind.Solid && o.style === Style.Ground;
