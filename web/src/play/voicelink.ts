// Voice over the game's own link, for the networks a direct call cannot cross.
//
// The moves already reach the other phone — over Wi-Fi, Bluetooth, or the
// relays — so the sound can go the same way and needs nothing else: no
// address servers, no relay of its own, no path to find. The microphone is
// read in short pieces, each piece is squeezed with Opus, and the pieces ride
// the link as text. The other phone unsqueezes them and plays them a little
// behind the newest one, so a slow message never leaves a hole in the middle.
//
// Only a page with WebCodecs can do this. Where it is missing the call is
// reported unsupported, and the direct call in voice.ts is the one that runs.

const FRAME = 1024;
/** Pieces of 20 ms; small enough to keep the voice close, big enough to carry. */
const RATE = 48000;
/** What one voice stream needs. More would only add delay on a busy link. */
const BITRATE = 24000;
/** How far ahead the newest piece is played, to swallow a late message. */
const BUFFER = 0.08;

export type LinkVoiceState = 'off' | 'connecting' | 'on' | 'muted' | 'denied' | 'unsupported' | 'failed';

export interface LinkVoiceOptions {
  send: (data: any, options?: { qos?: 0 | 1 }) => void;
  isHost: boolean;
  onState: (state: LinkVoiceState) => void;
}

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return window.btoa(text);
}

