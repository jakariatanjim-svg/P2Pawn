// The first screen: pick how to play.
import { fill, h } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { button, iconButton } from '../ui/widgets.ts';
import { push, type Screen } from '../app/router.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { savedSameGame, SamePhoneController } from '../play/same-phone.ts';
import { gameScreen } from './game.ts';
import { newGameScreen } from './new-game.ts';
import { forgetFriendGame, friendScreen, resumeFriendGame, savedFriendGame } from './friend.ts';
import { nearbyScreen } from './nearby.ts';
import { lichessScreen } from './lichess.ts';
import { settingsScreen } from './settings.ts';

function mode(name: IconName, title: string, detail: string, open: () => Screen): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'mode', onclick: () => push(open()) },
    h('span', { class: 'mode-icon' }, icon(name, 26)),
    h('span', { class: 'mode-text' }, h('strong', null, title), h('span', null, detail)),
    icon('next', 20),
  );
}

export function homeScreen(): Screen {
  const banner = h('div', null);
  const resume = h('div', null);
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
      resume,
      h(
        'nav',
        { class: 'modes' },
        mode('phone', 'Same phone', 'Two players share this screen', newGameScreen),
        mode('globe', 'Play a friend', 'Send a code and play over the internet', friendScreen),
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
      showResume();
      findUpdate().then(
        (release) => {
          if (release) fill(banner, updateCard(release));
        },
        () => {},
      );
    },
  };
}
