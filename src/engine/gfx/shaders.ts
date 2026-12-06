/** GLSL sources for the three programs of the renderer. */

export const SHAPE_VS = `#version 300 es
layout(location=0) in vec2 a_corner;
layout(location=1) in vec2 a_pos;
layout(location=2) in vec2 a_size;
layout(location=3) in vec2 a_rs;
layout(location=4) in vec2 a_ps;
layout(location=5) in vec2 a_glow;
layout(location=6) in vec4 a_fill;
layout(location=7) in vec4 a_line;
uniform vec4 u_cam;
uniform float u_px;
out vec2 v_p;
out vec2 v_world;
flat out vec2 v_size;
flat out vec4 v_par;
flat out vec2 v_glow;
flat out vec4 v_fill;
flat out vec4 v_line;
void main() {
  // The quad must reach as far as the glow does. A rounded triangle is larger than its
  // half extents by its corner radius, so its glow starts that much further out.
  // The shape number carries the material in its upper part (16 = lit).
  float kind = a_rs.y >= 15.5 ? a_rs.y - 16.0 : a_rs.y;
  float grown = kind > 1.5 && kind < 2.5 ? a_ps.x : 0.0;
  float pad = a_glow.x + grown + u_px * 1.5;
  vec2 local = a_corner * (a_size + pad);
  float c = cos(a_rs.x), s = sin(a_rs.x);
  vec2 world = a_pos + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  gl_Position = vec4((world - u_cam.xy) * u_cam.zw, 0.0, 1.0);
  v_p = local;
  v_world = world;
  v_size = a_size;
  v_par = vec4(a_rs.y, a_ps.x, a_ps.y, 0.0);
  v_glow = a_glow;
  v_fill = a_fill;
  v_line = a_line;
}`;

/** Stroke, alpha and glow: the end of both shape shaders. Expects d, stroke, inside, fill, fillMul and aa. */
const FINISH = `  float band = stroke > 0.0 ? inside * smoothstep(-stroke - aa, -stroke + aa, d) : 0.0;
  vec3 rgb = mix(fill.rgb, v_line.rgb, band * v_line.a);
  float alpha = mix(fill.a * fillMul, 1.0, band * v_line.a) * inside;
  // Glow: an exponential falloff over the glow radius. On its own it never reaches zero: at the
  // radius, which is where the quad ends, 5% of it is left, and that showed as the outline of the
  // quad around every glowing shape. The outer half is eased out so nothing is left at the edge.
  //
  // Inside a filled shape the glow is a flat share of its strength, which lifts the fill. An
  // outline with no fill has nothing to lift, and the same flat share filled it with a haze: a
  // ring drew as a ring with a faint disc in it. There the glow now falls off inwards from the
  // stroke exactly as it does outwards, and the middle is left clear.
  float hollow = 1.0 - smoothstep(0.0, 0.04, v_fill.a);
  float open = hollow * (1.0 - band);
  float dist = max(d, 0.0) + max(-d - stroke, 0.0) * hollow;
  float reach = clamp(dist / max(v_glow.x, 0.0001), 0.0, 1.0);
  float glow = v_glow.y * exp(-reach * 3.0) * (1.0 - smoothstep(0.5, 1.0, reach)) * (1.0 - inside * 0.65 * (1.0 - open));
`;

