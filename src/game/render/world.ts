import { mix, pack, type RGB } from '../../engine/gfx/color.ts';
import { Lit, Shape, type Renderer } from '../../engine/gfx/renderer.ts';
import { TAU } from '../../engine/math.ts';
import { PShape, type ParticleInit, type Particles } from '../../engine/particles.ts';
import { Gate, Kind, Orb, Pad, Style } from '../sim/constants.ts';
import type { Level, Obj } from '../sim/level.ts';
import {
  BROKEN, ChunkState, LANDED, SEEN_MOVING, TICK_UNIT, TILE, WorldStream, pieceLeft, pieceRight, pieceSeed,
  tileCount, tileLeft, tileRight, type IdList,
} from '../world/stream.ts';
import { sawCenter } from '../sim/sim.ts';
import { gateLayout, type GateLayout } from './gates.ts';
import type { Palette } from './theme.ts';

const YELLOW: RGB = [1, 0.86, 0.26];
const BLUE: RGB = [0.3, 0.8, 1];
const GREEN: RGB = [0.45, 1, 0.5];
const PINK: RGB = [1, 0.42, 0.84];
const ORANGE: RGB = [1, 0.6, 0.2];
const WHITE: RGB = [1, 1, 1];
const DARK: RGB = [0.02, 0.03, 0.06];
const TEAL: RGB = [0.3, 1, 0.86];
const VIOLET: RGB = [0.74, 0.56, 1];

export function gateColor(sub: number, v: number): RGB {
  switch (sub) {
    case Gate.Cube: return GREEN;
    case Gate.Ship: return PINK;
    case Gate.Wave: return BLUE;
    case Gate.Flip: return YELLOW;
    case Gate.Unflip: return BLUE;
    case Gate.Mini: case Gate.Big: return TEAL;
    case Gate.Dual: case Gate.Solo: return VIOLET;
    default: return v >= 1.45 ? PINK : v >= 1.2 ? ORANGE : GREEN;
  }
}
export const padColor = (sub: number): RGB => (sub === Pad.Gravity ? BLUE : YELLOW);
export const orbColor = (sub: number): RGB => (sub === Orb.Gravity ? BLUE : YELLOW);

export interface WorldView {
  level: Level;
  /** Per-attempt consumption flags (pads, orbs, shards). */
  used: Uint8Array;
  beat: number;
  time: number;
  pulse: number;
  left: number;
  right: number;
  palette: Palette;
  /** The player's centre along the track: the world is built ahead of it and taken apart behind it. */
  focus: number;
  /** False to build and break the track as the player moves; true to show everything in view as it is. */
  still: boolean;
  /** How much the building and breaking show: 0 fades only (reduced motion), 1 moves, 2 also trails light and sparks. */
  detail: number;
}

const tmp = { x: 0, y: 0 };

/** How far above its place a piece starts, in cells; up to twice this. */
const DROP = 3.2;

/**
 * The pen. Every instance of the track goes through `put`, which moves, fades and lights the piece being drawn as
 * the pen stands, and leaves out what lies outside the view (object-level culling).
 */
const PY = 0, PA = 1, PG = 2, PROT = 3, PL = 4, PR = 5;
/** Offset in y, alpha, glow, rotation, and the left and right edges of the view. Kept in one typed array so that setting them makes no garbage. */
const pen = new Float64Array([0, 1, 1, 0, 0, 0]);
let culled = 0;
const fade = (c: number, a: number): number => ((((c >>> 24) * a) << 24) | (c & 0xffffff)) >>> 0;
function put(r: Renderer, shape: number, x: number, y: number, hw: number, hh: number, rot: number,
  fill: number, line: number, stroke = 0, glowR = 0, glowS = 0, p1 = 0): void {
  const reach = (rot === 0 ? hw : hw + hh) + glowR + 0.1;
  if (x + reach < pen[PL] || x - reach > pen[PR]) { culled++; return; }
  if (pen[PA] >= 1) r.shape(shape, x, y + pen[PY], hw, hh, rot, fill, line, stroke, glowR, glowS * pen[PG], p1);
  else if (pen[PA] > 0.004) r.shape(shape, x, y + pen[PY], hw, hh, rot, fade(fill, pen[PA]), fade(line, pen[PA]), stroke, glowR, glowS * pen[PG] * pen[PA], p1);
}

