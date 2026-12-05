import { BUCKET, Gate, Kind, Style } from '../sim/constants.ts';
import { beatAtX, type Level, type Obj } from '../sim/level.ts';

/**
 * Where each gate is drawn.
 *
 * A gate acts when the player's centre crosses its `x`, and several gates can
 * act at the same place: a speed change on the beat where the vehicle changes,
 * or the gates a daily remix puts at a join. Drawn where they act, their
 * frames land on top of each other and neither can be read.
 *
 * Gates that would cover one another are drawn side by side instead, in the
 * order they act, as one row centred on the place where they act. A speed
 * gate in a row is drawn at the height of the gate beside it, so the row
 * stands level. Only the drawing moves. `x` is what the simulation reads and it is not touched, so
 * runs, replays, run codes and stored best runs are exactly what they were.
 */

/** Width and height of a gate frame, in cells. */
export const GATE_W = 1.2;
export const GATE_H = 3;
/** Centre to centre distance of two gates drawn side by side: a frame and a gap. */
export const GATE_PITCH = 1.6;

export interface Box { x0: number; x1: number; y0: number; y1: number }

const EPS = 1e-6;
const isPair = (g: Obj): boolean => g.sub === Gate.Dual || g.sub === Gate.Solo;

/** The frames one gate is drawn with when its centre is at (`x`, `y`): its own, and for a dual or solo gate the twin's, mirrored. */
export function gateFrames(g: Obj, x: number = g.x, y: number = g.y): Box[] {
  const frame = (cy: number): Box => ({ x0: x - GATE_W / 2, x1: x + GATE_W / 2, y0: cy - GATE_H / 2, y1: cy + GATE_H / 2 });
  return isPair(g) ? [frame(y), frame(2 * g.v - y)] : [frame(y)];
}

const overlap = (a: Box, b: Box): boolean =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > EPS;

/** Whether two gates share any height, wherever they are along the track. */
function sameBand(a: Obj, b: Obj): boolean {
  for (const fa of gateFrames(a, 0)) for (const fb of gateFrames(b, 0)) if (Math.min(fa.y1, fb.y1) - Math.max(fa.y0, fb.y0) > EPS) return true;
  return false;
}

/** A speed gate is drawn first: the speed is what changes at the very start of the beat. The rest keep the order they act in. */
const rank = (g: Obj): number => (g.sub === Gate.Speed ? 0 : 1);

/** Where the gates of a level are drawn, by object id. Entries of objects that are not gates hold their own position. */
export interface GateLayout { x: Float64Array; y: Float64Array }

const layouts = new WeakMap<Level, GateLayout>();

/** A gate that covers no other gate is drawn exactly where the level puts it. */
export function gateLayout(level: Level): GateLayout {
  const known = layouts.get(level);
  if (known) return known;
  const x = new Float64Array(level.objs.length);
  const y = new Float64Array(level.objs.length);
  for (const o of level.objs) { x[o.id] = o.x; y[o.id] = o.y; }

  const gates = level.objs.filter((o) => o.kind === Kind.Gate).sort((a, b) => a.x - b.x || rank(a) - rank(b) || a.id - b.id);
  // Each gate starts as a row of its own. Rows whose frames touch are joined and laid out again, until none do.
  let rows: Obj[][] = gates.map((g) => [g]);
  const place = (row: Obj[]): void => {
    const mid = (row[0].x + row[row.length - 1].x) / 2;
    row.forEach((g, i) => { x[g.id] = mid + (i - (row.length - 1) / 2) * GATE_PITCH; });
  };
  const clash = (a: Obj[], b: Obj[]): boolean =>
    a.some((ga) => b.some((gb) => Math.abs(x[ga.id] - x[gb.id]) < GATE_W - EPS && sameBand(ga, gb)));
  for (let pass = 0; pass < gates.length; pass++) {
    let joined = false;
    const next: Obj[][] = [];
    for (const row of rows) {
      // Rows are in track order, so only the rows just before this one can be in its way.
      let into = -1;
      for (let k = next.length - 1; k >= 0 && k >= next.length - 4; k--) if (clash(next[k], row)) { into = k; break; }
      if (into < 0) { next.push(row); continue; }
      const merged = next.splice(into).flat().concat(row);
      place(merged);
      next.push(merged);
      joined = true;
    }
    rows = next;
    if (!joined) break;
  }
  // A speed gate has no height of its own (it is always written at 1.5): in a row it takes the height of the gate that follows it.
  for (const row of rows) {
    if (row.length < 2) continue;
    row.forEach((g, i) => {
      if (g.sub !== Gate.Speed) return;
      const beside = row.slice(i + 1).find((o) => o.sub !== Gate.Speed) ?? row.slice(0, i).reverse().find((o) => o.sub !== Gate.Speed);
      if (beside) y[g.id] = beside.y;
    });
  }
  const layout = { x, y };
  layouts.set(level, layout);
  return layout;
}

