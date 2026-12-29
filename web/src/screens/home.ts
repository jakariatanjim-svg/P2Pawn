// The first screen: the season outside, and how to play.
import { fill, h, setText } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';
import { button, iconButton } from '../ui/widgets.ts';
import { push, type Screen } from '../app/router.ts';
import { findUpdate, updateCard } from '../app/update.ts';
import { currentFestival, currentSeason, currentSky, onSeasonChange, SEASONS } from '../app/season.ts';
import { isApp, openWebViewUpdate, webViewGaps } from '../app/platform.ts';
import { greeting } from '../app/festivals.ts';
import { festivalArt } from '../ui/festival.ts';
import { applySkyBodies, sceneSvg } from '../ui/scene.ts';
import { playWindow } from '../ui/glass.ts';
import { motionAllowed, onTilt } from '../ui/weather.ts';
import { sceneMotionOn, tiltOn, windowOn } from '../app/effects.ts';
import { savedSameGame, SamePhoneController } from '../play/same-phone.ts';
import { ComputerController, savedComputerGame } from '../play/computer.ts';
import { resolveLevel } from '../play/levels.ts';
import { gameScreen } from './game.ts';
import { newGameScreen } from './new-game.ts';
import { forgetFriendGame, friendScreen, joinFriendScreen, resumeFriendGame, savedFriendGame } from './friend.ts';
import { friendsScreen } from './friends.ts';
import { historyScreen } from './history.ts';
import { consumeInvite, friendList, pendingInvites, startFriends } from '../net/friends.ts';
import { nearbyScreen } from './nearby.ts';
import { lichessScreen } from './lichess.ts';
import { computerScreen } from './computer.ts';
import { puzzlesScreen } from './puzzles.ts';
import { settingsScreen } from './settings.ts';
import { profileScreen } from './profile.ts';
import { settings } from '../app/store.ts';
import { avatarUrl } from '../app/avatars.ts';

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

let introPlayed = false;
let titlePlayed = false;

/** A title card for the season, shown once when the app opens. */
function titleCard(name: string, months: string): HTMLElement {
  return h(
    'div',
    { class: 'title-card', 'aria-hidden': 'true' },
    h('div', { class: 'title-card-name' }, name),
    h('div', { class: 'title-card-months' }, months),
  );
}

/** The brand knight, the same as the app icon, whatever set is in play. It rises once per launch. */
function brandKnight(): HTMLImageElement {
  const img = h('img', { src: 'pieces/tatiana/wN.svg', alt: '', class: introPlayed ? null : 'intro' });
  introPlayed = true;
  return img;
}

