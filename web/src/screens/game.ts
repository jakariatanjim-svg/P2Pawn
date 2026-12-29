// The board screen, shared by every way of playing.
import type { PieceSymbol, Square } from 'chess.js';
import type { Controller } from '../play/controller.ts';
import { PeerController } from '../play/peer.ts';
import { VoiceChat, type VoiceState } from '../play/voice.ts';
import { callFor, chime } from '../app/notify.ts';
import { openWebViewUpdate } from '../app/platform.ts';
import { formatClock, other, resultText, type Color } from '../chess/game.ts';
import { openingOf } from '../chess/openings.ts';
import { BoardView, pieceUrl } from '../ui/board.ts';
import { fill, h, setText } from '../ui/dom.ts';
import { icon, type IconName } from '../ui/icons.ts';
import {
  button,
  chips,
  confirmDialog,
  header,
  openLayer,
  textInput,
  toast,
  toggle,
  type Layer,
} from '../ui/widgets.ts';
import { playSound } from '../ui/sound.ts';
import { calmWeather } from '../ui/weather.ts';
import { burst, clearFx, puff } from '../ui/fx.ts';
import { arrive, castle, celebrate, checkFlare, clash, rise, sweat } from '../ui/celebrate.ts';
import { boardFxOn, syncAmbience } from '../app/effects.ts';
import { setPerformanceMode } from '../app/perf.ts';
import { calmAmbience } from '../ui/ambience.ts';
import { currentSeason } from '../app/season.ts';
import { home, pop, type Screen } from '../app/router.ts';
import { saveSettings, settings, type TableMode } from '../app/store.ts';
import { avatarUrl, bannerCss } from '../app/avatars.ts';
import { copyText, keepScreenOn } from '../app/platform.ts';
import { saveMatch } from '../app/history.ts';
import { askToBeFriend, friendStateOf } from '../app/friend-request.ts';

const VALUES: { [type: string]: number } = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER = 'pnbrq';

interface PlayerBar {
  el: HTMLElement;
  avatar: HTMLElement;
  name: HTMLElement;
  taken: HTMLElement;
  clock: HTMLElement;
  key: string;
}

function playerBar(): PlayerBar {
  const name = h('span', { class: 'name' });
  const taken = h('span', { class: 'taken' });
  const clock = h('span', { class: 'clock' });
  const avatar = h('span', { class: 'avatar' }, icon('user', 20));
  const el = h('div', { class: 'player' }, avatar, h('div', { class: 'who' }, name, taken), clock);
  return { el, avatar, name, taken, clock, key: '' };
}

