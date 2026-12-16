import {
  describe,
  it,
  expect,
} from 'vitest';

import {
  GRID_COLS,
  GRID_ROWS,
  GAME_STATUS,
  GAME_VERSION,
  INITIAL_THROW_POWER,
  DEFAULT_MAX_ACTIVE_BAITS,
  DEFAULT_STARTING_LIVES,
  BAIT_SLOWDOWN_PERCENT,
  MIN_SNAKE_TICK_MS,
  RUN_COUNTDOWN_MS,
  GAME_OVER_TIMEOUT_MS,
  SCORE_CONFIG,
  SHED_FILL_THRESHOLD,
  SHED_BAITS_PER_DROP,
  getLevelConfig,
} from '../../src/core/constants.js';
import {
  PATTERN_STEPS,
  LAYER1_BASS,
  LAYER2_EERIE_SYNTH,
  LAYER3_COUNTER_BASS,
  midiToHz,
  getMusicThresholds,
  computeMusicProfile,
} from '../../src/core/music.js';

describe('Adaptive 8-Bit Soundtrack Profile', () => {
  it('unlocks layer 2 at 8% fill, layer 3 at 12.5% fill, and reaches MAX_MUSIC_BPM at 25% fill capacity', () => {
    const t625 = getMusicThresholds(5, 625);
    expect(t625).toEqual({ tier2Length: 50, tier3Length: 79 });

    // Inactive outside PLAYING
    const paused = computeMusicProfile({
      length: 157,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PAUSED,
      initialAvailableTiles: 625,
    });
    expect(paused.active).toBe(false);
    expect(paused.layer1).toBe(false);

    // Start of Level 1 (~0.8% fill): relaxing bass only, well below full speed
    const p1 = computeMusicProfile({
      length: 5,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(p1.active).toBe(true);
    expect(p1.layer1).toBe(true);
    expect(p1.layer2).toBe(false);
    expect(p1.layer3).toBe(false);
    expect(p1.bpm).toBeLessThan(120);

    // 8% fill (50 segments): eerie synth joins, BPM accelerates, layer3 still off
    const p2 = computeMusicProfile({
      length: 50,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(p2.layer1).toBe(true);
    expect(p2.layer2).toBe(true);
    expect(p2.layer3).toBe(false);
    expect(p2.bpm).toBeGreaterThan(p1.bpm);
    expect(p2.bpm).toBeLessThan(188);
    expect(p2.stepMs).toBeLessThan(p1.stepMs);

    // Just below 12.5% fill (78 segments): layer3 still off
    const pAlmost = computeMusicProfile({
      length: 78,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(pAlmost.layer3).toBe(false);

    // 12.5% fill (79 segments): layer3 joins
    const pLayer3 = computeMusicProfile({
      length: 79,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(pLayer3.layer3).toBe(true);

    // 25% fill capacity (157 segments): all 3 instruments kick in at full speed (188 BPM)
    const p3 = computeMusicProfile({
      length: 157,
      startLength: 5,
      level: 1,
      status: GAME_STATUS.PLAYING,
      initialAvailableTiles: 625,
    });
    expect(p3.layer1).toBe(true);
    expect(p3.layer2).toBe(true);
    expect(p3.layer3).toBe(true);
    expect(p3.bpm).toBe(188);
    expect(p3.bpm).toBeGreaterThan(p2.bpm);
  });

  it('defines matching 32-step patterns where counter-bass follows synth downbeats 2 octaves below', () => {
    expect(PATTERN_STEPS).toBe(32);
    expect(LAYER1_BASS.length).toBe(32);
    expect(LAYER2_EERIE_SYNTH.length).toBe(32);
    expect(LAYER3_COUNTER_BASS.length).toBe(32);

    expect(midiToHz(69)).toBeCloseTo(440, 4);

    for (let i = 0; i < 32; i += 2) {
      if (LAYER2_EERIE_SYNTH[i] != null) {
        expect(LAYER3_COUNTER_BASS[i]).toBe(LAYER2_EERIE_SYNTH[i] - 24);
      }
    }
  });
});
