// How strong the computer opponent is, for both engines the app can play:
// the built-in Rodent IV and the optional MAIA. The engine itself lives in
// rodent.ts and maia.ts; this file only works out what a level means.
//
// Strength comes from the engines themselves: UCI_Elo where the engine can be
// limited that far, and else its own Skill Level. Nothing here fakes weakness
// by playing a random move — a level must mean what it says.
// The built-in Rodent stops at 800, so nothing under that is given a rating.
import { readJson, writeJson } from '../app/store.ts';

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

/** The engine skill the player can choose: 1 is the weakest, 20 is full skill. */
export const SKILL_MIN = 1;
export const SKILL_MAX = 20;

export function clampSkill(value: number): number {
  if (!isFinite(value)) return SKILL_MAX;
  return Math.max(SKILL_MIN, Math.min(SKILL_MAX, Math.round(value)));
}

/** Rodent IV's own skill option runs 0 to 10, so 1 to 20 is halved to fit. */
export function rodentSearchSkill(skill: number): number {
  return Math.round(clampSkill(skill) / 2);
}

export function clampElo(value: number): number {
  if (!isFinite(value)) return 1200;
  return Math.max(ENGINE_ELO_MIN, Math.min(ENGINE_ELO_MAX, Math.round(value / 10) * 10));
}

export interface ResolvedLevel {
  presetId: string;
  customElo: number | null;
  label: string;
  /** The rating shown to the player; null at maximum strength. */
  rating: number | null;
  elo: number | null;
  uciElo: number | null;
  /** The chosen engine skill, 1 to 20. Full skill is 20. */
  skill: number;
  /** Rodent IV's SearchSkill (0 to 10) that the chosen skill maps to. */
  searchSkill: number;
  movetime: number;
  blurb: string;
}

function resolve(
  presetId: string,
  customElo: number | null,
  elo: number | null,
  label: string,
  blurb: string,
  skill: number,
): ResolvedLevel {
  if (elo === null) {
    return {
      presetId, customElo, label, rating: null, elo: null,
      uciElo: null, skill, searchSkill: rodentSearchSkill(skill), movetime: 1800, blurb,
    };
  }
  // The engine is told the rating and does the weakening itself. Nothing here
  // plays a random move in its place, so the number is what the player faces.
  const limit = Math.max(ENGINE_ELO_MIN, Math.min(ENGINE_ELO_MAX, elo));
  return {
    presetId, customElo, label, rating: limit, elo,
    uciElo: limit,
    skill,
    searchSkill: rodentSearchSkill(skill),
    movetime: elo >= 2500 ? 1500 : elo >= 2000 ? 1000 : 700,
    blurb,
  };
}

/** Turns a preset id, or a custom Elo, into the settings the engine uses. */
export function resolveLevel(presetId: string, customElo: number | null, skill: number = SKILL_MAX): ResolvedLevel {
  skill = clampSkill(skill);
  // Presets the engine could never honour (under its 800 floor) now fold into
  // the weakest real one, so an old saved preference stays playable.
  if (presetId === 'newbie' || presetId === 'beginner' || presetId === 'novice') presetId = 'improving';
  if (presetId === 'custom') {
    const elo = clampElo(customElo === null ? 1200 : customElo);
    return resolve('custom', elo, elo, 'Set Elo', 'Your own number, handed straight to the engine.', skill);
  }
  for (let i = 0; i < LEVEL_PRESETS.length; i++) {
    const preset = LEVEL_PRESETS[i];
    if (preset.id === presetId) return resolve(preset.id, null, preset.elo, preset.label, preset.blurb, skill);
  }
  const first = LEVEL_PRESETS[0];
  return resolve(first.id, null, first.elo, first.label, first.blurb, skill);
}

const SETUP_KEY = 'p2pawn.computer-setup';

/** The strength the player last picked. Every page that sets it reads and writes this one place. */
export function savedStrength(): { presetId: string; customElo: number; skill: number } {
  const saved = readJson<{ levelPreset?: unknown; customElo?: unknown; skill?: unknown }>(SETUP_KEY, {});
  const presetId = typeof saved.levelPreset === 'string' ? saved.levelPreset : 'intermediate';
  const customElo = typeof saved.customElo === 'number' ? clampElo(saved.customElo) : 1200;
  const skill = typeof saved.skill === 'number' ? clampSkill(saved.skill) : SKILL_MAX;
  return { presetId, customElo, skill };
}

/** Keeps the other saved fields of the setup, and changes only the strength. */
export function saveStrength(presetId: string, customElo: number, skill: number): void {
  const saved = readJson<Record<string, unknown>>(SETUP_KEY, {});
  writeJson(SETUP_KEY, Object.assign({}, saved, { levelPreset: presetId, customElo, skill: clampSkill(skill) }));
}

export interface EngineResult {
  uci: string;
  /** Score for the side to move, in centipawns; mate scores are huge. */
  score: number | null;
}
