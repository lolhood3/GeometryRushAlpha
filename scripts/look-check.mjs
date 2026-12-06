/**
 * The contract between a scene and play, checked on pictures (see docs/VISUAL-3.0.md, "Contract with play").
 *
 *   contrast   Every spike in view, at moments all through the song and with the sky at its brightest: how well its
 *              outline stands out from what is right behind it, with the scene and without, on the same held frame.
 *              With the scene it must be no lower than without.
 *   front      With the front layer on and off on the same still frame: every pixel that differs lies outside the
 *              lane, and not on the player.
 *   still      Under Reduced motion the place is all there, and a held frame does not change by itself.
 *   tiers      What each quality setting draws: the scene is on at all three, and Low draws no more than it says.
 *
 *   node scripts/look-check.mjs                      everything, against a dev server on port 5173
 *   node scripts/look-check.mjs --url http://localhost:5173/ --track genesis --out look-report
 *
 * Needs a Chrome or Chromium (CHROME_PATH, CHROME_ARGS as for `npm run visual`) and the development build. The exit
 * code is 1 when something failed. Pictures of what was compared are written to the output folder.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { arg, luminance, open, pixels, sleep } from './look/browser.mjs';

const url = arg('url', 'http://localhost:5173/');
const track = arg('track', 'genesis');
const out = resolve(arg('out', 'look-report'));
mkdirSync(out, { recursive: true });
const failures = [];
const fail = (what) => { failures.push(what); console.log(`  FAIL ${what}`); };

const { browser, page, logs } = await open(`${url}?look`);
const hold = async (part, wait, extra = {}) => {
  await page.evaluate((track, part, extra) => {
    const g = window.__look.game;
    g.scenes = true; g.arcHold = extra.arc ?? null; g.showcaseHold = false;
    g.setShowcase(track, part);
  }, track, part, extra);
  await sleep(wait);
  await page.evaluate(() => { window.__look.game.showcaseHold = true; });
  await sleep(350);
};
const set = (patch) => page.evaluate((p) => {
  const g = window.__look.game;
  if (p.scenes !== undefined) g.scenes = p.scenes;
  if (p.force) Object.assign(g.sceneForce, p.force);
  if (p.arc !== undefined) g.arcHold = p.arc;
}, patch);
/** The spikes that are in place ahead of the player, with where each is on screen. */
const spikes = () => page.evaluate(() => {
  const g = window.__look.game, c = g.camera, s = g.attract.sim, r = g.renderer;
  const sx = (x) => r.width / 2 + (x - (c.x + c.shakeX)) * c.scale, sy = (y) => r.height / 2 - (y - (c.y + c.shakeY)) * c.scale;
  const list = [];
  for (const o of s.level.objs) {
    if (o.kind !== 1 || o.dyn) continue;
    if (o.x < s.x + 1.2 || o.x > s.x + 9 || sx(o.x) > r.width - c.scale) continue;
    const hh = o.h / 2 - 0.03, up = o.sub === 1 ? -1 : 1;
    list.push({ id: o.id, ax: sx(o.x), ay: sy(o.y + up * hh), bx: sx(o.x - 0.44), by: sy(o.y - up * hh), cx: sx(o.x + 0.44), cy: sy(o.y - up * hh), cell: c.scale });
  }
  return { list, beat: s.beat, arc: g.sceneNow.arc, player: { x: sx(s.x), y: sy(s.y) }, cell: c.scale, laneTop: sy(g.laneTop), laneBottom: sy(-0.8), w: r.width, h: r.height };
});
/**
 * How a spike's outline stands out: the luminance along the middle of its stroke on its two slanted sides, against
 * the luminance just outside them. Returned as a contrast ratio, as text on a background is measured.
 */
