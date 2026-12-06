import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TRACK_SONGS, getSong } from '../src/game/music/songs.ts';
import { Tone, TONE_NAME, catchUpAt, eventsAt, getCompiled, newEventList, noteOf, songBeats, type NoteEvent, type Song } from '../src/engine/audio/song.ts';
import { DRUMS, drumSamples } from '../src/engine/audio/drums.ts';
import { Transport } from '../src/engine/audio/transport.ts';
import { songMap } from '../src/game/world/mood.ts';
import { getLevel } from '../src/game/levels/index.ts';
import type { AudioEngine } from '../src/engine/audio/engine.ts';
import { LOOKAHEAD, SCHEDULE_MS, scheduleSteps, type MusicPlayer } from '../src/engine/audio/music.ts';
import type { Voices } from '../src/engine/audio/synth.ts';
import { readFileSync } from 'node:fs';

/**
 * M4 of 3.0: the music as data. What a song plays at each sixteenth is a function of the song and the step and of
 * nothing else, and everything here is about that function: that it is the same every time, that it is on the
 * grid the simulation runs on, that a song entered in its middle is the song, and that the six are six different
 * pieces of music. What comes out of a loudspeaker is `npm run music` and `npm run audio:live`; this is the part
 * that can be proved without one.
 */

const ALL = [...TRACK_SONGS, 'menu', 'metronome'];

interface Played { step: number; tone: number; midi: number; notes: number[]; dur: number; vel: number; late: number; x: number }

const copy = (step: number, e: NoteEvent): Played => ({ step, tone: e.tone, midi: e.midi, notes: e.notes.slice(0, e.n), dur: e.dur, vel: e.vel, late: e.late, x: e.x });

function playAll(song: Song): Played[] {
  const c = getCompiled(song);
  const list = newEventList();
  const out: Played[] = [];
  for (let step = 0; step <= c.totalSteps; step++) {
    eventsAt(c, step, list);
    for (let i = 0; i < list.n; i++) out.push(copy(step, list.events[i]));
  }
  return out;
}

/** Tempo and bars of every part of the five as they were in 2.6. The levels are built on these, bar for bar. */
const SHAPE_26: Record<string, { bpm: number; root: number; bars: number[]; kinds: string }> = {
  genesis: { bpm: 124, root: 45, bars: [4, 4, 8, 4, 4, 8], kinds: 'intro build drop break build drop' },
  velocity: { bpm: 136, root: 38, bars: [4, 4, 8, 4, 4, 8, 4], kinds: 'intro build drop break build drop lift' },
  overdrive: { bpm: 144, root: 40, bars: [4, 4, 8, 4, 4, 11, 5], kinds: 'intro build drop break build drop lift' },
  quantum: { bpm: 152, root: 42, bars: [4, 4, 8, 4, 4, 8, 4, 4, 4], kinds: 'intro build drop break build drop lift drop lift' },
  apex: { bpm: 164, root: 36, bars: [4, 4, 8, 4, 4, 8, 8, 4, 4, 4], kinds: 'intro build drop break build drop lift drop lift drop' },
};

test('catalogue: six tracks, and the five of 2.6 keep their tempo, their key and the length of every part', () => {
  assert.equal(TRACK_SONGS.length, 6, 'the catalogue of 3.0 is six tracks');
  assert.equal(new Set(TRACK_SONGS).size, 6);
  for (const [id, shape] of Object.entries(SHAPE_26)) {
    const song = getSong(id);
    assert.equal(song.bpm, shape.bpm, `${id}: tempo`);
    assert.equal(song.root, shape.root, `${id}: key`);
    assert.deepEqual(song.sections.map((s) => s.bars), shape.bars, `${id}: bars of each part`);
    assert.equal(song.sections.map((s) => s.name).join(' '), shape.kinds, `${id}: the kinds of its parts`);
    // The level that is played to it ends where it ends.
    assert.equal(songBeats(song), getLevel(id).endBeat, `${id}: the level and the song are the same length`);
  }
  assert.equal(TRACK_SONGS[5], 'eclipse', 'the sixth track is Eclipse (named by the owner after M4)');
  const sixth = getSong('eclipse');
  assert.ok(sixth.sections.some((s, i) => i > 0 && s.name === 'drop'), 'the sixth has a drop to preview');
  for (const s of sixth.sections) assert.ok(['intro', 'build', 'drop', 'break', 'lift'].includes(s.name), `eclipse: a part called ${s.name} has no name on the route`);
});

