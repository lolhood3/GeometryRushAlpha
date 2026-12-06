/**
 * The music as the browser actually plays it while the game runs, checked against the game's own clock.
 *
 *   npm run audio:live                       # every track's start, and the full set of situations on one track
 *   npm run audio:live -- --deep apex        # which track gets the full set (default: the first)
 *   npm run audio:live -- --no-reference     # without the comparison (for a tree that has no offline renderer)
 *   npm run audio:live -- --tracks genesis   # fewer tracks
 *   npm run audio:live -- --out audio-check  # also write what was captured as WAV files, to be listened to
 *
 * WHAT THIS DOES. It opens the game in a real browser with a real-time audio context (not an offline render),
 * taps the signal at the point where it leaves the page for the sound card, and plays: a first start, a pause and
 * a resume, a restart, a crash and its retry, a practice run restored from a checkpoint, and a start from a later
 * part. A track that has no level yet is played by itself on the game's transport, from its beginning and from
 * inside. From the captured samples and the game's clocks it checks:
 *
 *   - THAT WHAT SOUNDS IS THE SONG, WHERE THE GAME'S CLOCK SAYS IT IS. After every start the captured sound is
 *     laid against a render of the song from the position the game started it at (`src/engine/audio/offline.ts`).
 *     The two must agree, and the shift at which they agree best must be nothing: half a millisecond is allowed.
 *     On a first start the same is asked again five seconds on, where a sequencer that drifted would show it;
 *   - that the game's clock and the music have one origin (2.6 could put them up to three audio blocks apart);
 *   - that the song position the simulation is stepped from agrees with the audio clock all the way through;
 *   - that the simulation is never a step ahead of the music and never more than a frame behind;
 *   - that nothing sounds while the game is paused or during the count back in, and that music sounds while it runs;
 *   - that the sequencer gave up no note as too late, and that the recording itself has no holes.
 *
 * The render it compares with is made by the same scheduling code as the game's. That the render itself puts
 * notes where the tempo says is `npm run music`'s to show, which finds each kick in it by the kick's own samples.
 *
 * WHAT THIS IS NOT. The tap is in the page. What a loudspeaker does with the signal, how late the sound card or a
 * wireless headset plays it, and whether it sounds good, are not measured: that needs a device and ears. The
 * browser here has no sound card; Chromium then plays into a null device at the real rate, which is what makes
 * this test possible, and also why its reported output latency says nothing about a real one.
 *
 * Needs the development server's code (it starts one) and a Chrome (CHROME_PATH, CHROME_ARGS as `regress.mjs`).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const flag = (name) => args.includes(`--${name}`);
const outDir = opt('out');
const wanted = (opt('tracks') ?? 'genesis,velocity,overdrive,quantum,apex,sixth').split(',');
/** Tracks whose level is not built yet are played without one. */
const NO_LEVEL = ['sixth'];
const tracks = wanted.filter((id) => !NO_LEVEL.includes(id));
const bare = wanted.filter((id) => NO_LEVEL.includes(id));
const deep = opt('deep') ?? tracks[0] ?? 'none';
const jsonOut = opt('json');
const useRef = !flag('no-reference');

const chrome = process.env.CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));
if (!chrome) { console.error('No Chrome or Chromium found. Set CHROME_PATH.'); process.exit(2); }

const { createServer } = await import('vite');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, cacheDir: 'node_modules/.vite-audio', logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const { REPLAYS } = await server.ssrLoadModule('/src/game/levels/replays.ts');
const root = typeof process.getuid === 'function' && process.getuid() === 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** How far the transport's song position may stray from the audio clock while running (ms). */
const CLOCK_MS = 4;
/** How far behind the music the simulation may be when a frame is drawn (ms): one step and the frame's own length. */
const LAG_MS = 40;

