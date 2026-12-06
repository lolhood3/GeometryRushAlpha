import {
  BUCKET, BUFFER_BEATS, CELLS_PER_BEAT, COYOTE_BEATS, DT, Ev, Gate, GRAVITY, HALF, HAZARD_HALF, INNER, JUMP_V,
  KILL_HIGH, KILL_LOW, Kind, LIFT_MAX, MAX_FALL, MINI_GRAVITY, MINI_HALF, MINI_HAZARD_HALF, MINI_INNER, MINI_JUMP_V, Mode,
  Orb, ORB_FLIP_V, Pad, PAD_FLIP_V, PAD_V, React, SHIP_DOWN, SHIP_MAX, SHIP_UP, SNAP, SYNC_WINDOW, WAVE_HALF, WAVE_INNER, Zone,
} from './constants.ts';
import { placeOf, wobble, type Level, type Obj, type Place } from './level.ts';

export interface SimEvent {
  type: number;
  x: number;
  y: number;
  /** Event specific: sub-kind, sync flag, shard index… */
  a: number;
  b: number;
  /** Jumps and orbs: how far the action was from the 8th-note grid, in beats. Negative is early. */
  off: number;
  /** The event belongs to the mirrored twin of dual mode. */
  twin: boolean;
}

export interface Snapshot {
  tick: number;
  x: number; y: number; vy: number; rot: number;
  mode: number; grav: number;
  grounded: boolean; coyote: number; air: number;
  held: boolean; fresh: boolean; buffer: number;
  mini: boolean;
  /** Dual mode: a mirrored twin with opposite gravity shares the input. */
  dual: boolean;
  ty: number; tvy: number; trot: number; tgrav: number; tgrounded: boolean; tcoyote: number; tair: number;
  segIdx: number; gateIdx: number;
  shards: number;
  used: Uint8Array;
  jumps: number; actions: number; synced: number; streak: number; bestStreak: number; orbs: number; pads: number;
  /** Dynamics: the step each channel fired at (-1: not yet), how many timed channels have fired, and for each body the platform it stands on, the zone it is in and whether it is against a surface. */
  fired: Int32Array; chanIdx: number;
  ride: number; tride: number; zone: number; tzone: number; touch: boolean; ttouch: boolean;
  /** How far off the beat the last action was: every event until the next action carries it. */
  lastOff: number;
}

/** How near a body's underside must be to a surface to count as resting on it, in cells. */
const REST = 1e-9;

/**
 * Deterministic fixed-step player simulation. Contains no rendering, audio or
 * DOM access – the same class drives live play, practice checkpoints, the
 * attract-mode autopilot and the headless level verifier.
 */
export class Sim {
  readonly level: Level;
  /** Beats advanced per tick. */
  readonly dB: number;
  private readonly coyoteTicks: number;
  private readonly bufferTicks: number;
  private readonly seen: Int32Array;
  private stamp = 0;

  tick = 0;
  x = 0; y = HALF; vy = 0; rot = 0;
  px = 0; py = HALF; prot = 0;
  mode: number = Mode.Cube;
  grav = 1;
  grounded = true;
  coyote = 0;
  /** Ticks spent airborne (drives landing feedback). */
  air = 0;
  held = false;
  fresh = false;
  /** Ticks for which the last press is still remembered. */
  buffer = 0;
  mini = false;
  dual = false;
  // The twin of dual mode. It shares x, vehicle, size and input with the player.
  ty = HALF; tvy = 0; trot = 0; tpy = HALF; tprot = 0;
  tgrav = -1;
  tgrounded = false;
  tcoyote = 0;
  tair = 0;
  /** Signed distance of the last rhythm action from the 8th-note grid, in beats. Negative is early. */
  lastOff = 0;
  private actionTick = -1;
  private actionHit = 0;
  private twinPass = false;
  dead = false;
  won = false;
  segIdx = 0;
  gateIdx = 0;
  shards = 0;
  used: Uint8Array;

  jumps = 0;
  actions = 0;
  synced = 0;
  streak = 0;
  bestStreak = 0;
  orbs = 0;
  pads = 0;

