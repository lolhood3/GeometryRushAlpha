/**
 * Simulation constants. All motion is expressed in *beat time*:
 * distances in cells, time in beats. One beat is always CELLS_PER_BEAT cells of
 * travel at 1x speed and a cube jump always lasts exactly one beat, so the
 * whole game stays locked to the music regardless of tempo.
 */
export const TICK_RATE = 240;
export const DT = 1 / TICK_RATE;

export const CELLS_PER_BEAT = 4;

export const JUMP_H = 2.2;
export const JUMP_V = 4 * JUMP_H; // cells / beat  -> airtime of exactly 1 beat
export const GRAVITY = 8 * JUMP_H; // cells / beat^2
export const MAX_FALL = 15;
export const PAD_V = JUMP_V * 1.5; // 1.5 beat airtime
export const ORB_FLIP_V = JUMP_V * 0.45;
export const PAD_FLIP_V = JUMP_V * 0.6;

export const SHIP_UP = 10;
export const SHIP_DOWN = 9;
export const SHIP_MAX = 3.6;

export const HALF = 0.5;
export const INNER = 0.15;
export const SNAP = 0.25;
export const WAVE_HALF = 0.3;
export const WAVE_INNER = 0.14;
export const HAZARD_HALF = 0.44;

/**
 * Mini size: a body 0.6 cells across whose jump lasts exactly half a beat, so
 * a held button hops on every 8th note.
 */
export const MINI_HALF = 0.3;
export const MINI_INNER = 0.1;
export const MINI_HAZARD_HALF = 0.26;
export const MINI_JUMP_H = 1.2;
export const MINI_JUMP_V = 8 * MINI_JUMP_H; // airtime of exactly half a beat
export const MINI_GRAVITY = 32 * MINI_JUMP_H;

export const COYOTE_BEATS = 0.1;
/**
 * A press is remembered for this long. Tap just before landing and the jump
 * happens on landing, exactly as if the button had still been down.
 */
export const BUFFER_BEATS = 0.15;
export const SYNC_WINDOW = 0.1; // beats, measured against the 8th-note grid

export const KILL_LOW = -3.5;
export const KILL_HIGH = 22;

export const BUCKET = 4;

export const Kind = { Solid: 0, Spike: 1, Saw: 2, Pad: 3, Orb: 4, Gate: 5, Shard: 6, Zone: 7, Trigger: 8 } as const;
export const Mode = { Cube: 0, Ship: 1, Wave: 2 } as const;
export const Gate = { Cube: 0, Ship: 1, Wave: 2, Flip: 3, Unflip: 4, Speed: 5, Mini: 6, Big: 7, Dual: 8, Solo: 9 } as const;
export const Pad = { Jump: 0, Gravity: 1 } as const;
export const Orb = { Jump: 0, Gravity: 1 } as const;
export const Style = { Block: 0, Ground: 1, Ceiling: 2, Slab: 3 } as const;

/**
 * Zones: regions that change how a body moves while its centre is inside.
 *
 * `Gravity` stretches time in the air by its value: at 2 a jump rises as high as ever and lasts two beats instead
 * of one; at 0.5 it lasts half a beat. Gravity is divided by the square of the value and every launch (jump, pad,
 * orb) by the value, which is what keeps the height and makes the airtime a round number of beats.
 * `Lift` adds a steady push upwards, in cells per beat squared; negative pushes down.
 * A zone never changes speed along the track: that is the song's.
 */
export const Zone = { Gravity: 0, Lift: 1 } as const;
/** Fastest a body rises or falls inside a lift zone, in cells per beat. */
export const LIFT_MAX = 12;

/**
 * What a piece of the track does when the channel it listens to fires. The values add up: a piece can move and
 * then be gone. `Appear` pieces are not there until the channel fires.
 */
export const React = { Move: 0, Vanish: 1, Appear: 2 } as const;

export const Ev = {
  Jump: 0,
  Land: 1,
  Orb: 2,
  Pad: 3,
  Gate: 4,
  Shard: 5,
  Death: 6,
  Win: 7,
  Speed: 8,
  /** A channel fired. `a` is the channel; `b` is the object that fired it, or -1 for a channel fired by the beat. */
  Channel: 9,
  /** A piece of the track broke up and is gone. `a` is the object. */
  Break: 10,
  /** A body entered a zone (`a` is the kind of zone, `b` the object) or left one (`a` is -1). */
  Zone: 11,
  /** A flying body struck a surface it now slides along. `a` is how fast, in tenths of a cell per beat; `b` is 1 when the surface is above it. */
  Bump: 12,
} as const;