export const SHAPE_FS = `#version 300 es
precision highp float;
in vec2 v_p;
flat in vec2 v_size;
flat in vec4 v_par;
flat in vec2 v_glow;
flat in vec4 v_fill;
flat in vec4 v_line;
uniform float u_px;
out vec4 o;

float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sdTri(vec2 p, vec2 b) {
  vec2 q = vec2(b.x, 2.0 * b.y);
  p = vec2(abs(p.x), b.y - p.y);
  vec2 a = p - q * clamp(dot(p, q) / dot(q, q), 0.0, 1.0);
  vec2 c = p - q * vec2(clamp(p.x / q.x, 0.0, 1.0), 1.0);
  float s = -sign(q.y);
  vec2 d = min(vec2(dot(a, a), s * (p.x * q.y - p.y * q.x)), vec2(dot(c, c), s * (p.y - q.y)));
  return -sqrt(d.x) * sign(d.y);
}
float sdHex(vec2 p, float r) {
  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
  p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

void main() {
  int shape = int(v_par.x + 0.5);
  float p1 = v_par.y;
  float stroke = v_par.z;
  vec2 p = v_p;
  float d;
  float fillMul = 1.0;

  if (shape == 4) {
    // Soft light blob: pure additive falloff, no hard edge.
    vec2 q = p / v_size;
    float r2 = dot(q, q);
    float a = exp(-r2 * 3.2) * (1.0 - smoothstep(0.8, 1.0, sqrt(r2)));
    o = vec4(v_fill.rgb * v_fill.a * a, 0.0);
    return;
  }
  if (shape == 1) {
    d = length(p) - v_size.x;
  } else if (shape == 2) {
    d = sdTri(p, v_size) - p1;
  } else if (shape == 3) {
    float ang = atan(p.y, p.x);
    float teeth = 0.5 + 0.5 * cos(ang * p1);
    d = length(p) - v_size.x * (0.82 + 0.18 * smoothstep(0.25, 0.75, teeth));
  } else if (shape == 7) {
    d = sdHex(p, v_size.x * 0.866);
  } else {
    d = sdBox(p, v_size, shape == 5 ? 0.0 : p1);
  }

  float aa = u_px;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  vec4 fill = v_fill;

  if (shape == 5) {
    // Vertical fade: opaque at the top edge, transparent at the bottom.
    float t = clamp((p.y + v_size.y) / (2.0 * v_size.y), 0.0, 1.0);
    fillMul = pow(t, max(p1, 0.05));
  } else if (shape == 6) {
    // Structural block: subtle inner cell grid anchored to the block corner.
    vec2 g = abs(fract(p + v_size + 0.5) - 0.5);
    float line = 1.0 - smoothstep(0.0, aa * 1.5 + 0.015, min(g.x, g.y));
    float top = clamp((p.y + v_size.y) / (2.0 * v_size.y), 0.0, 1.0);
    fill.rgb += v_line.rgb * (line * 0.10 + top * top * 0.07);
  }

${FINISH}  o = vec4(rgb * alpha + v_line.rgb * glow, alpha);
}`;

/** Lights a frame can hold. The lit shader loops over them for every pixel it draws, so this is kept small. */
export const MAX_LIGHTS = 6;

/**
 * The lit pass: boxes, structural blocks and the floor, which take light from the frame's lights.
 *
 * It is a program of its own, and that was measured, not assumed. With the lighting written into the one shape
 * shader, every pixel of every shape paid for it, glow halos and particles included, whether or not it was lit:
 * a frame took a sixth longer on the software renderer even with every light switched off. Only what is lit
 * goes through this program; everything else runs the shader it always did.
 */
