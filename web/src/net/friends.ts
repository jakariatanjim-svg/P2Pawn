// Friends, kept on this device only. One identity (a Nostr key) and one road:
// invites and messages travel as encrypted events on public Nostr relays, so
// a friend who is online gets them at once and a friend who is away finds
// them waiting when they next open the app. Presence is a signed ephemeral
// event on the same relays. A friend is added by pasting their public ID
// (a public key, safe to share anywhere), or — when both phones are together
// or on a call — with a short pairing code that expires in minutes.
import nacl from 'tweetnacl';
import { readJson, settings, writeJson } from '../app/store.ts';
import { avatarUrl } from '../app/avatars.ts';
import { hex, randomBytes, utf8Decode, utf8Encode } from '../app/util.ts';
import { http, nativePublicId } from '../app/platform.ts';
import { newRoomCode, normalizeCode } from './relay.ts';

export interface FriendIdentity {
  name: string;
  avatar: string; // my chosen picture's id, sent to friends; '' for none
  nostrSec: string;
  nostrPub: string;
}

export interface FriendMessage {
  id: string;
  mine: boolean;
  text: string;
  at: number;
  via: 'online' | 'mailbox';
}

export interface Friend {
  id: string; // the friend's public key
  name: string;
  avatar: string; // their chosen picture's id, '' when they never sent one
  nostrPub: string;
  addedAt: number;
  online: boolean;
  lastSeen: number;
  messages: FriendMessage[];
}

export interface GameInvite {
  id: string;
  friendId: string;
  code: string;
  at: number;
}

/** Someone who asked to be friends, in either direction. */
export interface FriendRequest {
  pub: string; // their public key
  name: string;
  avatar: string; // their chosen picture's id, '' when none
  at: number;
}

interface Data {
  identity: FriendIdentity;
  friends: Friend[];
  seen: string[];
  invites: GameInvite[];
  /** Asked me; waiting for my answer. */
  incoming: FriendRequest[];
  /** I asked them; waiting for theirs. */
  outgoing: FriendRequest[];
  /** Keys I turned down, so the same request does not come back every day. */
  declined: { [pub: string]: number };
}

const KEY = 'p2pawn.friends.v1';
const LIST_URL = 'https://raw.githubusercontent.com/jakariatanjim-svg/P2Pawn/main/relays.json';
const MAILBOX_FALLBACK = [
  'wss://nos.lol',
  'wss://nostr.mom',
  'wss://relay.damus.io',
  'wss://relay.nostr.band',
  'wss://relay.primal.net',
];
const INVITE_FOR = 3 * 60 * 60 * 1000;
const PRESENCE_EVERY = 30000;
const ONLINE_FOR = 90000;
const PAIR_FOR = 10 * 60 * 1000;
/** A friend request waits this long, then quietly goes away. */
const REQUEST_FOR = 30 * 24 * 60 * 60 * 1000;
/** A request I turned down stays down for this long. */
const DECLINE_FOR = 30 * 24 * 60 * 60 * 1000;
// Crockford base32, no I, L, O or U — the same letters as a game code.
const PAIR_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function loadData(): Data {
  const raw = readJson<any>(KEY, {});
  const old = raw && typeof raw === 'object' ? raw : {};
  const identity = old.identity && typeof old.identity === 'object' ? old.identity : {};
  // The old list keyed friends by a second (box) key; the Nostr public key
  // everyone already has becomes the id, so no friend is lost in the move.
  const byBox: { [boxPub: string]: string } = {};
  const friends: Friend[] = [];
  const list = Array.isArray(old.friends) ? old.friends : [];
  list.forEach((item: any) => {
    const pub = String((item && item.nostrPub) || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(pub)) return;
    if (item.boxPub) byBox[String(item.boxPub)] = pub;
    if (friends.some((friend) => friend.nostrPub === pub)) return;
    friends.push({
      id: pub,
      name: String(item.name || 'Friend').slice(0, 24),
      avatar: avatarUrl(String(item.avatar || '')) ? String(item.avatar) : '',
      nostrPub: pub,
      addedAt: Number(item.addedAt) || Date.now(),
      online: false,
      lastSeen: 0,
      messages: Array.isArray(item.messages) ? item.messages : [],
    });
  });
  const invites = (Array.isArray(old.invites) ? old.invites : [])
    .map((invite: any) => ({
      id: String(invite.id || ''),
      friendId: byBox[String(invite.friendId)] || String(invite.friendId || ''),
      code: String(invite.code || ''),
      at: Number(invite.at) || 0,
    }))
    .filter((invite: GameInvite) => friends.some((friend) => friend.id === invite.friendId));
  const requestList = (list: any): FriendRequest[] => {
    const kept: FriendRequest[] = [];
    (Array.isArray(list) ? list : []).forEach((item: any) => {
      const pub = String((item && item.pub) || '').toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(pub)) return;
      if (friends.some((friend) => friend.nostrPub === pub)) return;
      if (kept.some((request) => request.pub === pub)) return;
      kept.push({
        pub,
        name: String((item && item.name) || 'Friend').slice(0, 24),
        avatar: avatarUrl(String((item && item.avatar) || '')) ? String(item.avatar) : '',
        at: Number(item && item.at) || Date.now(),
      });
    });
    return kept.slice(0, 50);
  };
  const declined: { [pub: string]: number } = {};
  const oldDeclined = old.declined && typeof old.declined === 'object' ? old.declined : {};
  Object.keys(oldDeclined).forEach((pub) => {
    const at = Number(oldDeclined[pub]) || 0;
    if (/^[0-9a-f]{64}$/.test(pub) && Date.now() - at < DECLINE_FOR) declined[pub] = at;
  });
  return {
    identity: {
      name: String(identity.name || settings.name || 'Player').slice(0, 24),
      avatar: String(identity.avatar || ''),
      nostrSec: String(identity.nostrSec || hex(randomBytes(32))),
      nostrPub: String(identity.nostrPub || '').toLowerCase(),
    },
    friends,
    seen: Array.isArray(old.seen) ? old.seen : [],
    invites,
    incoming: requestList(old.incoming),
    outgoing: requestList(old.outgoing),
    declined,
  };
}

