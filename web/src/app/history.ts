// Every finished game, kept on this phone: the moves, the result and the PGN,
// so a match can be looked over — or handed on — long after it ended.
import { hex, randomBytes } from './util.ts';
import { readJson, writeJson } from './store.ts';

export interface MatchMove {
  san: string;
  color: 'w' | 'b';
  /** The move in coordinates, so a replay can rebuild the exact position. */
  uci?: string;
}

export interface SavedMatch {
  id: string;
  at: number;
  /** How it was played: "Same phone", "Play a friend", a bot's name… */
  mode: string;
  white: string;
  black: string;
  /** "1-0", "0-1" or "1/2-1/2". */
  result: string;
  /** Why it ended: checkmate, resignation, timeout… */
  detail: string;
  /** Which side I played, when the game had sides. Null on a shared phone. */
  mine?: 'w' | 'b' | null;
  /** Friend, bot, or two players on one phone. */
  kind?: 'local' | 'friend' | 'bot' | 'other';
  /** The other player's public ID, when the game knew it. */
  peerPub?: string;
  plies: number;
  moves: MatchMove[];
  pgn: string;
}

const KEY = 'p2pawn.matches.v1';
/** Old games go before the phone's storage fills; this is plenty to look back on. */
const LIMIT = 80;

function load(): SavedMatch[] {
  const list = readJson<SavedMatch[]>(KEY, []);
  return Array.isArray(list) ? list.filter((item) => item && typeof item.id === 'string') : [];
}

function store(list: SavedMatch[]): void {
  writeJson(KEY, list.slice(0, LIMIT));
}

/** Newest first. */
export function matchList(): SavedMatch[] {
  return load().sort((a, b) => b.at - a.at);
}

export function findMatch(id: string): SavedMatch | null {
  return load().find((item) => item.id === id) || null;
}

export function saveMatch(entry: Omit<SavedMatch, 'id' | 'at'>): SavedMatch {
  const match: SavedMatch = Object.assign({ id: hex(randomBytes(6)), at: Date.now() }, entry);
  match.pgn = match.pgn.slice(0, 20000);
  store([match].concat(load()));
  return match;
}

export function deleteMatches(ids: string[]): void {
  store(load().filter((item) => ids.indexOf(item.id) < 0));
}

export function clearMatches(): void {
  store([]);
}

export function matchCount(): number {
  return load().length;
}
