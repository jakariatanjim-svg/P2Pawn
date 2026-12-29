// Friends, on one surface with three tabs: the people you have, the requests
// waiting for an answer, and the ways to add someone new. Conversation lives in
// the Messages screen, not in a pop-up here.
import { fill, h, setText } from '../ui/dom.ts';
import { button, confirmDialog, header, iconButton, textInput, toast } from '../ui/widgets.ts';
import { pop, push, type Screen } from '../app/router.ts';
import { copyText, openWebViewUpdate, shareText } from '../app/platform.ts';
import { avatarUrl } from '../app/avatars.ts';
import { icon } from '../ui/icons.ts';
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
  sendFriendRequest,
  sendInvite,
  startFriends,
  startPairing,
  type Friend,
  type PairEnd,
  type Pairing,
} from '../net/friends.ts';
import { hostFriendScreen, joinFriendScreen } from './friend.ts';
import { messagesScreen, threadScreen, unreadCount } from './messages.ts';

type Tab = 'friends' | 'requests' | 'add';

/** 64 letters in groups of four, easy to read and to check while typing. */
function chunkId(id: string): string {
  return id.replace(/(.{4})/g, '$1-').replace(/-$/, '');
}

function formatPairCode(code: string): string {
  return code.slice(0, 4) + '-' + code.slice(4);
}

function face(name: string, online: boolean, avatar = ''): HTMLElement {
  const trimmed = name.trim();
  const url = avatarUrl(avatar);
  return h(
    'span',
    { class: 'face' + (online ? ' on' : '') },
    url ? h('img', { src: url, alt: '' }) : trimmed ? trimmed.slice(0, 1).toUpperCase() : '?',
  );
}

