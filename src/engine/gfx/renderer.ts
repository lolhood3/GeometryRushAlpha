import type { RGB } from './color.ts';
import { RenderDiagnostics, glErrorName, type GpuInfo } from './diagnostics.ts';
import { PIECE_VERTICES, ribbonMesh, VERTEX_FLOATS } from './ribbon.ts';
import { BG_FS, BG_VS, LIT_FS, MAX_LIGHTS, RIBBON_FS, RIBBON_VS, SCENERY_FS, SHAPE_FS, SHAPE_VS, SOLID_VS, skyFs, solidFs } from './shaders.ts';

export const Shape = { Box: 0, Circle: 1, Tri: 2, Saw: 3, Blob: 4, Fade: 5, Block: 6, Hex: 7, Floor: 8 } as const;

/**
 * Materials. A shape is emissive unless `Lit` is added to its number: an emissive shape looks the same wherever it
 * is, which is what hazards and everything the player must read at speed use. A lit shape also takes light from the
 * frame's lights, with a bevel round its rim that gives it relief. `Shape.Floor` is always lit.
 */
export const Lit = 16;
/**
 * The parts of a scene's solid (3.0, see `SOLID_VS`): its front, the faces that run back from it, and its picture
 * in what lies below. They are drawn by the scene's own program. With no scene, or with its solids switched off,
 * the front is an ordinary lit block and the rest is not drawn at all.
 */
export const Solid = { Front: 32, Top: 33, Under: 34, Left: 35, Right: 36, Mirror: 37 } as const;

/**
 * Scenery (3.0, see `SCENERY_FS`): a rectangle whose colour runs from `fill` at its top to `line` at its foot, a
 * puff of light, and a rectangle of light. For the plain shapes of a place; they cost a fraction of what a shape does.
 */
export const Scenery = { Rect: 48, Puff: 49, Glint: 50 } as const;

/** What a scene gives the renderer: the GLSL of its sky, of what lies under its track, and of the material its solids are made of. */
export interface SceneSource {
  id: string;
  /** Above the horizon. Defines `vec3 shade(vec2 fc)`. See `skyFs`. */
  sky: string;
  /** Below the horizon. Defines `vec3 shade(vec2 fc)`. See `skyFs`. */
  under: string;
  /** Defines `front`, `face` and `mirror`. See `solidFs`. */
  material: string;
}

/** What the sky of a scene is told each frame. See `skyFs` for what each means. */
export interface SkyParams {
  time: number;
  /** Device pixels in a cell of the track. */
  cell: number;
  /** The scene's horizon, in device pixels from the bottom. */
  horizon: number;
  /** How far the track has gone by, in device pixels. */
  scroll: number;
  /** What the scene has come to: four numbers that are the scene's own. */
  state: Float32Array;
  pulse: number;
  level: number;
  /** The whole sky, or its plain form (the Low setting). */
  full: boolean;
  /** The scene's light on screen: x, y in device pixels from the bottom left, and its radius. */
  sun: Float32Array;
  /** The scene's colours for this frame: eight for the sky and eight for what is under the track, three numbers each. */
  col: Float32Array;
  ucol: Float32Array;
  acc: RGB;
  /** Two lights of play: x, y, reach in device pixels each; and their colours. A reach of 0 is no light. */
  glow: Float32Array;
  gcol: Float32Array;
  /** Something that has just happened: x, y in device pixels, how far through it is (negative: nothing), how strong. */
  event: Float32Array;
}

