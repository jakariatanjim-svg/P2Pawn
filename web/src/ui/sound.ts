// Game sounds, synthesised so the app ships no audio files.
import { settings } from '../app/store.ts';
import type { PieceSymbol } from 'chess.js';

export type Sound = 'move' | 'capture' | 'check' | 'end' | 'low';

let context: any = null;

export function audio(): AudioContext | null {
  const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  if (context.state === 'suspended' && context.resume) context.resume();
  return context;
}

/** A short burst of filtered noise: the knock of a wooden piece. */
function knock(ac: AudioContext, at: number, frequency: number, volume: number): void {
  const length = Math.floor(ac.sampleRate * 0.07);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 4);
  const source = ac.createBufferSource();
  source.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = 1.4;
  const gain = ac.createGain();
  gain.gain.value = volume;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(ac.destination);
  source.start(at);
}

function tone(ac: AudioContext, at: number, frequency: number, volume: number, duration: number): void {
  const oscillator = ac.createOscillator();
  const gain = ac.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
  oscillator.connect(gain);
  gain.connect(ac.destination);
  oscillator.start(at);
  oscillator.stop(at + duration);
}

/** Each piece knocks differently: a king is heavy, a pawn is light. Frequency and loudness. */
const KNOCKS: { [type: string]: [number, number] } = {
  k: [420, 2.2],
  q: [640, 1.8],
  r: [560, 1.9],
  b: [1000, 1.4],
  n: [1150, 1.5],
  p: [1600, 1.2],
};

export function playSound(sound: Sound, piece?: PieceSymbol): void {
  if (!settings.sounds) return;
  const ac = audio();
  if (!ac) return;
  const now = ac.currentTime;
  const [frequency, loudness] = (piece && KNOCKS[piece]) || [1300, 1.6];
  if (sound === 'move') knock(ac, now, frequency, loudness);
  if (sound === 'capture') {
    knock(ac, now, 850, 2);
    knock(ac, now + 0.06, 1700, 1.2);
  }
  if (sound === 'check') {
    knock(ac, now, 1300, 1.6);
    tone(ac, now + 0.05, 880, 0.12, 0.25);
  }
  if (sound === 'end') {
    tone(ac, now, 523, 0.14, 0.35);
    tone(ac, now + 0.14, 659, 0.14, 0.35);
    tone(ac, now + 0.28, 784, 0.14, 0.6);
  }
  if (sound === 'low') tone(ac, now, 1175, 0.1, 0.12);
}
