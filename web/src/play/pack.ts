// The puzzle pack, read once and shared: the Puzzles and Learn screens ask
// for the same file, so it is fetched, parsed and cached a single time.
import type { PuzzleData } from './puzzle-run.ts';

let reading: Promise<PuzzleData[]> | null = null;

export function loadPack(): Promise<PuzzleData[]> {
  if (!reading) {
    reading = fetch('puzzles/pack.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { puzzles?: PuzzleData[] } | null) => (data && data.puzzles) || [])
      .catch(() => {
        // A failed read is worth another try the next time a screen opens.
        reading = null;
        return [];
      });
  }
  return reading;
}
