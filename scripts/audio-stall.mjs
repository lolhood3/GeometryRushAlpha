/**
 * Where the time goes when the music stumbles: a study, not a pass-or-fail check.
 *
 *   npm run audio:stall                               # every condition, a few runs of each
 *   npm run audio:stall -- --only music,game,load2    # fewer conditions
 *   npm run audio:stall -- --runs 3 --seconds 30      # runs of each, seconds of music in each
 *   npm run audio:stall -- --json stall.json          # everything measured
 *
 * WHY. The live check (`npm run audio:live`) now and then saw a note given up as too late, a frame in which the
 * game's clock read far from the audio clock, a hole in a recording. Such a thing is either the machine (the
 * browser was not given the processor) or the game (its scheduling is wrong, or it keeps its own thread busy too
 * long). Making the limits wider settles neither. This script watches four clocks at once and says which it was:
 *
 *   - the page's main thread: how long between two runs of a 10 ms timer, between two frames, and every task the
 *     browser reports as long. The music is scheduled from this thread;
 *   - the audio thread: when each block of 128 samples was produced, by the wall clock, and whether the frame
 *     counter ever jumped. Sound that is already scheduled is played from this thread, whatever the page does;
 *   - the machine: from /proc/stat, how busy the processors were and how much time the host took from this
 *     machine (steal), five times a second; and how late this script's own timer ran, which no page can cause;
 *   - the music player's own account: the least scheduled sound it had left, the longest it waited, what it gave up.
 *
 * The conditions: the music alone (the listening room, no picture); the game at its plainest; the game at its
 * heaviest; the game with one, two, four and eight other programs fighting for the processors; the game with this
 * project's own type check and tests running alongside; the game while the live check renders its reference in
 * the same page (does the check disturb what it measures?); and the page's own thread blocked on purpose for a
 * known time, which shows exactly how long a stall the scheduler survives.
 *
 * Every event is then attributed: MACHINE (this script's timer was late at the same moment, or the host stole
 * time), CONTENTION (both processors were busy and the page reported no work of its own that long), PAGE (the
 * page itself ran one task that long while a processor stood idle), or NOT EXPLAINED.
 *
 * Linux only for the processor figures (elsewhere they are left out and nothing is attributed to the machine).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const RUNS = Number(opt('runs') ?? 0);
const SECONDS = Number(opt('seconds') ?? 30);
const only = opt('only')?.split(',');
const jsonOut = opt('json');
const TRACK = opt('track') ?? 'apex';

const chrome = process.env.CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));
if (!chrome) { console.error('No Chrome or Chromium found. Set CHROME_PATH.'); process.exit(2); }

const { createServer } = await import('vite');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, cacheDir: 'node_modules/.vite-audio', logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const { REPLAYS } = await server.ssrLoadModule('/src/game/levels/replays.ts');
const { LOOKAHEAD, SCHEDULE_MS } = await server.ssrLoadModule('/src/engine/audio/music.ts');
const root = typeof process.getuid === 'function' && process.getuid() === 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── The machine ────────────────────────────────────────────────────────────────────────────────────────────────
const hasProc = existsSync('/proc/stat');
const cpuNow = () => {
  if (!hasProc) return null;
  const f = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  return { busy: f[0] + f[1] + f[2] + f[5] + f[6], idle: f[3] + f[4], steal: f[7] ?? 0 };
};
/** [wall ms, share of the processors busy, share stolen by the host, how late this script's 50 ms timer ran (ms)] */
let machine = [];
{
  let last = cpuNow(), lastAt = Date.now(), lagMax = 0, tick = Date.now();
  setInterval(() => { const n = Date.now(); lagMax = Math.max(lagMax, n - tick - 50); tick = n; }, 50).unref();
  setInterval(() => {
    const c = cpuNow(), n = Date.now();
    if (c && last) {
      const all = (c.busy - last.busy) + (c.idle - last.idle) + (c.steal - last.steal) || 1;
      machine.push([n, (c.busy - last.busy) / all, (c.steal - last.steal) / all, lagMax, lastAt]);
    } else machine.push([n, NaN, NaN, lagMax, lastAt]);
    last = c; lastAt = n; lagMax = 0;
  }, 200).unref();
}
const machineAt = (wall, before = 600, after = 250) => {
  const rows = machine.filter((m) => m[0] >= wall - before && m[4] <= wall + after);
  if (!rows.length) return { busy: NaN, steal: NaN, lag: 0 };
  return { busy: Math.max(...rows.map((m) => m[1])), steal: Math.max(...rows.map((m) => m[2])), lag: Math.max(...rows.map((m) => m[3])) };
};

