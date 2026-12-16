import { GAME_STATUS } from './core/constants.js';
import { createGameState } from './core/engine.js';
import { createRunIntegrityTracker } from './core/integrity.js';
import { createDefaultEventDispatcher } from './orchestration/GameEventDispatcher.js';
import { GameCoordinator } from './orchestration/GameCoordinator.js';
import { createLeaderboardService } from './services/leaderboardService.js';
import { createPreferencesStore } from './services/preferencesStore.js';
import { KeyboardController } from './ui/controls/KeyboardController.js';
import { TouchSwipeController } from './ui/controls/TouchSwipeController.js';
import { RetroAudio } from './ui/graphics/audio.js';
import { RetroMusicSequencer } from './ui/graphics/music.js';
import { NokiaRenderer } from './ui/graphics/renderer.js';
import { HudController } from './ui/presentation/HudController.js';
import { OverlayManager } from './ui/presentation/OverlayManager.js';
import { RecordModalController } from './ui/presentation/RecordModalController.js';
import { ShopModalController } from './ui/presentation/ShopModalController.js';

const SUPABASE_CONFIG = {
  url: import.meta.env.VITE_SUPABASE_URL || '',
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
};

const el = {
  canvas: document.getElementById('game-canvas'),
  canvasWrap: document.getElementById('canvas-wrap'),
  hudLevel: document.getElementById('hud-level'),
  hudLives: document.getElementById('hud-lives'),
  hudScore: document.getElementById('hud-score'),
  hudLength: document.getElementById('hud-length'),
  hudAmmo: document.getElementById('hud-ammo'),
  overlayPause: document.getElementById('overlay-pause'),
  pauseSector: document.getElementById('pause-sector'),
  pauseStats: document.getElementById('pause-stats'),
  overlayHelp: document.getElementById('overlay-help'),
  overlayClear: document.getElementById('overlay-clear'),
  clearSnapshot: document.getElementById('clear-snapshot'),
  clearBreakdown: document.getElementById('clear-breakdown'),
  overlayShop: document.getElementById('overlay-shop'),
  shopStageBadge: document.getElementById('shop-stage-badge'),
  shopWallet: document.getElementById('shop-wallet'),
  shopList: document.getElementById('shop-list'),
  shopDesc: document.getElementById('shop-desc'),
  overlayRecord: document.getElementById('overlay-record'),
  recordDeathReason: document.getElementById('record-death-reason'),
  recordRunSummary: document.getElementById('record-run-summary'),
  recordForm: document.getElementById('record-form'),
  inputPlayerId: document.getElementById('input-player-id'),
  btnPalette: document.getElementById('btn-palette'),
  btnSound: document.getElementById('btn-sound'),
  btnMusic: document.getElementById('btn-music'),
  btnHandedness: document.getElementById('btn-handedness'),
  btnHelp: document.getElementById('btn-help'),
  btnHelpClose: document.getElementById('btn-help-close'),
  btnPause: document.getElementById('btn-pause'),
  btnResume: document.getElementById('btn-resume'),
  btnRestartPause: document.getElementById('btn-restart-pause'),
  btnNextLevel: document.getElementById('btn-next-level'),
  btnShopBuy: document.getElementById('btn-shop-buy'),
  btnShopNext: document.getElementById('btn-shop-next'),
  btnSkipRecord: document.getElementById('btn-skip-record'),
  dropBtns: Array.from(document.querySelectorAll('.touch-throw-zone')),
  dropSubs: Array.from(document.querySelectorAll('.drop-sub')),
  mobileSwipePad: document.getElementById('mobile-swipe-pad'),
  mobileSwipeHint: document.getElementById('mobile-swipe-hint'),
  swipeFingerRing: document.getElementById('swipe-finger-ring'),
};

const state = createGameState();
const runTracker = createRunIntegrityTracker();
const preferences = createPreferencesStore();
const renderer = new NokiaRenderer(el.canvas, 'classic');
const audio = new RetroAudio();
const music = new RetroMusicSequencer(() => audio.getOrCreateContext());

let coordinator = null;

const leaderboardService = createLeaderboardService({
  preferences,
  supabaseConfig: SUPABASE_CONFIG,
  onRecordsUpdated: () => coordinator?.markSplashDirty(),
});