interface SkyPass { prog: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
interface SceneProgram {
  /** The sky and what is under the track, whole; then the same two in their plain form. */
  passes: SkyPass[];
  solid: WebGLProgram;
  /** Uniforms of the solids (`m_`). */
  u: Record<string, WebGLUniformLocation | null>;
}
const SKY_UNIFORMS = ['u_res', 'u_time', 'u_cell', 'u_horizon', 'u_scroll', 'u_state', 'u_mood', 'u_sun', 'u_col', 'u_acc', 'u_glow', 'u_gcol', 'u_event'];
const SOLID_UNIFORMS = ['u_cam', 'u_px', 'u_vp', 'u_light', 'u_lcol', 'u_nl', 'u_key', 'u_keycol', 'u_detail'];
/** Changes of material one batch holds before it has to be drawn. */
const MAX_RUNS = 64;

const STRIDE = 48;
const MAX_INSTANCES = 4096;
/** Room for a ribbon of 128 pieces; the longest trail has 96 points. */
const MAX_RIBBON_VERTS = 128 * PIECE_VERTICES;

/**
 * How the WebGL context is asked for.
 *
 * `desynchronized` must stay off. It asks the browser to skip its compositor
 * and hand the canvas to the screen directly. On ChromeOS that means the
 * screen reads the very buffer the game is drawing into, so it can show a
 * frame that has only just been wiped, or one with the backdrop drawn and
 * nothing else yet: the picture flickers. This game redraws the whole canvas
 * every frame, in several passes, which is exactly the case that hint is not
 * for. Left off, every frame goes to the screen whole.
 *
 * No antialiasing, depth or stencil buffer: the shapes are antialiased in the
 * shader and drawn back to front, and the smaller buffer matters on a weak
 * graphics chip.
 */
export const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false, antialias: false, depth: false, stencil: false,
  premultipliedAlpha: true, preserveDrawingBuffer: false,
  powerPreference: 'high-performance', desynchronized: false,
};

