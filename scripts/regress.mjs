/**
 * Regression pass: plays the game in a headless browser and checks what a change to the engine must never break.
 *
 *   runs    The reference run of every track, played by the live game, at every quality preset, with the effects
 *           budget forced down, at phone size, and with each of the settings that change what is drawn.
 *           Checked on every frame of every run:
 *             - the run is cleared, at the same step of the simulation as the same inputs give without a screen,
 *               having used the same pads, orbs and shards;
 *             - nothing was written to the browser console as an error or a warning, and WebGL reported no error;
 *             - lighting and the floor grid are on exactly when the preset and the budget say so;
 *             - every light of a frame was known before anything lit was drawn;
 *             - no lit shape was drawn over a hazard, a pad, an orb or a gate;
 *             - the track under and ahead of the player was in place and whole;
 *             - no GPU object was created during the run.
 *
 *   frames  Six moments of every track, held still and drawn again and again in different ways:
 *             - drawn twice the same way, the picture is the same;
 *             - drawn one shape at a time, it is the same as drawn in batches (the order is the order given);
 *             - with lights off, and with the floor plain, it differs only where a lit surface is: hazards, the
 *               player and everything else emissive are drawn the same in every lighting configuration.
 *
 *   flows   Dying and restarting over and over, practice with checkpoints, a pause with the tab hidden, a restart
 *           in the middle of a run and from the pause menu, and several laps on one page.
 *
 *   npm run regress                         everything
 *   npm run regress -- --only frames        one part (runs, frames, flows)
 *   npm run regress -- --tracks apex,quantum
 *   npm run regress -- --match "streaming off"   only the checks whose name contains this
 *   npm run regress -- --jobs 2             browsers at a time (the runs are real time: about 90 s each)
 *   npm run regress -- --url http://localhost:5173/   use a dev server that is already running
 *   npm run regress -- --out some/dir       where the report and the pictures go (default regress-report)
 *
 * The exit code is 1 when something failed. It needs a Chrome or Chromium (CHROME_PATH, CHROME_ARGS as for
 * `npm run visual`) and runs against the development build. Frame times in the report are those of the machine
 * the pass ran on: under a software renderer they say nothing about a real device.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { mid } from './visual/profiles.mjs';

const { REPLAYS } = await import('../src/game/levels/replays.ts');
const { getLevel, LEVEL_IDS } = await import('../src/game/levels/index.ts');
const { Sim } = await import('../src/game/sim/sim.ts');
const { beatAtX } = await import('../src/game/sim/level.ts');

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const only = opt('only');
const match = opt('match');
const outDir = resolve(opt('out') ?? 'regress-report');
const jobs = Math.max(1, Number(opt('jobs') ?? 1));
const tracks = (opt('tracks') ?? LEVEL_IDS.join(',')).split(',');
for (const t of tracks) if (!LEVEL_IDS.includes(t)) { console.error(`No track called "${t}". There are: ${LEVEL_IDS.join(', ')}.`); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SAVE_KEY = 'geometry_rush_v2_profile';
const SIZES = { desktop: { width: 1366, height: 768 }, phone: { width: 844, height: 390, touch: true } };

/** What the same inputs give without a screen. */
const REFERENCE = Object.fromEntries(tracks.map((id) => {
  const sim = new Sim(getLevel(id));
  const toggles = REPLAYS[id];
  let i = 0, held = false;
  while (!sim.dead && !sim.won && sim.tick < 200000) {
    while (i < toggles.length && toggles[i] <= sim.tick) { held = !held; i++; }
    sim.setInput(held);
    sim.step();
  }
  if (!sim.won) throw new Error(`the reference run of ${id} does not clear it; run npm run replays`);
  return [id, { tick: sim.tick, used: sim.used.reduce((n, v) => n + v, 0), shards: sim.shards, orbs: sim.orbs, pads: sim.pads, beats: beatAtX(sim.level, sim.level.endX) }];
}));

function findChrome() {
  const named = process.env.CHROME_PATH ?? process.env.PUPPETEER_EXECUTABLE_PATH;
  if (named) return named;
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));
}
const chrome = findChrome();
if (!chrome) { console.error('No Chrome or Chromium was found. Install one, or set CHROME_PATH to its executable.'); process.exit(2); }
let server = null;
let base = opt('url');
if (!base) {
  const { createServer } = await import('vite');
  // A cache of its own: a dev server may be running from the same folder.
  server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, cacheDir: 'node_modules/.vite-regress', logLevel: 'error', clearScreen: false });
  await server.listen();
  base = server.resolvedUrls.local[0];
}
rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 'frames'), { recursive: true });
const root = typeof process.getuid === 'function' && process.getuid() === 0;

