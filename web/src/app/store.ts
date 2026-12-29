// Settings and saved data, kept on this device only.
import type { SeasonId } from './season.ts';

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
  coordsEverywhere: boolean; // square names (d4) on every square, not only the edges
  pieces: PieceSet;
  table: TableMode;
  name: string;
  avatar: string; // the chosen profile picture's id, '' for the plain icon
  banner: string; // the chosen profile banner's id, '' for none
  season: SeasonId | 'auto';
  seasonIcon: boolean;
  ambience: boolean; // the sound of the season
  // Each kind of show has its own switch, and the player can flip any of them
  // at any time. Every effect starts on, on every phone.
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
  // Which starting choices the effects were saved with; see the migration below.
  effectsVersion?: number;
  /** Effect choices saved when Performance mode went on, restored when it goes off. */
  fxBeforePerf?: {
    weather: boolean;
    sceneMotion: boolean;
    windowGlass: boolean;
    tilt: boolean;
    surprises: boolean;
    boardFx: boolean;
    screenFx: boolean;
    moveAnim: boolean;
  };
}

/** Bumped when the effects' starting choices change, so saved settings pick them up once. */
const EFFECTS_VERSION = 3;
const EFFECT_KEYS = ['weather', 'sceneMotion', 'windowGlass', 'tilt', 'surprises', 'boardFx', 'screenFx', 'moveAnim'] as const;

/** Where every fresh install starts: every effect on, on every phone. */
const DEFAULTS: Settings = {
  sounds: true,
  legalMoves: true,
  coordsEverywhere: true,
  pieces: 'tatiana',
  table: 'face',
  name: '',
  avatar: '',
  banner: '',
  season: 'auto',
  seasonIcon: true,
  ambience: false,
  performance: false,
  weather: true,
  sceneMotion: true,
  windowGlass: true,
  tilt: true,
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

// Settings saved before this version were starting points, not choices. Once,
// every effect goes back to on and performance mode goes off; anything the
// player sets after that is kept.
if ((savedFx.effectsVersion || 0) < EFFECTS_VERSION) {
  EFFECT_KEYS.forEach((key) => {
    settings[key] = DEFAULTS[key];
  });
  settings.performance = false;
  settings.effectsVersion = EFFECTS_VERSION;
  writeJson('p2pawn.settings', settings);
}

// Performance mode used to stop every effect at once. It now holds the heavy
// sky effects and leaves the board ones on, keeping the player's own choices
// aside (see setPerformanceMode in perf.ts). Phones that already had it on
// pick the new preset up once, remembering what they had.
if (settings.performance && !settings.fxBeforePerf) {
  settings.fxBeforePerf = {
    weather: settings.weather,
    sceneMotion: settings.sceneMotion,
    windowGlass: settings.windowGlass,
    tilt: settings.tilt,
    surprises: settings.surprises,
    boardFx: settings.boardFx,
    screenFx: settings.screenFx,
    moveAnim: settings.moveAnim,
  };
  settings.weather = false;
  settings.sceneMotion = false;
  settings.windowGlass = false;
  settings.tilt = false;
  settings.surprises = false;
  settings.boardFx = true;
  settings.screenFx = true;
  settings.moveAnim = true;
  writeJson('p2pawn.settings', settings);
}

export function saveSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  writeJson('p2pawn.settings', settings);
}