export function gameScreen(ctl: Controller): Screen {
  playSound('start');
  let flipped = false;
  /** A move prepared while the opponent thinks; cleared as soon as it is played. */
  let premove: { from: Square; to: Square } | null = null;
  let lastPly = ctl.game.ply();
  let entered = false;
  let hadResult = !!ctl.game.result;
  let noticeKey = '';
  let actionsKey = '';
  let lowWarned = '';
  let resultLayer: Layer | null = null;
  let movesList: HTMLElement | null = null;
  let timer = 0;
  let unsubscribe: () => void = () => {};
  const peer = ctl instanceof PeerController ? ctl : null;
  const chatLines: Array<{ mine: boolean; text: string }> = [];
  let unreadChat = 0;
  let chatList: HTMLElement | null = null;
  let voiceState: VoiceState = 'off';
  let voice: VoiceChat | null = null;
  if (peer) {
    peer.onChat = (text) => {
      chatLines.push({ mine: false, text });
      if (chatLines.length > 200) chatLines.shift();
      if (chatList) {
        paintChat();
        chime();
      } else {
        unreadChat++;
        callFor('New chat: ' + text, 'Open chat', showChat);
      }
      renderActions();
    };
    voice = new VoiceChat({
      send: (data, options) => peer.sendVoiceSignal(data, options),
      isHost: peer.isHost(),
      onState: (state) => {
        voiceState = state;
        if (state === 'denied') toast('Microphone permission denied');
        if (state === 'failed')
          toast('Voice could not connect. Tap Voice again — it needs both phones online for the call.');
        if (state === 'unsupported') {
          // Not a phone that cannot do it — a WebView that has never been
          // updated. The store page is the way out, and the button goes there.
          void confirmDialog(
            'Voice needs a newer WebView',
            'This phone\'s Android System WebView is too old for voice chat. Updating it in the Play Store turns voice on, and helps the rest of the app.',
            'Update',
          ).then((go) => {
            if (go) openWebViewUpdate();
          });
        }
        renderActions();
      },
    });
    peer.onVoiceSignal = (data) => {
      if (voice) void voice.handleSignal(data);
    };
    const started = peer.onStart;
    peer.onStart = () => {
      started();
      if (voice && voiceState === 'off') void voice.start(false);
    };
  }

  const board = new BoardView({
    canPick: (square) => {
      const color = ctl.game.pieceColor(square);
      return !!color && ctl.canMove(color);
    },
    targets: (square) => ctl.game.targets(square),
    move: (from, to, promotion) => ctl.move(from, to, promotion),
    canPrePick: (square) => {
      const mine = ctl.me;
      if (!mine || ctl.game.result) return false;
      if (ctl.game.turn() === mine) return false;
      return ctl.game.pieceColor(square) === mine;
    },
    preTargets: (square) => ctl.game.premoveTargets(square),
    premove: (from, to) => {
      premove = { from, to };
      render();
    },
    clearPremove: () => {
      premove = null;
      render();
    },
  });

  const top = playerBar();
  const bottom = playerBar();
  const title = h('span', null, ctl.title);
  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  // The opening the moves so far follow. It changes as soon as a move leaves the line.
  const openingName = h('span', { class: 'opening-name' });
  const opening = h('div', { class: 'opening-chip' }, h('span', { class: 'opening-label' }, 'Opening'), openingName);
  const notice = h('div', { class: 'notice' });
  const actions = h('div', { class: 'actions' });
  const main = h('div', { class: 'game-main' }, top.el, board.el, bottom.el);
  const side = h('div', { class: 'game-side' }, status, opening, notice, actions);
  const sideways = window.matchMedia('screen and (orientation: landscape) and (max-height: 540px)');
  const head = header('', () => leave());
  fill(head.querySelector('h1') as Element, title);
  const el = h(
    'div',
    { class: 'screen game' },
    head,
    h('div', { class: 'game-body' }, main, side),
  );

  /** The side at the bottom, kept on the last side once the game has ended. */
  let lastBottom: Color = 'w';

  function bottomColor(): Color {
    if (ctl.me === null && settings.table === 'flip') {
      // A table that turns with the player still does not turn on the last
      // move: the mate belongs to the side that played it, right side up.
      if (!ctl.game.result) lastBottom = ctl.game.turn();
      return flipped ? other(lastBottom) : lastBottom;
    }
    const color: Color = ctl.me || 'w';
    return flipped ? other(color) : color;
  }

  function captured(): { w: PieceSymbol[]; b: PieceSymbol[]; lead: number } {
    const taken = { w: [] as PieceSymbol[], b: [] as PieceSymbol[], lead: 0 };
    ctl.game.moves().forEach((move) => {
      if (move.captured) taken[move.color].push(move.captured);
    });
    ctl.game.board().forEach((row) =>
      row.forEach((piece) => {
        if (piece) taken.lead += piece.color === 'w' ? VALUES[piece.type] : -VALUES[piece.type];
      }),
    );
    return taken;
  }

  /** Each bar wears that side's picture and banner when they sent one; otherwise the plain icon and card. */
  function paintBarAvatar(bar: PlayerBar, color: Color): void {
    const mine = ctl.me === null || ctl.me === color;
    const player = mine ? null : ctl.player(color);
    const banner = mine ? settings.banner : (player && player.banner) || '';
    if (bar.el.dataset.banner !== banner) {
      bar.el.dataset.banner = banner;
      const css = bannerCss(banner);
      bar.el.style.background = css;
      bar.el.classList.toggle('bannered', !!css);
    }
    const url = mine
      ? avatarUrl(settings.avatar)
      : (player && player.avatarUrl) || avatarUrl((player && player.avatar) || '');
    if (bar.avatar.dataset.pic === url) return;
    bar.avatar.dataset.pic = url;
    fill(bar.avatar, url ? h('img', { src: url, alt: '' }) : icon('user', 20));
  }

  function renderPlayer(bar: PlayerBar, color: Color, taken: ReturnType<typeof captured>): void {
    const player = ctl.player(color);
    // The glasses are a class on the avatar, and this line rewrites that class
    // on every tick — so carry the smirk across the redraw instead of losing it.
    const pleased = bar.avatar.classList.contains('pleased');
    bar.avatar.className = 'avatar ' + color + (pleased ? ' pleased' : ''); // the circle shows which side they play
    paintBarAvatar(bar, color);
    setText(bar.name, player.rating ? player.name + ' (' + player.rating + ')' : player.name);
    const lead = color === 'w' ? taken.lead : -taken.lead;
    const list = taken[color].slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    const key = color + list.join('') + lead;
    if (key !== bar.key) {
      bar.key = key;
      fill(
        bar.taken,
        list.map((type) => h('img', { src: pieceUrl(other(color), type), alt: '' })),
        lead > 0 ? h('span', null, '+' + lead) : null,
      );
    }
  }

  function renderClocks(): void {
    const bottomSide = bottomColor();
    [top, bottom].forEach((bar) => {
      const color = bar === bottom ? bottomSide : other(bottomSide);
      if (!ctl.game.tc) {
        bar.clock.style.display = 'none';
        return;
      }
      const left = ctl.game.timeLeft(color);
      const running = ctl.game.runningColor() === color;
      const low = left < Math.min(20000, ctl.game.tc.base * 100);
      bar.clock.style.display = '';
      setText(bar.clock, formatClock(left));
      const name = 'clock' + (running ? ' running' : '') + (low && running ? ' low' : '');
      if (bar.clock.className !== name) bar.clock.className = name;
      const mine = ctl.me === null || ctl.me === color;
      if (running && mine && left < 10000 && left > 0 && lowWarned !== color) {
        lowWarned = color;
        playSound('low');
      }
    });
  }

  /** Between two phones this asks the opponent; on a shared phone it asks the
   *  table. Either way, one move comes back and never two. */
  function takeBack(): void {
    playSound('undo');
    premove = null;
    if (ctl.requestUndo) ctl.requestUndo();
    else ctl.undo();
  }

  /** Plays a queued move the moment the turn is ours — if it is still legal. */
  function playPremove(): void {
    const queued = premove;
    const mine = ctl.me;
    if (!queued || !mine || ctl.game.result || ctl.game.turn() !== mine) return;
    // Not ready yet: the prepared move waits rather than being thrown away.
    if (!ctl.canMove(mine)) return;
    premove = null;
    const legal = ctl.game.targets(queued.from).filter((target) => target.to === queued.to)[0];
    if (!legal) return; // the opponent's move broke it: it simply goes away
    ctl.move(queued.from, queued.to, legal.promotion ? 'q' : undefined);
  }

  /** The player who has just given check bobs once, pleased with himself. */
  function cheer(color: Color): void {
    if (!boardFxOn()) return;
    const bar = color === bottomColor() ? bottom : top;
    bar.avatar.classList.remove('pleased');
    // Reading a layout value restarts the animation if it is already running.
    void bar.avatar.offsetWidth;
    bar.avatar.classList.add('pleased');
    window.setTimeout(() => bar.avatar.classList.remove('pleased'), 1000);
  }

  /** What the piece on a square is, if there is one. */
  function pieceAt(square: Square): { type: string } | null {
    const rows = ctl.game.board();
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    const row = rows[7 - rank];
    return row ? (row[file] as { type: string } | null) : null;
  }

  /** A knight checks round the corner, a pawn from next door, a slider in a
   *  straight line — and each gets the thread that matches. */
  function checkShape(from: Square, to: Square): 'straight' | 'knight' | 'close' {
    const piece = pieceAt(to);
    if (piece && piece.type === 'n') return 'knight';
    const gapX = Math.abs(from.charCodeAt(0) - to.charCodeAt(0));
    const gapY = Math.abs(Number(from[1]) - Number(to[1]));
    return Math.max(gapX, gapY) <= 1 ? 'close' : 'straight';
  }

  function actionButton(label: string, name: IconName, run: () => void, disabled = false): HTMLElement {
    return h(
      'button',
      { type: 'button', class: 'action', onclick: run, disabled },
      icon(name, 26),
      h('span', null, label),
    );
  }

  /** Copy the position on screen as FEN, to paste into an engine or a site. */
  function copyFen(): void {
    copyText(ctl.game.fen());
    toast('FEN copied');
  }

  /** Whether the other player can be asked to be a friend during this game. */
  function friendStatus(): 'open' | 'requested' | 'friend' | 'none' {
    const key = ctl.friendKey ? ctl.friendKey() : '';
    return key ? friendStateOf(key) : 'none';
  }

  function addFriend(): void {
    const key = ctl.friendKey ? ctl.friendKey() : '';
    if (!key) return;
    const foe = ctl.player(ctl.me === 'w' ? 'b' : 'w').name;
    askToBeFriend(foe, key).then((text) => {
      toast(text);
      actionsKey = '';
      renderActions();
    });
    actionsKey = '';
    renderActions();
  }

  function renderActions(): void {
    if (ctl.replay) {
      // A replayed game has no moves to make: only stepping through it.
      const nav = ctl as Controller & { total(): number; at(): number; goTo(n: number): void; step(n: number): void };
      const key = 'replay' + nav.at() + nav.total();
      if (key === actionsKey) return;
      actionsKey = key;
      const first = nav.at() === 0;
      const last = nav.at() >= nav.total();
      fill(
        actions,
        actionButton('Start', 'first', () => nav.goTo(0), first),
        actionButton('Back', 'back', () => nav.step(-1), first),
        actionButton('Next', 'next', () => nav.step(1), last),
        actionButton('End', 'last', () => nav.goTo(nav.total()), last),
        actionButton('Moves', 'list', showMoves),
      );
      return;
    }
    const over = !!ctl.game.result;
    // Rebuild only on change, so a tap is never lost to a redraw.
    const key =
      over + ctl.resignLabel() + unreadChat + voiceState + ctl.canUndo() + (peer ? '' : 's') + 'p' + settings.performance + 'f' + friendStatus();
    if (key === actionsKey) return;
    actionsKey = key;
    fill(
      actions,
      over
        ? [
            ctl.canRematch ? actionButton('Rematch', 'rematch', () => ctl.rematch()) : null,
            actionButton('Home', 'home', () => leave(true)),
          ]
        : [
            actionButton(ctl.resignLabel(), 'flag', () => ctl.resign()),
            actionButton('Draw', 'handshake', () => ctl.draw()),
            friendStatus() === 'open' ? actionButton('Add friend', 'userplus', addFriend) : null,
            // Between two phones the row is already full, and the asking belongs
            // beside the moves (see Moves › Take back); on a shared phone it
            // earns its own button.
            !peer && ctl.canUndo() ? actionButton('Undo', 'undo', takeBack) : null,
            // A game that starts to lag is fixed here, without leaving it.
            actionButton(settings.performance ? 'Effects' : 'Fast', 'bolt', () => {
              setPerformanceMode(!settings.performance);
              actionsKey = '';
              renderActions();
            }),
          ],
      peer ? microphoneButton() : null,
      peer ? actionButton(unreadChat ? 'Chat (' + unreadChat + ')' : 'Chat', 'message', showChat) : null,
      actionButton('Moves', 'list', showMoves),
      actionButton('Settings', 'settings', showSettings),
    );
  }

  function renderNotice(): void {
    const current = ctl.notice();
    // Once the game is over, the notice keeps the result line after the sheet is closed.
    const result = ctl.game.result;
    const summary = !current && result ? resultLine(resultText(result, ctl.me)) : '';
    const key = current ? current.text + current.actions.map((action) => action.label).join() : summary;
    if (key === noticeKey) return;
    noticeKey = key;
    fill(
      notice,
      current
        ? [
            h('span', null, current.text),
            h(
              'div',
              { class: 'row' },
              current.actions.map((action) => button(action.label, action.run, action.primary ? 'primary' : 'ghost')),
            ),
          ]
        : summary
          ? [h('span', null, summary)]
          : null,
    );
    notice.className = 'notice' + (current || summary ? ' on' : '');
    // Don't let the result sheet hide an offer, such as a rematch.
    if (current && resultLayer) {
      resultLayer.close();
      resultLayer = null;
    }
  }

  /** One finished game, kept on the phone so it can be looked over or sent on. */
  function saveFinished(game: Controller['game']): void {
    const result = game.result;
    if (!result || game.ply() < 1) return;
    const score = result.winner === 'w' ? '1-0' : result.winner === 'b' ? '0-1' : '1/2-1/2';
    const why = result.reason.replace(/-/g, ' ');
    saveMatch({
      mode: ctl.title,
      white: ctl.player('w').name,
      black: ctl.player('b').name,
      result: score,
      detail: why.charAt(0).toUpperCase() + why.slice(1),
      plies: game.ply(),
      mine: ctl.me,
      kind: ctl.kind || 'other',
      peerPub: ctl.friendKey ? ctl.friendKey() || undefined : undefined,
      moves: game.moves().map((move) => ({
        san: move.san,
        color: move.color,
        uci: move.from + move.to + (move.promotion || ''),
      })),
      pgn: game.pgn(
        ctl.player('w').name,
        ctl.player('b').name,
        ctl.pgnTags ? ctl.pgnTags() : {},
        ctl.pgnNotes ? ctl.pgnNotes() : {},
      ),
    });
  }

  function resultLine(text: { title: string; detail: string }): string {
    return text.detail ? text.title + ' \u00b7 ' + text.detail : text.title;
  }

  /** Short lines to close a game on, one for each season, so the same board
   *  ends on a different evening every time. */
  function closingLine(): string {
    const lines: { [key: string]: string[] } = {
      summer: ['The room goes quiet, the fans keep turning.', 'Krishnachura on the sill, and nothing left to prove.'],
      monsoon: ['Rain on the window, and one game fewer to play.', 'The board dries while the sky does not.'],
      autumn: ['Shiuli on the table; the pieces have stopped arguing.', 'A clean sky, a finished game.'],
      'late-autumn': ['The paddy leans; the game is settled.', 'Gold light, and the last move already played.'],
      winter: ['The window frosts over; the board goes still.', 'Cold outside, and nothing left to answer.'],
      spring: ['The birds come back to a finished game.', 'New leaves on the sill, and the board at rest.'],
    };
    const pool = lines[currentSeason().id] || ['A game played to its end.'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function showResult(): void {
    const result = ctl.game.result;
    if (!result) return;
    const text = resultText(result, ctl.me);
    // Name the winner on a shared phone, unless they never typed a name.
    const name = ctl.me === null && result.winner ? ctl.player(result.winner).name : '';
    const winner = name && name !== 'White' && name !== 'Black' ? name + ' wins the game' : '';
    const score = result.winner === 'w' ? '1–0' : result.winner === 'b' ? '0–1' : '½–½';
    const moves = ctl.game.moves();
    const captures = moves.filter((move) => move.captured).length;
    // Never the same card twice: one of three arrangements, one of five
    // grounds, and a closing line drawn for the season.
    const variant = Math.floor(Math.random() * 3);
    const ground = 'g' + Math.floor(Math.random() * 5);

    const kicker = h('span', { class: 'result-kicker' }, text.detail || ctl.title);
    const title = h('h2', { class: 'result-title' }, text.title);
    const big = h('span', { class: 'result-big' }, score);
    const quote = h('p', { class: 'result-quote' }, closingLine());
    const line = h('p', { class: 'result-line' }, [winner, text.detail].filter(Boolean).join(' · '));
    const stats = h(
      'p',
      { class: 'result-stats' },
      Math.ceil(moves.length / 2) + ' moves · ' + captures + ' taken · ' + ctl.title,
    );

    // Three arrangements: the title leads, the score leads, or the evening does.
    const order =
      variant === 1 ? [big, kicker, title, line, quote, stats] : variant === 2 ? [quote, kicker, title, big, line, stats] : [kicker, title, big, line, quote, stats];
    const inner = h('div', { class: 'result-inner' }, order);

    const card = h(
      'div',
      { class: 'result-card ' + ground + ' v' + variant },
      h('span', { class: 'result-ground' }),
      inner,
      h(
        'div',
        { class: 'result-actions' },
        ctl.canRematch
          ? button(
              'Rematch',
              () => {
                if (resultLayer) resultLayer.close();
                ctl.rematch();
              },
              'primary',
            )
          : null,
        button('Home', () => leave(true), 'secondary'),
        button('Moves', () => showMoves(), 'ghost'),
        button('Close', () => resultLayer && resultLayer.close(), 'ghost'),
      ),
    );

    resultLayer = openLayer('sheet', [card]);
  }

  function movesTable(): HTMLElement {
    const moves = ctl.game.moves();
    if (!moves.length) return h('p', { class: 'muted' }, 'No moves yet');
    const rows: HTMLElement[] = [];
    let row: HTMLElement | null = null;
    moves.forEach((move, index) => {
      if (move.color === 'w' || !row) {
        row = h('tr', null, h('th', null, Math.floor(index / 2) + 1 + '.'));
        if (move.color === 'b') row.appendChild(h('td', null, '…'));
        rows.push(row);
      }
      row.appendChild(h('td', null, move.san));
    });
    return h('table', { class: 'scoresheet' }, h('tbody', null, rows));
  }

  /** Whether the microphone is open and left open by a tap. */
  function handsFree(): boolean {
    return voiceState === 'on';
  }

  /**
   * The microphone. A tap opens the line, and the next tap closes it.
   */
  function microphoneButton(): HTMLElement {
    return actionButton(
      handsFree()
        ? 'Mute'
        : voiceState === 'muted'
          ? 'Unmute'
          : voiceState === 'connecting'
            ? 'Voice…'
            : 'Voice',
      voiceState === 'muted' ? 'micoff' : 'mic',
      tapVoice,
      voiceState === 'connecting',
    );
  }

  function tapVoice(): void {
    if (!voice) return;
    if (voiceState === 'on' || voiceState === 'muted') {
      voice.setMuted(handsFree());
      return;
    }
    if (voiceState === 'connecting') return;
    voice.restart();
  }

  function paintChat(): void {
    if (!chatList) return;
    fill(
      chatList,
      chatLines.length
        ? chatLines.map((line) => h('div', { class: 'chat-line' + (line.mine ? ' mine' : '') }, line.text))
        : [h('p', { class: 'muted' }, 'No messages yet')],
    );
    chatList.scrollTop = chatList.scrollHeight;
  }

  function showChat(): void {
    if (!peer) return;
    unreadChat = 0;
    renderActions();
    const input = textInput('', 'Message', 500);
    const list = h('div', { class: 'chat-list' });
    chatList = list;
    paintChat();
    const send = () => {
      const text = input.value.trim().slice(0, 500);
      if (!text) return;
      input.value = '';
      chatLines.push({ mine: true, text });
      peer.sendChat(text);
      paintChat();
      input.focus();
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        send();
      }
    });
    openLayer(
      'sheet',
      [
        h('h2', null, 'Chat'),
        list,
        h('div', { class: 'chat-row' }, input, button('Send', send, 'primary', 'send')),
      ],
      () => {
        chatList = null;
      },
    );
    input.focus();
  }

  function showMoves(): void {
    const list = h('div', { class: 'moves' }, movesTable());
    movesList = list;
    const layer = openLayer(
      'sheet',
      [
        h('h2', null, 'Moves'),
        list,
        h(
          'div',
          { class: 'row end' },
          ctl.canUndo() ? button('Take back', takeBack, 'ghost', 'undo') : null,
          button('Copy FEN', copyFen, 'ghost', 'copy'),
          button(
            'Copy PGN',
            () => {
              copyText(
                ctl.game.pgn(
                  ctl.player('w').name,
                  ctl.player('b').name,
                  ctl.pgnTags ? ctl.pgnTags() : {},
                  ctl.pgnNotes ? ctl.pgnNotes() : {},
                ),
              );
              toast('PGN copied');
            },
            'ghost',
            'copy',
          ),
          button('Close', () => layer.close(), 'secondary'),
        ),
      ],
      () => {
        movesList = null;
      },
    );
    list.scrollTop = list.scrollHeight;
  }

  function showSettings(): void {
    const layer = openLayer('sheet', [
      h('h2', null, 'Game settings'),
      toggle('Sounds', settings.sounds, (value) => {
        saveSettings({ sounds: value });
        syncAmbience();
      }),
      toggle('Show possible moves', settings.legalMoves, (value) => {
        saveSettings({ legalMoves: value });
        render();
      }),
      ctl.me === null
        ? h(
            'div',
            { class: 'field' },
            h('span', null, 'Shared board'),
            chips<TableMode>(
              [
                { label: 'Face to face', value: 'face' },
                { label: 'Turn each move', value: 'flip' },
                { label: 'Fixed', value: 'fixed' },
              ],
              settings.table,
              (value) => {
                saveSettings({ table: value });
                flipped = false;
                render();
              },
            ),
          )
        : null,
      h(
        'div',
        { class: 'row end' },
        button('Leave game', () => {
          layer.close();
          leave();
        }, 'ghost'),
        button('Flip board', () => {
          flipped = !flipped;
          layer.close();
          render();
        }),
        button('Done', () => layer.close(), 'primary'),
      ),
    ]);
  }

  /** Held sideways, the player bars sit beside the board instead of around it. */
  function placeBars(): void {
    const home = sideways.matches ? side : main;
    if (top.el.parentNode === home) return;
    home.insertBefore(top.el, sideways.matches ? status : board.el);
    home.appendChild(bottom.el);
  }

  function layout(): void {
    placeBars();
    const width = main.clientWidth - 16;
    const bars = sideways.matches ? 0 : top.el.offsetHeight + bottom.el.offsetHeight + 20;
    const height = main.clientHeight - bars - 16;
    if (width <= 0) return;
    const size = Math.max(184, Math.min(width, height));
    board.setSize(size);
    // The player bars line up with the board's frame.
    const bar = sideways.matches ? '' : Math.min(main.clientWidth - 6, Math.max(300, size + 10)) + 'px';
    top.el.style.width = bar;
    bottom.el.style.width = bar;
  }

  function render(): void {
    playPremove();
    const game = ctl.game;
    const ply = game.ply();
    const down = bottomColor();
    const face = ctl.me === null && settings.table === 'face';
    const last = game.lastMove();
    board.render({
      rows: game.board(),
      ply,
      orientation: down,
      lastMove: last,
      check: game.checkSquare(),
      turned: face ? other(down) : null,
      showTargets: settings.legalMoves,
      premove,
    });
    // A new game opens with the pieces settling in; a rematch plays it again.
    if (!entered) {
      entered = true;
      board.enter();
    } else if (ply === 0 && lastPly !== 0) {
      board.enter();
    }
    const taken = captured();
    renderPlayer(top, other(down), taken);
    renderPlayer(bottom, down, taken);
    top.el.className = 'player' + (face ? ' turned' : '');
    renderClocks();
    setText(title, ctl.title);
    setText(status, ctl.status());
    const named = openingOf(game.moves().map((move) => move.san));
    setText(openingName, named ? named.name : '');
    opening.style.display = named ? '' : 'none';
    renderNotice();
    renderActions();
    if (movesList) fill(movesList, movesTable());

    if (ply === lastPly + 1 && last) {
      const check = game.checkSquare();
      const castledNow = !!last.flags && (last.flags.indexOf('k') >= 0 || last.flags.indexOf('q') >= 0);
      playSound(
        check
          ? 'check'
          : castledNow
            ? 'castle'
            : last.promotion
              ? 'promote'
              : last.captured
                ? 'capture'
                : 'move',
        last.piece,
      );
      // A move from the other phone gets a cool ring, so the eye finds it.
      if (boardFxOn() && peer && last.color !== ctl.me) {
        setTimeout(() => {
          const at = board.centerOf(last.to);
          arrive(at);
        }, 150);
      }
      // A quiet puff of the season's dust where a piece lands.
      if (boardFxOn() && !last.captured) {
        setTimeout(() => {
          const at = board.centerOf(last.to);
          puff(at.x, at.y, currentSeason().palette.dark, 16);
        }, 150);
      }
      // After the piece has slid into place.
      const castled = !!last.flags && (last.flags.indexOf('k') >= 0 || last.flags.indexOf('q') >= 0);
      if (boardFxOn() && (check || last.captured || last.promotion || castled)) {
        setTimeout(() => {
          // The square the move came from, so the blow has a direction.
          const from = board.centerOf(last.from);
          if (last.captured) {
            const at = board.centerOf(last.to);
            burst(currentSeason().id, at.x, at.y, 0.55);
            // The blow carries through the square, and the board takes it.
            // A queen landing hits harder than a pawn: weight from the piece taken.
            clash(from, at, currentSeason().palette.dark, 0.6 + VALUES[last.captured] / 4);
            board.el.classList.remove('hit');
            void board.el.offsetWidth;
            board.el.classList.add('hit');
            window.setTimeout(() => board.el.classList.remove('hit'), 300);
          }
          if (castled) {
            // King and rook cross the back rank; two arcs, one quiet sweep.
            const rank = last.color === 'w' ? '1' : '8';
            const kingside = last.flags.indexOf('k') >= 0;
            castle(
              board.centerOf(last.from),
              board.centerOf(last.to),
              board.centerOf(((kingside ? 'h' : 'a') + rank) as Square),
              board.centerOf(((kingside ? 'f' : 'd') + rank) as Square),
            );
          }
          if (last.promotion) rise(board.centerOf(last.to));
          if (check) {
            const king = board.centerOf(check);
            // The thread that links the checking piece to the king says why.
            checkFlare(from, king, checkShape(last.from, last.to));
            // The king breaks into a sweat, and the piece that gave check puts
            // on a pair of glasses for a moment.
            sweat(king.x, king.y);
            board.spectacles(last.to);
            cheer(other(game.turn()));
          }
        }, 150);
      }
    }
    lastPly = ply;
    const over = !!game.result;
    if (over && !hadResult && !ctl.replay) {
      playSound(
        game.result && game.result.winner
          ? ctl.me === null || ctl.me === game.result.winner
            ? 'win'
            : 'lose'
          : 'end',
      );
      // The game is over, so it goes into history with its moves and its PGN.
      if (!ctl.replay) saveFinished(game);
      showResult();
      // Checkmate: the losing king tips over.
      if (game.result && game.result.reason === 'checkmate' && game.result.winner) {
        board.tipOver(other(game.result.winner));
        board.finale(currentSeason().id);
      }
      // No party for the player who just lost.
      const winner = game.result && game.result.winner;
      if (boardFxOn() && winner && (ctl.me === null || ctl.me === winner)) {
        // The light comes out of the square where it ended, not the middle of
        // the screen, so the win belongs to the board.
        const fallen = game.checkSquare();
        celebrate(currentSeason().id, fallen ? board.centerOf(fallen) : undefined);
      }
    }
    if (!over) {
      if (hadResult) clearFx(); // a rematch ends the party
      if (resultLayer) resultLayer.close();
      resultLayer = null;
      if (ply === 0) lowWarned = '';
    }
    hadResult = over;
    keepScreenOn(!over);
    layout();
  }

  function leave(confirmed = false): void {
    const warning = confirmed ? null : ctl.leaveWarning();
    if (!warning) {
      if (confirmed) home();
      else pop();
      return;
    }
    confirmDialog('Leave the game?', warning, 'Leave', true).then((ok) => {
      if (ok) pop();
    });
  }

  const onVisibility = () => ctl.visibility(!document.hidden);
  const onResize = () => layout();

  return {
    el,
    onShow() {
      if (peer && peer.peerReady() && voice && voiceState === 'off') void voice.start(false);
      calmWeather(true);
      calmAmbience(true);
      clearFx(); // a surprise in full flight must not cross the board
      unsubscribe = ctl.subscribe(render);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('resize', onResize);
      timer = window.setInterval(() => {
        ctl.tick();
        renderClocks();
      }, 100);
      render();
      setTimeout(layout, 50);
    },
    onHide() {
      calmWeather(false);
      calmAmbience(false);
      clearFx();
      unsubscribe();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      keepScreenOn(false);
    },
    onBack() {
      leave();
      return true;
    },
    destroy() {
      if (voice) voice.stop();
      ctl.close();
    },
  };
}