// ── In the page ────────────────────────────────────────────────────────────────────────────────────────────────
const PROBE = `(() => {
  const P = window.__probe = { timer: [], timerMax: 0, timerN: 0, raf: [], rafMax: 0, rafN: 0, rafSum: 0, long: [], audio: null, late: [], clock: [], plays: [], t0: Date.now() };
  let lt = performance.now();
  setInterval(() => { const n = performance.now(), g = n - lt; lt = n; P.timerN++; if (g > P.timerMax) P.timerMax = g; if (g > 60) P.timer.push([Date.now(), g]); }, 10);
  let lr = 0;
  const f = (n) => { if (lr) { const g = n - lr; P.rafN++; P.rafSum += g; if (g > P.rafMax) P.rafMax = g; if (g > 60) P.raf.push([Date.now(), g]); } lr = n; requestAnimationFrame(f); };
  requestAnimationFrame(f);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push([performance.timeOrigin + e.startTime + e.duration, e.duration]); }).observe({ entryTypes: ['longtask'] }); } catch (e) { P.noLong = true; }
  P.reset = () => { P.timer = []; P.timerMax = 0; P.timerN = 0; P.raf = []; P.rafMax = 0; P.rafN = 0; P.rafSum = 0; P.long = []; P.late = []; P.clock = []; P.audio = null; P.t0 = Date.now(); if (P.node) P.node.port.postMessage('reset'); };
  P.watch = async (ctx) => {
    const src = 'class W extends AudioWorkletProcessor { constructor() { super(); this.z(); this.port.onmessage = () => this.z(); }' +
      ' z() { this.last = 0; this.lastF = -1; this.n = 0; this.max = 0; this.stale = 0; this.ahead = 0; this.late = []; this.t0 = 0; this.f0 = 0; this.hist = [0, 0, 0, 0, 0, 0]; this.dMin = 1e18; this.dMax = -1e18; }' +
      // d: how late this block is by the wall clock, against the frame it is for. Its spread over a run is how unevenly the audio clock advances.
      ' process() { const w = Date.now(), f = currentFrame;' +
      ' if (this.lastF >= 0) { if (f === this.lastF) this.stale++; else { if (f !== this.lastF + 128) this.ahead += (f - this.lastF) / 128 - 1; const d = w - f / sampleRate * 1000; if (d < this.dMin) this.dMin = d; if (d > this.dMax) this.dMax = d; }' +
      ' const g = w - this.last; if (g > this.max) this.max = g; this.hist[g < 2 ? 0 : g < 8 ? 1 : g < 13 ? 2 : g < 25 ? 3 : g < 50 ? 4 : 5]++; if (g >= 25) this.late.push([w, g]); } else { this.t0 = w; this.f0 = f; }' +
      ' this.last = w; this.lastF = f; if (++this.n % 172 === 0) { this.port.postMessage({ n: this.n, max: this.max, stale: this.stale, ahead: this.ahead, late: this.late, t0: this.t0, f0: this.f0, w, f, hist: this.hist, spread: this.dMax - this.dMin }); this.late = []; } return true; } }' +
      ' registerProcessor("gr-watch", W);';
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    P.node = new AudioWorkletNode(ctx, 'gr-watch', { numberOfInputs: 1, numberOfOutputs: 0 });
    P.node.port.onmessage = (e) => { const d = e.data; for (const l of d.late) P.late.push(l); d.late = null; P.audio = d; };
    const keep = new ConstantSourceNode(ctx, { offset: 0 }); keep.connect(P.node); keep.start();
    P.rate = ctx.sampleRate; P.base = ctx.baseLatency; P.out = ctx.outputLatency;
  };
})();`;