export function friendsScreen(): Screen {
  let unsubscribe: () => void = () => {};
  let myId = '';
  let canSign = true;
  let tab: Tab = 'friends';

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
  const inboxDot = h('span', { class: 'dot-badge' }, '');

  /** Requests waiting for my answer, and the ones I am waiting on. */
  function requestCards(): HTMLElement[] {
    const cards: HTMLElement[] = [];
    incomingRequests().forEach((request) => {
      cards.push(
        h(
          'div',
          { class: 'friend-row' },
          face(request.name, true),
          h(
            'span',
            { class: 'friend-who' },
            h('strong', null, request.name),
            h('span', { class: 'muted' }, 'Wants to be friends'),
          ),
          h(
            'span',
            { class: 'friend-acts' },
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
          { class: 'friend-row' },
          face(request.name, false, request.avatar),
          h(
            'span',
            { class: 'friend-who' },
            h('strong', null, request.name),
            h('span', { class: 'muted' }, 'Request sent — waiting for them to accept'),
          ),
          h('span', { class: 'friend-acts' }, button('Cancel', () => cancelRequest(request.pub), 'ghost')),
        ),
      );
    });
    if (!cards.length) cards.push(h('p', { class: 'muted' }, 'No requests right now.'));
    return cards;
  }

  function gameInvites(): HTMLElement {
    const invites = pendingInvites();
    if (!invites.length) return h('p', { class: 'muted' }, 'No game invites right now.');
    const friends = friendList();
    return h(
      'div',
      null,
      invites.map((invite) => {
        const friend = friends.find((item) => item.id === invite.friendId);
        return h(
          'div',
          { class: 'friend-row' },
          face(friend ? friend.name : '?', true),
          h(
            'span',
            { class: 'friend-who' },
            h('strong', null, friend ? friend.name : 'A friend'),
            h('span', { class: 'muted' }, 'Invites you to a game · code ' + invite.code),
          ),
          h(
            'span',
            { class: 'friend-acts' },
            button('Decline', () => consumeInvite(invite.id), 'ghost'),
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
  }

  function friendCard(friend: Friend): HTMLElement {
    const inviteButton = button(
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
      { class: 'friend-row' },
      face(friend.name, friend.online),
      h(
        'span',
        { class: 'friend-who' },
        h('strong', null, friend.name),
        h(
          'span',
          { class: 'friend-status' + (friend.online ? ' on' : '') },
          friend.online ? 'Online now' : 'Away — invites and messages will wait',
        ),
      ),
      h(
        'span',
        { class: 'friend-acts' },
        inviteButton,
        button('Message', () => push(threadScreen(friend.id)), 'secondary', 'message'),
        iconButton('close', 'Remove friend', () => {
          confirmDialog('Remove ' + friend.name + '?', '', 'Remove', true).then((ok) => {
            if (ok) removeFriend(friend.id);
          });
        }),
      ),
    );
  }

  function renderLists(): void {
    const friends = friendList();
    fill(requestsBox, requestCards());
    fill(invitesBox, [gameInvites()]);
    fill(
      listBox,
      friends.length
        ? friends.map(friendCard)
        : [
            h('p', { class: 'muted' }, 'No friends yet. Add one from the Add tab — paste their public ID, or pair with a code.'),
            h('div', { class: 'row center' }, button('Add a friend', () => showTab('add'), 'primary', 'userplus')),
          ],
    );
    const waiting = incomingRequests().length;
    paintTabs(waiting);
    const unread = unreadCount();
    setText(inboxDot, unread ? String(unread) : '');
    inboxDot.style.display = unread ? 'block' : 'none';
  }

  // ---------------- tabs

  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  const panels: { [key in Tab]: HTMLElement } = {
    friends: h('div', { class: 'panel' }, h('div', { class: 'inbox' }, listBox)),
    requests: h(
      'div',
      { class: 'panel' },
      h('h2', { class: 'panel-title' }, 'Friend requests'),
      requestsBox,
      h('h2', { class: 'panel-title' }, 'Game invites'),
      invitesBox,
    ),
    add: h(
      'div',
      { class: 'panel' },
      h('h2', { class: 'panel-title' }, 'Your public ID'),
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
      h('h2', { class: 'panel-title' }, 'Add by public ID'),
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
      h('h2', { class: 'panel-title' }, 'Pair with a code'),
      h('p', { class: 'muted' }, 'One phone shows a short code, the other types it in. No long ID to send.'),
      pairArea,
    ),
  };

  function showTab(next: Tab): void {
    tab = next;
    (Object.keys(panels) as Tab[]).forEach((key) => {
      panels[key].style.display = key === tab ? '' : 'none';
    });
    paintTabs(incomingRequests().length);
  }

  function paintTabs(waiting: number): void {
    const counts: { [key in Tab]: number } = {
      friends: friendList().length,
      requests: waiting + pendingInvites().length,
      add: 0,
    };
    const labels: { [key in Tab]: string } = { friends: 'Friends', requests: 'Requests', add: 'Add' };
    fill(
      tabBar,
      (Object.keys(labels) as Tab[]).map((key) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 'tab' + (key === tab ? ' on' : ''),
            'aria-selected': key === tab ? 'true' : 'false',
            onclick: () => showTab(key),
          },
          h('span', null, labels[key]),
          counts[key] ? h('span', { class: 'tab-count' }, String(counts[key])) : null,
        ),
      ),
    );
  }

  const inboxButton = h(
    'button',
    { type: 'button', class: 'icon-btn', 'aria-label': 'Messages', onclick: () => push(messagesScreen()) },
    icon('message'),
    inboxDot,
  );

  const body = h('div', null, tabBar, panels.friends, panels.requests, panels.add);

  return {
    el: h('div', { class: 'screen' }, header('Friends', pop, inboxButton), h('main', { class: 'page' }, body)),
    onShow() {
      startFriends();
      unsubscribe = onFriendsChange(renderLists);
      renderLists();
      showTab(tab);
    },
    onHide() {
      unsubscribe();
    },
    destroy() {
      if (pairing) pairing.cancel();
    },
  };
}