  // ── Dynamics (3.0). All of it is part of the snapshot. ──
  /** The step at which each channel fired, or -1. */
  readonly fired: Int32Array;
  /** How many of the channels that fire by the beat have fired. */
  chanIdx = 0;
  /** The dynamic solid each body stands on, or -1: a platform carries what stands on it. */
  ride = -1; tride = -1;
  /** The zone each body is in, or -1. */
  zone = -1; tzone = -1;
  /** Whether each body was against a surface at the last step. */
  touch = false; ttouch = false;
  /** Channels that have fired and whose members are still at work. Rebuilt from `fired` when a snapshot is loaded. */
  private readonly live: Int32Array;
  private liveN = 0;
  /** First zone that is not yet wholly behind the player. */
  private zoneLo = 0;
  /** How much every launch is scaled by where the body is (a gravity zone). Set afresh at every step. */
  private launch = 1;
  private readonly place: Place = { dx: 0, dy: 0, there: true, t: 0 };

  /** Verifier knobs. */
  hazardPad = 0;
  solidPad = 0;
  requireShards = false;

  emit = false;
  readonly events: SimEvent[] = [];

  constructor(level: Level) {
    this.level = level;
    this.dB = DT / level.beatDur;
    this.coyoteTicks = Math.round(COYOTE_BEATS / this.dB);
    this.bufferTicks = Math.round(BUFFER_BEATS / this.dB);
    this.seen = new Int32Array(level.objs.length);
    this.used = new Uint8Array(level.slots);
    this.fired = new Int32Array(level.channels.length);
    this.live = new Int32Array(level.channels.length);
    this.reset();
  }

  get beat(): number { return this.tick * this.dB; }
  get speed(): number { return this.level.segs[this.segIdx].speed; }
  get progress(): number { return Math.max(0, Math.min(1, this.x / this.level.endX)); }

  reset(): void {
    this.tick = 0;
    this.x = this.px = 0;
    this.y = this.py = HALF;
    this.vy = 0;
    this.rot = this.prot = 0;
    this.mode = Mode.Cube;
    this.grav = 1;
    this.grounded = true;
    this.coyote = 0;
    this.air = 0;
    this.held = false;
    this.fresh = false;
    this.buffer = 0;
    this.mini = false;
    this.dual = false;
    this.ty = this.tpy = HALF; this.tvy = 0; this.trot = this.tprot = 0;
    this.tgrav = -1; this.tgrounded = false; this.tcoyote = 0; this.tair = 0;
    this.lastOff = 0;
    this.actionTick = -1;
    this.dead = false;
    this.won = false;
    this.segIdx = 0;
    this.gateIdx = 0;
    this.shards = 0;
    this.used.fill(0);
    this.jumps = this.actions = this.synced = this.streak = this.bestStreak = this.orbs = this.pads = 0;
    this.fired.fill(-1);
    this.chanIdx = 0;
    this.liveN = 0;
    this.zoneLo = 0;
    this.ride = this.tride = -1;
    this.zone = this.tzone = -1;
    this.touch = this.ttouch = false;
    this.events.length = 0;
  }

  save(): Snapshot {
    return {
      tick: this.tick, x: this.x, y: this.y, vy: this.vy, rot: this.rot,
      mode: this.mode, grav: this.grav, grounded: this.grounded, coyote: this.coyote, air: this.air,
      held: this.held, fresh: this.fresh, buffer: this.buffer, mini: this.mini, dual: this.dual,
      ty: this.ty, tvy: this.tvy, trot: this.trot, tgrav: this.tgrav, tgrounded: this.tgrounded, tcoyote: this.tcoyote, tair: this.tair,
      segIdx: this.segIdx, gateIdx: this.gateIdx,
      shards: this.shards, used: this.used.slice(),
      jumps: this.jumps, actions: this.actions, synced: this.synced, streak: this.streak,
      bestStreak: this.bestStreak, orbs: this.orbs, pads: this.pads,
      fired: this.fired.slice(), chanIdx: this.chanIdx,
      ride: this.ride, tride: this.tride, zone: this.zone, tzone: this.tzone, touch: this.touch, ttouch: this.ttouch,
      lastOff: this.lastOff,
    };
  }