/** One particle description, refilled for every fragment: nothing is allocated to shed them. */
const FRAG: ParticleInit = { x: 0, y: 0, vx: 0, vy: 0, life: 0, size: 0, grow: 0, r: 0, g: 0, b: 0, shape: 0, drag: 0, gravity: 0, rot: 0, spin: 0, alpha: 1 };
/** `base` fragments at full density; a fraction is a chance. */
function fragmentCount(base: number, density: number): number {
  const want = base * density;
  const whole = Math.floor(want);
  return whole + (Math.random() < want - whole ? 1 : 0);
}

export interface WorldDrawStats {
  /** Instances left out because they lay outside the view. */
  culled: number;
  /** Pieces being built or broken this frame. */
  moving: number;
  /** Fragments and sparks shed this frame. */
  fragments: number;
}
const c0: RGB = [0, 0, 0];
const c1: RGB = [0, 0, 0];

/**
 * Draws the track from the chunks the world stream holds: only what is near the player is looked at at all,
 * and only what reaches into the view is drawn. Three passes keep a stable paint order.
 */
export class WorldRenderer {
  /** Which chunks of the track are held, and how far each piece is through being built or broken. */
  readonly stream = new WorldStream();
  readonly stats: WorldDrawStats = { culled: 0, moving: 0, fragments: 0 };
  private particles: Particles | null = null;
  private detail = 2;
  private view!: WorldView;
  private groundFill = 0;
  private accent = 0;
  private accentSoft = 0;
  private blockFill = 0;
  private slabFill = 0;
  private glow = 0;
  /** First and last tile of each long solid that are in place this frame. */
  private lo = new Int32Array(0);
  private hi = new Int32Array(0);
  private seen = new Int32Array(0);
  private stamp = 0;
  private level: Level | null = null;
  /** Where each gate is drawn, by object id: gates that act at the same place stand side by side (see gates.ts). */
  private gates: GateLayout = { x: new Float64Array(0), y: new Float64Array(0) };

  /** Call when the particle pool is known: pieces that break up behind the player shed fragments into it. */
  attach(particles: Particles): void { this.particles = particles; }

  /** Forget what is held: the next frame prepares the view afresh. */
  reset(): void { this.stream.clear(); }