let data: Data = loadData();
let serviceStarted = false;
let relaysStarted = false;
let sweepTimer = 0;
let presenceTimer = 0;
let sockets: WebSocket[] = [];

const listeners: Array<() => void> = [];

function save(): void {
  writeJson(KEY, data);
}

save(); // keep the migrated shape, whichever version was stored before

function emit(): void {
  listeners.slice().forEach((fn) => {
    try {
      fn();
    } catch (error) {
      // A closed screen must not stop the others hearing the change.
    }
  });
}

export function onFriendsChange(fn: () => void): () => void {
  listeners.push(fn);
  return () => {
    const at = listeners.indexOf(fn);
    if (at >= 0) listeners.splice(at, 1);
  };
}

function hexBytes(text: string): Uint8Array | null {
  if (!/^[0-9a-f]*$/i.test(text) || text.length % 2) return null;
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function base64decode(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function seenHas(id: string): boolean {
  return data.seen.indexOf(id) >= 0;
}

function addSeen(id: string): void {
  if (seenHas(id)) return;
  data.seen.push(id);
  if (data.seen.length > 300) data.seen.splice(0, data.seen.length - 300);
}

export function myIdentity(): FriendIdentity {
  if (settings.name) data.identity.name = settings.name.slice(0, 24);
  data.identity.avatar = settings.avatar;
  return data.identity;
}

// The Nostr library is loaded only when friends are used, so phones whose
// WebView is too old for it still get the rest of the app.
interface NostrPure {
  getPublicKey: (secret: Uint8Array) => string;
  finalizeEvent: (event: any, secret: Uint8Array) => any;
}
interface NostrGift {
  wrapEvent: (event: any, secret: Uint8Array, pubkey: string) => any;
  unwrapEvent: (wrap: any, secret: Uint8Array) => { pubkey: string; content: string };
}
let nostrPure: NostrPure | null = null;
let nostrGift: NostrGift | null = null;

async function loadNostr(): Promise<boolean> {
  if (nostrPure && nostrGift) return true;
  try {
    nostrPure = (await import('nostr-tools/pure')) as unknown as NostrPure;
    nostrGift = (await import('nostr-tools/nip59')) as unknown as NostrGift;
    return true;
  } catch (error) {
    return false;
  }
}

export async function myNostrPub(): Promise<string> {
  const identity = myIdentity();
  if (identity.nostrPub) return identity.nostrPub;
  const secret = hexBytes(identity.nostrSec);
  if (!secret) return '';
  if ((await loadNostr()) && nostrPure) {
    identity.nostrPub = nostrPure.getPublicKey(secret).toLowerCase();
    save();
    return identity.nostrPub;
  }
  // The WebView on older phones cannot run the signing library, so the app
  // works the same key out on its own side and the ID still shows.
  const native = nativePublicId(identity.nostrSec);
  if (native) {
    identity.nostrPub = native;
    save();
    return native;
  }
  return '';
}

/**
 * Whether this phone can take part at all: sending and reading requests needs
 * the signing library, which very old WebViews cannot run.
 */
export async function friendsReady(): Promise<boolean> {
  return loadNostr();
}

/** My public ID: just the public key (64 letters), safe to share anywhere. */
export async function myPublicId(): Promise<string> {
  return myNostrPub();
}

/**
 * Reads a friend's public ID from pasted text: a bare or grouped key, a
 * share sentence containing one, or an old long friend code.
 */
export function parseFriendId(text: string): { name: string; nostrPub: string } | null {
  const at = text.indexOf('P2P1.');
  if (at >= 0) {
    try {
      const obj = JSON.parse(utf8Decode(base64decode(text.slice(at + 5).replace(/\s+/g, ''))));
      const pub = String((obj && obj.nostr) || '').toLowerCase();
      if (/^[0-9a-f]{64}$/.test(pub)) {
        return { name: String(obj.name || 'Friend').slice(0, 24), nostrPub: pub };
      }
      return null;
    } catch (error) {
      return null;
    }
  }
  const cleaned = text.toLowerCase().replace(/[\s-]+/g, '');
  const match = cleaned.match(/[0-9a-f]{64}/);
  return match ? { name: 'Friend', nostrPub: match[0] } : null;
}

/** Kept so older callers still work; the public ID has replaced the long code. */
export function parseFriendCode(text: string): { name: string; boxPub: string; nostrPub: string } | null {
  const parsed = parseFriendId(text);
  return parsed ? { name: parsed.name, boxPub: '', nostrPub: parsed.nostrPub } : null;
}

export function friendList(): Friend[] {
  return data.friends.slice();
}

export function pendingInvites(): GameInvite[] {
  const now = Date.now();
  return data.invites.filter((invite) => now - invite.at < INVITE_FOR);
}

export function consumeInvite(id: string): void {
  data.invites = data.invites.filter((invite) => invite.id !== id);
  save();
  emit();
}

function trimRequests(list: FriendRequest[]): void {
  if (list.length <= 50) return;
  list.sort((a, b) => a.at - b.at);
  list.splice(0, list.length - 50);
}

/** Who is waiting for my answer. */
export function incomingRequests(): FriendRequest[] {
  const now = Date.now();
  return data.incoming.filter((request) => now - request.at < REQUEST_FOR);
}

/** Whom I have asked, and who has not answered yet. */
export function outgoingRequests(): FriendRequest[] {
  const now = Date.now();
  return data.outgoing.filter((request) => now - request.at < REQUEST_FOR);
}

/** Notes a request from someone else, unless they are already a friend or were turned down. */
function noteIncoming(pub: string, name: string, at: number, avatar = ''): void {
  if (!/^[0-9a-f]{64}$/.test(pub)) return;
  if (pub === myIdentity().nostrPub) return;
  if (data.friends.some((friend) => friend.nostrPub === pub)) return;
  const declined = data.declined[pub];
  if (declined && Date.now() - declined < DECLINE_FOR) return;
  const known = data.incoming.find((request) => request.pub === pub);
  const pic = avatarUrl(avatar) ? avatar : '';
  if (known) {
    known.at = at || Date.now();
    if (name && name !== 'Friend') known.name = name;
    if (pic) known.avatar = pic;
  } else {
    data.incoming.push({ pub, name: name || 'Friend', avatar: pic, at: at || Date.now() });
    trimRequests(data.incoming);
  }
  save();
  emit();
}

export type RequestOutcome = 'sent' | 'again' | 'friend' | 'self' | 'offline';

/**
 * Asks someone to be friends. The request goes to their phone, and stays here
 * until they answer — adding them on this side alone never made a friendship,
 * which is why a request used to look done and then do nothing.
 */
export async function sendFriendRequest(parsed: { name?: string; nostrPub: string }): Promise<RequestOutcome> {
  const pub = String(parsed.nostrPub || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pub)) return 'self';
  if (pub === myIdentity().nostrPub) return 'self';
  if (data.friends.some((friend) => friend.nostrPub === pub)) return 'friend';
  const name = String(parsed.name || '').slice(0, 24) || 'Friend';
  // They may have asked first: then this answers their request instead.
  if (data.incoming.some((request) => request.pub === pub)) {
    const friend = acceptRequest(pub, name);
    return friend ? 'sent' : 'offline';
  }
  const again = data.outgoing.some((request) => request.pub === pub);
  if (!again) {
    data.outgoing.push({ pub, name, avatar: '', at: Date.now() });
    trimRequests(data.outgoing);
    save();
    emit();
  }
  const sent = await sendToPub(pub, { v: 1, type: 'request', from: myIdentity().name, at: Date.now() });
  return sent ? (again ? 'again' : 'sent') : 'offline';
}

/** Yes to a request: the other phone is told, so both sides end up friends. */
export function acceptRequest(pub: string, name?: string): Friend | null {
  const request = data.incoming.find((item) => item.pub === pub);
  const friend = addFriend({ name: name || (request && request.name) || 'Friend', nostrPub: pub, avatar: request ? request.avatar : '' });
  if (!friend) return null;
  data.incoming = data.incoming.filter((item) => item.pub !== pub);
  data.outgoing = data.outgoing.filter((item) => item.pub !== pub);
  save();
  emit();
  void sendToPub(pub, { v: 1, type: 'accept', from: myIdentity().name, at: Date.now() });
  return friend;
}

/** No to a request. It stays away for a month, so it cannot nag. */
export function declineRequest(pub: string): void {
  data.incoming = data.incoming.filter((item) => item.pub !== pub);
  data.outgoing = data.outgoing.filter((item) => item.pub !== pub);
  data.declined[pub] = Date.now();
  save();
  emit();
}

/** Takes back a request I sent before it was answered. */
export function cancelRequest(pub: string): void {
  data.outgoing = data.outgoing.filter((item) => item.pub !== pub);
  save();
  emit();
}

export function addFriend(parsed: { name?: string; nostrPub: string; avatar?: string }): Friend | null {
  const pub = String(parsed.nostrPub || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(pub)) return null;
  if (myIdentity().nostrPub && pub === myIdentity().nostrPub) return null;
  const pic = avatarUrl(String(parsed.avatar || '')) ? String(parsed.avatar) : '';
  const existing = data.friends.find((friend) => friend.nostrPub === pub);
  if (existing) {
    if (parsed.name && parsed.name !== 'Friend') existing.name = parsed.name.slice(0, 24);
    if (pic) existing.avatar = pic;
    save();
    emit();
    return existing;
  }
  const friend: Friend = {
    id: pub,
    name: (parsed.name || 'Friend').slice(0, 24),
    avatar: pic,
    nostrPub: pub,
    addedAt: Date.now(),
    online: false,
    lastSeen: 0,
    messages: [],
  };
  data.friends.push(friend);
  save();
  emit();
  refreshPresenceSubs();
  return friend;
}

export function removeFriend(id: string): void {
  data.friends = data.friends.filter((friend) => friend.id !== id);
  data.invites = data.invites.filter((invite) => invite.friendId !== id);
  data.incoming = data.incoming.filter((request) => request.pub !== id);
  data.outgoing = data.outgoing.filter((request) => request.pub !== id);
  save();
  emit();
  refreshPresenceSubs();
}

function pushMessage(friend: Friend, message: FriendMessage): void {
  friend.messages.push(message);
  if (friend.messages.length > 100) friend.messages.splice(0, friend.messages.length - 100);
  save();
  emit();
}

let relaysPromise: Promise<string[]> | null = null;

/** The relays can be changed on GitHub (relays.json) without a new version. */
function relayList(): Promise<string[]> {
  if (!relaysPromise) {
    const call = http(LIST_URL);
    const timer = setTimeout(() => call.cancel(), 5000);
    relaysPromise = call.done.then(
      (response) => {
        clearTimeout(timer);
        try {
          const list = JSON.parse(response.body).nostr;
          if (response.status === 200 && Array.isArray(list)) {
            const urls = list.filter((url: any) => typeof url === 'string' && url.indexOf('wss://') === 0);
            if (urls.length) return urls;
          }
        } catch (error) {
          // Fall through to the built-in relays.
        }
        return MAILBOX_FALLBACK;
      },
      () => {
        clearTimeout(timer);
        return MAILBOX_FALLBACK;
      },
    );
  }
  return relaysPromise;
}

function publishToRelay(url: string, event: any): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = 0;
    let socket: WebSocket | null = null;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (socket) socket.close();
      } catch (error) {
        // Already closed.
      }
      if (ok) resolve();
      else reject(new Error('Relay refused'));
    };
    try {
      socket = new WebSocket(url);
    } catch (error) {
      done(false);
      return;
    }
    timer = window.setTimeout(() => done(false), 4000);
    const ws = socket;
    if (!ws) {
      done(false);
      return;
    }
    ws.onopen = () => {
      try {
        ws.send(JSON.stringify(['EVENT', event]));
      } catch (error) {
        done(false);
      }
    };
    ws.onmessage = (message) => {
      try {
        const data = JSON.parse(String((message as any).data));
        if (Array.isArray(data) && data[0] === 'OK') done(data[2] === true);
      } catch (error) {
        // Not a relay reply we understand; the timeout will settle it.
      }
    };
    ws.onerror = () => done(false);
  });
}