const { mid } = await import('./visual/profiles.mjs');
const profileFor = (quality) => {
  const p = JSON.parse(JSON.stringify(mid));
  for (const l of Object.values(p.levels)) { l.completed = true; l.best = 100; l.completions = Math.max(1, l.completions); }
  p.settings = { ...p.settings, quality, particles: quality !== 'low', sfx: 0.8, music: 0.8, master: 0.8, muted: false, shake: quality !== 'low', flashes: quality !== 'low', autoRetry: true };
  return JSON.stringify(p);
};

async function open(width, height, url, profile) {
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: 'shell', protocolTimeout: 300000,
    args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars',
      ...(root || process.env.CI ? ['--no-sandbox'] : []), ...(process.env.CHROME_ARGS ?? '').split(/\s+/).filter(Boolean)],
  });
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.evaluateOnNewDocument(PROBE);
  if (profile) await page.evaluateOnNewDocument((p) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('geometry_rush_v2_profile', p); }, profile);
  await page.goto(url, { waitUntil: 'load' });
  return { browser, page, errors };
}

/** Other programs that want a processor each, for as long as `fn` runs. */
async function withLoad(n, fn) {
  const kids = [];
  for (let i = 0; i < n; i++) kids.push(spawn(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }));
  if (n) await sleep(300);
  try { return await fn(); } finally { for (const k of kids) k.kill('SIGKILL'); if (n) await sleep(300); }
}

/** The project's own tools running alongside, over and over, for as long as `fn` runs: what a development machine does. */
async function withTools(fn) {
  let on = true;
  const loop = async (cmd, args) => { while (on) await new Promise((r) => { const k = spawn(cmd, args, { stdio: 'ignore' }); kids.add(k); k.on('exit', () => { kids.delete(k); r(); }); }); };
  const kids = new Set();
  const a = loop('npx', ['tsc', '--noEmit']), b = loop('npm', ['test', '--silent']);
  await sleep(500);
  try { return await fn(); } finally { on = false; for (const k of kids) k.kill('SIGKILL'); await Promise.all([a, b]); await sleep(500); }
}

/** What the page measured since its last reset, with the music player's own account. */
const collect = (page, where) => page.evaluate((where) => {
  const P = window.__probe;
  const m = where === 'listen' ? window.__listen.music : window.__gr.music;
  return { timer: P.timer, timerMax: P.timerMax, raf: P.raf, rafMax: P.rafMax, rafMean: P.rafN ? P.rafSum / P.rafN : 0, long: P.long, noLong: !!P.noLong, audio: P.audio, late: P.late, clock: P.clock, plays: P.plays, rate: P.rate,
    base: P.base, out: P.out, t0: P.t0, t1: Date.now(), skipped: m.skipped, marginMin: m.marginMin, waitMax: m.waitMax, lastStall: m.lastStall, lastStallAt: m.lastStallAt };
}, where);