  draw(r: Renderer, v: WorldView): void {
    const L = v.level;
    if (this.level !== L) {
      this.level = L;
      this.gates = gateLayout(L);
      this.seen = new Int32Array(L.objs.length);
      this.lo = new Int32Array(L.objs.length);
      this.hi = new Int32Array(L.objs.length);
      this.stamp = 0;
    }
    const st = this.stream;
    st.update(v);
    this.detail = v.still ? 0 : v.detail;
    this.view = v;
    pen[PL] = v.left; pen[PR] = v.right; pen[PY] = 0; pen[PA] = 1; pen[PG] = 1;
    const stats = this.stats;
    stats.culled = 0; stats.moving = 0; stats.fragments = 0;

    const p = v.palette;
    const pulse = v.pulse;
    const groundFill = pack(mix(p.sky0, p.sky1, 0.22, c0));
    const accent = pack(p.accent);
    const accentSoft = pack(p.accent, 0.16);
    const blockFill = pack(mix(p.sky0, p.accent, 0.09, c0), 0.94);
    const slabFill = pack(mix(p.sky0, p.accent, 0.2, c0), 0.96);
    const hazard = pack(p.hazard);
    const hazardFill = pack(mix(DARK, p.hazard, 0.16, c0));
    const glow = 0.28 + pulse * 0.35;
    this.groundFill = groundFill; this.accent = accent; this.accentSoft = accentSoft;
    this.blockFill = blockFill; this.slabFill = slabFill; this.glow = glow;

    const held = st.loaded;
    const objs = L.objs;
    const gx = this.gates.x;
    // Chunk-level culling: a chunk nothing of which has started to build is not looked at.
    let n = held.length;
    while (n > 0 && held[n - 1].state === ChunkState.Ready) n--;

    // ── Pass 1: ground and structure ─────────────────────────────────────
    // The floor goes first, with its line and the shade under it, and is drawn before anything stands on it: within
    // one batch the renderer draws lit shapes under unlit ones, and a block must cover the glow of the line it is on.
    this.structure(r, st, n, v, true);
    r.layer();
    this.structure(r, st, n, v, false);
    pen[PY] = 0; pen[PG] = 1;

    // Beat ruler along the ground: the level's rhythm made visible.
    for (let ci = 0; ci < n; ci++) {
      const ticks = held[ci].ticks;
      for (let i = 0; i < ticks.n; i++) {
        const k = ticks.ids[i];
        pen[PA] = st.build(ticks.from[i]) * (1 - st.dissolve(ticks.to[i]));
        if (pen[PA] <= 0) continue;
        const x = ticks.aux[i] / TICK_UNIT;
        const bar = k % 8 === 0;
        const whole = k % 2 === 0;
        const near = Math.max(0, 1 - Math.abs(k / 2 - v.beat) * 1.4);
        const a = (whole ? (bar ? 0.75 : 0.42) : 0.16) + near * 0.5;
        const hh = bar ? 0.26 : whole ? 0.15 : 0.07;
        put(r, Shape.Box, x, -0.2 - hh, 0.03, hh, 0, pack(p.accent, Math.min(1, a)), accent, 0, 0.2, near * 0.6);
      }
    }

    // ── Pass 2: hazards ──────────────────────────────────────────────────
    for (let ci = 0; ci < n; ci++) {
      const list = held[ci].hazards;
      for (let i = 0; i < list.n; i++) {
        const xb = list.from[i];
        const t = st.build(xb), u = st.dissolve(list.to[i]);
        if (t <= 0 || u >= 1) continue;
        const o = objs[list.ids[i]];
        if (u > 0 && (list.marks[i] & BROKEN) === 0) { list.marks[i] |= BROKEN; this.shed(pieceLeft(o, gx), pieceRight(o, gx), o.y - 0.4, o.y + 0.4, p.hazard, 2); }
        this.pose(t, u, o.id);
        if (o.kind === Kind.Spike) {
          this.land(list, i, t, xb, o.x, o.y - o.h / 2, 0.44, p.hazard);
          put(r, Shape.Tri, o.x, o.y, 0.44, o.h / 2 - 0.03, (o.sub === 1 ? Math.PI : 0) + pen[PROT],
            hazardFill, hazard, 0.07, 0.3, 0.32 + pulse * 0.25, 0.03);
          this.streak(r, t, o.x, o.y + o.h / 2, 0.3, p.hazard);
        } else {
          this.saw(r, o, v, hazardFill, hazard, p.hazard);
        }
      }
    }

    // ── Pass 3: interactive objects ──────────────────────────────────────
    for (let ci = 0; ci < n; ci++) {
      const list = held[ci].items;
      for (let i = 0; i < list.n; i++) {
        const t = st.build(list.from[i]), u = st.dissolve(list.to[i]);
        if (t <= 0 || u >= 1) continue;
        const o = objs[list.ids[i]];
        const taken = o.kind !== Kind.Gate && v.used[o.slot] !== 0;
        if (u > 0 && (list.marks[i] & BROKEN) === 0) {
          list.marks[i] |= BROKEN;
          if (!taken) this.shed(pieceLeft(o, gx), pieceRight(o, gx), o.y - 0.3, o.y + 0.3, o.kind === Kind.Gate ? gateColor(o.sub, o.v) : o.kind === Kind.Shard ? WHITE : o.kind === Kind.Pad ? padColor(o.sub) : orbColor(o.sub), 2);
        }
        this.pose(t, u, o.id);
        switch (o.kind) {
          case Kind.Pad: this.pad(r, o, v); break;
          case Kind.Orb: this.orb(r, o, v); break;
          case Kind.Gate: this.gate(r, o, v); break;
          case Kind.Shard: this.shard(r, o, v); break;
        }
      }
    }
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
    stats.culled = culled; culled = 0;

    // Finish line.
    if (v.right > L.endX - 4) {
      const x = L.endX + 1.5;
      r.shape(Shape.Fade, x - 1.5, 6, 12, 1.5, -Math.PI / 2, pack(p.accent, 0.22), 0, 0, 0, 0, 1.4);
      r.shape(Shape.Box, x, 6, 0.09, 14, 0, pack(WHITE), accent, 0, 2.6, 0.8 + pulse * 0.4);
      for (let i = 1; i <= 3; i++) {
        r.shape(Shape.Box, x + i * 0.55, 6, 0.03, 14, 0, pack(p.accent, 0.5 / i), accent, 0, 0.3, 0.3 / i);
      }
    }
  }