/** A signed ephemeral event, for presence and pairing. Null if unavailable. */
async function signedEvent(kind: number, content: string, tags: string[][]): Promise<any | null> {
  if (!(await loadNostr()) || !nostrPure) return null;
  const secret = hexBytes(myIdentity().nostrSec);
  if (!secret) return null;
  try {
    return nostrPure.finalizeEvent(
      { kind, content, tags, created_at: Math.floor(Date.now() / 1000) },
      secret,
    );
  } catch (error) {
    return null;
  }
}

/** Wraps a payload for one public key and publishes it to every relay. */
async function sendToPub(pub: string, payload: object): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(pub) || !(await loadNostr()) || !nostrGift) return false;
  const secret = hexBytes(myIdentity().nostrSec);
  if (!secret) return false;
  let wrap: any;
  try {
    wrap = nostrGift.wrapEvent(
      {
        kind: 14,
        tags: [['p', pub]],
        content: JSON.stringify(payload),
        created_at: Math.floor(Date.now() / 1000),
      },
      secret,
      pub,
    );
  } catch (error) {
    return false;
  }
  const relays = await relayList();
  const results = await Promise.allSettled(relays.map((url) => publishToRelay(url, wrap)));
  return results.some((result) => result.status === 'fulfilled');
}

/** The same road, for a friend who is already on the list. */
async function sendToFriend(friend: Friend, payload: object): Promise<boolean> {
  return sendToPub(friend.nostrPub, payload);
}