// ── In the page, before anything of the game runs ──────────────────────────────────────────────────────────────
// Every connection to an audio context's destination is also made to a recorder in the audio thread. The recorder
// keeps the samples with the frame number of the context they were produced at: that is the audio clock itself.
const TAP = `(() => {
  const worklet = 'class Rec extends AudioWorkletProcessor { constructor() { super(); this.buf = new Float32Array(8192); this.n = 0; this.at = -1; }' +
    ' process(inputs) { const i = inputs[0]; const l = i[0], r = i[1] || i[0]; if (this.at < 0) this.at = currentFrame;' +
    ' for (let k = 0; k < 128; k++) this.buf[this.n++] = l ? (l[k] + r[k]) * 0.5 : 0;' +
    ' if (this.n >= 8192) { this.port.postMessage({ at: this.at, data: this.buf }); this.buf = new Float32Array(8192); this.n = 0; this.at = -1; } return true; } }' +
    ' registerProcessor("gr-rec", Rec);';
  const url = URL.createObjectURL(new Blob([worklet], { type: 'application/javascript' }));
  const taps = new WeakMap();
  window.__cap = { chunks: [], rate: 0, ready: false };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      const ctx = this.context;
      let tap = taps.get(ctx);
      if (!tap) {
        tap = { sources: [], node: null };
        taps.set(ctx, tap);
        window.__cap.rate = ctx.sampleRate;
        ctx.audioWorklet.addModule(url).then(() => {
          tap.node = new AudioWorkletNode(ctx, 'gr-rec', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
          tap.node.port.onmessage = (e) => window.__cap.chunks.push(e.data);
          // A node with nothing playing into it is not run by the browser; a source of zeros keeps the recorder running.
          const keep = new ConstantSourceNode(ctx, { offset: 0 }); connect.call(keep, tap.node); keep.start();
          for (const s of tap.sources) connect.call(s, tap.node);
          window.__cap.ready = true;
        });
      }
      if (tap.node) connect.call(this, tap.node); else tap.sources.push(this);
    }
    return connect.call(this, dest, ...rest);
  };
})();`;

/** Installed once the game is up: every start of the transport is written down with the clocks at that moment. */
const HOOK = () => {
  const g = window.__gr;
  const t = g.transport;
  const start = t.start.bind(t), stop = t.stop.bind(t);
  window.__log = { starts: [], stops: [], samples: [] };
  const origin = () => (g.music.origin ?? g.music.t0);
  t.start = (song, offset, delay, loop) => {
    const r = start(song, offset, delay, loop);
    window.__log.starts.push({ id: song.id, bpm: song.bpm, offset, delay, ctx: g.audio.ctx.currentTime, musicT0: origin(), audioT0: t.audioT0, latency: g.audio.latency, usingAudio: t.usingAudio, tick: g.sim.tick, phase: g.state.phase, label: window.__label ?? '' });
    return r;
  };
  t.stop = (fade, hush) => { if (t.running) window.__log.stops.push({ ctx: g.audio.ctx.currentTime, phase: g.state.phase, label: window.__label ?? '' }); return stop(fade, hush); };
  // After each frame of the game: where the simulation is, where the transport says the song is, where the audio clock is.
  g.onFrame(() => {
    if (g.state.mode !== 'play') return;
    const ph = g.state.phase;
    if (ph !== 'running' || !t.usingAudio || g.sim.dead || g.sim.won) return;
    const tt = t.time();
    window.__log.samples.push([g.audio.ctx.currentTime - origin() - g.audio.latency, tt, g.sim.tick / 240, window.__label ?? '']);
  });
};

const AUTO = (toggles) => {
  const g = window.__gr;
  const install = () => {
    const s = g.sim;
    if (s.__auto) return;
    s.__auto = true;
    const step = s.step.bind(s);
    s.step = function () { if (!window.__hands) { let held = false; for (let i = 0; i < toggles.length && toggles[i] <= s.tick; i++) held = !held; s.setInput(held); } return step(); };
  };
  install();
  window.__auto = install;
};

// A profile with every track open, the effects silent (only the music is measured) and the picture at its plainest.
const { mid } = await import('./visual/profiles.mjs');
const profile = JSON.parse(JSON.stringify(mid));
for (const l of Object.values(profile.levels)) { l.completed = true; l.best = 100; l.completions = Math.max(1, l.completions); }
profile.settings = { quality: 'low', particles: false, sfx: 0, music: 1, master: 1, muted: false, shake: false, flashes: false, autoRetry: true };
const PROFILE = JSON.stringify(profile);