export const LIT_FS = `#version 300 es
precision highp float;
#define MAX_LIGHTS ${MAX_LIGHTS}
in vec2 v_p;
in vec2 v_world;
flat in vec2 v_size;
flat in vec4 v_par;
flat in vec2 v_glow;
flat in vec4 v_fill;
flat in vec4 v_line;
uniform float u_px;
uniform vec4 u_cam;
// Lights: position in the world, reach, and height above the plane the game is played in.
uniform vec4 u_light[MAX_LIGHTS];
uniform vec3 u_lcol[MAX_LIGHTS];
uniform int u_nl;
// x: 1 draws the floor's grid. y: the beat pulse, 0..1.
uniform vec2 u_env;
out vec4 o;

// The floor in front of the track, seen from a little above: FLOOR_EYE is the height of the eye over it and
// FLOOR_FAR the distance to the track line, both in cells.
const float FLOOR_EYE = 3.2;
const float FLOOR_FAR = 13.0;

float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  int shape = int(v_par.x + 0.5);
  if (shape >= 16) shape -= 16;
  float p1 = v_par.y;
  float stroke = v_par.z;
  vec2 p = v_p;
  float d = sdBox(p, v_size, p1);
  float fillMul = 1.0;
  float aa = u_px;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  vec4 fill = v_fill;
  vec3 shine = vec3(0.0);

  if (shape == 8) {
    // The floor. A point this far below the track line lies nearer the eye: m is its distance as a share of the
    // track line's. What is nearer is spread wider and passes faster, which is all the depth there is to it.
    float dy = max(v_size.y - p.y, 0.0);
    float m = FLOOR_EYE / (FLOOR_EYE + dy);
    float fx = u_cam.x + (v_world.x - u_cam.x) * m;
    float fz = FLOOR_FAR * (1.0 - m);
    // Lines across the track every two cells, and lines along it every two cells of depth. Widths are in screen
    // cells, so a line is as thin near as far.
    float ax = abs(fract(fx * 0.5 + 0.5) - 0.5) * 2.0 / m;
    float az = abs(fract(fz * 0.5 + 0.5) - 0.5) * 2.0 * (FLOOR_EYE + dy) * (FLOOR_EYE + dy) / (FLOOR_FAR * FLOOR_EYE);
    float w = 0.018 + aa;
    float grid = max(1.0 - smoothstep(w, w + aa * 1.5, ax), 1.0 - smoothstep(w, w + aa * 1.5, az));
    // Far lines crowd together: they fade out towards the track line. The grid answers the beat.
    grid *= u_env.x * (0.05 + 0.2 * (1.0 - m)) * smoothstep(0.0, 0.35, dy) * (1.0 + u_env.y * 0.8);
    // Pools of light on the floor under whatever shines above it. A light higher up throws a fainter pool.
    vec3 pool = vec3(0.0);
    for (int i = 0; i < MAX_LIGHTS; i++) {
      if (i >= u_nl) break;
      vec4 L = u_light[i];
      float h = max(L.y, 0.0) + 0.5;
      float d2 = (fx - L.x) * (fx - L.x) + fz * fz * 1.6 + h * h;
      float a = max(0.0, 1.0 - d2 / (L.z * L.z));
      pool += u_lcol[i] * a * a * (h / sqrt(d2));
    }
    fill.rgb += v_line.rgb * grid + pool * (0.16 + grid * 2.0);
  } else {
    if (shape == 6) {
      // Structural block: subtle inner cell grid anchored to the block corner.
      vec2 g = abs(fract(p + v_size + 0.5) - 0.5);
      float line = 1.0 - smoothstep(0.0, aa * 1.5 + 0.015, min(g.x, g.y));
      float top = clamp((p.y + v_size.y) / (2.0 * v_size.y), 0.0, 1.0);
      fill.rgb += v_line.rgb * (line * 0.10 + top * top * 0.07);
    }
    // Relief. A lit shape has a bevel round its rim: the surface tips outwards there, so the side towards a light
    // catches it and the far side does not. The direction of the tip is the slope of the distance field on screen,
    // which is the same as in the world. The face in between catches light as a flat surface does.
    float rim = smoothstep(-0.17, -0.01, d);
    vec2 g = vec2(dFdx(d), dFdy(d));
    float gn = length(g);
    vec3 n = normalize(vec3(gn > 0.00001 ? g / gn * rim * 0.95 : vec2(0.0), 1.0 - rim * 0.8));
    for (int i = 0; i < MAX_LIGHTS; i++) {
      if (i >= u_nl) break;
      vec4 L = u_light[i];
      vec3 to = vec3(L.xy - v_world, L.w);
      float a = max(0.0, 1.0 - dot(to.xy, to.xy) / (L.z * L.z));
      shine += u_lcol[i] * a * a * max(dot(n, normalize(to)), 0.0);
    }
    shine *= fill.rgb * 0.55 + v_line.rgb * 0.2 + 0.035;
  }

${FINISH}  o = vec4((rgb + shine) * alpha + v_line.rgb * glow, alpha);
}`;

