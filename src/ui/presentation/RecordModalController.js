import { formatPad } from './HudController.js';

/**
 * Presentation controller for the Top-5 Leaderboard 5-char player ID entry modal.
 */
export class RecordModalController {
  constructor({ elements, leaderboardService, onSplashDirty }) {
    this.el = elements;
    this.leaderboardService = leaderboardService;
    this.onSplashDirty = onSplashDirty;
    this.awaitingEntry = false;
    this.pendingRun = null;
  }

  isAwaitingEntry() {
    return this.awaitingEntry;
  }

  open(run) {
    const { overlayRecord, recordDeathReason, recordRunSummary, inputPlayerId } = this.el;
    this.pendingRun = run;
    this.awaitingEntry = true;
    const defaultBugId = this.leaderboardService.getNextDefaultPlayerId();
    recordDeathReason.textContent = run.reason || '';
    recordDeathReason.classList.toggle('hidden', !run.reason);
    recordRunSummary.textContent = `LVL ${formatPad(run.level, 2)} · LEN ${formatPad(run.bestLength, 3)} · PTS ${formatPad(run.score, 5)} · WALLET ${formatPad(run.availablePoints || 0, 5)}`;
    overlayRecord.classList.remove('hidden');
    inputPlayerId.placeholder = defaultBugId;
    inputPlayerId.value = '';
    setTimeout(() => inputPlayerId.focus(), 20);
  }

  close() {
    this.awaitingEntry = false;
    this.pendingRun = null;
    this.el.overlayRecord.classList.add('hidden');
    if (this.onSplashDirty) this.onSplashDirty();
  }

  consumePendingRun(rawId) {
    if (!this.pendingRun) return null;
    const runToSave = { ...this.pendingRun, id: rawId };
    this.close();
    return runToSave;
  }
}