  load(s: Snapshot): void {
    this.tick = s.tick; this.x = this.px = s.x; this.y = this.py = s.y; this.vy = s.vy;
    this.rot = this.prot = s.rot; this.mode = s.mode; this.grav = s.grav;
    this.grounded = s.grounded; this.coyote = s.coyote; this.air = s.air;
    this.held = s.held; this.fresh = s.fresh; this.buffer = s.buffer; this.mini = s.mini; this.dual = s.dual;
    this.ty = this.tpy = s.ty; this.tvy = s.tvy; this.trot = this.tprot = s.trot; this.tgrav = s.tgrav;
    this.tgrounded = s.tgrounded; this.tcoyote = s.tcoyote; this.tair = s.tair;
    this.actionTick = -1;
    this.segIdx = s.segIdx; this.gateIdx = s.gateIdx;
    this.shards = s.shards; this.used.set(s.used);
    this.jumps = s.jumps; this.actions = s.actions; this.synced = s.synced; this.streak = s.streak;
    this.bestStreak = s.bestStreak; this.orbs = s.orbs; this.pads = s.pads;
    this.fired.set(s.fired); this.chanIdx = s.chanIdx;
    this.ride = s.ride; this.tride = s.tride; this.zone = s.zone; this.tzone = s.tzone; this.touch = s.touch; this.ttouch = s.ttouch;
    this.lastOff = s.lastOff;
    // Which channels are still at work follows from when they fired.
    this.liveN = 0;
    this.zoneLo = 0;
    const ch = this.level.channels;
    for (let c = 0; c < ch.length; c++) {
      if (this.fired[c] >= 0 && (this.tick - this.fired[c] - 2) * this.dB <= ch[c].span) this.live[this.liveN++] = c;
    }
    this.dead = false; this.won = false;
    this.events.length = 0;
  }

  setInput(held: boolean): void {
    if (held === this.held) return;
    this.held = held;
    this.fresh = held;
    if (held) this.buffer = this.bufferTicks;
  }

  private push(type: number, a = 0, b = 0): void {
    if (this.emit) this.events.push({ type, x: this.x, y: this.y, a, b, off: this.lastOff, twin: this.twinPass });
  }

  /**
   * Registers a rhythm action and returns 1 when it landed on the 8th-note
   * grid. In dual mode both bodies answer the same press, so a tick counts once.
   */
  private action(): number {
    if (this.actionTick === this.tick) return this.actionHit;
    const f = this.tick * this.dB * 2;
    const signed = (f - Math.round(f)) / 2;
    const off = Math.abs(signed);
    const hit = off <= SYNC_WINDOW ? 1 : 0;
    this.actionTick = this.tick;
    this.actionHit = hit;
    this.lastOff = signed;
    this.actions++;
    if (hit) {
      this.synced++;
      this.streak++;
      if (this.streak > this.bestStreak) this.bestStreak = this.streak;
    } else {
      this.streak = 0;
    }
    return hit;
  }

  private die(): void {
    if (this.dead) return;
    this.dead = true;
    this.push(Ev.Death);
  }