/** A game invite or a friend's message that has just come in. */
export interface IncomingNotice {
  kind: 'invite' | 'message';
  friend: Friend;
  /** The message text, or the game code for an invite. */
  text: string;
}

const incomingListeners: Array<(notice: IncomingNotice) => void> = [];
/** Only what was sent this recently is called for; older mail waiting on the relays is just listed. */
const FRESH_FOR = 5 * 60 * 1000;

/** Hears each new invite and message, so the app can call for attention. */
export function onIncoming(listener: (notice: IncomingNotice) => void): void {
  incomingListeners.push(listener);
}

function announce(notice: IncomingNotice, at: number): void {
  const now = Date.now();
  // A little clock skew between phones is allowed; anything far off is not called for.
  if (now - at > FRESH_FOR || at > now + 60000) return;
  incomingListeners.forEach((listener) => {
    try {
      listener(notice);
    } catch (error) {
      // A broken pop-up must never stop the invite or message being kept.
    }
  });
}

function addInvite(friend: Friend, id: string, rawCode: string, at: number): void {
  const code = normalizeCode(rawCode);
  if (!code || !id || seenHas('inv:' + id)) return;
  if (Date.now() - at > INVITE_FOR) return;
  addSeen('inv:' + id);
  data.invites.push({ id, friendId: friend.id, code, at });
  if (data.invites.length > 10) data.invites.splice(0, data.invites.length - 10);
  save();
  emit();
  announce({ kind: 'invite', friend, text: code }, at);
}

