/**
 * Every sound effect of the game, rendered to numbers and, on request, to files a person can listen to.
 *
 *   npm run sounds                      # the table, and exit 1 if a sound fails a check
 *   npm run sounds -- --out sound-check # also a WAV of every sound, to be listened to
 *   npm run sounds -- --only break,crack
 *
 * The sounds are synthesised by `src/engine/audio/sfx.ts`. Here each one is played into an offline audio context of
 * a real browser (the same WebAudio code the game runs, with no loudspeaker involved) and the result is measured:
 *
 *   - it is not silent, and not far quieter than the quietest sound the game is known to be heard with (the
 *     landing of 2.6, which peaks between 0.009 and 0.016 at the effects bus: the line is drawn at 0.006);
 *   - it does not clip on its own (peak at most 1);
 *   - it starts at once (within 25 ms; the two-note sounds and the ones written with a delay are let off);
 *   - it ends: nothing is left 1.5 s later, and it dies away instead of stopping (a sound cut off mid-wave clicks);
 *   - no sample is NaN or infinite;
 *   - sounds that have to be told apart by ear are not the same sound (their loudness over time, their
 *     brightness or their length differ): a landing against a crack, entering a zone against leaving one. (Striking a surface in
 *     the ship is meant to sound like a landing and is not in that list.)
 *
 * WHAT THIS IS NOT. Nobody has heard anything. A sound can pass every check here and still be ugly, too loud next
 * to the music, or wrong for what it stands for. That takes ears: the `--out` files, and the game on a real device.
 *
 * Reads CHROME_PATH and CHROME_ARGS as `scripts/regress.mjs` does.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const outDir = opt('out');
const only = opt('only')?.split(',');

const chrome = process.env.CHROME_PATH ?? ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));
if (!chrome) { console.error('No Chrome or Chromium found. Set CHROME_PATH.'); process.exit(2); }

// The names come from the source itself, so a sound added there is checked here without anyone remembering to.
const source = readFileSync(new URL('../src/engine/audio/sfx.ts', import.meta.url), 'utf8');
const names = [...source.slice(source.indexOf('play(name: SfxName')).matchAll(/case '([a-zA-Z]+)':/g)].map((m) => m[1]);
names.push('air'); // not a one-shot: `Sfx.air`, held while the player is in a zone
/** Sounds that take a number, and the values worth hearing. */
const ARGS = { warn: [0, 1], air: [1, 2], zoneIn: [0, 1], bump: [0.3, 1], orb: [0, 3], shard: [0, 2], toggle: [0, 1], speedUp: [0], tick: [0] };
/** The quietest a sound may peak at the effects bus, in any of its takes. See the header. */
const QUIET = 0.006;
/** Written to begin late or to be more than one note. */
const SLOW_START = new Set(['win', 'unlock', 'start', 'go', 'equip', 'checkpoint', 'air']);
/** Pairs a player must be able to tell apart without looking. */
const APART = [['land', 'crack'], ['crack', 'break'], ['zoneIn:0', 'zoneOut'], ['zoneIn:0', 'zoneIn:1'], ['trigger', 'shard:0'], ['trigger', 'checkpoint'], ['break', 'death'], ['warn:0', 'warn:1'], ['warn:0', 'tick'], ['air:1', 'air:2']];