  /**
   * The solids of the chunks in view: the floor when `ground` is set, everything else when it is not.
   * A long solid is one piece between the two fronts, and tiles where it is being built or broken.
   */
  private structure(r: Renderer, st: WorldStream, n: number, v: WorldView, ground: boolean): void {
    // What is in place is drawn as it is: the pen may still stand as the last moving piece left it.
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
    // A long solid is one piece between the two fronts, and tiles where it is being built or broken.
    const stamp = ++this.stamp;
    const held = st.loaded;
    const objs = v.level.objs;
    const p = v.palette;
    for (let ci = 0; ci < n; ci++) {
      const spans = held[ci].spans;
      for (let i = 0; i < spans.n; i++) {
        const o = objs[spans.ids[i]];
        if ((o.style === Style.Ground) !== ground || this.seen[o.id] === stamp) continue;
        this.seen[o.id] = stamp;
        const count = tileCount(o);
        const from = Math.max(st.D, v.left - 1), to = Math.min(st.G, v.right + 1);
        const lo = Math.max(0, Math.min(count - 1, Math.floor((from - o.x0) / TILE)));
        const hi = Math.min(count - 1, Math.floor((to - o.x0) / TILE));
        this.lo[o.id] = lo; this.hi[o.id] = hi;
        if (hi < lo || tileRight(o, lo, count) < from) { this.lo[o.id] = count; this.hi[o.id] = hi < lo ? hi : count; continue; }
        this.solid(r, o, tileLeft(o, lo), tileRight(o, hi, count), 0);
      }
    }
    for (let ci = 0; ci < n; ci++) {
      const c = held[ci];
      const tiles = c.tiles;
      for (let i = 0; i < tiles.n; i++) {
        const id = tiles.ids[i];
        const k = tiles.aux[i];
        const x0 = tiles.from[i], x1 = tiles.to[i];
        let t = 1, u = 0;
        if (k < this.lo[id]) u = st.dissolve(x1);
        else if (k > this.hi[id]) t = st.build(x0);
        else continue;
        if (t <= 0 || u >= 1) continue;
        const o = objs[id];
        if ((o.style === Style.Ground) !== ground) continue;
        if (u > 0 && (tiles.marks[i] & BROKEN) === 0) { tiles.marks[i] |= BROKEN; this.shed(x0, x1, o.y - o.h / 2, o.y + o.h / 2, p.accent, 2); }
        this.pose(t, u, o.id * 131 + k);
        this.solid(r, o, x0, x1, pen[PROT]);
        this.streak(r, t, (x0 + x1) / 2, o.y + o.h / 2, (x1 - x0) / 2, p.accent);
      }
      const solids = c.solids;
      for (let i = 0; i < solids.n; i++) {
        const xb = solids.from[i];
        const t = st.build(xb), u = st.dissolve(solids.to[i]);
        if (t <= 0 || u >= 1) continue;
        const o = objs[solids.ids[i]];
        if ((o.style === Style.Ground) !== ground) continue;
        if (u > 0 && (solids.marks[i] & BROKEN) === 0) { solids.marks[i] |= BROKEN; this.shed(o.x0, o.x1, o.y - o.h / 2, o.y + o.h / 2, p.accent, 3); }
        this.pose(t, u, o.id);
        this.land(solids, i, t, xb, o.x, o.y - o.h / 2, o.w / 2, p.accent);
        this.solid(r, o, o.x0, o.x1, pen[PROT]);
        this.streak(r, t, o.x, o.y + o.h / 2, o.w / 2, p.accent);
      }
    }
  }

