// The Lichess Board API (https://lichess.org/api#tag/Board). Players sign in with
// their own account; P2Pawn only ever sends the moves they make.
import { APP_VERSION, http, isApp, openUrl, type HttpCall } from '../app/platform.ts';
import { readJson, removeKey, writeJson } from '../app/store.ts';
import { base64url, formEncode, queryParam, randomBytes, sha256, utf8Encode } from '../app/util.ts';

const BASE = 'https://lichess.org';
const CLIENT_ID = 'io.github.jakariatanjim_svg.p2pawn';
// Lichess only accepts custom schemes in reverse-domain notation, with a dot.
const APP_REDIRECT = 'io.github.jakariatanjim-svg.p2pawn://oauth';
const SCOPES = 'board:play challenge:write';
const TOKEN_KEY = 'p2pawn.lichess.token';
const LOGIN_KEY = 'p2pawn.lichess.login';

export const TOKEN_PAGE =
  BASE + '/account/oauth/token/create?scopes[]=board:play&scopes[]=challenge:write&description=P2Pawn';

export function token(): string | null {
  return readJson<string | null>(TOKEN_KEY, null);
}

export function setToken(value: string | null): void {
  if (value) writeJson(TOKEN_KEY, value);
  else removeKey(TOKEN_KEY);
}

export interface LichessError extends Error {
  status?: number;
}

function failure(status: number, body: string): LichessError {
  let message = 'Lichess could not do that';
  if (status === 401) message = 'Please log in to Lichess again';
  else if (status === 429) message = 'Lichess asks for a pause. Try again in a minute';
  else {
    try {
      const data = JSON.parse(body);
      if (typeof data.error === 'string') message = data.error;
      else if (typeof data.error_description === 'string') message = data.error_description;
    } catch (error) {
      // Not JSON; keep the general message.
    }
  }
  const error: LichessError = new Error(message);
  error.status = status;
  return error;
}

interface CallOptions {
  method?: string;
  form?: { [key: string]: string | number | boolean };
  onEvent?: (event: any) => void;
}

function call(path: string, options: CallOptions = {}): HttpCall {
  const headers: { [name: string]: string } = { Accept: options.onEvent ? 'application/x-ndjson' : 'application/json' };
  const key = token();
  if (key) headers.Authorization = 'Bearer ' + key;
  if (options.form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  // Browsers do not let pages set this; the app can, as Lichess asks.
  if (isApp) headers['User-Agent'] = 'P2Pawn/' + APP_VERSION + ' (+https://github.com/jakariatanjim-svg/P2Pawn)';
  const onEvent = options.onEvent;
  return http(BASE + path, {
    method: options.method,
    headers,
    body: options.form ? formEncode(options.form) : undefined,
    onLine: onEvent
      ? (line) => {
          let event: any;
          try {
            event = JSON.parse(line);
          } catch (error) {
            return;
          }
          onEvent(event);
        }
      : undefined,
  });
}

/** Resolves when a stream ends; rejects on network or HTTP errors. */
export function finished(stream: HttpCall): Promise<void> {
  return stream.done.then((response) => {
    if (response.status >= 400) {
      if (response.status === 401) setToken(null);
      throw failure(response.status, response.body);
    }
  });
}

function request(path: string, options: CallOptions = {}): Promise<any> {
  return call(path, options).done.then((response) => {
    if (response.status >= 400) {
      if (response.status === 401) setToken(null);
      throw failure(response.status, response.body);
    }
    return response.body ? JSON.parse(response.body) : null;
  });
}

// ---------------------------------------------------------------- Sign in (OAuth 2 with PKCE)

export function login(): void {
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(16));
  const redirect = isApp ? APP_REDIRECT : location.origin + location.pathname;
  writeJson(LOGIN_KEY, { verifier, state, redirect });
  const url =
    BASE +
    '/oauth?' +
    formEncode({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: redirect,
      scope: SCOPES,
      state,
      code_challenge_method: 'S256',
      code_challenge: base64url(sha256(utf8Encode(verifier))),
    });
  if (isApp) openUrl(url);
  else location.href = url;
}

/** Handles the address Lichess sends the player back to. */
export function finishLogin(url: string): Promise<boolean> {
  const saved = readJson<{ verifier: string; state: string; redirect: string } | null>(LOGIN_KEY, null);
  const code = queryParam(url, 'code');
  if (!saved || queryParam(url, 'state') !== saved.state) return Promise.resolve(false);
  removeKey(LOGIN_KEY);
  if (!code) return Promise.resolve(false); // the player said no
  setToken(null);
  return request('/api/token', {
    method: 'POST',
    form: {
      grant_type: 'authorization_code',
      code,
      code_verifier: saved.verifier,
      redirect_uri: saved.redirect,
      client_id: CLIENT_ID,
    },
  }).then((data) => {
    setToken(data.access_token);
    return true;
  });
}

export function logout(): Promise<void> {
  return request('/api/token', { method: 'DELETE' }).then(
    () => setToken(null),
    () => setToken(null),
  );
}

// ---------------------------------------------------------------- Account and games

export const account = (): Promise<{ id: string; username: string }> => request('/api/account');

export const playing = (): Promise<{ nowPlaying: any[] }> => request('/api/account/playing');

export const events = (onEvent: (event: any) => void): HttpCall => call('/api/stream/event', { onEvent });

/** Looks for a random opponent for as long as the stream stays open. */
export function seek(base: number, inc: number, rated: boolean): HttpCall {
  return call('/api/board/seek', {
    method: 'POST',
    form: { time: base / 60, increment: inc, rated, variant: 'standard' },
    onEvent: () => {},
  });
}

export function challenge(
  user: string,
  base: number,
  inc: number,
  rated: boolean,
  onEvent: (event: any) => void,
): HttpCall {
  return call('/api/challenge/' + encodeURIComponent(user), {
    method: 'POST',
    form: { 'clock.limit': base, 'clock.increment': inc, rated, color: 'random', keepAliveStream: true },
    onEvent,
  });
}

function post(path: string): Promise<any> {
  return request(path, { method: 'POST' });
}

export const acceptChallenge = (id: string) => post('/api/challenge/' + id + '/accept');
export const declineChallenge = (id: string) => post('/api/challenge/' + id + '/decline');

export const gameStream = (id: string, onEvent: (event: any) => void): HttpCall =>
  call('/api/board/game/stream/' + id, { onEvent });

export const sendMove = (id: string, uci: string) => post('/api/board/game/' + id + '/move/' + uci);
export const resignGame = (id: string) => post('/api/board/game/' + id + '/resign');
export const abortGame = (id: string) => post('/api/board/game/' + id + '/abort');
export const answerDraw = (id: string, yes: boolean) => post('/api/board/game/' + id + '/draw/' + (yes ? 'yes' : 'no'));
export const claimVictory = (id: string) => post('/api/board/game/' + id + '/claim-victory');
