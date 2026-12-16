import { GAME_STATUS } from '../../core/constants.js';
import { formatPad } from './HudController.js';

/**
 * Coordinates mutually exclusive LCD overlays (Pause, Help, Stage Clear, Shop, Record Entry).
 */
export class OverlayManager {
  constructor({ elements, shopModal, recordModal, renderer, leaderboardService }) {
    this.el = elements;
    this.shopModal = shopModal;
    this.recordModal = recordModal;
    this.renderer = renderer;
    this.leaderboardService = leaderboardService;
    this.helpOpen = false;
    this.helpPausedActiveRun = false;
    this.startGameAfterHelp = false;
    this.snapshotCapturedForStatus = null;
  }

  isHelpOpen() {
    return this.helpOpen;
  }

  getSnapshotCapturedForStatus() {
    return this.snapshotCapturedForStatus;
  }

  clearSnapshotStatus() {
    this.snapshotCapturedForStatus = null;
  }

  sync(state) {
    const { overlayHelp, overlayPause, overlayClear, overlayShop, canvasWrap } = this.el;
    overlayHelp.classList.toggle('hidden', !this.helpOpen);
    overlayPause.classList.toggle('hidden', this.helpOpen || state.status !== GAME_STATUS.PAUSED);
    overlayClear.classList.toggle(
      'hidden',
      this.helpOpen || state.status !== GAME_STATUS.STAGE_CLEAR
    );
    overlayShop.classList.toggle('hidden', this.helpOpen || state.status !== GAME_STATUS.SHOP);

    if (state.status !== GAME_STATUS.GAME_OVER && this.recordModal.isAwaitingEntry()) {
      this.recordModal.close();
    }

    const isSplash = state.status === GAME_STATUS.TITLE || state.status === GAME_STATUS.GAME_OVER;
    canvasWrap.classList.toggle(
      'clickable',
      !this.helpOpen && isSplash && !this.recordModal.isAwaitingEntry()
    );

    if (state.status === GAME_STATUS.SHOP) {
      this.shopModal.render(state);
    }
  }

  updatePauseDetails(state) {
    const { pauseSector, pauseStats } = this.el;
    pauseSector.textContent = `SECTOR ${formatPad(state.level, 2)} · ${state.levelConfig.layoutLabel.toUpperCase()}`;
    const snakeLen = state.snake.segments.length || state.levelConfig.startLength;
    pauseStats.textContent = `LVL ${formatPad(state.level, 2)} · PTS ${formatPad(state.totalScore, 5)} · LEN ${formatPad(snakeLen, 2)}`;
  }

  captureSnapshot(state) {
    this.renderer.render(state, performance.now(), {
      records: this.leaderboardService.getCachedRecords(),
      snapshotOnly: true,
    });
    return this.el.canvas.toDataURL('image/png');
  }

  renderStageClearSummary(state, summary) {
    const { clearSnapshot, clearBreakdown } = this.el;
    clearSnapshot.src = this.captureSnapshot(state);
    const lureSec = (summary.lureTimeMs / 1000).toFixed(1);
    clearBreakdown.innerHTML = [
      `SECTOR <strong>${formatPad(summary.level, 2)}</strong> CLEARED!`,
      `LURE TIME (${lureSec}s): <strong>+${summary.lureScore}</strong>`,
      `SNAKE LEN (${summary.finalLength}×10): <strong>+${summary.lengthScore}</strong>`,
      `LVL ${formatPad(summary.level, 2)} BONUS: <strong>+${summary.levelBonus}</strong>`,
      `STAGE TOTAL: <strong>+${summary.stageScore}</strong>`,
      `SHOP WALLET: <strong>${formatPad(state.walletPoints, 5)} PTS</strong>`,
      `RUN SCORE: <strong>${formatPad(summary.totalScore, 5)}</strong>`,
    ].join('<br/>');
    this.snapshotCapturedForStatus = GAME_STATUS.STAGE_CLEAR;
  }
}
