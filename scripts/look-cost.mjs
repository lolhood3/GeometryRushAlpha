/**
 * What the scenes cost, measured and not assumed (see docs/VISUAL-3.0.md, section 4).
 *
 * It opens the look room (`?look`) and presses its two measuring buttons, which are the same ones a person presses
 * on a device, so the method here and there is one method:
 *
 *   cost        One held frame of the first drop, drawn every way there is, in turns: with the scene and before
 *               there were scenes at each quality setting, as 2.6 drew it, and the scene with each of its parts
 *               switched off by itself. Every frame is made to finish before it is timed.
 *   smoothness  The run as played from the first drop, scene against no scene, in turns.
 *   --v26 URL   Also the real 2.6.0, served at URL (a worktree of commit 2ce61f8 with its own dev server), against
 *               this tree: the same reference run through the first drop, each played `--rounds` times in turns,
 *               timed frame to frame.
 *
 *   node scripts/look-cost.mjs                         cost and smoothness, dev server on port 5173
 *   node scripts/look-cost.mjs --only cost --seconds 3 --rounds 3
 *   node scripts/look-cost.mjs --v26 http://127.0.0.1:5174/
 *   node scripts/look-cost.mjs --size 844x390          the size of a phone held sideways
 *
 * READ THIS BEFORE BELIEVING A NUMBER. In a headless browser the picture is drawn by a software renderer on the
 * processor. What is cheap or dear there is not what is cheap or dear on a graphics chip: a shader that costs a
 * tenth of the frame here may cost nothing on a phone, and the other way round. These figures are for catching a
 * change that makes things worse on the same machine, and for the limits the roadmap sets on this machine. What a
 * Chromebook or a phone does is only known from the look room opened on it.
 *
 * Needs a Chrome or Chromium (CHROME_PATH, CHROME_ARGS as for `npm run visual`) and the development build.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { arg, open, sleep } from './look/browser.mjs';
import { mid } from './visual/profiles.mjs';

const url = arg('url', 'http://localhost:5173/');
const only = arg('only', '');
const seconds = Number(arg('seconds', '2.5'));
const rounds = Number(arg('rounds', '2'));
const [w, h] = arg('size', '1366x768').split('x').map(Number);
const out = resolve(arg('out', 'look-report'));
const v26 = arg('v26', '');
mkdirSync(out, { recursive: true });
let text = '';
const say = (s) => { console.log(s); text += `${s}\n`; };

if (!v26 || only) {
  const { browser, page, logs } = await open(`${url}?look`, w, h);
  if (!only || only === 'cost') {
    const report = await page.evaluate((s, r) => window.__look.cost(s, r), seconds, rounds);
    say(report.split('\n\n').slice(0, 2).join('\n\n'));
    say('');
  }
  if (!only || only === 'smoothness') {
    const report = await page.evaluate((s, r) => window.__look.smoothness(s, r), Math.max(8, seconds * 4), rounds);
    say(report.split('\n\n').slice(0, 2).join('\n\n'));
    say('');
  }
  if (logs.length) say(`console: ${logs.slice(0, 5).join(' | ')}`);
  await browser.close();
}

if (v26) {
  // The same run on both trees: the reference run of Genesis, played by the game itself, timed from frame to frame
  // through the first drop. The two are played in turns so that the machine's mood falls on both.
  const { REPLAYS } = await import('../src/game/levels/replays.ts');
  const profile = JSON.parse(JSON.stringify(mid));
  profile.settings = { ...profile.settings, quality: 'high', particles: true, muted: true, music: 0, sfx: 0, autoRetry: true };
  const play = async (base) => {
    const { browser, page } = await open('', w, h);
    await page.evaluateOnNewDocument((value) => { localStorage.setItem('geometry_rush_v2_profile', value); }, JSON.stringify(profile));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForSelector('.title', { timeout: 120000 });
    await sleep(1500);
    for (let i = 0; i < 5 && !(await page.$('.menu-item')); i++) { await page.keyboard.press('Enter'); await sleep(1500); }
    await page.evaluate(() => window.__grUi.play('genesis', false));
    await page.waitForSelector('.hud', { timeout: 30000 });
    const got = await page.evaluate((toggles) => new Promise((done) => {
      const s = window.__gr.sim;
      const step = s.step.bind(s);
      s.step = function () { let held = false; for (let i = 0; i < toggles.length && toggles[i] <= s.tick; i++) held = !held; s.setInput(held); return step(); };
      const gaps = [];
      let last = 0;
      const tick = (now) => {
        const b = window.__gr.sim.beat;
        if (b >= 34 && b < 62 && last > 0) gaps.push(now - last);
        last = now;
        if (b >= 62 || window.__gr.sim.dead) done({ gaps, dead: window.__gr.sim.dead, beat: b });
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }), REPLAYS.genesis);
    await browser.close();
    return got;
  };
  const sides = [['2.6.0', v26], ['this tree', url]];
  const all = sides.map(() => []);
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < sides.length; i++) {
      const g = await play(sides[i][1]);
      if (g.dead) say(`  ${sides[i][0]}: the run died at beat ${g.beat.toFixed(1)}; its figures are of a shorter stretch`);
      all[i].push(g.gaps);
      const s = g.gaps.slice().sort((a, b) => a - b);
      say(`  round ${r + 1} ${sides[i][0].padEnd(10)} ${s.length} frames, middle ${s[s.length >> 1].toFixed(1)} ms`);
    }
  }
  say('');
  say(`2.6.0 AGAINST THIS TREE · Genesis, High, ${w}×${h}, the reference run through the first drop (beats 34 to 62), ${rounds} rounds in turns`);
  const mids = [];
  sides.forEach(([name], i) => {
    const s = all[i].flat().sort((a, b) => a - b);
    const m = s[s.length >> 1];
    mids.push(m);
    say(`${name.padEnd(10)}  ${String(s.length).padStart(5)} frames  middle ${m.toFixed(1)} ms  worst 1% ${s[Math.floor(s.length * 0.99)].toFixed(1)} ms`);
  });
  say(`this tree against 2.6.0: ${mids[1] >= mids[0] ? '+' : ''}${(mids[1] - mids[0]).toFixed(1)} ms (${((mids[1] / mids[0] - 1) * 100).toFixed(1)}%)`);
}
say('Software renderer: these figures say nothing about a graphics chip. See the head of scripts/look-cost.mjs.');
writeFileSync(join(out, `cost${v26 ? '-v26' : ''}.txt`), text);
