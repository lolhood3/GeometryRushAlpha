import { hex, mix, pack, type RGB } from '../../engine/gfx/color.ts';
import { Scenery, Shape, type Renderer, type SkyParams } from '../../engine/gfx/renderer.ts';
import { clearOfLane, hash, type Scene, type SceneFrame, type TrackLook } from './scene.ts';

/**
 * GENESIS · First light.
 *
 * A still sea before sunrise. Standing stones hang over the water, some still in pieces. The track is slabs of
 * glass floating above the sea, each with its broken picture in the water. The sun is the scene's one light: it is
 * below the horizon when the song begins, breaks it as the first drop lands and is up by the last bar.
 *
 * Distances, far to near: sky and stars, the far shore, a far row of stones, a nearer row, mist on the water,
 * motes of light, the track, and a few large motes near the eye.
 */

const NIGHT = hex('#05051a');
const DUSK = hex('#241a5e');
const ROSE = hex('#b0507e');
const PEACH = hex('#ffb58a');
const GOLD = hex('#fff0cf');
const WHITE: RGB = [1, 1, 1];

/** The horizon stands this many cells above the track line when the player is on the ground. */
export const HORIZON = 1.5;
/** The sun's radius in cells, and where its centre stands: this share of the screen's width from the left. */
export const SUN_RADIUS = 1.5;
export const SUN_AT = 0.67;
/** How much of the camera's movement the sky itself takes: it is as good as infinitely far. */
const SKY_PAR = 0.03;
/** The two rows of stones: how much of the camera's movement each takes. */
const FAR_PAR = 0.1;
const MID_PAR = 0.22;
/** With the camera's depth switched off, everything behind the track moves as one flat picture. */
const FLAT_PAR = 0.06;
/** Motes of light at the highest setting, and the large ones near the eye. */
export const MOTES = 46;
export const FRONT_MOTES = 7;
/** Stars for each square cell of sky, the most there ever are, and the rows of light in the sun's road. */
const STARS_PER_CELL = 0.5;
const STARS_MAX = 150;
const ROAD_ROWS = 62;
const STAR: RGB = [0.9, 0.92, 1];
/** Thickness of the glass deck, in cells. */
export const DECK = 0.62;

const smooth = (x: number): number => { const t = x <= 0 ? 0 : x >= 1 ? 1 : x; return t * t * (3 - 2 * t); };

/** What the place has come to at `arc`: how light it is, how high the sun stands (0..1), how warm the horizon is. */
export function genesisState(arc: number, out: { day: number; up: number; warm: number }): { day: number; up: number; warm: number } {
  out.day = smooth((arc - 0.04) / 0.9);
  // The sun stays under the horizon until the song has built up (an eighth of the way), then climbs: quickly at
  // first, which is the first drop landing, and steadily after.
  const s = Math.max(0, (arc - 0.12) / 0.88);
  out.up = Math.pow(s, 0.8);
  out.warm = smooth(arc / 0.14);
  return out;
}

/** The sun's centre above the horizon, in cells, for how high it stands. Below -SUN_RADIUS none of it shows. */
export const sunHeight = (up: number): number => -SUN_RADIUS - 0.12 + 3.5 * up;

/**
 * The sky. Every colour that is the same for the whole frame is mixed in `back` and handed over; this works out
 * only what differs from pixel to pixel.
 *
 * u_state: x how light it is, y how high the sun stands, z how much of its light the sun gives, w how strong the
 * haze on the horizon is. u_col: 0 to 3 the sky from the top down, 4 and 5 the two lines of the far shore, 6 the
 * air the sun lights, 7 the haze.
 */