test('notation: every pattern is whole bars of characters its lane understands', () => {
  const lanes: [keyof Song['sections'][number], RegExp][] = [
    ['kick', /^[xo.]+$/], ['snare', /^[xo.]+$/], ['hat', /^[xoX.]+$/], ['perc', /^[crstml.]+$/], ['stab', /^[x.]+$/],
    ['bass', /^[0-9a-z.\-]+$/], ['arp', /^[0-9a-z.\-]+$/], ['lead', /^[0-9a-z.\-]+$/], ['counter', /^[0-9a-z.\-]+$/],
  ];
  for (const id of ALL) {
    const song = getSong(id);
    song.sections.forEach((s, i) => {
      assert.ok(s.chords.length > 0 && s.bars > 0);
      for (const [lane, ok] of lanes) {
        const p = (s[lane] as string | undefined)?.replace(/[\s|]+/g, '');
        if (!p) continue;
        assert.equal(p.length % 16, 0, `${id}, part ${i}, ${lane}: ${p.length} characters is not whole bars`);
        assert.match(p, ok, `${id}, part ${i}, ${lane}`);
        assert.ok(p.length <= s.bars * 16 || (s.bars * 16) % 16 === 0);
        assert.notEqual(p[0], '-', `${id}, part ${i}, ${lane}: begins by holding a note that was never played`);
      }
      if (s.cut) assert.ok(s.cut > 0 && s.cut < 16, `${id}, part ${i}: a breath is less than a bar`);
      if (s.counter) assert.ok(song.kit.counter, `${id}, part ${i}: a counter melody and no instrument for it`);
      if (s.stab) assert.ok(song.kit.stab, `${id}, part ${i}: stabs and no instrument for them`);
      if (s.sweep) assert.ok(s.sweep[0] >= 200 && s.sweep[1] >= 200 && s.sweep[0] <= 18000 && s.sweep[1] <= 18000);
    });
  }
});

test('determinism: a step of a song is the same events whenever and in whatever order it is asked for', () => {
  for (const id of ALL) {
    const song = getSong(id);
    const c = getCompiled(song);
    const forward = playAll(song);
    // Again, backwards, with another list: nothing may depend on what was asked before.
    const list = newEventList();
    const back: Played[] = [];
    for (let step = c.totalSteps; step >= 0; step--) {
      eventsAt(c, step, list);
      const at: Played[] = [];
      for (let i = 0; i < list.n; i++) at.push(copy(step, list.events[i]));
      back.unshift(...at);
    }
    assert.deepEqual(back, forward, id);
    assert.deepEqual(playAll(song), forward, `${id}: played twice`);
    assert.equal(eventsAt(c, -1, list).n, 0);
    assert.equal(eventsAt(c, c.totalSteps + 1, list).n, 0);
  }
});

test('timing: everything is on the sixteenth grid of the tempo, and what the player plays to is never moved off it', () => {
  for (const id of TRACK_SONGS) {
    const song = getSong(id);
    const c = getCompiled(song);
    // The grid the music is on is the grid the simulation is on: a beat is four sixteenths, 240 steps a second.
    assert.equal(c.stepDur, 60 / song.bpm / 4);
    assert.equal(c.totalSteps, song.sections.reduce((n, s) => n + s.bars * 16, 0));
    for (const e of playAll(song)) {
      assert.ok(e.late >= 0 && e.late < c.stepDur * 0.45, `${id}: ${TONE_NAME[e.tone]} at step ${e.step} is ${e.late} s late`);
      // Swing leans the hats, the shaker and the arpeggio. The kick, the snare, the bass and the tune are what a
      // player times a jump by: they are exactly where the beat is.
      if (e.late > 0) {
        assert.ok(e.tone === Tone.Hat || e.tone === Tone.Open || e.tone === Tone.Shaker || e.tone === Tone.Arp, `${id}: ${TONE_NAME[e.tone]} is swung`);
        assert.equal(e.step % 2, 1, `${id}: only the off sixteenths lean`);
      }
      assert.ok(e.vel > 0 && Number.isFinite(e.midi) && Number.isFinite(e.dur));
      if (e.tone >= Tone.Bass && e.tone <= Tone.Stab) assert.ok(e.midi >= 24 && e.midi <= 108, `${id}: ${TONE_NAME[e.tone]} at step ${e.step} is note ${e.midi}`);
    }
  }
  // Only the sixth swings.
  assert.deepEqual(TRACK_SONGS.filter((id) => (getSong(id).swing ?? 0) > 0), [TRACK_SONGS[5]]);
});

