// WebRTC under the names and calls that older WebViews know. Android 5 and 6
// shipped a WebView with the early API: prefixed constructors, callback-only
// session calls, addStream instead of addTrack, onaddstream instead of ontrack,
// and no connection state, only the ICE one. A newer browser accepts the same
// callback forms, so one path serves both.

type Loose = any;
const win = window as Loose;

export function peerConstructor(): (new (config: RTCConfiguration) => RTCPeerConnection) | null {
  return win.RTCPeerConnection || win.webkitRTCPeerConnection || null;
}

export function sessionDescription(init: RTCSessionDescriptionInit): RTCSessionDescription {
  const Ctor = win.RTCSessionDescription || win.webkitRTCSessionDescription;
  return Ctor ? new Ctor(init) : (init as Loose);
}

export function iceCandidate(init: RTCIceCandidateInit): RTCIceCandidate {
  const Ctor = win.RTCIceCandidate || win.webkitRTCIceCandidate;
  return Ctor ? new Ctor(init) : (init as Loose);
}

function legacyMicrophone(): Loose {
  const nav = navigator as Loose;
  return nav.getUserMedia || nav.webkitGetUserMedia || nav.mozGetUserMedia || null;
}

export function hasMicrophone(): boolean {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || !!legacyMicrophone();
}

/** Asks for the microphone the modern way, or the callback way on an old WebView. */
export function microphone(constraints: MediaStreamConstraints): Promise<MediaStream> {
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    return navigator.mediaDevices.getUserMedia(constraints);
  }
  const legacy = legacyMicrophone();
  if (!legacy) return Promise.reject(new Error('no microphone'));
  return new Promise((resolve, reject) => legacy.call(navigator, constraints, resolve, reject));
}

export function createOffer(pc: RTCPeerConnection, options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
  return new Promise((resolve, reject) => (pc as Loose).createOffer(resolve, reject, options));
}

export function createAnswer(pc: RTCPeerConnection): Promise<RTCSessionDescriptionInit> {
  return new Promise((resolve, reject) => (pc as Loose).createAnswer(resolve, reject));
}

export function setLocal(pc: RTCPeerConnection, description: RTCSessionDescriptionInit): Promise<void> {
  return new Promise((resolve, reject) => (pc as Loose).setLocalDescription(description, resolve, reject));
}

export function setRemote(pc: RTCPeerConnection, description: RTCSessionDescription): Promise<void> {
  return new Promise((resolve, reject) => (pc as Loose).setRemoteDescription(description, resolve, reject));
}

export function addIce(pc: RTCPeerConnection, candidate: RTCIceCandidate): Promise<void> {
  return new Promise((resolve, reject) => (pc as Loose).addIceCandidate(candidate, resolve, reject));
}

/** Puts the microphone on the call. An old WebView only has the whole stream to give. */
export function addAudio(pc: RTCPeerConnection, track: MediaStreamTrack, stream: MediaStream): RTCRtpSender | null {
  if (typeof (pc as Loose).addTrack === 'function') return pc.addTrack(track, stream);
  (pc as Loose).addStream(stream);
  return null;
}

/** Hands over the other phone's sound, whichever event this WebView fires. */
export function onRemoteAudio(pc: RTCPeerConnection, handle: (stream: MediaStream) => void): void {
  pc.ontrack = (event) => {
    // A microphone put on the call later arrives with no stream of its own,
    // so the sound is given one here; otherwise the other phone is silent.
    const Stream = win.MediaStream || win.webkitMediaStream;
    const stream = event.streams[0] || (Stream ? new Stream([event.track]) : null);
    if (stream) handle(stream);
  };
  (pc as Loose).onaddstream = (event: Loose) => handle(event.stream);
}

/** Whether the call is up, read from whichever state this WebView has. */
export function isUp(pc: RTCPeerConnection): boolean {
  const state = connectionStateOf(pc);
  return state === 'connected';
}

/** The connection state, or the ICE state where the WebView has no connection state. */
export function connectionStateOf(pc: RTCPeerConnection): string {
  const loose = pc as Loose;
  if (loose.connectionState !== undefined) return loose.connectionState;
  const ice = loose.iceConnectionState;
  return ice === 'completed' ? 'connected' : ice;
}