async function handleWrap(event: any): Promise<void> {
  const eventId = String((event && event.id) || '');
  if (!eventId || seenHas('wrap:' + eventId)) return;
  addSeen('wrap:' + eventId);
  if (!nostrGift) return;
  const secret = hexBytes(myIdentity().nostrSec);
  if (!secret) return;
  let rumor: { pubkey: string; content: string };
  try {
    rumor = nostrGift.unwrapEvent(event, secret);
  } catch (error) {
    return;
  }
  const pub = String(rumor.pubkey || '').toLowerCase();
  let payload: any;
  try {
    payload = JSON.parse(rumor.content);
  } catch (error) {
    return;
  }
  if (!payload || payload.v !== 1) return;
  const from = typeof payload.from === 'string' ? payload.from.slice(0, 24) : '';
  const pic = avatarUrl(String(payload.avatar || '')) ? String(payload.avatar) : '';
  const friend = data.friends.find((item) => item.nostrPub === pub);
  if (!friend) {
    // A stranger can only be asking, or answering a request I sent. Anything
    // else from someone who is not a friend is dropped.
    if (payload.type === 'request') {
      if (data.outgoing.some((request) => request.pub === pub)) acceptRequest(pub, from);
      else noteIncoming(pub, from, Number(payload.at) || Date.now(), pic);
    } else if (payload.type === 'accept' && data.outgoing.some((request) => request.pub === pub)) {
      addFriend({ name: from || 'Friend', nostrPub: pub, avatar: pic });
      data.outgoing = data.outgoing.filter((request) => request.pub !== pub);
      save();
      emit();
    }
    return;
  }
  if (from) friend.name = from;
  if (payload.type === 'invite') {
    addInvite(friend, String(payload.id || ''), String(payload.code || ''), Number(payload.at) || Date.now());
  } else if (payload.type === 'dm') {
    const id = String(payload.id || '');
    const text = String(payload.text || '').trim().slice(0, 500);
    if (!text || !id || seenHas('dm:' + id)) return;
    addSeen('dm:' + id);
    save();
    const at = Number(payload.at) || Date.now();
    pushMessage(friend, { id, mine: false, text, at, via: 'mailbox' });
    announce({ kind: 'message', friend, text }, at);
  }
}

