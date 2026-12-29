// What each season sounds like, synthesised like the game sounds: rain and
// thunder, a koel, a dove, crickets, winter wind.
import type { SeasonId } from '../app/season.ts';
import { audio } from './sound.ts';

let playing: SeasonId | null = null;
let out: GainNode | null = null;
let hush: BiquadFilterNode | null = null; // soft lowpass every season sound passes through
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

/** One soft whistled note sliding from one pitch to another: a sine cushioned
 *  by a slightly detuned triangle through a gentle lowpass, placed a little
 *  to one side of the ears, so no call ever lands as a bare piercing tone. */
function note(ac: AudioContext, at: number, from: number, to: number, length: number, volume: number): void {
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = Math.min(2400, Math.max(from, to) * 1.1);
  filter.Q.value = 0.4;
  const tail: AudioNode =
    typeof ac.createStereoPanner === 'function' ? ac.createStereoPanner() : filter;
  if (tail !== filter) {
    (tail as StereoPannerNode).pan.value = random(-0.35, 0.35);
    filter.connect(tail);
  }
  tail.connect(out as GainNode);
  const voices: Array<[OscillatorNode, number]> = [
    [ac.createOscillator(), volume],
    [ac.createOscillator(), volume * 0.32],
  ];
  voices[0][0].type = 'sine';
  voices[1][0].type = 'triangle';
  voices[1][0].detune.value = 5;
  const attack = Math.max(0.03, length * 0.3);
  voices.forEach(([oscillator, level]) => {
    const gain = ac.createGain();
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain);
    gain.connect(filter);
    oscillator.start(at);
    oscillator.stop(at + length + 0.02);
  });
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
    // The koel: "ku-oo", climbing each time — low and warm, never shrill.
    for (let i = 0; i < 4; i++) {
      const pitch = 640 + i * 48 + random(-12, 12);
      note(ac, at + i * 0.68, pitch * 0.95, pitch, 0.15, 0.042);
      note(ac, at + i * 0.68 + 0.19, pitch * 1.16, pitch * 1.38, 0.34, 0.065);
    }
    return random(8, 13);
  }
  if (season === 'summer') {
    // A dove in the heat: a long soft coo, twice.
    [0, 1.15].forEach((start) => {
      note(ac, at + start, 430, 470, 0.22, 0.052);
      note(ac, at + start + 0.3, 490, 395, 0.62, 0.068);
    });
    return random(9, 15);
  }
  if (season === 'late-autumn') {
    // Crickets in a harvested field — a soft pulse train, well below the
    // needle-sharp 4 kHz of a real one.
    const cricket = random(2050, 2250);
    for (let i = 0; i < 5; i++) note(ac, at + i * 0.055, cricket, cricket * 1.02, 0.05, 0.014);
    return random(1.4, 2.6);
  }
  if (season === 'monsoon') {
    // An occasional droplet off a leaf — a low soft plip, now and then.
    note(ac, at, random(750, 1250), random(480, 700), 0.09, 0.018);
    return random(0.9, 2.4);
  }
  // Small birds in the morning cold, or over the kash: gentle two-note
  // murmurs in the low kHz, far from a morning-glass squeak.
  const chirps = 2 + Math.floor(random(0, 3));
  const base = random(1700, 2100);
  for (let i = 0; i < chirps; i++) {
    const from = base + random(-120, 160);
    note(ac, at + i * 0.16, from, from * 1.24, 0.1, 0.02);
  }
  return random(5, 10);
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
  const filter = hush;
  beds = [];
  out = null;
  hush = null;
  playing = null;
  if (!gate) return;
  // Fade out instead of cutting, so switching seasons never clicks.
  const now = gate.context.currentTime;
  gate.gain.cancelScheduledValues(now);
  gate.gain.setValueAtTime(Math.max(0.0001, gate.gain.value), now);
  gate.gain.linearRampToValueAtTime(0.0001, now + 0.15);
  window.setTimeout(() => {
    old.forEach((source) => {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    });
    gate.disconnect();
    if (filter) filter.disconnect();
  }, 200);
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
  // Everything the season makes passes this soft hush first — highs above
  // ~3.2 kHz are rolled off before they can reach the ear.
  hush = ac.createBiquadFilter();
  hush.type = 'lowpass';
  hush.frequency.value = 3200;
  hush.Q.value = 0.4;
  out.connect(hush);
  hush.connect(ac.destination);
  // Arrive gently over a second, never as a sudden sheet of noise.
  const now = ac.currentTime;
  out.gain.setValueAtTime(0.0001, now);
  out.gain.linearRampToValueAtTime(level, now + 0.9);
  if (season === 'monsoon') {
    bed(ac, 'lowpass', 1100, 0.5, 0.13);
    bed(ac, 'bandpass', 2400, 0.7, 0.011, 0.4, 0.005);
  } else if (season === 'winter') bed(ac, 'bandpass', 400, 0.8, 0.075, 0.07, 0.045);
  else if (season === 'autumn') bed(ac, 'bandpass', 650, 0.6, 0.042, 0.11, 0.025);
  else if (season === 'summer') {
    // Warm leaf-rustle underneath, and far-off cicadas as a faint shimmer —
    // low-Q and quiet, where the old 5.2 kHz whistle used to sting.
    bed(ac, 'bandpass', 600, 0.7, 0.028, 0.09, 0.012);
    bed(ac, 'bandpass', 3000, 2.2, 0.016, 11, 0.009);
  } else if (season === 'late-autumn') bed(ac, 'lowpass', 320, 0.7, 0.06, 0.1, 0.03);
  else bed(ac, 'bandpass', 650, 0.6, 0.028, 0.1, 0.015);
  next(ac, season, call(ac, season));
}

/** Quieter while a game is on — eased down, never snapped. */
export function calmAmbience(calm: boolean): void {
  level = calm ? 0.4 : 1;
  if (!out) return;
  const now = out.context.currentTime;
  out.gain.cancelScheduledValues(now);
  out.gain.setTargetAtTime(level, now, 0.4);
}

/** The noise a surprise makes, if season sounds are on. */
export function surpriseSound(kind: 'thunder' | 'gust' | 'koel'): void {
  const ac = playing ? audio() : null;
  if (!ac || !out) return;
  if (kind === 'thunder') swell(ac, 'lowpass', 90, 190, 0.55, 3.8);
  else if (kind === 'gust') swell(ac, 'bandpass', 260, 900, 0.32, 5);
  else call(ac, 'spring');
}
