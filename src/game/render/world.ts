import { mix, pack, type RGB } from '../../engine/gfx/color.ts';
import { Lit, Shape, Solid, type Renderer } from '../../engine/gfx/renderer.ts';
import { TAU } from '../../engine/math.ts';
import { PShape, type ParticleInit, type Particles } from '../../engine/particles.ts';
import { Gate, Kind, Orb, Pad, React, Style, Zone } from '../sim/constants.ts';
import { arrival, placeOf, type Level, type Obj, type Place } from '../sim/level.ts';
import {
  BROKEN, ChunkState, LANDED, SEEN_MOVING, TICK_UNIT, TILE, WorldStream, pieceLeft, pieceRight, pieceSeed,
  tileCount, tileLeft, tileRight, type IdList,
} from '../world/stream.ts';
import { sawCenter } from '../sim/sim.ts';
import { gateLayout, type GateLayout } from './gates.ts';
import type { Palette } from './theme.ts';
import type { TrackLook } from '../scene/scene.ts';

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
  /** The step at which each channel of the track fired in this attempt, or -1 (see `Sim.fired`), and the beats in a step. Left out, nothing has fired. */
  fired?: Int32Array;
  dB?: number;
  /**
   * What the music is doing (3.0, see `world/mood.ts`). Left out, the world looks as it does at a middling level
   * with nothing changing: `intensity` 0.4, the rest 0 and `sweep` -1.
   */
  intensity?: number;
  rise?: number;
  snare?: number;
  sweep?: number;
  /** The zone the player is in (an object's id), or -1. It shows that it has hold of the player. */
  zone?: number;
  /**
   * What the track is made of in the scene it is played in (3.0, see `scene/scene.ts`). Left out, the track is
   * drawn as it was before there were scenes. It changes what solids look like and nothing about where they are.
   */
  scene?: TrackLook | null;
}

const tmp = { x: 0, y: 0 };
/** Where the dynamic piece being drawn is. */
const plc: Place = { dx: 0, dy: 0, there: true, t: 0 };
/** What a zone looks like, by what it does: light gravity, heavy gravity, a push up, a push down. */
const ZONE_LIGHT: RGB = [0.5, 0.95, 1];
const ZONE_HEAVY: RGB = [1, 0.62, 0.3];
const ZONE_UP: RGB = [0.55, 1, 0.6];
const ZONE_DOWN: RGB = [1, 0.5, 0.75];
export function zoneColor(sub: number, v: number): RGB {
  if (sub === Zone.Gravity) return v >= 1 ? ZONE_LIGHT : ZONE_HEAVY;
  return v >= 0 ? ZONE_UP : ZONE_DOWN;
}
/** The parts the solids are drawn in. */
const FLOOR = 0, FLOOR_LINE = 1, BLOCKS = 2;
/** In a scene, the faces of everything that is not floor: all of them before any front, so that no face lies over a front. */
const FACES = 3;
const MAX_STREAKS = 48;