const SKY = `
vec3 shade(vec2 fc) {
  float y = (fc.y - u_horizon) / u_cell;
  float t = 1.0 - clamp((fc.y - u_horizon) / max(u_res.y - u_horizon, 1.0), 0.0, 1.0);
  vec3 col = t < 0.45 ? mix(u_col[0], u_col[1], t / 0.45) : t < 0.8 ? mix(u_col[1], u_col[2], (t - 0.45) / 0.35) : mix(u_col[2], u_col[3], (t - 0.8) / 0.2);
  // The air the sun lights: wide, and it answers the kick a little.
  vec2 ad = (fc - vec2(u_sun.x, max(u_sun.y, u_horizon))) / (u_sun.z * 4.2);
  float air = max(0.0, 1.0 - dot(ad, ad) * 0.5);
  col += u_col[6] * (air * air);
  // The sun: cream at the top, peach at the foot, with the light round it.
  vec2 sd = (fc - u_sun.xy) / u_sun.z;
  float sr = length(sd);
  float disc = clamp((1.0 - sr) * u_sun.z / 1.5, 0.0, 1.0);
  float g = 1.0 / (1.0 + 0.9 * max(sr - 1.0, 0.0));
  col += vec3(1.0, 0.941, 0.812) * (0.5 * u_state.z * g * g * g * (1.0 - disc));
  col = mix(col, mix(vec3(1.0, 0.802, 0.649), vec3(1.0, 0.99, 0.95), clamp(sd.y * 0.5 + 0.5, 0.0, 1.0)), disc * min(1.0, 0.55 + 0.9 * u_state.y));
#ifdef FULL
  if (y < 0.8) {
    // The far shore: two lines of low islands, lost in the haze.
    float x = (fc.x + u_scroll * 0.03) / u_cell;
    float r1 = 0.14 + 0.62 * noise1(x * 0.26 + 11.0) * noise1(x * 0.07 + 3.0);
    float r2 = 0.06 + 0.42 * noise1((x + u_scroll * 0.02 / u_cell) * 0.55 + 40.0) * noise1(x * 0.11 + 9.0);
    float px = 0.5 * u_cell;
    col = mix(col, u_col[4], clamp((r1 - y) * px + 0.5, 0.0, 1.0));
    col = mix(col, u_col[5], clamp((r2 - y) * px + 0.5, 0.0, 1.0));
  }
#endif
  // Haze lying on the horizon, lit from behind.
  float hz = max(0.0, 1.0 - y * y * 3.0);
  col = mix(col, u_col[7], hz * hz * u_state.w);
  vec2 v = fc / u_res - 0.5;
  return col * (1.0 - dot(v, v) * 0.55);
}`;

/**
 * The sea: the sky upside down, darker, with the sun's road across it.
 *
 * u_state as the sky's. u_col: 0 to 2 the sea from the horizon towards the eye, 5 the one column of light of the
 * plain form, 7 the haze.
 */
const UNDER = `
vec3 shade(vec2 fc) {
  float y = (fc.y - u_horizon) / u_cell;
  float f = clamp((u_horizon - fc.y) / max(u_horizon, 1.0), 0.0, 1.0);
  vec3 col = f < 0.25 ? mix(u_col[0], u_col[1], f * 4.0) : mix(u_col[1], u_col[2], (f - 0.25) / 0.75);
  float dx = (fc.x - u_sun.x) / u_cell;
#ifndef FULL
  // Plain form: one soft column of light under the sun. (The whole form has the sun's road, drawn as shapes.)
  float c = max(0.0, 1.0 - dx * dx * 0.12);
  col += u_col[5] * (c * c * (1.0 - 0.6 * f));
#endif
  // What play's lights put on the water.
  for (int k = 0; k < 2; k++) {
    vec3 g = u_glow[k];
    if (g.z > 0.0) {
      vec2 q = (fc - g.xy) / g.z;
      q.y *= 2.6;
      float a = max(0.0, 1.0 - dot(q, q));
      col += u_gcol[k] * (a * a * 0.2);
    }
  }
  // A landing: a ring that runs out across the water under the slab.
  if (u_event.z >= 0.0) {
    vec2 q = (fc - u_event.xy) / u_cell;
    q.y *= 3.4;
    float rr = 0.3 + u_event.z * 3.2;
    float ring = clamp(1.0 - abs(length(q) - rr) / (0.07 + 0.1 * u_event.z), 0.0, 1.0);
    col += u_acc * (ring * (1.0 - u_event.z) * (1.0 - u_event.z) * 0.5 * u_event.w);
  }
  float hz = max(0.0, 1.0 - y * y * 3.0);
  col = mix(col, u_col[7], hz * hz * u_state.w);
  vec2 v = fc / u_res - 0.5;
  return col * (1.0 - dot(v, v) * 0.55);
}`;