test('timing: the kick the picture pulses to is the kick that sounds', () => {
  for (const id of ALL) {
    const song = getSong(id);
    const c = getCompiled(song);
    const kicks = new Set(playAll(song).filter((e) => e.tone === Tone.Kick || e.tone === Tone.Crash || e.tone === Tone.End).map((e) => e.step));
    for (let step = 0; step <= c.totalSteps; step++) assert.equal(!!c.kickAt[step], kicks.has(step), `${id}: step ${step}`);
  }
});

test('the breath before a drop: nothing but the fill and the riser sounds, and the world goes quiet with it', () => {
  let cuts = 0;
  for (const id of TRACK_SONGS) {
    const song = getSong(id);
    const c = getCompiled(song);
    const map = songMap(song);
    const all = playAll(song);
    song.sections.forEach((s, i) => {
      if (!s.cut) return;
      cuts++;
      const end = c.starts[i] + s.bars * 16, from = end - s.cut;
      for (const e of all) {
        if (e.step >= from && e.step < end) assert.ok(e.tone === Tone.Snare || e.tone === Tone.Tom || e.tone === Tone.Sweep, `${id}, part ${i}: ${TONE_NAME[e.tone]} plays through the breath`);
        // And nothing that began before it is still held across it.
        else if (e.step < from && e.step >= c.starts[i] && e.tone >= Tone.Bass && e.tone <= Tone.Stab && e.tone !== Tone.Arp && e.tone !== Tone.Stab) {
          assert.ok(e.step * c.stepDur + e.dur <= from * c.stepDur + 1e-9, `${id}, part ${i}: ${TONE_NAME[e.tone]} from step ${e.step} is held into the breath`);
        }
      }
      assert.ok(map.intensity[from + 1] < map.intensity[from - 4] * 0.6, `${id}, part ${i}: the world does not go quiet`);
      // The part after a breath lands all at once.
      assert.ok(song.sections[i + 1]?.impact, `${id}, part ${i}: a breath that leads to nothing`);
    });
  }
  assert.ok(cuts >= 6, 'every track draws breath somewhere');
});

test('the world answers what sounds: a snare in the picture is a snare or a clap in the music', () => {
  for (const id of TRACK_SONGS) {
    const song = getSong(id);
    const map = songMap(song);
    const hits = new Set(playAll(song).filter((e) => (e.tone === Tone.Snare && e.vel >= 0.7) || e.tone === Tone.Clap).map((e) => e.step));
    let n = 0;
    for (let step = 0; step < map.total; step++) { assert.equal(!!map.snareAt[step], hits.has(step), `${id}: step ${step}`); n += map.snareAt[step]; }
    assert.ok(n > 20, `${id}: the world has a snare to answer`);
    for (let i = 0; i < song.sections.length; i++) {
      const lv = map.intensity[map.starts[i] + 8];
      assert.ok(lv >= 0 && lv <= 1);
    }
    // Drops are the most that happens; breaks and the intro the least.
    const level = (kind: string, pick: (...v: number[]) => number): number => pick(...song.sections.map((s, i) => (s.name === kind ? map.intensity[map.starts[i] + 8] : NaN)).filter((v) => !Number.isNaN(v)));
    assert.ok(level('drop', Math.min) > level('break', Math.max) + 0.3, `${id}: drops against breaks`);
    assert.ok(level('drop', Math.min) > level('intro', Math.max) + 0.3, `${id}: drops against the intro`);
    assert.ok(level('build', Math.min) > level('intro', Math.max), `${id}: a build is more than the intro`);
  }
});

