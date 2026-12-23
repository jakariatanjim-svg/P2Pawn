// Direct games over Wi-Fi or Bluetooth. The sockets live in LocalLink.java;
// this is the JavaScript end of it.
import type { Link, LinkState } from './link.ts';
import { localLink, onNative } from '../app/platform.ts';

export type NearbyKind = 'wifi' | 'bluetooth';

export interface Found {
  id: string;
  name: string;
}

export class NearbyLink implements Link {
  onMessage: (message: any) => void = () => {};
  onState: (state: LinkState) => void = () => {};
  onHosting: (info: string) => void = () => {};
  onFound: (found: Found) => void = () => {};
  onScanDone: () => void = () => {};
  onError: (message: string) => void = () => {};
  private kind: NearbyKind;
  private off: () => void;
  private target: string | null = null;
  private connected = false;
  private retry = 0;

  constructor(kind: NearbyKind) {
    this.kind = kind;
    this.off = onNative('local', (event) => this.handle(event));
  }

  host(name: string): void {
    localLink.host(this.kind, name);
  }

  scan(): void {
    localLink.scan(this.kind);
  }

  join(id: string): void {
    this.target = id;
    localLink.join(this.kind, id);
  }

  send(message: object): void {
    if (this.connected) localLink.send(JSON.stringify(message));
  }

  close(): void {
    clearTimeout(this.retry);
    this.target = null;
    this.off();
    localLink.stop();
  }

  private handle(event: any): void {
    if (event.type === 'hosting') this.onHosting(event.info);
    else if (event.type === 'found') this.onFound({ id: event.id, name: event.name });
    else if (event.type === 'scanDone') this.onScanDone();
    else if (event.type === 'connected') {
      this.connected = true;
      this.onState({ up: true, text: 'Connected' });
    } else if (event.type === 'line') {
      let message: any;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        return;
      }
      this.onMessage(message);
    } else if (event.type === 'closed') {
      this.connected = false;
      this.onState({ up: false, text: 'Connection lost · reconnecting' });
      this.reconnect();
    } else if (event.type === 'error') {
      this.connected = false;
      this.onError(event.message);
      this.onState({ up: false, text: event.message });
      this.reconnect();
    }
  }

  private reconnect(): void {
    const target = this.target;
    if (!target) return; // the host keeps listening on its own
    clearTimeout(this.retry);
    this.retry = window.setTimeout(() => localLink.join(this.kind, target), 3000);
  }
}
