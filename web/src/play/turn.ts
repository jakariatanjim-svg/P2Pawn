// Where a call may find a path, so two phones on networks that will not talk
// to each other — mobile data on both sides, a strict firewall — still meet.
//
// Direct paths are tried first. When two phones cannot reach each other, the
// sound has to go through a relay, and the relay is Metered's public Open
// Relay: its shared secret is published, so each call signs its own login
// here and no account or key of ours is needed. A login is good for twelve
// hours, and a new one is signed whenever a call starts.
//
// It is a free public service and may be slow or withdrawn without notice;
// voice.ts has a second way to carry the sound for exactly that case.

const RELAY_HOST = 'staticauth.openrelay.metered.ca';
/** Published on the relay's own page; not a secret of this app. */
const RELAY_SECRET = 'openrelayprojectsecret';
/** Names our logins at the relay, so their usage can be told apart. */
const RELAY_USER = 'p2pawn';
/** How long a signed login stands, in seconds. */
const RELAY_TTL = 12 * 60 * 60;

/** Public address servers: they only say what a phone looks like from outside. */
export const STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.nextcloud.com:443' },
];

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return window.btoa(text);
}

interface Login {
  username: string;
  credential: string;
}

/**
 * The login for this call: the relay reads the expiry from the name and
 * checks the credential is that name signed with the shared secret. Signing
 * needs Web Crypto, which a page on a plain address does not have — then only
 * direct paths are offered, rather than a login that would be refused.
 */
async function relayLogin(): Promise<Login | null> {
  const subtle = window.crypto ? window.crypto.subtle : null;
  if (!subtle || !subtle.importKey) return null;
  const expires = Math.floor(Date.now() / 1000) + RELAY_TTL;
  const username = expires + ':' + RELAY_USER;
  try {
    const key = await subtle.importKey(
      'raw',
      new TextEncoder().encode(RELAY_SECRET),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign'],
    );
    const signature = await subtle.sign('HMAC', key, new TextEncoder().encode(username));
    return { username, credential: base64(new Uint8Array(signature)) };
  } catch (error) {
    return null;
  }
}

/**
 * Every path to try, in the order the browser should prefer them: the direct
 * ones cost nothing, and the relay is only asked when they all fail. The
 * relay is offered over the ports a strict network still lets out — 80, 443,
 * and TLS on 443, which looks like ordinary browsing.
 */
export async function iceServers(): Promise<RTCIceServer[]> {
  const servers = STUN_SERVERS.slice();
  const login = await relayLogin();
  if (!login) return servers;
  servers.push({
    urls: [
      'turn:' + RELAY_HOST + ':80',
      'turn:' + RELAY_HOST + ':80?transport=tcp',
      'turn:' + RELAY_HOST + ':443',
      'turn:' + RELAY_HOST + ':443?transport=tcp',
      'turns:' + RELAY_HOST + ':443?transport=tcp',
    ],
    username: login.username,
    credential: login.credential,
  });
  return servers;
}