  step(): void {
    if (this.dead || this.won) return;
    const L = this.level;
    const dB = this.dB;
    this.px = this.x; this.py = this.y; this.prot = this.rot;
    this.tpy = this.ty; this.tprot = this.trot;
    this.tick++;
    const beat = this.tick * dB;

    // Horizontal motion is a pure function of song time.
    const segs = L.segs;
    while (this.segIdx + 1 < segs.length && segs[this.segIdx + 1].beat <= beat) {
      this.segIdx++;
      this.push(Ev.Speed, segs[this.segIdx].speed);
    }
    const seg = segs[this.segIdx];
    const speed = seg.speed;
    const nx = seg.x + (beat - seg.beat) * CELLS_PER_BEAT * speed;

    const gates = L.gates;
    while (this.gateIdx < gates.length && gates[this.gateIdx].x <= nx) this.applyGate(gates[this.gateIdx++]);

    this.x = nx;
    if (L.dynamic) this.channels(beat);
    const fresh = this.fresh;
    const buffer = this.buffer;
    this.move(beat, speed);
    if (this.dead) return;
    if (this.dual) {
      // The twin answers the same input: it sees the press exactly as the player did.
      const usedFresh = !this.fresh;
      const usedBuffer = this.buffer === 0;
      this.fresh = fresh;
      this.buffer = buffer;
      this.swapBodies();
      this.twinPass = true;
      this.move(beat, speed);
      this.twinPass = false;
      this.swapBodies();
      if (this.dead) return;
      if (usedFresh) this.fresh = false;
      if (usedBuffer) this.buffer = 0;
    }
    if (this.buffer > 0) this.buffer--;

    if (this.requireShards) {
      const sh = L.shards;
      for (let i = 0; i < sh.length; i++) {
        if (!(this.shards & (1 << i)) && this.x > sh[i].x + 2) { this.die(); return; }
      }
    }

    if (this.x >= L.endX) {
      this.won = true;
      this.push(Ev.Win);
    }
  }

  /** Fires a channel, once. `source` is the object that caused it, or -1 for the beat. */
  private fire(c: number, source: number): void {
    if (this.fired[c] >= 0) return;
    this.fired[c] = this.tick;
    this.live[this.liveN++] = c;
    this.push(Ev.Channel, c, source);
  }

  /** The beat at which the channel `o` answers fired, or -1. */
  private firedBeat(o: Obj): number {
    if (o.chan < 0) return -1;
    const t = this.fired[o.chan];
    return t < 0 ? -1 : t * this.dB;
  }

  /** Fires the channels whose beat has come, and reports the pieces that break up at this step. */
  private channels(beat: number): void {
    const L = this.level;
    const ch = L.channels;
    const timed = L.timed;
    while (this.chanIdx < timed.length && ch[timed[this.chanIdx]].beat <= beat) this.fire(timed[this.chanIdx++], -1);
    const before = (this.tick - 1) * this.dB;
    for (let i = 0; i < this.liveN;) {
      const c = this.live[i];
      const at = this.fired[c] * this.dB;
      const members = ch[c].members;
      for (let k = 0; k < members.length; k++) {
        const o = L.objs[members[k]];
        if ((o.react & React.Vanish) === 0) continue;
        // The same sum `placeOf` makes: the piece is there at one step and gone at the next.
        const now = beat - at - o.after, was = before - at - o.after;
        if (now >= 0 && (o.over <= 0 || now >= o.over) && !(was >= 0 && (o.over <= 0 || was >= o.over))) this.push(Ev.Break, o.id);
      }
      if (beat - at > ch[c].span + 2 * this.dB) this.live[i] = this.live[--this.liveN]; else i++;
    }
  }

  /** The zone the body is in, or -1. Zones are held in the order of their left edges and the player only goes right. */
  private zoneAt(): number {
    const zones = this.level.zones;
    const x = this.x, y = this.y;
    while (this.zoneLo < zones.length && zones[this.zoneLo].x1 <= x) this.zoneLo++;
    for (let i = this.zoneLo; i < zones.length; i++) {
      const z = zones[i];
      if (z.x0 > x) break;
      if (x < z.x1 && y >= z.y0 && y < z.y1) return z.id;
    }
    return -1;
  }