const results = [];
let failed = 0;
const check = (ok, text) => { results.push({ ok, text }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed++; };

async function session(id, fn) {
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: 'shell', protocolTimeout: 300000,
    args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars',
      ...(root || process.env.CI ? ['--no-sandbox'] : []), ...(process.env.CHROME_ARGS ?? '').split(/\s+/).filter(Boolean)],
  });
  try {
    const page = await browser.newPage();
    // Small and plain: the picture is not what is tested, and the software renderer must keep up with the music.
    await page.setViewport({ width: 480, height: 270, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.evaluateOnNewDocument(TAP);
    await page.evaluateOnNewDocument((profile) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('geometry_rush_v2_profile', profile);
    }, PROFILE);
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForSelector('.title', { timeout: 60000 });
    await sleep(800);
    for (let i = 0; i < 6 && !(await page.$('.menu-item')); i++) { await page.keyboard.press('Enter'); await page.waitForSelector('.menu-item', { timeout: 2500 }).catch(() => {}); }
    await page.waitForFunction(() => window.__gr && window.__gr.audio.running && window.__cap.ready, { timeout: 20000 });
    await page.evaluate(HOOK);
    const out = await fn(page);
    if (errors.length) check(false, `${id}: the page threw: ${errors[0]}`);
    return out;
  } finally {
    await browser.close();
  }
}

/** What the recorder has, as one stretch of samples with the context frame of its first sample. Gaps are filled with zeros and counted. */
async function capture(page) {
  const meta = await page.evaluate(() => ({ rate: window.__cap.rate, n: window.__cap.chunks.length, log: window.__log, sfx: window.__gr.settings.sfx, skipped: window.__gr.music.skipped ?? -1, stall: window.__gr.music.lastStall ?? 0 }));
  const parts = [];
  for (let i = 0; i < meta.n; i += 40) {
    const got = await page.evaluate((from, to) => {
      const cs = window.__cap.chunks.slice(from, to);
      return cs.map((c) => { const pcm = new Int16Array(c.data.length); for (let k = 0; k < pcm.length; k++) pcm[k] = Math.max(-32767, Math.min(32767, Math.round(c.data[k] * 32767))); let s = ''; const b = new Uint8Array(pcm.buffer); for (let k = 0; k < b.length; k += 8192) s += String.fromCharCode(...b.subarray(k, k + 8192)); return { at: c.at, b64: btoa(s) }; });
    }, i, Math.min(meta.n, i + 40));
    parts.push(...got);
  }
  if (!parts.length) return { rate: meta.rate, first: 0, data: new Float32Array(0), gaps: 0, log: meta.log };
  const first = parts[0].at;
  const lastPart = parts[parts.length - 1];
  const total = lastPart.at + 8192 - first;
  const data = new Float32Array(total);
  // Holes before the game's first start belong to the browser bringing the context up, not to anything measured.
  const begun = meta.log && meta.log.starts.length ? meta.log.starts[0].ctx * meta.rate : Infinity;
  let gaps = 0, expect = first;
  for (const p of parts) {
    if (p.at !== expect && expect >= begun) { gaps++; if (process.env.GAPS) console.log(`gap: expected frame ${expect}, got ${p.at} (${((p.at - expect) / meta.rate * 1000).toFixed(1)} ms) at ${(expect / meta.rate).toFixed(2)} s`); }
    const b = Buffer.from(p.b64, 'base64');
    const pcm = new Int16Array(b.buffer, b.byteOffset, b.length / 2);
    for (let k = 0; k < pcm.length; k++) data[p.at - first + k] = pcm[k] / 32767;
    expect = p.at + 8192;
  }
  return { rate: meta.rate, first, data, gaps, log: meta.log, skipped: meta.skipped, stall: meta.stall };
}

function wav(data, rate) {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  return b;
}

