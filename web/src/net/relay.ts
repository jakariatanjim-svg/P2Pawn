// Friend games over public MQTT relays. Both phones connect to every relay in the
// list, so a game survives one of them going down. Messages are end-to-end
// encrypted with a key made from the game code: relays only see noise.
import MQTT from 'paho-mqtt';
import nacl from 'tweetnacl';
import type { Link, LinkState } from './link.ts';
import { http } from '../app/platform.ts';
import { hex, randomBytes, utf8Decode, utf8Encode } from '../app/util.ts';

// Edit relays.json on GitHub to change relays without releasing a new version.
const LIST_URL = 'https://raw.githubusercontent.com/jakariatanjim-svg/P2Pawn/main/relays.json';

// Each relay: its secure address first, then a plain one for old phones whose
// certificate store is out of date. Messages are encrypted either way.
const BUILT_IN: string[][] = [
  ['wss://broker.emqx.io:8084/mqtt', 'ws://broker.emqx.io:8083/mqtt'],
  ['wss://broker.hivemq.com:8884/mqtt', 'ws://broker.hivemq.com:8000/mqtt'],
  ['wss://test.mosquitto.org:8081/', 'ws://test.mosquitto.org:8080/'],
];

// Crockford base32: no I, L, O or U, so codes are easy to read out loud.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function grouped(code: string): string {
  return code.slice(0, 4) + '-' + code.slice(4, 8) + '-' + code.slice(8);
}

export function newRoomCode(): string {
  const bytes = randomBytes(12);
  let code = '';
  for (let i = 0; i < bytes.length; i++) code += ALPHABET.charAt(bytes[i] % 32);
  return grouped(code);
}

export function normalizeCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
  if (code.length !== 12) return null;
  for (let i = 0; i < code.length; i++) if (ALPHABET.indexOf(code.charAt(i)) < 0) return null;
  return grouped(code);
}

let listPromise: Promise<string[][]> | null = null;

function relayList(): Promise<string[][]> {
  if (listPromise) return listPromise;
  const call = http(LIST_URL);
  const timer = setTimeout(() => call.cancel(), 5000);
  listPromise = call.done.then(
    (response) => {
      clearTimeout(timer);
      try {
        const list: string[][] = JSON.parse(response.body).relays.filter(
          (urls: any) => Array.isArray(urls) && urls.every((url: any) => /^wss?:\/\//.test(url)),
        );
        return response.status === 200 && list.length ? list : BUILT_IN;
      } catch (error) {
        return BUILT_IN;
      }
    },
    () => {
      clearTimeout(timer);
      return BUILT_IN;
    },
  );
  return listPromise;
}

export class RelayLink implements Link {
  onMessage: (message: any) => void = () => {};
  onState: (state: LinkState) => void = () => {};
  private key: Uint8Array;
  private topic: string;
  private sender = hex(randomBytes(6));
  private sequence = 0;
  private seen: string[] = [];
  private clients: Array<any> = [];
  private closed = false;
  private readonly relays: string[][] | null;

  constructor(code: string, options?: { key: Uint8Array; topic: string; relays?: string[][] }) {
    if (options) {
      this.key = options.key;
      this.topic = options.topic;
      this.relays = options.relays || null;
    } else {
      const digest = nacl.hash(utf8Encode('p2pawn/v1/' + code));
      this.key = digest.subarray(0, 32);
      this.topic = 'p2pawn/v1/' + hex(digest.subarray(32, 48));
      this.relays = null;
    }
  }

  start(): void {
    this.report();
    const list = this.relays ? Promise.resolve(this.relays) : relayList();
    list.then((urls) => urls.forEach((item, index) => this.connect(index, item, 0)));
  }

  connected(): boolean {
    return this.clients.filter(Boolean).length > 0;
  }

  send(message: object, options: { qos?: 0 | 1; retained?: boolean } = {}): void {
    const retained = !!options.retained;
    const qos = options.qos === 0 ? 0 : 1;
    const envelope = Object.assign({}, message, { s: this.sender, n: ++this.sequence });
    const nonce = randomBytes(24);
    const box = nacl.secretbox(utf8Encode(JSON.stringify(envelope)), nonce, this.key);
    const payload = new Uint8Array(nonce.length + box.length);
    payload.set(nonce);
    payload.set(box, nonce.length);
    this.clients.forEach((client) => {
      if (!client) return;
      try {
        const packet = new MQTT.Message(payload);
        packet.destinationName = this.topic;
        packet.qos = qos;
        packet.retained = retained;
        client.send(packet);
      } catch (error) {
        // This relay just dropped; the others still carry the message.
      }
    });
  }

  close(): void {
    this.closed = true;
    this.clients.forEach((client) => {
      try {
        if (client) client.disconnect();
      } catch (error) {
        // Already disconnected.
      }
    });
    this.clients = [];
  }

  private connect(index: number, urls: string[], attempt: number): void {
    if (this.closed) return;
    const retry = (next: number) => {
      if (this.closed) return;
      const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(5, next)));
      setTimeout(() => this.connect(index, urls, next), delay);
    };
    let client: any;
    try {
      client = new MQTT.Client(urls[attempt % urls.length], 'p2p' + hex(randomBytes(8)));
      client.onMessageArrived = (packet: any) => this.receive(packet.payloadBytes);
      client.onConnectionLost = () => {
        this.clients[index] = null;
        this.report();
        retry(attempt);
      };
      client.connect({
        timeout: 10,
        keepAliveInterval: 30,
        cleanSession: true,
        mqttVersion: 4,
        onSuccess: () => {
          if (this.closed) {
            client.disconnect();
            return;
          }
          client.subscribe(this.topic, {
            qos: 1,
            onSuccess: () => {
              this.clients[index] = client;
              this.report();
            },
          });
        },
        onFailure: () => retry(attempt + 1),
      });
    } catch (error) {
      retry(attempt + 1); // e.g. a plain address is not allowed from a secure page
    }
  }

  private receive(payload: Uint8Array): void {
    if (this.closed || payload.length < 40) return;
    const data = nacl.secretbox.open(payload.subarray(24), payload.subarray(0, 24), this.key);
    if (!data) return;
    let message: any;
    try {
      message = JSON.parse(utf8Decode(data));
    } catch (error) {
      return;
    }
    if (message.s === this.sender) return;
    const id = message.s + ':' + message.n;
    if (this.seen.indexOf(id) >= 0) return; // the same message from another relay
    this.seen.push(id);
    if (this.seen.length > 300) this.seen.shift();
    this.onMessage(message);
  }

  private report(): void {
    const connected = this.clients.filter(Boolean).length;
    this.onState({
      up: connected > 0,
      text: connected ? 'Connected' : 'Connecting…',
    });
  }
}
