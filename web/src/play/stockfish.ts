// How strong the computer opponent is, for both engines the app can play:
// the built-in Rodent IV and the optional MAIA. The engine itself lives in
// rodent.ts and maia.ts; this file only works out what a level means.
//
// Strength comes from the engines themselves: UCI_Elo where the engine can be
// limited that far, and else its own Skill Level. Nothing here fakes weakness
// by playing a random move — a level must mean what it says.
// The built-in Rodent stops at 800, so nothing under that is given a rating.
export const ENGINE_ELO_MIN = 800;
/** The highest the built-in engine can be told to play; it clamps above this. */
export const ENGINE_ELO_MAX = 2800;

export interface LevelPreset {
  id: string;
  /** The rating the engine is actually set to, written first, so a name can
      never claim more than the engine delivers. */
  label: string;
  /** Null only for the unrated maximum preset. */
  elo: number | null;
  blurb: string;
}

export const LEVEL_PRESETS: LevelPreset[] = [
  { id: 'improving', label: '800 · Casual', elo: 800, blurb: 'The weakest the built-in engine can play without faking it.' },
  { id: 'intermediate', label: '1000 · Improver', elo: 1000, blurb: 'Punishes loose pieces, still gives chances.' },
  { id: 'club', label: '1200 · Club player', elo: 1200, blurb: 'Careful moves, and real tactics start to appear.' },
  { id: 'advanced', label: '1400 · Advanced', elo: 1400, blurb: 'Strong amateur chess.' },
  { id: 'expert', label: '1600 · Expert', elo: 1600, blurb: 'Sharp tactics and few free gifts.' },
  { id: 'master', label: '1800 · Master', elo: 1800, blurb: 'Expert-level pressure for most club players.' },
  { id: 'national', label: '2000 · National master', elo: 2000, blurb: 'Deep, accurate, unforgiving chess.' },
  { id: 'candidate', label: '2200 · Candidate master', elo: 2200, blurb: 'Tournament master strength.' },
  { id: 'fide-master', label: '2300 · FIDE master', elo: 2300, blurb: 'FIDE-title strength.' },
  { id: 'international', label: '2400 · International master', elo: 2400, blurb: 'Near-grandmaster calculation.' },
  { id: 'grandmaster', label: '2500 · Grandmaster', elo: 2500, blurb: 'Grandmaster-level chess.' },
  { id: 'super-gm', label: '2700 · Super grandmaster', elo: 2700, blurb: 'Elite human level.' },
  { id: 'maximum', label: 'Maximum', elo: null, blurb: 'Full strength, with no limiting at all.' },
];

/** The chess title that belongs to a rating, from Newbie up to Grandmaster. */
export function titleForElo(elo: number): string {
  if (elo < 400) return 'Newbie';
  if (elo < 600) return 'Beginner';
  if (elo < 800) return 'Novice';
  if (elo < 1000) return 'Improving';
  if (elo < 1200) return 'Intermediate';
  if (elo < 1400) return 'Club Player';
  if (elo < 1600) return 'Advanced';
  if (elo < 1800) return 'Expert';
  if (elo < 2000) return 'Master';
  if (elo < 2200) return 'National Master';
  if (elo < 2300) return 'Candidate Master';
  if (elo < 2400) return 'FIDE Master';
  if (elo < 2500) return 'International Master';
  if (elo < 2700) return 'Grandmaster';
  return 'Super Grandmaster';
}

export function clampElo(value: number): number {
  if (!isFinite(value)) return 1200;
  return Math.max(ENGINE_ELO_MIN, Math.min(ENGINE_ELO_MAX, Math.round(value / 10) * 10));
}

export interface ResolvedLevel {
  presetId: string;
  customElo: number | null;
  label: string;
  title: string;
  /** The rating shown to the player; null at maximum strength. */
  rating: number | null;
  elo: number | null;
  uciElo: number | null;
  skill: number;
  movetime: number;
  blurb: string;
}

function resolve(presetId: string, customElo: number | null, elo: number | null, label: string, blurb: string): ResolvedLevel {
  const title = elo === null ? 'Super grandmaster' : titleForElo(elo);
  if (elo === null) {
    return {
      presetId, customElo, label, title, rating: null, elo: null,
      uciElo: null, skill: 20, movetime: 1800, blurb,
    };
  }
  // The engine is told the rating and does the weakening itself. Nothing here
  // plays a random move in its place, so the number is what the player faces.
  const limit = Math.max(ENGINE_ELO_MIN, Math.min(ENGINE_ELO_MAX, elo));
  return {
    presetId, customElo, label, title, rating: limit, elo,
    uciElo: limit,
    skill: 20,
    movetime: elo >= 2500 ? 1500 : elo >= 2000 ? 1000 : 700,
    blurb,
  };
}

/** Turns a preset id, or a custom Elo, into the settings the engine uses. */
export function resolveLevel(presetId: string, customElo: number | null): ResolvedLevel {
  // Presets the engine could never honour (under its 800 floor) now fold into
  // the weakest real one, so an old saved preference stays playable.
  if (presetId === 'newbie' || presetId === 'beginner' || presetId === 'novice') presetId = 'improving';
  if (presetId === 'custom') {
    const elo = clampElo(customElo === null ? 1200 : customElo);
    return resolve('custom', elo, elo, 'Set Elo', 'Your own number, handed straight to the engine.');
  }
  for (let i = 0; i < LEVEL_PRESETS.length; i++) {
    const preset = LEVEL_PRESETS[i];
    if (preset.id === presetId) return resolve(preset.id, null, preset.elo, preset.label, preset.blurb);
  }
  const first = LEVEL_PRESETS[0];
  return resolve(first.id, null, first.elo, first.label, first.blurb);
}

export interface EngineResult {
  uci: string;
  /** Score for the side to move, in centipawns; mate scores are huge. */
  score: number | null;
}