/**
 * Glass. A slab is bright along its top, takes the colour of what is behind it through its middle, and is dark at
 * its foot. Its top takes the sun; so does the side that faces it. Its picture in the water is broken into rows.
 */
const MATERIAL = `
vec4 front(vec2 p, vec2 size, vec2 world, vec4 fill, vec4 line) {
  float below = size.y - p.y;
  float top = 1.0 / (1.0 + below * 1.1);
  top *= top * top;
  vec3 c = mix(fill.rgb, mix(line.rgb, vec3(1.0), 0.22), top * 0.85);
  c = mix(c, line.rgb * 0.55 + fill.rgb * 0.45, (1.0 - top) * smoothstep(0.0, 0.5, below) * 0.35);
  float a = fill.a * (0.9 + 0.1 * smoothstep(0.25, 1.4, below));
  if (u_detail.x > 0.5) {
    // The joins between panes, a cell apart, and a sheen that leans across each pane.
    float g = abs(fract(world.x) - 0.5);
    c += line.rgb * (1.0 - smoothstep(0.0, u_px * 1.5 + 0.012, 0.5 - g)) * 0.16 * smoothstep(0.08, 0.2, below);
    float sheen = fract((world.x + world.y * 0.6) * 0.5);
    c += line.rgb * smoothstep(0.86, 0.9, sheen) * (1.0 - smoothstep(0.9, 0.98, sheen)) * 0.05;
  }
  // The sun along the top edge.
  c += u_keycol * u_key.z * top * top * 0.4;
  return vec4(c, a);
}
vec4 face(int kind, vec2 q, vec2 world, vec4 fill, vec4 line) {
  if (kind == 1) {
    // The top: the brightest face, gold where the sun is on it.
    vec3 c = mix(mix(line.rgb, vec3(1.0), 0.12), u_keycol, 0.5 * u_key.z);
    return vec4(c * (1.0 - 0.3 * q.y), 0.9 * min(1.0, fill.a * 1.4));
  }
  if (kind == 2) return vec4(mix(line.rgb, fill.rgb, 0.8) * (0.75 - 0.25 * q.y), 0.85 * min(1.0, fill.a * 1.4));
  // A side takes the sun if it faces it.
  float facing = (kind == 4 ? step(world.x, u_key.x) : step(u_key.x, world.x)) * u_key.z;
  vec3 c = mix(mix(line.rgb, fill.rgb, 0.62), u_keycol, facing * 0.55);
  return vec4(c * (1.0 - 0.25 * q.y), 0.85 * min(1.0, fill.a * 1.4));
}
vec4 mirror(vec2 p, vec2 size, vec4 fill) {
  float down = size.y - p.y;
  float t = down / (2.0 * size.y);
  float row = down * 6.5 + down * down * 1.2;
  float i = floor(row), fr = fract(row);
  float inset = 0.03 + abs(fract(u_key.w * 0.22 + i * 0.27) - 0.5) * 2.0 * (0.05 + 0.5 * t) * u_detail.x;
  float a = (1.0 - t) * (1.0 - t) * (1.0 - smoothstep(0.3, 0.45, abs(fr - 0.5))) * smoothstep(0.0, 0.08, size.x - abs(p.x) - inset);
  return vec4(fill.rgb * fill.a * a, 0.0);
}`;

const st = { day: 0, up: 0, warm: 0 };
const c0: RGB = [0, 0, 0];
const c1: RGB = [0, 0, 0];
const c2: RGB = [0, 0, 0];
const haze: RGB = [0, 0, 0];
const keyCol: RGB = [0, 0, 0];

