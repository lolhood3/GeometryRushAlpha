import { Game } from '../game/game.ts';
import { getLevel, LEVEL_IDS } from '../game/levels/index.ts';
import { ProfileStore, type KeyValueStore } from '../game/progression/store.ts';
import type { Quality } from '../game/progression/profile.ts';
import { SCENE_IDS, SWITCHES, TIER_SWITCHES, type SceneSwitches, type SwitchKey, type Tier } from '../game/scene/index.ts';

/**
 * The look room: `?look` in the address.
 *
 * The places of 3.0, drawn by the game itself with the game's own run going through them, and nothing else: no
 * menus, no sound, no save. It is there for two things nobody can do from a development machine. One is to look:
 * every part of a scene can be switched off by itself, the song's parts can be jumped to, and the arc can be held
 * anywhere. The other is to measure, on the device in the hand: how smooth the run is, and what each part of the
 * scene costs there. Those numbers are the device's own, and they can be copied out as text.
 *
 * It keeps its own settings in memory and never reads or writes the player's save. It is in every build and
 * loaded only when asked for, like `?listen` and `?selftest`.
 */

const CSS = `
#look{position:fixed;top:0;right:0;bottom:0;width:min(360px,92vw);overflow:auto;background:#0b0d14ee;color:#e8ebf4;font:13px/1.45 'Geist Variable',system-ui,sans-serif;padding:12px 14px 28px;z-index:30;border-left:1px solid #20263a;-webkit-overflow-scrolling:touch}
#look.is-shut{display:none}
#look h1{font:600 15px/1.2 'Unbounded Variable',system-ui,sans-serif;margin:0 96px 6px 0}
#look h2{font:600 11px/1.2 'Geist Variable',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8f97ad;margin:16px 0 6px}
#look p{margin:0 0 8px;color:#aab1c5}
#look button,#look select{font:inherit;color:#e8ebf4;background:#222a40;border:1px solid #323c5a;border-radius:7px;padding:6px 10px;cursor:pointer;min-height:32px}
#look button:hover{background:#2c3653}
#look button.is-on{background:#1b6f95;border-color:#2a93c2}
#look button:disabled{opacity:.45;cursor:default}
#look .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 6px}
#look label{display:flex;gap:8px;align-items:center;padding:3px 0;cursor:pointer;user-select:none}
#look label small{color:#7f879d;min-width:26px}
#look input[type=range]{flex:1;min-width:120px}
#look pre{margin:6px 0 0;padding:8px;background:#141826;border-radius:7px;font:11.5px/1.5 'Geist Mono Variable',ui-monospace,monospace;white-space:pre-wrap;word-break:break-word;color:#cfd5e6}
#look .dev{font:12px/1.55 'Geist Mono Variable',ui-monospace,monospace;color:#cfd5e6;background:#141826;border-radius:7px;padding:8px;white-space:pre-wrap}
#look-toggle{position:fixed;top:8px;right:8px;z-index:31;font:600 12px 'Geist Variable',system-ui,sans-serif;color:#e8ebf4;background:#0b0d14cc;border:1px solid #323c5a;border-radius:7px;padding:7px 11px;cursor:pointer}
#look-busy{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:31;font:600 13px 'Geist Variable',system-ui,sans-serif;color:#0b0d14;background:#ffd98a;border-radius:8px;padding:8px 14px;display:none;max-width:90vw;text-align:center}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** A save that lives in memory: the look room's settings are its own. */
function memory(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Frame figures over a stretch: the times between frames, and the times a frame took to draw. */
class Sample {
  readonly gaps: number[] = [];
  readonly draws: number[] = [];
  readonly gpu: number[] = [];
}

export interface Figures {
  frames: number;
  /** Time between frames: the middle one, the worst 1%, and the share over 25 ms. What the player gets. */
  gap: number;
  gap99: number;
  late: number;
  /** Time to draw a frame: the middle one and the worst 1%. With `finish`, this includes the graphics chip. */
  draw: number;
  draw99: number;
  /** What the graphics chip reported, where it can be asked; else -1. */
  gpu: number;
}

function quantile(v: number[], q: number): number {
  if (v.length === 0) return 0;
  const s = v.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

function figures(s: Sample): Figures {
  let late = 0;
  for (const g of s.gaps) if (g > 25) late++;
  return {
    frames: s.gaps.length, gap: quantile(s.gaps, 0.5), gap99: quantile(s.gaps, 0.99), late: s.gaps.length ? late / s.gaps.length : 0,
    draw: quantile(s.draws, 0.5), draw99: quantile(s.draws, 0.99), gpu: s.gpu.length ? quantile(s.gpu, 0.5) : -1,
  };
}

/** One way of drawing the frame, to be compared with another. */
interface Config {
  name: string;
  quality: Tier;
  scenes: boolean;
  /** null: as the quality has them. */
  lights: boolean | null;
  off?: SwitchKey;
}

const BASE: Config[] = [
  { name: 'High, scene', quality: 'high', scenes: true, lights: null },
  { name: 'High, before scenes', quality: 'high', scenes: false, lights: null },
  { name: 'High, as 2.6 drew', quality: 'high', scenes: false, lights: false },
  { name: 'Medium, scene', quality: 'medium', scenes: true, lights: null },
  { name: 'Medium, before scenes', quality: 'medium', scenes: false, lights: null },
  { name: 'Low, scene', quality: 'low', scenes: true, lights: null },
  { name: 'Low, before scenes', quality: 'low', scenes: false, lights: null },
];

export interface LookApi {
  game: Game;
  /** Smoothness of the run as played, scene against no scene, `seconds` each, `rounds` times over. */
  smoothness(seconds?: number, rounds?: number): Promise<string>;
  /** What each way of drawing costs, and each part of the scene, on a held frame. */
  cost(seconds?: number, rounds?: number): Promise<string>;
  results(): string;
}

export function startLook(): void {
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  const ui = document.getElementById('ui');
  if (ui) ui.style.display = 'none';
  const style = el('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const store = new ProfileStore(memory());
  let quality: Tier = 'high';
  let reduced = false;
  const settings = () => ({ ...store.profile.settings, quality: quality as Quality, particles: true, muted: true, music: 0, sfx: 0, reducedMotion: reduced, showFps: false });
  store.profile = { ...store.profile, settings: settings(), lastLevel: SCENE_IDS[0] ?? LEVEL_IDS[0] };
  const game = new Game(canvas, store);
  let track = SCENE_IDS[0] ?? LEVEL_IDS[0];
  game.applySettings(settings());
  game.setShowcase(track, 0);
  game.start();

  const panel = el('div');
  panel.id = 'look';
  document.body.appendChild(panel);
  const toggle = el('button', '', 'Hide panel');
  toggle.id = 'look-toggle';
  document.body.appendChild(toggle);
  toggle.onclick = () => { const shut = panel.classList.toggle('is-shut'); toggle.textContent = shut ? 'Look room' : 'Hide panel'; };
  const busy = el('div');
  busy.id = 'look-busy';
  document.body.appendChild(busy);

  panel.appendChild(el('h1', '', 'Geometry Rush 3.0 · look room'));
  panel.appendChild(el('p', '', 'The game\'s own picture with its own run going through it; no sound, no save. Switch parts of the place off to see what each is, and measure what each costs on this device.'));

  /* ---- view ---- */
  panel.appendChild(el('h2', '', 'View'));
  const viewRow = el('div', 'row');
  const pick = el('select');
  for (const id of LEVEL_IDS) {
    const o = el('option', '', `${getLevel(id).meta.name}${SCENE_IDS.includes(id) ? '' : ' (no scene yet)'}`);
    o.value = id;
    pick.appendChild(o);
  }
  pick.value = track;
  viewRow.appendChild(pick);
  const hold = el('button', '', 'Hold');
  viewRow.appendChild(hold);
  const motion = el('button', '', 'Reduced motion');
  viewRow.appendChild(motion);
  panel.appendChild(viewRow);
  const parts = el('div', 'row');
  panel.appendChild(parts);
  const fillParts = (): void => {
    parts.textContent = '';
    game.showcaseParts().forEach((name, i) => {
      const b = el('button', '', `${i + 1} ${name}`);
      b.onclick = () => { game.showcaseHold = false; hold.classList.remove('is-on'); game.setShowcase(track, i); };
      parts.appendChild(b);
    });
  };
  fillParts();
  pick.onchange = () => { track = pick.value; game.setShowcase(track, 0); fillParts(); };
  hold.onclick = () => { game.showcaseHold = !game.showcaseHold; hold.classList.toggle('is-on', game.showcaseHold); };
  motion.onclick = () => { reduced = !reduced; motion.classList.toggle('is-on', reduced); game.applySettings(settings()); };

  const arcRow = el('div', 'row');
  const arcFollow = el('button', 'is-on', 'Arc follows the song');
  const arc = el('input');
  arc.type = 'range'; arc.min = '0'; arc.max = '100'; arc.value = '55';
  arcRow.append(arcFollow, arc);
  panel.appendChild(arcRow);
  arcFollow.onclick = () => { game.arcHold = null; arcFollow.classList.add('is-on'); };
  arc.oninput = () => { game.arcHold = Number(arc.value) / 100; arcFollow.classList.remove('is-on'); };

  /* ---- quality and parts ---- */
  panel.appendChild(el('h2', '', 'Drawn as'));
  const modes = el('div', 'row');
  panel.appendChild(modes);
  const boxes = new Map<SwitchKey, HTMLInputElement>();
  const modeButtons: HTMLButtonElement[] = [];
  const apply = (c: Config): void => {
    quality = c.quality;
    game.scenes = c.scenes;
    game.lightsForce = c.lights;
    const sw: SceneSwitches = { ...TIER_SWITCHES[c.quality] };
    if (c.off) sw[c.off] = false;
    Object.assign(game.sceneForce, sw);
    game.applySettings(settings());
    for (const [k, box] of boxes) box.checked = c.scenes && sw[k];
  };
  BASE.forEach((c) => {
    const b = el('button', '', c.name);
    b.onclick = () => { apply(c); for (const o of modeButtons) o.classList.toggle('is-on', o === b); };
    modeButtons.push(b);
    modes.appendChild(b);
  });
  modeButtons[0].classList.add('is-on');

  panel.appendChild(el('h2', '', 'Parts of the scene'));
  for (const s of SWITCHES) {
    const label = el('label');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = true;
    box.onchange = () => { game.sceneForce[s.key] = box.checked; };
    boxes.set(s.key, box);
    label.append(box, el('small', '', s.part), s.label);
    panel.appendChild(label);
  }
  apply(BASE[0]);

  /* ---- this device ---- */
  panel.appendChild(el('h2', '', 'This device'));
  const dev = el('div', 'dev', '…');
  panel.appendChild(dev);

  const live = new Sample();
  let rec: Sample | null = null;
  let last = 0;
  /** With this set, every frame is made to finish before the next thing happens, so that its time is its whole cost. */
  let finish = false;
  const pixel = new Uint8Array(4);
  game.onFrame(() => {
    const now = performance.now();
    let draw = game.lastFrameMs;
    if (finish) {
      // Reading a pixel back cannot be answered until everything drawn has been drawn.
      const gl = game.renderer.gl;
      const t = performance.now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      draw += performance.now() - t;
    }
    if (last > 0) {
      const gap = now - last;
      if (gap < 1000) {
        live.gaps.push(gap); live.draws.push(draw);
        if (live.gaps.length > 600) { live.gaps.shift(); live.draws.shift(); }
        if (rec) { rec.gaps.push(gap); rec.draws.push(draw); if (game.renderer.gpuMs >= 0) rec.gpu.push(game.renderer.gpuMs); }
      }
    }
    last = now;
  });
  game.renderer.timeGpu = true;
  const showDevice = (): void => {
    const r = game.renderer;
    const f = figures(live);
    const gpu = r.diag.gpu;
    const now = game.sceneNow;
    dev.textContent = [
      gpu ? gpu.renderer : 'graphics chip unknown',
      `canvas ${r.width}×${r.height}, ${r.pixelRatio.toFixed(2)} px per CSS px (screen ${window.devicePixelRatio.toFixed(2)})`,
      `between frames  ${f.gap.toFixed(1)} ms middle · ${f.gap99.toFixed(1)} ms worst 1% · ${(f.late * 100).toFixed(1)}% over 25 ms`,
      `to hand over    ${f.draw.toFixed(2)} ms middle · ${f.draw99.toFixed(2)} ms worst 1%${finish ? ' (finished)' : ''}`,
      `graphics chip   ${r.gpuTimer ? (r.gpuMs >= 0 ? `${r.gpuMs.toFixed(2)} ms a frame` : 'no answer yet') : 'cannot be timed here'}`,
      `instances ${r.lastInstances} (solid ${r.lastSolid}, lit ${r.lastLit}) · draw calls ${r.lastCalls}`,
      `scene ${now.on ? 'on' : 'off'} · arc ${(now.arc * 100).toFixed(0)}% · beat ${game.beatNow.toFixed(1)}`,
    ].join('\n');
  };
  setInterval(showDevice, 500);

  /* ---- measuring ---- */
  panel.appendChild(el('h2', '', 'Measure'));
  panel.appendChild(el('p', '', 'Leave the device alone while a measurement runs, on mains power if it has it, with nothing else open. Then copy the results and send them.'));
  const mrow = el('div', 'row');
  const bSmooth = el('button', '', 'Smoothness (1 min)');
  const bCost = el('button', '', 'Cost of each part (3 min)');
  const bCopy = el('button', '', 'Copy results');
  mrow.append(bSmooth, bCost, bCopy);
  panel.appendChild(mrow);
  const out = el('pre', '', 'No measurement yet.');
  panel.appendChild(out);
  let report = '';

  const header = (): string => {
    const r = game.renderer;
    return [
      `Geometry Rush look room · ${new Date().toISOString()}`,
      `${r.diag.gpu ? r.diag.gpu.renderer : 'graphics chip unknown'}`,
      `${navigator.userAgent}`,
      `window ${window.innerWidth}×${window.innerHeight} CSS px, screen ratio ${window.devicePixelRatio}`,
      `track ${track}`,
    ].join('\n');
  };
  const say = (text: string): void => { busy.style.display = text ? 'block' : 'none'; busy.textContent = text; };
  const lock = (on: boolean): void => { for (const b of [bSmooth, bCost]) b.disabled = on; };
  const pad = (s: string, n: number): string => (s.length >= n ? s : s + ' '.repeat(n - s.length));
  const num = (v: number, d = 1): string => v.toFixed(d).padStart(6);

  /**
   * How smooth the run is as it is played: the scene against the same run before there were scenes, in turns, so
   * that whatever else the device is doing falls on both alike.
   */
  async function smoothness(seconds = 13, rounds = 2): Promise<string> {
    lock(true);
    game.setGoverning(false);
    finish = false;
    const tiers: Tier[] = ['high', 'medium', 'low'];
    const pairs: Config[] = [];
    for (const q of [tiers[0]]) pairs.push(BASE.find((c) => c.quality === q && c.scenes)!, BASE.find((c) => c.quality === q && !c.scenes && c.lights === null)!);
    const got = pairs.map(() => new Sample());
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < pairs.length; i++) {
        say(`Smoothness: ${pairs[i].name}, round ${round + 1} of ${rounds}`);
        apply(pairs[i]);
        // The same stretch of the same run every time: from the first drop.
        game.showcaseHold = false;
        game.setShowcase(track, 2);
        await sleep(400);
        rec = got[i];
        await sleep(seconds * 1000);
        rec = null;
      }
    }
    const lines = [header(), '', `SMOOTHNESS · the run as played from the first drop, ${seconds} s × ${rounds} each, in turns`,
      `${pad('', 24)}  frames  middle  worst1%  over25ms`];
    pairs.forEach((c, i) => {
      const f = figures(got[i]);
      lines.push(`${pad(c.name, 24)}  ${String(f.frames).padStart(6)}  ${num(f.gap)}  ${num(f.gap99)}   ${num(f.late * 100)}%`);
    });
    lines.push('Wanted: middle at the screen\'s own rate (16.7 ms at 60 Hz) and no more than 1% over 25 ms.');
    apply(BASE[0]);
    game.setGoverning(true);
    say('');
    lock(false);
    report = `${lines.join('\n')}\n\n${report}`;
    out.textContent = report;
    return report;
  }

  /**
   * What each way of drawing costs. The run is held at one moment so that every measurement draws the same frame,
   * and each frame is made to finish before it is timed, so the time is all of its cost (the graphics chip's
   * included) whatever the screen's rate is. Each thing is measured `rounds` times, in turns with the others.
   */
  async function cost(seconds = 2.2, rounds = 2): Promise<string> {
    lock(true);
    game.setGoverning(false);
    game.showcaseHold = false;
    apply(BASE[0]);
    game.setShowcase(track, 2);
    say('Cost: getting to the moment to measure');
    await sleep(3200);
    game.showcaseHold = true;
    finish = true;
    const configs: Config[] = [...BASE];
    for (const s of SWITCHES) configs.push({ name: `  without ${s.part} ${s.label}`, quality: 'high', scenes: true, lights: null, off: s.key });
    const got = configs.map(() => new Sample());
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < configs.length; i++) {
        say(`Cost: ${configs[i].name.trim()} (${round * configs.length + i + 1} of ${rounds * configs.length})`);
        apply(configs[i]);
        await sleep(350);
        rec = got[i];
        await sleep(seconds * 1000);
        rec = null;
      }
    }
    finish = false;
    const all = figures(got[0]);
    const timer = game.renderer.gpuTimer;
    const lines = [header(), '', `COST · one held frame (first drop), every frame finished before it is timed, ${seconds} s × ${rounds} each, in turns`,
      `canvas at High ${game.renderer.width}×${game.renderer.height}`,
      `${pad('', 30)}  frames   draw ms  worst1%${timer ? '   chip ms' : ''}   against High scene`];
    configs.forEach((c, i) => {
      const f = figures(got[i]);
      const d = f.draw - all.draw;
      const rel = i === 0 ? '' : c.off ? `part costs ${(-d).toFixed(2)} ms (${(all.draw > 0 ? (-d / all.draw) * 100 : 0).toFixed(1)}%)` : `${d >= 0 ? '+' : ''}${d.toFixed(2)} ms`;
      lines.push(`${pad(c.name, 30)}  ${String(f.frames).padStart(6)}  ${num(f.draw, 2)}  ${num(f.draw99, 2)}${timer ? `  ${f.gpu >= 0 ? num(f.gpu, 2) : '     –'}` : ''}   ${rel}`);
    });
    lines.push('A part\'s cost is High scene minus the same without it. Differences smaller than the spread between two rounds of one thing mean nothing.');
    game.showcaseHold = false;
    apply(BASE[0]);
    game.setGoverning(true);
    say('');
    lock(false);
    report = `${lines.join('\n')}\n\n${report}`;
    out.textContent = report;
    return report;
  }

  bSmooth.onclick = () => { void smoothness(); };
  bCost.onclick = () => { void cost(); };
  bCopy.onclick = () => {
    const text = report || 'No measurement yet.';
    const done = (): void => { bCopy.textContent = 'Copied'; setTimeout(() => { bCopy.textContent = 'Copy results'; }, 1500); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => { selectAll(out); });
    else selectAll(out);
  };

  (window as unknown as { __look: LookApi }).__look = { game, smoothness, cost, results: () => report };
}

function selectAll(node: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(node);
  const sel = window.getSelection();
  if (sel) { sel.removeAllRanges(); sel.addRange(range); }
}