  /** One solid, or the stretch of a long one from `x0` to `x1`, as the pen stands. */
  private solid(r: Renderer, o: Obj, x0: number, x1: number, rot: number): void {
    const x = (x0 + x1) / 2, hw = (x1 - x0) / 2, hh = o.h / 2;
    if (o.style === Style.Ground) {
      // The floor: its far edge is the track line, and it comes towards the eye below that.
      put(r, Shape.Floor, x, o.y, hw, hh, rot, this.groundFill, this.accent);
      put(r, Shape.Fade, x, -1.3, hw, 1.3, rot, this.accentSoft, 0, 0, 0, 0, 1.6);
      put(r, Shape.Box, x, -0.035, hw, 0.035, rot, this.accent, this.accent, 0, 0.55, 0.45 + this.view.pulse * 0.5);
    } else if (o.style === Style.Slab) {
      put(r, Shape.Box + Lit, x, o.y, hw, hh, rot, this.slabFill, this.accent, 0.07, 0.4, this.glow + 0.1, 0.12);
    } else {
      put(r, Shape.Block + Lit, x, o.y, hw, hh, rot, this.blockFill, this.accent, 0.06, 0.35, this.glow, 0.05);
    }
  }

  /**
   * Sets the pen for a piece `t` of the way through being built and `u` of the way through breaking up.
   * A piece comes down from above and slows into its place; a broken one tips, drops and fades.
   * With reduced motion (`detail` 0) nothing moves: pieces only fade in and out.
   */
  private pose(t: number, u: number, seedOf: number): void {
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
    if (t >= 1 && u <= 0) {
      return;
    }
    this.stats.moving++;
    if (this.detail === 0) {
      pen[PA] = t < 1 ? t : 1 - u;
      return;
    }
    const seed = pieceSeed(seedOf);
    if (t < 1) {
      const q = 1 - t;
      pen[PY] = q * q * (DROP + DROP * seed);
      pen[PA] = t * 2.5 < 1 ? t * 2.5 : 1;
      if (this.detail > 1) pen[PG] = 1 + q * 1.4;
    } else {
      pen[PY] = -u * u * (1.2 + 1.6 * seed);
      pen[PA] = (1 - u) * (1 - u);
      pen[PROT] = (seed - 0.5) * u * 0.8;
    }
  }

  /** The light a piece trails as it comes down. Only at full detail. */
  private streak(r: Renderer, t: number, x: number, top: number, hw: number, c: RGB): void {
    if (t >= 1 || this.detail < 2) return;
    const q = 1 - t;
    const len = 0.5 + q * 1.8;
    const a = pen[PA]; const g = pen[PG];
    pen[PA] = 1; pen[PG] = 1;
    put(r, Shape.Fade, x, top + len, hw * 0.8, len, Math.PI, pack(c, 0.2 * q * a), 0, 0, 0, 0, 1.4);
    pen[PA] = a; pen[PG] = g;
  }