/** Opens the game as a player part-way through it, with these settings, as far as the main menu. */
async function open(size, settings = {}) {
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: 'shell', protocolTimeout: 300000,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
      '--mute-audio', '--hide-scrollbars', '--js-flags=--expose-gc', ...(root || process.env.CI ? ['--no-sandbox'] : []),
      ...(process.env.CHROME_ARGS ?? '').split(/\s+/).filter(Boolean)],
  });
  const page = await browser.newPage();
  const sz = SIZES[size];
  await page.setViewport(sz.touch ? { width: sz.width, height: sz.height, deviceScaleFactor: 2, isMobile: true, hasTouch: true, isLandscape: true } : { width: sz.width, height: sz.height, deviceScaleFactor: 1 });
  const noise = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') noise.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => noise.push(`page error: ${String(e.message).slice(0, 200)}`));
  const profile = { ...JSON.parse(JSON.stringify(mid)), settings: { ...(mid.settings ?? {}), ...settings } };
  await page.evaluateOnNewDocument((key, value) => {
    if (sessionStorage.getItem('regress-seeded')) return;
    sessionStorage.setItem('regress-seeded', '1');
    localStorage.setItem(key, value);
  }, SAVE_KEY, JSON.stringify(profile));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForSelector('.title', { timeout: 60000 });
  await sleep(1200);
  for (let i = 0; i < 10 && !(await page.$('.menu-item')); i++) {
    if (sz.touch) await page.touchscreen.tap(sz.width / 2, sz.height / 2); else await page.keyboard.press('Enter');
    await page.waitForSelector('.menu-item', { timeout: 2500 }).catch(() => {});
  }
  await page.waitForSelector('.menu-item', { timeout: 5000 });
  await sleep(600);
  return { browser, page, noise };
}
const start = async (page, id, practice = false) => {
  await page.evaluate((id, practice) => window.__grUi.play(id, practice), id, practice);
  await page.waitForSelector('.hud', { timeout: 10000 });
  await sleep(600);
};
/** Has the live game play the stored reference run: the inputs are fed to the simulation step by step. Stays across restarts. */
const autoplay = (page, id) => page.evaluate((toggles) => {
  const s = window.__gr.sim;
  if (s.__auto) return;
  s.__auto = true;
  const step = s.step.bind(s);
  s.step = function () {
    let held = false;
    for (let i = 0; i < toggles.length && toggles[i] <= s.tick; i++) held = !held;
    s.setInput(held);
    return step();
  };
}, REPLAYS[id]);
const hands = (page) => page.evaluate(() => { const s = window.__gr.sim; delete s.step; delete s.__auto; });

/**
 * Watches every frame of play from inside the page. `share` forces the effects budget (0 leaves it alone).
 * Everything it counts is a fault unless its name says otherwise.
 */
