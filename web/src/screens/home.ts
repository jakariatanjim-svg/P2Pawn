// The first screen: the season outside, and how to play.
import { fill, h } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { button, iconButton } from '../ui/widgets.ts';
import { push, type Screen } from '../app/router.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { currentSeason, onSeasonChange, SEASONS } from '../app/season.ts';
import { settings } from '../app/store.ts';
import { sceneSvg } from '../ui/scene.ts';
import { motionAllowed } from '../ui/weather.ts';
import { savedSameGame, SamePhoneController } from '../play/same-phone.ts';
import { gameScreen } from './game.ts';
import { newGameScreen } from './new-game.ts';
import { forgetFriendGame, friendScreen, resumeFriendGame, savedFriendGame } from './friend.ts';
import { nearbyScreen } from './nearby.ts';
import { lichessScreen } from './lichess.ts';
import { settingsScreen } from './settings.ts';

/** A way to play: a row with an arrow, or a tile when `kind` says so. */
function mode(name: IconName, title: string, detail: string, open: () => Screen, kind = ''): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'mode ' + kind, onclick: () => push(open()) },
    h('span', { class: 'mode-icon' }, icon(name, 24)),
    h('span', { class: 'mode-text' }, h('strong', null, title), h('span', null, detail)),
    kind ? null : icon('next', 20),
  );
}

export function homeScreen(): Screen {
  const banner = h('div', null);
  const resume = h('div', null);
  const hero = h('div', { class: 'hero' });
  let unsubscribe: () => void = () => {};

  function showSeason(): void {
    const season = currentSeason();
    hero.innerHTML = sceneSvg(season.id, settings.effects && motionAllowed());
    hero.appendChild(
      h(
        'div',
        { class: 'hero-text' },
        h('div', { class: 'season-name' }, season.name),
        h(
          'div',
          { class: 'season-months' },
          h('span', null, season.months),
          // Six dots, one for each season of the Bangla year.
          h(
            'span',
            { class: 'dots', 'aria-hidden': 'true' },
            SEASONS.map((item) => h('i', { class: item.id === season.id ? 'on' : '' })),
          ),
        ),
      ),
    );
  }
  const el = h(
    'div',
    { class: 'screen home' },
    h(
      'header',
      { class: 'brand' },
      h('img', { src: 'pieces/wN.svg', alt: '' }),
      h('h1', null, 'P2Pawn'),
      iconButton('settings', 'Settings', () => push(settingsScreen())),
    ),
    h(
      'main',
      { class: 'page' },
      banner,
      hero,
      resume,
      h(
        'nav',
        { class: 'modes' },
        h(
          'div',
          { class: 'tiles' },
          mode('phone', 'Same phone', 'Two players, one screen', newGameScreen, 'tile'),
          mode('globe', 'Play a friend', 'Send a code, play online', friendScreen, 'tile featured'),
        ),
        mode('wifi', 'Nearby', 'Wi-Fi or Bluetooth, no internet needed', nearbyScreen),
        mode('swords', 'Lichess', 'Play with your lichess.org account', lichessScreen),
      ),
    ),
  );

  function card(title: string, detail: string, ...actions: HTMLElement[]): HTMLElement {
    return h(
      'div',
      { class: 'card' },
      h('span', null, h('strong', null, title), h('span', { class: 'muted' }, detail)),
      h('div', { class: 'row' }, actions),
    );
  }

  const moveNumber = (moves: string[]) => 'Move ' + (Math.floor(moves.length / 2) + 1);

  function showResume(): void {
    const friend = savedFriendGame();
    const saved = savedSameGame();
    fill(
      resume,
      friend
        ? card(
            friend.peer.started ? 'Game with ' + friend.peer.peerName : 'Your friend game',
            friend.peer.started ? moveNumber(friend.peer.game.moves) : 'Code ' + friend.code,
            iconButton('close', 'Forget this game', () => {
              forgetFriendGame();
              showResume();
            }),
            button('Resume', () => push(resumeFriendGame(friend)), 'primary'),
          )
        : null,
      saved
        ? card(
            saved.white + ' v ' + saved.black,
            moveNumber(saved.game.moves),
            button('Resume', () => push(gameScreen(new SamePhoneController(saved, saved.game))), 'primary'),
          )
        : null,
    );
  }

  return {
    el,
    onShow() {
      showSeason();
      unsubscribe = onSeasonChange(showSeason);
      showResume();
      findUpdate().then(
        (release) => {
          if (release) fill(banner, updateCard(release));
        },
        () => {},
      );
    },
    onHide() {
      unsubscribe();
    },
  };
}
