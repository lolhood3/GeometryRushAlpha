import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BREATH, CARRY_LEAD, Camera, KICK_MAX, type CameraCue } from '../src/game/render/camera.ts';
import { SWEEP_BEATS, moodAt, newMood, songMap } from '../src/game/world/mood.ts';
import { getSong } from '../src/game/music/songs.ts';
import { LevelBuilder, WARN_BEATS, arrival, placeOf, type Level, type LevelMeta, type Place } from '../src/game/sim/level.ts';
import { React } from '../src/game/sim/constants.ts';

/**
 * M3 of 3.0: the camera, the music's map and the announcing of what is about to arrive. Everything here is
 * arithmetic on the run and the song; none of it reaches the simulation, which `tests/golden.test.ts` and
 * `tests/determinism.test.ts` hold still.
 */

const SCREENS: [string, number, number][] = [['Chromebook', 1366, 768], ['desktop', 1920, 1080], ['phone, landscape', 844, 390], ['phone, portrait', 390, 844], ['square', 900, 900]];

/** A run's worth of frames: the player moving right, rising and falling, the track changing speed. */
function* frames(seconds: number, fps: number): Generator<{ px: number; py: number; dt: number; t: number }> {
  const dt = 1 / fps;
  let px = 0;
  for (let t = 0; t < seconds; t += dt) {
    px += 10 * dt;
    yield { px, py: 0.5 + 4 * Math.max(0, Math.sin(t * 1.3)), dt, t };
  }
}

test('camera: the player never sees less of what is coming than in 2.6, whatever the run does', () => {
  for (const [name, w, h] of SCREENS) {
    const plain = new Camera(), led = new Camera();
    plain.layout(w, h); led.layout(w, h);
    const cue: CameraCue = { speed: 1, carry: 0, motion: true };
    let least = Infinity, most = 0;
    for (const f of frames(40, 60)) {
      // Speeds from the slowest to the fastest portal, carried up and down, struck, and sections landing.
      cue.speed = [1, 1.25, 1.5, 0.8, 1.5, 1][Math.floor(f.t / 5) % 6];
      cue.carry = Math.sin(f.t * 0.9) * 12;
      if (Math.floor(f.t * 60) % 37 === 0) led.kick(Math.floor(f.t) % 2 ? 1 : -1, 1);
      if (Math.floor(f.t * 60) % 240 === 0) led.breathe(1);
      const snap = f.t === 0;
      plain.follow(f.px, f.py, f.dt, snap);
      led.follow(f.px, f.py, f.dt, snap, cue);
      const gain = led.ahead(f.px) - plain.ahead(f.px);
      least = Math.min(least, gain); most = Math.max(most, gain);
      assert.ok(gain >= -1e-9, `${name}: ${-gain} cells less ahead at ${f.t.toFixed(2)} s`);
      // What is in view is never less tall either, and the player stays where it can be seen.
      assert.ok(led.viewH >= plain.viewH - 1e-9, `${name}: the view closed in`);
      const room = (c: Camera): number => Math.min(c.y + c.viewH / 2 - f.py, f.py - (c.y - c.viewH / 2));
      assert.ok(room(led) >= room(plain) - (CARRY_LEAD + KICK_MAX) - 1e-9, `${name}: the player is ${room(plain) - room(led)} cells nearer the edge of the view`);
      assert.ok(room(led) > 1, `${name}: the player is ${room(led)} cells from the edge of the view`);
    }
    assert.ok(most > 0.3, `${name}: speed should bring more of the track into view (most ${most.toFixed(2)} cells)`);
  }
});

test('camera: Reduced motion, the menu and a snap leave it exactly as it was', () => {
  const plain = new Camera(), still = new Camera();
  plain.layout(1366, 768); still.layout(1366, 768);
  const cue: CameraCue = { speed: 1.5, carry: 12, motion: false };
  for (const f of frames(10, 60)) {
    still.kick(1, 1); still.breathe(1);
    plain.follow(f.px, f.py, f.dt, f.t === 0);
    still.follow(f.px, f.py, f.dt, f.t === 0, cue);
    assert.equal(still.x, plain.x); assert.equal(still.y, plain.y); assert.equal(still.scale, plain.scale);
  }
});

