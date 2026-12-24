// Lichess lobby: sign in, resume, find an opponent or challenge a friend.
import { fill, h, type Child } from '../ui/dom.ts';
import { button, chips, field, header, section, textInput, toast, toggle, waitingMark } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { openUrl, type HttpCall } from '../app/platform.ts';
import * as api from '../net/lichess-api.ts';
import { LichessController } from '../play/lichess.ts';
import type { TimeControl } from '../chess/game.ts';
import { gameScreen } from './game.ts';

// Lichess only lets apps find strangers for Rapid or slower games.
const SEEK: TimeControl[] = [
  { base: 600, inc: 0 },
  { base: 600, inc: 5 },
  { base: 900, inc: 10 },
  { base: 1800, inc: 0 },
];
const CHALLENGE: TimeControl[] = [
  { base: 180, inc: 0 },
  { base: 180, inc: 2 },
  { base: 300, inc: 0 },
  { base: 600, inc: 0 },
  { base: 900, inc: 10 },
];

const label = (tc: TimeControl) => tc.base / 60 + '+' + tc.inc;
const options = (list: TimeControl[]) => list.map((tc) => ({ label: label(tc), value: tc }));

interface Waiting {
  text: string;
  call: HttpCall | null;
}

export function lichessScreen(): Screen {
  const body = h('div', null);
  let me: { id: string; username: string } | null = null;
  let games: any[] = [];
  let challenges: any[] = [];
  const known: { [id: string]: boolean } = {};
  let waiting: Waiting | null = null;
  let stream: HttpCall | null = null;
  let alive = true;
  let visible = false;
  let rated = false;
  let friend = '';

  function render(): void {
    if (!api.token()) showLogin();
    else if (me) showLobby();
  }

  function load(): void {
    if (!api.token()) {
      render();
      return;
    }
    fill(body, h('p', { class: 'muted center' }, 'Connecting to Lichess…'));
    api
      .account()
      .then((account) => {
        me = account;
        return api.playing();
      })
      .then((result) => {
        games = result.nowPlaying;
        games.forEach((game) => (known[game.gameId] = true));
        render();
        listen();
      })
      .catch((error: Error) => {
        if (!api.token()) showLogin();
        else
          fill(
            body,
            h('p', { class: 'muted center' }, error.message),
            h('div', { class: 'submit' }, button('Try again', load, 'primary')),
          );
      });
  }

  function refreshGames(): void {
    api.playing().then((result) => {
      games = result.nowPlaying;
      games.forEach((game) => (known[game.gameId] = true));
      if (visible) render();
    }, () => {});
  }

  function listen(): void {
    if (!alive || !api.token()) return;
    if (stream) stream.cancel();
    const current = api.events(onEvent);
    stream = current;
    const again = () => {
      if (alive && stream === current) setTimeout(() => stream === current && listen(), 3000);
    };
    api.finished(current).then(again, again);
  }

  function onEvent(event: any): void {
    if (!me) return;
    if (event.type === 'gameStart') {
      const game = event.game;
      const id = game.gameId || game.id;
      if (known[id]) return;
      known[id] = true;
      if (waiting && visible) {
        stopWaiting();
        open(id, game.color);
      } else refreshGames();
    } else if (event.type === 'gameFinish') {
      refreshGames();
    } else if (event.type === 'challenge') {
      const challenge = event.challenge;
      const variant = challenge.variant && challenge.variant.key;
      const fast = challenge.speed === 'bullet' || challenge.speed === 'ultraBullet';
      if (challenge.challenger.id !== me.id && variant === 'standard' && !fast) {
        challenges = challenges.filter((item) => item.id !== challenge.id).concat(challenge);
        if (visible) render();
      }
    } else if (event.type === 'challengeCanceled' || event.type === 'challengeDeclined') {
      challenges = challenges.filter((item) => item.id !== event.challenge.id);
      if (visible) render();
    }
  }

  function open(id: string, color: string): void {
    if (!me) return;
    push(gameScreen(new LichessController(id, me.id, color === 'black' ? 'b' : 'w')));
  }

  function stopWaiting(): void {
    if (waiting && waiting.call) waiting.call.cancel();
    waiting = null;
  }

  /** Keeps the "waiting" card up while the request is open. */
  function wait(text: string, start: (current: Waiting) => HttpCall): void {
    stopWaiting();
    const current: Waiting = { text, call: null };
    waiting = current;
    current.call = start(current);
    render();
    api.finished(current.call).then(
      () => {
        // The stream closed; the game usually starts right after.
        setTimeout(() => {
          if (waiting !== current) return;
          waiting = null;
          toast('No game started');
          render();
        }, 5000);
      },
      (error: Error) => {
        if (waiting !== current) return;
        waiting = null;
        toast(error.message);
        render();
      },
    );
  }

  function seek(tc: TimeControl): void {
    wait('Looking for a ' + label(tc) + ' opponent…', () => api.seek(tc.base, tc.inc, rated));
  }

  function challenge(tc: TimeControl): void {
    const user = friend.trim();
    if (!/^[\w-]{2,30}$/.test(user)) {
      toast('Type your friend’s Lichess username');
      return;
    }
    wait('Waiting for ' + user + ' to accept…', (current) =>
      api.challenge(user, tc.base, tc.inc, rated, (event) => {
        if (event.done === 'declined' && waiting === current) {
          stopWaiting();
          toast(user + ' declined');
          render();
        }
      }),
    );
  }

  function accept(item: any): void {
    challenges = challenges.filter((other) => other.id !== item.id);
    stopWaiting();
    waiting = { text: 'Starting the game…', call: null };
    render();
    api.acceptChallenge(item.id).then(undefined, (error: Error) => {
      waiting = null;
      toast(error.message);
      render();
    });
  }

  function showLogin(): void {
    const input = textInput('', 'Paste your token', 80);
    fill(
      body,
      h(
        'p',
        null,
        'Play on lichess.org with your own free account. Lichess sends your moves to your opponent; nothing else goes through P2Pawn.',
      ),
      h('div', { class: 'submit' }, button('Log in with Lichess', api.login, 'primary')),
      h(
        'details',
        null,
        h('summary', null, 'Login page not working?'),
        h(
          'p',
          { class: 'muted' },
          'On very old phones the browser may not open Lichess. Make a token on any other device and paste it here.',
        ),
        field('Token', input),
        h(
          'div',
          { class: 'row end' },
          button('Get a token', () => openUrl(api.TOKEN_PAGE), 'ghost'),
          button('Use token', () => {
            if (!input.value.trim()) return;
            api.setToken(input.value.trim());
            load();
          }),
        ),
      ),
    );
  }

  function showLobby(): void {
    if (!me) return;
    const user = textInput(friend, 'Lichess username', 30);
    user.addEventListener('input', () => (friend = user.value));
    const content: Child[] = [
      h(
        'div',
        { class: 'card' },
        h('span', null, 'Signed in as ', h('strong', null, me.username)),
        button(
          'Log out',
          () => {
            stopWaiting();
            if (stream) stream.cancel();
            stream = null;
            me = null;
            api.logout().then(showLogin);
          },
          'ghost',
        ),
      ),
    ];
    if (waiting) {
      content.push(
        h(
          'div',
          { class: 'card waiting' },
          h('span', null, waiting.text),
          waitingMark(),
          button(
            'Cancel',
            () => {
              stopWaiting();
              render();
            },
            'ghost',
          ),
        ),
      );
    }
    if (games.length) {
      content.push(
        section(
          'Games in progress',
          h(
            'div',
            { class: 'list' },
            games.map((game) =>
              h(
                'button',
                { type: 'button', class: 'row-item', onclick: () => open(game.gameId, game.color) },
                h(
                  'span',
                  null,
                  h('strong', null, game.opponent.username),
                  h('span', { class: 'muted' }, game.isMyTurn ? 'Your move' : 'Their move'),
                ),
              ),
            ),
          ),
        ),
      );
    }
    if (challenges.length) {
      content.push(
        section(
          'Challenges for you',
          h(
            'div',
            null,
            challenges.map((item) =>
              h(
                'div',
                { class: 'card' },
                h(
                  'span',
                  null,
                  h('strong', null, item.challenger.name),
                  h('span', { class: 'muted' }, (item.timeControl.show || item.speed) + (item.rated ? ' · rated' : '')),
                ),
                h(
                  'div',
                  { class: 'row' },
                  button(
                    'Decline',
                    () => {
                      challenges = challenges.filter((other) => other.id !== item.id);
                      api.declineChallenge(item.id).then(undefined, () => {});
                      render();
                    },
                    'ghost',
                  ),
                  button('Accept', () => accept(item), 'primary'),
                ),
              ),
            ),
          ),
        ),
      );
    }
    content.push(
      toggle('Rated games', rated, (value) => (rated = value)),
      section('Find an opponent', chips(options(SEEK), undefined, seek)),
      section('Challenge a friend', field('Username', user), chips(options(CHALLENGE), undefined, challenge)),
    );
    fill(body, content);
  }

  load();

  return {
    el: h('div', { class: 'screen' }, header('Lichess', pop), h('main', { class: 'page' }, body)),
    onShow() {
      visible = true;
      // Back from a game, or returning after the browser login.
      if (me) {
        refreshGames();
        render();
      }
    },
    onHide() {
      visible = false;
    },
    destroy() {
      alive = false;
      stopWaiting();
      if (stream) stream.cancel();
    },
  };
}