function contrast(img, k) {
  let line = 0, back = 0, n = 0;
  for (const [x0, y0, x1, y1] of [[k.bx, k.by, k.ax, k.ay], [k.cx, k.cy, k.ax, k.ay]]) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    // The normal that points away from the middle of the spike.
    let nx = -dy / len, ny = dx / len;
    const mx = (k.ax + k.bx + k.cx) / 3, my = (k.ay + k.by + k.cy) / 3;
    if ((x0 + dx / 2 - mx) * nx + (y0 + dy / 2 - my) * ny < 0) { nx = -nx; ny = -ny; }
    for (let t = 0.25; t <= 0.8; t += 0.05) {
      const x = x0 + dx * t, y = y0 + dy * t;
      line += luminance(img, x - nx * k.cell * 0.035, y - ny * k.cell * 0.035);
      back += luminance(img, x + nx * k.cell * 0.065, y + ny * k.cell * 0.065);
      n++;
    }
  }
  line /= n; back /= n;
  return { line, back, ratio: (Math.max(line, back) + 0.05) / (Math.min(line, back) + 0.05) };
}

/* ---- contrast ---- */
console.log('contrast: spikes with the scene and without, same frame');
let seen = 0, worst = Infinity, worstOff = Infinity, lower = 0;
const rows = [];
for (const [part, wait] of [[0, 1500], [0, 2600], [0, 4200], [0, 6500], [1, 1500], [1, 3000], [1, 5000], [2, 2600], [2, 5000], [2, 7000], [2, 10000], [3, 3000], [4, 1500], [4, 3000], [5, 2600], [5, 7000], [5, 11000]]) {
  await hold(part, wait);
  for (const arc of [null, 1]) {
    await set({ scenes: true, arc });
    await sleep(250);
    const on = await pixels(page);
    const info = await spikes();
    await set({ scenes: false });
    await sleep(250);
    const off = await pixels(page);
    const tag = `contrast-p${part}-${wait}-${arc === null ? 'song' : 'bright'}`;
    writeFileSync(join(out, `${tag}-scene.png`), on.png);
    if (arc === null) writeFileSync(join(out, `${tag}-before.png`), off.png);
    for (const k of info.list) {
      const a = contrast(on, k), b = contrast(off, k);
      seen++;
      worst = Math.min(worst, a.ratio); worstOff = Math.min(worstOff, b.ratio);
      rows.push({ tag, id: k.id, scene: +a.ratio.toFixed(2), before: +b.ratio.toFixed(2), back: +a.back.toFixed(3), backBefore: +b.back.toFixed(3) });
      // A tenth of a ratio is the spread between two frames of one picture: glow that breathes, a mote going past.
      if (a.ratio < b.ratio - 0.1) { lower++; fail(`${tag}: spike ${k.id} stands out less with the scene (${a.ratio.toFixed(2)} against ${b.ratio.toFixed(2)})`); }
    }
  }
}
console.log(`  ${seen} spikes measured; lowest contrast with the scene ${worst.toFixed(2)}, without ${worstOff.toFixed(2)}; lower with the scene: ${lower}`);
if (seen < 12) fail(`contrast: only ${seen} spikes were measured`);

/* ---- front ---- */
console.log('front: what the front layer draws, and where');
let frontPixels = 0, frontBad = 0;
for (const [part, wait] of [[2, 3000], [3, 4000], [5, 5000]]) {
  await hold(part, wait);
  await set({ scenes: true, force: { front: true } });
  await sleep(300);
  const a = await pixels(page);
  const info = await spikes();
  await set({ force: { front: false } });
  await sleep(300);
  const b = await pixels(page);
  await set({ force: { front: true } });
  for (let y = 0; y < a.h; y++) {
    for (let x = 0; x < a.w; x++) {
      const i = (y * a.w + x) * 4;
      if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) < 3) continue;
      frontPixels++;
      const inLane = y > info.laneTop && y < info.laneBottom;
      const onPlayer = Math.hypot(x - info.player.x, y - info.player.y) < info.cell * 0.75;
      if (inLane || onPlayer) frontBad++;
    }
  }
  writeFileSync(join(out, `front-p${part}.png`), a.png);
}
console.log(`  ${frontPixels} pixels drawn by the front layer in three frames; inside the lane or on the player: ${frontBad}`);
if (frontBad > 0) fail(`front: ${frontBad} pixels of the front layer lie inside the lane or on the player`);
if (frontPixels === 0) console.log('  note: the front layer drew nothing in these frames, so the check proved nothing');