  /** Advances one body by a tick: input, motion, collisions, landing and rotation. */
  private move(beat: number, speed: number): void {
    const dB = this.dB;
    const g = this.grav;
    const L = this.level;
    let acc = 0;
    // Where the body is decides how it moves. A gravity zone stretches time for everything vertical: speeds by
    // `launch`, accelerations by its square, so every path keeps its shape and takes longer or shorter. A lift
    // zone pushes.
    let weight = 1, launch = 1, push = 0;
    if (L.zones.length > 0) {
      const z = this.zoneAt();
      if (z >= 0) {
        const o = L.objs[z];
        if (o.sub === Zone.Gravity) { launch = 1 / o.v; weight = launch * launch; } else push = o.v;
      }
      if (z !== this.zone) {
        // The speed the body brings with it is stretched like the rest, or a jump into a light zone would fly off.
        const from = this.zone >= 0 && L.objs[this.zone].sub === Zone.Gravity ? 1 / L.objs[this.zone].v : 1;
        if (from !== launch) this.vy *= launch / from;
        this.zone = z;
        this.push(Ev.Zone, z >= 0 ? L.objs[z].sub : -1, z);
      }
    }
    this.launch = launch;
    // A platform carries what stands on it: the body moves by as much as the platform did since the last step.
    if (this.ride >= 0) {
      const o = L.objs[this.ride];
      const P = this.place;
      const at = this.firedBeat(o);
      placeOf(o, (this.tick - 1) * dB, at, P);
      const was = P.dy, wasThere = P.there;
      placeOf(o, beat, at, P);
      if (wasThere && P.there) this.y += P.dy - was;
      this.ride = -1;
    }
    if (this.mode === Mode.Cube) {
      if ((this.held || this.buffer > 0) && (this.grounded || this.coyote > 0)) {
        this.vy = (this.mini ? MINI_JUMP_V : JUMP_V) * launch * g;
        this.grounded = false;
        this.coyote = 0;
        this.fresh = false;
        this.buffer = 0;
        if (this.actionTick !== this.tick) this.jumps++;
        this.push(Ev.Jump, this.action());
      }
      acc = -(this.mini ? MINI_GRAVITY : GRAVITY) * g * weight + push;
    } else if (this.mode === Mode.Ship) {
      acc = (this.held ? SHIP_UP : -SHIP_DOWN) * g * weight + push;
    } else {
      this.vy = (this.held ? 1 : -1) * g * CELLS_PER_BEAT * speed * launch;
    }

    const wasGrounded = this.grounded;
    this.y += this.vy * dB + 0.5 * acc * dB * dB;
    this.vy += acc * dB;
    if (this.mode === Mode.Cube) {
      if (this.vy * g < -MAX_FALL * launch) this.vy = -MAX_FALL * launch * g;
      // A push has no end to it: it is held to a speed a player can still follow.
      if (push !== 0) { if (this.vy > LIFT_MAX) this.vy = LIFT_MAX; else if (this.vy < -LIFT_MAX) this.vy = -LIFT_MAX; }
    } else if (this.mode === Mode.Ship) {
      const top = SHIP_MAX * launch;
      if (this.vy > top) this.vy = top; else if (this.vy < -top) this.vy = -top;
    }
    this.grounded = false;

    this.collide(beat);
    if (this.dead) return;

    if (this.grounded) {
      if (!wasGrounded && this.air > 12) this.push(Ev.Land, this.air);
      this.air = 0;
      this.coyote = 0;
    } else {
      if (wasGrounded && this.mode === Mode.Cube) this.coyote = this.coyoteTicks;
      else if (this.coyote > 0) this.coyote--;
      this.air++;
    }

    // Visual rotation lives in the sim so replays and interpolation agree.
    if (this.mode === Mode.Cube) {
      if (this.grounded) {
        const target = Math.round(this.rot / (Math.PI / 2)) * (Math.PI / 2);
        this.rot += (target - this.rot) * 0.3;
      } else {
        this.rot -= Math.PI * dB * g;
      }
    } else if (this.mode === Mode.Ship) {
      const target = Math.atan2(this.vy, CELLS_PER_BEAT * speed) * 0.9;
      this.rot += (target - this.rot) * 0.25;
    } else {
      const target = this.grounded ? 0 : (this.vy > 0 ? 1 : -1) * Math.PI / 4;
      this.rot += (target - this.rot) * 0.5;
    }

    if (this.y < KILL_LOW || this.y > KILL_HIGH) this.die();
  }

