import {
  PATTERN_STEPS,
  LAYER1_BASS,
  LAYER2_EERIE_SYNTH,
  LAYER3_COUNTER_BASS,
  midiToHz,
  computeMusicProfile,
} from '../../core/music.js';
import { GAME_STATUS } from '../../core/constants.js';

export class RetroMusicSequencer {
  constructor(getContext) {
    this.getContext = getContext;
    this.muted = false;
    this.running = false;
    this.stepIndex = 0;
    this.nextStepTime = 0;
    this.timerId = null;
    this.profile = {
      active: false,
      bpm: 108,
      stepMs: 60000 / (108 * 4),
      layer1: false,
      layer2: false,
      layer3: false,
    };
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stop(false);
    }
  }

  scheduleVoice(ctx, midi, startTime, durationSec, type, gainVal) {
    if (midi == null) return;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(midiToHz(midi), startTime);

    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.linearRampToValueAtTime(gainVal, startTime + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.015);
  }

  scheduleStep(ctx, idx, startTime) {
    const p = this.profile;
    const stepSec = p.stepMs / 1000;
    if (p.layer1) {
      this.scheduleVoice(ctx, LAYER1_BASS[idx], startTime, stepSec * 1.45, 'triangle', 0.11);
    }
    if (p.layer2) {
      this.scheduleVoice(ctx, LAYER2_EERIE_SYNTH[idx], startTime, stepSec * 1.25, 'square', 0.032);
    }
    if (p.layer3) {
      this.scheduleVoice(ctx, LAYER3_COUNTER_BASS[idx], startTime, stepSec * 0.85, 'sawtooth', 0.044);
    }
  }

  schedulerTick() {
    if (!this.running || this.muted || !this.profile.active) return;
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running') return;

    const scheduleAheadSec = 0.09;
    if (this.nextStepTime < ctx.currentTime - 0.15) {
      this.nextStepTime = ctx.currentTime + 0.02;
    }

    while (this.nextStepTime < ctx.currentTime + scheduleAheadSec) {
      this.scheduleStep(ctx, this.stepIndex, this.nextStepTime);
      this.nextStepTime += this.profile.stepMs / 1000;
      this.stepIndex = (this.stepIndex + 1) % PATTERN_STEPS;
    }
  }

  start() {
    if (this.running || this.muted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    this.running = true;
    this.nextStepTime = ctx.currentTime + 0.02;
    this.timerId = setInterval(() => this.schedulerTick(), 25);
  }

  stop(resetPattern = true) {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.running = false;
    if (resetPattern) {
      this.stepIndex = 0;
    }
  }

  sync(state) {
    const nextProfile = computeMusicProfile({
      length: state.snake.segments.length || state.levelConfig.startLength,
      startLength: state.levelConfig.startLength,
      level: state.level,
      status: state.status,
      initialAvailableTiles: state.initialAvailableTiles,
    });
    this.profile = nextProfile;

    if (!nextProfile.active || this.muted || state.countdownRemainingMs > 0) {
      const resetPattern = state.status !== GAME_STATUS.PAUSED;
      this.stop(resetPattern);
      return;
    }

    if (!this.running) {
      this.start();
    }
  }
}
