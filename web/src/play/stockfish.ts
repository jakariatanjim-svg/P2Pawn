// How strong the computer opponent is, for both engines the app can play:
// the built-in Rodent IV and the optional MAIA. The engine itself lives in
// rodent.ts and maia.ts; this file only works out what a level means.
//
// Strength works in two bands. From 1350 up, the engine's own UCI_Elo
// limiting does the work. Below that it cannot be limited enough, so a low
// Skill Level is combined with deliberate random replacement moves in this
// file — that is what keeps Newbie genuinely easy instead of merely shallow.
// The built-in Rodent stops at 800, so nothing under that is given a rating.
import { Chess } from 'chess.js';

export const ENGINE_ELO_MIN = 200;
/** The highest the built-in engine can be told to play; it clamps above this. */
export const ENGINE_ELO_MAX = 2800;
const UCI_ELO_MIN = 1350;
/** The built-in Rodent cannot be limited under this, whatever a preset says. */
const RODENT_ELO_MIN = 800;

export interface LevelPreset {
  id: string;
  label: string;
  /** Null only for the unrated maximum preset. */
  elo: number | null;
  blurb: string;
}

export const LEVEL_PRESETS: LevelPreset[] = [
  { id: 'newbie', label: 'Newbie', elo: 200, blurb: 'Extra easy — poor moves on purpose, made to learn against.' },
  { id: 'beginner', label: 'Beginner', elo: 400, blurb: 'Very easy, with frequent weak moves.' },
  { id: 'novice', label: 'Novice', elo: 600, blurb: 'Still learning the basics, with fewer free pieces.' },
  { id: 'improving', label: 'Improving', elo: 800, blurb: 'A casual game that punishes bigger mistakes.' },
  { id: 'intermediate', label: 'Intermediate', elo: 1000, blurb: 'Solid club-night chess without deep calculation.' },
  { id: 'club', label: 'Club Player', elo: 1200, blurb: 'Careful moves, and real tactics start to appear.' },
  { id: 'advanced', label: 'Advanced', elo: 1400, blurb: 'Strong amateur chess.' },
  { id: 'expert', label: 'Expert', elo: 1600, blurb: 'Sharp tactics and few free gifts.' },
  { id: 'master', label: 'Master', elo: 1800, blurb: 'Expert-level pressure for most club players.' },
  { id: 'national', label: 'National Master', elo: 2000, blurb: 'Deep, accurate, unforgiving chess.' },
  { id: 'candidate', label: 'Candidate Master', elo: 2200, blurb: 'Tournament master strength.' },
  { id: 'fide-master', label: 'FIDE Master', elo: 2300, blurb: 'FIDE-title strength.' },
  { id: 'international', label: 'International Master', elo: 2400, blurb: 'Near-grandmaster calculation.' },
  { id: 'grandmaster', label: 'Grandmaster', elo: 2500, blurb: 'Grandmaster-level chess.' },
  { id: 'super-gm', label: 'Super Grandmaster', elo: 2700, blurb: 'Elite human level.' },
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
  /** Chance that a low-level engine move is replaced by a random legal one. */
  randomChance: number;
  blurb: string;
}

function resolve(presetId: string, customElo: number | null, elo: number | null, label: string, blurb: string): ResolvedLevel {
  const title = elo === null ? 'Super Grandmaster' : titleForElo(elo);
  if (elo === null) {
    return {
      presetId, customElo, label, title, rating: null, elo: null,
      uciElo: null, skill: 20, movetime: 1800, randomChance: 0, blurb,
    };
  }
  if (elo >= UCI_ELO_MIN) {
    const movetime = elo >= 2500 ? 1500 : elo >= 2000 ? 1000 : 700;
    return {
      presetId, customElo, label, title, rating: elo, elo,
      uciElo: elo, skill: 20, movetime, randomChance: 0, blurb,
    };
  }
  const t = Math.max(0, Math.min(1, (elo - ENGINE_ELO_MIN) / (UCI_ELO_MIN - ENGINE_ELO_MIN)));
  return {
    presetId, customElo, label, title,
    // Rodent's own limiting stops at 800, so no rating is claimed below it:
    // the rest of the weakness is deliberate poor moves, not a rating.
    rating: elo >= RODENT_ELO_MIN ? elo : null,
    elo,
    uciElo: null,
    skill: Math.round(t * 10),
    movetime: 120 + Math.round(t * 480),
    // A low skill level alone is not enough: the built-in Rodent cannot go
    // under 800 Elo, so the bottom of the range leans on random replacements.
    // Without them Newbie would play like a club player.
    randomChance: Math.round(Math.pow(1 - t, 1.6) * 55) / 100,
    blurb,
  };
}

/** Turns a preset id, or a custom Elo, into the settings the engine uses. */
export function resolveLevel(presetId: string, customElo: number | null): ResolvedLevel {
  if (presetId === 'custom') {
    const elo = clampElo(customElo === null ? 1200 : customElo);
    return resolve('custom', elo, elo, 'Custom', 'Your own strength, from Newbie easy to Super Grandmaster hard.');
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

export function randomLegalUci(fen: string, avoidMate: boolean): string | null {
  const chess = new Chess(fen);
  let moves = chess.moves({ verbose: true });
  if (moves.length < 2) return moves.length ? moves[0].from + moves[0].to + (moves[0].promotion || '') : null;
  if (avoidMate) {
    const safe = moves.filter((move) => {
      const probe = new Chess(fen);
      probe.move({ from: move.from, to: move.to, promotion: move.promotion });
      return !probe.isCheckmate();
    });
    if (safe.length) moves = safe;
  }
  const move = moves[Math.floor(Math.random() * moves.length)];
  return move.from + move.to + (move.promotion || '');
}
