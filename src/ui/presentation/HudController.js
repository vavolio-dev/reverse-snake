import { GAME_STATUS, MAX_LIVES_CAP } from '../../core/constants.js';
import { canDropBait, isSnakeInLureRadius } from '../../core/engine.js';
import { renderLivesSvgMarkup } from '../assets/hearts.js';
import {
  renderHandIcon,
  renderHelpIcon,
  renderMusicIcon,
  renderPaletteIcon,
  renderPauseIcon,
  renderSoundIcon,
} from '../assets/bezelIcons.js';
import { detectBrowserMobileLayout } from '../graphics/layout.js';

export function formatPad(num, digits) {
  return String(Math.max(0, Math.floor(num))).padStart(digits, '0');
}

export function renderAmmoIcons(ammo, maxAmmo) {
  let out = '';
  for (let i = 0; i < maxAmmo; i += 1) {
    out += i < ammo ? '[●]' : '[○]';
  }
  return out;
}

/**
 * Presentation controller for the Nokia LCD top HUD, bezel action icons,
 * mobile/desktop layout classes, and drop-button readiness indicators.
 */
export class HudController {
  constructor({ elements, audio, music, onHandednessChange }) {
    this.el = elements;
    this.audio = audio;
    this.music = music;
    this.onHandednessChange = onHandednessChange;
    this.lastLivesRenderedKey = '';
  }

  syncHandednessClass(handedness) {
    document.body.classList.toggle('handed-left', handedness === 'left');
    document.body.classList.toggle('handed-right', handedness !== 'left');
  }

  syncLayoutMode() {
    const mobile = detectBrowserMobileLayout();
    document.body.classList.toggle('mode-mobile', mobile);
    document.body.classList.toggle('mode-desktop', !mobile);
    return mobile;
  }

  syncBezelIcons({ state, currentPalette, handedness }) {
    const { btnPalette, btnSound, btnMusic, btnHandedness, btnHelp, btnPause } = this.el;
    btnPalette.innerHTML = renderPaletteIcon(currentPalette);
    btnSound.innerHTML = renderSoundIcon(this.audio.muted);
    btnSound.classList.toggle('is-muted', this.audio.muted);
    btnMusic.innerHTML = renderMusicIcon(this.music.muted);
    btnMusic.classList.toggle('is-muted', this.music.muted);
    if (btnHandedness) {
      btnHandedness.innerHTML = renderHandIcon(handedness);
      btnHandedness.title =
        handedness === 'left'
          ? 'Left-Handed Layout (75:25) — Tap for Right-Handed (25:75)'
          : 'Right-Handed Layout (25:75) — Tap for Left-Handed (75:25)';
    }
    btnHelp.innerHTML = renderHelpIcon();
    btnPause.innerHTML = renderPauseIcon(state.status === GAME_STATUS.PAUSED);
    btnPause.title = state.status === GAME_STATUS.PAUSED ? 'Resume (P)' : 'Pause (P)';
  }

  update(state) {
    const { hudLevel, hudLives, hudScore, hudLength, hudAmmo, dropBtns, dropSubs, mobileSwipeHint } =
      this.el;

    hudLevel.textContent = `LVL ${formatPad(state.level, 2)}`;
    const livesKey = `${state.lives}/${MAX_LIVES_CAP}`;
    if (livesKey !== this.lastLivesRenderedKey) {
      hudLives.innerHTML = renderLivesSvgMarkup(state.lives, MAX_LIVES_CAP);
      hudLives.setAttribute('aria-label', `Lives: ${state.lives} of ${MAX_LIVES_CAP}`);
      this.lastLivesRenderedKey = livesKey;
    }

    const displayPoints =
      state.status === GAME_STATUS.PLAYING
        ? state.walletPoints + state.stageLureScoreEarned
        : state.walletPoints;
    hudScore.textContent = formatPad(displayPoints, 5);

    const snakeLen = state.snake.segments.length || state.levelConfig.startLength;
    hudLength.textContent = `LEN: ${formatPad(snakeLen, 2)}`;
    hudAmmo.textContent = renderAmmoIcons(state.bug.ammo, state.bug.maxAmmo);

    const inLure = isSnakeInLureRadius(state);
    const countingDown = state.status === GAME_STATUS.PLAYING && state.countdownRemainingMs > 0;
    const ready = !countingDown && canDropBait(state);

    let dropSubText = `LURE ${state.bug.lureRadius}`;
    let hintText = 'DRAG HERE TO STEER';
    if (countingDown) {
      dropSubText = `WAIT ${Math.ceil(state.countdownRemainingMs / 1000)}`;
      hintText = 'DRAG TO BUFFER TURN';
    } else if (ready) {
      dropSubText = `THW ${state.bug.throwPower}`;
      hintText = 'SNAKE IN LURE · THROW!';
    } else if (state.bug.ammo <= 0) {
      dropSubText = 'NO [+]';
      hintText = inLure ? '+LURE PTS! FIND [+]' : 'SCAVENGE [+] AMMO';
    } else {
      dropSubText = `R:${state.bug.lureRadius}`;
      hintText = 'DRAG HERE TO STEER';
    }

    for (const btn of dropBtns) {
      btn.disabled = !ready;
      btn.classList.toggle('ready', ready);
    }
    for (const sub of dropSubs) {
      sub.textContent = dropSubText;
    }
    if (mobileSwipeHint) {
      mobileSwipeHint.textContent = hintText;
    }
  }
}