function handlePresence(event: any): void {
  const friend = data.friends.find((item) => item.nostrPub === event.pubkey);
  if (!friend) return;
  const name = String(event.content || '').trim().slice(0, 24);
  const changed = !friend.online || (name !== '' && name !== friend.name);
  friend.lastSeen = Date.now();
  friend.online = true;
  if (name) friend.name = name;
  if (changed) {
    save();
    emit();
  }
}

/** (Re)asks one relay who of the friends is online. Same sub id replaces. */
function subscribePresence(socket: WebSocket): void {
  const authors = data.friends.map((friend) => friend.nostrPub);
  if (!authors.length) return;
  try {
    socket.send(JSON.stringify(['REQ', 'p2pawn-presence', { kinds: [20001], authors }]));
  } catch (error) {
    // The close handler reconnects.
  }
}

function refreshPresenceSubs(): void {
  sockets.forEach((socket) => {
    if (socket.readyState === 1) subscribePresence(socket);
  });
}

function connectRelay(url: string, pubkey: string): void {
  if (!serviceStarted) return;
  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch (error) {
    window.setTimeout(() => connectRelay(url, pubkey), 10000);
    return;
  }
  sockets.push(socket);
  socket.onopen = () => {
    try {
      socket.send(JSON.stringify(['REQ', 'p2pawn-friends', { kinds: [1059], '#p': [pubkey] }]));
    } catch (error) {
      // The close handler reconnects.
    }
    subscribePresence(socket);
  };
  socket.onmessage = (message) => {
    try {
      const data = JSON.parse(String((message as any).data));
      if (Array.isArray(data) && data[0] === 'EVENT') {
        if (data[1] === 'p2pawn-presence') handlePresence(data[2]);
        else void handleWrap(data[2]);
      }
    } catch (error) {
      // Ignore anything that is not a relay event.
    }
  };
  socket.onclose = () => {
    sockets = sockets.filter((item) => item !== socket);
    if (serviceStarted) window.setTimeout(() => connectRelay(url, pubkey), 10000);
  };
  socket.onerror = () => {
    try {
      socket.close();
    } catch (error) {
      // Already closed.
    }
  };
}

