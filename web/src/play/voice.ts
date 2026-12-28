// Voice during a friend game. The other phone is reached over the game's own
// encrypted link: the host sends the offer, the guest answers, and ICE
// candidates follow the same way. Media goes phone to phone when their
// networks allow a direct path, found with public STUN servers.
import { requestMicPermission } from '../app/platform.ts';
import { iceServers } from './turn.ts';
import { LinkVoice } from './voicelink.ts';

export type VoiceState = 'off' | 'connecting' | 'on' | 'muted' | 'denied' | 'unsupported' | 'failed';

interface VoiceOptions {
  send: (data: any, options?: { qos?: 0 | 1 }) => void;
  isHost: boolean;
  onState: (state: VoiceState) => void;
}

/** A refusal that really means permission, not a microphone the phone could not open. */
function refused(error: unknown): boolean {
  const name = error && (error as { name?: string }).name;
  return name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError';
}

function denied(): Error {
  const error = new Error('Microphone denied');
  error.name = 'NotAllowedError';
  return error;
}

/**
 * Opens the microphone. The processed stream is asked for first, because it is
 * what a call wants; a phone that cannot route it still gets a plain capture
 * rather than a refusal on screen.
 */
async function capture(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch (error) {
    if (refused(error)) throw error;
    return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  }
}

/** How long a path is given to open before it is tried again. */
const CONNECT_TIMEOUT = 20000;
/** Tries on its own, then the player is told it did not work. */
const MAX_RESTARTS = 3;
/** What a voice call needs; more than this is battery for no gain. */
const VOICE_BITRATE = 32000;

export class VoiceChat {
  private readonly opts: VoiceOptions;
  private readonly audio = document.createElement('audio') as HTMLAudioElement;
  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private pending: any[] = [];
  private iceQueue: RTCIceCandidateInit[] = [];
  private starting = false;
  private closed = false;
  private timer = 0;
  private restarts = 0;
  /** The second way to carry the sound, started when no path can be found. */
  private link: LinkVoice | null = null;

  constructor(opts: VoiceOptions) {
    this.opts = opts;
    // Android plays what is in the page; an element that was never attached
    // is not reliably heard, so it goes in, invisible.
    this.audio.autoplay = true;
    this.audio.setAttribute('playsinline', '');
    this.audio.style.display = 'none';
    document.body.appendChild(this.audio);
  }

  /** Sound starts by itself; a page that is not allowed yet opens on a tap. */
  private play(): void {
    const played = this.audio.play();
    if (!played) return;
    played.catch(() => {
      document.addEventListener('pointerdown', () => this.play(), { once: true });
    });
  }

  private setState(state: VoiceState): void {
    this.opts.onState(state);
  }

  private supported(): boolean {
    return (
      typeof RTCPeerConnection !== 'undefined' &&
      typeof RTCSessionDescription !== 'undefined' &&
      !!navigator.mediaDevices &&
      !!navigator.mediaDevices.getUserMedia
    );
  }