  /** A piece that was seen coming down has reached its place: a few sparks at its foot, once. At full detail it also glows for a moment. */
  private land(list: IdList, i: number, t: number, xb: number, x: number, foot: number, hw: number, c: RGB): void {
    if (t < 1) { list.marks[i] |= SEEN_MOVING; return; }
    if (this.detail < 2) return;
    const since = this.stream.G - xb;
    if (since < 1.2) pen[PG] = 1 + (1 - since / 1.2) * 0.9;
    if ((list.marks[i] & (SEEN_MOVING | LANDED)) !== SEEN_MOVING) return;
    list.marks[i] |= LANDED;
    const ps = this.particles;
    if (!ps || x < pen[PL] || x > pen[PR]) return;
    const count = fragmentCount(2, ps.density);
    for (let k = 0; k < count; k++) {
      const side = Math.random() * 2 - 1;
      FRAG.x = x + side * hw; FRAG.y = foot;
      FRAG.vx = side * 2.2; FRAG.vy = 0.6 + Math.random() * 1.6;
      FRAG.life = 0.22 + Math.random() * 0.16; FRAG.size = 0.04 + Math.random() * 0.03; FRAG.grow = 0.2;
      FRAG.r = c[0]; FRAG.g = c[1]; FRAG.b = c[2]; FRAG.shape = PShape.Spark;
      FRAG.drag = 3; FRAG.gravity = 5; FRAG.rot = 0; FRAG.spin = 0; FRAG.alpha = 0.9;
      ps.emit(FRAG);
      this.stats.fragments++;
    }
  }

  /** A piece has started to break up: it sheds fragments from the pool, fewer as the effects budget drops and none with reduced motion. */
  private shed(x0: number, x1: number, y0: number, y1: number, c: RGB, base: number): void {
    const ps = this.particles;
    if (!ps || this.detail === 0 || x1 < pen[PL] || x0 > pen[PR]) return;
    const count = fragmentCount(base, ps.density);
    for (let k = 0; k < count; k++) {
      FRAG.x = x0 + Math.random() * (x1 - x0); FRAG.y = y0 + Math.random() * (y1 - y0);
      FRAG.vx = -(0.6 + Math.random() * 2.6); FRAG.vy = Math.random() * 3.4 - 0.8;
      FRAG.life = 0.45 + Math.random() * 0.4; FRAG.size = 0.06 + Math.random() * 0.09; FRAG.grow = 0.2;
      FRAG.r = c[0]; FRAG.g = c[1]; FRAG.b = c[2]; FRAG.shape = PShape.Square;
      FRAG.drag = 1.2; FRAG.gravity = 9; FRAG.rot = Math.random() * TAU; FRAG.spin = (Math.random() - 0.5) * 12; FRAG.alpha = 0.9;
      ps.emit(FRAG);
      this.stats.fragments++;
    }
  }

  /**
   * Something that shines lights what is round it. How much counts for a light when the frame is full is how
   * bright it is and how near the player: what the player is about to reach matters most.
   */
  private glint(r: Renderer, x: number, y: number, radius: number, c: RGB, intensity: number): void {
    if (x < pen[PL] - radius || x > pen[PR] + radius) return;
    const k = intensity * pen[PA];
    const ahead = x - this.view.focus;
    r.light(x, y + pen[PY], radius, 0.9, c, k, k / (1 + Math.abs(ahead - 3) * 0.25));
  }

