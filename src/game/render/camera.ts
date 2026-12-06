import { damp } from '../../engine/math.ts';

/**
 * What the camera is told about the run beyond where the player is (3.0). All of it is optional: left out, the
 * camera frames the player exactly as it did in 2.6.
 */
export interface CameraCue {
  /** Scroll speed, 1 at normal. */
  speed: number;
  /** How fast the player is being carried up (positive) or down, in cells per beat: by a platform, or by a draught. 0 otherwise. */
  carry: number;
  /** False under Reduced motion: the camera then neither leads nor kicks nor breathes. */
  motion: boolean;
}

/** How far the player's column moves towards the left edge at top speed, as a share of the screen's width. */
export const LOOK_AHEAD = 0.045;
/** Furthest the view leans up or down towards where the player is being carried, in cells. */
export const CARRY_LEAD = 1.1;
/** Furthest an impact moves the picture, in cells. */
export const KICK_MAX = 0.16;
/** How far the view opens when a section lands, as a share of its size. */
export const BREATH = 0.035;

/**
 * Side-scrolling camera in world cells. Keeps the player at a fixed screen
 * column, shows the ground line low in the frame and rises only when the
 * action leaves the lower part of the screen.
 *
 * 3.0 adds four things, each tied to something the run is doing, and one rule
 * over all of them: **the player never sees less of what is coming than
 * without them.** The column only ever moves towards the left edge (more
 * ahead), the view only ever opens (never closes in), the lean is small and
 * the kick is smaller.
 *
 * - Speed: the faster the track scrolls, the further left the player sits.
 * - Carrying: on a lift or in a draught the view leans the way the player is
 *   going, so the landing comes into view before it is reached.
 * - Impact: a hard landing or a platform giving way nudges the picture.
 * - Sections: when a part of the song lands, the view opens for a moment.
 */
export class Camera {
  x = 0;
  y = 0;
  /** Device pixels per cell. */
  scale = 40;
  zoom = 1;
  zoomTarget = 1;
  viewW = 20;
  viewH = 11;
  /** Fraction of the screen width where the player sits. */
  anchor = 0.3;
  private rise = 0;
  /** The lean towards where the player is carried, in cells. */
  private lean = 0;
  /** The nudge of an impact and how fast it is moving, in cells. A spring that settles in about a fifth of a second. */
  private kickY = 0;
  private kickV = 0;
  /** 1 as a section lands, dying away: how far open the view is. */
  private breath = 0;
  private shakeAmp = 0;
  private shakeT = 0;
  shakeX = 0;
  shakeY = 0;
  /** Menu backdrop: push the action to the right, clear of the menu column. */
  backdrop = false;
  private portrait = false;
  private width = 1;
  private height = 1;

  layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.portrait = height > width;
    this.apply();
  }

  private apply(): void {
    this.scale = Math.min(this.height / 11.5, this.width / 15) * this.zoom * (1 - BREATH * this.breath);
    this.viewW = this.width / this.scale;
    this.viewH = this.height / this.scale;
  }

  /** World height of the ground line above the bottom edge of the view. */
  private groundMargin(): number {
    return Math.min(this.viewH * 0.3, Math.max(2.6, this.viewH * 0.24));
  }

  follow(px: number, py: number, dt: number, snap = false, cue?: CameraCue): void {
    this.zoom = snap ? this.zoomTarget : damp(this.zoom, this.zoomTarget, 3, dt);
    const motion = !!cue && cue.motion;
    this.breath = snap || !motion ? 0 : this.breath * Math.exp(-dt * 2.6);
    if (this.breath < 0.002) this.breath = 0;
    this.apply();
    const base = this.viewH / 2 - this.groundMargin();
    const over = Math.max(0, py - (base + this.viewH * 0.12)) * 0.72;
    this.rise = snap ? over : damp(this.rise, over, 4.5, dt);
    // Faster track, more room ahead. Only ever towards the left edge.
    const fast = motion ? Math.max(0, Math.min(1, (cue!.speed - 1) / 0.5)) : 0;
    const anchor = (this.portrait ? 0.22 : this.backdrop ? 0.58 : 0.3) - LOOK_AHEAD * fast;
    this.anchor = snap ? anchor : damp(this.anchor, anchor, 3, dt);
    this.x = px + (0.5 - this.anchor) * this.viewW;
    // Carried up or down: lean that way. Twelve cells a beat is as fast as anything carries.
    const want = motion ? Math.max(-1, Math.min(1, cue!.carry / 8)) * CARRY_LEAD : 0;
    this.lean = snap ? want : damp(this.lean, want, 3.5, dt);
    if (snap || !motion) { this.kickY = 0; this.kickV = 0; } else if (this.kickY !== 0 || this.kickV !== 0) {
      for (let left = dt; left > 0; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        this.kickV += (-this.kickY * 900 - this.kickV * 46) * h;
        this.kickY += this.kickV * h;
      }
      this.kickY = Math.max(-KICK_MAX, Math.min(KICK_MAX, this.kickY));
      if (Math.abs(this.kickY) < 0.0005 && Math.abs(this.kickV) < 0.01) { this.kickY = 0; this.kickV = 0; }
    }
    this.y = base + this.rise + this.lean + this.kickY;

    if (this.shakeAmp > 0.001) {
      this.shakeT += dt * 62;
      this.shakeX = Math.sin(this.shakeT * 1.31) * this.shakeAmp;
      this.shakeY = Math.cos(this.shakeT * 1.77) * this.shakeAmp;
      this.shakeAmp *= Math.exp(-dt * 9);
    } else {
      this.shakeAmp = this.shakeX = this.shakeY = 0;
    }
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
  }

  /**
   * An impact: the picture is nudged the way the blow went (`dir` +1 up, -1 down) and springs back. `strength` 0..1.
   * It moves everything on screen together, by at most `KICK_MAX` cells.
   */
  kick(dir: number, strength: number): void {
    const k = Math.max(0, Math.min(1, strength));
    this.kickV += (dir >= 0 ? 1 : -1) * k * 4.2;
    this.kickV = Math.max(-4.2, Math.min(4.2, this.kickV));
  }

  /** A section of the song has landed: the view opens by `BREATH` (times `amount`, 0..1) and closes again. */
  breathe(amount = 1): void {
    this.breath = Math.max(this.breath, Math.max(0, Math.min(1, amount)));
  }

  /** Where the camera stands when the player is on the ground and nothing moves it, in cells. */
  get restY(): number { return this.viewH / 2 - this.groundMargin(); }

  /** How much of the track is in view ahead of a player at `px`, in cells. */
  ahead(px: number): number { return this.right - px; }

  get left(): number { return this.x - this.viewW / 2; }
  get right(): number { return this.x + this.viewW / 2; }
  /** Ground line (y = 0) in device pixels from the bottom of the screen. */
  get horizonPx(): number { return (0 - (this.y + this.shakeY)) * this.scale + this.height / 2; }
}