/** The game, a level played by the recorded run, the clocks written down each frame. */
async function gameRun(quality, w, h, seconds, own = false) {
  const { browser, page, errors } = await open(w, h, base, profileFor(quality));
  try {
    await page.waitForSelector('.title', { timeout: 60000 });
    await sleep(800);
    for (let i = 0; i < 6 && !(await page.$('.menu-item')); i++) { await page.keyboard.press('Enter'); await page.waitForSelector('.menu-item', { timeout: 2500 }).catch(() => {}); }
    await page.waitForFunction(() => window.__gr && window.__gr.audio.running, { timeout: 20000 });
    await page.evaluate(async () => {
      const g = window.__gr, P = window.__probe;
      await P.watch(g.audio.ctx);
      const play = g.music.play.bind(g.music);
      g.music.play = (...a) => { const t = performance.now(); const r = play(...a); P.plays.push(performance.now() - t); return r; };
      g.onFrame(() => {
        const t = g.transport;
        if (g.state.mode !== 'play' || g.state.phase !== 'running' || !t.usingAudio || g.sim.dead || g.sim.won) return;
        const perf = performance.now();
        const ots = g.audio.ctx.getOutputTimestamp ? g.audio.ctx.getOutputTimestamp() : null;
        // `timeAt` without its update: reading the clock must not move it (the live check's `time()` did).
        P.clock.push([perf, g.audio.ctx.currentTime, t.timeAt(perf / 1000), g.music.origin, g.audio.latency, g.sim.tick / 240, ots ? ots.contextTime : NaN, ots ? ots.performanceTime : NaN]);
      });
    });
    await sleep(1200);
    await page.evaluate((id) => window.__grUi.play(id, false), TRACK);
    await page.waitForSelector('.hud', { timeout: 20000 });
    await page.evaluate((toggles) => {
      const s = window.__gr.sim;
      const step = s.step.bind(s);
      s.step = function () { let held = false; for (let i = 0; i < toggles.length && toggles[i] <= s.tick; i++) held = !held; s.setInput(held); return step(); };
    }, REPLAYS[TRACK]);
    // From the moment the level is on screen: its start is part of what a player gets.
    await page.evaluate(() => window.__probe.reset());
    if (own) {
      // What the live check does in the page to get its reference: a render of the song and its conversion to text,
      // while the game and its music run on. Does that alone hold the page's thread long enough to cost a note?
      await sleep(6000);
      await page.evaluate(() => window.__probe.reset());
      await page.evaluate(async (id) => {
        const { renderSong } = await import('/src/engine/audio/offline.ts');
        const { getSong } = await import('/src/game/music/songs.ts');
        const r = await renderSong(getSong(id), { rate: 44100, from: 0, seconds: 7.4 });
        const pcm = new Int16Array(r.left.length);
        for (let k = 0; k < pcm.length; k++) pcm[k] = Math.max(-32767, Math.min(32767, Math.round((r.left[k] + r.right[k]) * 0.5 * 32767)));
        const b = new Uint8Array(pcm.buffer); let str = ''; for (let k = 0; k < b.length; k += 8192) str += String.fromCharCode(...b.subarray(k, k + 8192));
        return btoa(str).length;
      }, TRACK);
      await sleep(1500);
    } else await sleep(seconds * 1000);
    const got = await collect(page, 'game');
    got.errors = errors;
    return got;
  } finally { await browser.close(); }
}

/** The listening room: the music and nothing else. `blocks` holds the page's thread still for those times (ms). */
async function musicRun(seconds, blocks = null) {
  const { browser, page, errors } = await open(900, 600, `${base}?listen`, null);
  try {
    await page.waitForFunction(() => window.__listen, { timeout: 30000 });
    const index = ['genesis', 'velocity', 'overdrive', 'quantum', 'apex', 'eclipse'].indexOf(TRACK);
    await page.evaluate(async (index) => {
      const L = window.__listen, P = window.__probe;
      await L.audio.unlock();
      await P.watch(L.audio.ctx);
      const play = L.music.play.bind(L.music);
      L.music.play = (...a) => { const t = performance.now(); const r = play(...a); P.plays.push(performance.now() - t); return r; };
      await new Promise((r) => setTimeout(r, 1200));
      await L.start(L.rows[index], 0);
    }, index);
    await sleep(600);
    await page.evaluate(() => window.__probe.reset());
    if (!blocks) {
      await sleep(seconds * 1000);
      const got = await collect(page, 'listen');
      got.errors = errors;
      return got;
    }
    const out = [];
    for (const ms of blocks) {
      await sleep(1500);
      const r = await page.evaluate(async (ms, LOOK) => {
        const m = window.__listen.music, P = window.__probe;
        // Start from a run of the scheduler, so that the stall is measured from a known state.
        const before = m.skipped;
        m.marginMin = LOOK; m.waitMax = 0;
        await new Promise((r) => setTimeout(r, 200));
        const calm = { margin: m.marginMin, wait: m.waitMax };
        m.marginMin = LOOK; m.waitMax = 0;
        const lateBefore = P.late.length, a0 = P.audio ? P.audio.stale : 0, n0 = P.audio ? P.audio.n - (P.audio.f - P.audio.f0) / 128 : 0;
        const end = performance.now() + ms;
        while (performance.now() < end) { /* the page's thread stands still */ }
        await new Promise((r) => setTimeout(r, 400));
        return { ms, calm, skipped: m.skipped - before, margin: m.marginMin, wait: m.waitMax, stall: m.skipped > before ? m.lastStall : 0, audioLate: P.late.slice(lateBefore), stale: (P.audio ? P.audio.stale : 0) - a0, lost: P.audio ? n0 - (P.audio.n - (P.audio.f - P.audio.f0) / 128) : NaN, audioMax: P.audio ? P.audio.max : NaN };
      }, ms, LOOKAHEAD);
      out.push(r);
    }
    return { blocks: out, errors, stepMs: 15000 / (await page.evaluate((i) => window.__listen.rows[i].song.bpm, index)) };
  } finally { await browser.close(); }
}

