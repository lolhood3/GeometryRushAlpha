import { getLevel, LEVEL_IDS } from '../levels/index.ts';
import { REPLAYS } from '../levels/replays.ts';
import { levelFromDoc, parseLevelDoc } from '../levels/format.ts';
import type { Level } from '../sim/level.ts';
import { Sim } from '../sim/sim.ts';
import { checkLevel } from './check.ts';
import { digestLine, runDigest } from './digest.ts';
import { DIGESTS } from './digests.ts';

/**
 * The determinism check a device runs on itself: every reference run, and the test bench with everything that
 * moves, played here and compared with the numbers the development machine got. Each is played three times on one
 * simulation, as three attempts in a row are.
 *
 * It is plain arithmetic and takes a second or two. Nothing is drawn and no sound is made.
 */

export interface SelfTestLine {
  id: string;
  ok: boolean;
  /** What this device got. */
  got: string;
  /** What it should have got. */
  want: string;
  /** Set when the three attempts on this device did not agree with each other. */
  unsteady: boolean;
}

export interface SelfTest {
  ok: boolean;
  lines: SelfTestLine[];
  ms: number;
  agent: string;
}

function one(id: string, level: Level, toggles: readonly number[]): SelfTestLine {
  const sim = new Sim(level);
  const runs = [runDigest(level, toggles, sim), runDigest(level, toggles, sim), runDigest(level, toggles, sim)].map(digestLine);
  const want = DIGESTS[id] ?? '(no number stored)';
  const unsteady = runs[1] !== runs[0] || runs[2] !== runs[0];
  return { id, ok: !unsteady && runs[0] === want, got: runs[0], want, unsteady };
}

/** `labDoc` is the parsed JSON of `levels/lab.json`; without it only the stored tracks are checked. */
export function selfTest(labDoc?: unknown): SelfTest {
  const t0 = Date.now();
  const lines: SelfTestLine[] = [];
  for (const id of LEVEL_IDS) lines.push(one(id, getLevel(id), REPLAYS[id]));
  if (labDoc !== undefined) {
    const parsed = parseLevelDoc(labDoc);
    if (!parsed.ok) {
      lines.push({ id: 'lab', ok: false, got: `not a level document: ${parsed.errors[0]}`, want: DIGESTS.lab, unsteady: false });
    } else {
      const level = levelFromDoc(parsed.doc);
      // The lab has no stored run: the solver finds one here, which checks that the search goes the same way too.
      const report = checkLevel(level, {});
      if (!report.toggles) lines.push({ id: 'lab', ok: false, got: `the solver found no run: ${report.problems[0] ?? ''}`, want: DIGESTS.lab, unsteady: false });
      else lines.push(one('lab', level, report.toggles));
    }
  }
  return {
    ok: lines.every((l) => l.ok), lines, ms: Date.now() - t0,
    agent: typeof navigator !== 'undefined' ? navigator.userAgent : `node ${typeof process !== 'undefined' ? process.version : ''}`,
  };
}

/** The result as text a person can read back or copy. */
export function selfTestText(r: SelfTest): string {
  const rows = r.lines.map((l) => `${l.ok ? 'same     ' : l.unsteady ? 'UNSTEADY ' : 'DIFFERENT'}  ${l.id.padEnd(10)} ${l.got}${l.ok ? '' : `\n           expected   ${l.want}`}`);
  return [
    r.ok ? 'Determinism check: every run went exactly as on the development machine.' : 'Determinism check: THIS DEVICE PLAYS AT LEAST ONE RUN DIFFERENTLY.',
    '', ...rows, '', `${r.ms} ms · ${r.agent}`,
  ].join('\n');
}
