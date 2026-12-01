import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDGE_FLOATS as EF, PIECE_VERTICES as PV, ribbonEdges, ribbonMesh, VERTEX_FLOATS as VF } from '../src/engine/gfx/ribbon.ts';

type Path = [number, number][];
type Width = number | ((t: number) => number);

function points(path: Path, width: Width): Float32Array {
  const n = path.length;
  const pts = new Float32Array(n * 4);
  path.forEach(([x, y], i) => {
    const t = i / (n - 1);
    pts.set([x, y, typeof width === 'number' ? width : width(t), t * t], i * 4);
  });
  return pts;
}

/** The signed area of every triangle of the ribbon through `path`. */
function areas(path: Path, width: Width): number[] {
  const n = path.length;
  const out = new Float32Array((n - 1) * PV * VF);
  assert.equal(ribbonMesh(points(path, width), n, out), (n - 1) * PV * VF);
  const res: number[] = [];
  for (let k = 0; k < (n - 1) * PV; k += 3) {
    const [ax, ay, bx, by, cx, cy] = [out[k * VF], out[k * VF + 1], out[(k + 1) * VF], out[(k + 1) * VF + 1], out[(k + 2) * VF], out[(k + 2) * VF + 1]];
    res.push(((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2);
  }
  return res;
}
/** No triangle may face the other way: that is a fold, and a fold is drawn twice. */
const folds = (a: number[]): number => a.filter((x) => x < -1e-6).length;

/** A jump as the game records it: a point every 0.241 cells, an arc, then a hard landing. */
function jump(): Path {
  const ys = [0.5, 0.5, 0.5, 0.5, 0.931, 1.375, 1.755, 2.07, 2.322, 2.51, 2.634, 2.694, 2.69, 2.622, 2.49, 2.294, 2.034, 1.711, 1.323, 0.872, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  return ys.map((y, i) => [i * 0.241, y]);
}
/** 45° up and down, turning every three points: the sharpest path the game makes. */
function zigzag(): Path {
  const path: Path = [];
  let y = 2;
  for (let i = 0; i < 40; i++) { path.push([i * 0.22, y]); y += (Math.floor(i / 3) % 2 === 0 ? 1 : -1) * 0.22; }
  return path;
}

test('ribbon: a straight path is a plain band of the asked width', () => {
  const path: Path = Array.from({ length: 8 }, (_, i) => [i * 0.25, 1]);
  const a = areas(path, 0.3);
  // Seven pieces, each two strips either side of the path, each strip two triangles.
  assert.equal(a.length, 28);
  for (const x of a) assert.ok(Math.abs(x - 0.25 * 0.3 / 2) < 1e-6, `every triangle is half a 0.25 × 0.3 strip, got ${x}`);
});

test('ribbon: the landing after a jump does not fold it, at any trail width', () => {
  for (const w of [0.16, 0.26, 0.3, 0.38, 0.465, 0.475, 0.6]) {
    assert.equal(folds(areas(jump(), w)), 0, `half width ${w}`);
    // As the game draws it: narrow at the tail, full width at the head.
    assert.equal(folds(areas(jump(), (t) => w * (0.25 + 0.75 * t))), 0, `tapered to ${w}`);
  }
});

test('ribbon: the zigzag of the wave does not fold it', () => {
  for (const w of [0.2, 0.33, 0.475]) assert.equal(folds(areas(zigzag(), w)), 0, `half width ${w}`);
});

test('ribbon: a gentle curve is left as it was', () => {
  // Nothing to correct here: every edge point is the centre point moved square to the path by the half width.
  const n = 24;
  const pts = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) pts.set([i * 0.24, Math.sin(i * 0.2) * 1.5, 0.3, 1], i * 4);
  const e = new Float32Array(n * EF);
  ribbonEdges(pts, n, e);
  for (let i = 0; i < n; i++) {
    for (const k of [0, 2]) {
      const d = Math.hypot(e[i * EF + k] - pts[i * 4], e[i * EF + k + 1] - pts[i * 4 + 1]);
      assert.ok(d >= 0.3 - 1e-5 && d < 0.3 * 1.01, `point ${i} is ${d} from the path`);
    }
  }
});

test('ribbon: it keeps its width through a corner', () => {
  // A 60° bend. The outer edge point lies on the bisector, 30° off square, so it is 0.2 / cos 30° out.
  const path: Path = [];
  for (let i = 5; i > 0; i--) path.push([-i * 0.25 * 0.5, i * 0.25 * 0.866]);
  for (let i = 0; i < 6; i++) path.push([i * 0.25, 0]);
  const n = path.length;
  const e = new Float32Array(n * EF);
  ribbonEdges(points(path, 0.2), n, e);
  const outer = Math.hypot(e[5 * EF + 2] - path[5][0], e[5 * EF + 3] - path[5][1]);
  assert.ok(Math.abs(outer - 0.2 / Math.cos(Math.PI / 6)) < 1e-4, `outer edge at the corner is ${outer} out`);
  assert.equal(folds(areas(path, 0.2)), 0);
});

test('ribbon: each strip of a piece is cut along its shorter diagonal', () => {
  // At the landing the piece after the corner is nearly a triangle. Cut the long way, one half is a sliver.
  // (Narrow enough here that no edge point has to be held back, which makes a piece a triangle on purpose.)
  const a = areas(jump(), 0.16);
  const pieces: number[] = [];
  for (let i = 0; i < a.length; i += 2) pieces.push(Math.min(a[i], a[i + 1]) / (a[i] + a[i + 1]));
  // The smaller half of every piece is a fair share of it.
  assert.ok(Math.min(...pieces) > 0.2, `smallest share ${Math.min(...pieces)}`);
});

test('ribbon: each vertex carries its distance from the centre line, the half width and its alpha', () => {
  const path: Path = [[0, 0], [0.3, 0], [0.6, 0.2]];
  const pts = points(path, 0.2);
  const out = new Float32Array(2 * PV * VF);
  ribbonMesh(pts, 3, out);
  let onPath = 0;
  for (let k = 0; k < 2 * PV; k++) {
    const offset = out[k * VF + 2], half = out[k * VF + 3];
    assert.ok(half >= 0.2 - 1e-6, `half width ${half}`);
    if (offset === 0) {
      // On the path itself.
      onPath++;
      assert.ok(path.some(([x, y]) => Math.abs(out[k * VF] - x) < 1e-6 && Math.abs(out[k * VF + 1] - y) < 1e-6), `vertex ${k} is a point of the path`);
    } else {
      // On an edge: the whole half width away from the centre, one way or the other.
      assert.ok(Math.abs(Math.abs(offset) - half) < 1e-7, `offset ${offset} of ${half}`);
    }
    const alpha = out[k * VF + 4];
    assert.ok([0, 0.25, 1].includes(alpha), `alpha ${alpha}`);
  }
  // Half of all vertices are on the path: every strip has one side there.
  assert.equal(onPath, PV);
});

test('ribbon: where the width changes, both triangles of a piece put the centre line in the same place', () => {
  // A straight ribbon that doubles in width over one piece. "Offset divided by half width" is what the
  // shader computes; it must be zero along the middle whichever triangle a pixel falls in.
  const pts = new Float32Array([0, 0, 0.1, 1, 1, 0, 0.2, 1]);
  const out = new Float32Array(PV * VF);
  ribbonMesh(pts, 2, out);
  const across = (px: number, py: number): number | null => {
    for (let t = 0; t < PV / 3; t++) {
      const v = [0, 1, 2].map((k) => { const o = (t * 3 + k) * VF; return { x: out[o], y: out[o + 1], off: out[o + 2], half: out[o + 3] }; });
      const det = (v[1].y - v[2].y) * (v[0].x - v[2].x) + (v[2].x - v[1].x) * (v[0].y - v[2].y);
      const a = ((v[1].y - v[2].y) * (px - v[2].x) + (v[2].x - v[1].x) * (py - v[2].y)) / det;
      const b = ((v[2].y - v[0].y) * (px - v[2].x) + (v[0].x - v[2].x) * (py - v[2].y)) / det;
      const c = 1 - a - b;
      if (a < -1e-9 || b < -1e-9 || c < -1e-9) continue;
      return (a * v[0].off + b * v[1].off + c * v[2].off) / (a * v[0].half + b * v[1].half + c * v[2].half);
    }
    return null;
  };
  for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const half = 0.1 + 0.1 * x;
    assert.ok(Math.abs(across(x, 0)!) < 1e-6, `centre at x=${x} reads ${across(x, 0)}`);
    // And halfway to either edge reads a half, at every width.
    assert.ok(Math.abs(Math.abs(across(x, half / 2)!) - 0.5) < 1e-6, `halfway up at x=${x} reads ${across(x, half / 2)}`);
    assert.ok(Math.abs(Math.abs(across(x, -half / 2)!) - 0.5) < 1e-6, `halfway down at x=${x} reads ${across(x, -half / 2)}`);
  }
});

test('ribbon: two points on the same spot, or fewer than two points, do not break it', () => {
  const a = areas([[0, 0], [0.2, 0], [0.2, 0], [0.4, 0.3], [0.6, 0.3]], 0.3);
  assert.equal(folds(a), 0);
  assert.ok(a.every((x) => Number.isFinite(x)));
  assert.equal(ribbonMesh(new Float32Array(4), 1, new Float32Array(PV * VF)), 0);
});

/** What the shader computes at a place: offset over half width, or null outside the ribbon. */
function acrossAt(out: Float32Array, triangles: number, px: number, py: number): number | null {
  for (let t = 0; t < triangles; t++) {
    const v = [0, 1, 2].map((k) => { const o = (t * 3 + k) * VF; return { x: out[o], y: out[o + 1], off: out[o + 2], half: out[o + 3] }; });
    const det = (v[1].y - v[2].y) * (v[0].x - v[2].x) + (v[2].x - v[1].x) * (v[0].y - v[2].y);
    if (Math.abs(det) < 1e-12) continue;
    const a = ((v[1].y - v[2].y) * (px - v[2].x) + (v[2].x - v[1].x) * (py - v[2].y)) / det;
    const b = ((v[2].y - v[0].y) * (px - v[2].x) + (v[0].x - v[2].x) * (py - v[2].y)) / det;
    const c = 1 - a - b;
    if (a < -1e-6 || b < -1e-6 || c < -1e-6) continue;
    return (a * v[0].off + b * v[1].off + c * v[2].off) / (a * v[0].half + b * v[1].half + c * v[2].half);
  }
  return null;
}

test('ribbon: the bright centre follows the path through a landing', () => {
  // The path of a real landing: a point every 0.241 cells in x, so the last segment of the fall is 0.55 long
  // and the first one on the ground 0.24. The widths are those of the head of the trail, narrowing forwards.
  const path: Path = [[39.267, 1.81], [39.508, 1.44], [39.749, 1.007], [39.99, 0.51], [40.231, 0.5], [40.472, 0.5], [40.713, 0.5], [40.954, 0.5]];
  const widths = [0.296, 0.305, 0.313, 0.32, 0.308, 0.279, 0.24, 0.196];
  const n = path.length;
  const pts = new Float32Array(n * 4);
  path.forEach(([x, y], i) => pts.set([x, y, widths[i], 0.5 + i * 0.05], i * 4));
  const out = new Float32Array((n - 1) * PV * VF);
  const tris = ribbonMesh(pts, n, out) / VF / 3;
  for (let i = 0; i + 1 < n; i++) {
    for (const u of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const x = path[i][0] + (path[i + 1][0] - path[i][0]) * u, y = path[i][1] + (path[i + 1][1] - path[i][1]) * u;
      const v = acrossAt(out, tris, x, y);
      assert.ok(v !== null && Math.abs(v) < 1e-4, `on the path in piece ${i} at ${u}: reads ${v}`);
    }
  }
  // Past the corner the ribbon is level again at once: the same either side of the path, a full half width out.
  const e = new Float32Array(n * EF);
  ribbonEdges(pts, n, e);
  for (let i = 4; i < n; i++) {
    const up = e[i * EF + 1] - 0.5, down = 0.5 - e[i * EF + 3];
    assert.ok(Math.abs(up - widths[i]) < 0.002 && Math.abs(down - widths[i]) < 0.002, `point ${i}: ${up} above, ${down} below, wanted ${widths[i]}`);
    const v1 = acrossAt(out, tris, path[i][0] - 0.02, 0.5 + widths[i] * 0.5), v2 = acrossAt(out, tris, path[i][0] - 0.02, 0.5 - widths[i] * 0.5);
    assert.ok(v1 !== null && v2 !== null && Math.abs(Math.abs(v1) - Math.abs(v2)) < 0.03, `just before point ${i}: ${v1} above, ${v2} below`);
  }
});

test('ribbon: a corner is cut along the bisector whatever the lengths of its two segments', () => {
  // A right-angled turn, the way in four times as long as the way out.
  const pts = new Float32Array([0, 2, 0.1, 1, 0, 0, 0.1, 1, 0.5, 0, 0.1, 1]);
  const e = new Float32Array(3 * EF);
  ribbonEdges(pts, 3, e);
  // Down, then right: the bisector points down and right, the cross-section runs up-right to down-left at 45°.
  const lx = e[EF], ly = e[EF + 1], rx = e[EF + 2], ry = e[EF + 3];
  assert.ok(Math.abs((ly - ry) - (lx - rx)) < 1e-6, `cross-section from ${lx},${ly} to ${rx},${ry} is not at 45°`);
  // Each edge point is then a whole half width from both segments.
  assert.ok(Math.abs(Math.abs(lx) - 0.1) < 1e-6 && Math.abs(Math.abs(ly) - 0.1) < 1e-6, `edge point ${lx},${ly}`);
});

test('ribbon: brightness has no step where two pieces meet', () => {
  // Either side of every cross-section of a jump and of a zigzag, the shader reads the same.
  for (const [name, path, w] of [['jump', jump(), 0.3], ['zigzag', zigzag(), 0.33]] as const) {
    const n = path.length;
    const pts = points(path, (t) => w * (0.25 + 0.75 * t));
    const out = new Float32Array((n - 1) * PV * VF);
    const tris = ribbonMesh(pts, n, out) / VF / 3;
    const e = new Float32Array(n * EF);
    ribbonEdges(pts, n, e);
    for (let i = 1; i + 1 < n; i++) {
      const dx = path[i + 1][0] - path[i - 1][0], dy = path[i + 1][1] - path[i - 1][1], dl = Math.hypot(dx, dy);
      for (const s of [0.25, 0.5, 0.75]) {
        for (const side of [0, 2]) {
          // A place part of the way from the path to one edge point, and a hair before and after it along the path.
          const x = path[i][0] + (e[i * EF + side] - path[i][0]) * s, y = path[i][1] + (e[i * EF + side + 1] - path[i][1]) * s;
          const before = acrossAt(out, tris, x - (dx / dl) * 0.004, y - (dy / dl) * 0.004);
          const after = acrossAt(out, tris, x + (dx / dl) * 0.004, y + (dy / dl) * 0.004);
          if (before === null || after === null) continue;
          assert.ok(Math.abs(Math.abs(before) - Math.abs(after)) < 0.08, `${name}, point ${i}, ${s} of the way out: ${before} before, ${after} after`);
        }
      }
    }
  }
});
