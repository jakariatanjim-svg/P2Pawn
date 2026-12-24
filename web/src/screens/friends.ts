// Your friends on this phone: add once with a friend code, then invite or
// message them in one tap, whether they are online now or away.
import { fill, h, setText } from '../ui/dom.ts';
import { button, confirmDialog, header, iconButton, openLayer, textInput, toast } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { copyText, shareText } from '../app/platform.ts';
import {
  addFriend,
  consumeInvite,
  friendList,
  myFriendCode,
  newInviteCode,
  onFriendsChange,
  parseFriendCode,
  pendingInvites,
  removeFriend,
  sendFriendDm,
  sendInvite,
  startFriends,
  type Friend,
} from '../net/friends.ts';
import { hostFriendScreen, joinFriendScreen } from './friend.ts';

export function friendsScreen(): Screen {
  let unsubscribe: () => void = () => {};
  let threadId: string | null = null;
  let threadList: HTMLElement | null = null;
  let myCode = '';

  const codeSpan = h('span', null, 'Getting your code…');
  void myFriendCode().then((code) => {
    myCode = code;
    setText(codeSpan, code);
  });
  const addInput = textInput('', 'Paste a friend code', 2000);
  const invitesBox = h('div', null);
  const listBox = h('div', null);

  function paintThread(friend: Friend): void {
    if (!threadList) return;
    const fresh = friendList().find((item) => item.id === friend.id) || friend;
    fill(
      threadList,
      fresh.messages.length
        ? fresh.messages.map((line) =>
            h(
              'div',
              { class: 'chat-line' + (line.mine ? ' mine' : '') },
              line.text,
            ),
          )
        : [h('p', { class: 'muted' }, 'No messages yet')],
    );
    threadList.scrollTop = threadList.scrollHeight;
  }

  function showThread(friend: Friend): void {
    threadId = friend.id;
    const input = textInput('', 'Message', 500);
    const list = h('div', { class: 'chat-list' });
    threadList = list;
    paintThread(friend);
    const send = () => {
      const text = input.value.trim().slice(0, 500);
      if (!text) return;
      input.value = '';
      void sendFriendDm(friend, text).then((sent) => {
        if (!sent) toast('Not sent yet — it is saved in this chat');
      });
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
        h('h2', null, friend.name),
        list,
        h('div', { class: 'chat-row' }, input, button('Send', send, 'primary', 'send')),
      ],
      () => {
        threadList = null;
        threadId = null;
      },
    );
    input.focus();
  }

  function renderLists(): void {
    const friends = friendList();
    fill(
      invitesBox,
      pendingInvites().map((invite) => {
        const friend = friends.find((item) => item.id === invite.friendId);
        return h(
          'div',
          { class: 'card' },
          h(
            'span',
            null,
            h('strong', null, 'Game invite from ' + (friend ? friend.name : 'a friend')),
            h('span', { class: 'muted' }, 'Code ' + invite.code),
          ),
          h(
            'div',
            { class: 'row' },
            button(
              'Decline',
              () => {
                consumeInvite(invite.id);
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
          ),
        );
      }),
    );
    fill(
      listBox,
      friends.length
        ? friends.map((friend) => {
            let inviteButton: HTMLButtonElement;
            inviteButton = button(
              'Invite',
              () => {
                inviteButton.disabled = true;
                const code = newInviteCode();
                push(hostFriendScreen(code));
                void sendInvite(friend, code).then((sent) => {
                  if (!sent) toast('Invite could not be sent yet');
                });
              },
              friend.online ? 'primary' : 'secondary',
              'swords',
            );
            return h(
              'div',
              { class: 'card' },
              h(
                'span',
                null,
                h('strong', null, friend.name),
                h(
                  'span',
                  { class: 'muted' },
                  friend.online ? 'Online now' : 'Away — your invite will wait for them',
                ),
              ),
              h(
                'div',
                { class: 'row' },
                inviteButton,
                button('Message', () => showThread(friend), 'secondary', 'message'),
                iconButton('close', 'Remove friend', () => {
                  confirmDialog('Remove ' + friend.name + '?', '', 'Remove', true).then((ok) => {
                    if (ok) removeFriend(friend.id);
                  });
                }),
              ),
            );
          })
        : [h('p', { class: 'muted' }, 'No friends yet. Add one with their friend code above.')],
    );
    if (threadId) {
      const open = friends.find((friend) => friend.id === threadId);
      if (open) paintThread(open);
    }
  }

  const body = h(
    'div',
    null,
    h(
      'section',
      { class: 'section' },
      h('h2', null, 'My friend code'),
      h('p', { class: 'muted' }, 'Share this once. After that, inviting a friend is one tap.'),
      h(
        'button',
        {
          type: 'button',
          class: 'code code-tap friend-code',
          onclick: () => {
            if (!myCode) return;
            copyText(myCode);
            toast('Friend code copied');
          },
        },
        codeSpan,
        h('small', null, 'Tap to copy'),
      ),
      h(
        'div',
        { class: 'row center' },
        button(
          'Copy',
          () => {
            if (!myCode) return;
            copyText(myCode);
            toast('Friend code copied');
          },
          'secondary',
          'copy',
        ),
        button(
          'Share',
          () => {
            if (myCode) shareText(myCode);
          },
          'secondary',
          'share',
        ),
      ),
    ),
    h(
      'section',
      { class: 'section' },
      h('h2', null, 'Add a friend'),
      h(
        'div',
        { class: 'chat-row' },
        addInput,
        button(
          'Add',
          () => {
            const parsed = parseFriendCode(addInput.value);
            if (!parsed) {
              toast('That does not look like a friend code');
              return;
            }
            if (!addFriend(parsed)) {
              toast('That is your own code');
              return;
            }
            addInput.value = '';
            toast('Friend added');
          },
          'primary',
          'userplus',
        ),
      ),
    ),
    invitesBox,
    listBox,
  );

  return {
    el: h('div', { class: 'screen' }, header('Friends', pop), h('main', { class: 'page' }, body)),
    onShow() {
      startFriends();
      unsubscribe = onFriendsChange(renderLists);
      renderLists();
    },
    onHide() {
      unsubscribe();
    },
  };
}
