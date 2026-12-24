// Play a friend over the internet: one creates a code, the other types it in.
import { fill, h, setText } from '../ui/dom.ts';
import { button, chips, field, header, textInput, toast, waitingMark } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { copyText, shareText } from '../app/platform.ts';
import { newRoomCode, normalizeCode, RelayLink } from '../net/relay.ts';
import { PeerController, type PeerOptions, type PeerSession } from '../play/peer.ts';
import { readJson, removeKey, settings, writeJson } from '../app/store.ts';
import { TIME_CONTROLS, type Color, type TimeControl } from '../chess/game.ts';
import { gameScreen } from './game.ts';
import { hostFields, nameField } from './peer-form.ts';

const KEY = 'p2pawn.friend';
const KEEP_FOR = 3 * 60 * 60 * 1000;

export interface FriendSession {
  code: string;
  peer: PeerSession;
}

/** A friend game that was open when the app last closed. */
export function savedFriendGame(): FriendSession | null {
  const saved = readJson<FriendSession | null>(KEY, null);
  if (saved && Date.now() - saved.peer.at > KEEP_FOR) {
    removeKey(KEY);
    return null;
  }
  return saved;
}

export function forgetFriendGame(): void {
  removeKey(KEY);
}

function open(code: string, options: Pick<PeerOptions, 'name' | 'host' | 'resume'>): PeerController {
  const link = new RelayLink(code);
  const controller = new PeerController({
    link,
    title: 'Friend game',
    save: (peer) => (peer ? writeJson(KEY, { code, peer }) : removeKey(KEY)),
    ...options,
  });
  link.start();
  return controller;
}

/** The host choices from the last "Play a friend" game, for a friend invite. */
function lastHost(): { tc: TimeControl | null; color: Color } {
  const last = readJson<{ tc: TimeControl | null; side: Color | 'r' }>('p2pawn.host-setup', {
    tc: TIME_CONTROLS[3].value,
    side: 'r',
  });
  return {
    tc: last.tc,
    color: last.side === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : last.side,
  };
}

function waitingGame(controller: PeerController, heading: string): Screen {
  let started = false;
  const go = controller.onStart;
  controller.onStart = () => {
    started = true;
    go();
    replace(gameScreen(controller));
  };
  const line = h('p', { class: 'muted center', 'aria-live': 'polite' }, controller.linkState.text);
  controller.subscribe(() =>
    setText(line, controller.linkState.up ? 'Connected. Waiting for your friend' : controller.linkState.text),
  );
  function cancel(): void {
    controller.close();
    pop();
  }
  return {
    el: h(
      'div',
      { class: 'screen' },
      header('Play a friend', cancel),
      h(
        'main',
        { class: 'page' },
        h('h2', { class: 'center' }, heading),
        waitingMark(),
        line,
        h('div', { class: 'submit' }, button('Cancel', cancel, 'ghost')),
      ),
    ),
    onBack() {
      cancel();
      return true;
    },
    destroy() {
      if (!started) controller.close();
    },
  };
}

/** Hosts a game with a code a friend was invited with. */
export function hostFriendScreen(code: string): Screen {
  return waitingGame(open(code, { name: settings.name || 'Player', host: lastHost() }), 'Waiting for your friend');
}

/** Joins a game from a friend's invite. */
export function joinFriendScreen(code: string): Screen {
  return waitingGame(open(code, { name: settings.name || 'Player' }), 'Looking for the game');
}

export function resumeFriendGame(saved: FriendSession): Screen {
  if (!saved.peer.started) return friendScreen(saved);
  return gameScreen(open(saved.code, { name: saved.peer.name, resume: saved.peer }));
}

export function friendScreen(pending?: FriendSession): Screen {
  let controller: PeerController | null = null;
  let started = false;
  let tab: 'create' | 'join' = 'create';
  const body = h('div', null);

  function go(): void {
    const ready = controller as PeerController;
    started = true;
    replace(gameScreen(ready));
  }

  function connect(code: string, options: Pick<PeerOptions, 'name' | 'host' | 'resume'>): PeerController {
    const next = open(code, options);
    next.onStart = go;
    controller = next;
    return next;
  }

  function cancel(): void {
    if (controller) controller.close();
    controller = null;
    showForm();
  }

  function waiting(current: PeerController, heading: string, ...content: HTMLElement[]): void {
    const line = h('p', { class: 'muted center', 'aria-live': 'polite' }, current.linkState.text);
    current.subscribe(() => setText(line, current.linkState.up ? 'Connected. Waiting for your friend' : current.linkState.text));
    fill(body, h('h2', { class: 'center' }, heading), content, waitingMark(), line, h('div', { class: 'submit' }, button('Cancel', cancel, 'ghost')));
  }

  function showCode(current: PeerController, code: string): void {
    const invite = 'Play chess with me on P2Pawn. Open "Play a friend", choose "Join" and enter ' + code;
    waiting(
      current,
      'Send this code to your friend',
      h(
        'button',
        {
          type: 'button',
          class: 'code code-tap',
          onclick: () => {
            copyText(code);
            toast('Code copied');
          },
        },
        h('span', null, code),
        h('small', null, 'Tap to copy'),
      ),
      h(
        'div',
        { class: 'row center' },
        button(
          'Copy',
          () => {
            copyText(code);
            toast('Code copied');
          },
          'secondary',
          'copy',
        ),
        button('Share', () => shareText(invite), 'secondary', 'share'),
      ),
    );
  }

  function createView(): HTMLElement {
    const name = nameField();
    const host = hostFields();
    return h(
      'div',
      null,
      name.el,
      host.el,
      h(
        'div',
        { class: 'submit' },
        button(
          'Create code',
          () => {
            const code = newRoomCode();
            showCode(connect(code, { name: name.value(), host: host.value() }), code);
          },
          'primary',
        ),
      ),
    );
  }

  function joinView(): HTMLElement {
    const name = nameField();
    const input = textInput('', 'XXXX-XXXX-XXXX', 20);
    input.className = 'code-input';
    input.setAttribute('autocapitalize', 'characters');
    return h(
      'div',
      null,
      name.el,
      field('Code from your friend', input),
      h(
        'div',
        { class: 'submit' },
        button(
          'Join game',
          () => {
            const code = normalizeCode(input.value);
            if (!code) {
              toast('A code has 12 letters and numbers');
              return;
            }
            join(connect(code, { name: name.value() }), code);
          },
          'primary',
        ),
      ),
    );
  }

  function join(current: PeerController, code: string): void {
    waiting(current, 'Looking for the game', h('p', { class: 'code' }, code));
  }

  function showForm(): void {
    fill(
      body,
      chips<'create' | 'join'>(
        [
          { label: 'Create a game', value: 'create' },
          { label: 'Join', value: 'join' },
        ],
        tab,
        (value) => {
          tab = value;
          showForm();
        },
      ),
      tab === 'create' ? createView() : joinView(),
    );
  }

  if (pending) {
    const current = connect(pending.code, { name: pending.peer.name, resume: pending.peer });
    if (pending.peer.hosting) showCode(current, pending.code);
    else join(current, pending.code);
  } else showForm();

  return {
    el: h('div', { class: 'screen' }, header('Play a friend', pop), h('main', { class: 'page' }, body)),
    onBack() {
      if (!controller) return false;
      cancel();
      return true;
    },
    destroy() {
      if (!started && controller) controller.close();
    },
  };
}
