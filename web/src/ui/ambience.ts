// What each season sounds like, synthesised like the game sounds: rain and
// thunder, a koel, a dove, crickets, winter wind.
import type { SeasonId } from '../app/season.ts';
import { audio } from './sound.ts';

let playing: SeasonId | null = null;
let out: GainNode | null = null;
let beds: Array<AudioBufferSourceNode | OscillatorNode> = [];
let timer = 0;
let level = 1;

const random = (min: number, max: number) => min + Math.random() * (max - min);

let noiseBuffer: AudioBuffer | null = null;

function noise(ac: AudioContext): AudioBufferSourceNode {
  if (!noiseBuffer) {
    noiseBuffer = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = ac.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  return source;
}

function filtered(ac: AudioContext, type: BiquadFilterType, frequency: number, q: number): [AudioBufferSourceNode, BiquadFilterNode, GainNode] {
  const source = noise(ac);
  const filter = ac.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const gain = ac.createGain();
  source.connect(filter);
  filter.connect(gain);
  return [source, filter, gain];
}

/** A steady layer of noise, swelling and sinking if `sway` is given. */
function bed(ac: AudioContext, type: BiquadFilterType, frequency: number, q: number, volume: number, rate = 0, sway = 0): void {
  const [source, , gain] = filtered(ac, type, frequency, q);
  gain.gain.value = volume;
  gain.connect(out as GainNode);
  source.start(ac.currentTime);
  beds.push(source);
  if (!rate) return;
  const wave = ac.createOscillator();
  const depth = ac.createGain();
  wave.frequency.value = rate;
  depth.gain.value = sway;
  wave.connect(depth);
  depth.connect(gain.gain);
  wave.start(ac.currentTime);
  beds.push(wave);
}

/** One whistled note sliding from one pitch to another. */
function note(ac: AudioContext, at: number, from: number, to: number, length: number, volume: number): void {
  const oscillator = ac.createOscillator();
  const gain = ac.createGain();
  oscillator.frequency.setValueAtTime(from, at);
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + length * 0.25);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain);
  gain.connect(out as GainNode);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
}

function swell(ac: AudioContext, type: BiquadFilterType, from: number, to: number, volume: number, length: number): void {
  const [source, filter, gain] = filtered(ac, type, from, 0.8);
  const now = ac.currentTime;
  filter.frequency.setValueAtTime(from, now);
  filter.frequency.linearRampToValueAtTime(to, now + length / 2);
  filter.frequency.linearRampToValueAtTime(from, now + length);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + length * 0.2);
  gain.gain.linearRampToValueAtTime(volume * 0.45, now + length * 0.55);
  gain.gain.linearRampToValueAtTime(0.0001, now + length);
  gain.connect(out as GainNode);
  source.start(now);
  source.stop(now + length + 0.05);
}

/** The call a season makes now and then. Returns seconds until the next. */
function call(ac: AudioContext, season: SeasonId): number {
  const at = ac.currentTime + 0.05;
  if (season === 'spring') {
    // The koel: "ku-oo", climbing each time.
    for (let i = 0; i < 4; i++) {
      const pitch = 760 + i * 70;
      note(ac, at + i * 0.66, pitch * 0.94, pitch, 0.14, 0.07);
      note(ac, at + i * 0.66 + 0.17, pitch * 1.18, pitch * 1.45, 0.3, 0.11);
    }
    return random(7, 12);
  }
  if (season === 'summer') {
    // A dove in the heat.
    [0, 1.1].forEach((start) => {
      note(ac, at + start, 500, 540, 0.18, 0.09);
      note(ac, at + start + 0.26, 560, 440, 0.5, 0.11);
    });
    return random(8, 14);
  }
  if (season === 'late-autumn') {
    for (let i = 0; i < 4; i++) note(ac, at + i * 0.045, 4300, 4350, 0.028, 0.025);
    return random(0.5, 1.3);
  }
  if (season === 'monsoon') {
    note(ac, at, random(1200, 2400), random(500, 900), 0.06, 0.04);
    return random(0.2, 0.9);
  }
  // Small birds in the morning cold, or over the kash.
  const chirps = 2 + Math.floor(random(0, 3));
  for (let i = 0; i < chirps; i++) note(ac, at + i * 0.13, random(2700, 3400), random(3900, 4700), 0.08, 0.035);
  return random(4, 10);
}

function next(ac: AudioContext, season: SeasonId, wait: number): void {
  timer = window.setTimeout(() => {
    next(ac, season, ac.state === 'suspended' ? 1 : call(ac, season));
  }, wait * 1000);
}

function stop(): void {
  window.clearTimeout(timer);
  const old = beds;
  const gate = out;
  beds = [];
  out = null;
  playing = null;
  if (!gate) return;
  gate.gain.value = 0;
  old.forEach((source) => source.stop());
  gate.disconnect();
}

/** Starts the sound of a season, changes it, or stops it with `null`. */
export function playAmbience(season: SeasonId | null): void {
  // Also wakes a context that waited for the first tap.
  const ac = season ? audio() : null;
  if (season === playing) return;
  stop();
  if (!season || !ac) return;
  playing = season;
  out = ac.createGain();
  out.gain.value = level;
  out.connect(ac.destination);
  if (season === 'monsoon') {
    bed(ac, 'lowpass', 1500, 0.5, 0.2);
    bed(ac, 'highpass', 3000, 0.5, 0.04, 0.3, 0.015);
  } else if (season === 'winter') bed(ac, 'bandpass', 420, 0.9, 0.11, 0.09, 0.08);
  else if (season === 'autumn') bed(ac, 'bandpass', 800, 0.6, 0.06, 0.13, 0.04);
  else if (season === 'summer') bed(ac, 'bandpass', 5200, 12, 0.07, 26, 0.06);
  else if (season === 'late-autumn') bed(ac, 'lowpass', 340, 0.7, 0.08, 0.11, 0.04);
  else bed(ac, 'bandpass', 700, 0.6, 0.035, 0.12, 0.02);
  next(ac, season, call(ac, season));
}

/** Quieter while a game is on. */
export function calmAmbience(calm: boolean): void {
  level = calm ? 0.4 : 1;
  if (out) out.gain.value = level;
}

/** The noise a surprise makes, if season sounds are on. */
export function surpriseSound(kind: 'thunder' | 'gust' | 'koel'): void {
  const ac = playing ? audio() : null;
  if (!ac || !out) return;
  if (kind === 'thunder') swell(ac, 'lowpass', 90, 190, 0.9, 3.4);
  else if (kind === 'gust') swell(ac, 'bandpass', 260, 900, 0.5, 5);
  else call(ac, 'spring');
}
