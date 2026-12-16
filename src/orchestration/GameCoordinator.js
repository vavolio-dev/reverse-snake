import { GAME_STATUS } from '../core/constants.js';
import {
  drainEvents,
  openShop,
  pauseGame,
  proceedFromShop,
  queueBugDirection,
  startStage,
  togglePause,
  triggerDropBait,
  updateGame,
} from '../core/engine.js';
import { qualifiesForLeaderboard } from '../core/scoring.js';
import { getShopItemsView, purchaseUpgrade } from '../core/shop.js';
import { isSupabaseConfigured } from '../services/supabaseLeaderboard.js';
import { GAMEOVER_ANIM_FRAME_MS, TITLE_ANIM_FRAME_MS } from '../ui/graphics/splashArt.js';

/**
 * Application orchestration coordinator connecting pure simulation (`src/core/`),
 * services, presentation controllers, input controllers, and the RAF loop.
 */
export class GameCoordinator {
  constructor({
    state,
    runTracker,
    supabaseConfig,
    preferences,
    leaderboardService,
    renderer,
    audio,
    music,
    hud,
    overlays,
    shopModal,
    recordModal,
    eventDispatcher,
  }) {
    this.state = state;
    this.runTracker = runTracker;
    this.supabaseConfig = supabaseConfig;
    this.preferences = preferences;
    this.leaderboardService = leaderboardService;
    this.renderer = renderer;
    this.audio = audio;
    this.music = music;
    this.hud = hud;
    this.overlays = overlays;
    this.shopModal = shopModal;
    this.recordModal = recordModal;
    this.eventDispatcher = eventDispatcher;

    this.currentPalette = 'classic';
    this.handedness = preferences.getHandedness();
    this.lastStaticSplashKey = null;
    this.lastFrameTime = typeof performance !== 'undefined' ? performance.now() : 0;
    this.rafId = null;
  }

  markSplashDirty() {
    this.lastStaticSplashKey = null;
  }

  syncUI() {
    this.handleEvents();
    this.overlays.sync(this.state);
    this.hud.update(this.state);
  }

  syncAll() {
    this.hud.syncHandednessClass(this.handedness);
    this.overlays.sync(this.state);
    this.hud.update(this.state);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
  }

  handleEvents() {
    const events = drainEvents(this.state);
    this.eventDispatcher.dispatch(events, {
      state: this.state,
      audio: this.audio,
      overlays: this.overlays,
      recordModal: this.recordModal,
      runTracker: this.runTracker,
      leaderboardService: this.leaderboardService,
      markSplashDirty: () => this.markSplashDirty(),
      onGameOver: () => this.handleGameOverLeaderboard(this.state),
    });
  }

  async handleGameOverLeaderboard(targetState) {
    const availablePoints = Math.max(0, Math.floor(Number(targetState.walletPoints) || 0));
    const sealedFinal = this.runTracker.sealGameOver({
      level: targetState.level,
      bestLength: targetState.levelBestLength ?? targetState.bestSnakeLength,
      totalScore: targetState.totalScore,
      availablePoints,
      stageLureTimeMs: targetState.stageLureTimeMs,
      debugTainted: Boolean(targetState.debugTainted),
    });
    const run = {
      level: targetState.level,
      bestLength: targetState.levelBestLength ?? targetState.bestSnakeLength,
      score: targetState.totalScore,
      availablePoints,
      reason: targetState.lastEndReason || '',
      sealedFinal,
    };

    await this.leaderboardService.fetchLeaderboard();
    if (this.state.status !== GAME_STATUS.GAME_OVER) return;
    if (
      !targetState.debugTainted &&
      this.runTracker.isTainted() &&
      isSupabaseConfigured(this.supabaseConfig)
    ) {
      return;
    }
    const cached = this.leaderboardService.getCachedRecords();
    if (qualifiesForLeaderboard(cached.entries, run)) {
      this.recordModal.open(run);
    }
  }