export function homeScreen(): Screen {
  const banner = h('div', null);
  const resume = h('div', null);
  const chipFace = h('span', { class: 'face me-chip-face' });
  const chipName = h('span', { class: 'me-chip-name' });

  /** Yourself in the top corner: your picture and name, opening your profile. */
  function paintChip(): void {
    const url = avatarUrl(settings.avatar);
    fill(chipFace, url ? h('img', { src: url, alt: '' }) : icon('user', 20));
    setText(chipName, settings.name.trim() || 'Player');
  }
  paintChip();
  const hero = h('div', { class: 'hero' });
  let unsubscribe: () => void = () => {};
  let stopPlay: () => void = () => {};
  let skyTimer = 0;
  let lastSky = currentSky();

  /** The sun creeps across the hero sky; when the hour itself turns, repaint it. */
  function tickSky(): void {
    if (currentSky() === lastSky) applySkyBodies(hero);
    else showSeason();
  }

  function showSeason(): void {
    const season = currentSeason();
    stopPlay();
    stopPlay = () => {};
    const festival = currentFestival();
    const animate = sceneMotionOn();
    let dressing = festival ? festivalArt(festival.id, currentSky()) : '';
    if (!animate) dressing = dressing.replace(/<animate[^>]*\/>/g, '');
    hero.innerHTML = sceneSvg(season.id, animate, currentSky(), dressing);
    hero.className = 'hero' + (festival ? ' festive' : '');
    lastSky = currentSky();
    if (animate) applySkyBodies(hero);
    const text = h(
        'div',
        { class: 'hero-text' },
        h('div', { class: 'season-name' }, season.name),
        h('div', { class: 'season-months' }, h('span', null, season.months)),
    );
    hero.appendChild(text);
    // Which season of the Bangla year is running, kept in its own corner so it
    // never sits underneath the window's tools.
    hero.appendChild(
      h(
        'div',
        { class: 'season-track' },
        h(
          'span',
          { class: 'dots', 'aria-hidden': 'true' },
          SEASONS.map((item) => h('i', { class: item.id === season.id ? 'on' : '' })),
        ),
      ),
    );
    if (festival) hero.appendChild(h('div', { class: 'greeting' }, greeting(festival, new Date())));
    // Leaning and the window's rain are separate shows, each with its own switch.
    const picture = hero.firstChild as SVGElement;
    let stopLean: () => void = () => {};
    if (tiltOn()) {
      let leaning = '';
      // The picture sits a little deeper than the pane in front of it.
      stopLean = onTilt((x, y) => {
        const next = 'translate(' + (-x * 6).toFixed(1) + 'px,' + (-y * 4).toFixed(1) + 'px) scale(1.06)';
        if (next !== leaning) picture.style.transform = leaning = next;
      });
    }
    let stopWindow: () => void = () => {};
    if (windowOn()) stopWindow = playWindow(hero, season.id, text);
    stopPlay = () => {
      stopLean();
      stopWindow();
    };
  }
  const el = h(
    'div',
    { class: 'screen home' },
    h(
      'header',
      { class: 'brand' },
      brandKnight(),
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
        mode('bot', 'Play computer', 'Rodent IV — 800 to 2800 Elo, or set your own', computerScreen),
        mode('puzzle', 'Puzzles', '900+ positions and thirteen lessons', puzzlesScreen),
        mode('users', 'Friends', 'Add once, invite in one tap', friendsScreen),
        mode('list', 'History', 'Finished games, with their PGN', historyScreen),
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
    const computer = savedComputerGame();
    const computerLevel = computer ? resolveLevel(computer.levelPreset, computer.customElo) : null;
    // Only the app has an Android System WebView to update; a browser has its own.
    const gaps = isApp ? webViewGaps() : [];
    fill(
      resume,
      gaps.length
        ? card(
            'Update Android System WebView',
            'This phone is missing ' + gaps.join(', ') + '. One update in the Play Store turns them on.',
            button('Update', openWebViewUpdate, 'primary', 'download'),
          )
        : null,
      pendingInvites().map((invite) => {
        const from = friendList().find((item) => item.id === invite.friendId);
        return card(
          'Game invite from ' + (from ? from.name : 'a friend'),
          'Code ' + invite.code,
          button(
            'Decline',
            () => {
              consumeInvite(invite.id);
              showResume();
            },
            'ghost',
          ),
          button(
            'Play',
            () => {
              consumeInvite(invite.id);
              push(joinFriendScreen(invite.code));
            },
            'primary',
          ),
        );
      }),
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
      computer && computerLevel
        ? card(
            (computer.opponent === 'maia' ? 'MAIA ' : 'Rodent IV ') + computerLevel.label + ' v ' + computer.name,
            moveNumber(computer.game.moves),
            button(
              'Resume',
              () =>
                push(
                  gameScreen(
                    new ComputerController(
                      {
                        opponent: computer.opponent ?? 'rodent',
                        level: computerLevel,
                        name: computer.name,
                        me: computer.me,
                        tc: computer.tc,
                      },
                      computer.game,
                    ),
                  ),
                ),
              'primary',
            ),
          )
        : null,
    );
  }

  return {
    el,
    onShow() {
      showSeason();
      if (!titlePlayed && motionAllowed()) {
        titlePlayed = true;
        const season = currentSeason();
        const card = titleCard(season.name, season.months);
        el.appendChild(card);
        setTimeout(() => card.remove(), 2200);
      }
      unsubscribe = onSeasonChange(showSeason);
      skyTimer = window.setInterval(tickSky, 30000);
      startFriends();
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
      stopPlay();
      window.clearInterval(skyTimer);
    },
  };
}
