// The record of finished games: a list you can trim in batches, and one match
// opened up — its result, its moves, and its PGN to copy or pass on.
import { fill, h } from '../ui/dom.ts';
import { button, confirmDialog, header, iconButton, toast } from '../ui/widgets.ts';
import { pop, push, replace, type Screen } from '../app/router.ts';
import { copyText, shareText } from '../app/platform.ts';
import { deleteMatches, findMatch, matchList, type SavedMatch } from '../app/history.ts';
import { gameScreen } from './game.ts';
import { ReplayController } from '../play/replay.ts';
import { chips } from '../ui/widgets.ts';
import { openingOf } from '../chess/openings.ts';
import { askToBeFriend, friendStateOf } from '../app/friend-request.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function when(at: number): string {
  const date = new Date(at);
  const time =
    ('0' + date.getHours()).slice(-2) + ':' + ('0' + date.getMinutes()).slice(-2);
  return date.getDate() + ' ' + MONTHS[date.getMonth()] + ' ' + date.getFullYear() + ' · ' + time;
}

/** The result, said plainly from the white side of the board. */
function score(match: SavedMatch): string {
  if (match.result === '1-0') return match.white + ' won';
  if (match.result === '0-1') return match.black + ' won';
  return 'Draw';
}

function movesTable(match: SavedMatch): HTMLElement {
  if (!match.moves.length) return h('p', { class: 'muted' }, 'No moves were played.');
  const rows: HTMLElement[] = [];
  let row: HTMLElement | null = null;
  match.moves.forEach((move, index) => {
    if (move.color === 'w' || !row) {
      row = h('tr', null, h('th', null, Math.floor(index / 2) + 1 + '.'));
      if (move.color === 'b') row.appendChild(h('td', null, '…'));
      rows.push(row);
    }
    row.appendChild(h('td', null, move.san));
  });
  return h('table', { class: 'scoresheet' }, h('tbody', null, rows));
}

/** Offers to add the other player as a friend, from the saved match. */
function friendRow(match: SavedMatch): HTMLElement | null {
  if (!match.peerPub || !match.mine) return null;
  const foe = match.mine === 'w' ? match.black : match.white;
  const state = friendStateOf(match.peerPub);
  if (state === 'friend') return h('p', { class: 'muted' }, foe + ' is already your friend');
  if (state === 'requested') return h('p', { class: 'muted' }, 'Friend request sent to ' + foe);
  const pub = match.peerPub;
  return h(
    'div',
    { class: 'row' },
    button(
      'Add ' + foe + ' as a friend',
      () => {
        askToBeFriend(foe, pub).then((text) => {
          toast(text);
          replace(matchScreen(match.id));
        });
      },
      'ghost',
    ),
  );
}

export function matchScreen(id: string): Screen {
  const match = findMatch(id);
  if (!match) {
    return {
      el: h(
        'div',
        { class: 'screen' },
        header('Match', pop),
        h('main', { class: 'page' }, h('p', { class: 'muted' }, 'That match is no longer saved.')),
      ),
    };
  }

  const pgn = match.pgn;
  const opening = openingOf(match.moves.map((move) => move.san));
  const body = h(
    'div',
    null,
    h(
      'section',
      { class: 'section' },
      h('h2', null, score(match)),
      h('p', { class: 'muted' }, match.detail + ' · ' + match.mode + ' · ' + when(match.at)),
      opening ? h('p', { class: 'muted' }, 'Opening: ' + opening.name) : null,
      friendRow(match),
      h(
        'div',
        { class: 'row' },
        button(
          'Copy PGN',
          () => {
            copyText(pgn);
            toast('PGN copied');
          },
          'primary',
          'copy',
        ),
        button('Share', () => shareText(pgn), 'secondary', 'share'),
        match.moves.every((move) => move.uci)
          ? button('Replay', () => push(gameScreen(new ReplayController(match))), 'secondary', 'rematch')
          : null,
      ),
    ),
    h('section', { class: 'section' }, h('h2', null, 'Moves'), movesTable(match)),
    h(
      'section',
      { class: 'section' },
      h('h2', null, 'PGN'),
      h('pre', { class: 'pgn' }, pgn || 'No PGN for this match.'),
    ),
    h(
      'div',
      { class: 'row center' },
      button(
        'Delete this match',
        () => {
          confirmDialog('Delete this match?', 'The moves and the PGN go with it.', 'Delete', true).then((ok) => {
            if (!ok) return;
            deleteMatches([match.id]);
            toast('Match deleted');
            pop();
          });
        },
        'ghost',
      ),
    ),
  );

  return {
    el: h(
      'div',
      { class: 'screen' },
      header(match.white + ' vs ' + match.black, pop),
      h('main', { class: 'page' }, body),
    ),
  };
}