const sky: SkyParams = {
  time: 0, cell: 40, horizon: 0, scroll: 0, state: new Float32Array(4), pulse: 0, level: 0, full: true,
  sun: new Float32Array(3), col: new Float32Array(24), ucol: new Float32Array(24), acc: [0, 0, 0],
  glow: new Float32Array(6), gcol: new Float32Array(6), event: new Float32Array([0, 0, -1, 0]),
};
const SEA_BLUE: RGB = [0.063, 0.094, 0.247];
const HAZE_LIGHT = mix(PEACH, WHITE, 0.4);
const put3 = (a: Float32Array, i: number, c: RGB, k = 1): void => { a[i * 3] = c[0] * k; a[i * 3 + 1] = c[1] * k; a[i * 3 + 2] = c[2] * k; };

/** The colours of the sky and the sea for what the place has come to (`st`, `haze`), mixed once a frame. */
function skyColours(pulse: number): void {
  const day = st.day, warm = st.warm;
  const lit = 0.3 * warm + 0.7 * st.up;
  const a = sky.col, b = sky.ucol;
  put3(a, 0, mix(NIGHT, SEA_BLUE, day, c0));
  put3(a, 1, mix(NIGHT, DUSK, 0.3 + 0.7 * day, c0));
  put3(a, 2, mix(mix(NIGHT, DUSK, 0.6, c0), ROSE, 0.1 * warm + 0.7 * day, c1));
  put3(a, 3, mix(mix(DUSK, ROSE, 0.25 + 0.25 * warm, c0), PEACH, 0.12 * warm + 0.8 * day, c1));
  put3(a, 4, mix(haze, NIGHT, 0.34, c0));
  put3(a, 5, mix(haze, NIGHT, 0.56, c0));
  put3(a, 6, PEACH, 0.1 * warm + 0.34 * day + 0.05 * pulse * lit);
  put3(a, 7, HAZE_LIGHT);
  put3(b, 0, mix(haze, NIGHT, 0.3, c0));
  put3(b, 1, mix(mix(DUSK, ROSE, 0.3 * warm + 0.3 * day, c0), NIGHT, 0.45, c1));
  put3(b, 2, mix(NIGHT, DUSK, 0.15 + 0.1 * day, c0));
  put3(b, 3, NIGHT);
  put3(b, 4, NIGHT);
  put3(b, 5, PEACH, lit * 0.16);
  put3(b, 6, NIGHT);
  put3(b, 7, HAZE_LIGHT);
  sky.state[0] = day; sky.state[1] = st.up; sky.state[2] = lit; sky.state[3] = 0.1 + 0.12 * warm + 0.2 * day;
}

/** The scene's horizon, in device pixels from the bottom of the screen. */
export function horizonPx(f: SceneFrame): number {
  const moved = f.sw.camera ? (f.camY - f.restY) * SKY_PAR : 0;
  return f.height / 2 + (HORIZON - f.restY - moved) * f.scale;
}

function keyColor(arc: number, out: RGB): RGB {
  genesisState(arc, st);
  return mix(PEACH, GOLD, st.up, out);
}

/** How strong the sun is on what it lights, 0..1: next to nothing before it rises. */
const keyStrength = (): number => 0.08 + 0.2 * st.warm * (1 - st.up) + 0.92 * st.up * 0.95;

/**
 * One row of stones. They are placed by their number along the row, so the same stone stands in the same place
 * every time; the row is in cells, with 0 at the horizon, and the camera for it has been set by the caller.
 */
