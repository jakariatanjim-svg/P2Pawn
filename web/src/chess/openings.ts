// The opening a finished game went through: the longest run of its first moves
// that is a known opening line, so a game is named by its most specific line.
import { OPENINGS } from './openings-data.ts';

export interface Opening {
  eco: string;
  name: string;
}

/** Long enough for every line in the list (the longest is 36 moves). */
const MAX_PLIES = 40;

let byMoves: Map<string, Opening> | null = null;

function table(): Map<string, Opening> {
  if (byMoves) return byMoves;
  const map = new Map<string, Opening>();
  OPENINGS.forEach(([eco, name, moves]) => {
    if (!map.has(moves)) map.set(moves, { eco, name });
  });
  byMoves = map;
  return map;
}

/** Drops the check and mate marks, so "Qh4#" and "Qh4" are the same move. */
function plain(san: string): string {
  return san.replace(/[+#!?]+$/, '');
}

/** The most specific known opening these moves pass through, or null. */
export function openingOf(sans: string[]): Opening | null {
  const known = table();
  const moves = sans.slice(0, MAX_PLIES).map(plain);
  for (let plies = moves.length; plies > 0; plies--) {
    const found = known.get(moves.slice(0, plies).join(' '));
    if (found) return found;
  }
  return null;
}