function bytes(text: string): Uint8Array {
  const raw = window.atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function refused(error: unknown): boolean {
  const name = error && (error as { name?: string }).name;
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
}

export class LinkVoice {
  private readonly opts: LinkVoiceOptions;
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: any = null;
  private encoder: any = null;
  private decoder: any = null;
  private closed = false;
  private running = false;
  private muted = false;
  private started = 0;
  /** When the next piece is played, on the audio clock. */
  private nextAt = 0;
  private frames = 0;
  /** Pieces waiting for the next message out. */
  private out: Uint8Array[] = [];
  private flushTimer = 0;

  constructor(opts: LinkVoiceOptions) {
    this.opts = opts;
  }

  private setState(state: LinkVoiceState): void {
    this.opts.onState(state);
  }

  /** Both directions need WebCodecs; without it this way cannot carry sound. */
  private possible(): boolean {
    const windowAny = window as any;
    return (
      typeof windowAny.AudioEncoder === 'function' &&
      typeof windowAny.AudioDecoder === 'function' &&
      typeof windowAny.AudioData === 'function' &&
      typeof windowAny.EncodedAudioChunk === 'function' &&
      typeof AudioContext !== 'undefined'
    );
  }

  async start(): Promise<void> {
    if (this.running || this.closed) return;
    if (!this.possible()) {
      this.setState('unsupported');
      return;
    }
    this.running = true;
    this.setState('connecting');
    const windowAny = window as any;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch (error) {
      this.running = false;
      if (!this.closed) this.setState(refused(error) ? 'denied' : 'failed');
      return;
    }
    if (this.closed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    const context = new AudioContext({ sampleRate: RATE });
    this.context = context;

    this.decoder = new windowAny.AudioDecoder({
      output: (data: any) => this.heard(data),
      error: () => {
        if (!this.closed) this.setState('failed');
      },
    });
    this.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });

    this.encoder = new windowAny.AudioEncoder({
      output: (chunk: any) => this.squeezed(chunk),
      error: () => {
        if (!this.closed) this.setState('failed');
      },
    });
    this.encoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: BITRATE });

    this.source = context.createMediaStreamSource(stream);
    this.processor = context.createScriptProcessor(FRAME, 1, 1);
    this.started = Math.round(performance.now() * 1000);
    this.processor.onaudioprocess = (event: any) => this.mic(event);
    // The processor only runs while it reaches the speakers; nothing of it is
    // heard, because the gain it is wired through is silent.
    const silent = context.createGain();
    silent.gain.value = 0;
    this.source.connect(this.processor);
    this.processor.connect(silent);
    silent.connect(context.destination);
    try {
      await context.resume();
    } catch (error) {
      // A page that needs a tap resumes on the first one.
    }
    if (this.closed) {
      this.cleanup();
      return;
    }
    this.setState('on');
  }

  /** One piece of the microphone, squeezed and handed to the link. */
  private mic(event: any): void {
    if (this.closed || !this.encoder || this.muted) return;
    if (this.encoder.encodeQueueSize > 12) return; // the link is behind; drop rather than pile up
    const windowAny = window as any;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    const timestamp = this.started + Math.round(event.playbackTime * 1000000);
    try {
      const data = new windowAny.AudioData({
        format: 'f32-planar',
        sampleRate: RATE,
        numberOfFrames: copy.length,
        numberOfChannels: 1,
        timestamp,
        data: copy,
      });
      this.encoder.encode(data);
      data.close();
    } catch (error) {
      if (!this.closed) this.setState('failed');
    }
  }

  /** A squeezed piece, kept for the next message out. */
  private squeezed(chunk: any): void {
    if (this.closed) return;
    const size = chunk.byteLength;
    if (!size) return;
    try {
      const buffer = new Uint8Array(size);
      chunk.copyTo(buffer);
      this.out.push(buffer);
      this.schedule();
    } catch (error) {
      // One lost piece is a syllable, not the call.
    }
    chunk.close();
  }

  /**
   * Ten messages a second, each holding five pieces. One message per piece
   * would be fifty a second, and a relay carrying a whole game alongside
   * cannot take that: it would fall behind, then drop the connection.
   */
  private schedule(): void {
    if (this.flushTimer) return;
    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = 0;
      this.flush();
    }, 100);
  }

  /** The pieces go out as one message, each with its own length in front. */
  private flush(): void {
    const pieces = this.out;
    this.out = [];
    if (!pieces.length || this.closed) return;
    let total = 0;
    for (let i = 0; i < pieces.length; i++) total += pieces[i].length + 2;
    const joined = new Uint8Array(total);
    let at = 0;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      joined[at] = (piece.length >> 8) & 0xff;
      joined[at + 1] = piece.length & 0xff;
      joined.set(piece, at + 2);
      at += piece.length + 2;
    }
    try {
      // Sound asks for no acknowledgement: a piece that has to be resent
      // arrives too late to be heard anyway.
      this.opts.send({ kind: 'vframe', d: base64(joined) }, { qos: 0 });
    } catch (error) {
      // The link carries the next pieces; a lost syllable is not a lost call.
    }
  }

  /** The pieces from the other phone, unsqueezed and put in line to be played. */
  async handleSignal(data: any): Promise<void> {
    if (this.closed || !this.decoder) return;
    if (!data || data.kind !== 'vframe' || typeof data.d !== 'string') return;
    if (data.d.length > 20000) return; // far more than five pieces of sound
    const windowAny = window as any;
    const blob = bytes(data.d);
    let at = 0;
    while (at + 2 <= blob.length) {
      const size = (blob[at] << 8) | blob[at + 1];
      at += 2;
      if (size <= 0 || at + size > blob.length) break;
      const piece = blob.subarray(at, at + size);
      at += size;
      try {
        this.decoder.decode(new windowAny.EncodedAudioChunk({ type: 'key', timestamp: 0, data: piece }));
        this.frames++;
      } catch (error) {
        // A piece that cannot be read is dropped; the next one is a fresh start.
      }
    }
  }

  /** Played a little behind the newest piece, so a late one still fits. */
  private heard(data: any): void {
    const context = this.context;
    if (!context || this.closed) {
      data.close();
      return;
    }
    try {
      const frames = data.numberOfFrames;
      const rate = data.sampleRate || RATE;
      const copy = new Float32Array(frames);
      data.copyTo(copy, { planeIndex: 0, format: 'f32-planar' });
      if (!this.nextAt || this.nextAt < context.currentTime + 0.01) {
        this.nextAt = context.currentTime + BUFFER;
      }
      if (this.nextAt > context.currentTime + 0.6) {
        // Far behind: skip ahead instead of playing a growing queue of old sound.
        this.nextAt = context.currentTime + BUFFER;
        return;
      }
      const buffer = context.createBuffer(1, frames, rate);
      buffer.copyToChannel(copy, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.start(this.nextAt);
      this.nextAt += frames / rate;
    } catch (error) {
      // Nothing to salvage from a piece that will not play.
    } finally {
      data.close();
    }
  }

  /** Whether the other phone has been heard at all. */
  receiving(): boolean {
    return this.frames > 0;
  }

  /** Opens or closes the microphone; says which way, so a held button and a
      tapped one cannot disagree about it. */
  setMuted(muted: boolean): void {
    if (!this.stream) return;
    const tracks = this.stream.getAudioTracks();
    if (!tracks.length) return;
    this.muted = muted;
    tracks.forEach((track) => {
      track.enabled = !muted;
    });
    this.setState(muted ? 'muted' : 'on');
  }

  async restart(): Promise<void> {
    this.cleanup();
    this.running = false;
    await this.start();
  }

  stop(): void {
    this.closed = true;
    this.cleanup();
    this.setState('off');
  }

  private cleanup(): void {
    this.running = false;
    if (this.flushTimer) window.clearTimeout(this.flushTimer);
    this.flushTimer = 0;
    this.out = [];
    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch (error) {
        // Already away.
      }
      this.processor = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch (error) {
        // Already away.
      }
      this.source = null;
    }
    if (this.encoder) {
      try {
        this.encoder.close();
      } catch (error) {
        // Already closed.
      }
      this.encoder = null;
    }
    if (this.decoder) {
      try {
        this.decoder.close();
      } catch (error) {
        // Already closed.
      }
      this.decoder = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.context) {
      const context = this.context;
      this.context = null;
      context.close().catch(() => {});
    }
    this.nextAt = 0;
  }
}