type Filter = 'all' | 'won' | 'lost' | 'draw' | 'bot' | 'friend';

const FILTERS: Array<{ label: string; value: Filter }> = [
  { label: 'All', value: 'all' },
  { label: 'Won', value: 'won' },
  { label: 'Lost', value: 'lost' },
  { label: 'Draws', value: 'draw' },
  { label: 'Bots', value: 'bot' },
  { label: 'Friends', value: 'friend' },
];

/** Did I win this one? Only known for games with two sides. */
function iWon(match: SavedMatch): boolean | null {
  if (!match.mine || match.result === '1/2-1/2') return null;
  const mineWasWhite = match.mine === 'w';
  return (match.result === '1-0') === mineWasWhite;
}

function keeps(match: SavedMatch, filter: Filter): boolean {
  if (filter === 'all') return true;
  if (filter === 'bot') return match.kind === 'bot';
  if (filter === 'friend') return match.kind === 'friend';
  const won = iWon(match);
  if (filter === 'draw') return match.result === '1/2-1/2';
  if (filter === 'won') return won === true;
  return won === false;
}

export function historyScreen(): Screen {
  let picking = false;
  let filter: Filter = 'all';
  const chosen: string[] = [];
  const listBox = h('div', { class: 'matches' });
  const sentinel = h('div', { class: 'list-sentinel' });
  const PAGE = 30;
  let currentMatches: SavedMatch[] = [];
  let shownCount = PAGE;
  let listObserver: IntersectionObserver | null = null;
  const filterBar = h('div', { class: 'filter-wrap' });
  const pickBar = h('div', { class: 'pick-bar' });
  const pickButton = iconButton('list', 'Select matches', () => {
    picking = !picking;
    chosen.length = 0;
    render();
  });

  function chosenCount(): number {
    return chosen.length;
  }

  function toggle(id: string): void {
    const at = chosen.indexOf(id);
    if (at >= 0) chosen.splice(at, 1);
    else chosen.push(id);
    render();
  }

  function matchRow(match: SavedMatch): HTMLElement {
    const picked = chosen.indexOf(match.id) >= 0;
    const tick = h('span', { class: 'tick' + (picked ? ' on' : '') });
    return h(
      'button',
      {
        type: 'button',
        class: 'match-row' + (picked ? ' picked' : ''),
        onclick: () => (picking ? toggle(match.id) : push(matchScreen(match.id))),
      },
      picking ? tick : null,
      h(
        'span',
        { class: 'match-main' },
        h('span', { class: 'match-line' }, match.white + '  ·  ' + match.black),
        h(
          'span',
          { class: 'match-meta' },
          when(match.at) + ' · ' + match.mode + ' · ' + Math.ceil(match.plies / 2) + ' moves',
        ),
      ),
      h(
        'span',
        { class: 'match-result' + (match.result === '1/2-1/2' ? ' draw' : '') },
        match.result === '1/2-1/2' ? '½–½' : match.result,
      ),
    );
  }

  /** A long list paints a page at a time; scrolling near the end paints the next page. */
  function paintRows(fresh: boolean): void {
    if (listObserver) {
      listObserver.disconnect();
      listObserver = null;
    }
    if (fresh) {
      fill(
        listBox,
        currentMatches.length
          ? currentMatches.slice(0, shownCount).map(matchRow)
          : [
              h(
                'p',
                { class: 'muted' },
                filter === 'all'
                  ? 'No finished games yet. Play one through — to the end, or by resigning — and it will be kept here with its PGN.'
                  : 'Nothing here for that filter yet.',
              ),
            ],
      );
    } else {
      currentMatches.slice(shownCount - PAGE, shownCount).forEach((match) => {
        listBox.insertBefore(matchRow(match), sentinel);
      });
    }
    if (shownCount < currentMatches.length) {
      listBox.appendChild(sentinel);
      if (typeof IntersectionObserver !== 'undefined') {
        listObserver = new IntersectionObserver((entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          shownCount += PAGE;
          paintRows(false);
        });
        listObserver.observe(sentinel);
      }
    }
  }

  function render(): void {
    fill(
      filterBar,
      chips(
        FILTERS,
        filter,
        (value: Filter) => {
          filter = value;
          chosen.length = 0;
          render();
        },
      ),
    );
    const all = matchList();
    const matches = all.filter((match) => keeps(match, filter));
    // Chosen ids that the filter has hidden must not be deleted by accident.
    const visible = matches.map((match) => match.id);
    for (let i = chosen.length - 1; i >= 0; i--) {
      if (visible.indexOf(chosen[i]) < 0) chosen.splice(i, 1);
    }
    pickButton.classList.toggle('on', picking);
    currentMatches = matches;
    shownCount = PAGE;
    paintRows(true);

    hint.textContent =
      filter === 'all'
        ? 'Every game that reached an end, newest first. Tap one for its moves and PGN; tap Select to clear several.'
        : 'Filtered: ' + (FILTERS.find((item) => item.value === filter) || FILTERS[0]).label.toLowerCase() + '. Tap a match for its moves, or Select to clear several.';
    pickBar.style.display = picking ? 'flex' : 'none';
    if (!picking) return;
    fill(
      pickBar,
      h('span', { class: 'pick-count' }, chosenCount() ? chosenCount() + ' selected' : 'Pick matches'),
      button(
        'All',
        () => {
          if (chosenCount() === matches.length) chosen.length = 0;
          else {
            chosen.length = 0;
            matches.forEach((match) => chosen.push(match.id));
          }
          render();
        },
        'ghost',
      ),
      button(
        'Delete',
        () => {
          const ids = chosen.slice();
          if (!ids.length) {
            toast('Pick the matches to delete first');
            return;
          }
          confirmDialog(
            'Delete ' + ids.length + (ids.length === 1 ? ' match?' : ' matches?'),
            'Their moves and PGNs go with them. This cannot be undone.',
            'Delete',
            true,
          ).then((ok) => {
            if (!ok) return;
            deleteMatches(ids);
            chosen.length = 0;
            picking = false;
            toast(ids.length === 1 ? 'Match deleted' : ids.length + ' matches deleted');
            render();
          });
        },
        'primary',
      ),
      button(
        'Cancel',
        () => {
          picking = false;
          chosen.length = 0;
          render();
        },
        'ghost',
      ),
    );
  }

  const hint = h('p', { class: 'muted' }, 'Every game that reached an end, newest first. Tap one for its moves and PGN; tap Select to clear several.');

  const body = h(
    'div',
    null,
    h('section', { class: 'section' }, hint, filterBar, listBox),
  );

  return {
    el: h(
      'div',
      { class: 'screen' },
      header('History', pop, pickButton),
      h('main', { class: 'page' }, body),
      pickBar,
    ),
    onShow() {
      render();
    },
  };
}