/** How far the dark edge of a hazard reaches beyond it in a scene, in cells. */
export const EDGE = 0.1;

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
  /** The colour of everything that has to do with a channel: what fires it and what answers it. */
  private signal = 0;
  /** The track line's steady glow and how much the beat adds, from the music's intensity. */
  private lineGlow = 0.45;
  private linePulse = 0.5;
  private hazardLine = 0;
  /** The dark edge hazards stand on in a scene (packed colour), or 0 for none. */
  private edge = 0;
  /** First and last tile of each long solid that are in place this frame. */
  private lo = new Int32Array(0);
  private hi = new Int32Array(0);
  private seen = new Int32Array(0);
  private stamp = 0;
  private level: Level | null = null;
  /** Which part of the solids is being drawn (see `structure`). */
  private part = 0;
  /** The streaks of light of this frame: x, y, half width, half length each, and their colours. */
  private readonly streakData = new Float32Array(MAX_STREAKS * 5);
  private readonly streakFill = new Uint32Array(MAX_STREAKS);
  private streaks = 0;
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
    this.signal = pack(p.accent2); this.hazardLine = hazard;
    const level = v.intensity ?? 0.4;
    this.lineGlow = 0.29 + 0.4 * level;
    this.linePulse = 0.3 + 0.5 * level;

    const held = st.loaded;
    const objs = L.objs;
    const gx = this.gates.x;
    // Chunk-level culling: a chunk nothing of which has started to build is not looked at.
    let n = held.length;
    while (n > 0 && held[n - 1].state === ChunkState.Ready) n--;

    // ── Lights ───────────────────────────────────────────────────────────
    // Everything that shines says so before anything is drawn: the floor is drawn first and is lit by all of it.
    if (r.lighting) this.shine(r, st, n, v);

    // ── Pass 1: ground and structure ─────────────────────────────────────
    // The renderer draws in the order given, and every change between lit and emissive shapes is a draw call.
    // So each kind goes in one go: the floor, then its line and the shade under it, then what stands on it,
    // then the light that pieces trail as they come down.
    this.streaks = 0;
    this.structure(r, st, n, v, FLOOR);
    this.structure(r, st, n, v, FLOOR_LINE);
    if (v.scene && r.hasScene && r.solids) this.structure(r, st, n, v, FACES);
    this.structure(r, st, n, v, BLOCKS);
    for (let i = 0, f = this.streakData; i < this.streaks; i++) {
      const k = i * 5;
      r.shape(Shape.Fade, f[k], f[k + 1], f[k + 2], f[k + 3], Math.PI, this.streakFill[i], 0, 0, 0, 0, 1.4);
    }
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
    // What a breaking platform shows on its face: emissive, so it follows the lit pieces in one go.
    if (L.dynamic) this.faces(r, st, n, v);

    // Beat ruler along the ground: the level's rhythm made visible.
    const sweep = this.detail === 0 ? -1 : v.sweep ?? -1;
    const sweepAt = sweep < 0 ? -1 : v.focus - 2 + sweep * (v.right - v.focus + 6);
    const sweepLeft = sweep < 0 ? 0 : 1 - sweep * sweep;
    const snare = this.detail === 0 ? 0 : v.snare ?? 0;
    const rise = this.detail === 0 ? 0 : v.rise ?? 0;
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
        // A new section of the song runs out along the ruler from the player as a front of light; the half beats
        // answer the snare as the track line answers the kick; through a riser every mark stands taller.
        const front = sweepAt < 0 ? 0 : Math.max(0, 1 - Math.abs(x - sweepAt) / 2.5) * sweepLeft;
        const a = (whole ? (bar ? 0.75 : 0.42) : 0.16 + snare * 0.35) + near * 0.5 + front * 0.6;
        const hh = (bar ? 0.26 : whole ? 0.15 : 0.07) * (1 + rise * 0.7 + front * 0.8);
        put(r, Shape.Box, x, -0.2 - hh, 0.03, hh, 0, pack(p.accent, Math.min(1, a)), accent, 0, 0.2, Math.min(1, near * 0.6 + front * 0.7));
      }
    }

    // ── Pass 2: hazards ──────────────────────────────────────────────────
    // In a scene the sky behind a hazard can be as bright as the hazard. Each then stands on a dark edge of its own,
    // a little larger than it is, so that what its outline is seen against is what it was always seen against.
    const edge = v.scene ? v.scene.keyline : 0;
    this.edge = edge;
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
          if (o.dyn) {
            // Where its travel or its channel has put it; not drawn while it is not part of the track.
            this.where(o, v);
            if (!plc.there) {
              // Danger that is about to be there is shown before it can hurt: its outline, in the colour of
              // danger, growing to full size over the last `WARN_BEATS`. Nothing is shown of one whose time is
              // not known, or that has been and gone.
              const k = plc.t < 1 ? this.near(o, v) : 0;
              if (k > 0) {
                put(r, Shape.Tri, o.x + plc.dx, o.y + plc.dy - (o.sub === 1 ? -1 : 1) * (1 - k) * (o.h / 2 - 0.03), 0.44 * (0.4 + 0.6 * k), (o.h / 2 - 0.03) * k,
                  o.sub === 1 ? Math.PI : 0, 0, fade(hazard, 0.35 + 0.65 * k), 0.07, 0, 0.2 + k * 0.4, 0.03);
              }
              continue;
            }
            if (plc.t < 1 && (o.tx !== 0 || o.ty !== 0)) {
              // Danger about to move: where it will be, from `WARN_BEATS` before it starts until it is there.
              const k = this.near(o, v);
              if (k > 0) {
                const e = plc.t * plc.t * (3 - 2 * plc.t);
                put(r, Shape.Tri, o.x + plc.dx + o.tx * (1 - e), o.y + plc.dy + o.ty * (1 - e), 0.44, o.h / 2 - 0.03, o.sub === 1 ? Math.PI : 0,
                  0, fade(hazard, (0.35 + 0.5 * k) * (1 - e * e)), 0.07, 0, 0.2 + k * 0.4, 0.03);
              }
            }
            pen[PY] += plc.dy;
            if (edge !== 0) put(r, Shape.Tri, o.x + plc.dx, o.y, 0.44, o.h / 2 - 0.03, (o.sub === 1 ? Math.PI : 0) + pen[PROT], edge, 0, 0, EDGE + 0.02, 0, 0.03 + EDGE);
            put(r, Shape.Tri, o.x + plc.dx, o.y, 0.44, o.h / 2 - 0.03, (o.sub === 1 ? Math.PI : 0) + pen[PROT],
              hazardFill, hazard, 0.07, 0.3, 0.32 + pulse * 0.25, 0.03);
            continue;
          }
          this.land(list, i, t, xb, o.x, o.y - o.h / 2, 0.44, p.hazard);
          if (edge !== 0) put(r, Shape.Tri, o.x, o.y, 0.44, o.h / 2 - 0.03, (o.sub === 1 ? Math.PI : 0) + pen[PROT], edge, 0, 0, EDGE + 0.02, 0, 0.03 + EDGE);
          put(r, Shape.Tri, o.x, o.y, 0.44, o.h / 2 - 0.03, (o.sub === 1 ? Math.PI : 0) + pen[PROT],
            hazardFill, hazard, 0.07, 0.3, 0.32 + pulse * 0.25, 0.03);
          this.streak(t, o.x, o.y + o.h / 2, 0.3, p.hazard, r);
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
        if (o.kind === Kind.Zone || o.kind === Kind.Trigger) {
          // Regions and what fires a channel fade in and out where they are: a zone that fell into place would be read as a thing.
          pen[PY] = 0; pen[PG] = 1; pen[PROT] = 0; pen[PA] = t * (1 - u);
          if (o.kind === Kind.Zone) this.zone(r, o, v); else this.trigger(r, o, v);
          continue;
        }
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
   * The solids of the chunks in view, one part at a time: the floor's surface, the floor's line and shade, or
   * everything that is not floor. Pieces that break up shed their fragments in the first part that draws them.
   */
  private structure(r: Renderer, st: WorldStream, n: number, v: WorldView, part: number): void {
    const ground = part !== BLOCKS && part !== FACES;
    this.part = part;
    // What is in place is drawn as it is: the pen may still stand as the last moving piece left it.
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
    // A long solid is one piece between the two fronts, and tiles where it is being built or broken.
    const stamp = ++this.stamp;
    const held = st.loaded;
    const objs = v.level.objs;
    const p = v.palette;
    if (part === FLOOR && v.level.dynamic) {
      // Pieces that move come first of all, under the floor: one that sinks below the track line goes into the
      // ground instead of lying on top of it, and shows again where the ground is open. They are lit, as the floor
      // is, so this adds no draw call.
      for (let ci = 0; ci < n; ci++) {
        const solids = held[ci].solids;
        for (let i = 0; i < solids.n; i++) {
          const o = objs[solids.ids[i]];
          if (!o.dyn) continue;
          const t = st.build(solids.from[i]), u = st.dissolve(solids.to[i]);
          if (t > 0 && u < 1) this.dynamic(r, o, v, t, u, BLOCKS);
        }
      }
      pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
    }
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
        // Ahead of where the track has been built the ground is not drawn yet, but where it will be is: a faint
        // line at track height, broken where the pits are. A gap is seen before the ground around it arrives.
        if (part === FLOOR_LINE && o.x1 > st.G && st.G < v.right + 1) {
          const a = Math.max(o.x0, st.G), b = Math.min(o.x1, v.right + 1);
          if (b > a) r.shape(Shape.Box, (a + b) / 2, -0.03, (b - a) / 2, 0.03, 0, this.accentSoft, 0, 0, 0, 0, 0.6);
        }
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
        if (part !== FLOOR_LINE && part !== FACES) this.streak(t, (x0 + x1) / 2, o.y + o.h / 2, (x1 - x0) / 2, p.accent);
      }
      const solids = c.solids;
      for (let i = 0; i < solids.n; i++) {
        const xb = solids.from[i];
        const t = st.build(xb), u = st.dissolve(solids.to[i]);
        if (t <= 0 || u >= 1) continue;
        const o = objs[solids.ids[i]];
        if (o.dyn) {
          // The piece itself was drawn before the floor; its rail and outline go with the floor's line.
          if (part === FLOOR_LINE) this.dynamic(r, o, v, t, u, part);
          continue;
        }
        if ((o.style === Style.Ground) !== ground) continue;
        if (u > 0 && (solids.marks[i] & BROKEN) === 0) { solids.marks[i] |= BROKEN; this.shed(o.x0, o.x1, o.y - o.h / 2, o.y + o.h / 2, p.accent, 3); }
        this.pose(t, u, o.id);
        if (part !== FACES) this.land(solids, i, t, xb, o.x, o.y - o.h / 2, o.w / 2, p.accent);
        this.solid(r, o, o.x0, o.x1, pen[PROT]);
        if (part !== FLOOR_LINE && part !== FACES) this.streak(t, o.x, o.y + o.h / 2, o.w / 2, p.accent);
      }
    }
  }

  /** Fills `plc` with where a dynamic piece is now. */
  /** How close a piece that is not there yet is to arriving, 0..1 (see `arrival`). */
  private near(o: Obj, v: WorldView): number {
    if (o.chan < 0) return 0;
    const at = v.fired ? v.fired[o.chan] : -1;
    return arrival(o, v.beat, v.level.channels[o.chan].beat, at < 0 ? -1 : at * (v.dB ?? 0));
  }

  private where(o: Obj, v: WorldView): void {
    const at = o.chan >= 0 && v.fired ? v.fired[o.chan] : -1;
    placeOf(o, v.beat, at < 0 ? -1 : at * (v.dB ?? 0), plc);
  }

  /**
   * A solid that moves or answers a channel. Before the lit pieces (`FLOOR_LINE`) it draws what tells the player
   * what it will do: the rail it travels on, or the outline of where it will appear. With them (`BLOCKS`) it
   * draws the piece itself where it is. It is always drawn where it is solid, to the step.
   */
  private dynamic(r: Renderer, o: Obj, v: WorldView, t: number, u: number, part: number): void {
    this.where(o, v);
    // It fades with the track; it does not fall into place, because where it is drawn is where it is solid.
    pen[PY] = 0; pen[PG] = 1; pen[PROT] = 0; pen[PA] = t * (1 - u);
    if (t < 1 || u > 0) this.stats.moving += part === BLOCKS ? 1 : 0;
    const cx = (o.cx0 + o.cx1) / 2, cy = (o.cy0 + o.cy1) / 2, hw = (o.cx1 - o.cx0) / 2, hh = (o.cy1 - o.cy0) / 2;
    if (part === FLOOR_LINE) {
      if (plc.there && (o.mx !== 0 || o.my !== 0)) {
        // The rail: the whole of its travel, as a saw's, in the two stretches the piece itself does not cover.
        const rail = fade(this.accent, 0.3), stop = fade(this.accent, 0.5);
        if (Math.abs(o.mx) > Math.abs(o.my)) {
          const a = Math.abs(o.mx), left = a + plc.dx, right = a - plc.dx;
          if (left > 0.05) put(r, Shape.Box, cx - a - hw + left / 2, cy, left / 2, 0.03, 0, rail, 0, 0, 0, 0, 0.02);
          if (right > 0.05) put(r, Shape.Box, cx + a + hw - right / 2, cy, right / 2, 0.03, 0, rail, 0, 0, 0, 0, 0.02);
        } else {
          const a = Math.abs(o.my), below = a + plc.dy, above = a - plc.dy;
          if (below > 0.05) put(r, Shape.Box, cx, cy - a - hh + below / 2, 0.03, below / 2, 0, rail, 0, 0, 0, 0, 0.02);
          if (above > 0.05) put(r, Shape.Box, cx, cy + a + hh - above / 2, 0.03, above / 2, 0, rail, 0, 0, 0, 0, 0.02);
          put(r, Shape.Box, cx, cy + a + hh, 0.22, 0.03, 0, stop, 0, 0, 0, 0, 0.02);
          put(r, Shape.Box, cx, cy - a - hh, 0.22, 0.03, 0, stop, 0, 0, 0, 0, 0.02);
        }
      }
      if (plc.there && plc.t < 1 && (o.tx !== 0 || o.ty !== 0)) {
        // About to move, or moving: the outline of where it will come to rest, from `WARN_BEATS` before it starts
        // until it is there. A way that is about to close, or a step that is about to rise, is seen first.
        const k = this.near(o, v);
        if (k > 0) {
          const e = plc.t * plc.t * (3 - 2 * plc.t);
          put(r, Shape.Box, cx + plc.dx + o.tx * (1 - e), cy + plc.dy + o.ty * (1 - e), hw, hh, 0, 0,
            fade(this.signal, (0.25 + v.pulse * 0.25 + k * 0.3) * (1 - e)), 0.05, 0, k * 0.4 * (1 - e), 0.1);
        }
      }
      if (!plc.there && plc.t < 1) {
        // Not there yet: the outline of where it will be, breathing with the beat. When it is known when it will
        // arrive (it is on a timer, or what fires it has been touched) the outline says so: it firms up and fills
        // from the middle over the last `WARN_BEATS`, and is whole at the moment the piece is solid.
        const k = this.near(o, v);
        put(r, Shape.Box, cx + plc.dx, cy + plc.dy, hw, hh, 0, k > 0 ? fade(this.signal, 0.22 * k) : 0,
          fade(this.signal, 0.3 + v.pulse * 0.25 + k * 0.45), 0.04 + 0.03 * k, 0, k * 0.5, 0.1);
        if (k > 0 && k < 1) put(r, Shape.Box, cx + plc.dx, cy + plc.dy, hw * k, hh * k, 0, fade(this.signal, 0.3), 0, 0, 0, 0, 0.1);
      }
      return;
    }
    if (!plc.there) return;
    let x = cx + plc.dx;
    const breaking = (o.react & React.Vanish) !== 0;
    if (breaking && plc.t > 0) {
      // Going: it shakes harder as its time runs out. The shake is drawn only; it is solid where it stands.
      if (this.detail > 0) {
        x += Math.sin(v.beat * 53 + o.id) * 0.05 * plc.t;
        pen[PY] += Math.sin(v.beat * 71 + o.id * 1.7) * 0.04 * plc.t;
      }
      pen[PG] = 1 + plc.t * 1.2;
    }
    pen[PY] += plc.dy;
    // What answers a channel is outlined in the colour of what fires it; what breaks, in the colour of danger as it goes.
    const line = breaking && plc.t > 0.5 ? this.hazardLine : o.chan >= 0 ? this.signal : this.accent;
    const sc = this.view.scene;
    if (sc) {
      // In a scene it is a solid like any other: its faces first, then its front, wherever it has got to.
      const fill = o.style === Style.Slab ? sc.slabFill : sc.blockFill;
      if (r.hasScene && r.solids) this.sides(r, x, cy, hw, hh, 0, fill, line, sc);
      put(r, Solid.Front, x, cy, hw, hh, 0, fill, line, 0.05, 0.35, this.glow, 0.04);
    } else if (o.style === Style.Slab) put(r, Shape.Box + Lit, x, cy, hw, hh, 0, this.slabFill, line, 0.07, 0.4, this.glow + 0.1, 0.12);
    else put(r, Shape.Block + Lit, x, cy, hw, hh, 0, this.blockFill, line, 0.06, 0.35, this.glow, 0.05);
  }

  /**
   * The faces of the platforms that break: cuts that show before it is touched that it will not hold, and once it
   * is touched a bar that runs down with the time it has left.
   */
  private faces(r: Renderer, st: WorldStream, n: number, v: WorldView): void {
    const held = st.loaded;
    const objs = v.level.objs;
    for (let ci = 0; ci < n; ci++) {
      const solids = held[ci].solids;
      for (let i = 0; i < solids.n; i++) {
        const o = objs[solids.ids[i]];
        if (!o.dyn || o.fire < 0 || o.fire !== o.chan) continue;
        const t = st.build(solids.from[i]), u = st.dissolve(solids.to[i]);
        if (t <= 0 || u >= 1) continue;
        this.where(o, v);
        if (!plc.there) continue;
        pen[PY] = plc.dy; pen[PG] = 1; pen[PROT] = 0; pen[PA] = t * (1 - u);
        const cy = (o.cy0 + o.cy1) / 2, hh = (o.cy1 - o.cy0) / 2, w = o.cx1 - o.cx0;
        // Cuts a cell apart, kept clear of the ends.
        const cuts = Math.max(1, Math.round(w) - 1);
        for (let k = 1; k <= cuts; k++) put(r, Shape.Box, o.cx0 + plc.dx + (k * w) / (cuts + 1), cy, 0.035, hh * 0.72, 0, pack(DARK, 0.85), 0);
        if (plc.t > 0) {
          const left = (1 - plc.t) * (w / 2 - 0.1);
          put(r, Shape.Box, o.cx0 + plc.dx + 0.1 + left, o.cy1 + 0.09, left, 0.035, 0, this.hazardLine, this.hazardLine, 0, 0.3, 0.6);
        }
      }
    }
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
  }

  /** A zone: a tinted region with marks that drift the way it moves the player, in time with the song. */
  private zone(r: Renderer, o: Obj, v: WorldView): void {
    const c = zoneColor(o.sub, o.v);
    const hw = o.w / 2, hh = o.h / 2;
    // The zone that has hold of the player says so: fuller, and its edge lit.
    const inside = v.zone === o.id;
    put(r, Shape.Box, o.x, o.y, hw, hh, 0, pack(c, inside ? 0.13 : 0.07), pack(c, inside ? 0.85 : 0.55), 0.04, 0, inside ? 0.25 + v.pulse * 0.2 : 0, 0.25);
    // Light gravity and a push up drift upwards; heavy gravity and a push down, downwards. Light and heavy differ in pace.
    const up = o.sub === Zone.Gravity ? o.v >= 1 : o.v >= 0;
    const pace = o.sub === Zone.Gravity ? (o.v >= 1 ? 0.25 : 1) : 0.5;
    const gap = 2;
    const rows = Math.max(1, Math.floor(o.h / gap));
    const drift = this.detail === 0 ? 0.5 : ((v.beat * pace) % 1 + 1) % 1;
    const fill = pack(c, inside ? 0.8 : 0.5);
    const first = Math.max(0, Math.floor((pen[PL] - o.x0) / gap - 0.5));
    const cols = Math.floor(o.w / gap);
    for (let k = first; k < cols; k++) {
      const x = o.x0 + (k + 0.5) * (o.w / cols);
      if (x > pen[PR] + 1) break;
      for (let j = 0; j < rows; j++) {
        // Every other column half a step out, so the marks do not form bars.
        const f = (j + drift + (k % 2) * 0.5) / rows;
        const q = up ? f - Math.floor(f) : 1 - (f - Math.floor(f));
        const y = o.y0 + q * o.h;
        // Fainter towards the edges it enters and leaves by.
        const a = Math.min(1, Math.min(q, 1 - q) * 5);
        if (a <= 0.02) continue;
        if (o.sub === Zone.Gravity) put(r, Shape.Circle, x, y, 0.09, 0.09, 0, fade(fill, a), 0);
        else put(r, Shape.Tri, x, y, 0.2, 0.12, up ? 0 : Math.PI, fade(fill, a), 0);
      }
    }
  }

  /** What fires a channel: a node in the air, or a plate in a surface. Bright until it has fired, then spent. */
  private trigger(r: Renderer, o: Obj, v: WorldView): void {
    const fired = !!v.fired && v.fired[o.fire] >= 0;
    const a = fired ? 0.28 : 1;
    const line = fade(this.signal, a);
    if (o.sub === 1) {
      // A plate: a strip on the surface, with a mark at each end.
      put(r, Shape.Box, o.x, o.y0 + 0.04, o.w / 2, 0.04, 0, line, line, 0, 0.5, fired ? 0.05 : 0.5 + v.pulse * 0.4, 0.03);
      if (!fired) {
        put(r, Shape.Tri, o.x0 + 0.14, o.y0 + 0.24, 0.12, 0.08, Math.PI, line, 0);
        put(r, Shape.Tri, o.x1 - 0.14, o.y0 + 0.24, 0.12, 0.08, Math.PI, line, 0);
      }
      return;
    }
    const s = fired ? 0.3 : 0.42 + v.pulse * 0.06;
    put(r, Shape.Hex, o.x, o.y, s, s, 0, 0, line, 0.07, 0.5, fired ? 0.05 : 0.5 + v.pulse * 0.3);
    put(r, Shape.Box, o.x, o.y, s * 0.3, s * 0.3, Math.PI / 4, fired ? 0 : line, line, 0.04, 0, 0, 0.02);
  }

  /** One solid, or the stretch of a long one from `x0` to `x1`, as the pen stands. */
  private solid(r: Renderer, o: Obj, x0: number, x1: number, rot: number): void {
    const x = (x0 + x1) / 2, hw = (x1 - x0) / 2, hh = o.h / 2;
    const sc = this.view.scene;
    if (sc && (o.style !== Style.Ground || sc.deck > 0)) {
      // In a scene a solid has a front and the faces turned towards the eye, in the scene's material, and the
      // ground is a deck of that material with its picture in what lies under it. Where it stands is unchanged:
      // the deck's top is the ground's top, and the ground below it was never anything a run could touch.
      if (o.style === Style.Ground) {
        const top = o.y + hh, dh = sc.deck / 2, y = top - dh;
        if (this.part === FLOOR) {
          if (sc.mirror !== 0) put(r, Solid.Mirror, x, top - sc.deck - sc.mirrorGap - sc.mirrorLength / 2, hw, sc.mirrorLength / 2, rot, sc.mirror, 0);
          this.sides(r, x, y, hw, dh, rot, sc.deckFill, sc.deckLine, sc);
          put(r, Solid.Front, x, y, hw, dh, rot, sc.deckFill, sc.deckLine, 0, 0, 0, 0.02);
        } else {
          put(r, Shape.Box, x, top - 0.035, hw, 0.035, rot, this.accent, this.accent, 0, 0.55, this.lineGlow + this.view.pulse * this.linePulse);
        }
        return;
      }
      const slab = o.style === Style.Slab;
      const fill = slab ? sc.slabFill : sc.blockFill, line = slab ? sc.slabLine : sc.blockLine;
      if (this.part === FACES) this.sides(r, x, o.y, hw, hh, rot, fill, line, sc);
      else put(r, Solid.Front, x, o.y, hw, hh, rot, fill, line, 0.05, 0.35, this.glow + (slab ? 0.1 : 0), 0.04);
      return;
    }
    if (o.style === Style.Ground) {
      if (this.part === FLOOR) {
        // The floor: its far edge is the track line, and it comes towards the eye below that.
        put(r, Shape.Floor, x, o.y, hw, hh, rot, this.groundFill, this.accent);
      } else {
        put(r, Shape.Fade, x, -1.3, hw, 1.3, rot, this.accentSoft, 0, 0, 0, 0, 1.6);
        // The track line is the brightest steady thing in the world: it burns low in a quiet part of the song
        // and high in a loud one, and answers the kick more the more is going on.
        put(r, Shape.Box, x, -0.035, hw, 0.035, rot, this.accent, this.accent, 0, 0.55, this.lineGlow + this.view.pulse * this.linePulse);
      }
    } else if (o.style === Style.Slab) {
      put(r, Shape.Box + Lit, x, o.y, hw, hh, rot, this.slabFill, this.accent, 0.07, 0.4, this.glow + 0.1, 0.12);
    } else {
      put(r, Shape.Block + Lit, x, o.y, hw, hh, rot, this.blockFill, this.accent, 0.06, 0.35, this.glow, 0.05);
    }
  }

  /** The faces of a solid that are turned towards the eye: its top or its underside, and one of its sides. */
  private sides(r: Renderer, x: number, y: number, hw: number, hh: number, rot: number, fill: number, line: number, sc: TrackLook): void {
    const at = y + pen[PY];
    // A face reaches past its solid, towards the eye: the reach is given as a glow's, so that it is not culled early.
    if (at + hh < sc.eyeY) put(r, Solid.Top, x, y, hw, hh, rot, fill, line, 0, 1, 0);
    else if (at - hh > sc.eyeY) put(r, Solid.Under, x, y, hw, hh, rot, fill, line, 0, 1, 0);
    if (x + hw < sc.eyeX) put(r, Solid.Right, x, y, hw, hh, rot, fill, line, 0, 1, 0);
    else if (x - hw > sc.eyeX) put(r, Solid.Left, x, y, hw, hh, rot, fill, line, 0, 1, 0);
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
    if (this.part !== FLOOR_LINE) this.stats.moving++;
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

  /**
   * The light a piece trails as it comes down. Only at full detail. Drawn at once when a renderer is given;
   * otherwise kept until the solids are drawn, and drawn over them.
   */
  private streak(t: number, x: number, top: number, hw: number, c: RGB, now?: Renderer): void {
    if (t >= 1 || this.detail < 2) return;
    const q = 1 - t;
    const len = 0.5 + q * 1.8;
    const reach = hw * 0.8 + len + 0.1;
    if (x + reach < pen[PL] || x - reach > pen[PR]) return;
    if (now) {
      now.shape(Shape.Fade, x, top + len + pen[PY], hw * 0.8, len, Math.PI, pack(c, 0.2 * q * pen[PA]), 0, 0, 0, 0, 1.4);
      return;
    }
    if (this.streaks === MAX_STREAKS) return;
    const k = this.streaks * 5;
    const f = this.streakData;
    f[k] = x; f[k + 1] = top + len + pen[PY]; f[k + 2] = hw * 0.8; f[k + 3] = len;
    this.streakFill[this.streaks++] = pack(c, 0.2 * q * pen[PA]);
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
   * The lights of the track for this frame: saws, and pads, orbs, gates and shards that have not been used.
   * A piece that is still coming down or is breaking up shines from where it is, as strongly as it shows.
   */
  private shine(r: Renderer, st: WorldStream, n: number, v: WorldView): void {
    const held = st.loaded;
    const objs = v.level.objs;
    const moving = this.stats.moving;
    for (let ci = 0; ci < n; ci++) {
      const hz = held[ci].hazards;
      for (let i = 0; i < hz.n; i++) {
        const o = objs[hz.ids[i]];
        if (o.kind !== Kind.Saw) continue;
        const t = st.build(hz.from[i]), u = st.dissolve(hz.to[i]);
        if (t <= 0 || u >= 1) continue;
        this.pose(t, u, o.id);
        sawCenter(o, v.beat, tmp);
        this.glint(r, tmp.x, tmp.y, 1.6 + o.v * 1.4, v.palette.hazard, 0.5);
      }
      const items = held[ci].items;
      for (let i = 0; i < items.n; i++) {
        const o = objs[items.ids[i]];
        if (o.kind === Kind.Zone) continue;
        if (o.kind === Kind.Trigger) {
          // A node that has not fired shines; a plate is part of the surface and does not.
          if (o.sub === 0 && !(v.fired && v.fired[o.fire] >= 0)) {
            pen[PY] = 0; pen[PA] = st.build(items.from[i]) * (1 - st.dissolve(items.to[i]));
            if (pen[PA] > 0) this.glint(r, o.x, o.y, 2.6, v.palette.accent2, 0.55 + v.pulse * 0.25);
          }
          continue;
        }
        if (o.kind !== Kind.Gate && v.used[o.slot] !== 0) continue;
        const t = st.build(items.from[i]), u = st.dissolve(items.to[i]);
        if (t <= 0 || u >= 1) continue;
        this.pose(t, u, o.id);
        switch (o.kind) {
          case Kind.Pad: this.glint(r, o.x, o.y + (o.v === 1 ? -0.4 : 0.4), 2.6, padColor(o.sub), 0.55 + v.pulse * 0.25); break;
          case Kind.Orb: this.glint(r, o.x, o.y, 3.2, orbColor(o.sub), 0.7 + v.pulse * 0.3); break;
          case Kind.Gate: this.glint(r, this.gates.x[o.id], this.gates.y[o.id], 3.4, gateColor(o.sub, o.v), 0.6 + v.pulse * 0.3); break;
          case Kind.Shard: this.glint(r, o.x, o.y + Math.sin(v.time * 2.4 + o.x) * 0.1, 3, WHITE, 0.6); break;
        }
      }
    }
    // Posing a piece counts it as moving; the passes that draw it count it.
    this.stats.moving = moving;
    pen[PY] = 0; pen[PA] = 1; pen[PG] = 1; pen[PROT] = 0;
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
    if (o.mx !== 0 || o.my !== 0) {
      const horizontal = Math.abs(o.mx) > Math.abs(o.my);
      put(r, Shape.Box, o.x, o.y, horizontal ? Math.abs(o.mx) : 0.025, horizontal ? 0.025 : Math.abs(o.my), 0,
        pack(hz, 0.28), 0, 0, 0, 0, 0.02);
    }
    const rad = o.v;
    const dir = o.id % 2 === 0 ? 1 : -1;
    const teeth = Math.round(rad * 7) + 5;
    if (this.edge !== 0) put(r, Shape.Circle, tmp.x, tmp.y, rad + EDGE, rad + EDGE, 0, this.edge, 0);
    put(r, Shape.Saw, tmp.x, tmp.y, rad, rad, v.time * 3.4 * dir, fill, line, 0.085, 0.5, 0.36 + v.pulse * 0.3, teeth);
    put(r, Shape.Circle, tmp.x, tmp.y, rad * 0.26, rad * 0.26, 0, pack(hz, 0.9), line, 0, 0.2, 0.3);
  }

  private pad(r: Renderer, o: Obj, v: WorldView): void {
    const col = padColor(o.sub);
    const used = v.used[o.slot] !== 0;
    const ceiling = o.v === 1;
    const c = pack(col, used ? 0.35 : 1);
    const dirY = ceiling ? -1 : 1;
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
    const s = 0.3 + v.pulse * 0.05;
    put(r, Shape.Blob, o.x, o.y + bob, 1.3, 1.3, 0, pack(WHITE, 0.3), 0);
    put(r, Shape.Box, o.x, o.y + bob, s, s, Math.PI / 4 + Math.sin(v.time * 1.7 + o.x) * 0.25,
      pack(WHITE, 0.95), pack(mix(WHITE, v.palette.accent2, 0.6, c1)), 0.08, 0.8, 0.9, 0.03);
  }
}
