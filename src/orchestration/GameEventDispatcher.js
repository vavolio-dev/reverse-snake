import { HAPTIC_PATTERNS, triggerHaptic } from '../ui/graphics/haptics.js';

/**
 * Open/Closed domain event dispatcher.
 * New event reactions can be registered without modifying core dispatch logic.
 */
export class GameEventDispatcher {
  constructor() {
    this.handlers = new Map();
  }

  register(eventType, handler) {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, []);
    }
    this.handlers.get(eventType).push(handler);
    return this;
  }

  dispatch(events, context) {
    if (!Array.isArray(events) || events.length === 0) return;
    for (const ev of events) {
      const list = this.handlers.get(ev.type);
      if (!list) continue;
      for (const handler of list) {
        handler(ev, context);
      }
    }
  }
}

/**
 * Registers the standard Reverse Snake audio, haptic, UI, and integrity event handlers.
 */
export function createDefaultEventDispatcher() {
  const dispatcher = new GameEventDispatcher();

  dispatcher
    .register('ammo_pickup', (_ev, { audio }) => {
      audio.playAmmoPickup();
      triggerHaptic(HAPTIC_PATTERNS.AMMO_PICKUP);
    })
    .register('bait_dropped', (_ev, { audio }) => {
      audio.playBaitDropped();
      triggerHaptic(HAPTIC_PATTERNS.THROW);
    })
    .register('drop_blocked', (_ev, { audio }) => {
      audio.playDropBlocked();
    })
    .register('bait_eaten', (_ev, { audio }) => {
      audio.playBaitEaten();
    })
    .register('shed_scale', (_ev, { audio }) => {
      audio.playShedScale();
    })
    .register('life_lost', (_ev, { audio }) => {
      audio.playLifeLost();
      triggerHaptic(HAPTIC_PATTERNS.BUG_DEATH);
    })
    .register('stage_clear', (ev, { audio, overlays, state, runTracker, leaderboardService }) => {
      audio.playStageClear();
      overlays.renderStageClearSummary(state, ev.summary);
      const sealedStage = runTracker.sealStageClear({
        level: ev.summary.level,
        finalLength: ev.summary.finalLength,
        stageScore: ev.summary.stageScore,
        lureTimeMs: ev.summary.lureTimeMs,
        debugTainted: Boolean(state.debugTainted),
      });
      if (sealedStage && !state.debugTainted) {
        leaderboardService.checkpointStage(sealedStage, runTracker);
      }
    })
    .register('game_over', (_ev, { audio, overlays, onGameOver }) => {
      audio.playGameOver();
      triggerHaptic(HAPTIC_PATTERNS.BUG_DEATH);
      overlays.clearSnapshotStatus();
      onGameOver();
    })
    .register('returned_to_title', (_ev, { recordModal, overlays, leaderboardService, markSplashDirty }) => {
      recordModal.close();
      overlays.clearSnapshotStatus();
      markSplashDirty();
      leaderboardService.fetchLeaderboard();
    })
    .register('upgrade_bought', (_ev, { audio }) => {
      audio.playUpgradeBought();
    })
    .register('purchase_failed', (_ev, { audio }) => {
      audio.playDropBlocked();
    })
    .register('countdown_tick', (_ev, { audio }) => {
      audio.playCountdownTick(false);
    })
    .register('countdown_go', (_ev, { audio }) => {
      audio.playCountdownTick(true);
    });

  return dispatcher;
}
