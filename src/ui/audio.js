export class RetroAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  getOrCreateContext() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  ensureContext() {
    if (this.muted) return null;
    return this.getOrCreateContext();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  playTone(freq, durationSec, { type = 'square', gain = 0.08, delay = 0, slideTo = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), start + durationSec);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + durationSec + 0.01);
  }

  playAmmoPickup() {
    this.playTone(660, 0.055, { gain: 0.07 });
    this.playTone(990, 0.075, { gain: 0.07, delay: 0.055 });
  }

  playBaitDropped() {
    this.playTone(520, 0.045, { gain: 0.08 });
    this.playTone(390, 0.06, { gain: 0.07, delay: 0.045 });
  }

  playDropBlocked() {
    this.playTone(170, 0.065, { gain: 0.05 });
  }

  playBaitEaten() {
    this.playTone(260, 0.05, { gain: 0.08, slideTo: 180 });
    this.playTone(340, 0.06, { gain: 0.07, delay: 0.045, slideTo: 480 });
  }

  playShedScale() {
    this.playTone(145, 0.055, { gain: 0.06, slideTo: 105 });
  }

  playLifeLost() {
    this.playTone(320, 0.09, { gain: 0.08, slideTo: 190 });
    this.playTone(210, 0.14, { gain: 0.08, delay: 0.09, slideTo: 130 });
  }

  playStageClear() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.11, { gain: 0.08, delay: idx * 0.085 });
    });
  }

  playGameOver() {
    this.playTone(392, 0.12, { gain: 0.08, slideTo: 311 });
    this.playTone(293, 0.14, { gain: 0.08, delay: 0.12, slideTo: 220 });
    this.playTone(185, 0.28, { gain: 0.08, delay: 0.25, slideTo: 110 });
  }

  playUpgradeBought() {
    this.playTone(523.25, 0.06, { gain: 0.07 });
    this.playTone(659.25, 0.06, { gain: 0.07, delay: 0.06 });
    this.playTone(1046.5, 0.1, { gain: 0.08, delay: 0.12 });
  }

  playCountdownTick(isGo = false) {
    if (isGo) {
      this.playTone(880, 0.12, { gain: 0.09, slideTo: 1046.5 });
    } else {
      this.playTone(440, 0.075, { gain: 0.07 });
    }
  }
}