const { createServer } = await import('vite');
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false }, cacheDir: 'node_modules/.vite-sounds', logLevel: 'error', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const root = typeof process.getuid === 'function' && process.getuid() === 0;
const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'shell', protocolTimeout: 300000,
  args: ['--mute-audio', ...(root || process.env.CI ? ['--no-sandbox'] : []), ...(process.env.CHROME_ARGS ?? '').split(/\s+/).filter(Boolean)],
});
let failed = 0;
try {
  const page = await browser.newPage();
  await page.goto(`${base}levels/example.json`, { waitUntil: 'load' }); // any small file of this origin: the game itself is not needed
  const cases = [];
  for (const n of names) for (const a of ARGS[n] ?? [undefined]) cases.push({ name: n, arg: a, id: a === undefined || (ARGS[n] ?? []).length < 2 ? n : `${n}:${a}` });
  const wanted = only ? cases.filter((c) => only.includes(c.name)) : cases;

  const rendered = await page.evaluate(async (list) => {
    const { Sfx } = await import('/src/engine/audio/sfx.ts');
    const RATE = 44100, SECONDS = 2;
    const out = [];
    // Some sounds begin at a random place in the noise, so no two plays are the same. Each is rendered `TAKES` times
    // with `Math.random` replaced by a generator that starts from the take's number: the same takes on every run.
    const TAKES = 6;
    const random = Math.random;
    for (const c of list) for (let take = 0; take < TAKES; take++) {
      let rs = (0x9e3779b9 ^ Math.imul(take + 1, 0x85ebca6b)) | 0;
      Math.random = () => { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return (rs >>> 0) / 4294967296; };
      const ctx = new OfflineAudioContext(1, RATE * SECONDS, RATE);
      const bus = ctx.createGain();
      bus.connect(ctx.destination);
      // The game's noise source: two seconds of white noise. The same numbers every time, so two renders can be compared.
      const noise = ctx.createBuffer(1, RATE * 2, RATE);
      const ch = noise.getChannelData(0);
      let seed = 0x2545f491;
      for (let i = 0; i < ch.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; ch[i] = ((seed >>> 0) / 4294967296) * 2 - 1; }
      const sfx = new Sfx({ ctx, sfx: bus, noise, running: true });
      let error = '';
      try {
        if (c.name === 'air') {
          // The air of a zone lasts as long as the player is in it: here, 0.6 s, as a short zone at normal speed.
          sfx.air(c.arg);
          void ctx.suspend(0.6).then(() => { sfx.air(0); void ctx.resume(); });
        } else sfx.play(c.name, c.arg);
      } catch (e) { error = String(e.message ?? e); }
      const buf = (await ctx.startRendering()).getChannelData(0);
      // Loudness in 10 ms windows, and how often the wave crosses zero in each (a rough measure of brightness).
      const W = RATE / 100;
      const env = [], zc = [];
      let peak = 0, bad = 0, sum = 0;
      for (let w = 0; w * W < buf.length; w++) {
        let s = 0, z = 0;
        for (let i = w * W; i < (w + 1) * W; i++) {
          const v = buf[i];
          if (!Number.isFinite(v)) { bad++; continue; }
          s += v * v; if (Math.abs(v) > peak) peak = Math.abs(v);
          if (i > 0 && (v >= 0) !== (buf[i - 1] >= 0)) z++;
        }
        sum += s; env.push(Math.sqrt(s / W)); zc.push(z);
      }
      const floor = Math.max(1e-4, peak * 0.001);
      let first = -1, last = -1;
      for (let i = 0; i < buf.length; i++) if (Math.abs(buf[i]) > floor) { if (first < 0) first = i; last = i; }
      let weighted = 0, weight = 0;
      env.forEach((e, i) => { weighted += zc[i] * e * e; weight += e * e; });
      // How it ends: the loudest sample in its last 3 ms, against its peak. A sound that dies away ends near nothing.
      let tail = 0;
      for (let i = Math.max(0, last - Math.round(RATE * 0.003)); i <= last; i++) tail = Math.max(tail, Math.abs(buf[i]));
      tail = peak > 0 ? tail / peak : 0;
      out.push({
        id: c.id, name: c.name, take, error, peak, rms: Math.sqrt(sum / Math.max(1, last - first + 1)), bad,
        onset: first < 0 ? -1 : first / RATE, end: last < 0 ? -1 : (last + 1) / RATE, tail,
        bright: weight > 0 ? (weighted / weight) * 50 : 0, // zero crossings per 10 ms → Hz
        env: env.slice(0, 150), pcm: c.wav && take === 0 ? Array.from(buf.subarray(0, Math.min(buf.length, Math.ceil(((last < 0 ? 0 : last) / RATE + 0.1) * RATE)))) : null,
      });
    }
    Math.random = random;
    return out;
  }, wanted.map((c) => ({ ...c, wav: !!outDir })));

  // One line per sound: the first take, with the quietest and the loudest peak of all its takes.
  const takes = rendered;
  const rendered1 = takes.filter((r) => r.take === 0);
  for (const r of rendered1) {
    const all = takes.filter((t) => t.id === r.id);
    r.low = Math.min(...all.map((t) => t.peak)); r.high = Math.max(...all.map((t) => t.peak));
    r.bad += all.reduce((n, t) => n + (t.take ? t.bad : 0), 0);
    r.end = Math.max(...all.map((t) => t.end)); r.tail = Math.max(...all.map((t) => t.tail));
  }
  const byId = new Map(rendered1.map((r) => [r.id, r]));
  const lines = [];
  console.log('sound          peak (range)  loud   starts  lasts   pitch   result');
  for (const r of rendered1) {
    const bad = [];
    if (r.error) bad.push(`threw: ${r.error}`);
    if (r.bad > 0) bad.push(`${r.bad} samples are not numbers`);
    if (r.low < QUIET) bad.push(r.low === 0 ? 'silent' : `too quiet (peak ${r.low.toFixed(4)} at its quietest; the line is ${QUIET})`);
    if (r.high > 1) bad.push(`clips on its own (peak ${r.high.toFixed(2)})`);
    if (r.onset > 0.025 && !SLOW_START.has(r.name)) bad.push(`starts ${Math.round(r.onset * 1000)} ms late`);
    if (r.end > 1.5) bad.push(`still sounding after ${r.end.toFixed(2)} s`);
    if (r.tail > 0.05) bad.push(`stops at ${Math.round(r.tail * 100)}% of its peak instead of dying away: it will click`);
    if (bad.length) failed++;
    const line = `${r.id.padEnd(14)} ${r.low.toFixed(3)}–${r.high.toFixed(3)}  ${r.rms.toFixed(3)}  ${String(Math.max(0, Math.round(r.onset * 1000))).padStart(3)} ms  ${String(Math.round((r.end - r.onset) * 1000)).padStart(4)} ms  ${String(Math.round(r.bright)).padStart(5)} Hz  ${bad.length ? `FAIL: ${bad.join('; ')}` : 'ok'}`;
    lines.push(line);
    console.log(line);
  }
  // Told apart: the loudness curves, each scaled to its own peak, differ on average by more than a tenth, or one is
  // at least a third brighter than the other, or one lasts at least half as long again.
  console.log('');
  for (const [a, b] of APART) {
    const x = byId.get(a), y = byId.get(b);
    if (!x || !y) continue;
    const mx = Math.max(...x.env, 1e-9), my = Math.max(...y.env, 1e-9);
    const n = Math.ceil(Math.max(x.end, y.end) * 100);
    let d = 0;
    for (let i = 0; i < n; i++) d += Math.abs((x.env[i] ?? 0) / mx - (y.env[i] ?? 0) / my);
    const shape = d / Math.max(1, n);
    const bright = Math.max(x.bright, y.bright) / Math.max(1, Math.min(x.bright, y.bright));
    const lx = x.end - x.onset, ly = y.end - y.onset;
    const length = Math.max(lx, ly) / Math.max(0.001, Math.min(lx, ly));
    const ok = shape > 0.1 || bright > 1.33 || length > 1.5;
    if (!ok) failed++;
    const line = `${ok ? 'apart  ' : 'ALIKE  '} ${a} / ${b}: loudness over time differs by ${shape.toFixed(2)}, brightness by ×${bright.toFixed(2)}, length by ×${length.toFixed(2)}`;
    lines.push(line);
    console.log(line);
  }

  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    for (const r of rendered1) {
      if (!r.pcm) continue;
      const n = r.pcm.length, wav = Buffer.alloc(44 + n * 2);
      wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(44100, 24); wav.writeUInt32LE(88200, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
      for (let i = 0; i < n; i++) wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(r.pcm[i] * 32767))), 44 + i * 2);
      writeFileSync(join(outDir, `${r.id.replace(':', '-')}.wav`), wav);
    }
    writeFileSync(join(outDir, 'README.txt'), `Every sound effect of Geometry Rush, as the game synthesises it, at the level it reaches the effects bus.\nMade by: npm run sounds -- --out ${outDir}\nThese are for listening to. The numbers below say only that each sound exists, starts, ends and does not clip.\n\n${lines.join('\n')}\n`);
    console.log(`\n${rendered1.length} sounds written to ${outDir}/ for listening.`);
  }
  console.log(failed ? `\n${failed} checks failed.` : `\n${rendered1.length} sounds measured, all passed. Nobody has heard them: that takes ears.`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