test('camera: an impact is small, goes the way it was struck and is over in a third of a second, at any frame rate', () => {
  for (const fps of [30, 60, 144, 240]) {
    for (const dir of [1, -1]) {
      const plain = new Camera(), cam = new Camera();
      plain.layout(1366, 768); cam.layout(1366, 768);
      const cue: CameraCue = { speed: 1, carry: 0, motion: true };
      plain.follow(0, 0.5, 0, true); cam.follow(0, 0.5, 0, true, cue);
      cam.kick(dir, 1);
      let far = 0, t = 0, rest = -1;
      for (let i = 0; i < fps; i++) {
        t += 1 / fps;
        plain.follow(0, 0.5, 1 / fps); cam.follow(0, 0.5, 1 / fps, false, cue);
        const d = cam.y - plain.y;
        if (Math.abs(d) > Math.abs(far)) far = d;
        if (Math.abs(d) > 0.004) rest = -1; else if (rest < 0) rest = t;
      }
      assert.ok(Math.sign(far) === dir, `${fps} fps: struck ${dir}, moved ${far}`);
      assert.ok(Math.abs(far) <= KICK_MAX + 1e-9 && Math.abs(far) > 0.03, `${fps} fps: moved ${far} cells`);
      assert.ok(rest > 0 && rest <= 0.34, `${fps} fps: still moving after ${rest} s`);
      assert.equal(cam.y, plain.y, `${fps} fps: it comes to rest exactly where it was`);
    }
  }
});

test('camera: a landing section opens the view by a few percent and lets it close again', () => {
  const cam = new Camera();
  cam.layout(1366, 768);
  const cue: CameraCue = { speed: 1, carry: 0, motion: true };
  cam.follow(0, 0.5, 0, true, cue);
  const before = cam.viewW;
  cam.breathe(1);
  cam.follow(0, 0.5, 1 / 60, false, cue);
  assert.ok(cam.viewW > before * (1 + BREATH * 0.8) && cam.viewW < before * (1 + BREATH * 1.1), `opened to ${cam.viewW / before}`);
  for (let i = 0; i < 240; i++) cam.follow(0, 0.5, 1 / 60, false, cue);
  assert.equal(cam.viewW, before);
});

const SONGS = ['genesis', 'velocity', 'overdrive', 'quantum', 'apex'];

test('mood: every song has a map, within bounds, that answers the same beat the same way', () => {
  for (const id of SONGS) {
    const song = getSong(id);
    const map = songMap(song);
    assert.equal(songMap(song), map, 'worked out once');
    assert.ok(map.total > 0 && map.total % 16 === 0, `${id}: ${map.total} sixteenths`);
    let low = 1, high = 0;
    for (let i = 0; i <= map.total; i++) {
      const v = map.intensity[i];
      assert.ok(v >= 0 && v <= 1, `${id}: intensity ${v} at ${i}`);
      assert.ok(map.rise[i] >= 0 && map.rise[i] <= 1);
      low = Math.min(low, v); high = Math.max(high, v);
    }
    assert.ok(high - low > 0.25, `${id}: the song should have quiet and loud parts (${low.toFixed(2)} to ${high.toFixed(2)})`);
    const a = newMood(), b = newMood();
    // Asked forwards and then backwards, as a replay scrubbed: nothing remembers the last question.
    const beats = map.total / 4;
    const seen: string[] = [];
    const count = Math.ceil((beats + 8) / 0.37);
    for (let k = 0; k < count; k++) { moodAt(map, -4 + 0.37 * k, a); seen.push(JSON.stringify(a)); }
    for (let k = count; k-- > 0;) {
      moodAt(map, -4 + 0.37 * k, b);
      assert.equal(JSON.stringify(b), seen[k], `${id}: beat ${(-4 + 0.37 * k).toFixed(2)} answered differently the second time`);
    }
  }
});

test('mood: sections begin on their beat, the first with nothing, a drop all at once, and a riser climbs to it', () => {
  for (const id of SONGS) {
    const song = getSong(id);
    const map = songMap(song);
    const m = newMood();
    moodAt(map, 0, m);
    assert.equal(m.sweep, -1, `${id}: nothing sweeps at the start of the song`);
    moodAt(map, -2, m);
    assert.equal(m.sweep, -1); assert.equal(m.snare, 0);
    let drops = 0, risers = 0;
    for (let s = 1; s < song.sections.length; s++) {
      const beat = map.starts[s] / 4;
      moodAt(map, beat - 0.01, m);
      const before = m.intensity;
      assert.equal(m.section, s - 1); assert.equal(m.sweep, -1, `${id}: section ${s} swept early`);
      moodAt(map, beat, m);
      assert.equal(m.section, s); assert.equal(m.sweep, 0);
      assert.equal(m.drop, !!song.sections[s].impact);
      moodAt(map, beat + SWEEP_BEATS / 2, m);
      assert.ok(Math.abs(m.sweep - 0.5) < 1e-9);
      moodAt(map, beat + SWEEP_BEATS, m);
      assert.equal(m.sweep, -1);
      if (song.sections[s].impact) {
        drops++;
        // Nothing of a drop is given away before it lands.
        // Where the part before it ends in a breath the level has fallen by then, and it never climbs.
        moodAt(map, beat - 1, m);
        if (song.sections[s - 1].cut) assert.ok(m.intensity >= before - 1e-6, `${id}: the level climbs into section ${s}`);
        else assert.ok(Math.abs(m.intensity - before) < 1e-6, `${id}: section ${s} leaked into the bar before it`);
      }
      const r = song.sections[s - 1].riser;
      if (r) {
        risers++;
        let last = 0;
        for (let b = beat - r * 4; b < beat; b += 0.25) {
          moodAt(map, b, m);
          assert.ok(m.rise >= last && m.rise > 0, `${id}: the riser into section ${s} falls back at beat ${b}`);
          last = m.rise;
        }
        assert.equal(last, 1);
        moodAt(map, beat, m);
        assert.equal(m.rise, song.sections[s].riser && song.sections[s].riser! * 16 >= song.sections[s].bars * 16 ? m.rise : 0);
      }
    }
    assert.ok(drops > 0, `${id}: no section lands with an impact`);
    assert.ok(risers > 0, `${id}: no riser`);
  }
});

