// Puzzles: one screen, two ways to use the same pack. Learn takes the ideas
// one at a time; Play drops you into the full set, hardest first solved. Both
// tabs are the same positions, so an idea learned here turns up there.
import { fill, h } from '../ui/dom.ts';
import { header } from '../ui/widgets.ts';
import { pop, type Screen } from '../app/router.ts';
import { learnScreen } from './learn.ts';
import { puzzlePlayScreen } from './puzzle-play.ts';

type Tab = 'learn' | 'play';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'learn', label: 'Learn' },
  { key: 'play', label: 'Play' },
];

export function puzzlesScreen(): Screen {
  let tab: Tab = 'learn';
  let mounted: Screen | null = null;
  let visible = false;

  const pages: { [key in Tab]: Screen } = {
    learn: learnScreen({ withHeader: false, onPlay: () => pick('play') }),
    play: puzzlePlayScreen({ withHeader: false }),
  };

  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div', { class: 'puzzles-body' });

  function paintTabs(): void {
    fill(
      tabBar,
      TABS.map((item) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 'tab' + (item.key === tab ? ' on' : ''),
            'aria-selected': item.key === tab ? 'true' : 'false',
            onclick: () => pick(item.key),
          },
          item.label,
        ),
      ),
    );
  }

  function mount(): void {
    mounted = pages[tab];
    fill(body, mounted.el);
    if (mounted.onShow) mounted.onShow();
  }

  function pick(next: Tab): void {
    if (next === tab && mounted) return;
    if (mounted && mounted.onHide) mounted.onHide();
    tab = next;
    paintTabs();
    if (visible) mount();
  }

  const el = h(
    'div',
    { class: 'screen puzzles' },
    header('Puzzles', pop),
    h('div', { class: 'puzzles-tabs' }, tabBar),
    body,
  );
  paintTabs();

  return {
    el,
    onShow() {
      visible = true;
      mount();
    },
    // The phone's back gesture leaves a lesson before it leaves the screen.
    onBack() {
      return !!(mounted && mounted.onBack && mounted.onBack());
    },
    onHide() {
      visible = false;
      if (mounted && mounted.onHide) mounted.onHide();
    },
  };
}
