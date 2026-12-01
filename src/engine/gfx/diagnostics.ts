/**
 * A running record of how rendering is going: frame timing, and the things
 * that should not happen during play (the context being lost, the canvas being
 * resized, a WebGL error). It only counts and keeps a short log, so it costs
 * nothing worth measuring; the one expensive question, asking WebGL whether an
 * error occurred, is put by the game once every couple of seconds.
 *
 * It exists so a display fault on a device nobody here can test (a particular
 * Chromebook, say) can be reported with facts: Settings > Video copies the
 * report.
 */

/** A frame this long has missed at least two refreshes of a 60 Hz screen: visible as a hitch. */
export const LONG_FRAME_MS = 50;
/** A frame this long is the page having been held up (a hidden tab, a blocked thread), not slow drawing. */
export const STALL_MS = 250;
const MAX_EVENTS = 24;
/** Of those, at most this many may be about frame timing, so a slow device cannot push the faults out of the log. */
const MAX_TIMING_EVENTS = 8;
/** The log takes at most one line about frame timing in this many seconds of play. */
const TIMING_LOG_GAP = 5;

export type DiagKind = 'context-lost' | 'context-restored' | 'resize' | 'gl-error' | 'long-frames' | 'stall' | 'error';

export interface DiagEvent {
  /** Seconds since the page opened. */
  at: number;
  kind: DiagKind;
  detail: string;
}

/** What the graphics system says about itself. Read once when the context is created. */
export interface GpuInfo {
  renderer: string;
  vendor: string;
  version: string;
  shading: string;
  maxTextureSize: number;
  maxViewport: [number, number];
  /** Context attributes as granted, which is not always as asked. */
  attributes: Record<string, unknown>;
}

const GL_ERRORS: Record<number, string> = {
  0x0500: 'INVALID_ENUM', 0x0501: 'INVALID_VALUE', 0x0502: 'INVALID_OPERATION',
  0x0505: 'OUT_OF_MEMORY', 0x0506: 'INVALID_FRAMEBUFFER_OPERATION', 0x9242: 'CONTEXT_LOST_WEBGL',
};
export const glErrorName = (code: number): string => GL_ERRORS[code] ?? `0x${code.toString(16)}`;

export class RenderDiagnostics {
  frames = 0;
  longFrames = 0;
  stalls = 0;
  /** The longest frame so far that was not a stall, in milliseconds. */
  worstMs = 0;
  contextLost = 0;
  contextRestored = 0;
  resizes = 0;
  glErrors = 0;
  gpu: GpuInfo | null = null;
  readonly events: DiagEvent[] = [];
  /** Seconds of frames counted: what the timing lines are spaced by. */
  private played = 0;
  private lastTimingLog = -Infinity;
  private longSinceLog = 0;
  private stallsSinceLog = 0;
  private readonly now: () => number;

  /** `now` gives the time an event is logged at, in seconds; the default is the time since the page opened. */
  constructor(now: () => number = () => performance.now() / 1000) {
    this.now = now;
  }

  /** Counts one frame of `ms` milliseconds. */
  frame(ms: number): void {
    this.frames++;
    this.played += ms / 1000;
    if (ms >= STALL_MS) {
      this.stalls++;
      this.stallsSinceLog++;
    } else {
      if (ms > this.worstMs) this.worstMs = ms;
      if (ms <= LONG_FRAME_MS) return;
      this.longFrames++;
      this.longSinceLog++;
    }
    if (this.played - this.lastTimingLog < TIMING_LOG_GAP) return;
    const parts: string[] = [];
    if (this.longSinceLog > 0) parts.push(`${this.longSinceLog} over ${LONG_FRAME_MS} ms`);
    if (this.stallsSinceLog > 0) parts.push(`${this.stallsSinceLog} held up for ${STALL_MS} ms or more`);
    this.note(this.longSinceLog > 0 ? 'long-frames' : 'stall', `${parts.join(', ')}, the last ${Math.round(ms)} ms`);
    this.lastTimingLog = this.played;
    this.longSinceLog = 0;
    this.stallsSinceLog = 0;
  }

  note(kind: DiagKind, detail: string): void {
    if (kind === 'context-lost') this.contextLost++;
    else if (kind === 'context-restored') this.contextRestored++;
    else if (kind === 'resize') this.resizes++;
    else if (kind === 'gl-error') this.glErrors++;
    const ev = this.events;
    ev.push({ at: this.now(), kind, detail });
    // Timing lines give way first: the oldest of them goes once there are too many, whatever else is in the log.
    const timing = (e: DiagEvent): boolean => e.kind === 'long-frames' || e.kind === 'stall';
    if (timing(ev[ev.length - 1]) && ev.filter(timing).length > MAX_TIMING_EVENTS) ev.splice(ev.findIndex(timing), 1);
    if (ev.length > MAX_EVENTS) ev.shift();
  }

  /** The report as lines of text. `head` goes first: what the game knows that this record does not. */
  report(head: string[] = []): string[] {
    const g = this.gpu;
    const a = g?.attributes ?? {};
    const yes = (v: unknown): string => (v ? 'yes' : 'no');
    const out = [...head];
    if (g) {
      out.push(
        `Graphics: ${g.renderer}${g.vendor ? ` (${g.vendor})` : ''}`,
        `WebGL: ${g.version} · ${g.shading}`,
        `Limits: texture ${g.maxTextureSize}, viewport ${g.maxViewport[0]}×${g.maxViewport[1]}`,
        `Context: alpha ${yes(a.alpha)}, antialias ${yes(a.antialias)}, keeps buffer ${yes(a.preserveDrawingBuffer)}, low latency ${yes(a.desynchronized)}, power ${String(a.powerPreference ?? 'default')}`,
      );
    } else {
      out.push('Graphics: not read');
    }
    const share = this.frames > 0 ? (this.longFrames / this.frames) * 100 : 0;
    out.push(
      `Frames: ${this.frames}, over ${LONG_FRAME_MS} ms: ${this.longFrames} (${share.toFixed(1)}%), longest ${Math.round(this.worstMs)} ms, held up: ${this.stalls}`,
      `Context lost: ${this.contextLost}, restored: ${this.contextRestored}`,
      `Canvas resized: ${this.resizes}`,
      `WebGL errors: ${this.glErrors}`,
    );
    if (this.events.length > 0) {
      out.push('Log:');
      for (const e of this.events) out.push(`  ${e.at.toFixed(1)} s  ${e.kind}  ${e.detail}`);
    }
    return out;
  }
}