async function startRelays(): Promise<void> {
  if (relaysStarted) return;
  relaysStarted = true;
  const pubkey = await myNostrPub();
  if (!pubkey || !serviceStarted) {
    relaysStarted = false;
    return;
  }
  const relays = await relayList();
  if (!serviceStarted) {
    relaysStarted = false;
    return;
  }
  relays.forEach((url) => connectRelay(url, pubkey));
}

async function publishPresence(): Promise<void> {
  const event = await signedEvent(20001, myIdentity().name, [['p2pawn', 'presence']]);
  if (!event || !serviceStarted) return;
  const relays = await relayList();
  await Promise.allSettled(relays.map((url) => publishToRelay(url, event)));
}

export function startFriends(): void {
  if (serviceStarted) return;
  serviceStarted = true;
  myIdentity();
  void startRelays();
  void publishPresence();
  presenceTimer = window.setInterval(() => void publishPresence(), PRESENCE_EVERY);
  sweepTimer = window.setInterval(() => {
    let changed = false;
    data.friends.forEach((friend) => {
      const online = friend.lastSeen > 0 && Date.now() - friend.lastSeen < ONLINE_FOR;
      if (online !== friend.online) {
        friend.online = online;
        changed = true;
      }
    });
    if (changed) {
      save();
      emit();
    }
  }, 15000);
}

export function stopFriends(): void {
  serviceStarted = false;
  relaysStarted = false;
  clearInterval(sweepTimer);
  clearInterval(presenceTimer);
  sockets.forEach((socket) => {
    try {
      socket.close();
    } catch (error) {
      // Already closed.
    }
  });
  sockets = [];
}

/** Sends a game code to a friend: at once if they are online, into their relay mailbox if away. */
export async function sendInvite(friend: Friend, code: string): Promise<boolean> {
  return sendToFriend(friend, {
    v: 1,
    type: 'invite',
    id: hex(randomBytes(8)),
    code,
    from: myIdentity().name,
    avatar: myIdentity().avatar,
    at: Date.now(),
  });
}

/** Sends a message to a friend, by the same road as an invite. */
export async function sendFriendDm(friend: Friend, text: string): Promise<boolean> {
  const clean = text.trim().slice(0, 500);
  if (!clean) return false;
  const id = hex(randomBytes(8));
  const at = Date.now();
  pushMessage(friend, { id, mine: true, text: clean, at, via: friend.online ? 'online' : 'mailbox' });
  return sendToFriend(friend, { v: 1, type: 'dm', id, text: clean, from: myIdentity().name, avatar: myIdentity().avatar, at });
}

/** Makes a fresh game code, ready to hand to sendInvite. */
export function newInviteCode(): string {
  return newRoomCode();
}

// --- Pairing: adding a friend face to face, or over a call -----------------

/** Why a code stopped waiting: nobody came in time, or this phone cannot sign. */
export type PairEnd = 'expired' | 'unavailable';

export interface Pairing {
  code: string;
  cancel: () => void;
}

function newPairCode(): string {
  const bytes = randomBytes(8);
  let code = '';
  for (let i = 0; i < bytes.length; i++) code += PAIR_ALPHABET.charAt(bytes[i] % 32);
  return code;
}

function normalizePairCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
  if (code.length !== 8) return null;
  for (let i = 0; i < code.length; i++) if (PAIR_ALPHABET.indexOf(code.charAt(i)) < 0) return null;
  return code;
}

