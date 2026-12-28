// Game sounds, synthesised so the app ships no audio files. A landing piece
// is a bright contact grain over a pitch-dropping wooden body tone — a
// "thock" — with a little variation each time so repeats never sound looped.
import { settings } from '../app/store.ts';
import type { PieceSymbol } from 'chess.js';

export type Sound = 'move' | 'capture' | 'check' | 'end' | 'low';

let context: any = null;
let master: GainNode | null = null;

export function audio(): AudioContext | null {
  const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) {
    context = new Ctor();
    // One bus for every game sound, so overlapping knocks never clip.
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -6;
    compressor.ratio.value = 4;
    // context is any, so keep a typed local: master alone stays GainNode | null to tsc.
    const bus: GainNode = context.createGain();
    bus.gain.value = 1;
    bus.connect(compressor);
    master = bus;
    compressor.connect(context.destination);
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

/** A few milliseconds of shaped noise — the grain of the contact. */
function grain(
  ac: AudioContext,
  at: number,
  frequency: number,
  q: number,
  seconds: number,
  volume: number,
): void {
  const length = Math.max(1, Math.floor(ac.sampleRate * seconds));
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
  const source = ac.createBufferSource();
  source.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const gain = ac.createGain();
  gain.gain.value = volume;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(master as GainNode);
  source.start(at);
}

/** The wooden body: a tone that drops in pitch as the piece settles. */
function body(
  ac: AudioContext,
  at: number,
  frequency: number,
  volume: number,
  duration: number,
): void {
  const oscillator = ac.createOscillator();
  oscillator.type = 'triangle';
  oscillator.frequency.setValueAtTime(frequency * 1.45, at);
  oscillator.frequency.exponentialRampToValueAtTime(frequency, at + Math.min(0.035, duration * 0.5));
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  oscillator.connect(gain);
  gain.connect(master as GainNode);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.02);
}

/** A clear bell note for alerts. */
function ping(ac: AudioContext, at: number, frequency: number, volume: number, duration: number): void {
  const oscillator = ac.createOscillator();
  oscillator.type = 'sine';
  oscillator.frequency.value = frequency;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  oscillator.connect(gain);
  gain.connect(master as GainNode);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.02);
}

function tone(
  ac: AudioContext,
  at: number,
  frequency: number,
  volume: number,
  duration: number,
  type: OscillatorType,
): void {
  const oscillator = ac.createOscillator();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  oscillator.connect(gain);
  gain.connect(master as GainNode);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.02);
}

/** Each piece lands with its own weight: a king is deep, a pawn is light. */
const LANDING: { [type: string]: [number, number] } = {
  k: [150, 2.0],
  q: [178, 1.6],
  r: [215, 1.7],
  b: [265, 1.3],
  n: [305, 1.35],
  p: [365, 1.1],
};

/** One piece landing: contact grain, wooden body, and a ring of grain. */
function thock(ac: AudioContext, at: number, hz: number, loudness: number): void {
  const pitch = spread();
  const level = loudness * (0.92 + Math.random() * 0.16);
  grain(ac, at, hz * 6 * pitch, 1, 0.008, level * 0.6);
  body(ac, at + 0.002, hz * pitch, level * 0.42, 0.09);
  grain(ac, at + 0.003, hz * 3 * pitch, 6, 0.05, level * 0.5);
  // Heavy pieces carry a low thump of their own.
  if (hz < 260) body(ac, at + 0.001, hz * 0.5 * pitch, level * 0.28, 0.11);
}

/** A short, soft two-note chime for a new message or invite. */
export function playNotice(): void {
  if (!settings.sounds) return;
  const ac = audio();
  if (!ac || !master) return;
  const now = ac.currentTime;
  ping(ac, now, 1046, 0.1, 0.22);
  ping(ac, now + 0.13, 1318, 0.1, 0.34);
}

export function playSound(sound: Sound, piece?: PieceSymbol): void {
  if (!settings.sounds) return;
  const ac = audio();
  if (!ac || !master) return;
  const now = ac.currentTime;
  const [hz, loudness] = (piece && LANDING[piece]) || [250, 1.4];
  if (sound === 'move') thock(ac, now, hz, loudness);
  if (sound === 'capture') {
    // The taking piece lands, something scrapes, the loser tips over.
    thock(ac, now, hz * 1.1, loudness);
    grain(ac, now + 0.01, 2400, 1.2, 0.05, loudness * 0.35);
    thock(ac, now + 0.055, hz * 1.7, loudness * 0.85);
  }
  if (sound === 'check') {
    thock(ac, now, 165, 1.7);
    ping(ac, now + 0.04, 988, 0.09, 0.3);
    ping(ac, now + 0.15, 1319, 0.08, 0.45);
  }
  if (sound === 'end') {
    tone(ac, now, 523, 0.12, 0.4, 'triangle');
    tone(ac, now + 0.15, 659, 0.12, 0.4, 'triangle');
    tone(ac, now + 0.3, 784, 0.12, 0.7, 'triangle');
  }
  if (sound === 'low') {
    // Two soft wooden ticks, not a beep.
    grain(ac, now, 1900, 2, 0.02, 0.55);
    grain(ac, now + 0.09, 1900, 2, 0.02, 0.4);
  }
}
