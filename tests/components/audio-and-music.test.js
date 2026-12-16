// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GAME_STATUS } from '../../src/core/constants.js';
import { createGameState, startStage } from '../../src/core/engine.js';
import { RetroAudio } from '../../src/ui/graphics/audio.js';
import { RetroMusicSequencer } from '../../src/ui/graphics/music.js';

function createMockAudioContext() {
  const createdOscillators = [];
  const ctx = {
    currentTime: 10,
    state: 'running',
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'square',
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      createdOscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    })),
  };
  return { ctx, createdOscillators };
}

describe('RetroAudio & RetroMusicSequencer Component Tests', () => {
  let origAudioCtx;

  beforeEach(() => {
    origAudioCtx = window.AudioContext;
  });

  afterEach(() => {
    window.AudioContext = origAudioCtx;
    vi.useRealTimers();
  });

  it('triggers piezo SFX oscillators when unmuted and safely no-ops when muted or unsupported', () => {
    const mockAudio = createMockAudioContext();
    window.AudioContext = vi.fn(() => mockAudio.ctx);

    const audio = new RetroAudio();
    audio.playAmmoPickup();
    audio.playBaitDropped();
    audio.playDropBlocked();
    audio.playBaitEaten();
    audio.playShedScale();
    audio.playLifeLost();
    audio.playStageClear();
    audio.playGameOver();
    audio.playUpgradeBought();
    audio.playCountdownTick(false);
    audio.playCountdownTick(true);

    expect(mockAudio.createdOscillators.length).toBeGreaterThan(15);

    const countBeforeMute = mockAudio.createdOscillators.length;
    audio.setMuted(true);
    audio.playStageClear();
    expect(mockAudio.createdOscillators.length).toBe(countBeforeMute);

    // No AudioContext available
    window.AudioContext = undefined;
    const silentAudio = new RetroAudio();
    expect(() => silentAudio.playAmmoPickup()).not.toThrow();
  });

  it('activates music layers across 25% fill threshold and stops on pause/mute', () => {
    vi.useFakeTimers();
    const mockAudio = createMockAudioContext();
    const seq = new RetroMusicSequencer(() => mockAudio.ctx);
    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });

    // Start playing at initial length -> Layer 1 active, Layer 2/3 off
    seq.sync(state);
    expect(seq.running).toBe(true);
    expect(seq.profile.layer1).toBe(true);
    expect(seq.profile.layer2).toBe(false);
    expect(seq.profile.layer3).toBe(false);

    // Grow snake past 25% fill -> Layer 1, 2, and 3 all active
    const quarterLen = Math.ceil(state.initialAvailableTiles * 0.25);
    while (state.snake.segments.length < quarterLen) {
      state.snake.segments.push({ ...state.snake.segments[0] });
    }
    seq.sync(state);
    expect(seq.profile.layer2).toBe(true);
    expect(seq.profile.layer3).toBe(true);

    // Schedule step executes oscillators for all 3 layers
    const beforeStep = mockAudio.createdOscillators.length;
    seq.scheduleStep(mockAudio.ctx, 0, 10.1);
    expect(mockAudio.createdOscillators.length).toBeGreaterThan(beforeStep);

    // Pause stops sequencer
    state.status = GAME_STATUS.PAUSED;
    seq.sync(state);
    expect(seq.running).toBe(false);

    // Muting stops sequencer
    state.status = GAME_STATUS.PLAYING;
    seq.sync(state);
    expect(seq.running).toBe(true);
    seq.setMuted(true);
    expect(seq.running).toBe(false);
  });
});
