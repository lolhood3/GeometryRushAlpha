import { AudioEngine } from '../engine/audio/engine.ts';
import { LOOKAHEAD, MusicPlayer } from '../engine/audio/music.ts';
import { renderSong } from '../engine/audio/offline.ts';
import { getCompiled, Tone, type Song } from '../engine/audio/song.ts';
import { TRACK_SONGS, getSong } from '../game/music/songs.ts';

/**
 * The listening room: `?listen` in the address.
 *
 * Every soundtrack of 3.0, played by the game's own player through the game's own mixer, with nothing else going
 * on: no level, no effects, no picture. It exists because the music was written and balanced from measurements
 * and nobody had heard it; a person has to. Each part can be started by itself, each join between two parts can
 * be heard from two bars before it, each instrument can be switched off, and a song can be rendered to a file.
 *
 * It is in every build and loaded only when asked for, like `?selftest`.
 */

const NAMES: Record<string, string> = { genesis: 'Genesis', velocity: 'Velocity', overdrive: 'Overdrive', quantum: 'Quantum', apex: 'Apex', eclipse: 'Eclipse', menu: 'Menu' };
const NOTE = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MODE = (scale: number[]): string => {
  const k = scale.join(',');
  return k === '0,2,3,5,7,8,10' ? 'minor' : k === '0,1,3,5,7,8,10' ? 'phrygian' : k === '0,2,3,5,7,8,11' ? 'harmonic minor' : k === '0,2,3,5,7,9,10' ? 'dorian' : 'mode';
};
const WHAT: Record<string, string> = {
  genesis: 'Warm and open. Round kick, hand claps, a plucked figure, the 2.6 tune on a soft saw; bells answer in the second drop.',
  velocity: 'Speed. Galloping hat, rolling bass, the tune on a hollow pulse; half-time break; the last four bars a tone higher.',
  overdrive: 'Heat. Driven kick, snarling bass, stabs between the beats, toms; the riff starts low and reaches the lead at the drop.',
  quantum: 'Uncertainty. The kick falls 3+3+2, metallic hats, the figure on glass with bells from the sides; last part a tone up.',
  apex: 'The summit. Long heavy kick, wide detuned lead, the anthem in the drops; the last three parts a tone higher.',
  eclipse: 'New. A broken beat instead of four kicks a bar, slightly swung; growling bass, bell lead, organ chords. No level yet.',
  menu: 'The looping piece behind the menus. Same notes as 2.6, new instruments.',
};
/** The switches: a name and the tones it turns off. */
const PARTS: [string, number[]][] = [
  ['Kick', [Tone.Kick]], ['Snare, claps, toms', [Tone.Snare, Tone.Clap, Tone.Rim, Tone.Tom]], ['Hats, shaker', [Tone.Hat, Tone.Open, Tone.Shaker]],
  ['Bass', [Tone.Bass]], ['Arpeggio', [Tone.Arp]], ['Lead', [Tone.Lead]], ['Second voice', [Tone.Counter]], ['Chords', [Tone.Pad]], ['Stabs', [Tone.Stab]],
  ['Risers, crashes', [Tone.Riser, Tone.Down, Tone.Crash]],
];

