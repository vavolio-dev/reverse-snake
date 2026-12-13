import { GAME_STATUS } from './constants.js';

export const PATTERN_STEPS = 32;

// Layer 1: Relaxing, repetitive A-minor bass ostinato (Triangle)
export const LAYER1_BASS = [
  45, null, 45, null, 40, null, 45, null, 43, null, 45, null, 40, null, 43, null,
  45, null, 45, null, 40, null, 45, null, 41, null, 41, null, 40, null, 43, null,
];

// Layer 2: High-pitched eerie harmonic-minor / tritone synth motif (Square)
export const LAYER2_EERIE_SYNTH = [
  81, null, 88, null, 89, 88, 84, null, 87, null, 88, null, 83, null, 84, null,
  81, null, 88, null, 89, null, 86, null, 84, null, 83, null, 80, null, 83, null,
];

// Layer 3: Driving counter-bass mirroring Layer 2 two octaves below (-24st) with octave/fifth fills
export const LAYER3_COUNTER_BASS = [
  57, 45, 64, 52, 65, 64, 60, 48, 63, 51, 64, 52, 59, 47, 60, 48,
  57, 45, 64, 52, 65, 53, 62, 50, 60, 48, 59, 47, 56, 44, 59, 52,
];

export const BASE_MUSIC_BPM = 108;
export const MAX_MUSIC_BPM = 188;

export function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function getMusicThresholds(startLength) {
  const base = Math.max(1, Math.floor(startLength));
  return {
    tier2Length: Math.round(base * 1.6),
    tier3Length: base * 3,
  };
}

export function computeMusicProfile({
  length,
  startLength,
  level = 1,
  status = GAME_STATUS.PLAYING,
}) {
  const active = status === GAME_STATUS.PLAYING;
  const safeStart = Math.max(1, Math.floor(startLength));
  const safeLen = Math.max(safeStart, Math.floor(length));
  const growth = Math.max(0, safeLen - safeStart);
  const { tier2Length, tier3Length } = getMusicThresholds(safeStart);

  const bpm = Math.min(MAX_MUSIC_BPM, Math.round(BASE_MUSIC_BPM + growth * 3.5 + (level - 1) * 4));
  const stepMs = 60000 / (bpm * 4);

  return {
    active,
    bpm,
    stepMs,
    layer1: active,
    layer2: active && safeLen >= tier2Length,
    layer3: active && safeLen >= tier3Length,
    tier2Length,
    tier3Length,
  };
}
