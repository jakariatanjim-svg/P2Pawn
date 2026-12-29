// Game sounds, synthesised so the app ships no audio files. Every sound is
// built from small instruments — wooden knocks, soft bells, warm plucks —
// and sent through one shared room (a generated impulse reverb), so the
// board sounds like real pieces on wood in a quiet room, not dry beeps.
// Everything is voiced gently: soft attacks, low peaks, no harsh edges.
import { settings } from '../app/store.ts';
import type { PieceSymbol } from 'chess.js';

export type Sound =
  | 'move'
  | 'capture'
  | 'castle'
  | 'promote'
  | 'check'
  | 'select'
  | 'lift'
  | 'undo'
  | 'error'
  | 'start'
  | 'end'
  | 'win'
  | 'lose'
  | 'low';

let context: any = null;
let master: GainNode | null = null;
let wetBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let voices = 0;

/** A generated room: stereo noise dying away over about a second and a half. */
function impulse(ac: AudioContext): AudioBuffer {
  const seconds = 1.7;
  const length = Math.floor(ac.sampleRate * seconds);
  const buffer = ac.createBuffer(2, length, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.6);
  }
  return buffer;
}

/** One shared stretch of white noise, drawn on by every grain and scrape. */
function noise(ac: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

export function audio(): AudioContext | null {
  const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) {
    try {
      context = new Ctor();
      // One bus for every game sound, so overlapping knocks never clip.
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.26;
      // context is any, so keep a typed local: master alone stays GainNode | null to tsc.
      const bus: GainNode = context.createGain();
      bus.gain.value = 0.85;
      bus.connect(compressor);
      master = bus;
      compressor.connect(context.destination);
      // The room: instruments send a little of themselves here and come
      // back washed in the space they land in.
      const roomBus: GainNode = context.createGain();
      wetBus = roomBus;
      const room = context.createConvolver();
      room.buffer = impulse(context);
      const hush = context.createBiquadFilter();
      hush.type = 'lowpass';
      hush.frequency.value = 4200;
      roomBus.connect(room);
      room.connect(hush);
      hush.connect(bus);
    } catch (error) {
      return null;
    }
  }
  if (context.state === 'suspended' && context.resume) context.resume();
  return context;
}

/** The first gesture wakes the context, so the first move isn't silent. */
function unlock(): void {
  audio();
  const root: any = typeof window !== 'undefined' ? window : null;
  if (!root || !root.removeEventListener) return;
  root.removeEventListener('touchstart', unlock);
  root.removeEventListener('mousedown', unlock);
  root.removeEventListener('keydown', unlock);
}

const root: any = typeof window !== 'undefined' ? window : null;
if (root && root.addEventListener) {
  root.addEventListener('touchstart', unlock);
  root.addEventListener('mousedown', unlock);
  root.addEventListener('keydown', unlock);
}

/** +/-3% pitch per hit, so a run of pawn moves never sounds like a loop. */
function spread(): number {
  return 1 + (Math.random() * 0.06 - 0.03);
}

/**
 * Where one instrument plugs in: dry into the bus, a chosen share into the
 * room, and a whisper of stereo drift so repeats never sit in the same place.
 * A lagging phone gets a drier room.
 */
function dest(ac: AudioContext, pan: number, wetAmt: number): GainNode {
  const gain = ac.createGain();
  let tail: AudioNode = gain;
  if (pan && typeof (ac as any).createStereoPanner === 'function') {
    const panner = ac.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner);
    tail = panner;
  }
  tail.connect(master as GainNode);
  if (wetBus && wetAmt > 0) {
    const send = ac.createGain();
    send.gain.value = wetAmt * (settings.performance ? 0.3 : 1);
    tail.connect(send);
    send.connect(wetBus);
  }
  return gain;
}

/** Shaped noise — the contact grain of a landing piece, a scrape, a tick. */
function grain(
  ac: AudioContext,
  at: number,
  into: GainNode,
  frequency: number,
  q: number,
  seconds: number,
  volume: number,
): void {
  const source = ac.createBufferSource();
  source.buffer = noise(ac);
  source.playbackRate.value = 0.9 + Math.random() * 0.2;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const gain = ac.createGain();
  // A breath of fade-in keeps the contact from clicking in the ear.
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(into);
  source.start(at, Math.random() * 1.5, seconds + 0.05);
}