  /** A body rests on a dynamic solid: the solid carries it from now on, and fires its channel if it has one. */
  private stoodOn(o: Obj, standing: boolean): void {
    if (standing) this.ride = o.id;
    if (o.fire >= 0) this.fire(o.fire, o.id);
  }

  /** Exchanges the player and the twin, so the same code moves either. */
  private swapBodies(): void {
    let n = this.y; this.y = this.ty; this.ty = n;
    n = this.vy; this.vy = this.tvy; this.tvy = n;
    n = this.rot; this.rot = this.trot; this.trot = n;
    n = this.grav; this.grav = this.tgrav; this.tgrav = n;
    n = this.coyote; this.coyote = this.tcoyote; this.tcoyote = n;
    n = this.air; this.air = this.tair; this.tair = n;
    n = this.py; this.py = this.tpy; this.tpy = n;
    n = this.prot; this.prot = this.tprot; this.tprot = n;
    n = this.ride; this.ride = this.tride; this.tride = n;
    n = this.zone; this.zone = this.tzone; this.tzone = n;
    let b = this.touch; this.touch = this.ttouch; this.ttouch = b;
    b = this.grounded; this.grounded = this.tgrounded; this.tgrounded = b;
  }

  private applyGate(o: Obj): void {
    const before = this.mode * 16 + (this.grav > 0 ? 0 : 1) + (this.mini ? 2 : 0) + (this.dual ? 4 : 0);
    this.gateBody(o, 1);
    if (this.dual && o.sub !== Gate.Dual) {
      // The twin goes through the same gate, mirrored: its "normal" gravity is the player's inverted.
      const mode = this.mode;
      const mini = this.mini;
      this.mode = before >> 4;
      this.mini = (before & 2) !== 0;
      this.swapBodies();
      this.gateBody(o, -1);
      this.swapBodies();
      this.mode = mode;
      this.mini = mini;
    }
    switch (o.sub) {
      case Gate.Dual:
        if (!this.dual) {
          // `v` is the height of the mirror line: the twin starts as the player's reflection in it.
          this.dual = true;
          this.ty = this.tpy = 2 * o.v - this.y;
          this.tvy = -this.vy;
          this.trot = this.tprot = -this.rot;
          this.tgrav = -this.grav;
          this.tgrounded = this.grounded;
          this.tcoyote = this.coyote;
          this.tair = this.air;
          // The twin stands on nothing the player stands on and is in no zone until it finds itself in one.
          this.tride = -1; this.tzone = -1; this.ttouch = false;
        }
        break;
      case Gate.Solo:
        this.dual = false;
        break;
    }
    const after = this.mode * 16 + (this.grav > 0 ? 0 : 1) + (this.mini ? 2 : 0) + (this.dual ? 4 : 0);
    if (after !== before) {
      // A press made for the old vehicle is not carried into the new one.
      if (after >> 4 !== before >> 4) this.buffer = 0;
      this.push(Ev.Gate, o.sub, o.id);
    }
  }

  /** What a gate does to one body. `up` is that body's normal gravity: 1 for the player, -1 for the twin. */
  private gateBody(o: Obj, up: number): void {
    // Vehicle gates always restore normal gravity, so a missed blue orb can
    // never leave the player inverted inside the next section.
    if (o.sub <= Gate.Wave && this.grav !== up) { this.grav = up; this.grounded = false; }
    switch (o.sub) {
      case Gate.Cube:
        if (this.mode !== Mode.Cube) { this.mode = Mode.Cube; this.vy *= 0.5; this.grounded = false; }
        break;
      case Gate.Ship:
        if (this.mode !== Mode.Ship) { this.mode = Mode.Ship; this.vy *= 0.4; this.rot = 0; }
        break;
      case Gate.Wave:
        if (this.mode !== Mode.Wave) { this.mode = Mode.Wave; this.vy = 0; this.rot = 0; }
        break;
      case Gate.Flip:
        if (this.grav === up) { this.grav = -up; this.vy *= 0.5; this.grounded = false; }
        break;
      case Gate.Unflip:
        if (this.grav !== up) { this.grav = up; this.vy *= 0.5; this.grounded = false; }
        break;
      case Gate.Mini:
        // Feet stay where they are: a body standing on something shrinks towards it.
        if (!this.mini) { this.mini = true; if (this.grounded) this.y -= (HALF - MINI_HALF) * this.grav; }
        break;
      case Gate.Big:
        if (this.mini) { this.mini = false; if (this.grounded) this.y += (HALF - MINI_HALF) * this.grav; }
        break;
    }
  }