function stones(
  r: Renderer, f: SceneFrame, par: number, left: number, right: number, centre: number, sunX: number,
  spacing: number, chance: number, jitter: number, topMin: number, topVar: number, wMin: number, wVar: number, seed: number,
): void {
  const key = f.sw.key ? keyStrength() : 0;
  const foot0 = -(0.2 + par * 1.05);
  // Nearer stones are darker: the haze between them and the eye is thinner.
  mix(mix(NIGHT, DUSK, 0.5, c0), haze, Math.max(0.12, 0.62 - par * 1.3), c1);
  const body = pack(c1);
  const shade = pack(mix(c1, NIGHT, 0.4, c0));
  // A stone is lighter towards its top, where there is less of the sea's dark behind the haze.
  const head = pack(mix(c1, haze, 0.15, c0));
  const lit = mix(PEACH, GOLD, 0.5, c0);
  const sunny = pack(mix(c1, lit, 0.06 + 0.8 * key, c2));
  const rim = pack(lit, 0.05 + 0.82 * key);
  const picture = pack(mix(c1, NIGHT, 0.25, c2), 0.3);
  const pictureEnd = pack(c2, 0);
  const accent = f.palette.accent;
  const bar = f.beat / 4 - Math.floor(f.beat / 4);
  const settle = f.motion ? Math.exp(-bar * 5) : 0;
  const i0 = Math.floor((left - 3) / spacing), i1 = Math.ceil((right + 3) / spacing);
  for (let i = i0; i <= i1; i++) {
    if (hash(i, seed) >= chance) continue;
    const w = wMin + hash(i, seed + 3) * wVar, hw = w / 2;
    const x = i * spacing + hash(i, seed + 1) * jitter + hw;
    if (x + hw + 1 < left || x - hw - 1 > right) continue;
    const hover = f.motion ? Math.sin(f.time * 0.6 + i * 1.7) * 0.045 : 0;
    const top = topMin + hash(i, seed + 2) * topVar + hover, foot = foot0 + hover;
    const hh = (top - foot) / 2, cy = (top + foot) / 2;
    // Its picture in the water, when the water is drawn.
    if (f.sw.mirror && f.sw.under) r.shape(Scenery.Rect, x, foot0 - 0.28 - hh * 0.5, hw, hh * 0.5, 0, picture, pictureEnd);
    r.shape(Scenery.Rect, x, cy, hw, hh, 0, head, body);
    // The side that is turned towards the eye, and whether the sun is on it.
    const side = Math.min(hw * 0.7, Math.abs(x - centre) * 0.03 + 0.02);
    const sideAt = x < centre ? x + hw + side / 2 : x - hw - side / 2;
    const sunOnSide = (x < centre) === (sunX > x);
    const sideCol = sunOnSide ? sunny : shade;
    r.shape(Scenery.Rect, sideAt, cy - side * 0.3, side / 2, hh - side * 0.3, 0, sideCol, sideCol);
    if (key > 0) {
      // The sun down the edge that faces it.
      const ex = sunX > x ? x + hw + (x < centre ? side : 0) : x - hw - (x < centre ? 0 : side);
      r.shape(Scenery.Rect, ex, cy, 0.022 + par * 0.06, hh, 0, rim, rim);
    }
    if (hash(i, seed + 9) < 0.5) {
      // A piece that has not come down yet. It drops a little on every bar and rises again.
      const bob = f.motion ? Math.sin(f.time * 0.8 + i * 2) * 0.07 : 0;
      const py = top + 0.5 + 0.3 * hash(i, seed + 10) + bob - settle * 0.14;
      r.shape(Scenery.Rect, x, py, hw * 0.7, 0.1 + par * 0.25, 0, body, body);
      if (key > 0) r.shape(Scenery.Rect, sunX > x ? x + hw * 0.7 : x - hw * 0.7, py, 0.02 + par * 0.05, 0.1 + par * 0.25, 0, rim, rim);
    }
    if (hash(i, seed + 11) < 0.4) {
      // A window of the track's own light, breathing with the beat.
      const wy = top - (top - foot) * 0.36;
      const a = 0.42 + 0.3 * f.pulse * f.level;
      const win = pack(accent, a);
      r.shape(Scenery.Rect, x, wy, hw * 0.16 + 0.015, (top - foot) * 0.11, 0, win, win);
      r.shape(Scenery.Puff, x, wy, 0.5 + par * 2, 0.5 + par * 2, 0, pack(accent, 0.1 + 0.12 * f.pulse * f.level), 0);
    }
  }
}

/** A wave between 0 and 1 with period 1. */
const wave = (x: number): number => Math.abs(x - Math.floor(x) - 0.5) * 2;

/**
 * The small things of the sky and the sea: the stars and the sun's road. They are drawn as shapes, a hundred or
 * two of a few pixels each, and not worked out for every pixel of the screen by the sky's program, which is where
 * they began: the shapes touch a small part of the pixels that the program did.
 */
