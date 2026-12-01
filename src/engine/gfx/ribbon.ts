/**
 * Turns a path into the triangles of a ribbon.
 *
 * `pts` holds (x, y, halfWidth, alpha) per point, oldest first. Every point
 * gets a cross-section: one point on each edge of the ribbon, square to the
 * path there. Two neighbouring cross-sections make a four-sided piece, which
 * is drawn as two triangles. Three things keep that clean where the path
 * bends sharply, as it does when the cube lands or the wave turns:
 *
 *  - Width. At a bend the cross-section lies along the bisector, which crosses
 *    the ribbon at a slant, so it is made longer by 1 / cos(half the bend).
 *    Otherwise the ribbon narrows to a waist at every corner.
 *  - Folds. Where the bend is tighter than the ribbon is wide, the next
 *    cross-section lies partly behind the previous one and the piece between
 *    them folds over itself. The fold is drawn twice, and because the ribbon
 *    adds light it shows as a bright sliver straight across the bend. An edge
 *    point that would fall behind the previous cross-section stays where the
 *    previous one was instead, and the ribbon turns about that point.
 *  - The split. Each piece is cut along its shorter diagonal. At a corner the
 *    piece is close to a triangle; cut the long way, the brightness across the
 *    ribbon is squeezed into one thin triangle and stretched over the other.
 *  - The spine. Each piece is drawn as two strips that meet along the path,
 *    so the brightest line of the ribbon is the path itself. Drawn as one
 *    strip from edge to edge, the middle is wherever the two triangles put
 *    it: at a corner, where the two ends of a piece are not parallel, that is
 *    off the path, and the bright core kinks for the length of one piece.
 *  - Changing width. A piece whose two ends differ in width is a trapezoid,
 *    and "how far across the ribbon is this pixel" is not a straight-line
 *    function over it: interpolated per triangle, the two halves disagree and
 *    the bright core zigzags from piece to piece. The distance from the centre
 *    line and the half width there are both straight-line functions, so each
 *    vertex carries those two and the shader divides one by the other.
 */

/** The cosine of the half bend below which a corner is no longer widened (a bend of about 90°). */
const MITER_LIMIT = 0.7;

/** Floats per point written by `ribbonEdges`. */
export const EDGE_FLOATS = 5;
/** Floats per vertex written by `ribbonMesh`. */
export const VERTEX_FLOATS = 5;

/**
 * Writes the cross-section of every point to `edges` as (leftX, leftY,
 * rightX, rightY, halfWidth), the half width being the one actually used
 * there, corner widening included. `edges` needs `n * EDGE_FLOATS` floats.
 */
export function ribbonEdges(pts: Float32Array, n: number, edges: Float32Array): void {
  // The previous cross-section.
  let plx = 0, ply = 0, prx = 0, pry = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1) * 4;
    const b = Math.min(n - 1, i + 1) * 4;
    const x = pts[i * 4], y = pts[i * 4 + 1];
    // The way in and the way out, each as a direction only. Their sum is the bisector whatever
    // the lengths of the two segments. (The line from the previous point to the next one is not:
    // it leans towards the longer segment, and points are a fixed step apart in x, so a steep
    // segment is several times longer than a flat one. Where the cube lands, that tilted the
    // cross-section, pulled one edge inside the ribbon and bent the bright core for one piece.)
    let ix = x - pts[a], iy = y - pts[a + 1];
    let ox = pts[b] - x, oy = pts[b + 1] - y;
    const il = Math.hypot(ix, iy), ol = Math.hypot(ox, oy);
    if (il > 0) { ix /= il; iy /= il; }
    if (ol > 0) { ox /= ol; oy /= ol; }
    let dx = ix + ox, dy = iy + oy;
    let len = Math.hypot(dx, dy);
    // A point with nothing either side of it, or a turn straight back on itself: keep the way in.
    if (len < 1e-6) { dx = il > 0 ? ix : ol > 0 ? ox : 1; dy = il > 0 ? iy : ol > 0 ? oy : 0; len = 1; }
    dx /= len; dy /= len;
    let w = pts[i * 4 + 2];
    if (il > 0 && ol > 0) w /= Math.max(MITER_LIMIT, ix * dx + iy * dy);
    let lx = x - dy * w, ly = y + dx * w;
    let rx = x + dy * w, ry = y - dx * w;
    if (i > 0) {
      // Which side of the previous cross-section each new edge point is on: positive is ahead of it.
      const cx = prx - plx, cy = pry - ply;
      if (cx * (ly - ply) - cy * (lx - plx) < 0) { lx = plx; ly = ply; }
      if (cx * (ry - ply) - cy * (rx - plx) < 0) { rx = prx; ry = pry; }
      // With both ahead, the new cross-section can still be turned so far that the piece crosses itself.
      if ((lx - prx) * (ry - pry) - (ly - pry) * (rx - prx) > 0) { rx = prx; ry = pry; }
    }
    const o = i * EDGE_FLOATS;
    edges[o] = lx; edges[o + 1] = ly; edges[o + 2] = rx; edges[o + 3] = ry; edges[o + 4] = w;
    plx = lx; ply = ly; prx = rx; pry = ry;
  }
}

