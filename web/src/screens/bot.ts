// Setting up a game against a computer opponent.
import { h } from '../ui/dom.ts';
import { button, chips, confirmDialog, field, header, section, textInput } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { readJson, writeJson } from '../app/store.ts';
import { TIME_CONTROLS, type Color, type TimeControl } from '../chess/game.ts';
import { BOT_PERSONAS, BotController, savedBotGame, type BotId, type Persona } from '../play/bot.ts';
import { gameScreen } from './game.ts';

const KEY = 'p2pawn.bot-setup';

interface BotPrefs {
  bot: BotId;
  name: string;
  me: Color | 'random';
  tc: TimeControl | null;
}

export function botScreen(): Screen {
  const last = readJson<BotPrefs>(KEY, { bot: 'levi', name: '', me: 'w', tc: TIME_CONTROLS[3].value });
  let chosen: BotId = last.bot;
  let color: Color | 'random' = last.me;
  let tc: TimeControl | null = last.tc;
  const name = textInput(last.name, 'You');

  const cards: HTMLElement[] = [];
  function botCard(persona: Persona): HTMLElement {
    const card = h(
      'button',
      {
        type: 'button',
        class: 'bot-option' + (persona.id === chosen ? ' on' : '') + (persona.evil ? ' evil' : ''),
        onclick: () => {
          chosen = persona.id;
          cards.forEach((item) => item.classList.toggle('on', item === card));
        },
      },
      h('img', { src: persona.avatar, alt: '' }),
      h(
        'span',
        { class: 'bot-option-text' },
        h('strong', null, persona.name + ' (' + persona.rating + ')'),
        h('span', { class: 'bot-option-sub' }, persona.subtitle),
        h('p', null, persona.blurb),
        h('span', { class: 'bot-catch' }, '“' + persona.catchphrase + '”'),
      ),
    );
    cards.push(card);
    return card;
  }

  function start(): void {
    const me: Color = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    writeJson(KEY, { bot: chosen, name: name.value, me: color, tc });
    replace(
      gameScreen(
        new BotController({ bot: chosen, name: name.value.trim() || 'You', me, tc }),
      ),
    );
  }

  const el = h(
    'div',
    { class: 'screen' },
    header('Play bot', pop),
    h(
      'main',
      { class: 'page' },
      section('Choose your opponent', BOT_PERSONAS.map(botCard)),
      field('Your name', name),
      section(
        'Play as',
        chips<Color | 'random'>(
          [
            { label: 'White', value: 'w' },
            { label: 'Black', value: 'b' },
            { label: 'Random', value: 'random' },
          ],
          color,
          (value) => (color = value),
        ),
      ),
      section('Time', chips(TIME_CONTROLS, tc, (value) => (tc = value))),
      h(
        'div',
        { class: 'submit' },
        button(
          'Start game',
          () => {
            if (!savedBotGame()) start();
            else
              confirmDialog('Start a new game?', 'The saved bot game will be lost.', 'Start new').then((ok) => {
                if (ok) start();
              });
          },
          'primary',
        ),
      ),
    ),
  );

  return { el };
}