  openHelpOverlay({ startAfterClose = false } = {}) {
    if (this.overlays.helpOpen) return;
    this.overlays.startGameAfterHelp = startAfterClose;
    this.overlays.helpPausedActiveRun =
      !startAfterClose && this.state.status === GAME_STATUS.PLAYING;
    if (this.overlays.helpPausedActiveRun) {
      pauseGame(this.state);
      this.overlays.updatePauseDetails(this.state);
      this.music.sync(this.state);
    }
    this.overlays.helpOpen = true;
    this.overlays.sync(this.state);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
  }

  closeHelpOverlay() {
    if (!this.overlays.helpOpen) return;
    this.overlays.helpOpen = false;
    this.preferences.markHelpSeen();
    const shouldStartRun = this.overlays.startGameAfterHelp;
    this.overlays.startGameAfterHelp = false;

    if (shouldStartRun) {
      this.overlays.helpPausedActiveRun = false;
      this.startActualNewGame();
      return;
    }

    if (this.overlays.helpPausedActiveRun && this.state.status === GAME_STATUS.PAUSED) {
      this.overlays.helpPausedActiveRun = false;
      togglePause(this.state);
      this.audio.playCountdownTick(false);
      this.music.sync(this.state);
    } else {
      this.overlays.helpPausedActiveRun = false;
    }
    this.overlays.sync(this.state);
    this.hud.update(this.state);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
  }

  startActualNewGame() {
    this.audio.getOrCreateContext();
    this.overlays.clearSnapshotStatus();
    this.shopModal.resetSelection();
    startStage(this.state, 1, { resetScore: true, countdown: true });
    this.leaderboardService.beginRunSession(this.runTracker);
    this.audio.playCountdownTick(false);
    this.overlays.sync(this.state);
    this.hud.update(this.state);
    this.music.sync(this.state);
  }

  beginNewGame() {
    this.audio.getOrCreateContext();
    if (!this.preferences.hasSeenHelp()) {
      this.openHelpOverlay({ startAfterClose: true });
      return;
    }
    this.startActualNewGame();
  }

  openShopOverlay() {
    this.audio.getOrCreateContext();
    this.overlays.clearSnapshotStatus();
    this.shopModal.resetSelection();
    openShop(this.state);
    this.overlays.sync(this.state);
    this.hud.update(this.state);
    this.music.sync(this.state);
  }

  buySelectedShopUpgrade() {
    if (this.state.status !== GAME_STATUS.SHOP) return;
    const selected = this.shopModal.getSelectedItem(this.state);
    if (!selected) return;
    purchaseUpgrade(this.state, selected.id);
    this.handleEvents();
    this.shopModal.render(this.state);
    this.hud.update(this.state);
  }

  confirmShopAction() {
    if (this.shopModal.actionFocus === 'next') {
      this.advanceNextStage();
      return;
    }
    const items = getShopItemsView(this.state);
    const selected = items[this.shopModal.cursorIndex];
    if (selected && !selected.isMax && selected.affordable) {
      this.buySelectedShopUpgrade();
    } else {
      this.shopModal.actionFocus = 'next';
      this.shopModal.render(this.state);
    }
  }

  advanceNextStage() {
    this.audio.getOrCreateContext();
    this.overlays.clearSnapshotStatus();
    if (this.state.status === GAME_STATUS.SHOP) {
      proceedFromShop(this.state);
    } else {
      startStage(this.state, this.state.level + 1, { resetScore: false, countdown: true });
    }
    this.audio.playCountdownTick(false);
    this.overlays.sync(this.state);
    this.hud.update(this.state);
    this.music.sync(this.state);
  }

  handlePauseToggle() {
    if (this.overlays.isHelpOpen()) {
      this.closeHelpOverlay();
      return;
    }
    if (this.state.status !== GAME_STATUS.PLAYING && this.state.status !== GAME_STATUS.PAUSED) {
      return;
    }
    const wasPaused = this.state.status === GAME_STATUS.PAUSED;
    togglePause(this.state);
    if (wasPaused) {
      this.audio.playCountdownTick(false);
    } else {
      this.overlays.updatePauseDetails(this.state);
    }
    this.overlays.sync(this.state);
    this.hud.update(this.state);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
    this.music.sync(this.state);
  }

