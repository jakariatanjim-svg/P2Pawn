// The puzzle pack, bundled into the app itself.
//
// It used to be fetched from a file beside the page, which works in a browser
// and fails in the app: the WebView opens the page from a file origin, and a
// fetch from that origin is refused, so both puzzle screens opened empty on a
// phone. Bundled, the pack is simply part of the script and needs no origin,
// no network and no read of any kind.
import type { PuzzleData } from './puzzle-run.ts';
import pack from '../../static/puzzles/pack.json' with { type: 'json' };

const ALL: PuzzleData[] = ((pack as { puzzles?: PuzzleData[] }).puzzles || []).slice();

/** The whole pack. The same list every time, so screens can share it. */
export function loadPack(): Promise<PuzzleData[]> {
  return Promise.resolve(ALL);
}