const watch = (page, share = 0) => page.evaluate((share) => {
  const g = window.__gr; const r = g.renderer; const gl = r.gl;
  if (share > 0) Object.defineProperty(g.budget, 'share', { configurable: true, get: () => share });
  const W = window.__rg = {
    frames: 0, glErrors: 0, glErrorNames: [], late: 0, covered: 0, wrongLighting: 0, wrongGrid: 0, unsafe: 0, noChunk: 0, created: 0, worst: '',
    litFrames: 0, lightFrames: 0, lightsSum: 0, lightsMax: 0, litSum: 0, sceneFrames: 0, runsMax: 0, callsSum: 0, callsMax: 0, instSum: 0, instMax: 0, partsMax: 0,
    dtSum: 0, dtMax: 0, shareMin: 1, attempts: new Set(), heap0: performance.memory?.usedJSHeapSize ?? 0, calls: 0,
  };
  for (const k of ['createBuffer', 'createTexture', 'createVertexArray', 'createProgram', 'createShader', 'createFramebuffer']) { const o = gl[k].bind(gl); gl[k] = (...a) => { W.created++; return o(...a); }; }
  const di = gl.drawArraysInstanced.bind(gl); gl.drawArraysInstanced = (m, f, c, n) => { W.calls++; return di(m, f, c, n); };
  const da = gl.drawArrays.bind(gl); gl.drawArrays = (m, f, c) => { W.calls++; return da(m, f, c); };
  // Inside the track's drawing: once a spike or a saw has been given, nothing lit may follow.
  let inWorld = false, hazard = false;
  const wd = g.world.draw.bind(g.world);
  g.world.draw = (rr, v) => { inWorld = true; hazard = false; wd(rr, v); inWorld = false; };
  const sh = r.shape.bind(r);
  r.shape = (shape, x, y, hw, hh, rot, fill, line, stroke = 0, glowR = 0, glowS = 0, p1 = 0) => {
    if (inWorld) { if (shape === 2 || shape === 3) hazard = true; else if (shape >= 8 && hazard) W.covered++; }
    return sh(shape, x, y, hw, hh, rot, fill, line, stroke, glowR, glowS, p1);
  };
  let last = performance.now();
  g.onFrame(() => {
    const now = performance.now(); const dt = now - last; last = now;
    const calls = W.calls; W.calls = 0;
    if (g.state.phase !== 'running') return;
    W.frames++; W.attempts.add(g.state.attempt);
    W.dtSum += dt; if (W.frames > 3 && dt > W.dtMax) W.dtMax = dt;
    W.callsSum += calls; if (calls > W.callsMax) W.callsMax = calls;
    W.instSum += r.lastInstances; if (r.lastInstances > W.instMax) W.instMax = r.lastInstances;
    // Surfaces that take light: the lit shapes, and in a scene (3.0) its solids, which are lit by the scene's own light.
    const lit = r.lastLit + (r.lastSolid ?? 0);
    W.litSum += lit; if (lit > 0) W.litFrames++;
    if (g.sceneNow?.on) W.sceneFrames++;
    W.lightsSum += r.lightCount; if (r.lightCount > W.lightsMax) W.lightsMax = r.lightCount; if (r.lightCount > 0) W.lightFrames++;
    if (r.lastRuns > W.runsMax) W.runsMax = r.lastRuns;
    if (g.particles.count > W.partsMax) W.partsMax = g.particles.count;
    W.late += r.lateLights;
    const tier = g.qualityTier(); const sh = g.budget.share; if (sh < W.shareMin) W.shareMin = sh;
    if (r.lighting !== (tier !== 'low' && sh >= 0.4)) W.wrongLighting++;
    if (r.floorGrid !== (tier !== 'low')) W.wrongGrid++;
    if (!r.lighting && r.lightCount > 0) W.wrongLighting++;
    if (!r.lighting && !r.floorGrid && r.lastLit > 0) W.wrongGrid++;
    const st = g.world.stream, x = g.sim.x;
    if (g.sim.tick > 0 && !g.sim.dead && !g.sim.won && g.settings.worldStreaming) {
      if (!(st.safeFrom <= x - 2.5 && st.safeTo >= x + 5.5)) { W.unsafe++; W.worst = `x=${x.toFixed(2)} safe=${st.safeFrom.toFixed(2)}..${st.safeTo.toFixed(2)}`; }
      if (!st.loaded.some((c) => c.x0 <= x && x < c.x1 && c.gameplayReady && c.state >= 2)) W.noChunk++;
    }
    if (W.frames % 20 === 0) { const e = gl.getError(); if (e !== gl.NO_ERROR) { W.glErrors++; if (W.glErrorNames.length < 4) W.glErrorNames.push(e); } }
  });
}, share);
const read = (page) => page.evaluate(() => {
  const W = window.__rg; const g = window.__gr; const gl = g.renderer.gl;
  const e = gl.getError(); if (e !== gl.NO_ERROR) { W.glErrors++; W.glErrorNames.push(e); }
  if (window.gc) window.gc();
  const s = g.sim;
  return {
    ...W, attempts: W.attempts.size, heap1: performance.memory?.usedJSHeapSize ?? 0, lost: g.renderer.lost, diagErrors: g.renderer.diag.glErrors, contextLost: g.renderer.diag.contextLost,
    tier: g.qualityTier(), phase: g.state.phase, won: s.won, dead: s.dead, tick: s.tick, beat: s.beat, used: s.used.reduce((n, v) => n + v, 0), shards: s.shards, orbs: s.orbs, pads: s.pads,
    canvas: [g.renderer.width, g.renderer.height],
  };
});
/** What every frame of play must satisfy, whatever else a scenario is about. */
function always(m, noise) {
  const bad = [];
  if (m.frames < 20) bad.push(`only ${m.frames} frames of play were seen`);
  if (noise.length) bad.push(...noise.slice(0, 3).map((n) => `console: ${n}`));
  if (m.glErrors || m.diagErrors) bad.push(`WebGL reported an error (${m.glErrorNames.join(', ')})`);
  if (m.lost || m.contextLost) bad.push('the WebGL context was lost');
  if (m.late) bad.push(`${m.late} lights were added after something lit had been drawn`);
  if (m.covered) bad.push(`${m.covered} lit shapes were drawn after a hazard`);
  if (m.wrongLighting) bad.push(`lighting was not what the preset and budget ask for on ${m.wrongLighting} frames`);
  if (m.wrongGrid) bad.push(`the floor grid was not what the preset asks for on ${m.wrongGrid} frames`);
  if (m.unsafe) bad.push(`the track near the player was not in place on ${m.unsafe} frames (${m.worst})`);
  if (m.noChunk) bad.push(`no finished chunk under the player on ${m.noChunk} frames`);
  if (m.created) bad.push(`${m.created} GPU objects were created during play`);
  return bad;
}
const line = (m) => `${m.frames} frames, ${(m.dtSum / m.frames).toFixed(0)} ms each (worst ${m.dtMax.toFixed(0)}), ${(m.callsSum / m.frames).toFixed(2)} draw calls (max ${m.callsMax}), ` +
  `${(m.instSum / m.frames).toFixed(0)} shapes (max ${m.instMax}) of which ${(m.litSum / m.frames).toFixed(1)} lit, ${(m.lightsSum / m.frames).toFixed(1)} lights (max ${m.lightsMax}), ` +
  `effects ≥ ${Math.round(m.shareMin * 100)}%, canvas ${m.canvas.join('×')}, heap ${(m.heap0 / 1048576).toFixed(1)} → ${(m.heap1 / 1048576).toFixed(1)} MB`;