test('entering a song in its middle: what is already sounding is there, for as long as it has left, and nothing else', () => {
  const HELD = new Set<number>([Tone.Bass, Tone.Lead, Tone.Counter, Tone.Pad]);
  for (const id of TRACK_SONGS) {
    const song = getSong(id);
    const c = getCompiled(song);
    const all = playAll(song).filter((e) => HELD.has(e.tone));
    const list = newEventList();
    let checked = 0;
    for (let step = 0; step < c.totalSteps; step += 3) {
      catchUpAt(c, step, list);
      const got: Played[] = [];
      for (let i = 0; i < list.n; i++) got.push(copy(step, list.events[i]));
      const sweeps = got.filter((e) => e.tone === Tone.Sweep);
      assert.equal(sweeps.length, 1, `${id}: step ${step}: the filter is put where it stands`);
      assert.ok(sweeps[0].x >= 200 && sweeps[0].x <= 18000 && sweeps[0].dur === 0);
      const t = step * c.stepDur;
      // What a run from the beginning has sounding here, with at least two sixteenths still to go.
      const want = all.filter((e) => e.step < step && e.step * c.stepDur + e.dur >= t + c.stepDur * 1.95);
      for (const w of want) {
        const left = w.step * c.stepDur + w.dur - t;
        const g = got.find((e) => e.tone === w.tone && e.midi === w.midi && Math.abs(e.dur - left) < c.stepDur * 0.2);
        assert.ok(g, `${id}: entered at step ${step}, the ${TONE_NAME[w.tone]} from step ${w.step} (note ${w.midi}, ${left.toFixed(3)} s left) is missing`);
        if (w.tone === Tone.Pad) assert.deepEqual(g.notes, w.notes);
        checked++;
      }
      for (const g of got) {
        if (g.tone === Tone.Sweep) continue;
        assert.ok(HELD.has(g.tone));
        assert.ok(all.some((e) => e.tone === g.tone && e.midi === g.midi && e.step < step && e.step * c.stepDur + e.dur > t), `${id}: entered at step ${step}, a ${TONE_NAME[g.tone]} sounds that was never played`);
        assert.ok(g.dur > 0 && g.late === 0);
      }
    }
    assert.ok(checked > 100, `${id}: ${checked} held notes checked`);
    assert.equal(catchUpAt(c, c.totalSteps, list).n, 0);
  }
});

test('six pieces of music: no two tracks share their instruments, their drums or their notes', () => {
  const tracks = TRACK_SONGS.map((id) => getSong(id));
  for (let a = 0; a < tracks.length; a++) {
    const A = tracks[a];
    // Within a track the parts are not one part repeated: its drops differ from each other where it has several.
    const drops = A.sections.filter((s) => s.name === 'drop').map((s) => JSON.stringify({ ...s, bars: 0 }));
    assert.ok(new Set(drops).size >= Math.min(2, drops.length), `${A.id}: its drops are the same drop`);
    assert.ok(A.sections.some((s) => s.cut) && A.sections.some((s) => s.sweep) && A.sections.some((s) => s.counter), `${A.id}: no breath, no sweep or no second voice`);
    for (let b = a + 1; b < tracks.length; b++) {
      const B = tracks[b];
      const name = `${A.id} and ${B.id}`;
      for (const part of ['bass', 'arp', 'lead', 'pad'] as const) assert.notDeepEqual(A.kit[part], B.kit[part], `${name}: the same ${part}`);
      assert.notDeepEqual(A.kit.drums, B.kit.drums, `${name}: the same drums`);
      assert.notEqual(A.bpm, B.bpm, `${name}: the same tempo`);
      const lanes = (s: Song, lane: 'kick' | 'hat' | 'bass' | 'lead'): string => s.sections.filter((x) => x.name === 'drop').map((x) => x[lane] ?? '').join('|');
      let same = 0;
      for (const lane of ['kick', 'hat', 'bass', 'lead'] as const) if (lanes(A, lane) === lanes(B, lane)) same++;
      assert.ok(same <= 1, `${name}: ${same} of four drop parts are note for note the same`);
    }
  }
});