  async start(): Promise<void> {
    if (this.pc || this.starting || this.closed || this.link) return;
    this.restarts = 0;
    if (!this.supported()) {
      this.setState('unsupported');
      return;
    }
    this.starting = true;
    this.setState('connecting');
    let stream: MediaStream;
    try {
      if (!(await requestMicPermission())) throw denied();
      stream = await capture();
    } catch (error) {
      this.starting = false;
      // Only a real refusal is called one; a microphone the phone could not
      // open says so, so the player knows to try again instead of hunting
      // through settings for a permission that is already given.
      if (!this.closed) this.setState(refused(error) ? 'denied' : 'failed');
      return;
    }
    if (this.closed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const pc = new RTCPeerConnection({
      iceServers: await iceServers(),
      // Candidates gathered before they are needed, so the path is found sooner.
      iceCandidatePoolSize: 2,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    this.pc = pc;
    this.stream = stream;
    pc.onicecandidate = (event) => {
      if (event.candidate && !this.closed) {
        this.opts.send({ kind: 'ice', candidate: event.candidate.toJSON() });
      }
    };
    pc.ontrack = (event) => {
      // A microphone put on the call later arrives with no stream of its own,
      // so the sound is given one here; otherwise the other phone is silent.
      this.audio.srcObject = event.streams[0] || new MediaStream([event.track]);
      this.play();
    };
    pc.onconnectionstatechange = () => {
      if (this.closed || this.pc !== pc) return;
      if (pc.connectionState === 'connected') {
        this.restarts = 0;
        this.clearTimer();
        const muted = !!this.stream && this.stream.getAudioTracks().some((track) => !track.enabled);
        this.setState(muted ? 'muted' : 'on');
      } else if (pc.connectionState === 'disconnected') {
        // A short break often heals by itself; the watchdog waits before acting.
        this.setState('connecting');
        this.watch();
      } else if (pc.connectionState === 'failed') {
        this.revive();
      }
    };
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    this.tune();
    this.watch();
    this.starting = false;
    const queued = this.pending;
    this.pending = [];
    queued.forEach((signal) => void this.handleSignal(signal));
    if (this.opts.isHost && !queued.some((signal) => signal && signal.kind === 'offer')) {
      await this.negotiate(false);
    }
  }

  /** A fresh offer, with a new set of network paths when the old one died. */
  private async negotiate(restart: boolean): Promise<void> {
    const pc = this.pc;
    if (!pc || this.closed) return;
    try {
      const offer = await pc.createOffer(restart ? { iceRestart: true } : undefined);
      if (this.closed || this.pc !== pc) return;
      await pc.setLocalDescription(offer);
      if (!this.closed) this.opts.send({ kind: 'offer', description: pc.localDescription });
    } catch (error) {
      if (!this.closed) this.setState('failed');
    }
  }

  /** A path that has not opened in time is tried again, then said plainly. */
  private watch(): void {
    this.clearTimer();
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (this.closed || (this.pc && this.pc.connectionState === 'connected')) return;
      this.revive();
      // One last look, then the other way of carrying the sound.
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        if (this.closed || (this.pc && this.pc.connectionState === 'connected')) return;
        this.useLink();
      }, 10000);
    }, CONNECT_TIMEOUT);
  }

  /**
   * Tries the call again. Only the host can start a new offer, so a guest asks
   * for one over the game's own link instead of sitting there swapped.
   */
  private revive(): void {
    if (this.closed) return;
    if (this.restarts >= MAX_RESTARTS) {
      this.useLink();
      return;
    }
    this.restarts++;
    this.setState('connecting');
    if (this.opts.isHost) void this.negotiate(true);
    else this.opts.send({ kind: 'please-restart' });
  }

  /**
   * No path could be found, so the sound goes where the moves go. Every
   * network the game itself reaches — Wi-Fi, Bluetooth, or a relay — carries
   * it, and nothing has to be found or opened for it.
   */
  private useLink(): void {
    if (this.closed || this.link) return;
    const link = new LinkVoice({
      send: (data, options) => this.opts.send(data, options),
      isHost: this.opts.isHost,
      onState: (state) => {
        if (this.closed) return;
        if (state === 'off') return;
        this.setState(state === 'connecting' ? 'connecting' : state);
      },
    });
    this.link = link;
    // The direct call is dropped first, so only one holds the microphone.
    this.cleanup();
    this.setState('connecting');
    void link.start();
  }

  /** Asks for the codec a call wants, at the bitrate a call needs. */
  private tune(): void {
    const pc = this.pc;
    if (!pc) return;
    try {
      const capabilities =
        typeof RTCRtpSender !== 'undefined' && RTCRtpSender.getCapabilities
          ? RTCRtpSender.getCapabilities('audio')
          : null;
      const opus = (capabilities && capabilities.codecs ? capabilities.codecs : []).filter(
        (codec) => String(codec.mimeType).toLowerCase() === 'audio/opus',
      );
      if (opus.length) {
        pc.getTransceivers().forEach((transceiver: any) => {
          if (typeof transceiver.setCodecPreferences === 'function') transceiver.setCodecPreferences(opus);
        });
      }
      pc.getSenders().forEach((sender) => {
        const track = sender.track;
        if (!track || track.kind !== 'audio') return;
        const parameters = sender.getParameters();
        if (!parameters.encodings || !parameters.encodings.length) parameters.encodings = [{}];
        parameters.encodings[0].maxBitrate = VOICE_BITRATE;
        const applied = sender.setParameters(parameters);
        if (applied) applied.catch(() => {});
      });
    } catch (error) {
      // Tuning is a preference; the call runs without it.
    }
  }

  private clearTimer(): void {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = 0;
  }

  /** Drops the current call and starts a fresh one, when the user taps again. */
  restart(): void {
    if (this.closed) return;
    if (this.link) {
      this.link.stop();
      this.link = null;
    }
    this.cleanup();
    this.restarts = 0;
    void this.start();
  }

  /**
   * Opens or closes the microphone, told which way rather than flipped: a
   * finger held down and a finger tapped must not fight over the same switch.
   */
  setMuted(muted: boolean): void {
    if (this.link) {
      this.link.setMuted(muted);
      return;
    }
    if (!this.stream) return;
    const tracks = this.stream.getAudioTracks();
    if (!tracks.length) return;
    tracks.forEach((track) => {
      track.enabled = !muted;
    });
    if (!this.pc) return;
    // A call still finding its path keeps saying so; only a call that is up can
    // be said to be open or muted.
    const connected = this.pc.connectionState === 'connected';
    this.setState(muted ? 'muted' : connected ? 'on' : 'connecting');
  }

  async handleSignal(data: any): Promise<void> {
    if (this.closed || !data || typeof data !== 'object') return;
    if (this.link) {
      await this.link.handleSignal(data);
      return;
    }
    if (!this.pc) {
      if (
        data.kind === 'offer' ||
        data.kind === 'answer' ||
        data.kind === 'ice' ||
        data.kind === 'please-restart'
      ) {
        this.pending.push(data);
      }
      return;
    }
    try {
      if (data.kind === 'offer') {
        await this.pc.setRemoteDescription(new RTCSessionDescription(data.description));
        await this.flushIce();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        if (!this.closed) this.opts.send({ kind: 'answer', description: this.pc.localDescription });
      } else if (data.kind === 'answer') {
        await this.pc.setRemoteDescription(new RTCSessionDescription(data.description));
        await this.flushIce();
      } else if (data.kind === 'please-restart') {
        if (this.opts.isHost) await this.negotiate(true);
      } else if (data.kind === 'ice' && data.candidate) {
        if (this.pc.remoteDescription) {
          await this.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } else {
          this.iceQueue.push(data.candidate);
        }
      }
    } catch (error) {
      if (!this.closed) this.setState('failed');
    }
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.link) {
      this.link.stop();
      this.link = null;
    }
    this.cleanup();
    this.audio.remove();
    this.setState('off');
  }

  private cleanup(): void {
    this.clearTimer();
    this.starting = false;
    this.pending = [];
    this.iceQueue = [];
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.audio.srcObject = null;
  }

  private async flushIce(): Promise<void> {
    const queued = this.iceQueue;
    this.iceQueue = [];
    for (const candidate of queued) {
      try {
        if (this.pc) await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (error) {
        // One stale candidate does not stop the others.
      }
    }
  }
}
