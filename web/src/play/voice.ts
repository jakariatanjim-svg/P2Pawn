// Voice during a friend game. The other phone is reached over the game's own
// encrypted link: the host sends the offer, the guest answers, and ICE
// candidates follow the same way. Media goes phone to phone when their
// networks allow a direct path, found with public STUN servers.
import { requestMicPermission } from '../app/platform.ts';

export type VoiceState = 'off' | 'connecting' | 'on' | 'muted' | 'denied' | 'unsupported' | 'failed';

interface VoiceOptions {
  send: (data: any) => void;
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

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export class VoiceChat {
  private readonly opts: VoiceOptions;
  private readonly audio = document.createElement('audio') as HTMLAudioElement;
  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private pending: any[] = [];
  private iceQueue: RTCIceCandidateInit[] = [];
  private starting = false;
  private closed = false;

  constructor(opts: VoiceOptions) {
    this.opts = opts;
    this.audio.autoplay = true;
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
    if (this.pc || this.starting || this.closed) return;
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
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    this.stream = stream;
    pc.onicecandidate = (event) => {
      if (event.candidate && !this.closed) {
        this.opts.send({ kind: 'ice', candidate: event.candidate.toJSON() });
      }
    };
    pc.ontrack = (event) => {
      this.audio.srcObject = event.streams[0];
      const played = this.audio.play();
      if (played) played.catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'connected') {
        const muted = !!this.stream && this.stream.getAudioTracks().some((track) => !track.enabled);
        this.setState(muted ? 'muted' : 'on');
      } else if (pc.connectionState === 'failed') {
        this.setState('failed');
      }
    };
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    this.starting = false;
    const queued = this.pending;
    this.pending = [];
    queued.forEach((signal) => void this.handleSignal(signal));
    if (this.opts.isHost && !queued.some((signal) => signal && signal.kind === 'offer')) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (!this.closed) this.opts.send({ kind: 'offer', description: pc.localDescription });
      } catch (error) {
        if (!this.closed) this.setState('failed');
      }
    }
  }

  /** Drops the current call and starts a fresh one, when the user taps again. */
  restart(): void {
    if (this.closed) return;
    this.cleanup();
    void this.start();
  }

  toggleMute(): void {
    if (!this.stream) return;
    const tracks = this.stream.getAudioTracks();
    if (!tracks.length) return;
    const enabled = !tracks[0].enabled;
    tracks.forEach((track) => {
      track.enabled = enabled;
    });
    this.setState(enabled ? 'on' : 'muted');
  }

  async handleSignal(data: any): Promise<void> {
    if (this.closed || !data || typeof data !== 'object') return;
    if (!this.pc) {
      if (data.kind === 'offer' || data.kind === 'answer' || data.kind === 'ice') this.pending.push(data);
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
    this.cleanup();
    this.setState('off');
  }

  private cleanup(): void {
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
