import type { RGB } from '../../engine/gfx/color.ts';
import type { Renderer, SceneSource } from '../../engine/gfx/renderer.ts';
import type { Palette } from '../render/theme.ts';
import type { SongMap } from '../world/mood.ts';

/**
 * Scenes (3.0, see docs/VISUAL-3.0.md).
 *
 * A scene is the place a track is played in: its sky, what stands in it at each distance, what its solids are made
 * of, the light that lights all of it, what lies under the track, its weather, and how all of that changes as the
 * song goes through its parts. A track has a scene or it does not; without one it is drawn exactly as before.
 *
 * Nothing here touches the run. A scene reads the camera, the beat and the song, and draws. It holds no state that
 * a frame depends on beyond what it is given, so the same beat of the same run looks the same every time.
 */

/**
 * The parts of a scene that can be switched off, one by one. Each is a cost that has to be measured on a real
 * device before it is believed (the look room, `?look`, does that), and each is what a weaker setting drops.
 */
export interface SceneSwitches {
  /** S2. The scene's own sky. Off: the shared sky of 2.6, in the track's colours. */
  sky: boolean;
  /** S2. What the sky has in it beyond its light and its colours: stars, the far shore, the light on the water. */
  skyDetail: boolean;
  /** S3. The far row of what stands in the place. */
  far: boolean;
  /** S3. The nearer row. */
  mid: boolean;
  /** S3. What lies between the place and the track (mist, on Genesis). */
  veil: boolean;
  /** S4. Solids with a top, sides and an underside, in the scene's material. Off: the lit blocks of M1. */
  solids: boolean;
  /** S4. The surface of the material. Off: its flat colours. */
  surface: boolean;
  /** S5. The scene's light on the solids and on what stands in the place. */
  key: boolean;
  /** S6. What is under the track. Off: the grid floor of M1. */
  under: boolean;
  /** S6. The picture of the track and of the place in what is under them. */
  mirror: boolean;
  /** S7. Weather. */
  weather: boolean;
  /** S8. What passes close to the eye. */
  front: boolean;
  /** S9. The scene changing with the song. Off: held as it is half-way through. */
  arc: boolean;
  /** S10. What the camera does to the place: each distance moves by its own amount, up and down and when shaken. */
  camera: boolean;
}

export type SwitchKey = keyof SceneSwitches;

/** The switches in the order they are shown, with what each is in a few words. */
export const SWITCHES: { key: SwitchKey; part: string; label: string }[] = [
  { key: 'sky', part: 'S2', label: 'Scene sky' },
  { key: 'skyDetail', part: 'S2', label: 'Sky detail' },
  { key: 'far', part: 'S3', label: 'Far layer' },
  { key: 'mid', part: 'S3', label: 'Middle layer' },
  { key: 'veil', part: 'S3', label: 'Mist' },
  { key: 'solids', part: 'S4', label: 'Solid faces' },
  { key: 'surface', part: 'S4', label: 'Material surface' },
  { key: 'key', part: 'S5', label: 'Key light' },
  { key: 'under', part: 'S6', label: 'Under the track' },
  { key: 'mirror', part: 'S6', label: 'Reflections' },
  { key: 'weather', part: 'S7', label: 'Weather' },
  { key: 'front', part: 'S8', label: 'Front layer' },
  { key: 'arc', part: 'S9', label: 'Arc with the song' },
  { key: 'camera', part: 'S10', label: 'Camera depth' },
];

export type Tier = 'low' | 'medium' | 'high';

const ALL: SceneSwitches = {
  sky: true, skyDetail: true, far: true, mid: true, veil: true, solids: true, surface: true, key: true,
  under: true, mirror: true, weather: true, front: true, arc: true, camera: true,
};

/**
 * What each quality setting draws of a scene.
 *
 * High is all of it. Medium drops what is nearest the eye and the nearer row, which are the large shapes, and the
 * material's surface. Low keeps the place and nothing that costs: the sky in its plain form (its colours, its light
 * and what is under the track as flat colour), the far row as plain shapes, and the track as plain blocks. Low must
 * never cost more than Low did before there were scenes; `scripts/look-cost.mjs` holds it to that.
 */