// ── The parts ───────────────────────────────────────────────────────────────
const tasks = [];
const results = [];
const task = (part, name, fn) => { if ((!only || only === part) && (!match || `${part}: ${name}`.includes(match))) tasks.push({ part, name, fn }); };

/** One whole reference run. `expect` says which lighting the configuration must show. */
function run(id, label, size, settings, share, expect) {
  task('runs', `${id}, ${label}`, async () => {
    const { browser, page, noise } = await open(size, settings);
    try {
      await start(page, id);
      await autoplay(page, id);
      await watch(page, share);
      // A run takes about 100 s on a software renderer; a slow configuration gets up to 480 s before it is called stuck.
      const finished = await page.waitForFunction(() => window.__gr.sim.won || window.__gr.state.phase === 'results', { timeout: 480000, polling: 200 }).then(() => true, () => false);
      await sleep(500);
      const m = await read(page);
      const ref = REFERENCE[id];
      const bad = always(m, noise);
      if (!finished) bad.push(`not finished after 480 s: at beat ${m.beat.toFixed(1)} of attempt ${m.attempts}, dead ${m.dead}`);
      if (!m.won) bad.push(`the run was not cleared (ended at beat ${m.beat.toFixed(1)}, dead ${m.dead})`);
      if (m.attempts !== 1) bad.push(`the run took ${m.attempts} attempts`);
      if (m.tick !== ref.tick) bad.push(`cleared at step ${m.tick}; the same inputs without a screen clear at ${ref.tick}`);
      if (m.used !== ref.used || m.shards !== ref.shards || m.orbs !== ref.orbs || m.pads !== ref.pads) bad.push(`used ${m.used} objects, ${m.orbs} orbs, ${m.pads} pads, ${m.shards} shards; expected ${ref.used}, ${ref.orbs}, ${ref.pads}, ${ref.shards}`);
      if (expect.tier && m.tier !== expect.tier) bad.push(`ran at the ${m.tier} tier, expected ${expect.tier}`);
      if (expect.lights === true && m.lightFrames < m.frames * 0.9) bad.push(`lights on only ${m.lightFrames} of ${m.frames} frames`);
      if (expect.lights === false && m.lightFrames > 0) bad.push(`lights on ${m.lightFrames} frames of a configuration without lighting`);
      if (expect.lit === true && m.litFrames < m.frames * 0.9) bad.push(`lit surfaces on only ${m.litFrames} of ${m.frames} frames`);
      if (expect.lit === false && m.litFrames > 0) bad.push(`lit surfaces on ${m.litFrames} frames of a configuration without them`);
      // A track with a scene has more kinds of thing in a frame, and each of its distances is drawn with its own
      // camera, which is a draw of its own: 12 were counted on Genesis at High when the limit was set.
      const runsLimit = m.sceneFrames > 0 ? 14 : 8;
      if (m.runsMax > runsLimit) bad.push(`${m.runsMax} changes of material in one frame (limit ${runsLimit})`);
      return { bad, info: line(m) };
    } finally { await browser.close(); }
  });
}
const LIT = { lights: true, lit: true }, GRID = { lights: false, lit: true }, PLAIN = { lights: false, lit: false };
for (const id of tracks) {
  // The effects budget is held at 100% or at 25% so that each run is one lighting configuration from start to
  // end: a slow machine would otherwise move between them as it pleased.
  run(id, 'High', 'desktop', { quality: 'high' }, 1, { tier: 'high', ...LIT });
  run(id, 'Medium', 'desktop', { quality: 'medium' }, 1, { tier: 'medium', ...LIT });
  run(id, 'Low', 'desktop', { quality: 'low' }, 1, { tier: 'low', ...PLAIN });
  run(id, 'High with effects at 25% (lights off, grid on)', 'desktop', { quality: 'high' }, 0.25, { tier: 'high', ...GRID });
  run(id, 'phone, High', 'phone', { quality: 'high' }, 1, { tier: 'high', ...LIT });
}
if (tracks.includes('apex')) {
  run('apex', 'phone, Low', 'phone', { quality: 'low' }, 1, { tier: 'low', ...PLAIN });
  run('apex', 'High, reduced motion', 'desktop', { quality: 'high', reducedMotion: true }, 1, { tier: 'high', ...LIT });
  run('apex', 'High, world streaming off', 'desktop', { quality: 'high', worldStreaming: false }, 1, { tier: 'high', ...LIT });
  run('apex', 'High, particles off', 'desktop', { quality: 'high', particles: false }, 1, { tier: 'high', ...LIT });
  // Left to itself: the budget and the resolution move as the frame rate asks, and whatever they settle on must hold.
  run('apex', 'Auto, budget left to adapt', 'desktop', { quality: 'auto' }, 0, {});
}

