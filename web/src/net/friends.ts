// Friends, kept on this device only. A friend is added once with a friend
// code (copy, share or paste), then presence and game invites travel over a
// private topic on the same public MQTT relays as a game. When a friend is
// away, the same invite or message goes into their encrypted Nostr mailbox
// instead, so it is waiting when they next open the app.
import nacl from 'tweetnacl';
import { readJson, settings, writeJson } from '../app/store.ts';
import { base64url, hex, randomBytes, utf8Decode, utf8Encode } from '../app/util.ts';
import { http } from '../app/platform.ts';
import { newRoomCode, normalizeCode, RelayLink } from './relay.ts';

export interface FriendIdentity {
  name: string;
  boxPub: string;
  boxSec: string;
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
  id: string;
  name: string;
  boxPub: string;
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

interface Data {
  identity: FriendIdentity | null;
  friends: Friend[];
  seen: string[];
  invites: GameInvite[];
}

const KEY = 'p2pawn.friends.v1';
const LIST_URL = 'https://raw.githubusercontent.com/jakariatanjim-svg/P2Pawn/main/relays.json';
const PAIR_RELAYS: string[][] = [['wss://broker.emqx.io:8084/mqtt'], ['wss://broker.hivemq.com:8884/mqtt']];
const MAILBOX_FALLBACK = [
  'wss://nos.lol',
  'wss://nostr.mom',
  'wss://relay.nos.social',
  'wss://nostr.data.haus',
  'wss://relay.primal.net',
];
const INVITE_FOR = 3 * 60 * 60 * 1000;

let data: Data = readJson<Data>(KEY, { identity: null, friends: [], seen: [], invites: [] });
let serviceStarted = false;
let mailboxStarted = false;
let sweepTimer = 0;
let sockets: WebSocket[] = [];

interface Pair {
  link: RelayLink;
  timer: number;
}
let pairs: { [id: string]: Pair } = {};

const listeners: Array<() => void> = [];

function save(): void {
  writeJson(KEY, data);
}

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
  if (!data.identity) {
    const box = nacl.box.keyPair();
    data.identity = {
      name: settings.name || 'Player',
      boxPub: hex(box.publicKey),
      boxSec: hex(box.secretKey),
      nostrSec: hex(randomBytes(32)),
      nostrPub: '',
    };
    save();
  }
  return data.identity;
}

// The Nostr library is loaded only when the mailbox is used, so phones whose
// WebView is too old for it still get presence and invites over MQTT.
interface NostrPure {
  getPublicKey: (secret: Uint8Array) => string;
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
  if (!(await loadNostr()) || !nostrPure) return '';
  const secret = hexBytes(identity.nostrSec);
  if (!secret) return '';
  identity.nostrPub = nostrPure.getPublicKey(secret);
  save();
  return identity.nostrPub;
}

export async function myFriendCode(): Promise<string> {
  const identity = myIdentity();
  if (settings.name) identity.name = settings.name;
  const payload = utf8Encode(
    JSON.stringify({ v: 1, name: identity.name, box: identity.boxPub, nostr: await myNostrPub() }),
  );
  return 'P2P1.' + base64url(payload);
}