test('drums: worked out as samples, the same every time, at the level asked for, ending in silence', () => {
  for (const id of TRACK_SONGS) {
    const kit = getSong(id).kit.drums;
    for (const rate of [44100, 48000]) {
      for (const name of DRUMS) {
        const d = drumSamples(name, kit, rate);
        const again = drumSamples(name, kit, rate);
        assert.deepEqual(d, again, `${id}: ${name} differs from itself`);
        let peak = 0;
        for (const v of d) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
        assert.ok(peak > 0.05 && peak <= 0.96, `${id}: ${name} peaks at ${peak}`);
        assert.ok(d.length / rate <= 1.6 && d.length / rate >= 0.03);
        assert.ok(Math.abs(d[d.length - 1]) < 1e-3 && Math.abs(d[0]) < 0.2, `${id}: ${name} begins or ends on a step`);
        // The same length in time at either rate: the drum is not faster on a 48 kHz device.
        if (rate === 48000) assert.ok(Math.abs(d.length / 48000 - drumSamples(name, kit, 44100).length / 44100) < 0.001);
      }
    }
  }
});

test('notes: a degree of the scale is the same note in every octave, and a part moved up is moved up whole', () => {
  const song = getSong('quantum');
  assert.equal(noteOf(song, 0, 0), song.root);
  assert.equal(noteOf(song, 7, 0), song.root + 12);
  assert.equal(noteOf(song, -1, 0), song.root - 1); // the raised seventh of the harmonic minor
  assert.equal(noteOf(song, 4, 2, 2), song.root + 24 + 7 + 2);
  // A part that is transposed: every pitched note of it is that far from the same part untransposed.
  for (const id of TRACK_SONGS) {
    const s = getSong(id);
    const moved = s.sections.findIndex((x) => x.transpose);
    if (moved < 0) continue;
    const plain: Song = { ...s, sections: s.sections.map((x) => ({ ...x, transpose: 0 })) };
    const a = playAll(s), b = playAll(plain);
    assert.equal(a.length, b.length);
    const c = getCompiled(s);
    for (let i = 0; i < a.length; i++) {
      if (a[i].tone < Tone.Bass || a[i].tone > Tone.Stab) continue;
      const sec = s.sections.findIndex((_, k) => a[i].step >= c.starts[k] && a[i].step < c.starts[k] + s.sections[k].bars * 16);
      assert.equal(a[i].midi - b[i].midi, s.sections[sec].transpose ?? 0, `${id}: step ${a[i].step}`);
    }
  }
});

/** A stand-in for the sound card: a clock that is moved by hand. */
function fakeAudio(): { audio: AudioEngine; music: MusicPlayer; clock: { now: number }; plays: { offset: number; delay: number }[] } {
  const clock = { now: 10 };
  const plays: { offset: number; delay: number }[] = [];
  const audio = { get running() { return true; }, get now() { return clock.now; }, latency: 0.02 } as unknown as AudioEngine;
  const state = { origin: 0 };
  const music = {
    get origin() { return state.origin; },
    play(_song: Song, o: { offset: number; delay: number }) {
      // Starting the music takes time, and the audio clock moves on in blocks while it does: three of them here.
      clock.now += 384 / 44100;
      state.origin = clock.now + o.delay - o.offset;
      plays.push({ offset: o.offset, delay: o.delay });
    },
    stop() { /* nothing to stop */ },
  } as unknown as MusicPlayer;
  return { audio, music, clock, plays };
}

test('transport: the game\'s clock and the music have one origin, however long the music took to start', () => {
  const { audio, music, clock } = fakeAudio();
  const t = new Transport(audio, music);
  const song = getSong('genesis');
  for (const [offset, delay] of [[0, 1.5], [4.8625, 1.5], [15.48, 0.6], [30, 0]] as const) {
    t.start(song, offset, delay);
    // At once after the start the clock reads the position the music is at, less what the sound card is late by.
    // 2.6 read the audio clock a second time here and could be the three blocks (8.7 ms) out for the whole attempt.
    const want = clock.now - (music as unknown as { origin: number }).origin - 0.02;
    assert.ok(Math.abs(t.time() - want) < 0.002, `offset ${offset}: the clock reads ${t.time()}, the music is at ${want}`);
    assert.ok(Math.abs(want - (offset - delay - 0.02)) < 1e-9);
    t.stop();
    assert.equal(t.running, false);
  }
});