/** Six moments of a track held still and drawn in different ways (see the top of the file). */
for (const id of tracks) {
  task('frames', `${id}, six held frames`, async () => {
    const { browser, page, noise } = await open('desktop', { quality: 'high' });
    const bad = [];
    const notes = [];
    try {
      await start(page, id);
      await autoplay(page, id);
      await page.evaluate(() => {
        const g = window.__gr;
        const render = g.render.bind(g);
        g.render = (s, beat, pulse) => { window.__last = [s, beat, pulse]; return render(s, beat, pulse); };
      });
      for (const share of [0.08, 0.25, 0.42, 0.6, 0.78, 0.93]) {
        const beat = Math.round(REFERENCE[id].beats * share);
        // Step the simulation to a beat and a half before, then let the game run up to it so that the track
        // around the player is half built ahead and breaking up behind, as it is in play.
        await page.evaluate((toggles, beat) => {
          const g = window.__gr; const s = g.sim;
          g.loop.stop();
          const step = Object.getPrototypeOf(s).step;
          let i = 0, held = false;
          while (!s.dead && !s.won && s.beat < beat - 1.5) { while (i < toggles.length && toggles[i] <= s.tick) { held = !held; i++; } s.setInput(held); step.call(s); }
          s.events.length = 0;
          g.transport.start(g.song, s.tick / 240, 0);
          g.camera.follow(s.x, s.y, 0, true);
          g.loop.start();
        }, REPLAYS[id], beat);
        await page.waitForFunction((b) => window.__gr.sim.beat >= b || window.__gr.sim.dead, { timeout: 60000, polling: 20 }, beat);
        const res = await page.evaluate(() => {
          const g = window.__gr; const r = g.renderer; const gl = r.gl;
          g.loop.stop(); g.transport.stop(0);
          if (g.sim.dead) return { dead: true };
          const w = r.width, h = r.height;
          const force = (lighting, grid) => {
            Object.defineProperty(r, 'lighting', { configurable: true, get: () => lighting, set() {} });
            Object.defineProperty(r, 'floorGrid', { configurable: true, get: () => grid, set() {} });
          };
          const free = () => { for (const k of ['lighting', 'floorGrid']) Object.defineProperty(r, k, { configurable: true, writable: true, enumerable: true, value: true }); };
          const shape = r.shape;
          /**
           * The lit rectangles of the frame, in pixels: where lighting is allowed to change the picture. In a scene
           * (3.0) these are the lit shapes and the scene's solids, not its scenery (48 and up), and also everything
           * under the scene's horizon: what lies under the track takes the light of play, by design.
           */
          let mask = null;
          let horizon = -1;
          const sky = r.sky;
          const draw = (mode) => {
            if (mode === 'single') r.shape = (...a) => { shape.apply(r, a); r.flush(); };
            else if (mode === 'mask') {
              mask = new Uint8Array(w * h);
              r.shape = (...a) => {
                const [sh, x, y, hw, hh, rot] = a;
                if (sh >= 8 && sh < 48) {
                  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
                  const ex = hw * c + hh * s, ey = hw * s + hh * c;
                  const x0 = Math.max(0, Math.floor((x - ex - r.camX) * r.camScale + w / 2) - 2), x1 = Math.min(w - 1, Math.ceil((x + ex - r.camX) * r.camScale + w / 2) + 2);
                  const y0 = Math.max(0, Math.floor((y - ey - r.camY) * r.camScale + h / 2) - 2), y1 = Math.min(h - 1, Math.ceil((y + ey - r.camY) * r.camScale + h / 2) + 2);
                  for (let yy = y0; yy <= y1; yy++) mask.fill(1, yy * w + x0, yy * w + x1 + 1);
                }
                shape.apply(r, a);
              };
              r.sky = (p) => { horizon = p.horizon; sky.call(r, p); };
            }
            g.render(...window.__last);
            delete r.shape;
            if (mode === 'mask') {
              delete r.sky;
              // Rows are counted from the bottom, as the pixels read back are.
              if (horizon > 0) mask.fill(1, 0, Math.min(h, Math.ceil(horizon) + 1) * w);
            }
            const px = new Uint8Array(w * h * 4);
            gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
          };
          /** Pixels that differ, and by how much at most; `outside` counts only those outside the lit rectangles. */
          const diff = (a, b, outside) => {
            let n = 0, max = 0;
            for (let i = 0; i < w * h; i++) {
              if (outside && mask[i]) continue;
              const k = i * 4;
              const d = Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2]));
              if (d > 0) { n++; if (d > max) max = d; }
            }
            return { n, max };
          };
          force(true, true);
          draw(''); draw('');   // let what a first drawing sets off (fragments, sparks) happen
          const full = draw('mask');
          const again = draw('');
          const single = draw('single');
          force(false, true);
          const nolight = draw('');
          // The same frame with every light reaching four times as far: tells a frame whose lights are simply out of
          // reach of anything lit (a jump high over the floor) from one where lighting does nothing.
          force(true, true);
          const light = r.light;
          r.light = (x, y, radius, ...rest) => light.call(r, x, y, radius * 4, ...rest);
          const wide = draw('');
          delete r.light;
          force(false, false);
          const plain = draw('');
          free();
          let lit = 0; for (let i = 0; i < mask.length; i++) lit += mask[i];
          const out = {
            beat: g.sim.beat, lights: 0, litShare: lit / mask.length, scene: horizon > 0,
            repeat: diff(full, again, false), single: diff(full, single, false),
            nolightOut: diff(full, nolight, true), plainOut: diff(full, plain, true),
            nolightIn: diff(full, nolight, false), plainIn: diff(nolight, plain, false),
            wideIn: diff(wide, nolight, false),
          };
          force(true, true); g.render(...window.__last); out.lights = r.lightCount; free();
          return out;
        });
        if (res.dead) { bad.push(`the reference run died on the way to beat ${beat}`); break; }
        const at = `beat ${beat}`;
        if (res.repeat.n) bad.push(`${at}: drawn twice, ${res.repeat.n} pixels differ (by up to ${res.repeat.max})`);
        if (res.single.n) bad.push(`${at}: drawn one shape at a time, ${res.single.n} pixels differ from the batched picture (by up to ${res.single.max})`);
        if (res.nolightOut.n) bad.push(`${at}: with lights off, ${res.nolightOut.n} pixels outside lit surfaces differ (by up to ${res.nolightOut.max})`);
        if (res.plainOut.n) bad.push(`${at}: with a plain floor and no lights, ${res.plainOut.n} pixels outside lit surfaces differ (by up to ${res.plainOut.max})`);
        // Where hardly any lit surface is in view (a stretch over open space) there may be nothing to change.
        let reach = '';
        if (res.litShare > 0.03 && res.lights > 0 && res.nolightIn.n === 0) {
          if (res.wideIn.n === 0) bad.push(`${at}: ${res.lights} lights changed nothing on the lit surfaces, even reaching four times as far`);
          else reach = ` (no light reaches a lit surface here; reaching four times as far they change ${res.wideIn.n} px)`;
        }
        // A scene has what lies under its track in place of the grid floor: there is no grid to change anything.
        if (!res.scene && res.litShare > 0.03 && res.plainIn.n === 0) bad.push(`${at}: the floor grid changed nothing`);
        if (res.scene && res.plainIn.n !== 0) bad.push(`${at}: in a scene, the floor grid changed ${res.plainIn.n} pixels`);
        notes.push(`${at}: ${res.lights} lights, lit surfaces ${(res.litShare * 100).toFixed(0)}% of the screen, lighting changes ${res.nolightIn.n} px${reach}, ${res.scene ? 'a scene, no grid' : `grid ${res.plainIn.n} px`}`);
        await page.evaluate(() => window.__gr.render(...window.__last));
        await page.screenshot({ path: join(outDir, 'frames', `${id}-${String(beat).padStart(3, '0')}.png`) });
      }
      for (const n of noise.slice(0, 3)) bad.push(`console: ${n}`);
      return { bad, info: notes.join('; ') };
    } finally { await browser.close(); }
  });
}

