// Your friends on this phone: add once by public ID or a short pairing code,
// then invite or message them in one tap, whether they are online or away.
import { fill, h, setText } from '../ui/dom.ts';
import { button, confirmDialog, header, iconButton, openLayer, textInput, toast } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { copyText, openWebViewUpdate, shareText } from '../app/platform.ts';
import {
  acceptRequest,
  cancelRequest,
  consumeInvite,
  declineRequest,
  friendList,
  friendsReady,
  incomingRequests,
  joinPairing,
  myPublicId,
  newInviteCode,
  onFriendsChange,
  outgoingRequests,
  parseFriendId,
  pendingInvites,
  removeFriend,
  sendFriendDm,
  sendFriendRequest,
  sendInvite,
  startFriends,
  startPairing,
  type Friend,
  type PairEnd,
  type Pairing,
} from '../net/friends.ts';
import { hostFriendScreen, joinFriendScreen } from './friend.ts';

/** 64 letters in groups of four, easy to read and to check while typing. */
function chunkId(id: string): string {
  return id.replace(/(.{4})/g, '$1-').replace(/-$/, '');
}

function formatPairCode(code: string): string {
  return code.slice(0, 4) + '-' + code.slice(4);
}

export function friendsScreen(): Screen {
  let unsubscribe: () => void = () => {};
  let threadId: string | null = null;
  let threadList: HTMLElement | null = null;
  let myId = '';

  let canSign = true;
  const idSpan = h('span', null, 'Getting your ID…');
  const idNote = h('p', { class: 'muted' }, '');
  // A hidden row that only appears on a phone whose WebView is too old: one tap
  // opens the store page for Android System WebView, since searching for it by
  // name in the Play Store hardly ever finds it.
  const updateRow = h(
    'div',
    { class: 'row center' },
    button('Update WebView', openWebViewUpdate, 'primary', 'download'),
  );
  updateRow.style.display = 'none';

  function needNewerWebView(): void {
    canSign = false;
    updateRow.style.display = 'flex';
    setText(idNote, 'Friends need a newer Android System WebView on this phone.');
  }

  function loadId(): void {
    setText(idSpan, 'Getting your ID…');
    setText(idNote, '');
    void myPublicId().then((id) => {
      myId = id;
      if (id) {
        setText(idSpan, chunkId(id));
        return;
      }
      setText(idSpan, 'Not ready yet');
      setText(idNote, 'Your ID could not be worked out on this phone. Check the connection and tap Retry.');
    });
  }
  loadId();
  void friendsReady().then((ready) => {
    canSign = ready;
    if (ready) return;
    needNewerWebView();
  });

  const addInput = textInput('', 'Paste a public ID', 2000);

  // Pairing: one phone shows a short code, the other types it in.
  const pairArea = h('div', null);
  let pairing: Pairing | null = null;
  let pairInput: HTMLInputElement | null = null;

  function pairingDone(): void {
    pairing = null;
    paintPairing();
    toast('Friend added');
  }

  function pairingExpired(reason: PairEnd): void {
    pairing = null;
    paintPairing();
    if (reason === 'unavailable') {
      needNewerWebView();
      toast('Update Android System WebView, then try again');
      return;
    }
    toast('Nobody joined — that code has expired');
  }

  function cancelPairing(): void {
    if (pairing) pairing.cancel();
    pairing = null;
    paintPairing();
  }

  function paintPairing(): void {
    if (pairing) {
      pairInput = null;
      fill(
        pairArea,
        h('p', { class: 'muted' }, 'Show this code to your friend, or read it out on a call. Waiting for their phone…'),
        h('p', { class: 'code' }, formatPairCode(pairing.code)),
        h('div', { class: 'row center' }, button('Cancel', cancelPairing, 'ghost')),
      );
    } else {
      pairInput = textInput('', 'XXXX-XXXX', 20);
      pairInput.className = 'code-input';
      pairInput.setAttribute('autocapitalize', 'characters');
      fill(
        pairArea,
        h(
          'div',
          { class: 'row' },
          button(
            'Show my pairing code',
            () => {
              void friendsReady().then((ready) => {
                if (!ready) {
                  toast('Friends need a newer Android System WebView — update it first');
                  return;
                }
                pairing = startPairing(pairingDone, pairingExpired);
                paintPairing();
              });
            },
            'secondary',
            'handshake',
          ),
        ),
        h(
          'div',
          { class: 'chat-row' },
          pairInput,
          button(
            'Join',
            () => {
              if (!pairInput) return;
              if (!canSign) {
                toast('Friends need a newer Android System WebView — update it first');
                return;
              }
              const joined = joinPairing(pairInput.value, pairingDone, pairingExpired);
              if (!joined) {
                toast('That code has 8 letters and numbers');
                return;
              }
              pairing = joined;
              paintPairing();
            },
            'primary',
            'phone',
          ),
        ),
        h('p', { class: 'muted' }, 'Both phones need the app open. A code works for 10 minutes, then it is gone.'),
      );
    }
  }
  paintPairing();

  const invitesBox = h('div', null);
  const requestsBox = h('div', null);
  const listBox = h('div', null);

  /** Requests waiting for my answer, and the ones I am waiting on. */
  function requestCards(): HTMLElement[] {
    const cards: HTMLElement[] = [];
    incomingRequests().forEach((request) => {
      cards.push(
        h(
          'div',
          { class: 'card' },
          h(
            'span',
            null,
            h('strong', null, request.name),
            h('span', { class: 'muted' }, 'Wants to be friends'),
          ),
          h(
            'div',
            { class: 'row' },
            button(
              'Accept',
              () => {
                const friend = acceptRequest(request.pub);
                toast(friend ? friend.name + ' is now your friend' : 'That did not work — try again');
              },
              'primary',
            ),
            button('Decline', () => declineRequest(request.pub), 'ghost'),
          ),
        ),
      );
    });
    outgoingRequests().forEach((request) => {
      cards.push(
        h(
          'div',
          { class: 'card' },
          h(
            'span',
            null,
            h('strong', null, request.name),
            h('span', { class: 'muted' }, 'Request sent — waiting for them to accept'),
          ),
          h('div', { class: 'row' }, button('Cancel', () => cancelRequest(request.pub), 'ghost')),
        ),
      );
    });
    if (!cards.length) cards.push(h('p', { class: 'muted' }, 'No requests right now.'));
    return cards;
  }

  function paintThread(friend: Friend): void {
    if (!threadList) return;
    const fresh = friendList().find((item) => item.id === friend.id) || friend;
    fill(
      threadList,
      fresh.messages.length
        ? fresh.messages.map((line) => h('div', { class: 'chat-line' + (line.mine ? ' mine' : '') }, line.text))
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
    fill(requestsBox, requestCards());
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
        : [
            h(
              'p',
              { class: 'muted' },
              'No friends yet. Add one above — paste their public ID, or pair together with a code.',
            ),
          ],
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
      h('h2', null, 'My public ID'),
      h(
        'p',
        { class: 'muted' },
        'Share this with anyone, anywhere — it is only your public key, never a secret. After that, inviting a friend is one tap.',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'code code-tap friend-code',
          onclick: () => {
            if (!myId) return;
            copyText(myId);
            toast('Public ID copied');
          },
        },
        idSpan,
        h('small', null, 'Tap to copy'),
      ),
      idNote,
      updateRow,
      h(
        'div',
        { class: 'row center' },
        button(
          'Copy',
          () => {
            if (!myId) {
              toast('Your ID is not ready yet — tap Retry');
              return;
            }
            copyText(myId);
            toast('Public ID copied');
          },
          'secondary',
          'copy',
        ),
        button(
          'Share',
          () => {
            if (!myId) {
              toast('Your ID is not ready yet — tap Retry');
              return;
            }
            shareText('Add me on P2Pawn — my public ID: ' + myId);
          },
          'secondary',
          'share',
        ),
        button('Retry', loadId, 'ghost'),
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
            const parsed = parseFriendId(addInput.value);
            if (!parsed) {
              toast('That does not look like a public ID');
              return;
            }
            if (!canSign) {
              needNewerWebView();
              toast('Update Android System WebView, then try again');
              return;
            }
            void sendFriendRequest(parsed).then((outcome) => {
              if (outcome === 'self') {
                toast('That is your own ID');
                return;
              }
              if (outcome === 'friend') {
                toast('You two are already friends');
                return;
              }
              if (outcome === 'again') {
                toast('Request already sent — still waiting for an answer');
                return;
              }
              addInput.value = '';
              toast(outcome === 'offline' ? 'Saved — it will go out when the phone is online' : 'Friend request sent');
            });
          },
          'primary',
          'userplus',
        ),
      ),
      h('p', { class: 'muted' }, 'They get a request on their phone and tap Accept. Only then are you both friends.'),
    ),
    h('section', { class: 'section' }, h('h2', null, 'Friend requests'), requestsBox),
    h(
      'section',
      { class: 'section' },
      h('h2', null, 'Together, or on a call?'),
      h('p', { class: 'muted' }, 'One phone shows a short code, the other types it in. No long ID to send.'),
      pairArea,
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
    destroy() {
      if (pairing) pairing.cancel();
    },
  };
}