const rmsOf = (cap, t0, t1) => {
  const a = Math.max(0, Math.round(t0 * cap.rate) - cap.first), b = Math.min(cap.data.length, Math.round(t1 * cap.rate) - cap.first);
  if (b <= a) return NaN;
  let s = 0; for (let i = a; i < b; i++) s += cap.data[i] * cap.data[i];
  return Math.sqrt(s / (b - a));
};

/** The context time of the first sample louder than `thr` in [t0, t1), or NaN. */
const onsetOf = (cap, t0, t1, thr = 0.003) => {
  const a = Math.max(0, Math.round(t0 * cap.rate) - cap.first), b = Math.min(cap.data.length, Math.round(t1 * cap.rate) - cap.first);
  for (let i = a; i < b; i++) if (Math.abs(cap.data[i]) > thr) return (i + cap.first) / cap.rate;
  return NaN;
};

/** An offline render of `seconds` of a song from `offset`, at the capture's rate and the game's volume, made in the page. */
async function reference(page, id, offset, seconds) {
  const ref = await page.evaluate(async (id, offset, seconds) => {
    const { renderSong } = await import('/src/engine/audio/offline.ts');
    const { getSong } = await import('/src/game/music/songs.ts');
    const s = window.__gr.settings;
    const r = await renderSong(getSong(id), { rate: window.__cap.rate, from: offset, seconds, volumes: { master: s.master, music: s.music, sfx: s.sfx, muted: false } });
    const pcm = new Int16Array(r.left.length);
    for (let k = 0; k < pcm.length; k++) pcm[k] = Math.max(-32767, Math.min(32767, Math.round((r.left[k] + r.right[k]) * 0.5 * 32767)));
    const b = new Uint8Array(pcm.buffer); let str = ''; for (let k = 0; k < b.length; k += 8192) str += String.fromCharCode(...b.subarray(k, k + 8192));
    return btoa(str);
  }, id, offset, seconds);
  const rb = Buffer.from(ref, 'base64');
  const rp = new Int16Array(rb.buffer, rb.byteOffset, rb.length / 2);
  const data = new Float32Array(rp.length);
  for (let i = 0; i < rp.length; i++) data[i] = rp[i] / 32767;
  return data;
}

/**
 * Lays `len` seconds of the capture, from `pos` seconds after the start position of `st`, against the same stretch
 * of a render that begins at that start position. Returns how well they agree at the best shift, and the shift:
 * how far the sound is from where the game's clock says it is.
 */
function layAgainst(cap, st, ref, pos, len) {
  const c0 = Math.round((st.musicT0 + st.offset + pos) * cap.rate) - cap.first;
  const r0 = Math.round(pos * cap.rate);
  const n = Math.round(len * cap.rate);
  const span = Math.round(0.03 * cap.rate);
  if (c0 - span < 0 || c0 + n + span > cap.data.length || r0 - span < 0 || r0 + n + span > ref.length) return null;
  let rr = 0; for (let i = 0; i < n; i++) rr += ref[r0 + i] * ref[r0 + i];
  let best = -2, bestLag = 0;
  for (let lag = -span; lag <= span; lag++) {
    let sum = 0, ee = 0;
    for (let i = 0; i < n; i++) { const x = cap.data[c0 + i + lag], y = ref[r0 + i]; sum += x * y; ee += x * x; }
    const v = sum / Math.sqrt(ee * rr + 1e-12);
    if (v > best) { best = v; bestLag = lag; }
  }
  return { match: best, ms: bestLag / cap.rate * 1000, samples: bestLag };
}

/** How far from the game's clock the sound may be (ms). The music is scheduled to the sample; half a millisecond is 22 of them. */
const SOUND_MS = 0.5;

/**
 * One start of the transport, judged. The transport's origin must be the music's own, and what was captured after
 * it must be the song from that position, where the clock says it is: at the start, and again some seconds on,
 * by which time a sequencer that drifted or dropped steps would show it.
 */