/* ---- still ---- */
console.log('still: Reduced motion keeps the place and stops it moving');
// A held frame, then the same frame five seconds of clock later. Whatever of the track moves by the clock (a gate
// shimmers) moves with the scene and without; the scene must add nothing to it. With motion allowed the same test
// must see the place move, or it proves nothing.
const reduced = (on) => page.evaluate((on) => { const b = [...document.querySelectorAll('#look button')].find((b) => b.textContent === 'Reduced motion'); if (b.classList.contains('is-on') !== on) b.click(); }, on);
const changed = async () => {
  const a = await pixels(page);
  await page.evaluate(() => { window.__look.game.time += 5.3; });
  await sleep(400);
  const b = await pixels(page);
  const mask = new Uint8Array(a.w * a.h);
  let n = 0;
  for (let i = 0, k = 0; i < a.data.length; i += 4, k++) if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 6) { mask[k] = 1; n++; }
  return { mask, n, w: a.w, h: a.h, png: a.png };
};
await hold(3, 3000);
await reduced(true);
await set({ scenes: true });
await sleep(300);
const still = await page.evaluate(() => ({ on: window.__look.game.sceneNow.on, sw: { ...window.__look.game.sceneNow.sw } }));
const withScene = await changed();
await set({ scenes: false });
await sleep(300);
const without = await changed();
await set({ scenes: true });
await reduced(false);
await sleep(300);
const moving = await changed();
let added = 0;
for (let y = 0; y < withScene.h; y++) {
  for (let x = 0; x < withScene.w; x++) {
    if (!withScene.mask[y * withScene.w + x]) continue;
    let near = false;
    for (let dy = -5; dy <= 5 && !near; dy++) for (let dx = -5; dx <= 5; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < without.w && yy < without.h && without.mask[yy * without.w + xx]) { near = true; break; } }
    if (!near) added++;
  }
}
writeFileSync(join(out, 'still.png'), withScene.png);
console.log(`  scene on: ${still.on}; parts drawn: ${Object.values(still.sw).filter(Boolean).length} of ${Object.keys(still.sw).length}`);
console.log(`  pixels that change with the clock on a held frame: ${withScene.n} with the scene, ${without.n} without; changed by the scene alone: ${added}; with motion allowed: ${moving.n}`);
if (!still.on) fail('still: the scene is off under Reduced motion');
if (Object.values(still.sw).some((v) => !v)) fail('still: Reduced motion dropped a part of the scene');
if (added > 40) fail(`still: ${added} pixels of the scene move by themselves under Reduced motion`);
if (moving.n < withScene.n + 5000) fail('still: the place does not move with motion allowed either, so the check proves nothing');

/* ---- tiers ---- */
console.log('tiers: what each setting draws');
for (const [i, name] of [[0, 'High'], [3, 'Medium'], [5, 'Low'], [6, 'Low, before scenes']]) {
  await page.evaluate((i) => { [...document.querySelectorAll('#look .row')][3].children[i].click(); }, i);
  await hold(2, 3200);
  if (i === 6) await set({ scenes: false });
  await sleep(300);
  const t = await page.evaluate(() => { const g = window.__look.game, r = g.renderer; return { on: g.sceneNow.on, inst: r.lastInstances, solid: r.lastSolid, lit: r.lastLit, calls: r.lastCalls, late: r.lateLights, size: `${r.width}×${r.height}` }; });
  writeFileSync(join(out, `tier-${name.toLowerCase().replace(/[^a-z]+/g, '-')}.png`), (await pixels(page)).png);
  console.log(`  ${name.padEnd(20)} scene ${t.on ? 'on ' : 'off'} · ${t.size} · instances ${t.inst} (solid ${t.solid}, lit ${t.lit}) · draw calls ${t.calls}`);
  if (i !== 6 && !t.on) fail(`tiers: the scene is off at ${name}`);
  if (i === 5 && t.solid > 0) fail('tiers: Low draws scene solids');
  if (t.late > 0) fail(`tiers: ${t.late} lights were added late at ${name}`);
}
await page.evaluate(() => { [...document.querySelectorAll('#look .row')][3].children[0].click(); });

if (logs.length) { for (const l of logs.slice(0, 8)) fail(`console: ${l}`); }
writeFileSync(join(out, 'contrast.json'), JSON.stringify(rows, null, 1));
await browser.close();
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);
