import { Kind } from '../sim/constants.ts';
import { beatAtX, type Level } from '../sim/level.ts';
import { partsOf, remixBonds } from '../levels/remix.ts';
import { React } from '../sim/constants.ts';
import type { Song } from '../../engine/audio/music.ts';
import { replay, solve, type SolveOptions } from './solver.ts';
import { gateClashes } from '../render/gates.ts';

/**
 * The checks every track has to pass before it ships, gathered in one place
 * so that a level written as a document gets exactly the scrutiny the
 * built-in tracks get from the tests and from `npm run replays`.
 */

export interface LevelReport {
  /** True when nothing below is a failure. */
  ok: boolean;
  /** What stops the level from shipping. */
  problems: string[];
  /** Things worth a look that do not stop it. */
  notes: string[];
  seconds: number;
  /** `moving`: pieces that travel, answer a channel or break. `channels`: channels in use. */
  counts: { solids: number; spikes: number; saws: number; pads: number; orbs: number; gates: number; pits: number; moving: number; zones: number; nodes: number; channels: number };
  /** A run that clears the level with all three shards, when one was found. */
  toggles: number[] | null;
  jitter: number;
  nodes: number;
  syncRate: number;
}

export interface CheckOptions extends Partial<SolveOptions> {
  /** The song the level names, when it could be found. */
  song?: Song | null;
}

export function checkLevel(level: Level, options: CheckOptions = {}): LevelReport {
  const { song, ...solveOptions } = options;
  const problems: string[] = [];
  const notes: string[] = [];
  const count = (k: number): number => level.objs.filter((o) => o.kind === k).length;
  const counts = {
    solids: count(Kind.Solid), spikes: count(Kind.Spike), saws: count(Kind.Saw), pads: count(Kind.Pad),
    orbs: count(Kind.Orb), gates: count(Kind.Gate), pits: level.pits.length,
    moving: level.objs.filter((o) => o.dyn).length, zones: count(Kind.Zone), nodes: count(Kind.Trigger), channels: level.channels.length,
  };
  const seconds = level.endBeat * level.beatDur;

  if (level.shards.length !== 3) problems.push(`A track has exactly 3 shards; this one has ${level.shards.length}.`);
  if (song === null) problems.push(`There is no song called "${level.meta.song}".`);
  if (song) {
    if (song.bpm !== level.meta.bpm) problems.push(`The track is at ${level.meta.bpm} BPM but its song "${song.id}" is at ${song.bpm}: nothing would land on the beat.`);
    const beats = song.sections.reduce((n, s) => n + s.bars * 4, 0);
    if (level.endBeat > beats) notes.push(`The track ends at beat ${level.endBeat} but the song is ${beats} beats long${song.loop ? ' and will start again' : ''}.`);
    else if (level.endBeat < beats) notes.push(`The song is ${beats} beats long; the track ends at beat ${level.endBeat}, so the rest is never heard.`);
  }
  // Gates that act at the same place are drawn side by side; what is left here is a gate drawn over something.
  problems.push(...gateClashes(level));
  if (seconds < 10) notes.push(`The track lasts ${seconds.toFixed(1)} seconds.`);

  problems.push(...dynamicsProblems(level));

  if (replay(level, []).won) problems.push('A player who never presses anything reaches the end.');

  const r = solve(level, solveOptions);
  const jitter = solveOptions.jitter ?? 0.06;
  let toggles: number[] | null = null;
  if (r.ok) {
    const run = replay(level, r.toggles);
    if (!run.won || run.shards !== 7) problems.push('The solver found a run, but replaying it did not clear the track with all shards. This is a fault in the tools, not in the level.');
    else toggles = r.toggles;
  } else {
    // Find out whether the track itself is the trouble or only a shard.
    const bare = solve(level, { ...solveOptions, requireShards: false });
    if (bare.ok) {
      // With shards required, a run ends where it passes one it could not take.
      const beats = level.shards.map((o) => beatAtX(level, o.x));
      let at = beats.findIndex((b) => b > r.maxBeat) - 1;
      if (at < 0) at = beats.findIndex((b) => b > r.maxBeat) === -1 ? beats.length - 1 : 0;
      problems.push(`The track can be cleared, but not with all three shards inside ±${jitter} beat of timing error. The search that takes them got to beat ${r.maxBeat.toFixed(1)}, so look at shard ${at + 1} (beat ${beats[at].toFixed(1)}). Solver detail: ${r.death}`);
    } else {
      problems.push(`No run clears the track inside ±${jitter} beat of timing error. The furthest any run got is beat ${r.maxBeat.toFixed(1)} of ${level.endBeat}. Solver detail: ${r.death}`);
    }
  }
  if (song && level.dynamic) {
    // Daily Remix moves the parts of a track about. Parts that a channel or a moving piece ties together move as one.
    const parts = partsOf(level, song);
    const bound = remixBonds(level, parts);
    const free = bound.filter((b) => !b).length;
    const held = bound.map((b, k) => (b ? `beat ${parts[k + 1].beat}` : '')).filter(Boolean);
    if (held.length > 0) {
      notes.push(free > 1
        ? `Daily Remix: ${held.length} of ${bound.length} joins are held together by a channel or a moving piece (${held.join(', ')}); the parts on either side move as one.`
        : `Daily Remix cannot rearrange this track: ${held.length} of ${bound.length} joins are held together by a channel or a moving piece (${held.join(', ')}), which leaves nothing to swap.`);
    }
  }
  return { ok: problems.length === 0, problems, notes, seconds, counts, toggles, jitter, nodes: r.nodes, syncRate: r.syncRate };
}

