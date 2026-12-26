// What the app recorded, shown as it is — the page a problem is read from.
import { h } from '../ui/dom.ts';
import { button, header, section, toast } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { copyText } from '../app/platform.ts';
import { clearLog, logText } from '../app/log.ts';
import { settingsScreen } from './settings.ts';

export function logScreen(): Screen {
  const body = h('pre', { class: 'log-lines' }, logText());

  function refresh(): void {
    body.textContent = logText();
  }

  const el = h(
    'div',
    { class: 'screen' },
    header('Log', pop),
    h(
      'main',
      { class: 'page' },
      section(
        'What happened',
        h(
          'p',
          { class: 'muted' },
          'Everything the app wrote down this run and the runs before it: starts, errors, and every step of the computer opponent. It stays on this phone.',
        ),
        body,
        h(
          'div',
          { class: 'row' },
          button('Copy', () => {
            copyText(logText());
            toast('Log copied');
          }),
          button(
            'Clear',
            () => {
              clearLog();
              refresh();
              toast('Log cleared');
            },
            'ghost',
          ),
        ),
      ),
      section('Also useful', h('div', { class: 'row' }, button('Settings', () => push(settingsScreen()), 'ghost'))),
    ),
  );
  return { el, onShow: refresh };
}