// ── A stall of the page's thread ───────────────────────────────────────────────────────────────────────────────
// The scheduler runs on the page's thread every SCHEDULE_MS and schedules LOOKAHEAD ahead. Played here against a
// clock of the test's own: the page stands still once, for a chosen time, at a chosen moment.
function playThrough(song: Song, stallAt: number, stall: number, lookahead = LOOKAHEAD): { notes: Map<string, number>; doubled: number } {
  const c = getCompiled(song);
  const notes = new Map<string, number>();
  let doubled = 0;
  const voices = { play(e: NoteEvent, at: number) { const k = `${Math.round((at - T0) / c.stepDur * 1000) / 1000}:${e.tone}:${e.midi}`; if (notes.has(k)) doubled++; notes.set(k, at); } } as unknown as Voices;
  const T0 = 1;
  let next = 0, now = 0.9, stalled = false;
  while (now < T0 + 12) {
    next = scheduleSteps(c, voices, T0, next, now, now + lookahead, false);
    if (!stalled && now >= stallAt) { now += stall; stalled = true; } else now += SCHEDULE_MS / 1000;
  }
  return { notes, doubled };
}

test('a stall: while the page stands still for no longer than the game itself rides out, not one note is lost, moved or doubled', () => {
  // The game re-starts the music at the simulation's position once it is MAX_CATCHUP steps behind. Up to there the
  // music must come through whole: that, and not a flaky check, is what fixes the look-ahead.
  const src = readFileSync(new URL('../src/game/game.ts', import.meta.url), 'utf8');
  const rides = Number(/const MAX_CATCHUP = (\d+);/.exec(src)?.[1]) / 240;
  assert.ok(rides > 0.1 && rides < 1, 'the game\'s own limit was found');
  assert.ok(LOOKAHEAD - SCHEDULE_MS / 1000 + 0.01 >= rides - 1e-9, `the look-ahead (${LOOKAHEAD} s) less one run of the scheduler covers the ${rides} s the game rides out`);
  for (const id of ['genesis', 'apex', 'eclipse']) {
    const song = getSong(id);
    const whole = playThrough(song, Infinity, 0);
    assert.ok(whole.notes.size > 100 && whole.doubled === 0, `${id}: the song plays`);
    for (let k = 0; k < 40; k++) {
      // Every alignment of the stall with the scheduler's own interval and with the song's steps.
      const got = playThrough(song, 3 + k * 0.0173, rides);
      assert.equal(got.doubled, 0, `${id}: nothing is played twice`);
      assert.equal(got.notes.size, whole.notes.size, `${id}: a stall of ${rides} s at ${(3 + k * 0.0173).toFixed(3)} s lost ${whole.notes.size - got.notes.size} notes`);
      for (const [key, at] of whole.notes) assert.equal(got.notes.get(key), at, `${id}: a note moved`);
    }
  }
});

test('a stall: a longer one costs the notes whose time passed and nothing else, and what follows is on time', () => {
  const song = getSong('apex');
  const c = getCompiled(song);
  const whole = playThrough(song, Infinity, 0);
  let lostSome = 0;
  for (let k = 0; k < 40; k++) {
    const at = 3 + k * 0.0173, stall = 0.6;
    const got = playThrough(song, at, stall);
    assert.equal(got.doubled, 0);
    for (const [key, t] of whole.notes) {
      const g = got.notes.get(key);
      if (g === undefined) {
        // Lost: its time had passed when the page ran again, and it had not been scheduled before the page stood still.
        assert.ok(t < at + SCHEDULE_MS / 1000 + stall && t >= at + LOOKAHEAD - c.stepDur - 1e-9, `a note at ${t.toFixed(3)} was lost by a stall from ${at.toFixed(3)} to ${(at + stall).toFixed(3)}`);
        lostSome++;
      } else {
        // Kept: on its time, or, if the page woke within 10 ms after it, at once (never later than that).
        assert.ok(g >= t && g - t <= 0.01 + 1e-9, `a note is ${((g - t) * 1000).toFixed(1)} ms late`);
      }
    }
  }
  assert.ok(lostSome > 0, 'a stall of 0.6 s does cost notes: the test can tell');
  // What 2.6 scheduled ahead (0.22 s) did not cover what the game rides out: this is the difference the 0.32 makes.
  let lost26 = 0;
  for (let k = 0; k < 40; k++) lost26 += whole.notes.size - playThrough(song, 3 + k * 0.0173, 0.3, 0.22).notes.size;
  assert.ok(lost26 > 0, 'with 0.22 s scheduled ahead a stall of 0.3 s loses notes');
});