/** Play that is not one clean run. */
const flow = (name, id, size, settings, practice, body) => task('flows', name, async () => {
  const { browser, page, noise } = await open(size, settings);
  try {
    await start(page, id, practice);
    await watch(page);
    const bad = [];
    await body(page, bad);
    const m = await read(page);
    return { bad: [...always(m, noise), ...bad], info: `${m.attempts} attempts, ${line(m)}` };
  } finally { await browser.close(); }
});
const reach = (page, beat) => page.waitForFunction((b) => window.__gr.sim.beat >= b, { timeout: 120000, polling: 50 }, beat);
for (const [label, size, settings] of [['High', 'desktop', { quality: 'high' }], ['Low', 'desktop', { quality: 'low' }], ['phone, High', 'phone', { quality: 'high' }]]) {
  flow(`deaths and restarts with nobody at the controls, ${label}`, 'apex', size, settings, false, async (page, bad) => {
    await sleep(25000);
    const n = await page.evaluate(() => window.__rg.attempts.size);
    if (n < 4) bad.push(`only ${n} attempts in 25 s`);
  });
}
flow('practice: dying and coming back at a checkpoint', 'quantum', 'desktop', { quality: 'high' }, true, async (page, bad) => {
  await autoplay(page, 'quantum');
  await reach(page, 24);
  await hands(page);
  await sleep(22000);
  const s = await page.evaluate(() => ({ attempts: window.__rg.attempts.size, beat: window.__gr.sim.beat, phase: window.__gr.state.phase }));
  if (s.attempts < 3) bad.push(`only ${s.attempts} attempts from the checkpoint`);
  if (s.beat < 8) bad.push(`came back at beat ${s.beat.toFixed(1)}, not at a checkpoint`);
});
flow('a pause with the tab hidden, then on to the end', 'velocity', 'desktop', { quality: 'high' }, false, async (page, bad) => {
  await autoplay(page, 'velocity');
  await reach(page, 16);
  const hide = (hidden) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  const state = () => page.evaluate(() => { const g = window.__gr; const st = g.world.stream; return JSON.stringify({ tick: g.sim.tick, F: st.F, G: st.G, D: st.D, prepared: st.stats.prepared, resets: st.stats.resets }); });
  await page.evaluate(() => window.__gr.pause());
  const before = await state();
  await hide(true); await sleep(5000); await hide(false); await sleep(1500);
  const after = await state();
  if (before !== after) bad.push(`something moved during the pause: ${before} → ${after}`);
  if (await page.evaluate(() => window.__gr.state.phase) !== 'paused') bad.push('the game did not stay paused');
  await page.evaluate(() => window.__gr.resume());
  await page.waitForFunction(() => window.__gr.sim.won || window.__gr.sim.dead, { timeout: 240000, polling: 200 });
  const s = await page.evaluate(() => ({ won: window.__gr.sim.won, tick: window.__gr.sim.tick }));
  if (!s.won || s.tick !== REFERENCE.velocity.tick) bad.push(`after the pause the run ended at step ${s.tick}, won ${s.won}; expected a clear at ${REFERENCE.velocity.tick}`);
});
flow('a restart in the middle of a run, and one from the pause menu', 'overdrive', 'desktop', { quality: 'high' }, false, async (page, bad) => {
  await autoplay(page, 'overdrive');
  await reach(page, 20);
  const fresh = async (how) => {
    await page.waitForFunction(() => window.__gr.state.phase === 'running' && window.__gr.sim.beat < 6, { timeout: 20000, polling: 50 }).catch(() => bad.push(`${how}: the run did not start again`));
    const s = await page.evaluate(() => { const g = window.__gr; return { used: g.sim.used.reduce((n, v) => n + v, 0), dead: g.sim.dead, D: g.world.stream.D, x: g.sim.x }; });
    if (s.dead) bad.push(`${how}: the new attempt began dead`);
    if (s.D > s.x) bad.push(`${how}: the track is still broken up to x=${s.D.toFixed(1)}, ahead of the player at ${s.x.toFixed(1)}`);
  };
  await page.evaluate(() => window.__gr.restart());
  await fresh('restart in mid-run');
  await reach(page, 14);
  await page.evaluate(() => { window.__gr.pause(); });
  await sleep(800);
  await page.evaluate(() => window.__gr.restart());
  await fresh('restart from the pause menu');
  await page.waitForFunction(() => window.__gr.sim.won || window.__gr.sim.dead, { timeout: 240000, polling: 200 });
  const s = await page.evaluate(() => ({ won: window.__gr.sim.won, tick: window.__gr.sim.tick }));
  if (!s.won || s.tick !== REFERENCE.overdrive.tick) bad.push(`the third attempt ended at step ${s.tick}, won ${s.won}; expected a clear at ${REFERENCE.overdrive.tick}`);
});
flow('two laps of one track on one page', 'genesis', 'desktop', { quality: 'high' }, false, async (page, bad) => {
  await autoplay(page, 'genesis');
  const heaps = [];
  for (let lap = 1; lap <= 2; lap++) {
    await page.waitForFunction(() => window.__gr.sim.won || window.__gr.sim.dead, { timeout: 240000, polling: 200 });
    await sleep(800);
    const s = await page.evaluate(() => { if (window.gc) window.gc(); return { won: window.__gr.sim.won, tick: window.__gr.sim.tick, heap: performance.memory?.usedJSHeapSize ?? 0, pool: window.__gr.world.stream.stats.pool }; });
    if (!s.won || s.tick !== REFERENCE.genesis.tick) bad.push(`lap ${lap} ended at step ${s.tick}, won ${s.won}`);
    heaps.push(s.heap);
    if (lap < 2) {
      await page.evaluate(() => window.__gr.restart());
      await page.waitForFunction(() => !window.__gr.sim.won && window.__gr.state.phase === 'running', { timeout: 20000, polling: 100 });
    }
  }
  if (heaps[1] > heaps[0] * 1.15 + 1048576) bad.push(`the heap grew from ${(heaps[0] / 1048576).toFixed(1)} to ${(heaps[1] / 1048576).toFixed(1)} MB over a lap`);
});

