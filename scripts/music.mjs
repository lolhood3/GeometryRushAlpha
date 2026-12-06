/**
 * Every soundtrack of the game, rendered through the game's own mixer and measured.
 *
 *   npm run music                        # the table, and exit 1 if a song fails a check
 *   npm run music -- --out music-check   # also a WAV of every song, to be listened to
 *   npm run music -- --only genesis,eclipse
 *   npm run music -- --json file         # the numbers, for comparing one version of the songs with another
 *
 * Each song is rendered in a real browser's offline audio context, scheduled a window at a time exactly as the
 * game schedules it (`src/engine/audio/offline.ts`), and the result is checked:
 *
 *   - no sample is NaN, nothing clips (peak at most 0.98 after the limiter), and it is not silent;
 *   - loudness follows the arrangement: every drop is louder than every break and than the intro;
 *   - the breath before a drop is a breath: where a part is written to cut out, the level falls;
 *   - both loudspeakers carry it and one loudspeaker loses nothing: left and right are alike in level, and the
 *     two added together (a phone) are not quieter than either (nothing cancels);
 *   - the song ends: five seconds after the end nothing is left;
 *   - A NOTE IS WHERE THE TEMPO PUTS IT. The kicks of a part are found in the render by laying the kick's own
 *     sound, as the same mixer gives it by itself, against it. Each must be on its sixteenth to the sample; one
 *     sample is allowed, because a sixteenth is seldom a whole number of samples;
 *   - STARTING IN THE MIDDLE GIVES THE SAME MUSIC. The song is rendered again from the start of a later part and
 *     from the middle of a bar, and laid against the same stretch of the full render. This is what a checkpoint,
 *     a resume and a practice part do;
 *   - rendering it twice gives the same music. The notes and their times are identical by construction; the
 *     browser's own reverb and limiter are allowed a difference in the last bits of a sample (1e-5 of full scale);
 *   - what it costs: audio nodes made per second of music and the time the scheduling takes, against 2.6.
 *
 * WHAT THIS IS NOT. Nobody has heard anything. A song can pass all of this and still be dull, harsh or badly
 * balanced. That takes ears: the `--out` files, and the game on a real device.
 *
 * Reads CHROME_PATH and CHROME_ARGS as `scripts/regress.mjs` does.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const outDir = opt('out');
const jsonOut = opt('json');
const only = opt('only')?.split(',');

const chrome = process.env.CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));
if (!chrome) { console.error('No Chrome or Chromium found. Set CHROME_PATH.'); process.exit(2); }

/** 2.6, measured the same way before the songs were rewritten: audio nodes made per second of music. */
const BEFORE = { genesis: 79.2, velocity: 95.5, overdrive: 107.1, quantum: 117.1, apex: 127.5 };

const { createServer } = await import('vite');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, cacheDir: 'node_modules/.vite-music', logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const { TRACK_SONGS } = await server.ssrLoadModule('/src/game/music/songs.ts');
const ids = [...TRACK_SONGS, 'menu'].filter((id) => !only || only.includes(id));
const root = typeof process.getuid === 'function' && process.getuid() === 0;
const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'shell', protocolTimeout: 600000,
  args: ['--mute-audio', ...(root || process.env.CI ? ['--no-sandbox'] : []), ...(process.env.CHROME_ARGS ?? '').split(/\s+/).filter(Boolean)],
});

function wav(left, right, rate) {
  const n = left.length;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
  }
  return b;
}

