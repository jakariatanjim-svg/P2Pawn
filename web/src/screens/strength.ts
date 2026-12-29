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
  clampElo,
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

  const levelOptions = LEVEL_PRESETS.map((preset) => ({ label: preset.label, value: preset.id }));
  levelOptions.push({ label: 'Set Elo', value: 'custom' });

  function paintDetail(): void {
    const level = resolveLevel(presetId, customElo);
    const strength =
      level.elo === null
        ? 'Maximum strength'
        : opponent() === 'maia'
          ? 'Elo ' + maiaRating(level) + ', human-like'
          : 'Elo ' + level.rating;
    setText(detail, strength + ' — ' + level.blurb);
    setText(readout, 'Set to ' + customElo + ' Elo.');
  }

  function paintChips(): void {
    fill(chipSlot, [
      chips<string>(levelOptions, presetId, (value) => {
        presetId = value;
        saveStrength(presetId, customElo);
        customField.style.display = presetId === 'custom' ? '' : 'none';
        paintDetail();
      }),
    ]);
  }

  slider.addEventListener('input', () => {
    customElo = clampElo(parseInt(slider.value, 10));
    slider.value = String(customElo);
    saveStrength(presetId, customElo);
    paintDetail();
  });

  function refresh(): void {
    const saved = savedStrength();
    presetId = saved.presetId;
    customElo = saved.customElo;
    slider.value = String(customElo);
    customField.style.display = presetId === 'custom' ? '' : 'none';
    paintChips();
    paintDetail();
  }

  refresh();
  return {
    el: h('div', null, chipSlot, detail, customField),
    refresh,
    level: () => resolveLevel(presetId, customElo),
  };
}