/** The relay only ever sees this hash of the code, never the code itself. */
function pairTag(code: string): string {
  return hex(nacl.hash(utf8Encode('p2pawn/pair/v1/' + code))).slice(0, 32);
}

function runPairing(
  code: string,
  onFound: (friend: Friend) => void,
  onExpire: (reason: PairEnd) => void,
): Pairing {
  let done = false;
  let sockets: WebSocket[] = [];
  let timers: number[] = [];
  let expireTimer = 0;
  const tag = pairTag(code);

  function cleanup(): void {
    timers.forEach((timer) => clearTimeout(timer));
    timers = [];
    clearTimeout(expireTimer);
    sockets.forEach((socket) => {
      try {
        socket.close();
      } catch (error) {
        // Already closed.
      }
    });
    sockets = [];
  }

  function finish(friend: Friend): void {
    if (done) return;
    done = true;
    cleanup();
    onFound(friend);
  }

  function fail(reason: PairEnd): void {
    if (done) return;
    done = true;
    cleanup();
    onExpire(reason);
  }

  async function begin(): Promise<void> {
    const relays = await relayList();
    if (done) return;
    // A signed hello: the relay carries it, but nobody can swap in their own
    // key under my name — the event is signed by the key it claims.
    const hello = await signedEvent(20002, JSON.stringify({ name: myIdentity().name }), [['p2p-pair', tag]]);
    if (done) return;
    if (!hello) {
      // No signing library on this phone: say so, instead of claiming the code
      // went stale after a few seconds.
      fail('unavailable');
      return;
    }
    relays.forEach((url) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch (error) {
        return;
      }
      sockets.push(socket);
      socket.onopen = () => {
        try {
          socket.send(JSON.stringify(['REQ', 'p2pawn-pair', { kinds: [20002], '#p2p-pair': [tag] }]));
        } catch (error) {
          // Nothing to do; the other hellos still go out.
        }
      };
      socket.onmessage = (message) => {
        try {
          const parsed = JSON.parse(String((message as any).data));
          if (!Array.isArray(parsed) || parsed[0] !== 'EVENT') return;
          const event = parsed[2];
          if (!event || event.kind !== 20002 || !event.pubkey) return;
          if (String(event.pubkey).toLowerCase() === myIdentity().nostrPub) return;
          let name = 'Friend';
          try {
            const content = JSON.parse(String(event.content || '{}'));
            if (content && content.name) name = String(content.name).slice(0, 24);
          } catch (error) {
            // Keep the plain name.
          }
          const friend = addFriend({ name, nostrPub: String(event.pubkey) });
          if (friend) finish(friend);
        } catch (error) {
          // Ignore anything that is not a hello.
        }
      };
      socket.onerror = () => {
        try {
          socket.close();
        } catch (error) {
          // Already closed.
        }
      };
    });
    // Say hello a few times, so a relay that connects slowly still carries it
    // to a subscription that opened late.
    const shout = () => {
      if (done) return;
      sockets.forEach((socket) => {
        if (socket.readyState === 1) {
          try {
            socket.send(JSON.stringify(['EVENT', hello]));
          } catch (error) {
            // This relay just dropped; the others still carry it.
          }
        }
      });
    };
    [600, 2000, 4500, 8000, 13000].forEach((delay) => timers.push(window.setTimeout(shout, delay)));
    expireTimer = window.setTimeout(() => fail('expired'), PAIR_FOR);
  }

  void begin();

  return {
    code,
    cancel() {
      if (done) return;
      done = true;
      cleanup();
    },
  };
}

/** Shows a fresh pairing code and waits for the other phone to join with it. */
export function startPairing(onFound: (friend: Friend) => void, onExpire: (reason: PairEnd) => void): Pairing {
  return runPairing(newPairCode(), onFound, onExpire);
}

/** Joins with a pairing code the other phone is showing. Null if it is not a code. */
export function joinPairing(
  rawCode: string,
  onFound: (friend: Friend) => void,
  onExpire: (reason: PairEnd) => void,
): Pairing | null {
  const code = normalizePairCode(rawCode);
  if (!code) return null;
  return runPairing(code, onFound, onExpire);
}