  private collide(beat: number): void {
    const L = this.level;
    const wave = this.mode === Mode.Wave;
    const mini = this.mini;
    const half = wave ? (mini ? WAVE_HALF * 0.6 : WAVE_HALF) : mini ? MINI_HALF : HALF;
    const inner = (wave ? (mini ? WAVE_INNER * 0.6 : WAVE_INNER) : mini ? MINI_INNER : INNER) + this.solidPad;
    const hz = (wave ? (mini ? WAVE_HALF * 0.48 : WAVE_HALF * 0.8) : mini ? MINI_HAZARD_HALF : HAZARD_HALF) + this.hazardPad;
    // Mini jumps are shorter, and everything that launches the body scales with them and with the zone it is in.
    const lift = (mini ? MINI_JUMP_V / JUMP_V : 1) * this.launch;
    const P = this.place;
    let struck = -1, above = 0;
    const x = this.x;
    const nb = L.buckets.length;
    let b0 = Math.floor((x - 1.6) / BUCKET) - L.bucketOrigin;
    let b1 = Math.floor((x + 1.6) / BUCKET) - L.bucketOrigin;
    if (b0 < 0) b0 = 0;
    if (b1 >= nb) b1 = nb - 1;
    const stamp = ++this.stamp;
    const seen = this.seen;
    const objs = L.objs;
    const slideBoth = this.mode !== Mode.Cube;

    // Pass 1 – solids: land, slide or die.
    for (let b = b0; b <= b1; b++) {
      const list = L.buckets[b];
      for (let i = 0; i < list.length; i++) {
        const o = objs[list[i]];
        if (o.kind !== Kind.Solid || seen[o.id] === stamp) continue;
        seen[o.id] = stamp;
        const y = this.y;
        let ox0 = o.x0, oy0 = o.y0, ox1 = o.x1, oy1 = o.y1;
        if (o.dyn) {
          // It is where its travel and its channel put it at this step, if it is there at all.
          placeOf(o, beat, this.firedBeat(o), P);
          if (!P.there) continue;
          ox0 = o.cx0 + P.dx; ox1 = o.cx1 + P.dx; oy0 = o.cy0 + P.dy; oy1 = o.cy1 + P.dy;
          // A body that another surface at the same height has already caught rests on this one as well: which of
          // two level surfaces is looked at first must not decide whether a platform was touched.
          if (this.vy === 0 && x + half > ox0 && x - half < ox1) {
            if (this.grav > 0 ? Math.abs(y - half - oy1) < REST : Math.abs(y + half - oy0) < REST) { this.stoodOn(o, true); continue; }
          }
        }
        if (x + half <= ox0 || x - half >= ox1 || y + half <= oy0 || y - half >= oy1) continue;
        if (this.vy <= 0 && this.py - half >= oy1 - SNAP && (this.grav > 0 || slideBoth)) {
          if (struck < 0) struck = -this.vy;
          this.y = oy1 + half;
          this.vy = 0;
          if (this.grav > 0) this.grounded = true;
          if (o.dyn) this.stoodOn(o, this.grav > 0);
          continue;
        }
        if (this.vy >= 0 && this.py + half <= oy0 + SNAP && (this.grav < 0 || slideBoth)) {
          if (struck < 0) { struck = this.vy; above = 1; }
          this.y = oy0 - half;
          this.vy = 0;
          if (this.grav < 0) this.grounded = true;
          if (o.dyn) this.stoodOn(o, this.grav < 0);
          continue;
        }
        if (x + inner > ox0 && x - inner < ox1 && y + inner > oy0 && y - inner < oy1) {
          this.die();
          return;
        }
      }
    }
    // A flying body that has just come against a surface: felt once, when it strikes.
    if (struck >= 0) {
      if (!this.touch && slideBoth) this.push(Ev.Bump, Math.round(struck * 10), above);
      this.touch = true;
    } else {
      this.touch = false;
    }

    // Pass 2 – hazards and interactive objects.
    const y = this.y;
    for (let b = b0; b <= b1; b++) {
      const list = L.buckets[b];
      for (let i = 0; i < list.length; i++) {
        const o = objs[list[i]];
        if (o.kind === Kind.Solid || o.kind === Kind.Gate || o.kind === Kind.Zone || seen[o.id] === stamp) continue;
        seen[o.id] = stamp;
        switch (o.kind) {
          case Kind.Spike:
            if (o.dyn) {
              placeOf(o, beat, this.firedBeat(o), P);
              if (P.there && x + hz > o.cx0 + P.dx && x - hz < o.cx1 + P.dx && y + hz > o.cy0 + P.dy && y - hz < o.cy1 + P.dy) { this.die(); return; }
              break;
            }
            if (x + hz > o.x0 && x - hz < o.x1 && y + hz > o.y0 && y - hz < o.y1) { this.die(); return; }
            break;
          case Kind.Trigger:
            if (this.fired[o.fire] < 0 && x + half > o.x0 && x - half < o.x1 && y + half > o.y0 && y - half < o.y1) this.fire(o.fire, o.id);
            break;
          case Kind.Saw: {
            let cx = o.x, cy = o.y;
            if (o.mx !== 0 || o.my !== 0) {
              const w = wobble(beat / o.period + o.phase);
              cx += o.mx * w; cy += o.my * w;
            }
            const dx = Math.max(Math.abs(x - cx) - hz, 0);
            const dy = Math.max(Math.abs(y - cy) - hz, 0);
            const r = o.v * 0.82;
            if (dx * dx + dy * dy < r * r) { this.die(); return; }
            break;
          }
          case Kind.Pad:
            if (this.used[o.slot] === 0 && x + half > o.x0 && x - half < o.x1 && y + half > o.y0 && y - half < o.y1) {
              this.used[o.slot] = 1;
              this.pads++;
              if (o.sub === Pad.Jump) {
                this.vy = PAD_V * lift * this.grav;
              } else {
                this.grav = -this.grav;
                this.vy = -PAD_FLIP_V * lift * this.grav;
              }
              this.grounded = false;
              this.coyote = 0;
              this.push(Ev.Pad, o.sub, o.id);
            }
            break;
          case Kind.Orb:
            if (((this.held && this.fresh) || this.buffer > 0) && this.used[o.slot] === 0 &&
                x + half > o.x0 && x - half < o.x1 && y + half > o.y0 && y - half < o.y1) {
              this.used[o.slot] = 1;
              this.fresh = false;
              this.buffer = 0;
              this.orbs++;
              if (o.sub === Orb.Jump) {
                this.vy = JUMP_V * lift * this.grav;
              } else {
                this.grav = -this.grav;
                this.vy = -ORB_FLIP_V * lift * this.grav;
              }
              this.grounded = false;
              this.coyote = 0;
              this.push(Ev.Orb, o.sub + this.action() * 16, o.id);
            }
            break;
          case Kind.Shard:
            if (this.used[o.slot] === 0 && x + half > o.x0 && x - half < o.x1 && y + half > o.y0 && y - half < o.y1) {
              this.used[o.slot] = 1;
              this.shards |= 1 << o.v;
              this.push(Ev.Shard, o.v, o.id);
            }
            break;
        }
      }
    }
  }
}

/** Position of a (possibly moving) saw at a given beat. */
export function sawCenter(o: Obj, beat: number, out: { x: number; y: number }): void {
  if (o.mx !== 0 || o.my !== 0) {
    const w = wobble(beat / o.period + o.phase);
    out.x = o.x + o.mx * w;
    out.y = o.y + o.my * w;
  } else {
    out.x = o.x;
    out.y = o.y;
  }
}
