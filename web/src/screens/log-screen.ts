// What the app recorded, shown as it is — the page a problem is read from.
import { h } from '../ui/dom.ts';
import { button, header, section, toast } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { copyText } from '../app/platform.ts';
import { clearLog, KEPT, logCount, logText } from '../app/log.ts';

/** Newest line at the bottom, the way it happened. */
export function logScreen(): Screen {
  const body = h('pre', { class: 'log-lines' }, logText());
  const count = h('p', { class: 'muted' });
  let watching = 0;

  function refresh(): void {
    body.textContent = logText();
    const held = logCount();
    count.textContent =
      held + (held === 1 ? ' line' : ' lines') + ' kept, the last ' + KEPT + '. Newest at the bottom.';
    body.scrollTop = body.scrollHeight;
  }
  refresh();

  function watch(): void {
    if (watching) return;
    // A small refresh while the page is open, so a problem that happens now is
    // seen now instead of after the app is restarted.
    watching = window.setInterval(refresh, 2000);
  }

  function unwatch(): void {
    if (!watching) return;
    window.clearInterval(watching);
    watching = 0;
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
          'Starts, errors, the computer opponent’s steps, and how the frames held up. It stays on this phone and goes nowhere else.',
        ),
        count,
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
    ),
  );

  return {
    el,
    onShow() {
      refresh();
      watch();
    },
    onHide: unwatch,
    destroy: unwatch,
  };
}