export const TIER_SWITCHES: Record<Tier, SceneSwitches> = {
  high: ALL,
  medium: { ...ALL, mid: false, surface: false, front: false },
  low: { ...ALL, skyDetail: false, mid: false, veil: false, solids: false, surface: false, mirror: false, weather: false, front: false },
};

export const newSwitches = (tier: Tier = 'high'): SceneSwitches => ({ ...TIER_SWITCHES[tier] });

/** How many of its weather a setting draws, as a share. */
export const WEATHER_SHARE: Record<Tier, number> = { high: 1, medium: 0.5, low: 0 };

/** What a scene is told about a frame. One object, reused. */
export interface SceneFrame {
  /** Device pixels of the canvas. */
  width: number;
  height: number;
  /** The camera: world point at the centre of the screen, with the shake in it, and device pixels in a cell. */
  camX: number;
  camY: number;
  scale: number;
  /** The shake that is in `camX` and `camY`, in cells. A distant layer takes only its share of it. */
  shakeX: number;
  shakeY: number;
  /** Where the camera stands when the player is on the ground, in cells: a layer moves by how far `camY` is from it. */
  restY: number;
  /** Seconds, for what drifts. It stands still under Reduced motion. */
  time: number;
  beat: number;
  /** The beat pulse, 0..1, and how much the music is doing, 0..1. */
  pulse: number;
  level: number;
  /** 0..1: how far the scene has come (see `arcOf`). */
  arc: number;
  /** A new section has just landed with an impact: 1 at that moment, dying away over two beats. Else 0. */
  hit: number;
  palette: Palette;
  sw: SceneSwitches;
  /** Share of the weather to draw, 0..1. */
  weather: number;
  /** False under Reduced motion: the place is all there, and nothing in it moves by itself. */
  motion: boolean;
  /** The player, in the world: what passes close to the eye keeps away from it. `playerAlpha` 0 when there is none. */
  playerX: number;
  playerY: number;
  /** The last landing: where along the track, and how long ago in beats. Negative age: none. */
  landX: number;
  landAge: number;
  /** The band of the world the game is played in, in cells: nothing of the front layer is drawn inside it. */
  laneTop: number;
  laneBottom: number;
}

export const newSceneFrame = (): SceneFrame => ({
  width: 1, height: 1, camX: 0, camY: 0, scale: 40, shakeX: 0, shakeY: 0, restY: 0, time: 0, beat: 0, pulse: 0, level: 0.4,
  arc: 0.5, hit: 0, palette: { sky0: [0, 0, 0], sky1: [0, 0, 0], accent: [0, 0, 0], accent2: [0, 0, 0], hazard: [0, 0, 0] },
  sw: newSwitches(), weather: 1, motion: true, playerX: 0, playerY: 0, landX: 0, landAge: -1, laneTop: 12, laneBottom: -0.8,
});

/** What the track itself looks like in a scene: the colours the world renderer gives its solids. Packed RGBA8. */
export interface TrackLook {
  /** Thickness of the deck the ground has become, in cells. 0: the ground is drawn as the floor it was. */
  deck: number;
  /** How far towards the point the eye looks at a face runs, 0..1. */
  depth: number;
  /** The point the eye looks at, in the world: a solid shows the faces that are turned towards it. */
  eyeX: number;
  eyeY: number;
  /** Fill and line of the deck, of a block and of a slab. */
  deckFill: number;
  deckLine: number;
  blockFill: number;
  blockLine: number;
  slabFill: number;
  slabLine: number;
  /** The picture of the deck in what is under it: its colour (alpha is its strength), how far below the deck it starts and how long it is, in cells. */
  mirror: number;
  mirrorGap: number;
  mirrorLength: number;
  /**
   * The dark edge every hazard stands on, so that it is seen against the same dark it was seen against before
   * there was a bright sky behind it. 0 for none. Not a switch: it is part of the contract with play.
   */
  keyline: number;
}

export const newTrackLook = (): TrackLook => ({
  deck: 0, depth: 0.05, eyeX: 0, eyeY: 0, deckFill: 0, deckLine: 0, blockFill: 0, blockLine: 0, slabFill: 0, slabLine: 0, mirror: 0, mirrorGap: 0.3, mirrorLength: 2, keyline: 0,
});