async function judgeStart(page, cap, st, name, later = 0) {
  if (!st.usingAudio) { check(false, `${name}: the transport was not on the audio clock`); return null; }
  const clock = (st.audioT0 - st.musicT0) * 1000;
  check(Math.abs(clock) <= 0.05, `${name}: the game's clock and the music have the same origin (${Math.abs(clock).toFixed(3)} ms apart)`);
  const out = { name, clock, offset: st.offset };
  if (!useRef) return out;
  const ref = await reference(page, st.id, st.offset, Math.max(3.2, later + 2.4));
  const a = layAgainst(cap, st, ref, 0.15, 2.2);
  if (!a) { check(false, `${name}: the capture does not cover the two seconds after the start`); return out; }
  out.match = a.match; out.ms = a.ms;
  check(a.match >= 0.8 && Math.abs(a.ms) <= SOUND_MS, `${name}: what sounds is the song from ${st.offset.toFixed(3)} s (agreement ${a.match.toFixed(3)} with a render from there), ${a.samples} samples (${a.ms.toFixed(2)} ms) from where the game's clock puts it`);
  if (later > 0) {
    const b = layAgainst(cap, st, ref, later, 2);
    if (!b) check(false, `${name}: the capture does not reach ${later} s after the start`);
    else {
      out.later = { at: later, match: b.match, ms: b.ms };
      check(b.match >= 0.8 && Math.abs(b.ms) <= SOUND_MS, `${name}: ${later} s on it is still there (agreement ${b.match.toFixed(3)}, ${b.samples} samples, ${b.ms.toFixed(2)} ms)`);
    }
  }
  return out;
}

function judgeClock(log, label, name) {
  const s = log.samples.filter((x) => x[3] === label);
  if (s.length < 30) { check(false, `${name}: only ${s.length} frames were sampled while running`); return null; }
  // Leave out the first quarter second after a start: the transport is still settling on the audio clock by design.
  let worst = 0, sum = 0, lagMax = -Infinity, lagMin = Infinity;
  for (const [audio, tr, sim] of s) {
    const e = (tr - audio) * 1000;
    if (Math.abs(e) > Math.abs(worst)) worst = e;
    sum += Math.abs(e);
    const lag = (tr - sim) * 1000;
    lagMax = Math.max(lagMax, lag); lagMin = Math.min(lagMin, lag);
  }
  const mean = sum / s.length;
  // All but one frame in a hundred. The audio clock is read in blocks and, when the machine keeps the audio thread
  // waiting, reads late for a frame; the transport is smoothed precisely so that such a frame does not move the game.
  const sorted = s.map(([audio, tr]) => Math.abs(tr - audio) * 1000).sort((a, b) => a - b);
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  check(p99 <= 16 && mean <= CLOCK_MS && Math.abs(worst) <= 40, `${name}: over ${s.length} frames the transport is ${mean.toFixed(2)} ms from the audio clock on average (99 in 100 within ${p99.toFixed(1)}, worst ${worst.toFixed(1)})`);
  // The simulation is stepped up to the clock and never past it. Read a moment later the clock can have been
  // drawn back a little by its smoothing; less than one step of the simulation (4.2 ms) changes nothing.
  check(lagMin > -1000 / 240 && lagMax <= LAG_MS, `${name}: the simulation is ${lagMin.toFixed(1)} to ${lagMax.toFixed(1)} ms behind the music when a frame is drawn, never a step ahead`);
  return { name, frames: s.length, mean, p99, worst, lagMin, lagMax };
}

const summary = { tracks: {}, deep: {}, rate: 0 };