/**
 * What is wrong with the way a track uses channels, platforms and zones. Each of these would otherwise show up
 * as a piece that never does what its author meant, with nothing to say why.
 */
export function dynamicsProblems(level: Level): string[] {
  const out: string[] = [];
  const at = (x: number): string => `beat ${beatAtX(level, x).toFixed(1)}`;
  level.channels.forEach((c) => {
    const fires = c.beat >= 0 || c.sources.length > 0;
    if (!fires && c.members.length > 0) {
      const o = level.objs[c.members[0]];
      out.push(`A piece at ${at(o.x)} waits for a channel that nothing fires: no trigger, plate or timer names it.`);
    }
    if (fires && c.members.length === 0) {
      const where = c.sources.length > 0 ? `The trigger at ${at(level.objs[c.sources[0]].x)}` : `The timer at beat ${c.beat}`;
      out.push(`${where} fires a channel that nothing answers.`);
    }
    if (c.beat > level.endBeat) out.push(`A timer fires at beat ${c.beat}, after the track has ended at beat ${level.endBeat}.`);
  });
  for (const o of level.objs) {
    if (o.chan >= 0 && o.react === 0 && o.tx === 0 && o.ty === 0) out.push(`The piece at ${at(o.x)} answers a channel but neither moves, appears nor breaks.`);
    if (o.chan >= 0 && (o.react & React.Vanish) !== 0 && (o.react & React.Appear) !== 0 && o.over <= 0) out.push(`The piece at ${at(o.x)} appears and is gone in the same instant.`);
    // A platform that outruns a jump cannot be read, and one that moves a quarter of a cell in a step can pass through a body.
    if (o.kind === Kind.Solid && (o.mx !== 0 || o.my !== 0)) {
      const fastest = 6 * Math.max(Math.abs(o.mx), Math.abs(o.my)) / o.period;
      if (fastest > 8) out.push(`The platform at ${at(o.x)} moves at up to ${fastest.toFixed(1)} cells a beat; more than 8 cannot be followed. Make its travel shorter or its period longer.`);
    }
    if (o.kind === Kind.Solid && o.chan >= 0 && o.over > 0) {
      const fastest = 1.5 * Math.max(Math.abs(o.tx), Math.abs(o.ty)) / o.over;
      if (fastest > 12) out.push(`The piece at ${at(o.x)} moves at up to ${fastest.toFixed(1)} cells a beat when its channel fires; more than 12 cannot be followed.`);
    }
  }
  for (let i = 0; i < level.zones.length; i++) for (let j = i + 1; j < level.zones.length; j++) {
    const a = level.zones[i], b = level.zones[j];
    if (b.x0 >= a.x1) break;
    if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-9) out.push(`The zones at ${at(a.x)} and ${at(b.x)} overlap: a body can only be in one.`);
  }
  return out;
}