/**
 * Solids of a scene (3.0): the front of a solid, the faces that run back from it, and its picture in what lies
 * under it. One instance each, laid out as every other shape is; the number says which: 32 the front, 33 the top,
 * 34 the underside, 35 and 36 the left and right sides, 37 the picture below.
 *
 * A face is not a rectangle. Its near edge is an edge of the front, and its far edge is that same edge moved a
 * share of the way towards the point the eye looks at, so that a solid left of that point shows its right side and
 * one below it shows its top. The vertex shader works the four corners out; nothing is stored for them.
 */
export const SOLID_VS = `#version 300 es
layout(location=0) in vec2 a_corner;
layout(location=1) in vec2 a_pos;
layout(location=2) in vec2 a_size;
layout(location=3) in vec2 a_rs;
layout(location=4) in vec2 a_ps;
layout(location=5) in vec2 a_glow;
layout(location=6) in vec4 a_fill;
layout(location=7) in vec4 a_line;
uniform vec4 u_cam;
uniform float u_px;
// The point faces run back towards, in the world, and how far towards it they go (0..1).
uniform vec3 u_vp;
out vec2 v_p;
out vec2 v_world;
flat out vec2 v_size;
flat out vec4 v_par;
flat out vec2 v_glow;
flat out vec4 v_fill;
flat out vec4 v_line;
void main() {
  float kind = a_rs.y - 32.0;
  float c = cos(a_rs.x), s = sin(a_rs.x);
  vec2 world;
  if (kind < 0.5 || kind > 4.5) {
    float pad = kind < 0.5 ? a_glow.x + u_px * 1.5 : 0.0;
    vec2 local = a_corner * (a_size + pad);
    world = a_pos + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
    v_p = local;
  } else {
    float t = a_corner.x;
    vec2 e = kind < 1.5 ? vec2(t * a_size.x, a_size.y)
      : kind < 2.5 ? vec2(t * a_size.x, -a_size.y)
      : kind < 3.5 ? vec2(-a_size.x, t * a_size.y) : vec2(a_size.x, t * a_size.y);
    world = a_pos + vec2(e.x * c - e.y * s, e.x * s + e.y * c);
    float back = a_corner.y * 0.5 + 0.5;
    world += (u_vp.xy - world) * u_vp.z * back;
    v_p = vec2(t, back);
  }
  gl_Position = vec4((world - u_cam.xy) * u_cam.zw, 0.0, 1.0);
  v_world = world;
  v_size = a_size;
  v_par = vec4(a_rs.y, a_ps.x, a_ps.y, 0.0);
  v_glow = a_glow;
  v_fill = a_fill;
  v_line = a_line;
}`;

/**
 * The fragment shader of a scene's solids. `material` is the scene's own GLSL and says what its solids are made of.
 * It must define:
 *
 *   vec4 front(vec2 p, vec2 size, vec2 world, vec4 fill, vec4 line)   the colour of the front at `p`, alpha included
 *   vec4 face(int kind, vec2 q, vec2 world, vec4 fill, vec4 line)     a face: 1 top, 2 underside, 3 left, 4 right;
 *                                                                     q.x runs -1..1 along it, q.y 0..1 away from the eye
 *   vec4 mirror(vec2 p, vec2 size, vec4 fill)                         the picture below, as light to be added
 *
 * and may use u_key (xy: where the scene's light is, in the world; z: its strength; w: seconds), u_keycol, and
 * u_detail (x: 1 for the material's surface, 0 for its flat colour; y: the beat pulse).
 *
 * The program is built with the material in it, one program a scene, so that no pixel pays for a material it is
 * not: the lesson of the lit pass, which cost a sixth of the frame when it shared a shader.
 */
