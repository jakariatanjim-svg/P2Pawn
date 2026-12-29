// Messages, as a place of their own: an inbox of chats, and a thread you step
// into. Nothing here opens in a pop-up.
import { fill, h, setText } from '../ui/dom.ts';
import { button, header, iconButton, textInput, toast } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { readJson, writeJson } from '../app/store.ts';
import { avatarUrl } from '../app/avatars.ts';
import {
  friendList,
  onFriendsChange,
  sendFriendDm,
  startFriends,
  type Friend,
  type FriendMessage,
} from '../net/friends.ts';

const READ_KEY = 'p2pawn.chats-read.v1';

function reads(): { [id: string]: number } {
  return readJson<{ [id: string]: number }>(READ_KEY, {});
}

function markRead(id: string): void {
  const map = reads();
  map[id] = Date.now();
  writeJson(READ_KEY, map);
}

function lastMessage(friend: Friend): FriendMessage | null {
  return friend.messages.length ? friend.messages[friend.messages.length - 1] : null;
}

/** Messages that arrived since the last time this chat was open. */
function unreadIn(friend: Friend): number {
  const seen = reads()[friend.id] || 0;
  return friend.messages.filter((line) => !line.mine && line.at > seen).length;
}

export function unreadCount(): number {
  return friendList().reduce((total, friend) => total + unreadIn(friend), 0);
}

/** "now", "12m", "3h", "Yesterday", "4 Mar" — as short as it can be. */
function ago(at: number): string {
  const gap = Date.now() - at;
  if (gap < 60 * 1000) return 'now';
  if (gap < 60 * 60 * 1000) return Math.floor(gap / 60000) + 'm';
  if (gap < 24 * 60 * 60 * 1000) return Math.floor(gap / 3600000) + 'h';
  if (gap < 48 * 60 * 60 * 1000) return 'Yesterday';
  const date = new Date(at);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return date.getDate() + ' ' + months[date.getMonth()];
}

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

function avatarFor(friend: Friend): HTMLElement {
  const url = avatarUrl(friend.avatar || '');
  return h('span', { class: 'face' + (friend.online ? ' on' : '') }, url ? h('img', { src: url, alt: '' }) : initial(friend.name));
}

/** One chat in the inbox. */
function row(friend: Friend): HTMLElement {
  const last = lastMessage(friend);
  const unread = unreadIn(friend);
  return h(
    'button',
    {
      type: 'button',
      class: 'inbox-row' + (unread ? ' unread' : ''),
      onclick: () => push(threadScreen(friend.id)),
    },
    avatarFor(friend),
    h(
      'span',
      { class: 'inbox-main' },
      h('span', { class: 'inbox-name' }, friend.name),
      h(
        'span',
        { class: 'inbox-line' },
        last ? (last.mine ? 'You: ' : '') + last.text : 'No messages yet — say hello',
      ),
    ),
    h(
      'span',
      { class: 'inbox-meta' },
      last ? h('span', { class: 'inbox-time' }, ago(last.at)) : null,
      unread ? h('span', { class: 'badge' }, String(unread)) : null,
    ),
  );
}

export function messagesScreen(): Screen {
  let unsubscribe: () => void = () => {};
  const chats = h('div', { class: 'inbox' });
  const fresh = h('div', { class: 'inbox' });
  const freshSection = h('section', { class: 'section' }, h('h2', null, 'Say hello'), fresh);

  function render(): void {
    const friends = friendList();
    const withChat = friends
      .filter((friend) => friend.messages.length)
      .sort((a, b) => (lastMessage(b) as FriendMessage).at - (lastMessage(a) as FriendMessage).at);
    const quiet = friends
      .filter((friend) => !friend.messages.length)
      .sort((a, b) => a.name.localeCompare(b.name));
    fill(
      chats,
      withChat.length
        ? withChat.map(row)
        : [
            h(
              'p',
              { class: 'muted' },
              friends.length
                ? 'No chats yet. Pick a friend below and send the first message.'
                : 'No friends yet — add one from the Friends screen, then talk here.',
            ),
          ],
    );
    fill(fresh, quiet.map(row));
    freshSection.style.display = quiet.length ? '' : 'none';
  }

  const body = h(
    'div',
    null,
    h('section', { class: 'section' }, chats),
    freshSection,
    h(
      'p',
      { class: 'muted center' },
      'Messages wait on the relays and arrive when both phones are online. Nothing is lost by closing the app.',
    ),
  );

  return {
    el: h('div', { class: 'screen' }, header('Messages', pop), h('main', { class: 'page' }, body)),
    onShow() {
      startFriends();
      unsubscribe = onFriendsChange(render);
      render();
    },
    onHide() {
      unsubscribe();
    },
  };
}

export function threadScreen(friendId: string): Screen {
  let unsubscribe: () => void = () => {};
  const list = h('div', { class: 'thread' });
  const name = 'Friend';

  function find(): Friend | null {
    return friendList().find((friend) => friend.id === friendId) || null;
  }

  function render(): void {
    const friend = find();
    if (!friend) {
      fill(list, h('p', { class: 'muted' }, 'This friend is no longer on your list.'));
      return;
    }
    setText(titleEl, friend.name);
    // Anything that arrives while the thread is open has been read.
    markRead(friendId);
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 90;
    fill(
      list,
      friend.messages.length
        ? friend.messages.map((line) =>
            h(
              'div',
              { class: 'bubble' + (line.mine ? ' mine' : '') },
              h('span', { class: 'bubble-text' }, line.text),
              h('span', { class: 'bubble-time' }, ago(line.at)),
            ),
          )
        : [h('p', { class: 'muted center' }, 'No messages yet. Say hello.')],
    );
    if (nearBottom || !friend.messages.length) list.scrollTop = list.scrollHeight;
  }

  const input = textInput('', 'Message', 500);
  const titleEl = h('h1', null, name);

  function send(): void {
    const friend = find();
    if (!friend) return;
    const text = input.value.trim().slice(0, 500);
    if (!text) return;
    input.value = '';
    markRead(friend.id);
    void sendFriendDm(friend, text).then((sent) => {
      if (!sent) toast('Not sent yet — it is saved in this chat');
    });
  }

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      send();
    }
  });

  const composer = h(
    'div',
    { class: 'composer' },
    input,
    button('Send', send, 'primary', 'send'),
  );

  const el = h(
    'div',
    { class: 'screen thread-screen' },
    // The title grows to the friend's name once they are found.
    h(
      'header',
      { class: 'bar' },
      iconButton('back', 'Back', pop),
      titleEl,
      h('div', { class: 'bar-right' }, null),
    ),
    h('main', { class: 'page thread-page' }, list),
    composer,
  );

  return {
    el,
    onShow() {
      startFriends();
      unsubscribe = onFriendsChange(render);
      markRead(friendId);
      render();
      input.focus();
    },
    onHide() {
      unsubscribe();
    },
    destroy() {
      markRead(friendId);
    },
  };
}