// ── Every track: the first start, and the clocks through its opening ───────────────────────────────────────────
for (const id of tracks) {
  await session(id, async (page) => {
    await page.evaluate((l) => { window.__label = l; }, 'first');
    await page.evaluate((id) => window.__grUi.play(id, false), id);
    await page.waitForSelector('.hud', { timeout: 15000 });
    await page.evaluate(AUTO, REPLAYS[id]);
    await page.waitForFunction(() => window.__gr.sim.beat >= 20 || window.__gr.sim.dead, { timeout: 60000, polling: 50 });
    const cap = await capture(page);
    summary.rate = cap.rate;
    const st = cap.log.starts.filter((s) => s.label === 'first' && s.id === id);
    check(st.length === 1, `${id}: one start of the music for one start of the run (${st.length})`);
    check(cap.gaps === 0, `${id}: the capture has no holes`);
    if (cap.skipped >= 0) check(cap.skipped === 0, `${id}: the sequencer gave up no step as too late (${cap.skipped}${cap.skipped ? `, after the page stood still for ${(cap.stall * 1000).toFixed(0)} ms` : ''})`);
    const a = st[0] ? await judgeStart(page, cap, st[0], `${id}, first start`, 5) : null;
    const c = judgeClock(cap.log, 'first', id);
    const loud = st[0] ? rmsOf(cap, st[0].musicT0 + 1, st[0].musicT0 + 6) : NaN;
    check(loud > 0.01, `${id}: music sounds while it runs (level ${loud.toFixed(3)})`);
    summary.tracks[id] = { start: a, clock: c, level: loud };
    if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `live-${id}-start.wav`), wav(cap.data, cap.rate)); }
  });
}

// ── Tracks that have no level yet: the music by itself, on the game's own transport ──────────────────────────
for (const id of bare) {
  await session(id, async (page) => {
    const play = (offset, delay, label) => page.evaluate(async (id, offset, delay, label) => {
      const { getSong } = await import('/src/game/music/songs.ts');
      window.__label = label;
      window.__gr.transport.start(getSong(id), offset, delay);
    }, id, offset, delay, label);
    await sleep(1200); // the browser is still bringing the audio context up; what it drops then is not the game's
    await play(0, 0.5, 'bare');
    await sleep(8500);
    // And from inside the song, in the middle of a bar: the second drop and a little.
    const mid = await page.evaluate(async (id) => {
      const { getSong } = await import('/src/game/music/songs.ts');
      const s = getSong(id); let steps = 0, n = 0;
      for (const sec of s.sections) { if (sec.name === 'drop' && ++n === 2) break; steps += sec.bars * 16; }
      return (steps + 22) * 60 / s.bpm / 4 + 0.011;
    }, id);
    await play(mid, 0.4, 'bare-mid');
    await sleep(4000);
    await page.evaluate(() => window.__gr.transport.stop(0.05, true));
    await sleep(900);
    const cap = await capture(page);
    summary.rate = cap.rate;
    check(cap.gaps === 0, `${id}: the capture has no holes`);
    if (cap.skipped >= 0) check(cap.skipped === 0, `${id}: the sequencer gave up no step as too late (${cap.skipped}${cap.skipped ? `, after the page stood still for ${(cap.stall * 1000).toFixed(0)} ms` : ''})`);
    const st = cap.log.starts.filter((x) => x.id === id);
    check(st.length === 2, `${id}: started twice, once from the beginning and once from inside (${st.length})`);
    const a = st[0] ? await judgeStart(page, cap, st[0], `${id}, from the beginning`, 5) : null;
    const b = st[1] ? await judgeStart(page, cap, st[1], `${id}, from ${mid.toFixed(2)} s`) : null;
    const loud = st[0] ? rmsOf(cap, st[0].musicT0 + 1, st[0].musicT0 + 6) : NaN;
    check(loud > 0.01, `${id}: music sounds while it runs (level ${loud.toFixed(3)})`);
    const end = cap.data.length / cap.rate + cap.first / cap.rate;
    const quiet = rmsOf(cap, end - 0.4, end - 0.02);
    check(quiet < 2e-4, `${id}: stopped as for a pause, the output is silent half a second later (level ${quiet.toExponential(1)})`);
    summary.tracks[id] = { start: a, mid: b, level: loud };
    if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `live-${id}.wav`), wav(cap.data, cap.rate)); }
  });
}