let scratch = new Float32Array(0);

/** Vertices written by `ribbonMesh` for every piece between two points: two halves of two triangles each. */
export const PIECE_VERTICES = 12;

/**
 * Writes the ribbon through `n` points to `out` as separate triangles,
 * `PIECE_VERTICES` per piece. Each vertex is (x, y, offset, halfWidth, alpha):
 * `offset` is its distance from the centre line, negative on one edge and
 * positive on the other, so `offset / halfWidth` runs from -1 to 1 across the
 * ribbon. `out` needs `(n - 1) * PIECE_VERTICES * VERTEX_FLOATS` floats.
 * Returns the number of floats written.
 */
export function ribbonMesh(pts: Float32Array, n: number, out: Float32Array): number {
  if (n < 2) return 0;
  if (scratch.length < n * EDGE_FLOATS) scratch = new Float32Array(n * EDGE_FLOATS);
  const e = scratch;
  ribbonEdges(pts, n, e);
  let o = 0;
  // `side` is -1 for the left edge, 0 for the path itself and 1 for the right edge.
  const px = (i: number, side: number): number => (side === 0 ? pts[i * 4] : e[i * EDGE_FLOATS + (side > 0 ? 2 : 0)]);
  const py = (i: number, side: number): number => (side === 0 ? pts[i * 4 + 1] : e[i * EDGE_FLOATS + (side > 0 ? 3 : 1)]);
  const put = (i: number, side: number): void => {
    const w = e[i * EDGE_FLOATS + 4];
    out[o++] = px(i, side);
    out[o++] = py(i, side);
    out[o++] = side * w;
    out[o++] = w;
    out[o++] = pts[i * 4 + 3];
  };
  /** The four-sided strip between sides `a` and `b` of two neighbouring cross-sections, cut along its shorter diagonal. */
  const strip = (i: number, j: number, a: number, b: number): void => {
    const d1 = (px(j, a) - px(i, b)) ** 2 + (py(j, a) - py(i, b)) ** 2;
    const d2 = (px(j, b) - px(i, a)) ** 2 + (py(j, b) - py(i, a)) ** 2;
    if (d1 <= d2) {
      put(i, a); put(i, b); put(j, a);
      put(j, a); put(i, b); put(j, b);
    } else {
      put(i, a); put(i, b); put(j, b);
      put(i, a); put(j, b); put(j, a);
    }
  };
  for (let i = 0; i + 1 < n; i++) {
    // Each piece is two strips that meet on the path, so the centre of the ribbon is the path itself.
    strip(i, i + 1, -1, 0);
    strip(i, i + 1, 0, 1);
  }
  return o;
}
