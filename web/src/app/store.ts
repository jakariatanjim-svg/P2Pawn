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
  pieces: PieceSet;
  table: TableMode;
  name: string;
  season: SeasonId | 'auto';
  effects: boolean;
  seasonIcon: boolean;
  ambience: boolean; // the sound of the season
}

const DEFAULTS: Settings = {
  sounds: true,
  legalMoves: true,
  pieces: 'tatiana',
  table: 'face',
  name: '',
  season: 'auto',
  effects: true,
  seasonIcon: true,
  ambience: false,
};

export const settings: Settings = Object.assign({}, DEFAULTS, readJson<Partial<Settings>>('p2pawn.settings', {}));

export function saveSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  writeJson('p2pawn.settings', settings);
}
