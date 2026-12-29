// The engine strength picker: a named level or a custom Elo. It is one shared
// setting, so the engines page and the before-match page always show the same
// choice, and a change on either one is kept for the other.
import { fill, h, setText } from '../ui/dom.ts';
import { chips, field } from '../ui/widgets.ts';
import type { Opponent } from '../play/computer.ts';
import { maiaRating } from '../play/maia.ts';
import {
  ENGINE_ELO_MAX,
  ENGINE_ELO_MIN,
  LEVEL_PRESETS,
  SKILL_MAX,
  SKILL_MIN,
  clampElo,
  clampSkill,
  resolveLevel,
  saveStrength,
  savedStrength,
  type ResolvedLevel,
} from '../play/levels.ts';

export interface StrengthPicker {
  el: HTMLElement;
  /** Reads the saved choice again, for a page that comes back into view. */
  refresh(): void;
  level(): ResolvedLevel;
}

/** `opponent` tells the picker which engine the strength is for, since MAIA reads its own rating. */
export function strengthPicker(opponent: () => Opponent): StrengthPicker {
  let presetId = 'intermediate';
  let customElo = 1200;
  let skill = SKILL_MAX;

  const chipSlot = h('div', null);
  const detail = h('p', { class: 'computer-detail' });
  const readout = h('p', { class: 'muted' });
  const slider = h('input', {
    type: 'range',
    min: String(ENGINE_ELO_MIN),
    max: String(ENGINE_ELO_MAX),
    step: '10',
    value: String(customElo),
    class: 'elo-slider',
    'aria-label': 'Custom Elo',
  }) as HTMLInputElement;
  const customField = field('Set Elo (' + ENGINE_ELO_MIN + '–' + ENGINE_ELO_MAX + ')', slider);
  customField.appendChild(readout);
  // Rodent IV's own skill, chosen on its own: the Elo setting above does not change it.
  const skillSlider = h('input', {
    type: 'range',
    min: String(SKILL_MIN),
    max: String(SKILL_MAX),
    step: '1',
    value: String(skill),
    class: 'elo-slider',
    'aria-label': 'Engine skill',
  }) as HTMLInputElement;
  const skillField = field('Engine skill (' + SKILL_MIN + '–' + SKILL_MAX + ')', skillSlider);
  const skillReadout = h('p', { class: 'muted' });
  skillField.appendChild(skillReadout);

  const levelOptions = LEVEL_PRESETS.map((preset) => ({ label: preset.label, value: preset.id }));
  levelOptions.push({ label: 'Set Elo', value: 'custom' });

  function paintDetail(): void {
    const level = resolveLevel(presetId, customElo, skill);
    const strength =
      level.elo === null
        ? 'Maximum strength'
        : opponent() === 'maia'
          ? 'Elo ' + maiaRating(level) + ', human-like'
          : 'Elo ' + level.rating;
    const skillPart = opponent() === 'maia' ? '' : ' · Skill ' + skill + ' of ' + SKILL_MAX;
    setText(detail, strength + skillPart + ' — ' + level.blurb);
    setText(readout, 'Set to ' + customElo + ' Elo.');
    setText(skillReadout, 'Skill ' + skill + ' of ' + SKILL_MAX + '.');
  }

  function paintChips(): void {
    fill(chipSlot, [
      chips<string>(levelOptions, presetId, (value) => {
        presetId = value;
        saveStrength(presetId, customElo, skill);
        customField.style.display = presetId === 'custom' ? '' : 'none';
        paintDetail();
      }),
    ]);
  }

  slider.addEventListener('input', () => {
    customElo = clampElo(parseInt(slider.value, 10));
    slider.value = String(customElo);
    saveStrength(presetId, customElo, skill);
    paintDetail();
  });

  skillSlider.addEventListener('input', () => {
    skill = clampSkill(parseInt(skillSlider.value, 10));
    skillSlider.value = String(skill);
    saveStrength(presetId, customElo, skill);
    paintDetail();
  });

  function refresh(): void {
    const saved = savedStrength();
    presetId = saved.presetId;
    customElo = saved.customElo;
    skill = saved.skill;
    slider.value = String(customElo);
    skillSlider.value = String(skill);
    customField.style.display = presetId === 'custom' ? '' : 'none';
    skillField.style.display = opponent() === 'maia' ? 'none' : '';
    paintChips();
    paintDetail();
  }

  refresh();
  return {
    el: h('div', null, chipSlot, detail, customField, skillField),
    refresh,
    level: () => resolveLevel(presetId, customElo, skill),
  };
}