/** What a gate must not be drawn over: everything except the ground, in the size it is drawn. A saw takes up all the room it swings through. */
function drawnBox(o: Obj): Box {
  return o.kind === Kind.Solid || o.kind === Kind.Saw
    ? { x0: o.x0, x1: o.x1, y0: o.y0, y1: o.y1 }
    : { x0: o.x - o.w / 2, x1: o.x + o.w / 2, y0: o.y - o.h / 2, y1: o.y + o.h / 2 };
}

const KIND = ['a block', 'a spike', 'a saw', 'a pad', 'an orb', 'a gate', 'a shard'];
const GATE_NAME = ['cube', 'ship', 'wave', 'flip', 'unflip', 'speed', 'mini', 'big', 'dual', 'solo'];
export const gateName = (g: Obj): string => `${GATE_NAME[g.sub] ?? 'unknown'} gate`;

/**
 * Everything wrong with the way the gates of a level are drawn, one line each;
 * empty when all is well. A gate must not be drawn over another gate or over
 * anything else on the track, and must stay within reach of the place it acts.
 */
export function gateClashes(level: Level): string[] {
  const { x: at, y: up } = gateLayout(level);
  const out: string[] = [];
  const gates = level.objs.filter((o) => o.kind === Kind.Gate).sort((a, b) => at[a.id] - at[b.id]);
  const where = (g: Obj): string => `beat ${Number(beatAtX(level, g.x).toFixed(2))}`;
  for (let i = 0; i < gates.length; i++) {
    const a = gates[i];
    const fa = gateFrames(a, at[a.id], up[a.id]);
    for (let j = i + 1; j < gates.length && at[gates[j].id] - at[a.id] < GATE_W; j++) {
      const b = gates[j];
      if (gateFrames(b, at[b.id], up[b.id]).some((fb) => fa.some((f) => overlap(f, fb)))) out.push(`The ${gateName(a)} and the ${gateName(b)} at ${where(a)} are drawn on top of each other.`);
    }
    // The player is inside the row when its gates act: at most two frames away from any of them.
    if (Math.abs(at[a.id] - a.x) > GATE_PITCH * 1.5 + 0.1) out.push(`The ${gateName(a)} at ${where(a)} is drawn ${Math.abs(at[a.id] - a.x).toFixed(1)} cells from where it acts: too many gates share that place.`);
    const b0 = Math.max(0, Math.floor(fa[0].x0 / BUCKET) - level.bucketOrigin);
    const b1 = Math.min(level.buckets.length - 1, Math.floor(fa[0].x1 / BUCKET) - level.bucketOrigin);
    const seen = new Set<number>();
    for (let b = b0; b <= b1; b++) for (const id of level.buckets[b]) {
      const o = level.objs[id];
      // A zone is a region, not a thing: a gate may stand in one.
      if (seen.has(id) || o.kind === Kind.Gate || o.kind === Kind.Zone || (o.kind === Kind.Solid && o.style === Style.Ground)) continue;
      seen.add(id);
      const box = drawnBox(o);
      if (fa.some((f) => overlap(f, box))) out.push(`The ${gateName(a)} at ${where(a)} is drawn over ${KIND[o.kind] ?? 'something'}.`);
    }
  }
  return out;
}