/** A wooden knock: a settling body tone, a soft partial, contact grain. */
function knock(ac: AudioContext, at: number, into: GainNode, hz: number, volume: number): void {
  const body = ac.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(hz * 1.3, at);
  body.frequency.exponentialRampToValueAtTime(hz, at + 0.045);
  const bodyGain = ac.createGain();
  bodyGain.gain.setValueAtTime(0.0001, at);
  bodyGain.gain.exponentialRampToValueAtTime(volume, at + 0.005);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
  body.connect(bodyGain);
  bodyGain.connect(into);
  body.start(at);
  body.stop(at + 0.15);

  const partial = ac.createOscillator();
  partial.type = 'triangle';
  partial.frequency.value = hz * 2.4;
  const partialGain = ac.createGain();
  partialGain.gain.setValueAtTime(0.0001, at);
  partialGain.gain.exponentialRampToValueAtTime(volume * 0.18, at + 0.004);
  partialGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
  partial.connect(partialGain);
  partialGain.connect(into);
  partial.start(at);
  partial.stop(at + 0.07);

  grain(ac, at, into, Math.min(hz * 6, 1800), 1, 0.012, volume * 0.38);
  grain(ac, at + 0.002, into, hz * 3, 5, 0.05, volume * 0.26);
  // Heavy pieces carry a low thump of their own.
  if (hz < 260) {
    const sub = ac.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = hz * 0.5;
    const subGain = ac.createGain();
    subGain.gain.setValueAtTime(0.0001, at);
    subGain.gain.exponentialRampToValueAtTime(volume * 0.2, at + 0.006);
    subGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
    sub.connect(subGain);
    subGain.connect(into);
    sub.start(at);
    sub.stop(at + 0.17);
  }
}

/** A soft bell: hum, fundamental and two gentle partials, each dying at its own rate. */
function bell(ac: AudioContext, at: number, into: GainNode, hz: number, volume: number, seconds: number): void {
  const partials: Array<[number, number, number]> = [
    [0.5, 0.22, 0.85],
    [1, 1, 1],
    [2.99, 0.34, 0.55],
    [5.43, 0.07, 0.3],
  ];
  partials.forEach(([ratio, weight, span]) => {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = hz * ratio;
    const gain = ac.createGain();
    const dur = seconds * span;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume * weight, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(into);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  });
}

/** A warm plucked note, like a soft piano key: gentle attack, long tail. */
function pluck(ac: AudioContext, at: number, into: GainNode, hz: number, volume: number, seconds: number): void {
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = hz;
  const oct = ac.createOscillator();
  oct.type = 'sine';
  oct.frequency.value = hz * 2;
  const octGain = ac.createGain();
  octGain.gain.value = 0.28;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  osc.connect(gain);
  oct.connect(octGain);
  octGain.connect(gain);
  gain.connect(into);
  osc.start(at);
  oct.start(at);
  osc.stop(at + seconds + 0.03);
  oct.stop(at + seconds + 0.03);
}

/** A short brush sliding in pitch — wood on wood as a piece is taken. */
function scrape(ac: AudioContext, at: number, into: GainNode, from: number, to: number, volume: number): void {
  const source = ac.createBufferSource();
  source.buffer = noise(ac);
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.1;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + 0.09);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(into);
  source.start(at, Math.random() * 1.5, 0.17);
}

/** A dull, sorry thud for a move that cannot be played. */
function thud(ac: AudioContext, at: number, into: GainNode, volume: number): void {
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(95, at);
  osc.frequency.exponentialRampToValueAtTime(52, at + 0.1);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.17);
  osc.connect(gain);
  gain.connect(into);
  osc.start(at);
  osc.stop(at + 0.21);
  grain(ac, at, into, 420, 0.8, 0.05, volume * 0.4);
}

/** Each piece lands with its own weight: a king is deep, a pawn is light. */
const LANDING: { [type: string]: [number, number] } = {
  k: [150, 1.5],
  q: [178, 1.25],
  r: [215, 1.3],
  b: [265, 1.05],
  n: [305, 1.1],
  p: [365, 0.9],
};

/** A soft two-note bell for a new message or invite. */
export function playNotice(): void {
  if (!settings.sounds) return;
  const ac = audio();
  if (!ac || !master) return;
  const now = ac.currentTime;
  const into = dest(ac, 0, 0.3);
  bell(ac, now, into, 1046, 0.07, 0.55);
  bell(ac, now + 0.12, into, 1318, 0.065, 0.75);
}