const hud = new HudController({ elements: el, audio, music });
const shopModal = new ShopModalController({
  elements: el,
  audio,
  onBuy: () => coordinator?.buySelectedShopUpgrade(),
});
const recordModal = new RecordModalController({
  elements: el,
  leaderboardService,
  onSplashDirty: () => coordinator?.markSplashDirty(),
});
const overlays = new OverlayManager({
  elements: el,
  shopModal,
  recordModal,
  renderer,
  leaderboardService,
});

coordinator = new GameCoordinator({
  state,
  runTracker,
  supabaseConfig: SUPABASE_CONFIG,
  preferences,
  leaderboardService,
  renderer,
  audio,
  music,
  hud,
  overlays,
  shopModal,
  recordModal,
  eventDispatcher: createDefaultEventDispatcher(),
});

const inputActions = {
  getState: () => state,
  isHelpOpen: () => overlays.isHelpOpen(),
  isAwaitingRecord: () => recordModal.isAwaitingEntry(),
  ensureAudio: () => audio.ensureContext(),
  closeHelp: () => coordinator.closeHelpOverlay(),
  closeRecord: () => {
    recordModal.close();
    overlays.sync(state);
  },
  moveShopCursor: (delta, len) => {
    shopModal.moveCursor(delta, len);
    shopModal.render(state);
  },
  toggleShopFocus: () => {
    shopModal.toggleActionFocus();
    shopModal.render(state);
  },
  confirmShopAction: () => coordinator.confirmShopAction(),
  advanceNextStage: () => coordinator.advanceNextStage(),
  steer: (dir) => coordinator.steer(dir),
  dropBait: () => coordinator.dropBait(),
  beginNewGame: () => coordinator.beginNewGame(),
  openShop: () => coordinator.openShopOverlay(),
  togglePause: () => coordinator.handlePauseToggle(),
};

new KeyboardController(inputActions).attach();
new TouchSwipeController({ elements: el, actions: inputActions }).attach();

window.addEventListener('resize', () => hud.syncLayoutMode());
if (typeof window.matchMedia === 'function') {
  const coarseMq = window.matchMedia('(pointer: coarse)');
  if (coarseMq.addEventListener) {
    coarseMq.addEventListener('change', () => hud.syncLayoutMode());
  }
}

el.btnPalette.addEventListener('click', () => coordinator.togglePalette());
el.btnSound.addEventListener('click', () => coordinator.toggleSoundMute());
el.btnMusic.addEventListener('click', () => coordinator.toggleMusicMute());
if (el.btnHandedness) el.btnHandedness.addEventListener('click', () => coordinator.toggleHandedness());
el.btnHelp.addEventListener('click', () => {
  audio.ensureContext();
  coordinator.openHelpOverlay({ startAfterClose: false });
});
el.btnHelpClose.addEventListener('click', () => {
  audio.ensureContext();
  coordinator.closeHelpOverlay();
});
el.btnPause.addEventListener('click', () => coordinator.handlePauseToggle());
el.btnResume.addEventListener('click', () => coordinator.handlePauseToggle());
el.btnRestartPause.addEventListener('click', () => coordinator.beginNewGame());
el.btnNextLevel.addEventListener('click', () => coordinator.openShopOverlay());
el.btnShopBuy.addEventListener('click', () => {
  audio.ensureContext();
  coordinator.buySelectedShopUpgrade();
});
el.btnShopNext.addEventListener('click', () => coordinator.advanceNextStage());
el.recordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const runToSave = recordModal.consumePendingRun(el.inputPlayerId.value);
  if (!runToSave) return;
  overlays.sync(state);
  await leaderboardService.submitEntry(runToSave, { state, runTracker });
  audio.playUpgradeBought();
});
el.btnSkipRecord.addEventListener('click', () => {
  recordModal.close();
  overlays.sync(state);
});

coordinator.start();

if (import.meta.env.DEV) {
  import('./debug.js').then(({ attachDebugHook }) => {
    attachDebugHook({
      state,
      syncUI: () => coordinator.syncUI(),
      renderNow: () =>
        renderer.render(state, performance.now(), {
          records: leaderboardService.getCachedRecords(),
        }),
      onStateReplaced: (updated) => {
        overlays.clearSnapshotStatus();
        if (updated.status === GAME_STATUS.PAUSED) {
          overlays.updatePauseDetails(updated);
        }
        if (updated.status === GAME_STATUS.SHOP) {
          shopModal.resetSelection();
          shopModal.render(updated);
        }
        coordinator.markSplashDirty();
        coordinator.syncAll();
        music.sync(updated);
      },
    });
  });
}
