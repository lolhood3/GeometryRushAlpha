// Geometry Rush 3.0 — visual direction study.
//
// THIS IS NOT THE GAME. It is a script that draws pictures of what the game is proposed to look like, with the
// browser's 2D canvas, so that the direction can be judged before anything is built. It reads the moment the
// "current" pictures were taken at (states.js: camera, palette, player, objects in view) and draws the same
// moment as each scene of docs/VISUAL-3.0.md describes it. Nothing here is fast, measured or wired to the engine;
// how it draws says nothing about what the look will cost in the game.
//
//   window.Mockup.draw(canvas, track, { t, k, dx })
//     t   seconds, for what moves by itself (rain, embers, gears)
//     k   0..1, how far through the song the scene is: every scene changes from its first bar to its last
//     dx  cells the camera is moved sideways, to see the layers slide over one another
(() => {
  'use strict';
  const W = 1366, H = 768, TAU = Math.PI * 2;
  const h1 = (n, s = 0) => { const x = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
  const hex = (s) => [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255];
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const css = (c, a = 1) => `rgba(${Math.round(clamp(c[0]) * 255)},${Math.round(clamp(c[1]) * 255)},${Math.round(clamp(c[2]) * 255)},${a})`;
  const noise = (x, s = 0) => { const i = Math.floor(x), f = x - i; return lerp(h1(i, s), h1(i + 1, s), f * f * (3 - 2 * f)); };
  const fbm = (x, s = 0) => noise(x, s) * 0.55 + noise(x * 2.1, s + 7) * 0.28 + noise(x * 4.3, s + 13) * 0.17;
  const WHITE = [1, 1, 1];

  /** One picture being drawn: the canvas, the moment, and the measures every layer shares. */
  class Scene {
    constructor(g, st, o) {
      this.g = g; this.st = st; this.t = o.t ?? 0; this.k = o.k ?? 0.55;
      this.camx = st.cam.x + (o.dx ?? 0); this.camy = st.cam.y; this.sc = st.cam.scale * (W / st.w);
      this.pal = st.pal;
      this.floorY = this.Y(0);
      /** Where the eye is: faces of anything with depth run back towards this point. */
      this.vpx = W / 2; this.vpy = H * 0.4;
    }
    X(wx) { return W / 2 + (wx - this.camx) * this.sc; }
    Y(wy) { return H / 2 - (wy - this.camy) * this.sc; }
    /** How far a layer has slid, in pixels. `p` is how near it is: 0 at the sky, 1 the track, more in front of it. */
    scroll(p) { return this.camx * this.sc * p; }
    /** How far a layer sits below where it would with the camera at rest: the layers part vertically too. */
    drop(p) { return (this.camy - 3) * this.sc * p; }
    /** Calls `fn(x, i)` for every place of a layer that is on screen: `i` is the same for the same place always. */
    each(p, spacing, margin, fn) {
      const s = this.scroll(p);
      for (let i = Math.floor((s - margin) / spacing); i <= Math.ceil((s + W + margin) / spacing); i++) fn(i * spacing - s, i);
    }
    lin(x0, y0, x1, y1, stops) { const gr = this.g.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; }
    rad(x, y, r0, r1, stops) { const gr = this.g.createRadialGradient(x, y, r0, x, y, r1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; }
    fill(style, x = 0, y = 0, w = W, h = H) { this.g.fillStyle = style; this.g.fillRect(x, y, w, h); }
    /** Light added to what is already there. */
    glow(x, y, r, c, a, sy = 1) {
      if (!(r > 0) || !(a > 0)) return;
      const g = this.g; g.save(); g.globalCompositeOperation = 'lighter';
      g.translate(x, y); g.scale(1, sy);
      g.fillStyle = this.rad(0, 0, 0, r, [[0, css(c, a)], [0.4, css(c, a * 0.36)], [1, css(c, 0)]]);
      g.fillRect(-r, -r, 2 * r, 2 * r); g.restore();
    }
    poly(pts, fill, stroke, lw = 1) {
      const g = this.g; g.beginPath();
      for (let i = 0; i < pts.length; i++) i ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1]);
      g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
    }
    line(x0, y0, x1, y1, stroke, lw = 1) { const g = this.g; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
    /** A ridge across the screen: everything from its line down to `bottom` is filled. */
    ridge(p, base, amp, wave, seed, fill, bottom = H, sharp = 0) {
      const s = this.scroll(p), pts = [[-20, bottom]];
      for (let x = -20; x <= W + 20; x += 6) {
        let n = fbm((x + s) / wave, seed);
        if (sharp) n = 1 - Math.abs(2 * n - 1) * sharp - (1 - sharp) * (1 - n);
        pts.push([x, base - amp * n]);
      }
      pts.push([W + 20, bottom]); this.poly(pts, fill);
    }
    /** The point `d` of the way from a point on the track's plane back towards the eye. */
    back(x, y, d) { return [x + (this.vpx - x) * d, y + (this.vpy - y) * d]; }
    /**
     * A solid with depth: its front is the rectangle the game collides with, and the faces the eye can see run
     * back from it. `paint(face, pts)` fills one: 'top', 'under', 'side' or 'front'.
     */
    prism(x0, y0, x1, y1, d, paint) {
      x0 = Math.max(x0, -400); x1 = Math.min(x1, W + 400); y0 = Math.max(y0, -400); y1 = Math.min(y1, H + 400);
      if (x1 <= x0 || y1 <= y0) return;
      const a = this.back(x0, y0, d), b = this.back(x1, y0, d), c = this.back(x1, y1, d), e = this.back(x0, y1, d);
      if (y0 > this.vpy) paint('top', [[x0, y0], [x1, y0], b, a]);
      if (y1 < this.vpy) paint('under', [[x0, y1], [x1, y1], c, e]);
      if (x0 > this.vpx) paint('side', [[x0, y0], [x0, y1], e, a]);
      if (x1 < this.vpx) paint('side', [[x1, y0], [x1, y1], c, b]);
      paint('front', [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    }
    vignette(a = 0.55) {
      this.fill(this.rad(W / 2, H * 0.48, H * 0.35, W * 0.72, [[0, 'rgba(0,0,0,0)'], [1, `rgba(0,0,0,${a})`]]));
    }
  }

  // ───────────────────────── the track itself: the same objects, wherever the scene ─────────────────────────

  const isDeck = (o) => o.k === 0 && (o.st === 1 || o.st === 2);

  /** Everything the player can touch, drawn in the scene's material `M`. What is where is the game's. */
  function drawPlay(S, M) {
    const { g, st, pal } = S;
    const objs = st.objs;
    for (const o of objs) if (isDeck(o)) {
      const x0 = S.X(o.x - o.w / 2), x1 = S.X(o.x + o.w / 2);
      if (x1 < -10 || x0 > W + 10) continue;
      if (o.st === 1) M.deck(S, x0, x1, S.Y(o.y + o.h / 2), 1); else M.deck(S, x0, x1, S.Y(o.y - o.h / 2), -1);
    }
    for (const o of objs) if (o.k === 0 && !isDeck(o)) M.block(S, S.X(o.x - o.w / 2), S.Y(o.y + o.h / 2), S.X(o.x + o.w / 2), S.Y(o.y - o.h / 2));
    const hz = pal.hazard, key = M.key ?? WHITE;
    for (const o of objs) {
      const x = S.X(o.x), y = S.Y(o.y), sc = S.sc;
      if (o.k === 1) {
        // A spike: a blade of the scene's dark material, edged in the colour that only danger wears.
        const hw = 0.44 * sc, hh = (o.h / 2 - 0.03) * sc, up = o.s === 1 ? -1 : 1;
        const tip = [x, y - hh * up], l = [x - hw, y + hh * up], r = [x + hw, y + hh * up];
        S.glow(x, y, sc * 0.9, hz, 0.16);
        const bk = S.back(x, y - hh * up, 0.018);
        S.poly([tip, x > S.vpx ? l : r, x > S.vpx ? S.back(l[0], l[1], 0.018) : S.back(r[0], r[1], 0.018), bk], css(mix(hz, [0, 0, 0], 0.72)));
        S.poly([tip, l, r], S.lin(x - hw, 0, x + hw, 0, [[0, css(mix(M.dark, hz, 0.34))], [0.5, css(mix(M.dark, hz, 0.16))], [1, css(mix(M.dark, hz, 0.05))]]), css(hz), 2.4);
        S.line(tip[0], tip[1], x - hw * 0.15, y + hh * up, css(mix(hz, WHITE, 0.5), 0.5), 1.2);
      } else if (o.k === 2) {
        // A saw: a toothed disc with a hub, turning.
        const R = (o.w / 2) * sc, teeth = 12, rot = S.t * 2.2 + o.x;
        S.glow(x, y, R * 1.9, hz, 0.2);
        const b = S.back(x, y, 0.014);
        g.beginPath(); g.arc(b[0], b[1], R * 0.97, 0, TAU); g.fillStyle = css(mix(hz, [0, 0, 0], 0.75)); g.fill();
        g.beginPath();
        for (let i = 0; i < teeth * 2; i++) {
          const a = rot + (i / (teeth * 2)) * TAU, rr = i % 2 ? R : R * 0.8;
          const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.closePath();
        g.fillStyle = S.rad(x - R * 0.3, y - R * 0.35, R * 0.1, R * 1.1, [[0, css(mix(M.dark, hz, 0.42))], [1, css(mix(M.dark, hz, 0.1))]]);
        g.fill(); g.strokeStyle = css(hz); g.lineWidth = 3; g.stroke();
        g.beginPath(); g.arc(x, y, R * 0.56, 0, TAU); g.strokeStyle = css(hz, 0.35); g.lineWidth = 1.5; g.stroke();
        g.beginPath(); g.arc(x, y, R * 0.56, -2.4, -0.9); g.strokeStyle = css(mix(hz, key, 0.6), 0.7); g.lineWidth = 2; g.stroke();
        g.beginPath(); g.arc(x, y, R * 0.2, 0, TAU); g.fillStyle = css(hz); g.fill();
        S.glow(x, y, R * 0.5, hz, 0.5);
      } else if (o.k === 6 && !o.used) {
        S.glow(x, y, sc * 1.3, WHITE, 0.3);
        g.save(); g.translate(x, y); g.rotate(Math.PI / 4 + Math.sin(S.t * 2) * 0.2);
        const s = sc * 0.32; g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(-s, -s, 2 * s, 2 * s);
        g.strokeStyle = css(pal.accent2); g.lineWidth = 2; g.strokeRect(-s, -s, 2 * s, 2 * s); g.restore();
      }
    }
    drawPlayer(S);
  }

  function drawPlayer(S) {
    const { g, st } = S, p = st.player, x = S.X(p.x), y = S.Y(p.y), sc = S.sc;
    const body = [0.2, 0.93, 1];
    // The trail is not in the captured moment: this is a plausible one.
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      if (p.mode === 2) { g.moveTo(x, y); g.lineTo(x - sc * 1.3, y + sc * 1.3); g.lineTo(x - sc * 2.3, y + sc * 0.3); g.lineTo(x - sc * 4.2, y + sc * 2.2); g.lineTo(x - sc * 5.3, y + sc * 1.1); }
      else if (p.mode === 1) { g.moveTo(x - sc * 0.5, y); g.bezierCurveTo(x - sc * 2, y - sc * 0.1, x - sc * 3.2, y + sc * 0.5, x - sc * 5.4, y + sc * 0.9); }
      else { g.moveTo(x, y); g.quadraticCurveTo(x - sc * 1.2, y - sc * 0.5, x - sc * 2.5, y + sc * 1.2); g.lineTo(x - sc * 5, y + sc * 1.2); }
      const gr = g.createLinearGradient(x, 0, x - sc * 5.4, 0); gr.addColorStop(0, css(body, pass ? 0.9 : 0.25)); gr.addColorStop(1, css(body, 0));
      g.strokeStyle = gr; g.lineWidth = pass ? 3 : 14; g.stroke();
    }
    g.restore();
    S.glow(x, y, sc * 2.6, body, 0.3);
    g.save(); g.translate(x, y);
    if (p.mode === 0) {
      g.rotate((-p.rot * Math.PI) / 180);
      const s = sc * 0.47; g.fillStyle = css(body); g.fillRect(-s, -s, 2 * s, 2 * s);
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2; g.strokeRect(-s, -s, 2 * s, 2 * s);
      g.fillStyle = '#eaffff'; g.fillRect(-s * 0.45, -s * 0.45, s * 0.9, s * 0.9);
    } else if (p.mode === 1) {
      g.rotate(-p.rot); g.scale(1, p.grav);
      S.poly([[-sc * 0.62, sc * 0.3], [sc * 0.72, sc * 0.12], [-sc * 0.5, -sc * 0.3]], css(body), 'rgba(255,255,255,0.85)', 2);
      g.fillStyle = css(body); g.fillRect(-sc * 0.2, -sc * 0.52, sc * 0.42, sc * 0.42); g.fillStyle = '#eaffff'; g.fillRect(-sc * 0.09, -sc * 0.41, sc * 0.2, sc * 0.2);
    } else {
      g.rotate(-p.rot);
      S.poly([[sc * 0.5, 0], [-sc * 0.4, -sc * 0.36], [-sc * 0.2, 0], [-sc * 0.4, sc * 0.36]], 'rgba(10,40,50,0.6)', css(body), 4);
    }
    g.restore();
  }

  /** The words that say what this picture is. */
  function label(S, title) {
    const g = S.g; g.save();
    g.font = '600 13px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'top';
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(14, 14, g.measureText(title).width + 20, 26);
    g.fillStyle = '#fff'; g.fillText(title, 24, 21);
    const note = 'MOCK-UP · drawn by a script, not by the game';
    g.font = '11px ui-monospace, Menlo, Consolas, monospace';
    const w = g.measureText(note).width; g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(W - w - 34, H - 36, w + 20, 22);
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillText(note, W - w - 24, H - 31); g.restore();
  }

  /** Small things in the air: `n` of them, each always the same one, carried by `vx, vy` and wrapped to the screen. */
  function weather(S, n, seed, vx, vy, draw) {
    for (let i = 0; i < n; i++) {
      const depth = 0.35 + h1(i, seed + 2) * 1.25;
      const px = h1(i, seed) * (W + 200) + vx * S.t * depth - S.scroll(depth) * 0.5, py = h1(i, seed + 1) * (H + 200) + vy * S.t * depth;
      draw(((px % (W + 200)) + W + 200) % (W + 200) - 100, ((py % (H + 200)) + H + 200) % (H + 200) - 100, depth, i);
    }
  }

  // ═══════════════════════════════════ GENESIS · FIRST LIGHT ═══════════════════════════════════
  // A still sea before sunrise, and stones that hang over it. The sun is the light: it comes up as the song goes.
  function genesis(S) {
    const { g, k, t } = S, hz = S.floorY - 96 + S.drop(0.05);
    const day = smooth((k - 0.2) / 0.8), sunUp = smooth((k - 0.25) / 0.6);
    const night = hex('#05051a'), dusk = hex('#241a5e'), rose = hex('#b0507e'), peach = hex('#ffb58a'), gold = hex('#fff0cf');
    const sunX = W * 0.67 - S.scroll(0.012) % 40, sunY = hz + 70 - sunUp * 190, sunR = 104;
    // Sky.
    S.fill(S.lin(0, 0, 0, hz, [[0, css(mix(night, hex('#10183f'), day))], [0.45, css(mix(night, dusk, 0.35 + 0.65 * day))],
      [0.8, css(mix(dusk, rose, 0.15 + 0.75 * day))], [1, css(mix(mix(dusk, rose, 0.5), peach, 0.15 + 0.8 * day))]]), 0, 0, W, hz + 1);
    for (let i = 0; i < 150; i++) {
      const y = h1(i, 2) * hz * 0.8, a = (0.25 + 0.6 * h1(i, 3)) * (1 - day * 0.85) * (1 - y / hz);
      g.fillStyle = `rgba(230,235,255,${a})`; g.fillRect(h1(i, 1) * W, y, h1(i, 4) < 0.15 ? 2 : 1, h1(i, 4) < 0.15 ? 2 : 1);
    }
    // The sun, and the air it lights.
    S.glow(sunX, Math.min(sunY, hz), 620, peach, 0.2 + 0.35 * day);
    g.save(); g.beginPath(); g.rect(0, 0, W, hz); g.clip();
    S.glow(sunX, sunY, sunR * 2.6, gold, 0.55 * (0.3 + 0.7 * sunUp));
    g.beginPath(); g.arc(sunX, sunY, sunR, 0, TAU); g.fillStyle = S.lin(0, sunY - sunR, 0, sunY + sunR, [[0, '#fffdf2'], [1, css(mix(gold, peach, 0.6))]]); g.globalAlpha = 0.25 + 0.75 * sunUp; g.fill();
    g.restore();
    // Far shore: low islands lost in the haze.
    const haze = mix(mix(dusk, rose, 0.5), peach, 0.1 + 0.6 * day);
    S.ridge(0.03, hz + 2, 46, 260, 11, css(mix(haze, night, 0.38)), hz + 2);
    S.ridge(0.05, hz + 2, 26, 120, 12, css(mix(haze, night, 0.6)), hz + 2);
    // The sea: the sky upside down, darker, and the sun's road across it.
    S.fill(S.lin(0, hz, 0, H, [[0, css(mix(haze, night, 0.25))], [0.25, css(mix(mix(dusk, rose, 0.3 + 0.3 * day), night, 0.45))], [1, css(mix(night, dusk, 0.15))]]), 0, hz, W, H - hz);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 70; i++) {
      const f = i / 70, y = hz + 3 + f * f * (H - hz), w = (20 + 250 * f) * (0.4 + 0.6 * h1(i, 5)) * (0.5 + 0.5 * sunUp);
      const x = sunX + (h1(i, 6) - 0.5) * (30 + 160 * f) + Math.sin(t * 1.3 + i) * 6;
      g.fillStyle = css(mix(gold, peach, f), (0.5 - 0.38 * f) * (0.25 + 0.75 * sunUp)); g.fillRect(x - w / 2, y, w, 1.5 + 2.5 * f);
    }
    g.restore();
    S.fill(S.lin(0, hz - 26, 0, hz + 30, [[0, css(peach, 0)], [0.5, css(mix(peach, WHITE, 0.4), 0.22 + 0.2 * day)], [1, css(peach, 0)]]), 0, hz - 26, W, 56);
    // The standing stones: two rows, the nearer ones darker, each catching the sun down the side that faces it.
    const stone = (x, top, w, depth, i) => {
      const foot = hz + 14 + depth * 70 + S.drop(depth), body = mix(mix(night, dusk, 0.5), haze, 0.62 - depth * 1.3);
      const cut = w * 0.3, lit = x + w / 2 < sunX ? 1 : -1;
      const hover = Math.sin(t * 0.6 + i) * 3;
      g.save(); g.globalAlpha = 0.28; // its picture in the water
      S.poly([[x, foot + 18], [x + w, foot + 18], [x + w, foot + 18 + (foot - top) * 0.5], [x, foot + 18 + (foot - top) * 0.5]], S.lin(0, foot + 18, 0, foot + 18 + (foot - top) * 0.5, [[0, css(mix(body, night, 0.4))], [1, css(night, 0)]]));
      g.restore();
      S.poly([[x, foot + hover], [x, top + cut + hover], [x + cut, top + hover], [x + w, top + hover], [x + w, foot + hover]], S.lin(0, top, 0, foot, [[0, css(mix(body, haze, 0.1))], [1, css(mix(body, night, 0.35))]]));
      const ex = lit > 0 ? x + w : x;
      S.line(ex, top + hover + (lit > 0 ? 0 : cut), ex, foot + hover, css(mix(peach, gold, 0.5), 0.35 + 0.5 * sunUp), 2);
      if (h1(i, 9) < 0.5) { // a piece that has not come down yet
        const yy = top - 26 - 20 * h1(i, 10) + Math.sin(t * 0.8 + i * 2) * 5;
        S.poly([[x + w * 0.15, yy], [x + w * 0.85, yy], [x + w * 0.85, yy + 14], [x + w * 0.15, yy + 14]], css(mix(body, haze, 0.1)));
        S.line(lit > 0 ? x + w * 0.85 : x + w * 0.15, yy, lit > 0 ? x + w * 0.85 : x + w * 0.15, yy + 14, css(gold, 0.3 + 0.5 * sunUp), 2);
      }
      if (h1(i, 11) < 0.4) { g.fillStyle = css(S.pal.accent, 0.5); g.fillRect(x + w * 0.42, top + (foot - top) * 0.3, w * 0.16, (foot - top) * 0.22); S.glow(x + w / 2, top + (foot - top) * 0.4, 40, S.pal.accent, 0.2); }
    };
    S.each(0.1, 150, 80, (x, i) => { if (h1(i, 20) < 0.7) stone(x + h1(i, 21) * 60, hz - 60 - h1(i, 22) * 150, 22 + h1(i, 23) * 22, 0.1, i); });
    S.each(0.22, 330, 120, (x, i) => { if (h1(i, 30) < 0.75) stone(x + h1(i, 31) * 120, hz - 150 - h1(i, 32) * 250, 46 + h1(i, 33) * 40, 0.22, i + 50); });
    // Mist lying on the water between the stones and the track.
    for (let i = 0; i < 4; i++) {
      const y = hz + 20 + i * 34;
      S.fill(S.lin(0, y - 22, 0, y + 22, [[0, css(peach, 0)], [0.5, css(mix(haze, WHITE, 0.3), 0.1)], [1, css(peach, 0)]]), 0, y - 22, W, 44);
    }
    // The track: slabs of glass that hang over the water, lit along the top, each with its picture underneath.
    const glass = S.pal.accent;
    const M = {
      dark: hex('#0b1030'), key: gold,
      deck(S, x0, x1, y, dir) {
        const th = S.sc * 0.62 * dir;
        const a = Math.min(y, y + th), b = Math.max(y, y + th);
        // the slab's picture in the water, and the light it lets down
        g.save(); g.globalCompositeOperation = 'lighter';
        const wy = Math.max(b + 26, hz + 40);
        for (let i = 0; i < 22; i++) { const yy = wy + i * 6 + (i * i) * 0.12, in_ = 6 + i * 1.5 + Math.sin(t * 1.4 + i) * 4; g.fillStyle = css(glass, 0.13 * (1 - i / 22)); g.fillRect(Math.max(x0, -50) + in_, yy, Math.min(x1, W + 50) - Math.max(x0, -50) - 2 * in_, 3); }
        g.restore();
        S.prism(x0, a, x1, b, 0.05, (face, pts) => {
          if (face === 'top') S.poly(pts, css(mix(glass, gold, 0.45), 0.85));
          else if (face === 'side') S.poly(pts, css(mix(glass, night, 0.55), 0.8));
          else if (face === 'under') S.poly(pts, css(mix(glass, night, 0.75), 0.8));
          else S.poly(pts, S.lin(0, a, 0, b, [[0, css(mix(glass, WHITE, 0.25), 0.62)], [0.18, css(mix(glass, dusk, 0.45), 0.5)], [1, css(mix(dusk, night, 0.4), 0.72)]]));
        });
        const l = Math.max(x0, -20), r = Math.min(x1, W + 20);
        for (let x = Math.ceil(l / S.sc) * S.sc; x < r; x += S.sc) S.line(x + 0.5, a + 5, x + 0.5, b - 4, css(glass, 0.12), 1);
        S.line(l, dir > 0 ? a : b, r, dir > 0 ? a : b, css(mix(glass, WHITE, 0.65)), 3);
        S.glow((l + r) / 2, dir > 0 ? a : b, Math.min(260, (r - l) * 0.8), glass, 0.16, 0.22);
      },
      block(S, x0, y0, x1, y1) {
        S.prism(x0, y0, x1, y1, 0.05, (face, pts) => {
          if (face === 'top') S.poly(pts, css(mix(glass, gold, 0.45), 0.85));
          else if (face === 'front') { S.poly(pts, S.lin(0, y0, 0, y1, [[0, css(mix(glass, WHITE, 0.2), 0.6)], [0.3, css(mix(glass, dusk, 0.5), 0.5)], [1, css(mix(dusk, night, 0.4), 0.7)]]), css(mix(glass, WHITE, 0.5)), 2); }
          else S.poly(pts, css(mix(glass, night, 0.6), 0.8));
        });
      },
    };
    drawPlay(S, M);
    // Motes of light going up; a few near the eye, large and soft.
    weather(S, 46, 40, -6, -16, (x, y, d, i) => { const a = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.5 + i)); S.glow(x, y, 5 + d * 7, mix(S.pal.accent2, gold, 0.4), a * 0.8); g.fillStyle = `rgba(255,245,230,${a})`; g.fillRect(x - 1, y - 1, 2, 2); });
    weather(S, 7, 41, -20, -30, (x, y, d) => { S.glow(x, y, 46 + d * 30, mix(S.pal.accent2, peach, 0.5), 0.07); });
    // The sun over everything: the light that gets into the eye.
    S.glow(sunX, Math.min(sunY, hz), 900, peach, 0.1 * (0.3 + 0.7 * sunUp));
    S.vignette(0.5);
  }

  // ═══════════════════════════════════ VELOCITY · NIGHT LINE ═══════════════════════════════════
  // A raised line through a city in the rain. The city is the light, and how fast it goes by is the point.
  function velocity(S) {
    const { g, k, t } = S, hz = S.floorY - 40 + S.drop(0.05);
    const ink = hex('#02030b'), deep = hex('#081638'), glowc = hex('#1c4f8f'), mint = S.pal.accent2[1] > 0.8 ? S.pal.accent2 : hex('#00ffc6'), blue = S.pal.accent, sodium = hex('#ffb070');
    const wet = 0.4 + 0.6 * smooth(k * 1.4);
    S.fill(S.lin(0, 0, 0, H, [[0, css(ink)], [0.42, css(deep)], [0.72, css(mix(deep, glowc, 0.75))], [1, css(mix(glowc, ink, 0.55))]]));
    // Cloud lit from underneath by the city.
    for (let i = 0; i < 9; i++) {
      const x = (h1(i, 1) * (W + 600) - S.scroll(0.015)) % (W + 600); const xx = ((x + W + 600) % (W + 600)) - 300, y = 40 + h1(i, 2) * 230;
      g.save(); g.translate(xx, y); g.scale(1, 0.22); g.fillStyle = S.rad(0, 0, 0, 330, [[0, css(mix(glowc, sodium, 0.18), 0.2)], [1, css(glowc, 0)]]); g.fillRect(-330, -330, 660, 660); g.restore();
    }
    // Far towers: small, many, their windows only dots, a lamp on the tall ones.
    const tower = (x, top, w, foot, depth, i, lit) => {
      const col = mix(mix(deep, glowc, 0.62 - depth * 1.6), ink, depth * 1.2);
      g.fillStyle = S.lin(0, top, 0, foot, [[0, css(col)], [1, css(mix(col, glowc, 0.35))]]); g.fillRect(x, top, w, foot - top);
      const cw = depth < 0.1 ? 4 : 7, ch = depth < 0.1 ? 6 : 11;
      for (let cx = x + 3; cx < x + w - cw; cx += cw + 2) for (let cy = top + 6; cy < foot - 4; cy += ch + 3) {
        const r = h1(cx * 0.37 + i * 3.1, cy * 0.11);
        if (r < lit) { g.fillStyle = css(r < lit * 0.25 ? sodium : mix(blue, WHITE, 0.3), depth < 0.1 ? 0.5 : 0.7); g.fillRect(cx, cy, cw - 1, ch - 3); }
      }
      g.fillStyle = css(mix(col, blue, 0.4)); g.fillRect(x, top, 1.5, foot - top);
    };
    S.each(0.05, 34, 60, (x, i) => { const top = hz - 60 - h1(i, 3) * 190 * (0.4 + 0.6 * fbm(i / 6, 4)); tower(x, top, 20 + h1(i, 5) * 22, hz + 40, 0.05, i, 0.22);
      if (h1(i, 6) < 0.2) { const on = Math.sin(t * 3 + i) > 0; if (on) S.glow(x + 8, top - 4, 14, hex('#ff3b4e'), 0.8); g.fillStyle = on ? '#ff5a6a' : '#5a1820'; g.fillRect(x + 7, top - 5, 2, 5); } });
    S.fill(S.lin(0, hz - 220, 0, hz + 60, [[0, css(glowc, 0)], [1, css(glowc, 0.42)]]), 0, hz - 220, W, 280);
    // Nearer towers: lit floors, a sign down the side of some.
    S.each(0.13, 118, 140, (x, i) => {
      if (h1(i, 7) < 0.25) return;
      const w = 54 + h1(i, 8) * 58, top = hz - 190 - h1(i, 9) * 330;
      tower(x, top, w, H, 0.13, i + 100, 0.3);
      if (h1(i, 10) < 0.45) { const c = h1(i, 11) < 0.5 ? mint : hex('#ff4fd8'); g.fillStyle = css(c, 0.85); g.fillRect(x + w - 9, top + 30, 4, 90 + h1(i, 12) * 120); S.glow(x + w - 7, top + 90, 70, c, 0.22); }
      g.fillStyle = css(blue, 0.5); g.fillRect(x, top, w, 2);
    });
    // The other line, further off and lower: its traffic is streaks of light going the other way.
    const ly = hz + 18 + S.drop(0.3);
    S.fill(css(mix(ink, deep, 0.5)), 0, ly, W, 9); S.fill(css(blue, 0.35), 0, ly, W, 1.5);
    S.each(0.3, 210, 30, (x) => { g.fillStyle = css(mix(ink, deep, 0.4)); g.fillRect(x, ly + 9, 12, H - ly); });
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 16; i++) {
      const x = ((h1(i, 13) * (W + 400) - t * (260 + 200 * h1(i, 14)) - S.scroll(0.3)) % (W + 400) + W + 400) % (W + 400) - 200, w = 50 + 80 * h1(i, 15);
      g.fillStyle = S.lin(x, 0, x + w, 0, [[0, css(i % 3 ? WHITE : hex('#ff4040'), 0.75)], [1, 'rgba(255,255,255,0)']]); g.fillRect(x, ly - 4, w, 2.5);
    }
    g.restore();
    S.fill(S.lin(0, hz - 60, 0, H, [[0, css(deep, 0)], [0.35, css(mix(deep, glowc, 0.5), 0.5)], [1, css(ink, 0.82)]]), 0, hz - 60, W, H - hz + 60);
    // Rain behind the track.
    const rain = (n, seed, a, len) => { g.save(); g.lineCap = 'round'; weather(S, n, seed, -520, 900, (x, y, d) => { S.line(x, y, x - len * d * 0.5, y + len * d, `rgba(190,215,255,${a * (0.5 + 0.5 * d)})`, 0.8 + d * 0.6); }); g.restore(); };
    rain(Math.round(150 * wet), 50, 0.22, 34);
    // The gantries of the line, one a bar: masts and a beam, signal lamps on the beam.
    S.each(0.62, S.sc * 0.62 * 16, 120, (x, i) => {
      const top = S.floorY - S.sc * 6.9 + S.drop(0.62), col = css(mix(ink, deep, 0.75));
      g.fillStyle = col; g.fillRect(x, top, 11, H - top); g.fillRect(x - 70, top, 150, 8); g.fillRect(x - 70, top + 20, 150, 3);
      for (let j = -3; j < 4; j++) S.line(x - 70 + (j + 3) * 21.4, top + 8, x - 70 + (j + 4) * 21.4, top + 20, col, 2);
      g.fillStyle = css(mix(blue, WHITE, 0.2), 0.7); g.fillRect(x, top, 1.5, H - top);
      const c = i % 2 ? mint : sodium; g.fillStyle = css(c); g.fillRect(x - 52, top + 24, 8, 5); g.fillRect(x + 56, top + 24, 8, 5);
      S.glow(x - 48, top + 26, 60, c, 0.5); S.glow(x + 60, top + 26, 60, c, 0.5);
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = S.lin(0, top + 26, 0, top + 300, [[0, css(c, 0.1)], [1, css(c, 0)]]);
      S.poly([[x - 52, top + 28], [x - 44, top + 28], [x + 10, top + 300], [x - 130, top + 300]], g.fillStyle); g.restore();
    });
    // The track: a steel deck with a strip of light, wet on top, carried on a truss; the city is a long way down.
    const M = {
      dark: hex('#0a1020'), key: mix(blue, WHITE, 0.5),
      deck(S, x0, x1, y, dir) {
        const th = S.sc * 0.5 * dir, a = Math.min(y, y + th), b = Math.max(y, y + th), l = Math.max(x0, -20), r = Math.min(x1, W + 20);
        if (dir > 0) { // what carries it
          g.strokeStyle = css(mix(ink, deep, 0.9)); g.lineWidth = 3;
          const s = S.sc * 1.25; for (let x = Math.max(x0, Math.floor(l / s) * s); x + 4 < x1 && x < W + 40; x += s) {
            const xe = Math.min(x + s, x1); g.beginPath(); g.moveTo(x, b); g.lineTo(xe, b + s * 0.8); g.moveTo(xe, b); g.lineTo(x, b + s * 0.8); g.stroke(); }
          g.fillStyle = css(mix(ink, deep, 0.9)); g.fillRect(l, b + S.sc, r - l, 5);
          for (const px of [x0 + 6, x1 - 20]) if (px > -30 && px < W + 30) { g.fillStyle = S.lin(0, b, 0, H, [[0, css(mix(ink, deep, 0.95))], [1, css(ink)]]); g.fillRect(px, b, 14, H - b); g.fillStyle = css(blue, 0.3); g.fillRect(px, b, 1.5, H - b); }
        }
        S.prism(x0, a, x1, b, 0.045, (face, pts) => {
          if (face === 'top') S.poly(pts, S.lin(0, pts[2][1], 0, pts[0][1], [[0, css(mix(deep, blue, 0.3))], [1, css(mix(deep, blue, 0.75))]]));
          else if (face === 'front') S.poly(pts, S.lin(0, a, 0, b, [[0, '#1b2740'], [0.5, '#0f182b'], [1, '#080d1a']]));
          else S.poly(pts, '#070b16');
        });
        for (let x = Math.ceil(l / (S.sc * 2)) * S.sc * 2; x < r; x += S.sc * 2) S.line(x, a + 3, x, b - 2, 'rgba(120,160,220,0.22)', 1);
        const ey = dir > 0 ? a : b;
        S.line(l, ey, r, ey, css(mix(blue, WHITE, 0.6)), 3); S.line(l, ey + dir * 9, r, ey + dir * 9, css(blue, 0.55), 1.5);
        S.glow((l + r) / 2, ey, Math.min(280, (r - l) * 0.8), blue, 0.22, 0.22);
        // wet: what stands above it shows in it, drawn down the front
        g.save(); g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 14; i++) { const x = l + h1(i + Math.floor(x0), 60) * (r - l); g.fillStyle = S.lin(0, ey, 0, ey + dir * 18, [[0, css(mix(blue, WHITE, 0.5), 0.35 * wet)], [1, css(blue, 0)]]); g.fillRect(x, Math.min(ey, ey + dir * 18), 2 + h1(i, 61) * 5, 18); }
        // splashes
        for (let i = 0; i < 10 && dir > 0; i++) { const x = l + h1(i + Math.floor(x0) + Math.floor(t * 9), 62) * (r - l); S.line(x - 3, ey - 1, x - 5, ey - 6, `rgba(210,230,255,${0.5 * wet})`, 1); S.line(x + 3, ey - 1, x + 5, ey - 6, `rgba(210,230,255,${0.5 * wet})`, 1); }
        g.restore();
      },
      block(S, x0, y0, x1, y1) {
        S.prism(x0, y0, x1, y1, 0.045, (face, pts) => {
          if (face === 'top') S.poly(pts, css(mix(deep, blue, 0.7)));
          else if (face === 'front') { S.poly(pts, S.lin(0, y0, 0, y1, [[0, '#1b2740'], [1, '#080d1a']]), css(mix(blue, WHITE, 0.4)), 2); }
          else S.poly(pts, '#070b16');
        });
      },
    };
    drawPlay(S, M);
    rain(Math.round(110 * wet), 51, 0.4, 60);
    // In front of everything, out of the way of play: the wire the line hangs from, and a mast going by, out of focus.
    g.save(); g.filter = 'blur(3px)'; g.strokeStyle = 'rgba(2,4,10,0.92)'; g.lineWidth = 7; g.beginPath();
    const s18 = S.scroll(1.8); for (let x = -40; x <= W + 40; x += 20) { const u = ((x + s18) % 900) / 900; g.lineTo(x, 8 + 46 * 4 * u * (1 - u)); } g.stroke();
    g.filter = 'blur(6px)'; S.each(1.8, 2600, 200, (x) => { g.fillStyle = 'rgba(2,4,10,0.9)'; g.fillRect(x, H - 86, 90, 90); g.fillRect(x - 160, H - 30, 420, 30); });
    g.restore();
    S.vignette(0.6);
  }

  // ═══════════════════════════════════ OVERDRIVE · THE FOUNDRY ═══════════════════════════════════
  // A furnace hall. The light comes from underneath, from the metal running below the walkway.
  function overdrive(S) {
    const { g, k, t } = S;
    const heat = 0.25 + 0.75 * smooth((k - 0.15) / 0.5);
    const soot = hex('#080403'), rust = hex('#2c0f08'), ember = hex('#ff6a1a'), melt = hex('#ffd27a'), red = hex('#c2260f'), amber = S.pal.accent;
    const my = Math.max(S.floorY + S.sc * 1.5, H - 96) + S.drop(0.3); // top of the metal
    S.fill(S.lin(0, 0, 0, H, [[0, css(soot)], [0.5, css(mix(soot, rust, 0.55))], [0.82, css(mix(rust, red, 0.3 + 0.3 * heat))], [1, css(mix(red, ember, heat))]]));
    // Far furnaces: stacks and their mouths, deep in the smoke.
    S.each(0.05, 300, 220, (x, i) => {
      const w = 130 + h1(i, 1) * 90, top = 150 + h1(i, 2) * 170 + S.drop(0.05), col = css(mix(mix(soot, rust, 0.85), red, 0.18 * heat));
      S.poly([[x, H], [x + w * 0.12, top + 70], [x + w * 0.3, top], [x + w * 0.7, top], [x + w * 0.88, top + 70], [x + w, H]], col);
      g.fillStyle = col; g.fillRect(x + w * 0.42, top - 130, w * 0.16, 132);
      const mx = x + w * 0.5, myy = top + 150;
      g.fillStyle = css(mix(ember, melt, 0.4), 0.45 + 0.5 * heat); g.fillRect(mx - 20, myy, 40, 28); S.glow(mx, myy + 14, 150, ember, 0.42 * heat);
    });
    S.fill(S.lin(0, 0, 0, H, [[0, css(soot, 0.5)], [0.6, css(mix(rust, red, 0.4), 0.42)], [1, css(ember, 0.12 * heat)]]));
    // Smoke going up.
    for (let i = 0; i < 12; i++) {
      const x = ((h1(i, 3) * (W + 500) - S.scroll(0.1)) % (W + 500) + W + 500) % (W + 500) - 250, y = ((h1(i, 4) * 600 - t * 14) % 600 + 600) % 600 - 80, r = 120 + h1(i, 5) * 150;
      g.fillStyle = S.rad(x, y, 0, r, [[0, 'rgba(6,3,2,0.5)'], [1, 'rgba(6,3,2,0)']]); g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    // The machines: wheels that turn a tooth a beat, lit from underneath; rods; pipes.
    const gear = (g, x, y, R, teeth, rot) => {
      g.save(); g.translate(x, y);
      g.beginPath();
      for (let i = 0; i < teeth * 4; i++) { const a = rot + (i / (teeth * 4)) * TAU, rr = (i % 4 < 2) ? R : R * 0.88; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.closePath(); g.fillStyle = S.lin(0, -R, 0, R, [[0, css(mix(soot, rust, 0.3))], [0.7, css(mix(soot, rust, 0.75))], [1, css(mix(rust, red, 0.45 * heat))]]); g.fill();
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 5; i++) { const a = rot + (i / 5) * TAU; g.beginPath(); g.arc(Math.cos(a) * R * 0.52, Math.sin(a) * R * 0.52, R * 0.17, 0, TAU); g.fill(); }
      g.globalCompositeOperation = 'source-over';
      g.beginPath(); g.arc(0, 0, R * 0.2, 0, TAU); g.fillStyle = css(soot); g.fill();
      g.beginPath(); g.arc(0, 0, R * 0.9, 0.35, Math.PI - 0.35); g.strokeStyle = css(mix(ember, melt, 0.3), 0.5 * heat); g.lineWidth = 3; g.stroke();
      g.restore();
    };
    // (On a sheet of their own, so that the holes in the wheels show what is behind them.)
    const sheet = document.createElement('canvas'); sheet.width = W; sheet.height = H; const sg = sheet.getContext('2d');
    S.each(0.16, 640, 420, (x, i) => {
      const R = 150 + h1(i, 6) * 90, y = 210 + h1(i, 7) * 160 + S.drop(0.16), turn = t * 0.25 * (i % 2 ? 1 : -1);
      gear(sg, x, y, R, 18, turn + i); gear(sg, x + R * 1.72, y + R * 0.52, R * 0.78, 14, -turn * 1.29 + i + 0.2);
    });
    g.drawImage(sheet, 0, 0);
    S.each(0.16, 400, 60, (x, i) => { // rods that come down on the beat, and the pipe they hang from
      const top = 60 + S.drop(0.16), len = 150 + h1(i, 8) * 90 + Math.abs(Math.sin(t * 2.4 + i)) * 60;
      g.fillStyle = css(mix(soot, rust, 0.7)); g.fillRect(x + 12, top, 16, len); g.fillRect(x, top + len, 40, 34);
      g.fillStyle = css(mix(ember, melt, 0.3), 0.55 * heat); g.fillRect(x, top + len + 31, 40, 3);
    });
    g.fillStyle = css(mix(soot, rust, 0.75)); g.fillRect(0, 44 + S.drop(0.16), W, 22); g.fillStyle = css(mix(rust, ember, 0.4 * heat)); g.fillRect(0, 64 + S.drop(0.16), W, 2.5);
    S.fill(S.lin(0, 0, 0, H, [[0, css(soot, 0.55)], [0.55, css(mix(soot, rust, 0.6), 0.35)], [1, css(mix(red, ember, 0.5), 0.3 * heat)]]));
    // The columns of the hall, just behind the walkway: riveted, glowing up their length from the metal below.
    S.each(0.55, S.sc * 0.55 * 12, 80, (x) => {
      g.fillStyle = S.lin(0, 0, 0, H, [[0, css(mix(soot, rust, 0.4))], [0.6, css(mix(rust, red, 0.25 * heat))], [1, css(mix(red, ember, 0.7 * heat))]]); g.fillRect(x, 0, 34, H);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 8, 0, 18, H);
      for (let y = 20; y < H; y += 46) { g.fillStyle = css(mix(rust, melt, 0.25 + 0.3 * heat * (y / H))); g.fillRect(x + 3, y, 3, 3); g.fillRect(x + 28, y, 3, 3); }
    });
    // The metal: a river of light, crusted where it has cooled.
    g.save(); g.beginPath(); g.rect(0, my - 8, W, H - my + 8); g.clip();
    S.fill(S.lin(0, my, 0, H, [[0, css(mix(ember, melt, 0.75 * heat))], [0.4, css(mix(red, ember, heat))], [1, css(mix(rust, red, heat))]]), 0, my, W, H - my);
    const s3 = S.scroll(0.9) + t * 40;
    for (let i = 0; i < 46; i++) {
      const y = my + 6 + h1(i, 9) * (H - my), w = 90 + h1(i, 10) * 220, x = ((h1(i, 11) * (W + 600) - s3 * (0.6 + 0.6 * h1(i, 12))) % (W + 600) + W + 600) % (W + 600) - 300;
      g.fillStyle = h1(i, 13) < 0.45 ? 'rgba(30,8,4,0.55)' : css(mix(melt, WHITE, 0.4), 0.5 * heat); g.beginPath(); g.ellipse(x, y, w / 2, 3 + h1(i, 14) * 5, 0, 0, TAU); g.fill();
    }
    g.restore();
    S.glow(W / 2, my + 30, W * 0.75, ember, 0.34 * heat, 0.42);
    // The track: iron plate on girders. Its undersides and the faces that look down are lit; its tops are dark.
    const iron = hex('#1a100d');
    const rivets = (x0, y0, x1, y1) => { for (let x = Math.max(x0, -20) + 7; x < Math.min(x1, W + 20) - 4; x += S.sc * 0.5) { g.fillStyle = 'rgba(255,190,120,0.34)'; g.fillRect(x, y0 + 5, 3, 3); g.fillRect(x, y1 - 8, 3, 3); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x + 1, y0 + 7, 3, 2); } };
    const face = (pts, kind, y0, y1) => {
      if (kind === 'under') S.poly(pts, css(mix(ember, melt, 0.35), 0.35 + 0.65 * heat));
      else if (kind === 'top') S.poly(pts, '#0c0706');
      else if (kind === 'side') S.poly(pts, S.lin(0, y0, 0, y1, [[0, '#0d0807'], [1, css(mix(iron, ember, 0.5 * heat))]]));
      else S.poly(pts, S.lin(0, y0, 0, y1, [[0, '#241714'], [0.55, css(iron)], [1, css(mix(iron, ember, 0.55 * heat))]]));
    };
    const M = {
      dark: hex('#140b09'), key: melt,
      deck(S, x0, x1, y, dir) {
        const th = S.sc * 0.5 * dir, a = Math.min(y, y + th), b = Math.max(y, y + th), l = Math.max(x0, -20), r = Math.min(x1, W + 20);
        if (dir > 0) for (let x = Math.ceil((l + s3 * 0) / (S.sc * 3)) * S.sc * 3; x < r; x += S.sc * 3) { // girders down into the metal
          g.fillStyle = S.lin(0, b, 0, H, [[0, '#0e0806'], [1, css(mix(iron, ember, 0.8 * heat))]]); g.fillRect(x, b, 16, H - b); g.fillStyle = css(melt, 0.25 * heat); g.fillRect(x, b, 2, H - b);
        } else { g.fillStyle = '#0a0605'; g.fillRect(l, 0, r - l, a); }
        S.prism(x0, a, x1, b, 0.045, (f, pts) => face(pts, f, a, b));
        rivets(x0, a, x1, b);
        const ey = dir > 0 ? a : b; S.line(l, ey, r, ey, css(mix(amber, WHITE, 0.45)), 3);
        S.glow((l + r) / 2, ey, Math.min(300, (r - l) * 0.8), amber, 0.18, 0.2);
        if (dir < 0) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = S.lin(0, a - 40, 0, b, [[0, css(ember, 0)], [1, css(ember, 0.3 * heat)]]); g.fillRect(l, a - 40, r - l, b - a + 40); g.restore(); }
      },
      block(S, x0, y0, x1, y1) {
        S.prism(x0, y0, x1, y1, 0.045, (f, pts) => face(pts, f, y0, y1));
        rivets(x0, y0, x1, y1);
        for (let y = y0 + S.sc; y < y1 - 4; y += S.sc) S.line(x0 + 2, y, x1 - 2, y, 'rgba(0,0,0,0.55)', 2);
        g.strokeStyle = css(mix(amber, WHITE, 0.3), 0.9); g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
        g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = S.lin(0, y1 - 60, 0, y1, [[0, css(ember, 0)], [1, css(ember, 0.42 * heat)]]); g.fillRect(x0, Math.max(y0, y1 - 60), x1 - x0, Math.min(60, y1 - y0)); g.restore();
      },
    };
    drawPlay(S, M);
    // Sparks going up through everything; the nearest are soft and big.
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    weather(S, Math.round(90 * (0.3 + 0.7 * heat)), 20, -60, -150, (x, y, d, i) => {
      const wob = Math.sin(t * 2 + i) * 14, a = (0.3 + 0.7 * h1(i, 21)) * clamp(y / H + 0.2), c = mix(ember, melt, h1(i, 22));
      if (h1(i, 24) < 0.3) S.line(x + wob, y, x + wob + 4 * d, y + 7 * d, css(c, a), 1 + d * 0.6); else { g.fillStyle = css(c, a); g.fillRect(x + wob, y, 1.5 + d, 1.5 + d); }
      if (d > 1.2) S.glow(x + wob, y, 9 * d, ember, 0.3 * a);
    });
    g.restore();
    weather(S, 6, 23, -90, -200, (x, y, d) => S.glow(x, y, 30 + 22 * d, ember, 0.16));
    // In front, below the walkway only: pipework and a valve wheel going by, dark against the metal.
    g.save(); g.filter = 'blur(4px)';
    S.each(1.7, 1500, 400, (x) => { g.fillStyle = 'rgba(5,2,1,0.94)'; g.fillRect(x - 300, H - 44, 700, 60); g.fillRect(x + 66, H - 66, 22, 40); g.beginPath(); g.arc(x + 77, H - 66, 30, 0, TAU); g.lineWidth = 9; g.strokeStyle = 'rgba(5,2,1,0.94)'; g.stroke(); g.fillRect(x + 47, H - 69, 60, 6); });
    g.restore();
    S.vignette(0.62);
  }

  // ═══════════════════════════════════ QUANTUM · THE LATTICE ═══════════════════════════════════
  // No ground and no sky: the inside of a crystal, with one bright point at its heart. Nothing glides here; it steps.
  function quantum(S) {
    const { g, k, t } = S;
    const order = 1 - smooth((k - 0.3) / 0.5) * 0.75; // the lattice is whole at first and comes apart
    const voidc = hex('#05020c'), deep = hex('#2a0b4e'), vio = hex('#7a3cff'), pink = S.pal.accent, cy = hex('#52e6ff'), mag = hex('#ff3fd0');
    const cx = W * 0.63 - (S.scroll(0.02) % 30), cyy = H * 0.4 + S.drop(0.02);
    S.fill(S.rad(cx, cyy, 0, W * 0.8, [[0, css(mix(deep, vio, 0.3))], [0.3, css(mix(deep, voidc, 0.25))], [1, css(voidc)]]));
    // The lattice: lines to the heart and squares round it, like looking down a shaft of them.
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU + 0.03; S.line(cx + Math.cos(a) * 40, cyy + Math.sin(a) * 40, cx + Math.cos(a) * 1500, cyy + Math.sin(a) * 1500, css(vio, i % 4 ? 0.07 : 0.16), 1); }
    const step = Math.floor(t * 2.53) ; void step;
    for (let i = 0; i < 12; i++) {
      const r = 46 * Math.pow(1.42, i + ((S.scroll(0.04) / 300) % 1)), a = 0.05 + 0.16 * order * (i % 3 === 0 ? 1 : 0.5);
      g.strokeStyle = css(mix(vio, pink, 0.3), a); g.lineWidth = 1 + i * 0.12; g.strokeRect(cx - r, cyy - r * 0.62, 2 * r, 2 * r * 0.62);
      for (let j = 0; j < 4; j++) { const px = cx + (j % 2 ? r : -r), py = cyy + (j < 2 ? r : -r) * 0.62; g.fillStyle = css(mix(pink, WHITE, 0.5), a * 2.4); g.fillRect(px - 2, py - 2, 4, 4); }
    }
    g.restore();
    // The heart: a point of white light with a cross of rays and a ring split into its colours.
    S.glow(cx, cyy, 520, mix(vio, pink, 0.4), 0.26); S.glow(cx, cyy, 46, WHITE, 0.85);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const [dx, dy] of [[1, 0], [0, 1]]) { g.fillStyle = S.lin(cx - dx * 230, cyy - dy * 150, cx + dx * 230, cyy + dy * 150, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(cx - (dx ? 230 : 1), cyy - (dy ? 150 : 1), dx ? 460 : 2, dy ? 300 : 2); }
    [[cy, 96], [WHITE, 99], [mag, 102]].forEach(([c, r]) => { g.beginPath(); g.arc(cx, cyy, r, 0, TAU); g.strokeStyle = css(c, 0.22); g.lineWidth = 2; g.stroke(); });
    g.restore();
    // Far crystals: six-sided columns hanging at their own angles, each face its own shade, edges split in colour.
    const prism = (x, y, len, wd, ang, depth, alpha) => {
      g.save(); g.translate(x, y); g.rotate(ang);
      const toLight = Math.atan2(cyy - y, cx - x) - ang, sh = (o) => 0.5 + 0.5 * Math.cos(toLight - o);
      const body = mix(mix(deep, vio, 0.55), voidc, 0.35 - depth), f = [[-wd, -wd * 0.34, -Math.PI / 2 - 0.6], [-wd * 0.34, wd * 0.34, -Math.PI / 2], [wd * 0.34, wd, -Math.PI / 2 + 0.6]];
      for (const [a, b, o] of f) {
        S.poly([[a, -len / 2 + Math.abs(a) * 0.5], [b, -len / 2 + Math.abs(b) * 0.5], [b, len / 2 - Math.abs(b) * 0.5], [a, len / 2 - Math.abs(a) * 0.5]], css(mix(body, mix(pink, WHITE, 0.4), sh(o) * 0.55), alpha));
      }
      S.poly([[-wd, -len / 2 + wd * 0.5], [0, -len / 2 - wd * 0.1], [wd, -len / 2 + wd * 0.5]], css(mix(body, WHITE, 0.3), alpha));
      S.poly([[-wd, len / 2 - wd * 0.5], [0, len / 2 + wd * 0.1], [wd, len / 2 - wd * 0.5]], css(mix(body, voidc, 0.3), alpha));
      g.globalCompositeOperation = 'lighter';
      S.line(-wd - 1.5, -len / 2 + wd * 0.5, -wd - 1.5, len / 2 - wd * 0.5, css(cy, 0.55 * alpha), 1.5); S.line(wd + 1.5, -len / 2 + wd * 0.5, wd + 1.5, len / 2 - wd * 0.5, css(mag, 0.55 * alpha), 1.5);
      S.line(-wd * 0.34, -len / 2 + wd * 0.17, -wd * 0.34, len / 2 - wd * 0.17, css(WHITE, 0.25 * alpha), 1);
      g.restore();
    };
    S.each(0.08, 400, 300, (x, i) => { if (h1(i, 1) < 0.72) prism(x + h1(i, 2) * 200, 90 + h1(i, 3) * 520 + S.drop(0.08), 190 + h1(i, 4) * 220, 26 + h1(i, 5) * 22, (h1(i, 6) - 0.5) * 1.5 * (1.15 - order), 0.08, 0.6); });
    S.fill(S.rad(cx, cyy, 100, W * 0.8, [[0, css(deep, 0)], [1, css(voidc, 0.42)]]));
    // Nearer: pieces of the lattice, stacks of cubes, and beside each where it might as well be.
    const cube = (x, y, s, a) => {
      const top = mix(pink, WHITE, 0.35), l = mix(deep, vio, 0.6), r = mix(deep, voidc, 0.4);
      S.poly([[x, y - s], [x + s * 0.87, y - s * 0.5], [x, y], [x - s * 0.87, y - s * 0.5]], css(top, a * 0.75));
      S.poly([[x - s * 0.87, y - s * 0.5], [x, y], [x, y + s], [x - s * 0.87, y + s * 0.5]], css(l, a));
      S.poly([[x + s * 0.87, y - s * 0.5], [x, y], [x, y + s], [x + s * 0.87, y + s * 0.5]], css(r, a));
      g.strokeStyle = css(pink, a * 0.5); g.lineWidth = 1; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.87, y - s * 0.5); g.lineTo(x + s * 0.87, y + s * 0.5); g.lineTo(x, y + s); g.lineTo(x - s * 0.87, y + s * 0.5); g.lineTo(x - s * 0.87, y - s * 0.5); g.closePath(); g.stroke();
    };
    S.each(0.24, 300, 200, (x, i) => {
      if (h1(i, 7) < 0.3) return;
      const s = 20 + h1(i, 8) * 14, by = 110 + h1(i, 9) * 480 + S.drop(0.24), n = 2 + Math.floor(h1(i, 10) * 4);
      const hop = Math.floor(t * 2.53 + h1(i, 11) * 4) % 4 === 0 ? s * 1.74 : 0; // it does not glide: it is here, then there
      for (let pass = 0; pass < 2; pass++) for (let j = 0; j < n; j++) {
        const ox = (j % 2) * s * 0.87 + (pass ? 0 : (1.15 - order) * 46), oy = -Math.floor(j / 2) * s * 1.0 - (j % 2) * s * 0.5 + (pass ? 0 : (1.15 - order) * -22);
        cube(x + ox + hop, by + oy, s, pass ? 0.8 : 0.22);
      }
    });
    // The track: crystal. Faces cut on the slant, bright thin edges split into two colours; the plane under it is a mirror.
    const facet = (x0, y0, x1, y1, lw = 2) => {
      g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
      g.fillStyle = S.lin(x0, y0, x0 + 260, y0 + 260, [[0, css(mix(vio, pink, 0.4), 0.6)], [1, css(mix(deep, voidc, 0.3), 0.82)]]); g.fillRect(x0, y0, x1 - x0, y1 - y0);
      const s = S.sc; g.globalCompositeOperation = 'lighter';
      for (let d = Math.floor((x0 - (y1 - y0)) / s) * s; d < x1; d += s) {
        const sh = h1(Math.round(d / s), 30);
        S.poly([[d, y1], [d + (y1 - y0), y0], [d + (y1 - y0) + s * 0.5, y0], [d + s * 0.5, y1]], css(mix(pink, WHITE, 0.5), (y1 - y0 < s ? 0.3 : 1) * (0.05 + 0.13 * sh)));
      }
      g.restore();
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineWidth = lw;
      g.strokeStyle = css(cy, 0.6); g.strokeRect(x0 - 1.5, y0 - 1.5, x1 - x0, y1 - y0); g.strokeStyle = css(mag, 0.6); g.strokeRect(x0 + 1.5, y0 + 1.5, x1 - x0, y1 - y0);
      g.restore(); g.strokeStyle = css(mix(pink, WHITE, 0.7)); g.lineWidth = lw; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    };
    const M = {
      dark: hex('#150a2c'), key: WHITE,
      deck(S, x0, x1, y, dir) {
        const th = S.sc * 0.34 * dir, a = Math.min(y, y + th), b = Math.max(y, y + th), l = Math.max(x0, -20), r = Math.min(x1, W + 20);
        // beyond the plane: the same world again, the other way up, going dim
        const far = dir > 0 ? H : 0;
        g.fillStyle = S.lin(0, dir > 0 ? b : a, 0, far, [[0, css(mix(deep, voidc, 0.45), 0.88)], [1, css(voidc, 0.97)]]); g.fillRect(l, Math.min(dir > 0 ? b : a, far), r - l, Math.abs(far - (dir > 0 ? b : a)));
        g.save(); g.globalCompositeOperation = 'lighter';
        for (let x = Math.ceil(l / S.sc) * S.sc; x < r; x += S.sc) { const p0 = [x, dir > 0 ? b : a], p1 = [x + (x - S.vpx) * 0.5, far]; S.line(p0[0], p0[1], p1[0], p1[1], css(vio, 0.2), 1); }
        for (let i = 1; i < 6; i++) { const yy = (dir > 0 ? b : a) + dir * i * i * 6; S.line(l, yy, r, yy, css(vio, 0.24 - i * 0.03), 1); }
        g.restore();
        S.prism(x0, a, x1, b, 0.045, (f, pts) => { if (f !== 'front') S.poly(pts, css(mix(pink, WHITE, f === 'top' ? 0.5 : 0.1), f === 'top' ? 0.7 : 0.5)); });
        facet(l, a, r, b, 1.5);
        const ey = dir > 0 ? a : b; S.line(l, ey, r, ey, css(mix(pink, WHITE, 0.75)), 3); S.glow((l + r) / 2, ey, Math.min(300, (r - l) * 0.8), pink, 0.2, 0.2);
      },
      block(S, x0, y0, x1, y1) {
        // its picture in the plane it stands on or hangs from
        const fl = S.floorY, down = Math.abs(y1 - fl) < 4;
        g.save(); g.globalAlpha = 0.22; const hgt = Math.min(y1 - y0, 150);
        if (down) { g.fillStyle = S.lin(0, fl + S.sc * 0.34, 0, fl + S.sc * 0.34 + hgt, [[0, css(pink)], [1, css(pink, 0)]]); g.fillRect(x0, fl + S.sc * 0.34, x1 - x0, hgt); }
        g.restore();
        S.prism(x0, y0, x1, y1, 0.045, (f, pts) => { if (f !== 'front') S.poly(pts, css(mix(f === 'top' ? pink : deep, f === 'top' ? WHITE : vio, 0.4), 0.8)); });
        facet(x0, y0, x1, y1);
      },
    };
    drawPlay(S, M);
    // Points that move along the lattice, a cell at a time, turning corners.
    g.save(); g.globalCompositeOperation = 'lighter';
    const cell = S.sc * 0.5;
    weather(S, 70, 40, 0, 0, (x, y, d, i) => {
      const n = Math.floor(t * 2.53 + h1(i, 41) * 8), gx = Math.round(x / cell) * cell + ((n * (h1(i, 42) < 0.5 ? 1 : 0)) % 6) * cell, gy = Math.round(y / cell) * cell + ((n * (h1(i, 42) < 0.5 ? 0 : 1)) % 6) * cell;
      const c = h1(i, 43) < 0.3 ? cy : mix(pink, WHITE, 0.4), s = 2 + d * 1.6;
      g.fillStyle = css(c, 0.75); g.fillRect(gx - s / 2, gy - s / 2, s, s);
      g.fillStyle = css(c, 0.22); if (h1(i, 42) < 0.5) g.fillRect(gx - cell * 2, gy - 0.5, cell * 2, 1); else g.fillRect(gx - 0.5, gy - cell * 2, 1, cell * 2);
    });
    g.restore();
    // In front, in the corners only: shards of crystal out of focus, their edges split in colour.
    g.save(); g.filter = 'blur(5px)';
    S.each(1.7, 2100, 500, (x, i) => {
      S.poly([[x - 60, H + 10], [x + 60, H - 92], [x + 190, H - 40], [x + 260, H + 10]], css(mix(deep, vio, 0.5), 0.85), css(cy, 0.6), 3);
      S.poly([[x + 700, -10], [x + 780, 40 + 0 * i], [x + 900, 22], [x + 960, -10]], css(mix(deep, vio, 0.4), 0.85), css(mag, 0.6), 3);
    });
    g.restore();
    S.vignette(0.5);
  }

  // ═══════════════════════════════════ APEX · ABOVE THE STORM ═══════════════════════════════════
  // The top of the world: black rock above a sea of cloud. The light is the aurora overhead and the lightning below.
  function apex(S) {
    const { g, k, t } = S, hz = S.floorY - 78 + S.drop(0.04);
    const clear = smooth((k - 0.1) / 0.45); // it starts inside the cloud and climbs out of it
    const aur = 0.12 + 0.88 * smooth((k - 0.2) / 0.5);
    const black = hex('#010606'), teal = hex('#06302d'), sea = hex('#0c4b46'), green = S.pal.accent, lime = hex('#d9ff6a'), ice = hex('#dffcf4');
    S.fill(S.lin(0, 0, 0, hz, [[0, css(black)], [0.6, css(mix(black, teal, 0.4))], [1, css(mix(teal, sea, 0.6))]]), 0, 0, W, hz + 2);
    for (let i = 0; i < 260; i++) { const y = h1(i, 2) * hz * 0.92; g.fillStyle = `rgba(225,255,245,${(0.3 + 0.7 * h1(i, 3)) * (1 - 0.7 * y / hz) * clear})`; const s = h1(i, 4) < 0.1 ? 2 : 1; g.fillRect(h1(i, 1) * W, y, s, s); }
    // The aurora: curtains of rays that hang from a line wandering across the sky.
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let c = 0; c < 3; c++) {
      const s = S.scroll(0.01) + t * (6 + c * 3);
      for (let x = -10; x < W + 10; x += 4) {
        // each ray stands on the curtain's lower edge, which is its brightest part, and fades upwards
        const u = (x + s) / 520 + c * 1.7, y0 = 150 + c * 62 + 120 * (fbm(u, 20 + c) - 0.5) + 44 * Math.sin(u * 2.6 + c);
        const len = (90 + 200 * fbm(u * 3.1, 30 + c)) * (0.45 + 0.55 * aur), a = (0.07 + 0.5 * Math.pow(fbm(u * 6.3, 40 + c), 1.5)) * aur * (c === 1 ? 1 : 0.65);
        g.fillStyle = S.lin(0, y0 - len, 0, y0 + 10, [[0, css(hex('#3a7dff'), 0)], [0.45, css(green, a * 0.45)], [0.9, css(mix(green, lime, 0.4), a)], [1, css(lime, 0)]]);
        g.fillRect(x, y0 - len, 4.4, len + 10);
      }
    }
    g.restore();
    S.glow(W * 0.5, 130, 760, green, 0.13 * aur, 0.5);
    // Far peaks coming up through the cloud, snow on the side the light is on.
    const tri = (x) => 1 - Math.abs(((x % 1) + 1) % 1 * 2 - 1);
    const height = (x, wave, seed) => 0.62 * tri(x / wave + h1(seed, 1)) * (0.5 + 0.5 * noise(x / wave / 1.7, seed)) + 0.26 * tri(x / (wave * 0.37) + h1(seed, 2)) + 0.12 * noise(x / 23, seed + 3);
    const peaks = (p, base, amp, wave, seed, depth) => {
      const col = mix(teal, black, 0.12 + depth * 5), s = S.scroll(p);
      const shape = (dx, dy, fill) => { const pts = [[-20, hz + 60]]; for (let x = -20; x <= W + 20; x += 5) pts.push([x + dx, base + dy - amp * height(x + s, wave, seed)]); pts.push([W + 20, hz + 60]); S.poly(pts, fill); };
      shape(0, 0, css(mix(col, mix(ice, green, 0.35), 0.22 + 0.4 * aur))); // the side the light is on, and the snow
      shape(7, 9, css(col));
    };
    peaks(0.03, hz + 30, 250, 520, 5, 0.03);
    peaks(0.07, hz + 40, 190, 340, 6, 0.07);
    // The sea of cloud: rolls of it out to the edge of the world, lit along their tops; lightning inside.
    const flash = Math.max(0, Math.sin(t * 2.6)) ** 8, fx = W * 0.3 + 300 * h1(Math.floor(t * 2.6 / TAU), 9);
    const cloudRow = (p, y, r, seed, col, a, topA) => {
      S.each(p, r * 1.15, r * 2, (x, i) => {
        const rr = r * (0.7 + 0.6 * h1(i, seed)), yy = y + (h1(i, seed + 1) - 0.5) * r * 0.5;
        g.save(); g.translate(x, yy); g.scale(1, 0.46);
        g.fillStyle = S.rad(0, 0, rr * 0.2, rr, [[0, css(col, a)], [0.7, css(col, a * 0.8)], [1, css(col, 0)]]); g.fillRect(-rr, -rr, 2 * rr, 2 * rr);
        g.globalCompositeOperation = 'lighter'; g.fillStyle = S.rad(0, -rr * 0.55, 0, rr * 0.75, [[0, css(mix(green, ice, 0.5), topA)], [1, css(green, 0)]]); g.fillRect(-rr, -rr * 1.4, 2 * rr, rr * 1.5);
        g.restore();
      });
    };
    S.fill(S.lin(0, hz - 10, 0, H, [[0, css(mix(sea, teal, 0.3))], [0.5, css(mix(teal, black, 0.35))], [1, css(mix(teal, black, 0.7))]]), 0, hz - 10, W, H - hz + 10);
    cloudRow(0.06, hz + 6, 90, 50, mix(sea, ice, 0.14), 0.9, 0.1 + 0.2 * aur);
    S.glow(fx, hz + 70, 300, mix(ice, green, 0.3), 0.75 * flash, 0.5);
    cloudRow(0.1, hz + 44, 150, 52, mix(sea, teal, 0.35), 0.92, 0.08 + 0.16 * aur);
    // Spires of rock, nearer: black, edged in the aurora's colour, capped with snow.
    S.each(0.17, 520, 300, (x, i) => {
      if (h1(i, 60) < 0.25) return;
      const w = 90 + h1(i, 61) * 110, top = hz - 150 - h1(i, 62) * 300 + S.drop(0.17), foot = hz + 110, lean = (h1(i, 63) - 0.5) * 50;
      const pts = [[x, foot], [x + w * 0.2, top + (foot - top) * 0.5], [x + w * 0.42 + lean, top + (foot - top) * 0.18], [x + w * 0.5 + lean, top], [x + w * 0.62 + lean, top + (foot - top) * 0.25], [x + w * 0.85, top + (foot - top) * 0.6], [x + w, foot]];
      S.poly(pts, S.lin(0, top, 0, foot, [[0, css(mix(black, teal, 0.5))], [1, css(mix(teal, sea, 0.5))]]));
      S.poly([pts[2], pts[3], pts[4], [x + w * 0.5 + lean, top + (foot - top) * 0.13]], css(mix(ice, green, 0.2), 0.8));
      g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = css(green, 0.2 + 0.5 * aur); g.lineWidth = 2; g.beginPath(); g.moveTo(pts[1][0], pts[1][1]); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); g.stroke(); g.restore();
    });
    cloudRow(0.2, hz + 96, 210, 54, mix(teal, sea, 0.45), 0.94, 0.06 + 0.12 * aur);
    // Just behind the track: six-sided columns of basalt standing out of the cloud.
    S.each(0.5, S.sc * 0.5 * 9, 200, (x, i) => {
      if (h1(i, 70) < 0.35) return;
      const n = 4 + Math.floor(h1(i, 71) * 5), cw = 30;
      for (let j = 0; j < n; j++) {
        const cxx = x + j * cw * 0.92, top = S.floorY + S.sc * 0.3 - h1(i * 9 + j, 72) * S.sc * 2.6 + S.drop(0.5);
        g.fillStyle = S.lin(cxx, 0, cxx + cw, 0, [[0, '#0b1c1b'], [0.35, '#081312'], [1, '#040a0a']]); g.fillRect(cxx, top, cw, H - top);
        S.poly([[cxx, top], [cxx + cw * 0.3, top - 7], [cxx + cw * 0.9, top - 7], [cxx + cw, top]], css(mix(teal, ice, 0.25 + 0.3 * aur)));
        g.fillStyle = css(green, 0.1 + 0.2 * aur); g.fillRect(cxx, top, 1.5, H - top);
      }
    });
    cloudRow(0.6, Math.max(S.floorY + S.sc * 2.4, H - 60), 260, 56, mix(teal, sea, 0.6), 0.85, 0.05 + 0.1 * aur);
    // Being in the cloud: at the start of the song the far world is not there yet.
    S.fill(css(mix(teal, sea, 0.6), 0.86 * (1 - clear)));
    // Snow on the wind, behind the track.
    const snow = (n, seed, a, len) => { g.save(); g.lineCap = 'round'; weather(S, n, seed, -820, 150, (x, y, d, i) => { const gust = Math.sin(t * 0.7 + y * 0.004) * 6; S.line(x, y, x + len * d, y - (len * 0.16 + gust * 0.2) * d, `rgba(230,255,248,${a * (0.4 + 0.6 * h1(i, seed + 5))})`, 0.8 + d * 0.7); }); g.restore(); };
    snow(170, 80, 0.4, 20);
    // The track: obsidian. Black and glossy, veined with green, snow lying on what faces up.
    const vein = (x0, y0, x1, y1, seed) => {
      g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip(); g.globalCompositeOperation = 'lighter';
      const s = S.sc * 2.2;
      for (let x = Math.floor(Math.max(x0, -100) / s) * s; x < Math.min(x1, W + 100); x += s) {
        let px = x + h1(x, seed) * s, py = y0; g.beginPath(); g.moveTo(px, py);
        for (let j = 0; j < 7 && py < y1; j++) { px += (h1(x + j, seed + 1) - 0.5) * 34; py += 10 + h1(x + j, seed + 2) * 22; g.lineTo(px, py); }
        g.strokeStyle = css(green, 0.2); g.lineWidth = 5; g.stroke(); g.strokeStyle = css(mix(green, ice, 0.4), 0.75); g.lineWidth = 1.3; g.stroke();
      }
      // the gloss: bands of sky in the black
      g.fillStyle = css(mix(green, ice, 0.6), 0.07);
      for (let d = Math.floor((Math.max(x0, -100) - (y1 - y0)) / 190) * 190; d < Math.min(x1, W + 100); d += 190) S.poly([[d, y1], [d + (y1 - y0) * 0.6, y0], [d + (y1 - y0) * 0.6 + 34, y0], [d + 34, y1]], g.fillStyle);
      g.restore();
    };
    const rock = (f, pts, y0, y1) => {
      if (f === 'top') S.poly(pts, css(mix(ice, green, 0.12)));
      else if (f === 'under') S.poly(pts, '#020707');
      else if (f === 'side') S.poly(pts, '#030909');
      else S.poly(pts, S.lin(0, y0, 0, y1, [[0, '#0d1f1d'], [0.3, '#060e0e'], [1, '#020606']]));
    };
    const M = {
      dark: hex('#050d0d'), key: mix(green, ice, 0.5),
      deck(S, x0, x1, y, dir) {
        const th = S.sc * 0.62 * dir, a = Math.min(y, y + th), b = Math.max(y, y + th), l = Math.max(x0, -20), r = Math.min(x1, W + 20);
        if (dir > 0) { // the rock it is the top of, going down into the cloud
          g.fillStyle = S.lin(0, b, 0, H, [[0, '#050c0c'], [1, css(mix(black, teal, 0.5))]]);
          const s = S.sc * 1.6; for (let x = Math.floor(l / s) * s; x < r; x += s) { const xa = Math.max(x, x0), xb = Math.min(x + s - 4, x1); if (xb > xa) { g.fillRect(xa, b, xb - xa, H - b); } }
          g.fillStyle = css(green, 0.12); for (let x = Math.floor(l / s) * s; x < r; x += s) if (x > x0) g.fillRect(x, b, 1.5, H - b);
        } else { g.fillStyle = '#030808'; g.fillRect(l, 0, r - l, a); }
        S.prism(x0, a, x1, b, 0.045, (f, pts) => rock(f, pts, a, b));
        vein(l, a, r, b, 3);
        const ey = dir > 0 ? a : b;
        if (dir > 0) { g.fillStyle = css(ice, 0.95); g.beginPath(); g.moveTo(l, ey + 5); for (let x = l; x <= r; x += 12) g.lineTo(x, ey + 3 + 3 * h1(Math.round((x + S.scroll(1)) / 12), 90)); g.lineTo(r, ey - 2); g.lineTo(l, ey - 2); g.closePath(); g.fill(); }
        S.line(l, ey, r, ey, css(mix(green, ice, 0.6)), 3); S.glow((l + r) / 2, ey, Math.min(300, (r - l) * 0.8), green, 0.18, 0.2);
      },
      block(S, x0, y0, x1, y1) {
        S.prism(x0, y0, x1, y1, 0.045, (f, pts) => rock(f, pts, y0, y1));
        vein(x0, y0, x1, y1, 4);
        g.strokeStyle = css(mix(green, ice, 0.45)); g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
        if (y0 > 0) { g.fillStyle = css(ice, 0.95); g.fillRect(x0, y0 - 2, x1 - x0, 6); // snow on top, and the wind taking it off
          g.save(); g.lineCap = 'round'; for (let i = 0; i < 8; i++) S.line(x0 + 4, y0 - 1 - i * 0.6, x0 - 30 - h1(i, 91) * 60, y0 - 6 - h1(i, 92) * 14, 'rgba(230,255,248,0.22)', 1.5); g.restore(); }
      },
    };
    drawPlay(S, M);
    snow(90, 81, 0.6, 34);
    // In front, along the bottom only: cloud blowing through, and the nearest snow out of focus.
    g.save(); g.filter = 'blur(8px)';
    S.each(1.8, 900, 600, (x, i) => { g.save(); g.translate(x + ((t * 60) % 900), H + 6); g.scale(1, 0.3); g.fillStyle = S.rad(0, 0, 60, 440, [[0, css(mix(sea, ice, 0.3), 0.6)], [1, css(sea, 0)]]); g.fillRect(-440, -440, 880, 880); g.restore(); void i; });
    g.restore();
    weather(S, 9, 82, -900, 160, (x, y, d) => S.glow(x, y, 16 + d * 12, ice, 0.12));
    S.glow(W * 0.5, -40, 900, green, 0.07 * aur);
    S.vignette(0.58);
  }

  // ═══════════════════════════════════ ECLIPSE · TOTALITY ═══════════════════════════════════
  // The sixth. There is no level yet, so there is nothing of the game's to draw here: this is the place alone,
  // with a bare track through it, to show that it is made of the same parts as the other five.
  function eclipse(S) {
    const { g, k, t } = S, hz = S.floorY - 60;
    const ring = Math.max(0, 1 - Math.abs(k - 0.55) * 6); // the bead of sun at the edge, as a drop lands
    const slate = hex('#070912'), bruise = hex('#1b1a3a'), band = hex('#e0703a'), pearl = hex('#f4efe6'), gold = hex('#ffcf7a'), stone = hex('#090a10');
    S.fill(S.lin(0, 0, 0, hz, [[0, css(slate)], [0.6, css(bruise)], [0.9, css(mix(bruise, band, 0.5))], [1, css(mix(band, gold, 0.3))]]), 0, 0, W, hz + 1);
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(240,240,255,${0.2 + 0.6 * h1(i, 3)})`; g.fillRect(h1(i, 1) * W, h1(i, 2) * hz * 0.8, 1, 1); }
    const sx = W * 0.62 - (S.scroll(0.01) % 30), sy = 210, R = 92;
    // The corona: streamers out from behind the black disc.
    g.save(); g.globalCompositeOperation = 'lighter';
    S.glow(sx, sy, 560, pearl, 0.22); S.glow(sx, sy, R * 1.9, pearl, 0.6);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TAU + 0.2 * Math.sin(t * 0.4 + i) + h1(i, 4) * 0.1, len = R * (1.5 + 2.2 * h1(i, 5) * (0.3 + 0.7 * Math.abs(Math.cos(a + 0.3)))), wd = 0.03 + 0.06 * h1(i, 6);
      g.fillStyle = S.rad(sx, sy, R, len, [[0, css(pearl, 0.2)], [1, css(pearl, 0)]]);
      g.beginPath(); g.moveTo(sx + Math.cos(a - wd) * R * 0.9, sy + Math.sin(a - wd) * R * 0.9); g.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); g.lineTo(sx + Math.cos(a + wd) * R * 0.9, sy + Math.sin(a + wd) * R * 0.9); g.closePath(); g.fill();
    }
    if (ring > 0) { S.glow(sx + R * 0.72, sy - R * 0.7, 260 * ring, WHITE, 0.95 * ring); S.glow(sx + R * 0.72, sy - R * 0.7, 40, WHITE, ring); }
    g.restore();
    g.beginPath(); g.arc(sx, sy, R, 0, TAU); g.fillStyle = '#020204'; g.fill();
    g.beginPath(); g.arc(sx, sy, R + 1, 0, TAU); g.strokeStyle = css(hex('#ff5a4a'), 0.5); g.lineWidth = 1.5; g.stroke();
    // The flats, and the tables of rock at their edge, against the light that lies all round the horizon.
    S.ridge(0.03, hz + 2, 44, 520, 7, css(mix(stone, band, 0.16)), hz + 2);
    S.fill(S.lin(0, hz, 0, H, [[0, css(mix(bruise, band, 0.3))], [0.3, css(mix(slate, bruise, 0.6))], [1, css(slate)]]), 0, hz, W, H - hz);
    // The moving bands of shadow that cross the ground in the last seconds before totality.
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 30; i++) { const f = i / 30, y = hz + 6 + f * f * (H - hz), x = ((i * 137 + t * 90 + S.scroll(0.2)) % 300); g.fillStyle = css(pearl, 0.05 * (1 - f * 0.5)); for (let xx = -300 + x; xx < W; xx += 300) g.fillRect(xx + f * 120, y, 150 + 100 * f, 2 + 4 * f); }
    g.restore();
    // Ruins: broken arches and rings, black, drawn only by the thin light that comes round them from the corona.
    const arch = (x, base, R, w, a0, a1, depth) => {
      g.beginPath(); g.arc(x, base, R, Math.PI + a0, TAU - a1); g.strokeStyle = css(mix(stone, bruise, 0.5 - depth)); g.lineWidth = w; g.stroke();
      g.save(); g.globalCompositeOperation = 'lighter'; g.beginPath(); g.arc(x, base, R + w / 2 - 1, Math.PI + a0, TAU - a1); g.strokeStyle = css(pearl, 0.5); g.lineWidth = 1.5; g.stroke(); g.restore();
      g.fillStyle = css(mix(stone, bruise, 0.5 - depth)); g.fillRect(x - R - w / 2, base, w, 60); if (a1 < 0.1) g.fillRect(x + R - w / 2, base, w, 60);
    };
    S.each(0.1, 620, 400, (x, i) => arch(x + h1(i, 8) * 200, hz + 6, 90 + h1(i, 9) * 70, 14, 0, h1(i, 10) < 0.5 ? 0.9 : 0, 0.1));
    S.each(0.24, 980, 600, (x, i) => arch(x + h1(i, 11) * 300, hz + 40 + S.drop(0.24), 230 + h1(i, 12) * 110, 34, 0, h1(i, 13) < 0.6 ? 0.6 + h1(i, 14) : 0, 0.24));
    // The bare track: polished black stone, a line of gold let into it, lit only on the edge that faces the corona.
    const y = S.floorY, th = S.sc * 0.56;
    g.fillStyle = S.lin(0, y, 0, H, [[0, '#07080d'], [1, '#030305']]);
    for (let x = -((S.scroll(1)) % (S.sc * 4)); x < W; x += S.sc * 4) g.fillRect(x + S.sc * 1.2, y + th, S.sc * 1.6, H - y);
    S.prism(-50, y, W + 50, y + th, 0.045, (f, pts) => S.poly(pts, f === 'top' ? css(mix(stone, pearl, 0.3)) : S.lin(0, y, 0, y + th, [[0, '#14151d'], [1, '#05060a']])));
    S.line(0, y + th * 0.55, W, y + th * 0.55, css(gold, 0.85), 1.5);
    for (let x = -((S.scroll(1)) % (S.sc * 2)); x < W; x += S.sc * 2) { g.strokeStyle = css(gold, 0.7); g.lineWidth = 1.2; g.strokeRect(x, y + th * 0.3, S.sc * 0.5, th * 0.5); }
    S.line(0, y, W, y, css(pearl), 2.5); S.glow(W / 2, y, 500, pearl, 0.1, 0.12);
    // Ash hanging in the cold air, going slowly up.
    weather(S, 60, 30, -4, -9, (x, yy, d, i) => { g.fillStyle = `rgba(220,215,205,${0.18 + 0.3 * h1(i, 31)})`; g.fillRect(x, yy, 1 + d, 1 + d); });
    S.vignette(0.66);
  }

  const SCENES = {
    genesis: [genesis, 'GENESIS · FIRST LIGHT'], velocity: [velocity, 'VELOCITY · NIGHT LINE'], overdrive: [overdrive, 'OVERDRIVE · THE FOUNDRY'],
    quantum: [quantum, 'QUANTUM · THE LATTICE'], apex: [apex, 'APEX · ABOVE THE STORM'], eclipse: [eclipse, 'ECLIPSE · TOTALITY (place only: it has no level yet)'],
  };

  function draw(canvas, track, o = {}) {
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    const st = window.STATES[track] ?? { ...window.STATES.genesis, objs: [], pits: [] };
    const S = new Scene(g, st, o);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    SCENES[track][0](S);
    if (o.label !== false) label(S, SCENES[track][1] + (o.note ? ' · ' + o.note : ''));
  }

  window.Mockup = { draw, tracks: Object.keys(SCENES), W, H };
})();