function detail(r: Renderer, f: SceneFrame, time: number, hz: number, sunPx: number, sunPy: number): void {
  const cell = f.scale, W = f.width / cell, H = f.height / cell;
  // Cells, from the bottom left of the screen.
  r.setCamera(W / 2, H / 2, cell);
  const hy = hz / cell, sx = sunPx / cell, sy = sunPy / cell;
  const skyH = H - hy;
  const out = 1 - st.day * 0.92;
  if (skyH > 0.5 && out > 0.03) {
    // Stars, going out as the day comes. None in front of the sun, and none down in the haze.
    const n = Math.min(STARS_MAX, Math.round(STARS_PER_CELL * W * skyH));
    const span = W + 1, rad = Math.max(0.05, 1.6 / cell), clear = (SUN_RADIUS + 0.15) * (SUN_RADIUS + 0.15);
    const scroll = f.camX * 0.02;
    for (let i = 0; i < n; i++) {
      const h = hash(i, 61);
      const up = hash(i, 62) * skyH;
      let x = (hash(i, 63) * span - scroll) % span;
      if (x < 0) x += span;
      x -= 0.5;
      const y = hy + up;
      const low = (up - 0.3) / 2.7;
      if (low <= 0 || (x - sx) * (x - sx) + (y - sy) * (y - sy) < clear) continue;
      const tw = 0.6 + 0.4 * wave(time * (0.13 + h * 0.3) + h * 7);
      r.shape(Scenery.Puff, x, y, rad, rad, 0, pack(STAR, (0.45 + 0.55 * h) * tw * out * (low < 1 ? low : 1)), 0);
    }
  }
  const lit = 0.3 * st.warm + 0.7 * st.up;
  if (f.sw.under && hy > 0.2 && lit > 0.02) {
    // The sun's road across the water: rows of light that widen and thin towards the eye, never still.
    const strength = lit * (0.85 + 0.3 * f.pulse);
    const narrow = 0.35 + 0.65 * lit;
    for (let i = 3; i < ROAD_ROWS; i++) {
      const a = (i + 0.1) / ROAD_ROWS, b = (i + 0.9) / ROAD_ROWS;
      const fa = a * a, fb = b * b, fm = (fa + fb) / 2;
      const h = hash(i, 71);
      const cx = sx + (h - 0.5) * (0.5 + 2.6 * fm) + (wave(time * 0.21 + h * 5) - 0.5) * 0.2;
      const hw = (0.16 + 2 * fm) * (0.4 + 0.6 * hash(i, 72)) * narrow;
      const col = pack(mix(GOLD, PEACH, fm, c0), Math.min(1, (0.5 - 0.36 * fm) * strength));
      r.shape(Scenery.Glint, cx, hy * (1 - fm), hw, hy * (fb - fa) / 2, 0, col, col);
    }
  }
}

