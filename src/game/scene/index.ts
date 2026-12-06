import { GENESIS } from './genesis.ts';
import type { Scene } from './scene.ts';

export * from './scene.ts';

/** The scenes that exist, by the id of the track each belongs to. A track that is not here is drawn as before 3.0. */
const SCENES: Record<string, Scene> = { genesis: GENESIS };

/**
 * The scene a level is played in, or null. A level belongs to the track it was made from: a remix of Genesis is
 * played in Genesis's place.
 */
export function sceneFor(sourceId: string | undefined): Scene | null {
  return (sourceId && SCENES[sourceId]) || null;
}

export const SCENE_IDS = Object.keys(SCENES);