  private saw(r: Renderer, o: Obj, v: WorldView, fill: number, line: number, hz: RGB): void {
    sawCenter(o, v.beat, tmp);
    this.glint(r, tmp.x, tmp.y, 1.6 + o.v * 1.4, hz, 0.5);
    if (o.mx !== 0 || o.my !== 0) {
      const horizontal = Math.abs(o.mx) > Math.abs(o.my);
      put(r, Shape.Box, o.x, o.y, horizontal ? Math.abs(o.mx) : 0.025, horizontal ? 0.025 : Math.abs(o.my), 0,
        pack(hz, 0.28), 0, 0, 0, 0, 0.02);
    }
    const rad = o.v;
    const dir = o.id % 2 === 0 ? 1 : -1;
    const teeth = Math.round(rad * 7) + 5;
    put(r, Shape.Saw, tmp.x, tmp.y, rad, rad, v.time * 3.4 * dir, fill, line, 0.085, 0.5, 0.36 + v.pulse * 0.3, teeth);
    put(r, Shape.Circle, tmp.x, tmp.y, rad * 0.26, rad * 0.26, 0, pack(hz, 0.9), line, 0, 0.2, 0.3);
  }

  private pad(r: Renderer, o: Obj, v: WorldView): void {
    const col = padColor(o.sub);
    const used = v.used[o.slot] !== 0;
    const ceiling = o.v === 1;
    const c = pack(col, used ? 0.35 : 1);
    const dirY = ceiling ? -1 : 1;
    if (!used) this.glint(r, o.x, o.y + dirY * 0.4, 2.6, col, 0.55 + v.pulse * 0.25);
    if (!used) {
      const beam = 0.7 + v.pulse * 0.35;
      put(r, Shape.Fade, o.x, o.y + dirY * (beam + 0.1), 0.36, beam, ceiling ? 0 : Math.PI, pack(col, 0.3), 0, 0, 0, 0, 1.3);
    }
    put(r, Shape.Box, o.x, o.y, 0.42, 0.11, 0, c, c, 0, 0.5, used ? 0.1 : 0.55 + v.pulse * 0.3, 0.1);
  }

  private orb(r: Renderer, o: Obj, v: WorldView): void {
    const col = orbColor(o.sub);
    const used = v.used[o.slot] !== 0;
    const a = used ? 0.25 : 1;
    const s = used ? 0.7 : 1 + v.pulse * 0.12;
    if (!used) this.glint(r, o.x, o.y, 3.2, col, 0.7 + v.pulse * 0.3);
    put(r, Shape.Circle, o.x, o.y, 0.62 * s, 0.62 * s, 0, 0, pack(col, 0.75 * a), 0.05, 0.3, 0.3 * a);
    put(r, Shape.Circle, o.x, o.y, 0.34 * s, 0.34 * s, 0, pack(col, a), pack(WHITE, a), 0.07, 0.6, 0.6 * a);
    if (o.sub === Orb.Gravity && !used) {
      // Double chevron marks orbs that flip gravity.
      put(r, Shape.Tri, o.x, o.y + 0.07, 0.12, 0.08, 0, pack(DARK), 0);
      put(r, Shape.Tri, o.x, o.y - 0.09, 0.12, 0.08, Math.PI, pack(DARK), 0);
    }
  }

