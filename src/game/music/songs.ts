import type { Kit, Patch, Song, SongSection } from '../../engine/audio/music.ts';

/**
 * The soundtracks of 3.0: six tracks, the menu piece and the click of the calibration tool.
 *
 * Every track is written out part by part. In 2.6 the five were one arrangement with five sets of notes put into
 * it; here each has its own instruments, its own drums and its own way through its parts. What they keep is what
 * made each one itself: the key, the tempo, the chords and the tune that the track is known by.
 *
 * Tempo and the length of every part are those of 2.6. The levels are built on them, bar for bar, and stay so
 * until they are redesigned; the redesign then builds on exactly this.
 */

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const HARMONIC = [0, 2, 3, 5, 7, 8, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

const K4 = 'x...x...x...x...';
const K1 = 'x...............';
const K2 = 'x.......x.......';
const S24 = '....x.......x...';
const CLAP = '....c.......c...';
const H_OFF = '..x...x...x...x.';
const H_8 = 'x.o.x.o.x.o.x.o.';
const H_16 = 'xoxoxoXoxoxoxoXo';
const REST = '................';

/** Harmonics of a pulse a quarter wide: hollow and bright, the sound of an old games console. */
const PULSE = [1, 0.5, 0.236, 0, 0.141, 0.167, 0.101, 0, 0.079, 0.1, 0.064, 0, 0.054, 0.071, 0.047];
/** A struck bar: the fundamental and a few high partials. */
const BELL = [1, 0, 0.42, 0, 0.06, 0.2, 0, 0, 0.09];
/** Odd harmonics falling quickly: glass. */
const GLASS = [1, 0, 0.3, 0, 0.14, 0, 0.07, 0, 0.04];
/** A soft organ. */
const ORGAN = [1, 0.6, 0.12, 0.3, 0, 0.1];

const pad = (over: Partial<Patch> = {}): Patch => ({ wave: 'sawtooth', octave: 1, gain: 0.05, detune: 12, cutoff: 1500, attack: 0.22, release: 0.5, rev: true, ...over });
const pluck = (over: Partial<Patch> = {}): Patch => ({ wave: 'square', octave: 2, gain: 0.11, cutoff: 4200, floor: 900, fall: 0.12, length: 0.2, echo: true, spread: true, ...over });
const bell = (over: Partial<Patch> = {}): Patch => ({ wave: BELL, octave: 3, gain: 0.1, attack: 0.003, length: 0.55, echo: true, rev: true, spread: true, ...over });

/* ------------------------------------------------------------------ genesis */

/**
 * Genesis: A minor, 124. The first light. Warm and open, a round kick and hand claps, a plucked figure that the
 * whole track grows out of, and the tune of 2.6 played by a soft saw. The second drop answers it with bells.
 */
function genesis(): Song {
  const kit: Kit = {
    drums: { kick: { from: 150, to: 48, decay: 0.13, click: 0.18 }, snare: { tone: 200, decay: 0.06, bright: 0.4 }, hat: { bright: 0.35 } },
    bass: { wave: 'sawtooth', octave: 0, gain: 0.25, detune: 6, cutoff: 950, floor: 220, fall: 0.2, q: 2, release: 0.05 },
    arp: pluck({ wave: 'triangle', gain: 0.17, cutoff: 5000, length: 0.24 }),
    lead: { wave: 'sawtooth', octave: 2, gain: 0.21, detune: 14, cutoff: 4200, floor: 1900, fall: 0.25, attack: 0.008, release: 0.1, echo: true, rev: true },
    pad: pad({ wave: ORGAN, gain: 0.085, cutoff: 2400 }),
    counter: bell({ gain: 0.12 }),
    stab: { wave: 'sawtooth', octave: 2, gain: 0.05, detune: 10, cutoff: 3200, floor: 700, fall: 0.1, length: 0.18, rev: true },
    pump: 0.5, level: 1.2,
  };
  const chords = [0, 5, 2, 6];
  const arp = '0247420247420247';
  const hook = '4..4..7.6.4...2. 5..5..7.6.4...4. 2..4..6.4.2...1. 6..4..2.1.2.4...';
  const hookEnd = '4..4..7.6.4...2. 5..5..7.6.4...4. 2..4..6.4.2...1. 6..4..2.4.6.7-9-';
  const hookHigh = 'b..b..e.d.b...9. c..c..e.d.b...b. 9..b..d.b.9...8. d..b..9.8.9.b...';
  const hookHighEnd = 'b..b..e.d.b...9. c..c..e.d.b...b. 9..b..d.b.9...8. d..b..d.e.g-e-d-';
  const answer = '7.9.b.9.7.9.b.9. 5.7.9.7.5.7.9.7. 6.9.b.9.6.9.b.9. 6.8.a.8.6.8.a.b.';
  const sections: SongSection[] = [
    {
      name: 'intro', bars: 4, chords, energy: 0.28, pad: 1, sweep: [600, 5200],
      kick: K1, hat: `${REST}${REST}${H_OFF}${H_OFF}`, perc: `${REST}${REST}....r.......r.......r.......r.rr`,
      arp: '0...4...7...4...0.2.4.7.4.2.0.4.',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.6, pad: 0.8, sweep: [1400, 9000], riser: 2, fill: 'build', cut: 4,
      kick: K4, hat: H_8, perc: CLAP, bass: '..0-..0-..0-..0-', arp,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.6,
      kick: K4, perc: 'ssssc.ssssssc.ss', snare: '.......o.o......', hat: H_16, bass: '0.00.0.00.0.0.7.', arp,
      lead: hook + hookEnd,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.38, down: true, pad: 1.2, sweep: [7000, 1500],
      kick: K2, hat: H_OFF, perc: '....r.....r.r...', arp: '0...4...7...4...',
      counter: '4-------7---6--- 5-------7---4--- 2-------6---4--- 6---4---2---4---',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.62, pad: 0.8, sweep: [900, 12000], riser: 2, fill: 'build', cut: 8,
      kick: `${K2}${K2}${K4}${K4}`, hat: H_8, perc: CLAP, bass: '..0-..0-..0-..0-', arp,
      counter: '4-------7---6--- 5-------7---4--- 2---4---6---7--- 9---b---........',
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.6, fill: 'roll',
      kick: K4, perc: 'ssssc.ssssssc.sc', snare: '.......o.o......', hat: H_16, bass: '0.070.070.07.0.7', arp,
      stab: '..x...x...x..x..', lead: hookHigh + hookHighEnd, counter: answer,
    },
  ];
  return { id: 'genesis', bpm: 124, root: 45, scale: MINOR, kit, sections };
}

/* ----------------------------------------------------------------- velocity */

/**
 * Velocity: D minor, 136. Speed. A galloping hat, a bass that never stops rolling, and the 2.6 tune on a hollow
 * pulse wave. The break drops to half time; the last four bars go up a whole tone and bring the tune back.
 */
function velocity(): Song {
  const kit: Kit = {
    drums: { kick: { from: 190, to: 50, decay: 0.11, click: 0.35 }, snare: { tone: 220, decay: 0.055, bright: 0.7, noise: 0.7 }, hat: { bright: 0.65, decay: 0.011 } },
    bass: { wave: 'sawtooth', octave: 0, gain: 0.34, cutoff: 1300, floor: 200, fall: 0.09, q: 3.5, release: 0.04 },
    arp: pluck({ wave: 'square', gain: 0.14, cutoff: 3600, length: 0.14 }),
    lead: { wave: PULSE, octave: 2, gain: 0.15, detune: 8, cutoff: 6000, attack: 0.004, release: 0.07, echo: true },
    pad: pad({ gain: 0.1, cutoff: 1300 }),
    counter: { wave: 'triangle', octave: 2, gain: 0.16, attack: 0.03, release: 0.25, rev: true, echo: true },
    stab: { wave: PULSE, octave: 1, gain: 0.075, cutoff: 2600, floor: 600, fall: 0.08, length: 0.13, rev: true },
    pump: 0.62, level: 1.2,
  };
  const chords = [0, 3, 5, 4];
  const arp = '0427042704270427';
  const roll = '0.000.000.000.07';
  const gallop = 'x.xox.xox.xox.Xo';
  const hook = '7..7..6.7..4..2. 3..3..5.7..5..3. 5..5..7.9..7..5. 4..4..6.8..6.4.2';
  const hookEnd = '7..7..6.7..4..2. 3..3..5.7..5..3. 5..5..7.9..7..5. 8..8..6.8.9.b-c-';
  const cross = '7.b.9.7.b.9.7.4. 7.a.8.7.a.8.7.3. 9.c.b.9.c.b.9.5. 8.b.a.8.b.a.8.6.';
  const sections: SongSection[] = [
    {
      name: 'intro', bars: 4, chords, energy: 0.3, pad: 1, sweep: [500, 4200],
      kick: K1, hat: 'o.o.o.o.o.o.o.o.', arp, bass: '0-------........',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.6, pad: 0.7, sweep: [1200, 10000], riser: 2, fill: 'build', cut: 4,
      kick: K4, hat: gallop, bass: '..0...0...0...0.', arp,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.5,
      kick: K4, snare: S24, hat: gallop, bass: roll, arp, lead: hook + hookEnd,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.4, down: true, pad: 1.2, sweep: [8000, 1800],
      kick: 'x.........x.....', snare: '........x.......', hat: H_OFF, arp: '0...2...4...7...',
      counter: '7-------6---7--- 3-------5---7--- 5-------7---9--- 8-------6---4---',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.64, pad: 0.7, sweep: [1000, 12000], riser: 2, fill: 'build', cut: 4,
      kick: `${K4}${K4}x.x.x.x.x.x.x.x.x.x.x.x.xxxxxxxx`, hat: gallop, bass: roll, arp,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.5,
      kick: K4, snare: S24, perc: CLAP, hat: gallop, bass: '0.070.070.070.07', arp, stab: 'x..x..x.........', lead: cross,
      counter: '7-------6---7--- 3-------5---7--- 5-------7---9--- 8-------6---4---',
    },
    {
      name: 'lift', bars: 4, chords, energy: 1, impact: true, pad: 0.6, transpose: 2, riser: 1, fill: 'roll',
      kick: K4, snare: S24, perc: CLAP, hat: 'xxxoxxXoxxxoxxXo', bass: roll, arp, stab: 'x..x..x...x..x..', lead: hook,
    },
  ];
  return { id: 'velocity', bpm: 136, root: 38, scale: MINOR, kit, sections };
}

/* ---------------------------------------------------------------- overdrive */

/**
 * Overdrive: E phrygian, 144. Heat. A kick pushed into distortion, a bass with a snarling filter, chords stabbed
 * between the beats and toms on the way out of every part. The riff of 2.6 is the centre of it, low at first.
 */
function overdrive(): Song {
  const kit: Kit = {
    drums: {
      kick: { from: 200, to: 52, decay: 0.1, click: 0.4, drive: 0.35, level: 0.72 }, snare: { tone: 170, decay: 0.09, bright: 0.55, noise: 0.85 },
      hat: { bright: 0.5, metal: 0.6 }, tom: { tone: 105, decay: 0.14 },
    },
    bass: { wave: 'sawtooth', octave: 0, gain: 0.25, detune: 9, cutoff: 2200, floor: 240, fall: 0.11, q: 7, release: 0.04 },
    arp: pluck({ wave: 'sawtooth', gain: 0.24, cutoff: 3000, length: 0.12, q: 3 }),
    lead: { wave: 'sawtooth', octave: 2, gain: 0.2, detune: 22, cutoff: 5200, floor: 1500, fall: 0.14, q: 2.5, attack: 0.003, release: 0.05, echo: true },
    pad: pad({ gain: 0.13, cutoff: 1100, detune: 18 }),
    counter: { wave: 'square', octave: 1, gain: 0.1, cutoff: 1400, floor: 500, fall: 0.2, q: 4, release: 0.08, rev: true },
    stab: { wave: 'sawtooth', octave: 1, gain: 0.13, detune: 16, cutoff: 3600, floor: 500, fall: 0.09, q: 2, length: 0.15, rev: true },
    pump: 0.66, level: 0.92,
  };
  const chords = [0, 1, 0, 6];
  const riff = '0.0.1.0.3.0.1.0. 1.1.3.1.4.1.3.1. 0.0.1.0.3.0.4.3. 6.6.7.6.8.7.6.4.';
  const riffHigh = '7.7.8.7.a.7.8.7. 8.8.a.8.b.8.a.8. 7.7.8.7.a.7.b.a. d.d.c.b.a.8.7.6.';
  const sections: SongSection[] = [
    {
      name: 'intro', bars: 4, chords, energy: 0.32, pad: 0.9, sweep: [350, 2600],
      kick: K1, hat: H_OFF, perc: `${REST}${REST}${REST}........l...m.t.`, bass: '0.0.0.0.0.0.0.0.', counter: riff,
    },
    {
      name: 'build', bars: 4, chords, energy: 0.62, pad: 0.7, sweep: [1200, 9000], riser: 2, fill: 'build', cut: 2,
      kick: K4, hat: H_8, bass: '0..0..0.0..0..0.', stab: '..........x..x..', counter: riff,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.45, fill: 'toms',
      kick: 'x...x...x...x.x.', snare: '....x..o....x...', hat: H_16, bass: '0.070.070.07070.', arp: '0407040704070407',
      stab: '..x.......x.....', lead: riff,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.4, down: true, pad: 1.2, sweep: [6000, 1000],
      kick: 'x..........x....', perc: '....m.....l.....', hat: H_OFF, bass: '0-----..........',
      counter: '0---1---3---1--- 1---3---4---3--- 0---1---3---4--- 6---7---8---6---',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.66, pad: 0.7, sweep: [800, 12000], riser: 2, fill: 'build', cut: 4,
      kick: `${K4}${K4}x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.`, hat: H_8, bass: '0.0.0.0.0.0.0.0.', stab: '..x..x....x..x..', counter: riff,
    },
    {
      name: 'drop', bars: 11, chords, energy: 1, impact: true, pad: 0.45, fill: 'toms', riser: 1,
      kick: 'x...x...x...x.x. x...x..x.x..x...', snare: '....x..o....x... ....x.......x.oo', hat: H_16, bass: '0.070.070.07070.',
      arp: '0407040704070407', stab: '..x..x....x.....', lead: riffHigh, counter: riff,
    },
    {
      name: 'lift', bars: 5, chords: [0, 1, 0, 6, 0], energy: 1, impact: true, pad: 0.5, riser: 1, fill: 'roll',
      kick: 'x...x...x...x.xx', snare: S24, perc: CLAP, hat: 'xxxoxxXoxxxoxxXo', bass: '0.000.000.000.07', arp: '0407040704070407',
      stab: '..x...x...x...x.', lead: riffHigh,
    },
  ];
  return { id: 'overdrive', bpm: 144, root: 40, scale: PHRYGIAN, kit, sections };
}

/* ------------------------------------------------------------------ quantum */

/**
 * Quantum: F sharp harmonic minor, 152. Uncertainty. The kick falls three, three, two against the bar instead of
 * on every beat, the hats ring like metal, and the 2.6 figure is played on glass with bells answering from the
 * sides. The last part steps up a tone.
 */
function quantum(): Song {
  const kit: Kit = {
    drums: {
      kick: { from: 210, to: 54, decay: 0.1, sweep: 0.03, click: 0.5 }, snare: { tone: 240, decay: 0.05, bright: 0.85, body: 0.35 },
      hat: { bright: 0.8, metal: 0.75, decay: 0.012, open: 0.06 }, clap: { tone: 1700, decay: 0.05 },
    },
    bass: { wave: 'square', octave: 0, gain: 0.42, cutoff: 1000, floor: 260, fall: 0.07, q: 3, release: 0.03 },
    arp: bell({ octave: 2, gain: 0.12, length: 0.3 }),
    lead: { wave: GLASS, octave: 2, gain: 0.11, detune: 6, attack: 0.003, release: 0.06, echo: true, rev: true },
    pad: pad({ wave: GLASS, gain: 0.085, cutoff: 3000, detune: 8 }),
    counter: bell({ octave: 3, gain: 0.1, length: 0.4 }),
    stab: { wave: 'square', octave: 2, gain: 0.05, cutoff: 2800, floor: 700, fall: 0.07, length: 0.11, echo: true },
    pump: 0.55, level: 1.1,
  };
  const chords = [0, 5, 3, 4];
  const tres = 'x..x..x.x..x..x.';
  const figure = '7.4.2.4.7.4.9.4. 7.5.2.5.7.5.9.5. 7.5.3.5.7.5.a.5. 8.6.4.6.8.6.b.6.';
  const figureHigh = 'b.9.7.9.b.9.e.9. c.9.7.9.c.9.e.9. c.a.7.a.c.a.e.a. d.b.8.b.d.b.f.b.';
  const bells = '..b...9...e...9. ..c...9...e...c. ..c...a...e...a. ..d...b...f.d.b.';
  const sections: SongSection[] = [
    {
      name: 'intro', bars: 4, chords, energy: 0.3, pad: 1, sweep: [700, 6000],
      kick: K1, hat: '..x..x....x..x..', arp: '0..2..7.0..2..7.', counter: '7-------........ ........9------- 7-------........ ....8---b-------',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.6, pad: 0.8, sweep: [1500, 11000], riser: 2, fill: 'build', cut: 4,
      kick: tres, hat: H_8, perc: '....r.......r..r', bass: '0..0..0.0..0..0.', arp: '0274027402740274',
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.5,
      kick: tres, snare: S24, hat: 'xoxxoxXoxoxxoxXo', bass: '0..0..7.0..0..7.', arp: '0274027402740274', lead: figure,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.38, down: true, pad: 1.3, sweep: [9000, 2000],
      kick: K1, hat: '..x..x....x..x..', perc: '......r.....r...', arp: '0..2..7.0..2..7.',
      counter: '7---4---2---4--- 7---5---2---5--- 7---5---3---5--- 8---6---b---6---',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.64, pad: 0.8, sweep: [1000, 12000], riser: 2, fill: 'build', cut: 6,
      kick: `${tres}${tres}${K4}x.x.x.x.x.x.x.x.`, hat: H_8, perc: '....r.......r..r', bass: '0..0..0.0..0..0.', arp: '0274027402740274',
      counter: bells,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.5,
      kick: tres, snare: S24, perc: CLAP, hat: 'xoxxoxXoxoxxoxXo', bass: '0..0..7.0..7..07', arp: '0274027402740274',
      lead: figureHigh, counter: bells,
    },
    {
      name: 'lift', bars: 4, chords, energy: 0.92, impact: true, pad: 0.6, riser: 1, fill: 'toms',
      kick: K4, snare: S24, hat: H_16, bass: '0.0.0.0.0.0.0.0.', stab: 'x..x..x.x..x..x.', lead: figure, counter: bells,
    },
    {
      name: 'drop', bars: 4, chords, energy: 1, impact: true, pad: 0.5, fill: 'build', riser: 1, cut: 4,
      kick: tres, snare: S24, perc: CLAP, hat: 'xoxxoxXoxoxxoxXo', bass: '0..0..7.0..0..7.', arp: '0274027402740274', lead: figure,
      stab: '......x.......x.',
    },
    {
      name: 'lift', bars: 4, chords, energy: 1, impact: true, pad: 0.6, transpose: 2, fill: 'roll',
      kick: K4, snare: S24, perc: CLAP, hat: 'xxxoxxXoxxxoxxXo', bass: '0.070.070.070.07', arp: '0274027402740274',
      stab: 'x..x..x.x..x..x.', lead: figureHigh, counter: bells,
    },
  ];
  return { id: 'quantum', bpm: 152, root: 42, scale: HARMONIC, kit, sections };
}

/* --------------------------------------------------------------------- apex */

/**
 * Apex: C minor, 164. The summit. The largest sound of the six: a long heavy kick, a wide detuned lead, chords held
 * under everything. The anthem of 2.6 carries the drops and the falling figure the parts between; the last three
 * parts are a whole tone higher than the rest.
 */
function apex(): Song {
  const kit: Kit = {
    drums: {
      kick: { from: 180, to: 44, decay: 0.125, click: 0.3, drive: 0.15, level: 0.74 }, snare: { tone: 180, decay: 0.1, bright: 0.6, noise: 0.8 },
      hat: { bright: 0.6 }, clap: { decay: 0.09 }, tom: { tone: 95, decay: 0.16 },
    },
    bass: { wave: 'sawtooth', octave: 0, gain: 0.27, detune: 10, cutoff: 1500, floor: 230, fall: 0.1, q: 2.5, release: 0.04 },
    arp: pluck({ wave: 'sawtooth', gain: 0.22, cutoff: 5000, length: 0.13 }),
    lead: { wave: 'sawtooth', octave: 2, gain: 0.2, detune: 30, cutoff: 6500, floor: 2600, fall: 0.3, attack: 0.005, release: 0.12, echo: true, rev: true },
    pad: pad({ gain: 0.1, cutoff: 1900, detune: 20 }),
    counter: { wave: 'sawtooth', octave: 3, gain: 0.045, detune: 18, cutoff: 5000, attack: 0.004, release: 0.08, echo: true, spread: true },
    stab: { wave: 'sawtooth', octave: 2, gain: 0.05, detune: 20, cutoff: 4200, floor: 800, fall: 0.1, length: 0.16, rev: true },
    pump: 0.64, level: 0.92,
  };
  const chords = [0, 6, 5, 4];
  const arp = '0247974202479742';
  const falling = 'b.9.7.9.b.9.7.4. a.8.6.8.a.8.6.3. 9.7.5.7.9.7.5.2. 8.6.4.6.8.6.b.a.';
  const anthem = 'b..b..e.d.b...9. a..a..d.c.a...8. 9..9..c.b.9...7. 8..8..b.a.8.a.b.';
  const anthemEnd = 'b..b..e.d.b...9. a..a..d.c.a...8. 9..9..c.b.9...b. d..d..e.d.e.g-i-';
  const drive = '0.000.000.000.00';
  const sections: SongSection[] = [
    {
      name: 'intro', bars: 4, chords, energy: 0.32, pad: 1.1, sweep: [500, 4500],
      kick: K1, hat: H_OFF, arp: '0.4.7.4.0.4.7.9.', counter: '4-------........ 3-------........ 2-------........ 4---6---7-------',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.62, pad: 0.8, sweep: [1300, 10000], riser: 2, fill: 'build', cut: 4,
      kick: K4, hat: H_8, perc: CLAP, bass: '0..0..0.0..0..0.', arp,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.6, fill: 'toms',
      kick: K4, snare: S24, hat: H_16, bass: drive, arp, lead: anthem,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.4, down: true, pad: 1.3, sweep: [8000, 1600],
      kick: K2, hat: H_OFF, perc: '........l.....m.', arp: '0.4.7.4.0.4.7.9.', lead: 'b-----9-7-----4- a-----8-6-----3- 9-----7-5-----2- 8-----6-4---b-a-',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.66, pad: 0.8, sweep: [900, 12000], riser: 2, fill: 'build', cut: 8,
      kick: `${K4}${K4}x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.`, hat: H_8, perc: CLAP, bass: '0.0.0.0.0.0.0.0.', arp, counter: falling,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.6,
      kick: K4, snare: S24, perc: CLAP, hat: H_16, bass: drive, arp, stab: '..x...x...x...x.', lead: anthem + anthemEnd, counter: falling,
    },
    {
      name: 'lift', bars: 8, chords, energy: 0.9, impact: true, pad: 0.7, riser: 2, fill: 'build', cut: 4,
      kick: 'x...x...x...x..x', snare: S24, hat: 'xxxoxxXoxxxoxxXo', bass: '0.070.070.070.07', arp, lead: falling,
      stab: 'x.....x.....x...',
    },
    {
      name: 'drop', bars: 4, chords, energy: 1, impact: true, pad: 0.6, transpose: 2, fill: 'toms',
      kick: K4, snare: S24, perc: CLAP, hat: H_16, bass: drive, arp, stab: '..x...x...x...x.', lead: anthem, counter: falling,
    },
    {
      name: 'lift', bars: 4, chords, energy: 0.95, impact: true, pad: 0.7, transpose: 2, riser: 1, fill: 'build', cut: 2,
      kick: 'x...x...x...x..x', snare: S24, hat: 'xxxoxxXoxxxoxxXo', bass: '0.070.070.070.07', arp, lead: falling,
      stab: 'x.....x.....x...',
    },
    {
      name: 'drop', bars: 4, chords, energy: 1, impact: true, pad: 0.6, transpose: 2, fill: 'roll',
      kick: K4, snare: S24, perc: CLAP, hat: 'xxxoxxXoxxxoxxXo', bass: drive, arp, stab: '..x...x...x...x.', lead: anthemEnd, counter: falling,
    },
  ];
  return { id: 'apex', bpm: 164, root: 36, scale: MINOR, kit, sections };
}

/* ------------------------------------------------------------------ eclipse */

/**
 * Eclipse, the sixth track: G dorian, 172. What comes after the summit. The other five put a kick on every beat; this one
 * does not. Its drums are a broken beat, kick on one and late in the bar, snare on two and four, the off notes
 * played a little late so that it leans. A low bass that growls, bells for the tune, and the raised sixth of the
 * dorian mode in every phrase, which is why it sounds neither sad nor bright.
 *
 * It has no level yet: that is the next milestone's. The name is the owner's (decided after M4).
 */
function eclipse(): Song {
  const kit: Kit = {
    drums: {
      kick: { from: 165, to: 50, decay: 0.12, click: 0.45, drive: 0.2 }, snare: { tone: 210, decay: 0.085, bright: 0.65, noise: 0.75, body: 0.6 },
      hat: { bright: 0.7, metal: 0.5, decay: 0.012, open: 0.09 }, tom: { tone: 130, decay: 0.12 },
    },
    bass: { wave: 'sawtooth', octave: 0, gain: 0.29, detune: 28, cutoff: 700, floor: 300, fall: 0.3, q: 4, attack: 0.012, release: 0.08 },
    arp: pluck({ wave: PULSE, gain: 0.2, cutoff: 3800, length: 0.16 }),
    lead: bell({ octave: 2, gain: 0.3, length: 0.6, spread: false }),
    pad: pad({ wave: ORGAN, gain: 0.08, cutoff: 2600, attack: 0.3 }),
    counter: { wave: 'triangle', octave: 3, gain: 0.1, attack: 0.02, release: 0.2, echo: true, rev: true, spread: true },
    stab: { wave: ORGAN, octave: 2, gain: 0.075, cutoff: 3000, length: 0.2, rev: true },
    pump: 0.45, level: 1.0,
  };
  const chords = [0, 6, 3, 4];
  const voicing = [0, 2, 4, 6];
  const beat = 'x.........x.....';
  const beat2 = 'x.....o...x..o..';
  const snare = '....x..o.o..x...';
  const snare2 = '....x..o.o..x.oo';
  const hats = 'x.xox.xox.xoX.xo';
  const tune = '4--5-7--9-7-5--- 6--5-4--2-4----- 5--7-9--b-9-7--- 8--7-5--4-5-7-9-';
  const tuneHigh = 'b--c-e--g-e-c--- d--c-b--9-b----- c--e-g--i-g-e--- f--e-c--b-c-e-g-';
  const answer = '........9-7-5--- ........4-2-4--- ........b-9-7--- ........7-9-b-c-';
  const growl = '0-------..0-3---';
  const growl2 = '0--0--0-..0-3-5-';
  const sections: SongSection[] = [
    {
      name: 'intro', bars: 4, chords, energy: 0.3, pad: 1.1, sweep: [600, 5000],
      kick: K1, hat: `${REST}${REST}..x...x...x...x...x...x...x..xx.`, lead: '4-------....5-7- 6-------....5-4- 5-------....7-9- 8-------7---5---',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.58, pad: 0.8, sweep: [1200, 9000], riser: 2, fill: 'build', cut: 4,
      kick: beat, hat: 'x.x.x.x.x.x.x.x.', perc: '....r.......r...', bass: '0-------........', arp: '0.4.6.4.0.4.6.9.',
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.55,
      kick: beat + beat2, snare: snare + snare2, hat: hats, bass: growl, arp: '0.4.6.4.0.4.6.9.', lead: tune,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.36, down: true, pad: 1.3, sweep: [8000, 1500],
      kick: K1, perc: '....r.....r..r..', hat: H_OFF, counter: '4-------5---7--- 6-------5---4--- 5-------7---9--- 8---7---5---4---',
    },
    {
      name: 'build', bars: 4, chords, energy: 0.62, pad: 0.8, sweep: [900, 12000], riser: 2, fill: 'build', cut: 8,
      kick: `${beat}${beat}${beat2}x.x.x.x.x.x.x.x.`, hat: 'x.x.x.x.x.x.x.x.', perc: '....r.......r...', bass: growl, arp: '0.4.6.4.0.4.6.9.',
      counter: answer,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.55, fill: 'toms',
      kick: beat + beat2, snare: snare + snare2, perc: 'ss.sss.sss.sss.s', hat: hats, bass: growl2, arp: '0.4.6.4.0.4.6.9.',
      stab: '......x.......x.', lead: tune, counter: answer,
    },
    {
      name: 'break', bars: 4, chords, energy: 0.42, down: true, pad: 1, sweep: [5000, 1200], riser: 1,
      kick: K1, perc: '........r.......', hat: H_OFF, bass: '0-----..........', lead: '4-------....5-7- 6-------....5-4- 5-------....7-9- 8-------9---b---',
    },
    {
      name: 'lift', bars: 8, chords, energy: 0.9, impact: true, pad: 0.6, riser: 2, fill: 'build', cut: 4,
      kick: beat2, snare, hat: hats, bass: growl2, arp: '0.4.6.9.b.9.6.4.', stab: 'x.....x...x.....', lead: tuneHigh,
    },
    {
      name: 'drop', bars: 8, chords, energy: 1, impact: true, pad: 0.6, transpose: 3,
      kick: beat + beat2, snare: snare + snare2, perc: 'ss.sss.sss.sss.s', hat: hats, bass: growl2, arp: '0.4.6.9.b.9.6.4.',
      stab: '......x.......x.', lead: tune, counter: answer,
    },
    {
      name: 'lift', bars: 4, chords, energy: 1, impact: true, pad: 0.7, transpose: 3, riser: 1, fill: 'roll',
      kick: K4, snare: snare2, perc: 'ss.sss.sss.sss.s', hat: 'xxxoxxXoxxxoxxXo', bass: '0.0.0.0.3.3.5.5.', arp: '0.4.6.9.b.9.6.4.',
      stab: 'x..x..x.x..x..x.', lead: tuneHigh, counter: answer,
    },
  ];
  return { id: 'eclipse', bpm: 172, root: 43, scale: DORIAN, kit, sections, swing: 0.14, voicing };
}

/* ------------------------------------------------------------ menu and click */

/** Looping ambient piece for the menus. */
function menu(): Song {
  const kit: Kit = {
    drums: { kick: { from: 130, to: 46, decay: 0.15, click: 0.1 }, hat: { bright: 0.3 } },
    bass: { wave: 'triangle', octave: 0, gain: 0.34, attack: 0.02, release: 0.3 },
    arp: bell({ octave: 2, gain: 0.11, length: 0.7 }),
    lead: { wave: 'triangle', octave: 2, gain: 0.16, attack: 0.03, release: 0.3, echo: true, rev: true },
    pad: pad({ wave: ORGAN, gain: 0.08, cutoff: 2000, attack: 0.5, release: 0.9 }),
    pump: 0.3, level: 0.8,
  };
  const chords = [0, 5, 3, 4];
  const a: SongSection = {
    name: 'menu-a', bars: 8, chords, kick: K2, hat: '..x...x...x...xo', arp: '0...4...7...4...', pad: 1.5,
    bass: '0-------........', energy: 0.35,
  };
  const b: SongSection = {
    name: 'menu-b', bars: 8, chords, kick: 'x.....x...x.....', hat: H_8, arp: '0.4.7.4.9.7.4.2.', pad: 1.4,
    bass: '0-----0-0-------', lead: '4-------7---6--- 5-------9---7--- 3-------7---5--- 4---6---8-------',
    energy: 0.5,
  };
  return { id: 'menu', bpm: 104, root: 45, scale: MINOR, kit, sections: [a, b], loop: true };
}

/**
 * Plain click track for the latency calibration tool. Slow on purpose: the gap
 * between clicks (600 ms) must be wider than the range of offsets the tool can
 * tell apart, and wireless audio alone can be 300 ms late.
 */
function metronome(): Song {
  const silent: Patch = { wave: 'sine', octave: 0, gain: 0 };
  const kit: Kit = { drums: { kick: { from: 170, to: 46, decay: 0.14, click: 0.6 } }, bass: silent, arp: silent, lead: silent, pad: silent };
  return {
    id: 'metronome', bpm: 100, root: 57, scale: MINOR, kit, loop: true,
    sections: [{ name: 'click', bars: 1, chords: [0], kick: K4, hat: K4, energy: 1 }],
  };
}

/** The tracks of the catalogue, in order. Eclipse has no level yet. */
export const TRACK_SONGS = ['genesis', 'velocity', 'overdrive', 'quantum', 'apex', 'eclipse'] as const;

const BUILDERS: Record<string, () => Song> = { genesis, velocity, overdrive, quantum, apex, eclipse, menu, metronome };
const cache = new Map<string, Song>();

/** Adds a song built at run time (the daily remix), replacing any earlier one with the same id. */
export function registerSong(song: Song): void {
  cache.set(song.id, song);
}

export function getSong(id: string): Song {
  let s = cache.get(id);
  if (!s) {
    const b = BUILDERS[id];
    if (!b) throw new Error(`Unknown song: ${id}`);
    s = b();
    cache.set(id, s);
  }
  return s;
}