export const solidFs = (material: string): string => `#version 300 es
precision highp float;
#define MAX_LIGHTS ${MAX_LIGHTS}
in vec2 v_p;
in vec2 v_world;
flat in vec2 v_size;
flat in vec4 v_par;
flat in vec2 v_glow;
flat in vec4 v_fill;
flat in vec4 v_line;
uniform float u_px;
uniform vec4 u_light[MAX_LIGHTS];
uniform vec3 u_lcol[MAX_LIGHTS];
uniform int u_nl;
uniform vec4 u_key;
uniform vec3 u_keycol;
uniform vec2 u_detail;
out vec4 o;

float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
${material}
void main() {
  int kind = int(v_par.x + 0.5) - 32;
  if (kind == 5) { o = mirror(v_p, v_size, v_fill); return; }
  if (kind != 0) {
    vec4 c = face(kind, v_p, v_world, v_fill, v_line);
    // The ends and the far edge of a face are outlines against the sky: softened over a pixel.
    float wx = fwidth(v_p.x), wy = fwidth(v_p.y);
    float e = (1.0 - smoothstep(1.0 - 1.5 * wx, 1.0, abs(v_p.x))) * (1.0 - smoothstep(1.0 - 1.5 * wy, 1.0, v_p.y));
    o = vec4(c.rgb * c.a * e, c.a * e);
    return;
  }
  float p1 = v_par.y;
  float stroke = v_par.z;
  vec2 p = v_p;
  float d = sdBox(p, v_size, p1);
  float fillMul = 1.0;
  float aa = u_px;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  vec4 fill = front(p, v_size, v_world, v_fill, v_line);
  // The lights of play fall on a solid as they do in the lit pass: a bevel round the rim and a flat face.
  vec3 shine = vec3(0.0);
  if (u_nl > 0) {
    float rim = smoothstep(-0.17, -0.01, d);
    vec2 g = vec2(dFdx(d), dFdy(d));
    float gn = length(g);
    vec3 n = normalize(vec3(gn > 0.00001 ? g / gn * rim * 0.95 : vec2(0.0), 1.0 - rim * 0.8));
    for (int i = 0; i < MAX_LIGHTS; i++) {
      if (i >= u_nl) break;
      vec4 L = u_light[i];
      vec3 to = vec3(L.xy - v_world, L.w);
      float a = max(0.0, 1.0 - dot(to.xy, to.xy) / (L.z * L.z));
      shine += u_lcol[i] * a * a * max(dot(n, normalize(to)), 0.0);
    }
    shine *= fill.rgb * 0.55 + v_line.rgb * 0.2 + 0.035;
  }

${FINISH}  o = vec4((rgb + shine) * alpha + v_line.rgb * glow, alpha);
}`;

/**
 * The sky of a scene and what lies under its track (3.0): two passes that between them cover the screen, as the
 * shared backdrop does in one, but each scene's own. They are two programs that meet at the scene's horizon, and
 * not one with a branch in it, so that no pixel of sky can be made to pay for the water, nor of water for the sky,
 * whatever a graphics chip does with a branch.
 *
 * `body` is the scene's GLSL for one of the two. It must define  vec3 shade(vec2 fc)  for the pixel at `fc`, and
 * may use the uniforms below and the helpers hash1, hash2, noise1 and wave. With `full` false the program is built
 * without `FULL` defined: the scene's plain form, for the Low setting, which the scene writes inside
 * `#ifdef FULL ... #else ... #endif`. It is a program of its own so that the plain form costs what it looks like.
 *
 * Nothing that is the same for every pixel is worked out per pixel: a scene mixes its colours on the processor and
 * hands them over in `u_col`.
 */