let failed = 0;
const report = {};
const check = (ok, text) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`${base}levels/example.json`, { waitUntil: 'load' });
  if (outDir) mkdirSync(outDir, { recursive: true });
  for (const id of ids) {
    const r = await page.evaluate(async (id, keep) => {
      const { getSong } = await import('/src/game/music/songs.ts');
      const { renderSong } = await import('/src/engine/audio/offline.ts');
      const { getCompiled } = await import('/src/engine/audio/song.ts');
      const song = getSong(id);
      const c = getCompiled(song);
      const RATE = 44100;
      const secs = c.totalSteps * c.stepDur;
      const whole = song.loop ? await renderSong(song, { rate: RATE, seconds: secs }) : await renderSong(song, { rate: RATE });
      const L = whole.left, R = whole.right;
      const rms = (a, from, to) => { let s = 0; from = Math.max(0, Math.round(from)); to = Math.min(a.length, Math.round(to)); for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, to - from)); };
      let peak = 0, bad = 0;
      for (let i = 0; i < L.length; i++) { const v = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (!(v <= 4)) bad++; if (v > peak) peak = v; }
      const mono = new Float32Array(L.length);
      for (let i = 0; i < L.length; i++) mono[i] = (L[i] + R[i]) / 2;
      // Three bands, by one-pole filters: enough to see whether a song is all bass or all hiss.
      const band = (lo, hi) => {
        const a1 = 1 - Math.exp(-2 * Math.PI * lo / RATE), a2 = 1 - Math.exp(-2 * Math.PI * hi / RATE);
        let l1 = 0, l2 = 0, s = 0;
        const end = Math.min(mono.length, Math.round(secs * RATE));
        for (let i = 0; i < end; i++) { l1 += a1 * (mono[i] - l1); l2 += a2 * (mono[i] - l2); const v = l2 - l1; s += v * v; }
        return Math.sqrt(s / end);
      };
      const sections = song.sections.map((s, i) => {
        const from = c.starts[i] * c.stepDur * RATE, to = from + s.bars * 16 * c.stepDur * RATE;
        const cutFrom = s.cut ? to - s.cut * c.stepDur * RATE : to;
        return {
          name: s.name, bars: s.bars, energy: s.energy, rms: rms(mono, from, cutFrom),
          // Around a cut: the bar before it against the cut itself.
          before: s.cut ? rms(mono, cutFrom - 8 * c.stepDur * RATE, cutFrom) : 0, cut: s.cut ? rms(mono, cutFrom + 0.03 * RATE, to) : 0,
        };
      });
      // Starting in the middle: at the start of a later part, and in the middle of a bar of the loudest one.
      const seeks = [];
      if (!song.loop) {
        const drop = song.sections.findIndex((s, i) => i > 0 && s.name === 'drop');
        const mid = Math.max(1, Math.floor(song.sections.length / 2));
        const points = [c.starts[Math.max(1, drop)], c.starts[mid] + 16 + 6, c.starts[Math.max(1, drop)] + 37];
        for (const step of points) {
          const from = step * c.stepDur;
          const part = await renderSong(song, { rate: RATE, from, seconds: 4 });
          // Laid against the full render from one bar after the start: by then anything the start could not know
          // (the echo of what came before) has died down in both.
          const a0 = Math.round((from + 1.0) * RATE), n = Math.round(2.5 * RATE), b0 = Math.round(1.0 * RATE);
          let num = 0, da = 0, db = 0, diff = 0;
          for (let i = 0; i < n; i++) {
            const x = (L[a0 + i] + R[a0 + i]) / 2, y = (part.left[b0 + i] + part.right[b0 + i]) / 2;
            num += x * y; da += x * x; db += y * y; diff += (x - y) * (x - y);
          }
          seeks.push({ step, corr: num / Math.sqrt(da * db || 1), level: Math.sqrt(db / (da || 1)), residual: Math.sqrt(diff / (da || 1)) });
        }
      }
      // WHERE A NOTE IS. The kick alone, quiet enough that the limiter leaves it be, laid against the kick's own
      // samples at every sixteenth the song writes one: it must sit where the tempo puts it, to the sample, later
      // only by what the mixer's limiter takes (measured on a single click through the same mixer).
      const { AudioEngine } = await import('/src/engine/audio/engine.ts');
      const { drumSamples } = await import('/src/engine/audio/drums.ts');
      const { Tone, eventsAt, newEventList } = await import('/src/engine/audio/song.ts');
      const quietMix = { master: 0.6, music: 0.6, sfx: 0, muted: false };
      const click = new OfflineAudioContext(2, 4096, RATE);
      const eng = AudioEngine.offline(click, quietMix);
      const cb = click.createBuffer(1, 8, RATE); cb.getChannelData(0)[0] = 1;
      const cs = click.createBufferSource(); cs.buffer = cb; cs.connect(eng.musicIn); cs.start(1000 / RATE);
      const cr = (await click.startRendering()).getChannelData(0);
      let chain = 0; for (let i = 0; i < cr.length; i++) if (Math.abs(cr[i]) > Math.abs(cr[chain])) chain = i;
      chain -= 1000;
      const grid = { chain, kicks: 0, worst: 0, lags: [] };
      {
        const { makeGroup, Voices } = await import('/src/engine/audio/synth.ts');
        const si = Math.max(0, song.sections.findIndex((x, i) => i > 0 && x.name === 'drop'));
        const first = song.loop ? 0 : c.starts[si], steps = Math.min(64, song.sections[song.loop ? 0 : si].bars * 16);
        const k = drumSamples('kick', song.kit.drums, RATE);
        // A quarter of a second of silence first. In the first 50 ms of a context's life the limiter passes a soft
        // kick one or two samples later than it does ever after (measured with a kick played by hand at 0, 128 and
        // 1024 samples: nothing to do with scheduling); the game's context has run for seconds before any music.
        const LEAD = 0.25;
        const solo = await renderSong(song, { rate: RATE, from: first * c.stepDur, seconds: steps * c.stepDur + 0.5, lead: LEAD, solo: [Tone.Kick], volumes: quietMix });
        const list = newEventList();
        const n = Math.min(k.length, Math.round(0.05 * RATE));
        // What the kicks are laid against: this song's kick as it leaves the same mixer by itself, started on a whole
        // sample. The mixer's tone control shifts a soft kick's shape by a few samples; laid against the bare drum
        // samples, as this check first did, that showed as "3 samples off" and four had to be allowed. Against the
        // kick as the mixer gives it there is nothing to allow for but the rounding of a time to a sample.
        const T0 = 2048;
        let ev = null;
        for (let st = 0; st < steps && !ev; st++) { eventsAt(c, first + st, list); for (let i = 0; i < list.n; i++) if (list.events[i].tone === Tone.Kick) ev = { ...list.events[i] }; }
        let tmpl = null;
        if (ev) {
          const one = new OfflineAudioContext(2, T0 + n + 2048, RATE);
          const e1 = AudioEngine.offline(one, quietMix);
          e1.delay.delayTime.setValueAtTime((60 / song.bpm) * 0.75, 0);
          const v1 = new Voices(e1, makeGroup(e1, song.kit.level ?? 1), song);
          v1.prepare();
          v1.solo = new Set([Tone.Kick]);
          v1.play(ev, T0 / RATE);
          tmpl = (await one.startRendering()).getChannelData(0).subarray(T0, T0 + n + 600);
        }
        for (let st = 0; tmpl && st < steps; st++) {
          eventsAt(c, first + st, list);
          let vel = 0; for (let i = 0; i < list.n; i++) if (list.events[i].tone === Tone.Kick) vel = list.events[i].vel;
          if (!vel) continue;
          const at = Math.round((LEAD + st * c.stepDur) * RATE);
          let best = -Infinity, lag = 0;
          for (let d = -80; d <= 80; d++) {
            if (at + d < 0) continue;
            let sum = 0; for (let i = 0; i < tmpl.length; i++) sum += solo.left[at + d + i] * tmpl[i];
            if (sum > best) { best = sum; lag = d; }
          }
          grid.kicks++; grid.lags.push(lag);
          // The time of a sixteenth is seldom a whole number of samples. The browser then plays the sound from
          // between two of its samples, and where it is found best can be the sample either side: one is allowed.
          if (Math.abs(lag) > Math.abs(grid.worst)) grid.worst = lag;
        }
      }
      // Twice the same.
      const again = await renderSong(song, { rate: RATE, seconds: 6 });
      let same = true, firstDiff = -1, maxDiff = 0;
      for (let i = 0; i < again.left.length; i++) {
        const d = Math.max(Math.abs(again.left[i] - L[i]), Math.abs(again.right[i] - R[i]));
        if (d > 0) { same = false; if (firstDiff < 0) firstDiff = i; if (d > maxDiff) maxDiff = d; }
      }
      const end = Math.round(secs * RATE);
      const out = {
        id, bpm: song.bpm, bars: c.totalSteps / 16, secs, peak, bad, rms: rms(mono, 0, end), rmsL: rms(L, 0, end), rmsR: rms(R, 0, end),
        low: band(20, 200), mid: band(200, 2500), high: band(2500, 16000),
        tail: song.loop ? 0 : rms(mono, end + 5 * RATE, end + 5.5 * RATE), sections, seeks, same, firstDiff, maxDiff, grid,
        nodes: whole.nodes, nodesPerSec: whole.nodes / secs, scheduleMs: whole.scheduleMs, perStepUs: whole.scheduleMs * 1000 / c.totalSteps, renderMs: whole.renderMs,
      };
      if (keep) { out.left = Array.from(L, (v) => Math.round(v * 32767)); out.right = Array.from(R, (v) => Math.round(v * 32767)); }
      return out;
    }, id, !!outDir);
    if (outDir) {
      writeFileSync(join(outDir, `${id}.wav`), wav(r.left.map((v) => v / 32767), r.right.map((v) => v / 32767), 44100));
      delete r.left; delete r.right;
    }
    report[id] = r;
    const f = (v, d = 3) => v.toFixed(d);
    console.log(`\n${id}: ${r.bpm} bpm, ${r.bars} bars, ${f(r.secs, 2)} s. peak ${f(r.peak)}, level ${f(r.rms)} (left ${f(r.rmsL)}, right ${f(r.rmsR)}); low ${f(r.low)} mid ${f(r.mid)} high ${f(r.high)}`);
    console.log(`   parts: ${r.sections.map((s) => `${s.name} ${f(s.rms)}`).join(', ')}`);
    console.log(`   cost: ${r.nodes} nodes, ${f(r.nodesPerSec, 1)} a second${BEFORE[id] ? ` (2.6: ${BEFORE[id]})` : ''}; scheduling ${f(r.scheduleMs, 0)} ms, ${f(r.perStepUs, 0)} µs a step; rendered ${f(r.secs * 1000 / r.renderMs, 1)} times faster than it plays`);
    check(r.bad === 0, `${id}: every sample is a number`);
    check(r.grid.kicks >= 4 && Math.abs(r.grid.worst) <= 1, `${id}: ${r.grid.kicks} kicks of a part each sit on their sixteenth (furthest ${r.grid.worst} samples off, one allowed for rounding a time to a sample); the mixer's limiter passes everything ${r.grid.chain} samples (${(r.grid.chain / 44.1).toFixed(2)} ms) later, the same for every sound`);
    check(r.peak <= 0.98 && r.peak >= 0.3, `${id}: neither clipped nor faint (peak ${f(r.peak)})`);
    check(r.rms >= 0.06 && r.rms <= 0.22, `${id}: level ${f(r.rms)} within 0.06 to 0.22 (2.6 was 0.10 to 0.12)`);
    check(Math.abs(Math.log2(r.rmsL / r.rmsR)) < 0.2, `${id}: left and right alike in level (${f(r.rmsL)}, ${f(r.rmsR)})`);
    check(r.rms >= Math.max(r.rmsL, r.rmsR) * 0.85, `${id}: one loudspeaker loses nothing (both added ${f(r.rms)})`);
    check(r.low > 0.01 && r.mid > 0.01 && r.high > 0.004, `${id}: bass, middle and top are all there`);
    if (id !== 'menu') {
      const drops = r.sections.filter((s) => s.name === 'drop'), quiet = r.sections.filter((s) => s.name === 'break' || s.name === 'intro');
      const lo = Math.min(...drops.map((s) => s.rms)), hi = Math.max(...quiet.map((s) => s.rms));
      check(lo > hi * 1.25, `${id}: every drop is louder than every break and the intro (quietest drop ${f(lo)}, loudest quiet part ${f(hi)})`);
      for (const s of r.sections.filter((s) => s.before > 0)) check(s.cut < s.before * 0.8, `${id}, ${s.name}: the music draws breath before the next part (${f(s.before)} → ${f(s.cut)})`);
      check(r.tail < 0.002, `${id}: it ends (level ${r.tail.toExponential(1)} five seconds after the end)`);
      for (const s of r.seeks) check(s.corr > 0.97 && Math.abs(Math.log2(s.level)) < 0.1, `${id}: started at sixteenth ${s.step} it is the same music (agreement ${f(s.corr, 4)}, level ${f(s.level, 3)}, difference ${f(s.residual, 3)})`);
      if (BEFORE[id]) check(r.nodesPerSec <= BEFORE[id] * 1.05, `${id}: no more audio nodes a second than 2.6 (${f(r.nodesPerSec, 1)} against ${BEFORE[id]})`);
    }
    check(r.maxDiff < 1e-5, `${id}: rendered twice it is the same music (${r.same ? 'sample for sample' : `largest difference ${r.maxDiff.toExponential(1)} of full scale, first at ${(r.firstDiff / 44100).toFixed(2)} s`})`);
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 1));
  console.log(failed ? `\n${failed} checks failed.` : '\nAll music checks passed. Nobody has listened to any of it.');
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
