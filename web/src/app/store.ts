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
  // Each kind of show has its own switch. The device preset only chooses
  // how they start; the player can turn any of them back on.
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
 * What this device starts with. A modern phone opens with every effect on. An
 * older one — the Galaxy J7 family, or anything before Android 7 — used to open
 * with every effect off, which read as "this phone gets nothing". It now opens
 * with the cheap half on (board puffs, celebrations, glide, screen fades) and
 * only the expensive half waiting: the painted sky, its motion, the window
 * glass and the tilt. Every switch stays available either way.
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
  ...presetDefaults(),
};

const savedFx = readJson<Partial<Settings> & { effects?: boolean }>('p2pawn.settings', {});

export const settings: Settings = Object.assign({}, DEFAULTS, savedFx);

// The old single switch, switched off, still counts as a choice.
if (savedFx.effects === false) {
  if (savedFx.weather === undefined) settings.weather = false;
  if (savedFx.surprises === undefined) settings.surprises = false;
  if (savedFx.boardFx === undefined) settings.boardFx = false;
}
delete (settings as { effects?: boolean }).effects;

// A phone that ran an older build saved every effect as off — that was the
// preset talking, not the player. When all eight are off and performance mode
// is not the reason, the current preset is applied once; the next save keeps
// whatever the player chooses from there.
const fxKeys = ['weather', 'sceneMotion', 'windowGlass', 'tilt', 'surprises', 'boardFx', 'screenFx', 'moveAnim'] as const;
if (!settings.performance && fxKeys.every((key) => settings[key] === false)) Object.assign(settings, presetDefaults());

export function saveSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  writeJson('p2pawn.settings', settings);
}