export const skyFs = (body: string, full: boolean): string => `#version 300 es
precision highp float;
${full ? '#define FULL 1' : ''}
uniform vec2 u_res;
// Seconds, and how many pixels a cell of the track is: sizes are given in cells so that they hold at any size.
uniform float u_time;
uniform float u_cell;
// The scene's horizon, in pixels from the bottom, and how far the track has gone by, in pixels.
uniform float u_horizon;
uniform float u_scroll;
// What the scene has come to, from its arc (each scene says what the four mean), and x: the beat pulse, y: the
// music's level.
uniform vec4 u_state;
uniform vec2 u_mood;
// The scene's light: where it is on screen, in pixels, and how large.
uniform vec3 u_sun;
// The scene's colours for this frame, mixed on the processor. Each scene says what the eight are.
uniform vec3 u_col[8];
uniform vec3 u_acc;
// Two lights of play that the place answers: xy on screen in pixels, z the reach in pixels; and their colours.
uniform vec3 u_glow[2];
uniform vec3 u_gcol[2];
// Something that has just happened in play and that the place answers: xy on screen in pixels, z how far through
// it is (0..1; negative for nothing), w how strong.
uniform vec4 u_event;
out vec4 o;

// Hashes without a sine: the same on every chip, and cheap.
float hash1(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise1(float x) { float i = floor(x), f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
// A wave between 0 and 1 with period 1: what a sine is used for, without one.
float wave(float x) { return abs(fract(x) - 0.5) * 2.0; }
${body}
void main() {
  o = vec4(max(shade(gl_FragCoord.xy), 0.0), 1.0);
}`;

/**
 * Scenery (3.0): the large plain shapes a place is made of. They go through a program of their own that does
 * next to nothing, because they cover a great deal of the screen and need none of what the shape shader works
 * out for every pixel (a distance field, a stroke, a glow). Same instances, same vertex shader.
 *
 *   48  a rectangle, `fill` at its top running to `line` at its foot, alpha included; edges softened over a pixel
 *   49  a puff of light: `fill` added, strongest in the middle, gone at the edge
 *   50  a rectangle of light: as 48, but added to what is behind it
 *
 * A rectangle thinner than a pixel is drawn fainter and not narrower, so a row of them does not flicker.
 */
export const SCENERY_FS = `#version 300 es
precision highp float;
in vec2 v_p;
flat in vec2 v_size;
flat in vec4 v_par;
flat in vec4 v_fill;
flat in vec4 v_line;
uniform float u_px;
out vec4 o;
void main() {
  if (v_par.x > 48.5 && v_par.x < 49.5) {
    vec2 q = v_p / v_size;
    float a = max(0.0, 1.0 - dot(q, q));
    o = vec4(v_fill.rgb * (v_fill.a * a * a), 0.0);
    return;
  }
  vec2 e = clamp((v_size - abs(v_p)) / u_px + 0.5, 0.0, 1.0) * min(vec2(1.0), 2.0 * v_size / u_px);
  vec4 c = mix(v_line, v_fill, clamp(v_p.y / v_size.y * 0.5 + 0.5, 0.0, 1.0));
  float a = c.a * e.x * e.y;
  o = vec4(c.rgb * a, v_par.x > 49.5 ? 0.0 : a);
}`;

export const RIBBON_VS = `#version 300 es
layout(location=0) in vec2 a_pos;
layout(location=1) in vec3 a_owa;
uniform vec4 u_cam;
out vec3 v_owa;
void main() {
  gl_Position = vec4((a_pos - u_cam.xy) * u_cam.zw, 0.0, 1.0);
  v_owa = a_owa;
}`;

export const RIBBON_FS = `#version 300 es
precision highp float;
// Distance from the centre line, the half width there, and alpha.
in vec3 v_owa;
uniform vec4 u_color;
uniform float u_core;
out vec4 o;
void main() {
  // How far across the ribbon this pixel is, 0 on the centre line and 1 at either edge. The
  // distance and the width are interpolated separately and divided here: over a piece that
  // changes width, that is the only way the two triangles of the piece agree.
  // Kept inside what GLSL defines: pow() of a negative base and smoothstep() with its edges the
  // wrong way round are both left to the driver, and v can come out a hair over 1 at the edge.
  float v = min(abs(v_owa.x) / max(v_owa.y, 0.00001), 1.0);
  float body = pow(1.0 - v, 1.4);
  float core = (1.0 - smoothstep(0.0, 0.55, v)) * u_core;
  float a = v_owa.z * u_color.a;
  o = vec4((u_color.rgb * body + vec3(core)) * a, body * a * 0.35);
}`;

