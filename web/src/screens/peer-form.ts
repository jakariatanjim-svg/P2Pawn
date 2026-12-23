// The name, time and colour choices shared by "Play a friend" and "Nearby".
import { h } from '../ui/dom.ts';
import { chips, field, section, textInput } from '../ui/widgets.ts';
import { readJson, saveSettings, settings, writeJson } from '../app/store.ts';
import { TIME_CONTROLS, type Color, type TimeControl } from '../chess/game.ts';

const KEY = 'p2pawn.host-setup';

export interface NameField {
  el: HTMLElement;
  value(): string;
}

export function nameField(): NameField {
  const input = textInput(settings.name, 'Your name');
  return {
    el: field('Your name', input),
    value() {
      const name = input.value.trim();
      saveSettings({ name });
      return name || 'Player';
    },
  };
}

export interface HostFields {
  el: HTMLElement;
  value(): { tc: TimeControl | null; color: Color };
}

export function hostFields(): HostFields {
  const last = readJson<{ tc: TimeControl | null; side: Color | 'r' }>(KEY, { tc: TIME_CONTROLS[3].value, side: 'r' });
  let tc = last.tc;
  let side = last.side;
  const el = h(
    'div',
    null,
    section('Time', chips(TIME_CONTROLS, tc, (value) => (tc = value))),
    section(
      'You play',
      chips<Color | 'r'>(
        [
          { label: 'White', value: 'w' },
          { label: 'Either', value: 'r' },
          { label: 'Black', value: 'b' },
        ],
        side,
        (value) => (side = value),
      ),
    ),
  );
  return {
    el,
    value() {
      writeJson(KEY, { tc, side });
      const color: Color = side === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : side;
      return { tc, color };
    },
  };
}