const CSS = `
#listen{position:fixed;inset:0;overflow:auto;background:#0b0d14;color:#e8ebf4;font:15px/1.5 'Geist Variable',system-ui,sans-serif;padding:24px clamp(16px,4vw,48px) 64px;z-index:1}
#listen h1{font:600 22px/1.2 'Unbounded Variable',system-ui,sans-serif;margin:0 0 6px}
#listen p{margin:0 0 10px;max-width:76ch;color:#aab1c5}
#listen .bar{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;margin:14px 0 6px;padding:12px 14px;background:#141826;border-radius:10px}
#listen label{display:inline-flex;gap:6px;align-items:center;color:#c9cfdf;cursor:pointer;user-select:none}
#listen .song{margin-top:16px;padding:14px;background:#141826;border-radius:10px;border:1px solid #20263a}
#listen .song.is-on{border-color:#5ad1ff}
#listen .head{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:baseline}
#listen .head b{font:600 17px 'Unbounded Variable',system-ui,sans-serif}
#listen .head span{color:#8f97ad;font-size:13px}
#listen button{font:inherit;color:#e8ebf4;background:#222a40;border:1px solid #323c5a;border-radius:7px;padding:6px 12px;cursor:pointer}
#listen button:hover{background:#2c3653}
#listen button.go{background:#1b6f95;border-color:#2a93c2}
#listen .line{position:relative;display:flex;height:46px;margin:12px 0 4px;border-radius:7px;overflow:hidden}
#listen .part{position:relative;flex:0 0 auto;border:0;border-right:1px solid #0b0d14;border-radius:0;padding:0 2px;font-size:12px;overflow:hidden;white-space:nowrap}
#listen .part.k-intro{background:#27304a}#listen .part.k-build{background:#3a3f6b}#listen .part.k-drop{background:#8a3d6e}
#listen .part.k-break{background:#24504f}#listen .part.k-lift{background:#7a5a2c}#listen .part.k-menu{background:#2d3350}
#listen .part small{display:block;color:#ffffffa0;font-size:10px}
#listen .head2{position:absolute;top:0;bottom:0;width:2px;background:#fff;pointer-events:none;display:none}
#listen .joins{display:flex;height:22px;position:relative}
#listen .joins button{position:absolute;transform:translateX(-50%);padding:0 6px;font-size:11px;line-height:18px;border-radius:9px}
#listen .now{font:13px 'Geist Mono Variable',ui-monospace,monospace;color:#9fe3ff;min-height:20px}
#listen a{color:#7fd6ff}
#listen .dev{margin-top:18px;padding:14px;background:#141826;border-radius:10px;border:1px solid #20263a}
#listen .dev pre{margin:8px 0;font:12.5px/1.55 'Geist Mono Variable',ui-monospace,monospace;color:#c9cfdf;white-space:pre-wrap}
#listen .warn{color:#ffd58a}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function wav(left: Float32Array, right: Float32Array, rate: number): Blob {
  const n = left.length;
  const v = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), true);
    v.setInt16(46 + i * 4, Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), true);
  }
  return new Blob([v], { type: 'audio/wav' });
}

export function startListening(): void {
  const audio = new AudioEngine();
  const music = new MusicPlayer(audio);
  const muted = new Set<number>();
  music.muted = muted;
  let volume = 0.8;
  const setVolume = (): void => audio.setVolumes({ master: 0.8, music: volume, sfx: 0.8, muted: false });

  const style = el('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  for (const id of ['stage', 'ui']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
  const root = el('div');
  root.id = 'listen';
  document.body.appendChild(root);

  root.appendChild(el('h1', '', 'Geometry Rush 3.0 · listening room'));
  root.appendChild(el('p', '', 'The six soundtracks of 3.0 and the menu piece, played by the game\'s own player and mixer with nothing else running. They were written and balanced from measurements; this page is for hearing them. Press a part to start there, an arrow to hear the two bars that lead into a part, the switches to take instruments out.'));
  const play = el('p');
  play.append('The five tracks that have a level can be heard with their gameplay in ');
  const link = el('a', '', 'the game itself');
  link.href = location.pathname;
  play.append(link, ' (their layouts are still those of 2.6). Eclipse has no level yet and can only be heard here.');
  root.appendChild(play);

  const bar = el('div', 'bar');
  const vol = el('input');
  vol.type = 'range'; vol.min = '0'; vol.max = '1'; vol.step = '0.05'; vol.value = String(volume);
  vol.addEventListener('input', () => { volume = Number(vol.value); setVolume(); });
  const vl = el('label', '', 'Music volume ');
  vl.appendChild(vol);
  bar.appendChild(vl);
  for (const [name, tones] of PARTS) {
    const l = el('label');
    const c = el('input');
    c.type = 'checkbox'; c.checked = true;
    c.addEventListener('change', () => { for (const t of tones) { if (c.checked) muted.delete(t); else muted.add(t); } });
    l.append(c, name);
    bar.appendChild(l);
  }
  root.appendChild(bar);
  root.appendChild(el('p', '', 'A switch takes effect a third of a second later (notes are scheduled that far ahead). 0.8 is the volume a new player gets.'));

  interface Row { song: Song; box: HTMLElement; head: HTMLElement; now: HTMLElement; total: number; go: HTMLButtonElement }
  const rows: Row[] = [];
  let current: Row | null = null;
  let first = true;

  const stop = (): void => {
    music.stop(0.08, true);
    if (current) { current.box.classList.remove('is-on'); current.head.style.display = 'none'; current.now.textContent = ''; current.go.textContent = 'Play'; }
    current = null;
  };
  const start = async (row: Row, from: number): Promise<void> => {
    await audio.unlock();
    setVolume();
    if (!audio.running) { row.now.textContent = 'The browser has not started audio. Press again.'; return; }
    if (current) stop();
    resetHealth();
    // The first Play of a page also starts the sound card, and the page is busy for a moment after it (0.2 s
    // measured here): the music is given half a second's lead then, as the game gives every run one.
    music.play(row.song, { offset: Math.max(0, from), delay: first ? 0.5 : 0.15 });
    first = false;
    current = row;
    row.box.classList.add('is-on');
    row.head.style.display = 'block';
    row.go.textContent = 'Stop';
  };

  for (const id of [...TRACK_SONGS, 'menu']) {
    const song = getSong(id);
    const c = getCompiled(song);
    const total = c.totalSteps * c.stepDur;
    const box = el('div', 'song');
    const head = el('div', 'head');
    const go = el('button', 'go', 'Play');
    head.append(go, el('b', '', NAMES[id] ?? id), el('span', '', `${song.bpm} bpm · ${NOTE[song.root % 12]} ${MODE(song.scale)} · ${c.totalSteps / 16} bars · ${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}${song.loop ? ' · loops' : ''}`));
    const save = el('button', '', 'Render to a WAV file');
    head.appendChild(save);
    box.appendChild(head);
    box.appendChild(el('p', '', WHAT[id] ?? ''));
    const line = el('div', 'line');
    const joins = el('div', 'joins');
    const playhead = el('div', 'head2');
    const now = el('div', 'now');
    const row: Row = { song, box, head: playhead, now, total, go };
    song.sections.forEach((s, i) => {
      const at = c.starts[i] * c.stepDur;
      const b = el('button', `part k-${s.name.startsWith('menu') ? 'menu' : s.name}`);
      b.style.width = `${(s.bars * 16 / c.totalSteps) * 100}%`;
      b.title = `Play from the ${s.name} (bar ${c.starts[i] / 16 + 1})`;
      b.append(s.name.replace('menu-', ''), el('small', '', `${s.bars} bars`));
      b.addEventListener('click', () => void start(row, at));
      line.appendChild(b);
      if (i > 0) {
        const j = el('button', '', '→');
        j.style.left = `${(c.starts[i] / c.totalSteps) * 100}%`;
        j.title = `Hear the join: two bars before the ${s.name}`;
        j.addEventListener('click', () => void start(row, at - 32 * c.stepDur));
        joins.appendChild(j);
      }
    });
    line.appendChild(playhead);
    go.addEventListener('click', () => { if (current === row) stop(); else void start(row, 0); });
    save.addEventListener('click', () => {
      save.disabled = true;
      save.textContent = 'Rendering…';
      void renderSong(song, song.loop ? { seconds: total } : {}).then((r) => {
        const a = el('a');
        a.href = URL.createObjectURL(wav(r.left, r.right, r.rate));
        a.download = `geometry-rush-3-${id}.wav`;
        a.click();
        save.textContent = 'Render to a WAV file';
        save.disabled = false;
      }).catch(() => { save.textContent = 'This browser could not render it'; });
    });
    box.append(line, joins, now);
    root.appendChild(box);
    rows.push(row);
  }

  // What this device says about itself, and how the music is getting on: the first such figures from a real device.
  const dev = el('div', 'dev');
  const devHead = el('div', 'head');
  devHead.append(el('b', '', 'This device'), el('span', '', 'what the browser reports and how the player is keeping up, since the last Play'));
  const copy = el('button', '', 'Copy');
  devHead.appendChild(copy);
  const devText = el('pre');
  dev.append(devHead, devText, el('p', '', 'If a track stumbles, these figures say why: a look-ahead that reached zero means the page was kept from running for that long and notes were given up; underruns mean the sound card was not fed in time. Copying them into a report is the most useful thing a real device can tell this project at the moment.'));
  root.appendChild(dev);
  copy.addEventListener('click', () => { void navigator.clipboard?.writeText(devText.textContent ?? '').then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }).catch(() => {}); });
  let frameMax = 0, frameLast = 0, stamps = 0, stampSum = 0, stampMin = Infinity, stampMax = -Infinity;
  const resetHealth = (): void => { frameMax = 0; frameLast = 0; stamps = 0; stampSum = 0; stampMin = Infinity; stampMax = -Infinity; };
  const ms = (x: number | undefined, d = 1): string => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 1000).toFixed(d)} ms` : 'not reported');
  const health = (): void => {
    const ctx = audio.ctx as (AudioContext & { playbackStats?: Record<string, number> }) | null;
    if (!ctx) { devText.textContent = 'Audio has not been started yet. Press Play on a track.'; return; }
    const lines = [
      `browser            ${navigator.userAgent}`,
      `audio              ${ctx.sampleRate} Hz, state ${ctx.state}`,
      `base latency       ${ms(ctx.baseLatency)}   (the browser's own buffer: the audio clock advances this much at a time)`,
      `output latency     ${ms(ctx.outputLatency)}   (what the browser says the sound card adds; the game compensates ${ms(audio.latency)} in all)`,
      `output timestamp   ${stamps ? `${ms(stampSum / stamps)} behind the audio clock on average (${ms(stampMin)} to ${ms(stampMax)})` : 'not reported'}   (a second reading of the same thing)`,
    ];
    const ps = ctx.playbackStats;
    if (ps) {
      const under = ps.underrunDuration ?? ps.fallbackFramesDuration, events = ps.underrunEvents ?? ps.fallbackFramesEvents, total = ps.totalDuration ?? ps.totalFramesDuration;
      lines.push(`playback           latency ${ms(ps.averageLatency)} on average (${ms(ps.minimumLatency)} to ${ms(ps.maximumLatency)}); ${events ?? 'n/a'} underruns, ${ms(under, 0)} of ${typeof total === 'number' ? total.toFixed(1) : 'n/a'} s not fed in time`);
    } else lines.push('playback           this browser keeps no playback statistics');
    lines.push(`scheduler          look-ahead ${(LOOKAHEAD * 1000).toFixed(0)} ms; least left ${(music.marginMin * 1000).toFixed(0)} ms; longest wait ${(music.waitMax * 1000).toFixed(0)} ms; ${music.skipped} steps given up as late${music.skipped ? ` (last stall ${(music.lastStall * 1000).toFixed(0)} ms)` : ''}`);
    lines.push(`page               longest gap between two frames ${frameMax.toFixed(0)} ms; ${navigator.hardwareConcurrency ?? '?'} processors`);
    devText.textContent = lines.join('\n');
  };
  setInterval(health, 500);
  health();

  const tail = el('p', 'warn', 'What this page cannot show: how the music sits against the sound effects and the picture (that is the game), and Eclipse with gameplay (its level is not built).');
  tail.style.marginTop = '18px';
  root.appendChild(tail);

  const frame = (at: number): void => {
    requestAnimationFrame(frame);
    const row = current;
    if (!row) { frameLast = 0; return; }
    if (frameLast > 0 && at - frameLast > frameMax) frameMax = at - frameLast;
    frameLast = at;
    const ctx = audio.ctx;
    if (ctx && typeof ctx.getOutputTimestamp === 'function') {
      const o = ctx.getOutputTimestamp();
      if (o.contextTime && o.performanceTime) {
        // Where the context's clock is now, less where the sound card is now by the browser's own pairing.
        const behind = ctx.currentTime - (o.contextTime + (performance.now() - o.performanceTime) / 1000);
        stamps++; stampSum += behind; if (behind < stampMin) stampMin = behind; if (behind > stampMax) stampMax = behind;
      }
    }
    const t = music.songTime();
    if (Number.isNaN(t)) return;
    const c = getCompiled(row.song);
    if (!row.song.loop && t > row.total + 3.5) { stop(); return; }
    const pos = row.song.loop ? ((t % row.total) + row.total) % row.total : Math.max(0, Math.min(row.total, t));
    row.head.style.left = `${(pos / row.total) * 100}%`;
    const step = Math.min(c.totalSteps - 1, Math.floor(pos / c.stepDur));
    let si = c.starts.length - 1;
    while (si > 0 && c.starts[si] > step) si--;
    const sec = row.song.sections[si];
    const bar = Math.floor(step / 16) + 1, inPart = Math.floor((step - c.starts[si]) / 16) + 1;
    row.now.textContent = t > row.total ? 'the last chord' : `bar ${bar} of ${c.totalSteps / 16} · ${sec.name.replace('menu-', '')}, bar ${inPart} of ${sec.bars} · beat ${Math.floor((step % 16) / 4) + 1}${sec.transpose ? ` · ${sec.transpose} semitones up` : ''}${music.skipped ? ` · ${music.skipped} notes given up as late` : ''}`;
  };
  requestAnimationFrame(frame);
  (window as unknown as { __listen: unknown }).__listen = { audio, music, rows, start, stop };
}
