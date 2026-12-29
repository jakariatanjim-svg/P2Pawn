// Settings and saved data, kept on this device only.
import type { SeasonId } from './season.ts';
import { isLowDevice } from './device.ts';

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch (error) {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // Storage full or blocked: the app still works, it just forgets.
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    // Nothing to do.
  }
}

/** How the board behaves when two people share one phone. */
export type TableMode = 'face' | 'flip' | 'fixed';

/** The folders under web/static/pieces, the default first. */
export const PIECE_SETS = ['tatiana', 'caliente', 'modern', 'chessnut'] as const;
export type PieceSet = (typeof PIECE_SETS)[number];

export interface Settings {
  sounds: boolean;
  legalMoves: boolean;
  pieces: PieceSet;
  table: TableMode;
  name: string;
  season: SeasonId | 'auto';
  seasonIcon: boolean;
  ambience: boolean; // the sound of the season
  // Each kind of show has its own switch, and the player can flip any of them
  // at any time. Every effect starts on, except the heavy ones on an older phone.
  weather: boolean; // the sky behind everything
  sceneMotion: boolean; // the painted sky moves: the sun, the clouds, the trees
  windowGlass: boolean; // rain, drops and wiping on the home window
  tilt: boolean; // the picture leans a little as the phone tilts
  surprises: boolean; // season shows that find the player unasked
  boardFx: boolean; // puffs, bursts and celebrations on the board
  screenFx: boolean; // transitions between screens
  moveAnim: boolean; // pieces glide when they move
  // Which starting choices the effects were saved with; see the migration below.
  effectsVersion?: number;
}

/** Bumped when the effects' starting choices change, so saved settings pick them up once. */
const EFFECTS_VERSION = 2;
const EFFECT_KEYS = ['weather', 'sceneMotion', 'windowGlass', 'tilt', 'surprises', 'boardFx', 'screenFx', 'moveAnim'] as const;

/**
 * Where every fresh install starts. Effects are on everywhere, so the app shows
 * its full look; an older phone starts with the heavy sky effects off instead.
 */
const LOW = isLowDevice();
const DEFAULTS: Settings = {
  sounds: true,
  legalMoves: true,
  pieces: 'tatiana',
  table: 'face',
  name: '',
  season: 'auto',
  seasonIcon: true,
  ambience: false,
  weather: !LOW,
  sceneMotion: !LOW,
  windowGlass: !LOW,
  tilt: !LOW,
  surprises: true,
  boardFx: true,
  screenFx: true,
  moveAnim: true,
  effectsVersion: EFFECTS_VERSION,
};

const savedFx = readJson<Partial<Settings> & { effects?: boolean }>('p2pawn.settings', {});

export const settings: Settings = Object.assign({}, DEFAULTS, savedFx);

// The old single switch still counts as a choice, whichever way it was set.
if (savedFx.effects === false) {
  if (savedFx.weather === undefined) settings.weather = false;
  if (savedFx.surprises === undefined) settings.surprises = false;
  if (savedFx.boardFx === undefined) settings.boardFx = false;
} else if (savedFx.effects === true) {
  if (savedFx.weather === undefined) settings.weather = true;
  if (savedFx.surprises === undefined) settings.surprises = true;
  if (savedFx.boardFx === undefined) settings.boardFx = true;
}
delete (settings as { effects?: boolean }).effects;
// The one switch that turned every effect off is gone: a saved copy is dropped.
delete (settings as { performance?: boolean }).performance;

// Settings saved before this version had every effect off, and that was the
// starting point rather than a choice. Once, the effects take the new starting
// point; anything the player sets after that is kept.
if ((savedFx.effectsVersion || 0) < EFFECTS_VERSION) {
  EFFECT_KEYS.forEach((key) => {
    settings[key] = DEFAULTS[key];
  });
  settings.effectsVersion = EFFECTS_VERSION;
  writeJson('p2pawn.settings', settings);
}

export function saveSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  writeJson('p2pawn.settings', settings);
}