// ── Run ─────────────────────────────────────────────────────────────────────
for (const need of ['genesis', 'velocity', 'overdrive', 'quantum', 'apex']) if (!REFERENCE[need] && tasks.some((t) => t.part === 'flows')) { console.error('The flows need every track: leave --tracks out, or use --only runs or frames.'); process.exit(2); }
console.log(`${tasks.length} checks, ${jobs} at a time, against ${base}`);
let next = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: jobs }, async () => {
  while (next < tasks.length) {
    const t = tasks[next++];
    let out;
    try { out = await t.fn(); } catch (e) { out = { bad: [`the script could not get through it: ${String(e.message ?? e).split('\n')[0]}`], info: '' }; }
    results.push({ ...t, ...out });
    console.log(`${out.bad.length ? 'FAIL' : 'ok  '} ${t.part}: ${t.name}${out.info ? `\n       ${out.info}` : ''}${out.bad.map((b) => `\n       ✗ ${b}`).join('')}`);
  }
}));
if (server) await server.close();
const failed = results.filter((r) => r.bad.length);
const order = new Map(tasks.map((t, i) => [t, i]));
results.sort((a, b) => order.get(tasks.find((t) => t.name === a.name && t.part === a.part)) - order.get(tasks.find((t) => t.name === b.name && t.part === b.part)));
writeFileSync(join(outDir, 'report.md'), `# Regression pass\n\n${results.length} checks, ${failed.length} failed, ${((Date.now() - t0) / 60000).toFixed(1)} minutes, ${jobs} at a time.\n\n` +
  ['runs', 'frames', 'flows'].map((part) => {
    const rs = results.filter((r) => r.part === part);
    return rs.length ? `## ${part}\n\n${rs.map((r) => `- ${r.bad.length ? '**FAILED**' : 'ok'}: ${r.name}${r.info ? `  \n  ${r.info}` : ''}${r.bad.map((b) => `  \n  ✗ ${b}`).join('')}`).join('\n')}\n` : '';
  }).join('\n'));
console.log(failed.length ? `\n${failed.length} of ${results.length} checks failed. The report is in ${outDir}.` : `\n${results.length} checks, all passed. The report is in ${outDir}.`);
process.exit(failed.length ? 1 : 0);
