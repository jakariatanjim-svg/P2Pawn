// The record of finished games: a list you can trim in batches, and one match
// opened up — its result, its moves, and its PGN to copy or pass on.
import { fill, h } from '../ui/dom.ts';
import { button, confirmDialog, header, iconButton, toast } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { copyText, shareText } from '../app/platform.ts';
import { deleteMatches, findMatch, matchList, type SavedMatch } from '../app/history.ts';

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
  const body = h(
    'div',
    null,
    h(
      'section',
      { class: 'section' },
      h('h2', null, score(match)),
      h('p', { class: 'muted' }, match.detail + ' · ' + match.mode + ' · ' + when(match.at)),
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

export function historyScreen(): Screen {
  let picking = false;
  const chosen: string[] = [];
  const listBox = h('div', { class: 'matches' });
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

  function render(): void {
    const matches = matchList();
    pickButton.classList.toggle('on', picking);
    fill(
      listBox,
      matches.length
        ? matches.map((match) => {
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
          })
        : [
            h(
              'p',
              { class: 'muted' },
              'No finished games yet. Play one through — to the end, or by resigning — and it will be kept here with its PGN.',
            ),
          ],
    );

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

  const body = h(
    'div',
    null,
    h('section', { class: 'section' }, h('p', { class: 'muted' }, 'Every game that reached an end, newest first. Tap one for its moves and PGN; tap Select to clear several.'), listBox),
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