export interface Scene {
  id: string;
  name: string;
  source: SceneSource;
  /**
   * Everything behind the track: the sky and what is under the track, then each distance from the farthest in.
   * Leaves the renderer's camera wherever it put it: the caller sets the track's camera afterwards.
   */
  back(r: Renderer, f: SceneFrame): void;
  /** The scene's light for the track's solids, and what the track is made of. Call with the track's camera set. */
  track(r: Renderer, f: SceneFrame, out: TrackLook): void;
  /** What passes close to the eye. Call last, with the track's camera set. Draws nothing inside the lane. */
  front(r: Renderer, f: SceneFrame): void;
  /** The colour of the scene's light at `arc`, for whoever wants it (the look room shows it). */
  keyColor(arc: number, out: RGB): RGB;
}

/* ------------------------------------------------------------------ the arc */

/**
 * How much a bar of each kind of section moves the scene on, and how much the landing of a drop does at once.
 * A quiet part barely moves it, a build moves it steadily, and a drop carries it: its first beat is a step and
 * the rest of it keeps going. So the scene changes most where the song does.
 */
const GAIN: Record<string, number> = { intro: 0.25, build: 1, drop: 1.5, break: 0.2, lift: 1.2, outro: 0.3 };
const LANDING = 2.5;
/** Beats a landing's step takes: fast enough to be the drop's, slow enough not to be a flash. */
const LANDING_BEATS = 2;

const arcs = new WeakMap<SongMap, Float32Array>();

/**
 * How far the scene has come at each sixteenth of the song, 0 at its first note and 1 at its last. Worked out from
 * the song's sections and from nothing else, so it is the same on every run and holds for a song whose parts have
 * been put in another order (the daily remix).
 */
export function arcOf(map: SongMap): Float32Array {
  const known = arcs.get(map);
  if (known) return known;
  const out = new Float32Array(map.total + 1);
  let sum = 0;
  const sections = map.starts.length - 1;
  for (let i = 0; i < sections; i++) {
    const from = map.starts[i], to = map.starts[i + 1];
    const gain = (GAIN[map.kinds[i]] ?? 0.5) / 16;
    const landing = map.impact[i] && i > 0 ? LANDING : 0;
    const steps = LANDING_BEATS * 4;
    for (let n = from; n < to; n++) {
      out[n] = sum;
      sum += gain;
      if (landing > 0 && n - from < steps) {
        // The step eases in and out over its two beats.
        const a = (n - from) / steps, b = (n - from + 1) / steps;
        sum += landing * (b * b * (3 - 2 * b) - a * a * (3 - 2 * a));
      }
    }
  }
  out[map.total] = sum;
  if (sum > 0) for (let n = 0; n <= map.total; n++) out[n] /= sum;
  arcs.set(map, out);
  return out;
}

/** The scene's arc at `beat`: 0..1. Before the song it is 0; a song that loops starts over. */
export function arcAt(map: SongMap, beat: number): number {
  const arc = arcOf(map);
  let pos = beat * 4;
  if (map.loop && map.total > 0) pos = ((pos % map.total) + map.total) % map.total;
  if (pos <= 0) return 0;
  if (pos >= map.total) return arc[map.total];
  const i = Math.floor(pos);
  return arc[i] + (arc[i + 1] - arc[i]) * (pos - i);
}

/** Where the arc is held when it does not follow the song: the place as it is half-way through. */
export const ARC_HELD = 0.55;

/* ------------------------------------------------------------------ helpers scenes share */

/** A number in 0..1 from two whole numbers: the same for the same two, always. What stands in a scene is placed by it. */
export function hash(i: number, k: number): number {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(k | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The guard of the front layer. Something of half height `r` cells at height `y` may be drawn close to the eye only
 * if all of it lies outside the lane, the band the game is played in; this says how much of it to draw, 0..1: 0
 * anywhere it would reach into the lane, rising to 1 over `soft` cells clear of it.
 */
export function clearOfLane(y: number, r: number, laneBottom: number, laneTop: number, soft = 0.5): number {
  const gap = y > (laneBottom + laneTop) / 2 ? y - r - laneTop : laneBottom - (y + r);
  return gap <= 0 ? 0 : gap >= soft ? 1 : gap / soft;
}