test('mood: the level never jumps except where a section begins', () => {
  for (const id of SONGS) {
    const map = songMap(getSong(id));
    const m = newMood();
    let prev = moodAt(map, 0, m).intensity, prevSection = 0;
    for (let beat = 0.01; beat < map.total / 4; beat += 0.01) {
      moodAt(map, beat, m);
      if (m.section === prevSection) assert.ok(Math.abs(m.intensity - prev) < 0.02, `${id}: jumped by ${m.intensity - prev} at beat ${beat.toFixed(2)}`);
      prev = m.intensity; prevSection = m.section;
    }
  }
});

const META: LevelMeta = {
  id: 'warn', index: 0, name: 'Warn', tagline: '', difficulty: 'Easy', tier: 1, stars: 1, bpm: 120, song: 'none',
  themes: [{ sky0: '#000000', sky1: '#101020', accent: '#ffffff', accent2: '#80ffff', hazard: '#ff0040' }], mechanics: [],
};
function track(write: (L: LevelBuilder) => void): Level {
  const L = new LevelBuilder(META);
  write(L);
  return L.shard(61, 30).shard(62, 30).shard(63, 30).end(64).build();
}

test('arrival: what a timer brings is announced WARN_BEATS ahead and is whole exactly when the piece is solid', () => {
  for (const after of [0, 1, 3]) {
    const level = track((L) => L.timer(1, 8).reactSlab(12, 8, 2, { on: 1, hidden: true, over: 0, after }));
    const o = level.objs.find((x) => x.dyn && (x.react & React.Appear) !== 0)!;
    const at = level.channels[o.chan].beat + o.after;
    assert.equal(at, 8 + after);
    const place: Place = { dx: 0, dy: 0, there: true, t: 0 };
    let last = 0;
    for (let beat = 0; beat < 16; beat += 1 / 120) {
      // As the simulation has it: the channel has fired once its beat has come.
      const fired = beat >= 8 ? 8 : -1;
      const k = arrival(o, beat, level.channels[o.chan].beat, fired);
      placeOf(o, beat, fired, place);
      assert.ok(k >= last - 1e-12, `after ${after}: the announcement falls back at beat ${beat}`);
      if (beat < at - WARN_BEATS - 1e-9) assert.equal(k, 0, `after ${after}: announced at beat ${beat}, more than ${WARN_BEATS} beats early`);
      if (!place.there) assert.ok(k < 1, `after ${after}: whole at beat ${beat}, before the piece is there`);
      else assert.equal(k, 1, `after ${after}: the piece is there at beat ${beat} and the announcement is not whole`);
      last = k;
    }
    assert.equal(last, 1);
  }
});

test('arrival: what a touch brings is not announced before the touch, and counts its delay down after it', () => {
  const level = track((L) => L.trigger(6, 1, 2).reactSlab(12, 8, 2, { on: 2, hidden: true, over: 0, after: 2 }));
  const o = level.objs.find((x) => x.dyn && (x.react & React.Appear) !== 0)!;
  const ch = level.channels[o.chan].beat;
  assert.ok(ch < 0, 'a channel fired by touch has no beat of its own');
  for (let beat = 0; beat < 20; beat += 0.25) assert.equal(arrival(o, beat, ch, -1), 0, 'never touched, never announced');
  assert.equal(arrival(o, 6, ch, 6), 0);
  assert.equal(arrival(o, 7, ch, 6), 0.5);
  assert.equal(arrival(o, 8, ch, 6), 1);
  // A piece that moves is announced as one that appears is; one that only goes has nothing to announce.
  const mover = track((L) => L.timer(1, 8).reactBlock(12, 13, 0, 1, { on: 1, dy: 2, over: 1 }));
  const m = mover.objs.find((x) => x.dyn)!;
  assert.equal(arrival(m, 5.9, 8, -1), 0); assert.equal(arrival(m, 7, 8, -1), 0.5); assert.equal(arrival(m, 8, 8, 8), 1);
  const goer = track((L) => L.timer(1, 8).reactBlock(12, 13, 0, 1, { on: 1, vanish: true, over: 1 }));
  const g = goer.objs.find((x) => x.dyn)!;
  for (let beat = 0; beat < 12; beat += 0.5) assert.equal(arrival(g, beat, 8, beat >= 8 ? 8 : -1), 0);
});
