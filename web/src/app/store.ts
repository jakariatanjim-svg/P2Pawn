// Settings and saved data, kept on this device only.
import type { SeasonId } from './season.ts';
import { devicePreset } from './device.ts';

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
  // Each kind of show has its own switch. They start off, so a quiet phone
  // stays quiet; "Reset to device recommendation" turns on what this phone
  // can handle, and the player can flip any of them at any time.
  weather: boolean; // the sky behind everything
  sceneMotion: boolean; // the painted sky moves: the sun, the clouds, the trees
  windowGlass: boolean; // rain, drops and wiping on the home window
  tilt: boolean; // the picture leans a little as the phone tilts
  surprises: boolean; // season shows that find the player unasked
  boardFx: boolean; // puffs, bursts and celebrations on the board
  screenFx: boolean; // transitions between screens
  moveAnim: boolean; // pieces glide when they move
  // One switch for a phone that lags: every effect stops at once.
  performance: boolean;
}

/**
 * What this phone is recommended, offered when the player asks for it with
 * "Reset to device recommendation" — never applied by itself. A modern phone
 * gets every effect; an older one — the Galaxy J7 family, or anything before
 * Android 7 — gets the cheap half (board effects, celebrations, the glide,
 * screen fades) and leaves the painted sky, its motion, the window glass and
 * the tilt for the player to try.
 */
export function presetDefaults() {
  if (devicePreset() === 'normal') {
    return {
      weather: true,
      sceneMotion: true,
      windowGlass: true,
      tilt: true,
      surprises: true,
      boardFx: true,
      screenFx: true,
      moveAnim: true,
    };
  }
  return {
    weather: false,
    sceneMotion: false,
    windowGlass: false,
    tilt: false,
    surprises: true,
    boardFx: true,
    screenFx: true,
    moveAnim: true,
  };
}

const DEFAULTS: Settings = {
  sounds: true,
  legalMoves: true,
  pieces: 'tatiana',
  table: 'face',
  name: '',
  season: 'auto',
  seasonIcon: true,
  ambience: false,
  performance: false,
  // Every effect starts off, on every phone: the app never decides for the
  // player what to show. The device recommendation is one tap away in Settings
  // and nothing here is locked — each switch can be turned on.
  weather: false,
  sceneMotion: false,
  windowGlass: false,
  tilt: false,
  surprises: false,
  boardFx: false,
  screenFx: false,
  moveAnim: false,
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

export function saveSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  writeJson('p2pawn.settings', settings);
}