// ── What it all means ──────────────────────────────────────────────────────────────────────────────────────────
const quant = (xs, q) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

/** Why the page's thread stood still at `wall` for `ms`: from what the machine and the page reported for that moment. */
function attribute(wall, ms, run, loaded, needsOwn = true) {
  const m = machineAt(wall, ms + 400);
  if (m.lag >= Math.max(40, ms * 0.3) || m.steal >= 0.1) return 'machine';
  if (loaded) return 'contention';
  const own = run.long.some(([end, d]) => d >= ms * 0.6 && end >= wall - 60 && end - d <= wall + 60);
  if (needsOwn && own) return 'page';
  if (m.busy >= 0.9) return 'contention';
  return hasProc ? 'unexplained' : 'unknown';
}

function summarise(name, run, loaded) {
  const span = (run.t1 - run.t0) / 1000;
  const rows = machine.filter((m) => m[0] >= run.t0 && m[0] <= run.t1);
  const busy = rows.reduce((s, m) => s + m[1], 0) / (rows.length || 1), steal = rows.reduce((s, m) => s + m[2], 0) / (rows.length || 1), lag = Math.max(0, ...rows.map((m) => m[3]));
  const a = run.audio;
  // How far the audio clock fell behind the wall clock over the run: sound that was not produced in time.
  const audioBehind = a ? (a.w - a.t0) - (a.f - a.f0) / run.rate * 1000 : NaN;
  const events = [];
  for (const [wall, g] of run.timer) events.push({ kind: 'timer', wall, ms: g, why: attribute(wall, g, run, loaded) });
  const audioLate = run.late.map(([wall, g]) => ({ kind: 'audio', wall, ms: g, why: attribute(wall, g, run, loaded, false) }));
  // Blocks the audio thread did not produce at all: the frame counter moved on by more than the blocks that ran.
  const lost = a ? (a.f - a.f0) / 128 + 1 - a.n : NaN;
  // The clocks, frame by frame.
  let clock = null;
  if (run.clock.length > 30) {
    const raw = [], lag = [], fine = [];
    // The audio clock between two of its own steps: the browser's pairing of an audio time with a time of the page's clock.
    const offs = run.clock.filter((c) => Number.isFinite(c[6]) && c[7] > 0).map((c) => c[1] - (c[6] + (c[0] - c[7]) / 1000));
    const off = quant(offs, 0.5);
    for (const c of run.clock) {
      const audio = c[1] - c[3] - c[4];
      raw.push((c[2] - audio) * 1000);
      lag.push((c[2] - c[5]) * 1000);
      if (Number.isFinite(off) && c[7] > 0) fine.push((c[2] - (c[6] + (c[0] - c[7]) / 1000 + off - c[3] - c[4])) * 1000);
    }
    const abs = (xs) => xs.map(Math.abs);
    clock = { frames: run.clock.length, rawMean: abs(raw).reduce((s, x) => s + x, 0) / raw.length, rawP99: quant(abs(raw), 0.99), rawWorst: Math.max(...abs(raw)),
      fineMean: fine.length ? abs(fine).reduce((s, x) => s + x, 0) / fine.length : NaN, fineP99: quant(abs(fine), 0.99), fineWorst: fine.length ? Math.max(...abs(fine)) : NaN, fineN: fine.length,
      lagMin: Math.min(...lag), lagMax: Math.max(...lag) };
  }
  return { name, t0: run.t0, span, busy, steal, lag, timerMax: run.timerMax, rafMean: run.rafMean, rafMax: run.rafMax, longMax: Math.max(0, ...run.long.map((l) => l[1])), longN: run.long.length,
    audioMax: a ? a.max : NaN, audioHist: a ? a.hist : null, audioBehind, stale: a ? a.stale : 0, lost, spread: a ? a.spread : NaN, skipped: run.skipped, marginMin: run.marginMin, waitMax: run.waitMax, lastStall: run.lastStall,
    playMs: run.plays, events, audioLate, clock, errors: run.errors, base: run.base, out: run.out };
}