function back(r: Renderer, f: SceneFrame): void {
  genesisState(f.arc, st);
  // Under Reduced motion the place has no clock: nothing in it moves by itself.
  const time = f.motion ? f.time : 0;
  const sw = f.sw;
  const W = f.width, H = f.height, cell = f.scale;
  const hz = horizonPx(f);
  const sunPx = W * SUN_AT;
  const sunPy = hz + sunHeight(st.up) * cell;
  mix(mix(DUSK, ROSE, 0.5, c0), PEACH, 0.1 + 0.6 * st.day, haze);

  if (sw.sky) {
    sky.time = time;
    sky.cell = cell;
    sky.horizon = hz;
    sky.scroll = f.camX * cell;
    skyColours(f.pulse);
    sky.pulse = f.pulse; sky.level = f.level;
    sky.full = sw.skyDetail;
    sky.sun[0] = sunPx; sky.sun[1] = sunPy; sky.sun[2] = SUN_RADIUS * cell;
    sky.acc = f.palette.accent;
    // What play's lights put on the water: a pool under each, on the sea below the deck.
    const ll = r.lastLights;
    for (let k = 0; k < 2; k++) {
      const o = k * 6, g = k * 3;
      const reach = sw.under && r.lighting ? ll[o + 2] * cell * 1.1 : 0;
      sky.glow[g] = W / 2 + (ll[o] - f.camX) * cell;
      sky.glow[g + 1] = H / 2 + (Math.min(ll[o + 1], 0) - DECK - 0.9 - f.camY) * cell;
      sky.glow[g + 2] = reach;
      sky.gcol[g] = ll[o + 3]; sky.gcol[g + 1] = ll[o + 4]; sky.gcol[g + 2] = ll[o + 5];
    }
    const ring = sw.under && f.motion && f.landAge >= 0 && f.landAge < 1.5;
    sky.event[0] = W / 2 + (f.landX - f.camX) * cell;
    sky.event[1] = H / 2 + (-DECK - 0.95 - f.camY) * cell;
    sky.event[2] = ring ? f.landAge / 1.5 : -1;
    sky.event[3] = 1;
    r.sky(sky);
    if (sw.skyDetail) detail(r, f, time, hz, sunPx, sunPy);
  }

  // The layers are laid out in cells with 0 at the horizon. Each takes its own share of the camera's movement:
  // along the track, up and down, and of its shake.
  const viewW = W / cell;
  const base = (H / 2 - hz) / cell;
  const rise = sw.camera ? f.camY - f.restY : 0;
  const layer = (par: number): number => {
    const p = sw.camera ? par : FLAT_PAR;
    const cx = f.camX * p;
    r.setCamera(cx, base + rise * (sw.camera ? par - SKY_PAR : 0), cell);
    return cx;
  };
  if (sw.far) {
    const cx = layer(FAR_PAR);
    stones(r, f, FAR_PAR, cx - viewW / 2, cx + viewW / 2, cx, cx + (sunPx - W / 2) / cell, 2.25, 0.7, 0.9, 0.9, 2.25, 0.33, 0.33, 20);
  }
  if (sw.mid) {
    const cx = layer(MID_PAR);
    stones(r, f, MID_PAR, cx - viewW / 2, cx + viewW / 2, cx, cx + (sunPx - W / 2) / cell, 4.9, 0.75, 1.8, 2.25, 3.7, 0.7, 0.6, 30);
  }
  if (sw.veil) {
    // Mist lying on the water between the stones and the track.
    layer(0);
    const mist = pack(mix(haze, WHITE, 0.3, c0), 0.085 + 0.05 * st.day);
    for (let i = 0; i < 3; i++) {
      const drift = f.motion ? Math.sin(f.time * 0.11 + i * 2.1) * 1.5 : 0;
      r.shape(Scenery.Puff, drift, -0.35 - i * 0.55 - rise * 0.1, viewW * 0.75, 0.42 + i * 0.06, 0, mist, 0);
    }
  }
  if (sw.weather && f.weather > 0) {
    // Motes of light going up. Each is placed by its number and the clock: nothing is kept from frame to frame.
    r.setCamera(viewW / 2, H / cell / 2, cell);
    const viewH = H / cell;
    const n = Math.round(MOTES * f.weather);
    mix(f.palette.accent2, GOLD, 0.4, c0);
    const spanW = viewW + 2, spanH = viewH + 1;
    // The glow of every mote first and then the point of every mote: two kinds of shape, so two draw calls and
    // not one for each mote.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const d = hash(i, 41);
        const par = 0.35 + 0.5 * d;
        let x = (hash(i, 42) * spanW - f.camX * (sw.camera ? par : FLAT_PAR)) % spanW;
        if (x < 0) x += spanW;
        let y = (hash(i, 43) * spanH + time * (0.09 + 0.15 * d) - rise * (sw.camera ? par : 0)) % spanH;
        if (y < 0) y += spanH;
        const a = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(time * 1.5 + i));
        const rad = 0.075 + 0.1 * d;
        if (pass === 0) r.shape(Scenery.Puff, x - 1, y - 0.5, rad * 1.8, rad * 1.8, 0, pack(c0, a * 0.5), 0);
        else r.shape(Shape.Circle, x - 1, y - 0.5, 0.018 + 0.014 * d, 0.018 + 0.014 * d, 0, pack(GOLD, a), 0);
      }
    }
  }
}