export function playSound(sound: Sound, piece?: PieceSymbol): void {
  if (!settings.sounds) return;
  const ac = audio();
  if (!ac || !master) return;
  // A stream of premoves or take-backs must not pile strikes on strikes.
  if (voices > 14 && (sound === 'move' || sound === 'select')) return;
  voices++;
  window.setTimeout(() => {
    voices = Math.max(0, voices - 1);
  }, 900);
  const now = ac.currentTime;
  const drift = (): number => Math.random() * 0.14 - 0.07;
  const [hz, loudness] = (piece && LANDING[piece]) || [250, 1.15];

  if (sound === 'move') {
    knock(ac, now, dest(ac, drift(), 0.18), hz * spread(), loudness);
  } else if (sound === 'capture') {
    // The taking piece lands, felt brushes past, the loser tips over.
    const into = dest(ac, drift(), 0.22);
    knock(ac, now, into, hz * 1.08 * spread(), loudness);
    scrape(ac, now + 0.008, into, 1600, 650, loudness * 0.2);
    knock(ac, now + 0.055, into, hz * 1.7, loudness * 0.7);
  } else if (sound === 'castle') {
    // The king steps, then the rook swings in beside him.
    const into = dest(ac, 0, 0.2);
    knock(ac, now, into, 150, 1.5);
    scrape(ac, now + 0.03, into, 1400, 700, 0.22);
    knock(ac, now + 0.13, into, 215, 1.1);
  } else if (sound === 'promote') {
    // The pawn lands, and the new piece arrives with a little sparkle.
    const into = dest(ac, 0, 0.32);
    knock(ac, now, into, 365, 0.9);
    [784, 988, 1175, 1568].forEach((noteHz, i) => {
      pluck(ac, now + 0.03 + i * 0.055, into, noteHz, 0.075, 0.55);
    });
  } else if (sound === 'check') {
    const into = dest(ac, 0, 0.4);
    knock(ac, now, into, 165, 1.4);
    bell(ac, now + 0.03, into, 784, 0.052, 0.55);
    bell(ac, now + 0.16, into, 1047, 0.048, 0.8);
  } else if (sound === 'select') {
    grain(ac, now, dest(ac, 0, 0.08), 1500, 2.5, 0.02, 0.07);
  } else if (sound === 'lift') {
    // The whisper of felt leaving wood as a drag begins.
    const into = dest(ac, 0, 0.1);
    grain(ac, now, into, 1200, 2, 0.025, 0.055);
    grain(ac, now + 0.015, into, 800, 2, 0.03, 0.04);
  } else if (sound === 'undo') {
    // A gentle step backwards.
    const into = dest(ac, 0, 0.14);
    scrape(ac, now, into, 600, 1400, 0.14);
    grain(ac, now + 0.06, into, 900, 2, 0.02, 0.08);
  } else if (sound === 'error') {
    thud(ac, now, dest(ac, 0, 0.12), 0.16);
  } else if (sound === 'start') {
    const into = dest(ac, 0, 0.35);
    pluck(ac, now, into, 523, 0.07, 0.9);
    pluck(ac, now + 0.12, into, 784, 0.06, 1.1);
  } else if (sound === 'win') {
    const into = dest(ac, 0, 0.42);
    [523, 659, 784, 1047].forEach((noteHz, i) => {
      pluck(ac, now + i * 0.11, into, noteHz, 0.105, 1.1);
    });
    bell(ac, now + 0.46, into, 2093, 0.03, 1.3);
  } else if (sound === 'lose') {
    const into = dest(ac, 0, 0.36);
    [440, 349, 294, 220].forEach((noteHz, i) => {
      pluck(ac, now + i * 0.17, into, noteHz, 0.09, 1.25);
    });
  } else if (sound === 'end') {
    const into = dest(ac, 0, 0.4);
    pluck(ac, now, into, 392, 0.1, 1.1);
    pluck(ac, now + 0.19, into, 523, 0.1, 1.4);
  } else if (sound === 'low') {
    // Two soft wooden ticks, with a breath of bell on the second.
    const into = dest(ac, 0, 0.14);
    grain(ac, now, into, 1600, 2, 0.02, 0.38);
    grain(ac, now + 0.09, into, 1600, 2, 0.02, 0.3);
    bell(ac, now + 0.09, into, 1568, 0.02, 0.3);
  }
}