export interface BackgroundParams {
  time: number;
  pulse: number;
  energy: number;
  /** Ground line in device pixels from the bottom of the canvas. */
  horizon: number;
  /** Horizontal scroll in device pixels. */
  scroll: number;
  quality: number;
  sky0: RGB;
  sky1: RGB;
  acc: RGB;
  acc2: RGB;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return sh;
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link failed: ${gl.getProgramInfoLog(prog)}`);
  }
  return prog;
}

/**
 * Minimal WebGL2 renderer built for this game's look: every primitive is an
 * instanced quad whose fragment shader evaluates a signed-distance shape with
 * fill, inner stroke and additive glow. Shapes are drawn in the order they are
 * queued: a batch is one buffer upload and one draw call for every run of one
 * material (emissive or lit). Trails use a small ribbon program and the sky is
 * a single full-screen procedural pass.
 */
export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  width = 1;
  height = 1;
  /** Device pixels per CSS pixel actually used for the backbuffer. */
  pixelRatio = 1;
  lost = false;
  /** Instances submitted during the last frame (diagnostics). */
  lastInstances = 0;
  /** False to draw without lights: lit shapes then look as emissive ones do. For weak devices. */
  lighting = true;
  /** False to leave the floor plain. */
  floorGrid = true;
  /** The beat pulse, 0..1, for materials that answer it. Set once a frame. */
  pulse = 0;
  /** Lit instances in the last frame. */
  lastLit = 0;
  /** Draw calls the shapes of the last frame took: one for every run of one material. */
  lastRuns = 0;
  /**
   * Lights that were added in the last frame after something lit had already been drawn, and so did not light it.
   * Always 0 when the frame is put together properly: every light is added before the first shape.
   */
  lateLights = 0;
  private frameLit = 0;
  private frameRuns = 0;
  private frameLate = 0;
  private litDrawn = false;
  /** Where each run of one material starts in the batch, and whether it is lit. */
  private readonly runStart = new Int32Array(MAX_RUNS + 1);
  private readonly runLit = new Uint8Array(MAX_RUNS);
  /** The scene whose programs are in use, or null: then there is no scene and everything is drawn as before 3.0. */
  private scene: SceneProgram | null = null;
  private readonly scenes = new Map<string, SceneProgram | null>();
  /** False to draw a scene's solids as ordinary lit blocks, without faces or material. */
  solids = true;
  /** 1 for the surface of the scene's material, 0 for its flat colour. */
  surface = 1;
  /** Solid instances (fronts, faces, pictures) in the last frame. */
  lastSolid = 0;
  /** Draw calls of the last frame, the sky and the ribbons included. */
  lastCalls = 0;
  private frameSolid = 0;
  private frameCalls = 0;
  /** Scenery instances in the last frame. */
  lastScenery = 0;
  private frameScenery = 0;
  /**
   * Set to time what the graphics chip spends on each frame, where the browser lets a page ask (the look room
   * does; the game never does). `gpuMs` is then the latest answer, a few frames old, or -1 while there is none.
   * `gpuTimer` says whether this device can be asked at all.
   */
  timeGpu = false;
  gpuMs = -1;
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null | undefined;
  private readonly queries: WebGLQuery[] = [];
  private openQuery: WebGLQuery | null = null;
  /** The point faces run back towards, in the world, and how far towards it they go. */
  private readonly vanish = new Float32Array([0, 0, 0.05]);
  /** The scene's light: where it is in the world, its strength, and its colour. */
  private readonly key = new Float32Array([0, 0, 0, 0]);
  private readonly keyCol = new Float32Array([1, 1, 1]);
  private sceneryProg!: WebGLProgram;
  /**
   * The two foremost lights of the last frame: x, y, reach in the world, then their colour, six numbers each. The
   * sky is drawn before the track says what shines, so what the place shows of play's lights is a frame old: a
   * soft pool of light a sixtieth of a second late. A reach of 0 is no light.
   */
  readonly lastLights = new Float32Array(12);
  private runCount = 0;
  /** The instance the vertex array's instance attributes are pointed at. */
  private pointed = 0;
  private litProg!: WebGLProgram;
  /** Lights in this frame. */
  lightCount = 0;
  private readonly lightPos = new Float32Array(MAX_LIGHTS * 4);
  private readonly lightCol = new Float32Array(MAX_LIGHTS * 3);
  private readonly lightRank = new Float64Array(MAX_LIGHTS);
  /** Frame timing and rendering faults since the game opened. */
  readonly diag = new RenderDiagnostics();
  /** Called when the browser takes the context away, and when it has been rebuilt. */
  onContextLost: (() => void) | null = null;
  onContextRestored: (() => void) | null = null;

  private camX = 0;
  private camY = 0;
  private camScale = 1;

  private shapeProg!: WebGLProgram;
  private ribbonProg!: WebGLProgram;
  private bgProg!: WebGLProgram;
  private shapeVao!: WebGLVertexArrayObject;
  private ribbonVao!: WebGLVertexArrayObject;
  private bgVao!: WebGLVertexArrayObject;
  private instanceBuf!: WebGLBuffer;
  private ribbonBuf!: WebGLBuffer;
  private u: Record<string, WebGLUniformLocation | null> = {};

  private readonly data = new ArrayBuffer(MAX_INSTANCES * STRIDE);
  private readonly f32 = new Float32Array(this.data);
  private readonly u32 = new Uint32Array(this.data);
  private count = 0;
  private frameInstances = 0;
  private readonly ribbonData = new Float32Array(MAX_RIBBON_VERTS * VERTEX_FLOATS);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.setup();
    this.diag.gpu = this.describe();
    canvas.addEventListener('webglcontextlost', (e) => {
      // Without this the browser never offers the context back.
      e.preventDefault();
      this.lost = true;
      this.diag.note('context-lost', `at ${this.width}×${this.height}`);
      this.onContextLost?.();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      // Everything made with the old context is gone: programs, buffers and vertex arrays are built again.
      try {
        this.setup();
      } catch (err) {
        this.diag.note('error', `could not rebuild after a lost context: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
      this.lost = false;
      this.diag.gpu = this.describe();
      this.diag.note('context-restored', `at ${this.width}×${this.height}`);
      this.onContextRestored?.();
    });
  }

  /** What the graphics system reports about itself and about the context it actually gave. */
  private describe(): GpuInfo {
    const gl = this.gl;
    const str = (v: unknown): string => (typeof v === 'string' ? v : '');
    // Chrome gives the real names here; where it does not, the debug extension has them.
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
    return {
      renderer: str(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null) || str(gl.getParameter(gl.RENDERER)) || 'unknown',
      vendor: str(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null) || str(gl.getParameter(gl.VENDOR)),
      version: str(gl.getParameter(gl.VERSION)),
      shading: str(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
      maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0,
      maxViewport: [viewport?.[0] ?? 0, viewport?.[1] ?? 0],
      attributes: { ...(gl.getContextAttributes() ?? {}) },
    };
  }

  /**
   * Asks WebGL whether anything has gone wrong since the last time. The answer
   * has to come back from the graphics process, which holds the frame up, so
   * this is for an occasional check and never for every frame.
   */
  checkErrors(): void {
    if (this.lost) return;
    const gl = this.gl;
    for (let i = 0; i < 4; i++) {
      const code = gl.getError();
      if (code === gl.NO_ERROR || code === gl.CONTEXT_LOST_WEBGL) return;
      this.diag.note('gl-error', glErrorName(code));
    }
  }

  private setup(): void {
    const gl = this.gl;
    this.timerExt = undefined; this.queries.length = 0; this.openQuery = null; this.gpuMs = -1;
    // Programs of a scene belonged to the old context, if there was one: they are built again when asked for.
    this.scenes.clear();
    this.scene = null;
    this.shapeProg = link(gl, SHAPE_VS, SHAPE_FS);
    this.ribbonProg = link(gl, RIBBON_VS, RIBBON_FS);
    this.bgProg = link(gl, BG_VS, BG_FS);
    const loc = (p: WebGLProgram, name: string, key = name) => { this.u[key] = gl.getUniformLocation(p, name); };
    loc(this.shapeProg, 'u_cam', 's_cam'); loc(this.shapeProg, 'u_px', 's_px');
    this.litProg = link(gl, SHAPE_VS, LIT_FS);
    this.sceneryProg = link(gl, SHAPE_VS, SCENERY_FS);
    loc(this.sceneryProg, 'u_cam', 'y_cam'); loc(this.sceneryProg, 'u_px', 'y_px');
    loc(this.litProg, 'u_cam', 'l_cam'); loc(this.litProg, 'u_px', 'l_px');
    loc(this.litProg, 'u_light', 'l_light'); loc(this.litProg, 'u_lcol', 'l_lcol'); loc(this.litProg, 'u_nl', 'l_nl'); loc(this.litProg, 'u_env', 'l_env');
    loc(this.ribbonProg, 'u_cam', 'r_cam'); loc(this.ribbonProg, 'u_color', 'r_color'); loc(this.ribbonProg, 'u_core', 'r_core');
    for (const n of ['u_res', 'u_time', 'u_pulse', 'u_energy', 'u_horizon', 'u_scroll', 'u_quality', 'u_sky0', 'u_sky1', 'u_acc', 'u_acc2']) {
      loc(this.bgProg, n);
    }

    // Shape VAO: static unit quad + one interleaved per-instance buffer.
    this.shapeVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.shapeVao);
    const quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instanceBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    const attr = (i: number, size: number, type: number, norm: boolean, offset: number) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, STRIDE, offset);
      gl.vertexAttribDivisor(i, 1);
    };
    attr(1, 2, gl.FLOAT, false, 0);
    attr(2, 2, gl.FLOAT, false, 8);
    attr(3, 2, gl.FLOAT, false, 16);
    attr(4, 2, gl.FLOAT, false, 24);
    attr(5, 2, gl.FLOAT, false, 32);
    attr(6, 4, gl.UNSIGNED_BYTE, true, 40);
    attr(7, 4, gl.UNSIGNED_BYTE, true, 44);
    this.pointed = 0;

    this.ribbonVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.ribbonVao);
    this.ribbonBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.ribbonData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    // Position, then (distance from the centre line, half width there, alpha).
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERTEX_FLOATS * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, VERTEX_FLOATS * 4, 8);

    this.bgVao = gl.createVertexArray()!;
    gl.bindVertexArray(null);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Resizes the backbuffer. Returns true when the size actually changed. */
  resize(cssW: number, cssH: number, pixelRatio: number): boolean {
    const w = Math.max(1, Math.round(cssW * pixelRatio));
    const h = Math.max(1, Math.round(cssH * pixelRatio));
    this.pixelRatio = pixelRatio;
    if (w === this.width && h === this.height) return false;
    // Setting the size throws the picture away, so it is only done when the size really changes
    // and only from inside a frame, which draws the new one before anything is shown.
    this.width = this.canvas.width = w;
    this.height = this.canvas.height = h;
    this.diag.note('resize', `${w}×${h}`);
    return true;
  }

  begin(): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.width, this.height);
    this.count = 0;
    this.runCount = 0;
    this.frameInstances = 0;
    this.frameLit = 0;
    this.frameRuns = 0;
    this.frameLate = 0;
    this.frameSolid = 0;
    this.frameCalls = 0;
    this.frameScenery = 0;
    this.litDrawn = false;
    this.lightCount = 0;
  }

  /**
   * Chooses the scene whose sky and material are drawn, building its programs the first time (some milliseconds:
   * call it when a track is entered, not in a frame). Both forms of the sky are built then, so that a change of
   * setting in the middle of a run builds nothing. Null for no scene. Returns false when the scene's programs
   * could not be built: the renderer then has no scene, says why in its diagnostics, and draws as before 3.0.
   */
  useScene(src: SceneSource | null): boolean {
    if (!src) { this.scene = null; return true; }
    let sc = this.scenes.get(src.id);
    if (sc === undefined) {
      const gl = this.gl;
      try {
        const passes: SkyPass[] = [];
        for (const full of [true, false]) {
          for (const body of [src.sky, src.under]) {
            const prog = link(gl, BG_VS, skyFs(body, full));
            const u: Record<string, WebGLUniformLocation | null> = {};
            for (const n of SKY_UNIFORMS) u[n.slice(2)] = gl.getUniformLocation(prog, n);
            passes.push({ prog, u });
          }
        }
        const solid = link(gl, SOLID_VS, solidFs(src.material));
        const u: Record<string, WebGLUniformLocation | null> = {};
        for (const n of SOLID_UNIFORMS) u['m_' + n.slice(2)] = gl.getUniformLocation(solid, n);
        sc = { passes, solid, u };
      } catch (err) {
        this.diag.note('error', `scene ${src.id}: ${err instanceof Error ? err.message : String(err)}`);
        sc = null;
      }
      this.scenes.set(src.id, sc);
    }
    this.scene = sc;
    return sc !== null;
  }

  /** Whether this device lets a page time its graphics chip. */
  get gpuTimer(): boolean {
    if (this.timerExt === undefined) this.timerExt = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    return this.timerExt !== null;
  }

  /**
   * Call before the first `begin` of a frame and `timerEnd` after its last `end`: with `timeGpu` set, and where the
   * device allows it, everything drawn between the two is timed.
   */
  timerBegin(): void {
    if (!this.timeGpu || this.openQuery !== null || this.lost || !this.gpuTimer) return;
    const gl = this.gl;
    const ext = this.timerExt!;
    const q = this.queries;
    // A disjoint means the timings since the last look are worthless (the chip changed speed, or was taken away).
    const broken = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (q.length > 0 && (broken || gl.getQueryParameter(q[0], gl.QUERY_RESULT_AVAILABLE))) {
      const done = q.shift()!;
      if (!broken) this.gpuMs = (gl.getQueryParameter(done, gl.QUERY_RESULT) as number) / 1e6;
      gl.deleteQuery(done);
    }
    if (q.length < 8) {
      this.openQuery = gl.createQuery();
      if (this.openQuery) gl.beginQuery(ext.TIME_ELAPSED_EXT, this.openQuery);
    }
  }

  timerEnd(): void {
    if (!this.openQuery) return;
    this.gl.endQuery(this.timerExt!.TIME_ELAPSED_EXT);
    this.queries.push(this.openQuery);
    this.openQuery = null;
  }

  /** True when a scene's programs are in use. */
  get hasScene(): boolean { return this.scene !== null; }

  /**
   * The sky of the scene in use and what lies under its track: two passes that meet at the scene's horizon and
   * cover the screen between them. Does nothing without a scene: draw `background` then.
   */
  sky(p: SkyParams): void {
    const sc = this.scene;
    if (!sc) return;
    const gl = this.gl;
    const split = Math.max(0, Math.min(this.height, Math.round(p.horizon)));
    gl.bindVertexArray(this.bgVao);
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    for (let half = 0; half < 2; half++) {
      const upper = half === 0;
      if (upper ? split >= this.height : split <= 0) continue;
      const pass = sc.passes[(p.full ? 0 : 2) + half];
      const u = pass.u;
      gl.useProgram(pass.prog);
      gl.scissor(0, upper ? split : 0, this.width, upper ? this.height - split : split);
      gl.uniform2f(u.res, this.width, this.height);
      gl.uniform1f(u.time, p.time);
      gl.uniform1f(u.cell, p.cell);
      gl.uniform1f(u.horizon, p.horizon);
      gl.uniform1f(u.scroll, p.scroll);
      gl.uniform4fv(u.state, p.state);
      gl.uniform2f(u.mood, p.pulse, p.level);
      gl.uniform3fv(u.sun, p.sun);
      gl.uniform3fv(u.col, upper ? p.col : p.ucol);
      gl.uniform3f(u.acc, p.acc[0], p.acc[1], p.acc[2]);
      gl.uniform3fv(u.glow, p.glow);
      gl.uniform3fv(u.gcol, p.gcol);
      gl.uniform4fv(u.event, p.event);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.frameCalls++;
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
  }

  /**
   * Where the faces of solids run back to: the world point the eye looks at, and how far towards it a face goes
   * (0.05 is a twentieth of the way). Holds for what is queued after it.
   */
  setVanish(x: number, y: number, depth: number): void {
    const v = this.vanish;
    if (v[0] === x && v[1] === y && v[2] === depth) return;
    this.flush();
    v[0] = x; v[1] = y; v[2] = depth;
  }

  /** The scene's light for this frame: where it stands in the world, how strong it is (0..1), and its colour. */
  setKey(x: number, y: number, strength: number, c: RGB, time: number): void {
    this.flush();
    const k = this.key;
    k[0] = x; k[1] = y; k[2] = strength; k[3] = time;
    this.keyCol[0] = c[0]; this.keyCol[1] = c[1]; this.keyCol[2] = c[2];
  }

  /**
   * Adds a light to the frame. It reaches `radius` world units and stands `height` above the plane the game is
   * played in; `intensity` scales its colour. A frame holds `MAX_LIGHTS`: when it is full, the light of the lowest
   * `priority` gives way. The lights are the frame's: add all of them before the first shape, so that everything lit
   * is lit by all of them. One added after something lit has been drawn is counted in `lateLights`.
   */
  light(x: number, y: number, radius: number, height: number, c: RGB, intensity: number, priority = 0): void {
    if (!this.lighting || intensity <= 0.003) return;
    if (this.litDrawn) this.frameLate++;
    let i = this.lightCount;
    if (i === MAX_LIGHTS) {
      i = 0;
      for (let k = 1; k < MAX_LIGHTS; k++) if (this.lightRank[k] < this.lightRank[i]) i = k;
      if (this.lightRank[i] >= priority) return;
    } else {
      this.lightCount++;
    }
    const p = this.lightPos, q = this.lightCol;
    p[i * 4] = x; p[i * 4 + 1] = y; p[i * 4 + 2] = radius; p[i * 4 + 3] = height;
    q[i * 3] = c[0] * intensity; q[i * 3 + 1] = c[1] * intensity; q[i * 3 + 2] = c[2] * intensity;
    this.lightRank[i] = priority;
  }

  /** `cx, cy`: world point at the centre of the screen. `scale`: device px per world unit. */
  setCamera(cx: number, cy: number, scale: number): void {
    this.flush();
    this.camX = cx;
    this.camY = cy;
    this.camScale = scale;
  }

  background(p: BackgroundParams): void {
    const gl = this.gl;
    const u = this.u;
    gl.useProgram(this.bgProg);
    gl.bindVertexArray(this.bgVao);
    gl.disable(gl.BLEND);
    gl.uniform2f(u.u_res, this.width, this.height);
    gl.uniform1f(u.u_time, p.time);
    gl.uniform1f(u.u_pulse, p.pulse);
    gl.uniform1f(u.u_energy, p.energy);
    gl.uniform1f(u.u_horizon, p.horizon);
    gl.uniform1f(u.u_scroll, p.scroll);
    gl.uniform1f(u.u_quality, p.quality);
    gl.uniform3f(u.u_sky0, p.sky0[0], p.sky0[1], p.sky0[2]);
    gl.uniform3f(u.u_sky1, p.sky1[0], p.sky1[1], p.sky1[2]);
    gl.uniform3f(u.u_acc, p.acc[0], p.acc[1], p.acc[2]);
    gl.uniform3f(u.u_acc2, p.acc2[0], p.acc2[1], p.acc2[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    this.frameCalls++;
  }

  /**
   * Queues one SDF instance.
   * @param hw,hh   half extents in world units
   * @param fill    packed RGBA8 (see color.pack)
   * @param line    packed RGBA8 used for stroke and glow
   * @param stroke  inner stroke width in world units
   * @param glowR   glow radius in world units
   * @param glowS   glow intensity
   * @param p1      shape parameter (corner radius, tooth count, fade power)
   */
  shape(
    shape: number, x: number, y: number, hw: number, hh: number, rot: number,
    fill: number, line: number, stroke = 0, glowR = 0, glowS = 0, p1 = 0,
  ): void {
    let lit = 0;
    if (shape >= Scenery.Rect) {
      lit = 3;
    } else if (shape >= Solid.Front) {
      // A solid of a scene. Without the scene's program its front is an ordinary lit block and nothing else of it is drawn.
      if (this.scene && this.solids) {
        lit = 2;
      } else {
        if (shape !== Solid.Front) return;
        shape = Shape.Block + Lit;
      }
    }
    if (lit === 0 && shape >= Shape.Floor) {
      // Lit material. With nothing to light it by it is an ordinary box or block, drawn by the ordinary shader.
      const floor = shape === Shape.Floor;
      if (floor ? this.floorGrid || this.lighting : this.lighting) {
        lit = 1;
      } else {
        shape = floor ? Shape.Box : shape - Lit;
        if (floor) line = 0;
      }
    }
    if (this.count === MAX_INSTANCES) this.flush();
    // Shapes are drawn in the order they are queued. A run of one material is one draw call.
    const runs = this.runCount;
    if (runs === 0 || this.runLit[runs - 1] !== lit) {
      if (runs === MAX_RUNS) { this.flush(); this.runCount = 0; }
      this.runStart[this.runCount] = this.count;
      this.runLit[this.runCount++] = lit;
    }
    const i = this.count * 12;
    const f = this.f32;
    f[i] = x; f[i + 1] = y; f[i + 2] = hw; f[i + 3] = hh;
    f[i + 4] = rot; f[i + 5] = shape; f[i + 6] = p1; f[i + 7] = stroke;
    f[i + 8] = glowR; f[i + 9] = glowS;
    this.u32[i + 10] = fill;
    this.u32[i + 11] = line;
    this.count++;
  }

  /** Points the instance attributes at instance `first` of the buffer: WebGL 2 cannot start a draw part-way in. */
  private point(first: number): void {
    if (this.pointed === first) return;
    this.pointed = first;
    const gl = this.gl;
    const at = first * STRIDE;
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, STRIDE, at);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, STRIDE, at + 8);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, STRIDE, at + 16);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, STRIDE, at + 24);
    gl.vertexAttribPointer(5, 2, gl.FLOAT, false, STRIDE, at + 32);
    gl.vertexAttribPointer(6, 4, gl.UNSIGNED_BYTE, true, STRIDE, at + 40);
    gl.vertexAttribPointer(7, 4, gl.UNSIGNED_BYTE, true, STRIDE, at + 44);
  }

  /**
   * Draws what has been queued, in the order it was queued: one upload, then one draw call for every run of one
   * material. Lit shapes go through the lit program, the rest through the ordinary one.
   */
  flush(): void {
    const count = this.count;
    if (count === 0) return;
    const gl = this.gl;
    const u = this.u;
    gl.bindVertexArray(this.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.f32, 0, count * 12);
    const sx = (2 * this.camScale) / this.width, sy = (2 * this.camScale) / this.height;
    const runs = this.runCount;
    this.runStart[runs] = count;
    let plainSet = false, litSet = false, solidSet = false, scenerySet = false;
    for (let k = 0; k < runs; k++) {
      const first = this.runStart[k];
      const n = this.runStart[k + 1] - first;
      if (this.runLit[k] === 3) {
        gl.useProgram(this.sceneryProg);
        if (!scenerySet) {
          scenerySet = true;
          gl.uniform4f(u.y_cam, this.camX, this.camY, sx, sy);
          gl.uniform1f(u.y_px, 1 / this.camScale);
        }
        this.frameScenery += n;
      } else if (this.runLit[k] === 2) {
        const sc = this.scene!;
        const m = sc.u;
        gl.useProgram(sc.solid);
        if (!solidSet) {
          solidSet = true;
          gl.uniform4f(m.m_cam, this.camX, this.camY, sx, sy);
          gl.uniform1f(m.m_px, 1 / this.camScale);
          gl.uniform3fv(m.m_vp, this.vanish);
          const lights = this.lighting ? this.lightCount : 0;
          gl.uniform1i(m.m_nl, lights);
          if (lights > 0) {
            gl.uniform4fv(m.m_light, this.lightPos);
            gl.uniform3fv(m.m_lcol, this.lightCol);
          }
          gl.uniform4fv(m.m_key, this.key);
          gl.uniform3fv(m.m_keycol, this.keyCol);
          gl.uniform2f(m.m_detail, this.surface, this.pulse);
          this.litDrawn = true;
        }
        this.frameSolid += n;
      } else if (this.runLit[k] !== 0) {
        gl.useProgram(this.litProg);
        if (!litSet) {
          litSet = true;
          gl.uniform4f(u.l_cam, this.camX, this.camY, sx, sy);
          gl.uniform1f(u.l_px, 1 / this.camScale);
          const lights = this.lighting ? this.lightCount : 0;
          gl.uniform1i(u.l_nl, lights);
          if (lights > 0) {
            gl.uniform4fv(u.l_light, this.lightPos);
            gl.uniform3fv(u.l_lcol, this.lightCol);
          }
          gl.uniform2f(u.l_env, this.floorGrid ? 1 : 0, this.pulse);
          this.litDrawn = true;
        }
        this.frameLit += n;
      } else {
        gl.useProgram(this.shapeProg);
        if (!plainSet) {
          plainSet = true;
          gl.uniform4f(u.s_cam, this.camX, this.camY, sx, sy);
          gl.uniform1f(u.s_px, 1 / this.camScale);
        }
      }
      this.point(first);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    this.point(0);
    this.frameInstances += count;
    this.frameRuns += runs;
    this.frameCalls += runs;
    this.count = 0;
    this.runCount = 0;
  }

  /**
   * Draws a soft additive ribbon through `n` points.
   * `pts` holds (x, y, halfWidth, alpha) per point, oldest first.
   */
  ribbon(pts: Float32Array, n: number, color: RGB, alpha: number, core: number): void {
    if (n < 2) return;
    this.flush();
    const out = this.ribbonData;
    const max = Math.min(n, Math.floor(MAX_RIBBON_VERTS / PIECE_VERTICES) + 1);
    const o = ribbonMesh(pts, max, out);
    const gl = this.gl;
    gl.useProgram(this.ribbonProg);
    gl.bindVertexArray(this.ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out, 0, o);
    gl.uniform4f(this.u.r_cam, this.camX, this.camY, (2 * this.camScale) / this.width, (2 * this.camScale) / this.height);
    gl.uniform4f(this.u.r_color, color[0], color[1], color[2], alpha);
    gl.uniform1f(this.u.r_core, core);
    gl.drawArrays(gl.TRIANGLES, 0, o / VERTEX_FLOATS);
    this.frameCalls++;
  }

  end(): void {
    this.flush();
    this.lastInstances = this.frameInstances;
    this.lastLit = this.frameLit;
    this.lastRuns = this.frameRuns;
    this.lastSolid = this.frameSolid;
    this.lastScenery = this.frameScenery;
    // The two lights of highest rank, for the next frame's sky.
    let a = -1, b = -1;
    for (let i = 0; i < this.lightCount; i++) {
      if (a < 0 || this.lightRank[i] > this.lightRank[a]) { b = a; a = i; } else if (b < 0 || this.lightRank[i] > this.lightRank[b]) b = i;
    }
    const ll = this.lastLights;
    for (let k = 0; k < 2; k++) {
      const i = k === 0 ? a : b;
      const o = k * 6;
      if (i < 0) { ll.fill(0, o, o + 6); continue; }
      ll[o] = this.lightPos[i * 4]; ll[o + 1] = this.lightPos[i * 4 + 1]; ll[o + 2] = this.lightPos[i * 4 + 2];
      ll[o + 3] = this.lightCol[i * 3]; ll[o + 4] = this.lightCol[i * 3 + 1]; ll[o + 5] = this.lightCol[i * 3 + 2];
    }
    this.lastCalls = this.frameCalls;
    this.lateLights = this.frameLate;
  }
}
