// Play someone next to you over Wi-Fi (same network or hotspot) or Bluetooth.
import { fill, h, setText } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { button, chips, field, header, textInput, toast, waitingMark } from '../ui/widgets.ts';
import { pop, replace, type Screen } from '../app/router.ts';
import { isApp } from '../app/platform.ts';
import { NearbyLink, type Found, type NearbyKind } from '../net/nearby.ts';
import { PeerController, type PeerOptions } from '../play/peer.ts';
import { gameScreen } from './game.ts';
import { hostFields, nameField } from './peer-form.ts';

export function nearbyScreen(): Screen {
  if (!isApp) {
    return {
      el: h(
        'div',
        { class: 'screen' },
        header('Nearby', pop),
        h(
          'main',
          { class: 'page' },
          h('p', { class: 'muted' }, 'Wi-Fi and Bluetooth games need the Android app. A web browser cannot reach them.'),
        ),
      ),
    };
  }

  let kind: NearbyKind = 'wifi';
  let role: 'host' | 'join' = 'host';
  let link: NearbyLink | null = null;
  let controller: PeerController | null = null;
  let started = false;
  const body = h('div', null);

  const title = () => (kind === 'wifi' ? 'Wi-Fi game' : 'Bluetooth game');

  function stop(): void {
    if (controller) controller.close();
    else if (link) link.close();
    controller = null;
    link = null;
  }

  function play(options: PeerOptions): void {
    const next = new PeerController(options);
    next.onStart = () => {
      started = true;
      replace(gameScreen(next));
    };
    controller = next;
  }

  function cancelButton(): HTMLElement {
    return h(
      'div',
      { class: 'submit' },
      button(
        'Cancel',
        () => {
          stop();
          showForm();
        },
        'ghost',
      ),
    );
  }

  function host(name: string, setup: PeerOptions['host']): void {
    stop();
    const current = new NearbyLink(kind);
    link = current;
    const line = h('p', { class: 'code small' }, '');
    const note = h('p', { class: 'muted center' }, 'Starting…');
    current.onHosting = (info) => {
      setText(line, info);
      setText(
        note,
        kind === 'wifi'
          ? 'On the other phone choose Nearby, Wi-Fi, Join. Both phones must be on the same Wi-Fi or hotspot.'
          : 'On the other phone choose Nearby, Bluetooth, Join, then pick this phone.',
      );
    };
    current.onError = (message) => setText(note, message);
    play({ link: current, title: title(), name, host: setup });
    current.host(name);
    fill(body, h('h2', { class: 'center' }, 'Waiting for the other phone'), waitingMark(), line, note, cancelButton());
  }

  function connect(current: NearbyLink, name: string, id: string): void {
    current.onError = (message) => toast(message);
    play({ link: current, title: title(), name });
    current.join(id);
    fill(body, h('h2', { class: 'center' }, 'Connecting…'), waitingMark(), cancelButton());
  }

  function search(name: string): void {
    stop();
    const current = new NearbyLink(kind);
    link = current;
    const list = h('div', { class: 'list' });
    const note = h('p', { class: 'muted' }, kind === 'wifi' ? 'Searching…' : 'Looking at paired phones…');
    let count = 0;
    current.onFound = (found: Found) => {
      count++;
      list.appendChild(
        h(
          'button',
          { type: 'button', class: 'row-item', onclick: () => connect(current, name, found.id) },
          icon(kind === 'wifi' ? 'wifi' : 'bluetooth', 20),
          h('span', null, h('strong', null, found.name), h('span', { class: 'muted' }, found.id)),
        ),
      );
    };
    current.onScanDone = () => {
      if (count) setText(note, 'Tap a phone to play');
      else
        setText(
          note,
          kind === 'wifi'
            ? 'No game found. Check that the other phone is hosting, or type its address.'
            : 'No paired phones. Pair the two phones in Android’s Bluetooth settings first.',
        );
    };
    current.onError = (message) => setText(note, message);
    current.scan();

    let manual: HTMLElement | null = null;
    if (kind === 'wifi') {
      const address = textInput('', '192.168.0.12', 40);
      address.setAttribute('inputmode', 'decimal');
      manual = h(
        'div',
        null,
        field('Address shown on the other phone', address),
        h(
          'div',
          { class: 'submit' },
          button('Connect', () => {
            const value = address.value.trim();
            if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) connect(current, name, value);
            else toast('That address is not complete');
          }),
        ),
      );
    }
    fill(body, note, list, manual, cancelButton());
  }

  function showForm(): void {
    const name = nameField();
    const setup = role === 'host' ? hostFields() : null;
    fill(
      body,
      chips<NearbyKind>(
        [
          { label: 'Wi-Fi', value: 'wifi' },
          { label: 'Bluetooth', value: 'bluetooth' },
        ],
        kind,
        (value) => {
          kind = value;
          showForm();
        },
      ),
      chips<'host' | 'join'>(
        [
          { label: 'Host', value: 'host' },
          { label: 'Join', value: 'join' },
        ],
        role,
        (value) => {
          role = value;
          showForm();
        },
      ),
      kind === 'bluetooth'
        ? h('p', { class: 'muted' }, 'Pair the two phones in Android’s Bluetooth settings first.')
        : null,
      name.el,
      setup ? setup.el : null,
      h(
        'div',
        { class: 'submit' },
        setup
          ? button('Start hosting', () => host(name.value(), setup.value()), 'primary')
          : button('Find games', () => search(name.value()), 'primary', 'search'),
      ),
    );
  }

  showForm();

  return {
    el: h('div', { class: 'screen' }, header('Nearby', pop), h('main', { class: 'page' }, body)),
    onBack() {
      if (!link) return false;
      stop();
      showForm();
      return true;
    },
    destroy() {
      if (!started) stop();
    },
  };
}