export function parseFriendCode(
  text: string,
): { name: string; boxPub: string; nostrPub: string } | null {
  try {
    let body = text.trim();
    const at = body.indexOf('P2P1.');
    if (at >= 0) body = body.slice(at + 5);
    body = body.replace(/\s+/g, '');
    const obj = JSON.parse(utf8Decode(base64decode(body)));
    if (!obj || obj.v !== 1) return null;
    const boxPub = String(obj.box || '').toLowerCase();
    const nostrPub = String(obj.nostr || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(boxPub) || !/^[0-9a-f]{64}$/.test(nostrPub)) return null;
    return { name: String(obj.name || 'Friend').slice(0, 24), boxPub, nostrPub };
  } catch (error) {
    return null;
  }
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

export function addFriend(parsed: { name: string; boxPub: string; nostrPub: string }): Friend | null {
  const identity = myIdentity();
  if (parsed.boxPub === identity.boxPub) return null;
  const existing = data.friends.find((friend) => friend.boxPub === parsed.boxPub);
  if (existing) {
    if (!existing.nostrPub && parsed.nostrPub) existing.nostrPub = parsed.nostrPub;
    save();
    emit();
    return existing;
  }
  const friend: Friend = {
    id: parsed.boxPub,
    name: parsed.name || 'Friend',
    boxPub: parsed.boxPub,
    nostrPub: parsed.nostrPub,
    addedAt: Date.now(),
    online: false,
    lastSeen: 0,
    messages: [],
  };
  data.friends.push(friend);
  save();
  emit();
  if (serviceStarted) connectPair(friend);
  return friend;
}

export function removeFriend(id: string): void {
  const pair = pairs[id];
  if (pair) {
    clearInterval(pair.timer);
    pair.link.close();
    delete pairs[id];
  }
  data.friends = data.friends.filter((friend) => friend.id !== id);
  data.invites = data.invites.filter((invite) => invite.friendId !== id);
  save();
  emit();
}

function pushMessage(friend: Friend, message: FriendMessage): void {
  friend.messages.push(message);
  if (friend.messages.length > 100) friend.messages.splice(0, friend.messages.length - 100);
  save();
  emit();
}

function publishPresence(friend: Friend): void {
  const pair = pairs[friend.id];
  if (!pair) return;
  pair.link.send(
    { t: 'presence', name: settings.name || myIdentity().name, at: Date.now(), device: myIdentity().boxPub },
    true,
  );
}

function handlePairMessage(friend: Friend, message: any): void {
  if (!message || typeof message !== 'object') return;
  if (message.t === 'presence') {
    if (message.device && message.device === myIdentity().boxPub) return;
    const at = Number(message.at);
    if (!at || at < friend.lastSeen) return;
    friend.lastSeen = at;
    friend.online = Date.now() - at < 45000;
    if (typeof message.name === 'string' && message.name) friend.name = message.name.slice(0, 24);
    save();
    emit();
  } else if (message.t === 'invite') {
    addInvite(friend, String(message.id || ''), String(message.code || ''), Number(message.at) || Date.now());
  } else if (message.t === 'dm') {
    const id = String(message.id || '');
    const text = String(message.text || '').trim().slice(0, 500);
    if (!text || !id || seenHas('dm:' + id)) return;
    addSeen('dm:' + id);
    pushMessage(friend, {
      id,
      mine: false,
      text,
      at: Number(message.at) || Date.now(),
      via: 'online',
    });
  }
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
}

function connectPair(friend: Friend): void {
  if (pairs[friend.id]) return;
  const identity = myIdentity();
  const friendPub = hexBytes(friend.boxPub);
  const ownSec = hexBytes(identity.boxSec);
  if (!friendPub || !ownSec) return;
  const shared = nacl.box.before(friendPub, ownSec);
  const digest = nacl.hash(utf8Encode('p2pawn/friend/v1/' + hex(shared)));
  const link = new RelayLink('', {
    key: digest.subarray(0, 32),
    topic: 'p2pawn/friend/v1/' + hex(digest.subarray(32, 48)),
    relays: PAIR_RELAYS,
  });
  link.onMessage = (message) => handlePairMessage(friend, message);
  const pair: Pair = { link, timer: 0 };
  pairs[friend.id] = pair;
  link.start();
  publishPresence(friend);
  pair.timer = window.setInterval(() => publishPresence(friend), 20000);
}

let mailboxPromise: Promise<string[]> | null = null;

function mailboxRelays(): Promise<string[]> {
  if (!mailboxPromise) {
    const call = http(LIST_URL);
    const timer = setTimeout(() => call.cancel(), 5000);
    mailboxPromise = call.done.then(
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
  return mailboxPromise;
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

async function sendMailbox(friend: Friend, payload: object): Promise<boolean> {
  if (!friend.nostrPub || !(await loadNostr()) || !nostrGift) return false;
  const secret = hexBytes(myIdentity().nostrSec);
  if (!secret) return false;
  let wrap: any;
  try {
    wrap = nostrGift.wrapEvent(
      {
        kind: 14,
        tags: [['p', friend.nostrPub]],
        content: JSON.stringify(payload),
        created_at: Math.floor(Date.now() / 1000),
      },
      secret,
      friend.nostrPub,
    );
  } catch (error) {
    return false;
  }
  const relays = await mailboxRelays();
  const results = await Promise.allSettled(relays.map((url) => publishToRelay(url, wrap)));
  return results.some((result) => result.status === 'fulfilled');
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
  const friend = data.friends.find((item) => item.nostrPub === rumor.pubkey);
  if (!friend) return;
  let payload: any;
  try {
    payload = JSON.parse(rumor.content);
  } catch (error) {
    return;
  }
  if (!payload || payload.v !== 1) return;
  if (payload.type === 'invite') {
    addInvite(friend, String(payload.id || ''), String(payload.code || ''), Number(payload.at) || Date.now());
  } else if (payload.type === 'dm') {
    const id = String(payload.id || '');
    const text = String(payload.text || '').trim().slice(0, 500);
    if (!text || !id || seenHas('dm:' + id)) return;
    addSeen('dm:' + id);
    pushMessage(friend, { id, mine: false, text, at: Number(payload.at) || Date.now(), via: 'mailbox' });
  }
}

function connectMailbox(url: string, pubkey: string): void {
  if (!serviceStarted) return;
  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch (error) {
    window.setTimeout(() => connectMailbox(url, pubkey), 10000);
    return;
  }
  sockets.push(socket);
  socket.onopen = () => {
    try {
      socket.send(JSON.stringify(['REQ', 'p2pawn-friends', { kinds: [1059], '#p': [pubkey] }]));
    } catch (error) {
      // The close handler reconnects.
    }
  };
  socket.onmessage = (message) => {
    try {
      const data = JSON.parse(String((message as any).data));
      if (Array.isArray(data) && data[0] === 'EVENT') void handleWrap(data[2]);
    } catch (error) {
      // Ignore anything that is not a relay event.
    }
  };
  socket.onclose = () => {
    sockets = sockets.filter((item) => item !== socket);
    if (serviceStarted) window.setTimeout(() => connectMailbox(url, pubkey), 10000);
  };
  socket.onerror = () => {
    try {
      socket.close();
    } catch (error) {
      // Already closed.
    }
  };
}

async function startMailbox(): Promise<void> {
  if (mailboxStarted) return;
  mailboxStarted = true;
  const pubkey = await myNostrPub();
  if (!pubkey || !serviceStarted) {
    mailboxStarted = false;
    return;
  }
  const relays = await mailboxRelays();
  if (!serviceStarted) {
    mailboxStarted = false;
    return;
  }
  relays.forEach((url) => connectMailbox(url, pubkey));
}

export function startFriends(): void {
  if (serviceStarted) return;
  serviceStarted = true;
  myIdentity();
  data.friends.forEach((friend) => connectPair(friend));
  sweepTimer = window.setInterval(() => {
    let changed = false;
    data.friends.forEach((friend) => {
      const online = friend.lastSeen > 0 && Date.now() - friend.lastSeen < 45000;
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
  void startMailbox();
}

export function stopFriends(): void {
  serviceStarted = false;
  mailboxStarted = false;
  clearInterval(sweepTimer);
  Object.keys(pairs).forEach((id) => {
    clearInterval(pairs[id].timer);
    pairs[id].link.close();
  });
  pairs = {};
  sockets.forEach((socket) => {
    try {
      socket.close();
    } catch (error) {
      // Already closed.
    }
  });
  sockets = [];
}

/** Sends a game code to a friend, online now or into their mailbox for later. */
export async function sendInvite(friend: Friend, code: string): Promise<boolean> {
  const payload = {
    v: 1,
    type: 'invite',
    id: hex(randomBytes(8)),
    code,
    from: settings.name || myIdentity().name,
    at: Date.now(),
  };
  let sent = false;
  const pair = pairs[friend.id];
  if (pair && pair.link.connected()) {
    pair.link.send(payload);
    sent = true;
  }
  const boxed = await sendMailbox(friend, payload);
  return sent || boxed;
}

/** Sends a message to a friend, online now or into their mailbox for later. */
export async function sendFriendDm(friend: Friend, text: string): Promise<boolean> {
  const clean = text.trim().slice(0, 500);
  if (!clean) return false;
  const id = hex(randomBytes(8));
  const at = Date.now();
  const pair = pairs[friend.id];
  if (friend.online && pair && pair.link.connected()) {
    pair.link.send({ t: 'dm', id, text: clean, at });
    pushMessage(friend, { id, mine: true, text: clean, at, via: 'online' });
    return true;
  }
  pushMessage(friend, { id, mine: true, text: clean, at, via: 'mailbox' });
  return sendMailbox(friend, { v: 1, type: 'dm', id, text: clean, at });
}

/** Makes a fresh game code, ready to hand to sendInvite. */
export function newInviteCode(): string {
  return newRoomCode();
}