const CONDITIONS = {
  music: { runs: 3, what: 'the music alone (listening room, no picture)', run: () => musicRun(SECONDS) },
  game: { runs: 4, what: 'the game at its plainest (Low, 480 × 270)', run: () => gameRun('low', 480, 270, SECONDS) },
  'game-high': { runs: 2, what: 'the game at its heaviest (High, 1366 × 768, software renderer)', run: () => gameRun('high', 1366, 768, SECONDS) },
  'music-load4': { runs: 2, what: 'the music alone, four other programs busy', run: () => withLoad(4, () => musicRun(SECONDS)) },
  load1: { runs: 2, what: 'the game at its plainest, one other program busy', run: () => withLoad(1, () => gameRun('low', 480, 270, SECONDS)) },
  load2: { runs: 3, what: 'the game at its plainest, two other programs busy', run: () => withLoad(2, () => gameRun('low', 480, 270, SECONDS)) },
  load4: { runs: 3, what: 'the game at its plainest, four other programs busy', run: () => withLoad(4, () => gameRun('low', 480, 270, SECONDS)) },
  load8: { runs: 2, what: 'the game at its plainest, eight other programs busy', run: () => withLoad(8, () => gameRun('low', 480, 270, SECONDS)) },
  tools: { runs: 3, what: 'the game at its plainest, the project\'s type check and tests running alongside', run: () => withTools(() => gameRun('low', 480, 270, SECONDS)) },
  reference: { runs: 3, what: 'the game at its plainest, while the live check renders its reference in the same page', run: () => gameRun('low', 480, 270, SECONDS, true) },
};

const report = { lookahead: LOOKAHEAD, scheduleMs: SCHEDULE_MS, track: TRACK, seconds: SECONDS, processors: (await import('node:os')).cpus().length, conditions: {}, blocks: null };
const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
console.log(`Look-ahead ${LOOKAHEAD * 1000} ms, scheduler every ${SCHEDULE_MS} ms, ${report.processors} processors, ${TRACK}, ${SECONDS} s a run.\n`);

for (const [name, c] of Object.entries(CONDITIONS)) {
  if (only && !only.includes(name)) continue;
  const n = RUNS || c.runs;
  console.log(`── ${name}: ${c.what}`);
  report.conditions[name] = { what: c.what, runs: [] };
  for (let i = 0; i < n; i++) {
    let s;
    try { s = summarise(name, await c.run(), /load|tools/.test(name)); } catch (e) { console.log(`   run ${i + 1}: could not be made (${String(e.message).split('\n')[0]})`); continue; }
    report.conditions[name].runs.push(s);
    console.log(`   run ${i + 1}: processors ${f(s.busy * 100, 0)}% busy, stolen ${f(s.steal * 100, 1)}%, this script's timer up to ${f(s.lag, 0)} ms late`);
    console.log(`      page: timer gap up to ${f(s.timerMax, 0)} ms, frames ${f(s.rafMean)} ms on average and up to ${f(s.rafMax, 0)}, ${s.longN} long tasks (longest ${f(s.longMax, 0)} ms)`);
    console.log(`      audio thread: block gap up to ${f(s.audioMax, 0)} ms, ${s.audioLate.length} of 25 ms or more, ${f(s.lost, 0)} blocks not produced, frame counter read stale ${s.stale} times; the audio clock wobbles ${f(s.spread, 0)} ms against the wall clock (it advances ${f(s.base * 1000, 0)} ms at a time) and is ${f(s.audioBehind, 0)} ms behind it at the end`);
    console.log(`      music: ${s.skipped} notes' steps given up, least look-ahead left ${f(s.marginMin * 1000, 0)} ms, scheduler waited up to ${f(s.waitMax * 1000, 0)} ms${s.playMs.length ? `, starting it took ${s.playMs.map((x) => f(x, 0)).join(', ')} ms` : ''}`);
    if (s.clock) console.log(`      clocks over ${s.clock.frames} frames: transport against it as read ${f(s.clock.rawMean, 2)} mean, ${f(s.clock.rawP99)} at 99 in 100, ${f(s.clock.rawWorst)} worst; against it between its steps ${f(s.clock.fineMean, 2)} mean, ${f(s.clock.fineP99)}, ${f(s.clock.fineWorst)} worst; simulation ${f(s.clock.lagMin)} to ${f(s.clock.lagMax)} ms behind`);
    for (const e of [...s.events, ...s.audioLate].sort((a, b) => b.ms - a.ms).slice(0, 4)) console.log(`      ${e.kind === 'timer' ? 'page stood still' : 'audio block late'} ${f(e.ms, 0)} ms at ${f((e.wall - s.t0) / 1000, 1)} s: ${e.why}`);
    if (s.errors?.length) console.log(`      the page threw: ${s.errors[0]}`);
  }
}

