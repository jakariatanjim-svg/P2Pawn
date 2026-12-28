// Voice during a friend game. The other phone is reached over the game's own
// encrypted link: the host sends the offer, the guest answers, and ICE
// candidates follow the same way. Media goes phone to phone when their
// networks allow a direct path, found with public STUN servers.
import { record } from '../app/log.ts';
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

/**
 * Writes down which road the sound took once the call is up: a direct path,
 * a STUN-found one, or a relay. The stats name the candidate pair that is in use.
 */
function logPath(pc: RTCPeerConnection): void {
  pc.getStats()
    .then((report) => {
      const byId = new Map<string, any>();
      let pair: any = null;
      report.forEach((item: any) => byId.set(item.id, item));
      report.forEach((item: any) => {
        if (item.type === 'transport' && item.selectedCandidatePairId) {
          pair = byId.get(item.selectedCandidatePairId) || pair;
        }
      });
      if (!pair) {
        report.forEach((item: any) => {
          if (item.type === 'candidate-pair' && item.nominated && item.state === 'succeeded') pair = item;
        });
      }
      if (!pair) {
        record('voice', 'connected, but the path is not reported');
        return;
      }
      const local = byId.get(pair.localCandidateId) || {};
      const remote = byId.get(pair.remoteCandidateId) || {};
      record(
        'voice',
        'connected over ' +
          (local.protocol || '?') +
          ': this phone ' +
          (local.candidateType || '?') +
          ', the friend ' +
          (remote.candidateType || '?'),
      );
    })
    .catch(() => {
      record('voice', 'connected, but the path could not be read');
    });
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
  /** The sending side of the call; it carries the microphone only while it is open. */
  private sender: RTCRtpSender | null = null;
  /** Whether the player wants the microphone open. */
  private open = true;
  /** An old WebView that cannot empty or swap the sender: the microphone opens with the call. */
  private legacy = false;
  /** Counts every open and close, so a late answer from the device is given back. */
  private micTurn = 0;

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

  /**
   * Connects the call. With open false the call is up but the microphone stays
   * shut until the player taps it on, so a game starting never opens it alone.
   */
  async start(open = true): Promise<void> {
    if (this.pc || this.starting || this.closed || this.link) return;
    this.restarts = 0;
    if (!this.supported()) {
      this.setState('unsupported');
      return;
    }
    this.starting = true;
    this.open = open;
    this.setState('connecting');
    try {
      if (!(await requestMicPermission())) throw denied();
    } catch (error) {
      this.starting = false;
      // Only a real refusal is called one; a microphone the phone could not
      // open says so, so the player knows to try again instead of hunting
      // through settings for a permission that is already given.
      if (!this.closed) this.setState(refused(error) ? 'denied' : 'failed');
      return;
    }
    if (this.closed) return;
    const pc = new RTCPeerConnection({
      iceServers: await iceServers(),
      // Candidates gathered before they are needed, so the path is found sooner.
      iceCandidatePoolSize: 2,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    this.pc = pc;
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
        logPath(pc);
        this.settle();
      } else if (pc.connectionState === 'disconnected') {
        // A short break often heals by itself; the watchdog waits before acting.
        this.setState('connecting');
        this.watch();
      } else if (pc.connectionState === 'failed') {
        this.revive();
      }
    };
    if (typeof pc.addTransceiver === 'function' && typeof RTCRtpSender !== 'undefined' && RTCRtpSender.prototype.replaceTrack) {
      // The sending side is made now but empty. The microphone is put on it only
      // while it is open, so a shut microphone is never held by the phone.
      this.sender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    } else {
      // An old WebView cannot swap the track later, so its microphone opens with
      // the call, as it always did there, and the switch only turns the sound on or off.
      this.legacy = true;
      let stream: MediaStream;
      try {
        stream = await capture();
      } catch (error) {
        this.starting = false;
        if (!this.closed) this.setState(refused(error) ? 'denied' : 'failed');
        return;
      }
      if (this.closed || this.pc !== pc) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = this.open;
      });
      this.sender = pc.addTrack(stream.getAudioTracks()[0], stream);
    }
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
    record('voice', 'no direct call; the sound goes over the game link');
    const link = new LinkVoice({
      send: (data, options) => this.opts.send(data, options),
      isHost: this.opts.isHost,
      muted: !this.open,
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
        // An empty sender is tuned too, so the bitrate holds when the microphone opens.
        if (sender.track && sender.track.kind !== 'audio') return;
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
    if (!this.pc) return;
    this.open = !muted;
    if (this.legacy) {
      if (this.stream) this.stream.getAudioTracks().forEach((track) => (track.enabled = !muted));
      this.setState(muted ? 'muted' : 'on');
      return;
    }
    if (muted) {
      this.closeMic();
      this.setState('muted');
      return;
    }
    void this.openMic();
  }

  /** Once the call is up, the microphone opens if the player wants it open. */
  private settle(): void {
    if (this.legacy) {
      this.setState(this.open ? 'on' : 'muted');
      return;
    }
    if (this.open) void this.openMic();
    else this.setState('muted');
  }

  /**
   * Opens the microphone and puts it on the call. Nothing is asked for while
   * the call is still finding its path: it opens the moment the path is up.
   */
  private async openMic(): Promise<void> {
    const pc = this.pc;
    if (!pc || this.closed) return;
    if (this.stream) {
      this.setState('on');
      return;
    }
    if (pc.connectionState !== 'connected') {
      this.setState('connecting');
      return;
    }
    const turn = ++this.micTurn;
    let stream: MediaStream;
    try {
      stream = await capture();
    } catch (error) {
      if (this.closed || turn !== this.micTurn) return;
      // Only a real refusal is called one; a microphone the phone could not
      // open says so, so the player knows to try again instead of hunting
      // through settings for a permission that is already given.
      this.setState(refused(error) ? 'denied' : 'failed');
      return;
    }
    // Shut or moved on while the microphone was being asked for: give it back.
    if (this.closed || turn !== this.micTurn || !this.open || this.pc !== pc) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const track = stream.getAudioTracks()[0];
    // Held from here on, so a shut microphone while the track is put on the call still stops it.
    this.stream = stream;
    try {
      if (this.sender && track) await this.sender.replaceTrack(track);
    } catch (error) {
      if (this.stream === stream) this.closeMic();
      if (!this.closed) this.setState('failed');
      return;
    }
    if (this.stream !== stream) return;
    this.setState('on');
  }

  /** Lets go of the microphone: the track is stopped and nothing more is sent. */
  private closeMic(): void {
    this.micTurn++;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.sender) {
      try {
        void this.sender.replaceTrack(null).catch(() => {});
      } catch (error) {
        // An old WebView that cannot swap the track; the track is stopped above.
      }
    }
  }

  async handleSignal(data: any): Promise<void> {
    if (this.closed || !data || typeof data !== 'object') return;
    if (this.link) {
      await this.link.handleSignal(data);
      return;
    }
    // The other phone has moved its sound onto the game's link, because no
    // direct path reached it. This phone follows, or its pieces are dropped.
    if (data.kind === 'vframe') {
      if (this.pc) this.useLink();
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
    this.micTurn++;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    this.sender = null;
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