  steer(dir) {
    queueBugDirection(this.state, dir);
  }

  dropBait() {
    if (this.state.status !== GAME_STATUS.PLAYING) return;
    triggerDropBait(this.state);
    this.handleEvents();
    this.hud.update(this.state);
  }

  togglePalette() {
    this.currentPalette = this.currentPalette === 'classic' ? 'backlight' : 'classic';
    document.body.classList.toggle('theme-backlight', this.currentPalette === 'backlight');
    document.body.classList.toggle('theme-classic', this.currentPalette === 'classic');
    this.renderer.setPalette(this.currentPalette);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
    this.markSplashDirty();
  }

  toggleSoundMute() {
    this.audio.setMuted(!this.audio.muted);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
    if (!this.audio.muted) {
      this.audio.ensureContext();
      this.audio.playAmmoPickup();
    }
  }

  toggleMusicMute() {
    this.music.setMuted(!this.music.muted);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
    if (!this.music.muted) {
      this.audio.getOrCreateContext();
    }
    this.music.sync(this.state);
  }

  toggleHandedness() {
    this.handedness = this.handedness === 'left' ? 'right' : 'left';
    this.preferences.setHandedness(this.handedness);
    this.hud.syncHandednessClass(this.handedness);
    this.hud.syncBezelIcons({
      state: this.state,
      currentPalette: this.currentPalette,
      handedness: this.handedness,
    });
    this.audio.ensureContext();
  }

  tickLoop(now) {
    const dt = now - this.lastFrameTime;
    this.lastFrameTime = now;

    if (this.state.status === GAME_STATUS.PLAYING) {
      this.markSplashDirty();
      updateGame(this.state, dt);
      this.handleEvents();
      this.overlays.sync(this.state);
      this.hud.update(this.state);
      this.music.sync(this.state);
    } else if (this.state.status === GAME_STATUS.GAME_OVER) {
      if (!this.recordModal.isAwaitingEntry()) {
        const prevStatus = this.state.status;
        updateGame(this.state, dt);
        if (this.state.status !== prevStatus) {
          this.handleEvents();
          this.overlays.sync(this.state);
          this.hud.update(this.state);
        }
      }
      this.music.sync(this.state);
    } else {
      this.music.sync(this.state);
    }

    if (this.overlays.getSnapshotCapturedForStatus() !== this.state.status) {
      const records = this.leaderboardService.getCachedRecords();
      const isStaticSplash =
        this.state.status === GAME_STATUS.TITLE || this.state.status === GAME_STATUS.GAME_OVER;
      if (isStaticSplash) {
        const entriesKey = (records.entries || [])
          .map((e) => `${e.id}:${e.level}:${e.bestLength}:${e.score}:${e.availablePoints || 0}`)
          .join(',');
        const animPeriod =
          this.state.status === GAME_STATUS.TITLE ? TITLE_ANIM_FRAME_MS : GAMEOVER_ANIM_FRAME_MS;
        const animFrame = Math.floor(Math.max(0, now) / animPeriod) % 2;
        const splashKey = `${this.state.status}:${animFrame}:${this.currentPalette}:${this.state.level}:${this.state.levelBestLength}:${this.state.totalScore}:${entriesKey}`;
        if (splashKey !== this.lastStaticSplashKey) {
          this.renderer.render(this.state, now, { records });
          this.lastStaticSplashKey = splashKey;
        }
      } else {
        this.renderer.render(this.state, now, { records });
      }
    }

    this.rafId = requestAnimationFrame((t) => this.tickLoop(t));
  }

  start() {
    startStage(this.state, 1, { resetScore: true, countdown: false });
    this.state.status = GAME_STATUS.TITLE;
    this.hud.syncLayoutMode();
    this.syncAll();
    this.leaderboardService.fetchLeaderboard();
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame((t) => this.tickLoop(t));
  }
}