export const BG_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const BG_FS = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_pulse;
uniform float u_energy;
uniform float u_horizon;
uniform float u_scroll;
uniform float u_quality;
uniform vec3 u_sky0;
uniform vec3 u_sky1;
uniform vec3 u_acc;
uniform vec3 u_acc2;
out vec4 o;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float skyline(float x, float seed) {
  return hash(vec2(floor(x), seed)) * 0.55 + hash(vec2(floor(x * 0.25), seed + 7.0)) * 0.45;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / u_res;
  float y = (px.y - u_horizon) / u_res.y;
  float hx = (uv.x - 0.5) * u_res.x / u_res.y;
  float t = clamp(y / 0.8, 0.0, 1.0);
  vec3 col;

  if (y >= 0.0) {
    col = mix(u_sky1, u_sky0, pow(t, 0.62));
    // Horizon bloom and a broad light source that breathes with the kick.
    col += u_acc2 * exp(-y * 7.0) * (0.16 + 0.22 * u_pulse);
    float d = length(vec2(hx * 0.75, y - 0.2));
    col += u_acc * exp(-d * d * 7.0) * (0.07 + 0.09 * u_pulse * u_energy);

    if (u_quality > 0.5) {
      // Slow diagonal light shafts.
      float sh = sin((hx + y * 0.9) * 2.6 + u_time * 0.07) * 0.5 + 0.5;
      col += u_acc2 * pow(sh, 6.0) * 0.045 * (1.0 - t);

      // Star field.
      vec2 sp = (px + vec2(u_scroll * 0.04, 0.0)) / u_res.y * 46.0;
      vec2 id = floor(sp);
      vec2 f = fract(sp) - 0.5;
      float h = hash(id);
      float tw = 0.55 + 0.45 * sin(u_time * (0.8 + h * 2.0) + h * 40.0);
      float star = step(0.94, h) * (1.0 - smoothstep(0.0, 0.11, length(f + (vec2(hash(id + 3.1), hash(id + 9.7)) - 0.5) * 0.6)));
      col += vec3(star * tw * 0.55 * smoothstep(0.05, 0.5, y));

      // Two parallax skylines of stepped monoliths.
      for (int i = 0; i < 2; i++) {
        float fi = float(i);
        float cw = 0.062 - 0.02 * fi;
        float x = (px.x + u_scroll * (0.10 + 0.16 * fi)) / u_res.y / cw;
        float hgt = (0.07 + 0.2 * skyline(x, 3.0 + fi * 11.0)) * (1.0 - 0.38 * fi) + 0.015;
        float m = step(y, hgt);
        vec3 lay = mix(u_sky0, u_sky1, 0.3 + 0.3 * fi) * (0.5 + 0.3 * fi);
        float fx = fract(x);
        float edge = smoothstep(hgt - 0.0045, hgt - 0.001, y);
        float side = (1.0 - smoothstep(0.0, 0.035, min(fx, 1.0 - fx))) * 0.25;
        float win = step(0.86, hash(vec2(floor(x * 3.0), floor(y * 90.0) + fi * 31.0))) * 0.14;
        lay += u_acc * (edge * (0.22 + 0.5 * u_pulse) + side * 0.12 + win * (0.4 + u_pulse)) * (0.55 + 0.45 * fi);
        col = mix(col, lay, m);
      }
    }
  } else {
    col = mix(u_sky0 * 0.55, u_sky1 * 0.5, exp(y * 5.0));
    col += u_acc * exp(y * 26.0) * (0.05 + 0.06 * u_pulse);
  }

  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.85;
  col += (hash(px + fract(u_time)) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`;