// ── One track, every situation ────────────────────────────────────────────────────────────────────────────────
if (tracks.includes(deep) || REPLAYS[deep]) await session(deep, async (page) => {
  const id = deep;
  const label = (l) => page.evaluate((x) => { window.__label = x; }, l);
  const beat = (b, ms = 90000) => page.waitForFunction((b) => window.__gr.sim.beat >= b && window.__gr.state.phase === 'running', { timeout: ms, polling: 30 }, b);
  const phase = (p, ms = 20000) => page.waitForFunction((p) => window.__gr.state.phase === p, { timeout: ms, polling: 30 }, p);
  const ctxTime = () => page.evaluate(() => window.__gr.audio.ctx.currentTime);

  await label('run');
  await page.evaluate((id) => window.__grUi.play(id, false), id);
  await page.waitForSelector('.hud', { timeout: 15000 });
  await page.evaluate(AUTO, REPLAYS[id]);
  await beat(10);

  // Pause, wait, resume.
  await label('pause');
  const pausedAt = await ctxTime();
  const tickAtPause = await page.evaluate(() => { window.__gr.pause(); return window.__gr.sim.tick; });
  await sleep(1500);
  const tickStill = await page.evaluate(() => window.__gr.sim.tick);
  const resumedAt = await ctxTime();
  await label('resume');
  await page.evaluate(() => window.__gr.resume());
  await phase('running');
  const tickAtResume = await page.evaluate(() => window.__gr.sim.tick);
  await beat(18);

  // Restart from the pause menu's button: the run begins again from nothing.
  await label('restart');
  await page.evaluate(() => { window.__gr.restart(); window.__auto(); });
  await phase('running');
  await beat(6);

  // A crash and the retry that follows it by itself.
  await label('crash');
  await page.evaluate(() => { window.__hands = true; window.__gr.sim.setInput(false); });
  await page.waitForFunction(() => window.__gr.sim.dead || window.__gr.state.phase === 'dead', { timeout: 30000, polling: 20 });
  const crashAt = await ctxTime();
  await label('retry');
  await page.evaluate(() => { window.__hands = false; });
  await page.waitForFunction(() => window.__gr.state.phase === 'running' && window.__gr.sim.tick > 0 && !window.__gr.sim.dead, { timeout: 30000, polling: 20 });
  await page.evaluate(() => window.__auto());
  await beat(5);

  // Practice: checkpoints are dropped along the way; a crash brings the run back to the last one, music and all.
  await label('practice');
  await page.evaluate(() => { window.__gr.restart(true, 0); window.__auto(); });
  await phase('running');
  await beat(14);
  const cps = await page.evaluate(() => window.__gr.checkpoints.map((c) => c.snap.tick));
  await label('practice-crash');
  await page.evaluate(() => { window.__hands = true; window.__gr.sim.setInput(false); });
  await page.waitForFunction(() => window.__gr.sim.dead, { timeout: 30000, polling: 20 });
  await label('checkpoint');
  await page.evaluate(() => { window.__hands = false; });
  await page.waitForFunction(() => window.__gr.state.phase === 'running' && !window.__gr.sim.dead, { timeout: 30000, polling: 20 });
  const cpTick = await page.evaluate(() => { window.__auto(); const c = window.__gr.checkpoints; return c.length ? c[c.length - 1].snap.tick : -1; });
  await sleep(2500);

  // Practice from a later part of the track: the music starts in the middle of the song.
  await label('section');
  await page.evaluate(() => { window.__gr.practiceFrom(2); window.__auto(); });
  await phase('running');
  await sleep(2500);
  await label('end');
  const sectionTick = await page.evaluate(() => (window.__gr.sectionCp ? window.__gr.sectionCp.snap.tick : -1));
  await page.evaluate(() => window.__gr.pause());
  await sleep(400);

  const cap = await capture(page);
  check(cap.gaps === 0, `${id}: the capture has no holes over ${(cap.data.length / cap.rate).toFixed(0)} s`);
  if (cap.skipped >= 0) check(cap.skipped === 0, `${id}: the sequencer gave up no step as too late (${cap.skipped}${cap.skipped ? `, after the page stood still for ${(cap.stall * 1000).toFixed(0)} ms` : ''})`);
  const starts = cap.log.starts.filter((s) => s.id === id);
  const by = (l) => starts.filter((s) => s.label === l);
  const one = (l, what) => { const s = by(l); check(s.length === 1, `${id}, ${what}: the music was started once (${s.length})`); return s[0]; };
  const D = summary.deep;
  D.track = id;

  const run = one('run', 'first start'); if (run) D.first = await judgeStart(page, cap, run, `${id}, first start`);
  D.runClock = judgeClock(cap.log, 'run', `${id}, first run`);

  // Paused: nothing sounds, the simulation stands still.
  const quiet = rmsOf(cap, pausedAt + 0.5, resumedAt - 0.05);
  check(quiet < 2e-4, `${id}, paused: silence at the output (level ${quiet.toExponential(1)}), from half a second after pausing`);
  check(tickStill === tickAtPause, `${id}, paused: the simulation stands still (${tickAtPause} → ${tickStill})`);
  const res = one('resume', 'resume');
  if (res) {
    check(res.tick === tickAtPause && Math.abs(res.offset - tickAtPause / 240) < 1e-9, `${id}, resume: the music is started at the simulation's position (step ${tickAtPause} = ${(tickAtPause / 240).toFixed(3)} s; started at ${res.offset.toFixed(3)} s)`);
    D.resume = await judgeStart(page, cap, res, `${id}, resume`);
    const lead = rmsOf(cap, res.ctx + 0.15, res.musicT0 + res.offset - 0.03);
    check(!(lead > 2e-4), `${id}, resume: no music during the count-in (level ${Number.isNaN(lead) ? 0 : lead.toExponential(1)})`);
  }
  check(tickAtResume >= tickAtPause, `${id}, resume: the run goes on from where it was paused`);
  D.resumeClock = judgeClock(cap.log, 'resume', `${id}, after resume`);

  const rs = one('restart', 'restart'); if (rs) { check(rs.offset === 0, `${id}, restart: the song starts from its beginning`); D.restart = await judgeStart(page, cap, rs, `${id}, restart`); }
  D.restartClock = judgeClock(cap.log, 'restart', `${id}, after restart`);

  const dead = rmsOf(cap, crashAt + 0.35, crashAt + 0.5);
  const rt = by('retry')[0] ?? by('crash').slice(-1)[0];
  check(!!rt, `${id}, crash: the music is started again for the next attempt`);
  if (rt) { check(rt.offset === 0, `${id}, retry: the song starts from its beginning`); D.retry = await judgeStart(page, cap, rt, `${id}, retry after a crash`); }
  D.crashLevel = dead;
  D.retryClock = judgeClock(cap.log, 'retry', `${id}, after the retry`);

  check(cps.length > 0, `${id}, practice: checkpoints were placed (${cps.length})`);
  const cp = by('checkpoint')[0] ?? by('practice-crash').slice(-1)[0];
  check(!!cp, `${id}, checkpoint: the music is started again when the run is restored`);
  if (cp) {
    check(cp.tick === cpTick && Math.abs(cp.offset - cpTick / 240) < 1e-9 && cpTick > 0, `${id}, checkpoint: the music is started at the checkpoint's position (step ${cpTick} = ${(cpTick / 240).toFixed(3)} s; started at ${cp.offset.toFixed(3)} s)`);
    D.checkpoint = await judgeStart(page, cap, cp, `${id}, restored from a checkpoint`);
  }
  D.checkpointClock = judgeClock(cap.log, 'checkpoint', `${id}, after the checkpoint`);

  const sc = by('section').slice(-1)[0];
  check(!!sc && sc.offset > 1, `${id}, practice from part 3: the music starts inside the song (${sc ? sc.offset.toFixed(2) : '?'} s)`);
  if (sc) { check(sectionTick < 0 || sc.tick === sectionTick, `${id}, practice from part 3: at the part's own snapshot`); D.section = await judgeStart(page, cap, sc, `${id}, practice from part 3`); }
  D.sectionClock = judgeClock(cap.log, 'section', `${id}, in part 3`);

  if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `live-${id}-situations.wav`), wav(cap.data, cap.rate)); }
});

await server.close();
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ summary, results }, null, 1));
console.log(failed ? `${failed} checks failed.` : `${results.length} checks, all passed. Captured from a browser with no sound card: nobody heard it.`);
process.exit(failed ? 1 : 0);