function track(r: Renderer, f: SceneFrame, out: TrackLook): void {
  genesisState(f.arc, st);
  const sw = f.sw;
  const glass = f.palette.accent;
  // The sun stands where the sky draws it; the solids are told where that is in their own world.
  const sx = f.camX + (SUN_AT - 0.5) * f.width / f.scale;
  const sy = f.camY + (horizonPx(f) - f.height / 2) / f.scale + sunHeight(st.up);
  r.setKey(sx, sy, sw.key ? keyStrength() : 0, mix(PEACH, GOLD, st.up, keyCol), f.motion ? f.time : 0);
  r.solids = sw.solids;
  r.surface = sw.surface ? 1 : 0;
  out.deck = sw.under ? DECK : 0;
  out.depth = 0.07;
  out.eyeX = f.camX - f.shakeX; out.eyeY = f.camY - f.shakeY;
  r.setVanish(out.eyeX, out.eyeY, out.depth);
  const deep = mix(DUSK, NIGHT, 0.4, c0);
  out.deckFill = pack(mix(deep, glass, 0.16, c1), 0.88);
  out.deckLine = pack(glass);
  out.blockFill = pack(mix(deep, glass, 0.12, c1), 0.94);
  out.blockLine = pack(glass);
  out.slabFill = pack(mix(deep, glass, 0.26, c1), 0.95);
  out.slabLine = pack(glass);
  out.mirror = sw.mirror && sw.under ? pack(glass, 0.2 + 0.08 * f.pulse * f.level) : 0;
  // Darker the lighter the sky gets.
  out.keyline = pack(NIGHT, 0.55 + 0.37 * st.day);
  out.mirrorGap = 0.42;
  out.mirrorLength = 2.3;
}

function front(r: Renderer, f: SceneFrame): void {
  if (!f.sw.front) return;
  // Large soft motes close to the eye. They go by faster than the track, and they keep to the bands above and
  // below the lane: `clearOfLane` is the rule, and what it lets through is the only thing drawn here.
  const cell = f.scale;
  const viewW = f.width / cell, viewH = f.height / cell;
  const left = f.camX - viewW / 2, bottom = f.camY - viewH / 2;
  mix(f.palette.accent2, PEACH, 0.5, c0);
  const span = viewW + 6;
  for (let i = 0; i < FRONT_MOTES; i++) {
    const rad = 0.7 + 0.5 * hash(i, 51);
    const par = 1.5 + 0.7 * hash(i, 52);
    let x = (hash(i, 53) * span - f.camX * (par - 1) + (f.motion ? f.time * 0.2 : 0)) % span;
    if (x < 0) x += span;
    // Below the deck for most, above the lane for the rest if the screen is tall enough to show it.
    const low = hash(i, 54) < 0.72;
    const drift = f.motion ? Math.sin(f.time * 0.4 + i * 1.3) * 0.25 : 0;
    const y = low ? bottom + hash(i, 55) * Math.max(0, f.laneBottom - bottom - rad) + drift * 0.4 - rad * 0.2
      : f.laneTop + rad + 0.6 + hash(i, 55) * 2 + drift;
    const wx = left + x - 3;
    let a = clearOfLane(y, rad, f.laneBottom, f.laneTop);
    // And away from the player, wherever the player is.
    const dx = wx - f.playerX, dy = y - f.playerY;
    const d = Math.sqrt(dx * dx + dy * dy) - rad - 0.8;
    a *= d <= 0 ? 0 : d >= 1 ? 1 : d;
    if (a <= 0.01) continue;
    r.shape(Scenery.Puff, wx, y, rad, rad, 0, pack(c0, 0.085 * a), 0);
  }
}

export const GENESIS: Scene = {
  id: 'genesis',
  name: 'First light',
  source: { id: 'genesis', sky: SKY, under: UNDER, material: MATERIAL },
  back, track, front, keyColor,
};

/** For the tests: what the front layer of this scene would draw, as (x, y, radius, alpha) of each mote. */
export function frontMotes(f: SceneFrame, out: number[]): number[] {
  out.length = 0;
  const probe = { shape: (_s: number, x: number, y: number, hw: number, _hh: number, _r: number, fill: number) => { out.push(x, y, hw, (fill >>> 24) / 255); } };
  front(probe as unknown as Renderer, f);
  return out;
}