if (!only || only.includes('block')) {
  console.log('── block: the page\'s own thread held still on purpose (the music alone)');
  const list = [50, 100, 150, 200, 240, 260, 280, 300, 320, 340, 380, 450, 600];
  try {
    const r = await musicRun(0, list);
    report.blocks = r;
    for (const b of r.blocks) console.log(`   ${String(b.ms).padStart(4)} ms: ${b.skipped} steps given up${b.skipped ? ` (the player's account: ${f(b.stall * 1000, 0)} ms)` : ''}, look-ahead left ${f(b.margin * 1000, 0)} ms (calm: ${f(b.calm.margin * 1000, 0)}), scheduler waited ${f(b.wait * 1000, 0)} ms; audio thread: ${b.audioLate.length} blocks 25 ms late, frame counter read stale ${b.stale} times, ${f(b.lost, 0)} blocks not produced`);
  } catch (e) { console.log(`   could not be made (${String(e.message).split('\n')[0]})`); }
}

// ── The account ────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\n── Account');
const tally = {};
for (const [name, c] of Object.entries(report.conditions)) {
  const t = tally[name] = { runs: c.runs.length, skipped: 0, waitMax: 0, marginMin: Infinity, why: {}, audioLate: 0, lost: 0, spread: 0, audioWhy: {}, clockWorst: 0, fineWorst: 0, lagMin: Infinity };
  for (const s of c.runs) {
    t.skipped += s.skipped; t.waitMax = Math.max(t.waitMax, s.waitMax); t.marginMin = Math.min(t.marginMin, s.marginMin); t.audioLate += s.audioLate.length; t.lost += s.lost; t.spread = Math.max(t.spread, s.spread);
    if (s.clock) { t.clockWorst = Math.max(t.clockWorst, s.clock.rawWorst); t.fineWorst = Math.max(t.fineWorst, s.clock.fineWorst); t.lagMin = Math.min(t.lagMin, s.clock.lagMin); }
    for (const e of s.events) t.why[e.why] = (t.why[e.why] ?? 0) + 1;
    for (const e of s.audioLate) t.audioWhy[e.why] = (t.audioWhy[e.why] ?? 0) + 1;
  }
  const list = (o) => Object.entries(o).map(([k, v]) => `${v} ${k}`).join(', ') || 'none';
  console.log(`   ${name.padEnd(12)} ${t.runs} runs: ${t.skipped} steps given up; scheduler waited up to ${f(t.waitMax * 1000, 0)} ms, least look-ahead ${f(t.marginMin * 1000, 0)} ms; page stalls over 60 ms: ${list(t.why)}; audio blocks 25 ms late: ${list(t.audioWhy)}; blocks not produced ${f(t.lost, 0)}; audio clock wobble up to ${f(t.spread, 0)} ms${t.clockWorst ? `, transport up to ${f(t.clockWorst)} ms from it, simulation at most ${f(-t.lagMin, 2)} ms ahead` : ''}`);
}
report.tally = tally;
// A step given up although the scheduler never waited as long as the look-ahead would be a fault of the scheduling itself.
let fault = 0;
for (const c of Object.values(report.conditions)) for (const s of c.runs) if (s.skipped > 0 && s.waitMax < LOOKAHEAD - 0.06) fault++;
console.log(`   runs in which a step was given up although the scheduler had not waited ${f((LOOKAHEAD - 0.06) * 1000, 0)} ms: ${fault}${fault ? '  ← a fault of the scheduling itself' : ' (none: every loss follows a stall longer than the look-ahead)'}`);
report.faults = fault;
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report));
await server.close();
process.exit(0);