  private gate(r: Renderer, o: Obj, v: WorldView): void {
    const gx = this.gates.x[o.id];
    const gy = this.gates.y[o.id];
    const col = gateColor(o.sub, o.v);
    const line = pack(col);
    const breathe = 0.5 + v.pulse * 0.4;
    this.glint(r, gx, gy, 3.4, col, 0.6 + v.pulse * 0.3);
    put(r, Shape.Box, gx, gy, 0.6, 1.5, 0, pack(col, 0.07), line, 0.09, 0.9, breathe, 0.32);
    const ic = pack(col, 0.95);
    if (o.sub === Gate.Dual || o.sub === Gate.Solo) {
      // The twin's half of the gate, reflected in the mirror line.
      const my = 2 * o.v - gy;
      put(r, Shape.Box, gx, my, 0.6, 1.5, 0, pack(col, 0.07), line, 0.09, 0.9, breathe, 0.32);
      for (const y of [gy, my]) {
        put(r, Shape.Box, gx, y + 0.2, 0.13, 0.13, 0, o.sub === Gate.Dual || y === gy ? ic : 0, line, 0.04, 0.2, 0.4, 0.03);
        put(r, Shape.Box, gx, y, 0.3, 0.025, 0, ic, 0);
        put(r, Shape.Box, gx, y - 0.2, 0.13, 0.13, 0, o.sub === Gate.Dual || y !== gy ? ic : 0, line, 0.04, 0.2, 0.4, 0.03);
      }
      return;
    }
    switch (o.sub) {
      case Gate.Mini:
        // A small body between two arrows closing in on it.
        put(r, Shape.Box, gx, gy, 0.1, 0.1, 0, ic, line, 0, 0.2, 0.4, 0.02);
        put(r, Shape.Tri, gx, gy + 0.4, 0.16, 0.11, Math.PI, ic, line, 0, 0.2, 0.4);
        put(r, Shape.Tri, gx, gy - 0.4, 0.16, 0.11, 0, ic, line, 0, 0.2, 0.4);
        break;
      case Gate.Big:
        // A full-size body between two arrows pushing outwards.
        put(r, Shape.Box, gx, gy, 0.2, 0.2, 0, ic, line, 0, 0.2, 0.4, 0.04);
        put(r, Shape.Tri, gx, gy + 0.48, 0.16, 0.11, 0, ic, line, 0, 0.2, 0.4);
        put(r, Shape.Tri, gx, gy - 0.48, 0.16, 0.11, Math.PI, ic, line, 0, 0.2, 0.4);
        break;
      case Gate.Cube:
        put(r, Shape.Box, gx, gy, 0.2, 0.2, 0, ic, line, 0, 0.2, 0.4, 0.04);
        break;
      case Gate.Ship:
        put(r, Shape.Tri, gx, gy, 0.17, 0.26, -Math.PI / 2, ic, line, 0, 0.2, 0.4, 0.02);
        break;
      case Gate.Wave:
        put(r, Shape.Tri, gx - 0.1, gy + 0.1, 0.13, 0.13, -Math.PI / 4 - Math.PI / 2, ic, line, 0, 0.2, 0.4);
        put(r, Shape.Tri, gx + 0.1, gy - 0.1, 0.13, 0.13, Math.PI / 4 - Math.PI / 2, ic, line, 0, 0.2, 0.4);
        break;
      case Gate.Flip:
        put(r, Shape.Tri, gx, gy + 0.2, 0.2, 0.15, 0, ic, line, 0, 0.2, 0.4);
        put(r, Shape.Tri, gx, gy - 0.15, 0.2, 0.15, 0, ic, line, 0, 0.2, 0.4);
        break;
      case Gate.Unflip:
        put(r, Shape.Tri, gx, gy + 0.15, 0.2, 0.15, Math.PI, ic, line, 0, 0.2, 0.4);
        put(r, Shape.Tri, gx, gy - 0.2, 0.2, 0.15, Math.PI, ic, line, 0, 0.2, 0.4);
        break;
      default: {
        const n = o.v >= 1.45 ? 3 : o.v >= 1.2 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const x = gx + (i - (n - 1) / 2) * 0.26;
          put(r, Shape.Tri, x, gy, 0.2, 0.11, -Math.PI / 2, ic, line, 0, 0.2, 0.4);
        }
      }
    }
  }

  private shard(r: Renderer, o: Obj, v: WorldView): void {
    if (v.used[o.slot] !== 0) return;
    const bob = Math.sin(v.time * 2.4 + o.x) * 0.1;
    this.glint(r, o.x, o.y + bob, 3, WHITE, 0.6);
    const s = 0.3 + v.pulse * 0.05;
    put(r, Shape.Blob, o.x, o.y + bob, 1.3, 1.3, 0, pack(WHITE, 0.3), 0);
    put(r, Shape.Box, o.x, o.y + bob, s, s, Math.PI / 4 + Math.sin(v.time * 1.7 + o.x) * 0.25,
      pack(WHITE, 0.95), pack(mix(WHITE, v.palette.accent2, 0.6, c1)), 0.08, 0.8, 0.9, 0.03);
  }
}
