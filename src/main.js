import { GAME_STATUS, MAX_LIVES_CAP } from './core/constants.js';
import {
  createGameState,
  startStage,
  updateGame,
  queueBugDirection,
  triggerDropBait,
  pauseGame,
  togglePause,
  canDropBait,
  isSnakeInLureRadius,
  drainEvents,
  openShop,
  proceedFromShop,
} from './core/engine.js';
import { resolveSwipeDirection } from './core/grid.js';
import { getShopItemsView, purchaseUpgrade } from './core/shop.js';
import {
  getNextDefaultBugId,
  mergeHighScoreRecords,
  qualifiesForLeaderboard,
  sanitizePlayerId,
} from './core/scoring.js';
import { createRunIntegrityTracker } from './core/integrity.js';
import { NokiaRenderer } from './ui/renderer.js';
import { TITLE_ANIM_FRAME_MS, GAMEOVER_ANIM_FRAME_MS } from './ui/splashArt.js';
import { RetroAudio } from './ui/audio.js';
import { RetroMusicSequencer } from './ui/music.js';
import { renderLivesSvgMarkup } from './ui/hearts.js';
import { detectBrowserMobileLayout } from './ui/layout.js';
import {
  renderHandIcon,
  renderHelpIcon,
  renderMusicIcon,
  renderPaletteIcon,
  renderPauseIcon,
  renderSoundIcon,
} from './ui/bezelIcons.js';
import { HAPTIC_PATTERNS, triggerHaptic } from './ui/haptics.js';
import {
  checkpointSupabaseStage,
  fetchSupabaseLeaderboard,
  isSupabaseConfigured,
  startSupabaseRunSession,
  submitSupabaseLeaderboardEntry,
} from './ui/supabaseLeaderboard.js';

const STORAGE_KEY = 'reverse_snake_records_v1';
const HELP_SEEN_KEY = 'reverse_snake_help_seen_v30';
const HANDEDNESS_KEY = 'reverse_snake_handedness_v1';
const SUPABASE_CONFIG = Object.freeze({
  url: import.meta.env.VITE_SUPABASE_URL || '',
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
});

const canvas = document.getElementById('game-canvas');
const canvasWrap = document.getElementById('canvas-wrap');
const lcdFrame = document.querySelector('.lcd-frame');
const renderer = new NokiaRenderer(canvas, 'classic');
const audio = new RetroAudio();
const music = new RetroMusicSequencer(() => audio.getOrCreateContext());
const runTracker = createRunIntegrityTracker();
const state = createGameState({ integrityHooks: runTracker });

// DOM elements
const hudLevel = document.getElementById('hud-level');
const hudLives = document.getElementById('hud-lives');
const hudScore = document.getElementById('hud-score');
const hudLength = document.getElementById('hud-length');
const hudAmmo = document.getElementById('hud-ammo');

const overlayPause = document.getElementById('overlay-pause');
const overlayHelp = document.getElementById('overlay-help');
const overlayClear = document.getElementById('overlay-clear');
const overlayShop = document.getElementById('overlay-shop');
const overlayRecord = document.getElementById('overlay-record');
const pauseSector = document.getElementById('pause-sector');
const pauseStats = document.getElementById('pause-stats');

const recordDeathReason = document.getElementById('record-death-reason');
const recordRunSummary = document.getElementById('record-run-summary');
const recordForm = document.getElementById('record-form');
const inputPlayerId = document.getElementById('input-player-id');
const btnSkipRecord = document.getElementById('btn-skip-record');

const clearSnapshot = document.getElementById('clear-snapshot');
const clearBreakdown = document.getElementById('clear-breakdown');

const shopStageBadge = document.getElementById('shop-stage-badge');
const shopWallet = document.getElementById('shop-wallet');
const shopList = document.getElementById('shop-list');
const shopDesc = document.getElementById('shop-desc');
const btnShopBuy = document.getElementById('btn-shop-buy');
const btnShopNext = document.getElementById('btn-shop-next');

const dropBtns = Array.from(document.querySelectorAll('.drop-btn'));
const dropSubs = Array.from(document.querySelectorAll('.drop-sub'));
const mobileSwipePad = document.getElementById('mobile-swipe-pad');
const mobileSwipeHint = document.getElementById('mobile-swipe-hint');
const swipeFingerRing = document.getElementById('swipe-finger-ring');

const btnResume = document.getElementById('btn-resume');
const btnRestartPause = document.getElementById('btn-restart-pause');
const btnHelpClose = document.getElementById('btn-help-close');
const btnNextLevel = document.getElementById('btn-next-level');

const btnPalette = document.getElementById('btn-palette');
const btnSound = document.getElementById('btn-sound');
const btnMusic = document.getElementById('btn-music');
const btnHandedness = document.getElementById('btn-handedness');
const btnHelp = document.getElementById('btn-help');
const btnPause = document.getElementById('btn-pause');

let currentPalette = 'classic';
let handedness = loadHandedness();
let lastFrameTime = performance.now();
let snapshotCapturedForStatus = null;
let lastStaticSplashKey = null;
let cachedRecords = loadRecords();
let shopCursorIndex = 0;
let shopActionFocus = 'buy';
let lastLivesRenderedKey = null;
let awaitingLeaderboardEntry = false;
let pendingRecordRun = null;
let helpOverlayOpen = false;
let helpPausedActiveRun = false;
let startGameAfterHelp = false;
let activeRunGeneration = 0;
let runSessionQueue = Promise.resolve();

function enqueueRunSessionTask(generation, taskFn) {
  runSessionQueue = runSessionQueue
    .then(async () => {
      if (generation !== activeRunGeneration) return;
      await taskFn();
    })
    .catch(() => {
      // Network/offline failures degrade smoothly without interrupting gameplay
    });
  return runSessionQueue;
}

async function fetchServerLeaderboard() {
  if (isSupabaseConfigured(SUPABASE_CONFIG)) {
    const cloudRecords = await fetchSupabaseLeaderboard(SUPABASE_CONFIG);
    if (cloudRecords && Array.isArray(cloudRecords.entries)) {
      cachedRecords = cloudRecords;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedRecords));
      } catch {
        // Ignore storage quota errors
      }
      lastStaticSplashKey = null;
      return cachedRecords;
    }
    return null;
  }

  try {
    const res = await fetch('/api/leaderboard', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && Array.isArray(data.entries)) {
      cachedRecords = {
        highScore: Number(data.highScore) || 0,
        bestLength: Number(data.bestLength) || 0,
        entries: data.entries,
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedRecords));
      } catch {
        // Ignore storage quota errors
      }
      lastStaticSplashKey = null;
      return cachedRecords;
    }
  } catch {
    // Offline or non-API static preview fallback to localStorage
  }
  return null;
}

async function submitLeaderboardEntry(entry) {
  const defaultId = getNextDefaultBugId(cachedRecords.entries);
  const cleanId = sanitizePlayerId(entry.id, defaultId);
  const payload = {
    id: cleanId,
    level: entry.level,
    bestLength: entry.bestLength,
    score: entry.score,
    availablePoints: Number(entry.availablePoints) || 0,
    date: Date.now(),
  };

  if (isSupabaseConfigured(SUPABASE_CONFIG)) {
    if (state.debugTainted) {
      return saveRecord(
        payload.score,
        payload.level,
        payload.bestLength,
        payload.id,
        payload.availablePoints
      );
    }
    await runSessionQueue;
    const signedRequest = entry.sealedFinal?.buildSignedSubmission(cleanId);
    if (signedRequest) {
      const cloudRecords = await submitSupabaseLeaderboardEntry(SUPABASE_CONFIG, signedRequest);
      if (cloudRecords && Array.isArray(cloudRecords.entries)) {
        cachedRecords = cloudRecords;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedRecords));
        } catch {
          // Ignore storage quota errors
        }
        lastStaticSplashKey = null;
        return cachedRecords;
      }
    }
    if (runTracker.isTainted()) {
      lastStaticSplashKey = null;
      return cachedRecords;
    }
    if (!runTracker.getSession()) {
      return saveRecord(
        payload.score,
        payload.level,
        payload.bestLength,
        payload.id,
        payload.availablePoints
      );
    }
    lastStaticSplashKey = null;
    return cachedRecords;
  }

  try {
    const res = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.entries)) {
        cachedRecords = {
          highScore: Number(data.highScore) || 0,
          bestLength: Number(data.bestLength) || 0,
          entries: data.entries,
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedRecords));
        } catch {
          // Ignore storage errors
        }
        lastStaticSplashKey = null;
        return cachedRecords;
      }
    }
  } catch {
    // Fallback to local storage when offline
  }

  return saveRecord(
    payload.score,
    payload.level,
    payload.bestLength,
    payload.id,
    payload.availablePoints
  );
}

function loadHandedness() {
  try {
    return localStorage.getItem(HANDEDNESS_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

function syncHandednessClass() {
  document.body.classList.toggle('handed-left', handedness === 'left');
  document.body.classList.toggle('handed-right', handedness !== 'left');
}

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { highScore: 0, bestLength: 0, entries: [] };
    const parsed = JSON.parse(raw);
    return {
      highScore: Number(parsed.highScore) || 0,
      bestLength: Number(parsed.bestLength) || 0,
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    };
  } catch {
    return { highScore: 0, bestLength: 0, entries: [] };
  }
}

function saveRecord(score, level, bestLength, id, availablePoints = 0) {
  const defaultId = getNextDefaultBugId(cachedRecords.entries);
  const records = mergeHighScoreRecords(loadRecords(), {
    id: id || defaultId,
    score,
    availablePoints,
    level,
    bestLength,
  });
  cachedRecords = records;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
  return records;
}

function formatPad(num, digits) {
  return String(Math.max(0, Math.floor(num))).padStart(digits, '0');
}

function renderAmmoIcons(ammo, maxAmmo) {
  let out = '';
  for (let i = 0; i < maxAmmo; i += 1) {
    out += i < ammo ? '[●]' : '[○]';
  }
  return out;
}

function openRecordOverlay(run) {
  pendingRecordRun = run;
  awaitingLeaderboardEntry = true;
  const defaultBugId = getNextDefaultBugId(cachedRecords.entries);
  recordDeathReason.textContent = run.reason || '';
  recordDeathReason.classList.toggle('hidden', !run.reason);
  recordRunSummary.textContent = `LVL ${formatPad(run.level, 2)} · LEN ${formatPad(run.bestLength, 3)} · PTS ${formatPad(run.score, 5)} · WALLET ${formatPad(run.availablePoints || 0, 5)}`;
  overlayRecord.classList.remove('hidden');
  inputPlayerId.placeholder = defaultBugId;
  inputPlayerId.value = '';
  setTimeout(() => inputPlayerId.focus(), 20);
}

function closeRecordOverlay() {
  awaitingLeaderboardEntry = false;
  pendingRecordRun = null;
  overlayRecord.classList.add('hidden');
  lastStaticSplashKey = null;
}

async function handleGameOverLeaderboard(targetState) {
  const availablePoints = Math.max(0, Math.floor(Number(targetState.walletPoints) || 0));
  const sealedFinal = runTracker.sealGameOver({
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
  await fetchServerLeaderboard();
  if (state.status !== GAME_STATUS.GAME_OVER) return;
  if (!targetState.debugTainted && runTracker.isTainted() && isSupabaseConfigured(SUPABASE_CONFIG)) {
    return;
  }
  if (qualifiesForLeaderboard(cachedRecords.entries, run)) {
    openRecordOverlay(run);
  }
}

function syncBezelIcons() {
  btnPalette.innerHTML = renderPaletteIcon(currentPalette);
  btnSound.innerHTML = renderSoundIcon(audio.muted);
  btnSound.classList.toggle('is-muted', audio.muted);
  btnMusic.innerHTML = renderMusicIcon(music.muted);
  btnMusic.classList.toggle('is-muted', music.muted);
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

function updatePauseDetails() {
  pauseSector.textContent = `SECTOR ${formatPad(state.level, 2)} · ${state.levelConfig.layoutLabel.toUpperCase()}`;
  const snakeLen = state.snake.segments.length || state.levelConfig.startLength;
  pauseStats.textContent = `LVL ${formatPad(state.level, 2)} · PTS ${formatPad(state.totalScore, 5)} · LEN ${formatPad(snakeLen, 2)}`;
}

function hasSeenHelp() {
  try {
    return Boolean(localStorage.getItem(HELP_SEEN_KEY));
  } catch {
    return true;
  }
}

function openHelpOverlay({ startAfterClose = false } = {}) {
  if (helpOverlayOpen) return;
  startGameAfterHelp = startAfterClose;
  helpPausedActiveRun = !startAfterClose && state.status === GAME_STATUS.PLAYING;
  if (helpPausedActiveRun) {
    pauseGame(state);
    updatePauseDetails();
    music.sync(state);
  }
  helpOverlayOpen = true;
  syncOverlays();
  syncBezelIcons();
}

function closeHelpOverlay() {
  if (!helpOverlayOpen) return;
  helpOverlayOpen = false;
  try {
    localStorage.setItem(HELP_SEEN_KEY, '1');
  } catch {
    // Ignore storage quota errors
  }
  const shouldStartRun = startGameAfterHelp;
  startGameAfterHelp = false;

  if (shouldStartRun) {
    helpPausedActiveRun = false;
    startActualNewGame();
    return;
  }

  if (helpPausedActiveRun && state.status === GAME_STATUS.PAUSED) {
    helpPausedActiveRun = false;
    togglePause(state);
    audio.playCountdownTick(false);
    music.sync(state);
  } else {
    helpPausedActiveRun = false;
  }
  syncOverlays();
  updateHUD();
  syncBezelIcons();
}

function syncOverlays() {
  overlayHelp.classList.toggle('hidden', !helpOverlayOpen);
  overlayPause.classList.toggle('hidden', helpOverlayOpen || state.status !== GAME_STATUS.PAUSED);
  overlayClear.classList.toggle('hidden', helpOverlayOpen || state.status !== GAME_STATUS.STAGE_CLEAR);
  overlayShop.classList.toggle('hidden', helpOverlayOpen || state.status !== GAME_STATUS.SHOP);
  if (state.status !== GAME_STATUS.GAME_OVER && awaitingLeaderboardEntry) {
    closeRecordOverlay();
  }
  const isSplash = state.status === GAME_STATUS.TITLE || state.status === GAME_STATUS.GAME_OVER;
  canvasWrap.classList.toggle('clickable', !helpOverlayOpen && isSplash && !awaitingLeaderboardEntry);
  if (state.status === GAME_STATUS.SHOP) {
    renderShopUI();
  }
}

function renderShopUI() {
  const items = getShopItemsView(state);
  if (shopCursorIndex < 0 || shopCursorIndex >= items.length) {
    shopCursorIndex = 0;
  }
  shopStageBadge.textContent = `BUG SHOP · LVL ${formatPad(state.level, 2)} CLEAR!`;
  shopWallet.textContent = `PTS: ${formatPad(state.walletPoints, 5)}`;

  shopList.innerHTML = '';
  items.forEach((item, idx) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'shop-row';
    if (idx === shopCursorIndex) row.classList.add('selected');
    if (item.isMax) row.classList.add('maxed');
    else if (!item.affordable) row.classList.add('unaffordable');
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', idx === shopCursorIndex ? 'true' : 'false');

    const iconEl = document.createElement('span');
    iconEl.className = 'shop-row-icon';
    iconEl.textContent = item.icon;
    const nameEl = document.createElement('span');
    nameEl.className = 'shop-row-name';
    nameEl.textContent = item.name;
    const pipsEl = document.createElement('span');
    pipsEl.className = 'shop-row-pips';
    pipsEl.textContent = item.pipMeter;
    const costEl = document.createElement('span');
    costEl.className = 'shop-row-cost';
    costEl.textContent = item.isMax ? 'MAX' : `${item.cost}`;

    row.append(iconEl, nameEl, pipsEl, costEl);
    row.addEventListener('click', () => {
      audio.ensureContext();
      shopCursorIndex = idx;
      shopActionFocus = 'buy';
      renderShopUI();
    });
    row.addEventListener('dblclick', () => {
      audio.ensureContext();
      shopCursorIndex = idx;
      buySelectedShopUpgrade();
    });
    shopList.appendChild(row);
  });

  const selected = items[shopCursorIndex];
  if (selected) {
    const statusHint = selected.isMax
      ? 'MAXED'
      : selected.affordable
        ? `COST: ${selected.cost} PTS`
        : `NEED ${selected.cost - state.walletPoints} MORE PTS`;
    shopDesc.innerHTML = `<span>${selected.description}</span><span class="shop-desc-cost">${statusHint}</span>`;
    btnShopBuy.disabled = selected.isMax || !selected.affordable;
  }

  btnShopBuy.classList.toggle('primary', shopActionFocus === 'buy');
  btnShopNext.classList.toggle('primary', shopActionFocus === 'next');
}

function updateHUD() {
  hudLevel.textContent = `LVL ${formatPad(state.level, 2)}`;
  const livesKey = `${state.lives}/${MAX_LIVES_CAP}`;
  if (livesKey !== lastLivesRenderedKey) {
    hudLives.innerHTML = renderLivesSvgMarkup(state.lives, MAX_LIVES_CAP);
    hudLives.setAttribute('aria-label', `Lives: ${state.lives} of ${MAX_LIVES_CAP}`);
    lastLivesRenderedKey = livesKey;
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

function captureSnapshot() {
  renderer.render(state, performance.now(), { records: cachedRecords, snapshotOnly: true });
  return canvas.toDataURL('image/png');
}

function renderStageClearSummary(summary) {
  clearSnapshot.src = captureSnapshot();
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
  snapshotCapturedForStatus = GAME_STATUS.STAGE_CLEAR;
}

function handleEvents() {
  const events = drainEvents(state);
  for (const ev of events) {
    if (ev.type === 'ammo_pickup') {
      audio.playAmmoPickup();
      triggerHaptic(HAPTIC_PATTERNS.AMMO_PICKUP);
    } else if (ev.type === 'bait_dropped') {
      audio.playBaitDropped();
      triggerHaptic(HAPTIC_PATTERNS.THROW);
    } else if (ev.type === 'drop_blocked') {
      audio.playDropBlocked();
    } else if (ev.type === 'bait_eaten') {
      audio.playBaitEaten();
    } else if (ev.type === 'shed_scale') {
      audio.playShedScale();
    } else if (ev.type === 'life_lost') {
      audio.playLifeLost();
      triggerHaptic(HAPTIC_PATTERNS.BUG_DEATH);
    } else if (ev.type === 'stage_clear') {
      audio.playStageClear();
      renderStageClearSummary(ev.summary);
      const sealedStage = runTracker.sealStageClear({
        level: ev.summary.level,
        finalLength: ev.summary.finalLength,
        stageScore: ev.summary.stageScore,
        lureTimeMs: ev.summary.lureTimeMs,
        debugTainted: Boolean(state.debugTainted),
      });
      if (sealedStage && isSupabaseConfigured(SUPABASE_CONFIG) && !state.debugTainted) {
        const gen = activeRunGeneration;
        enqueueRunSessionTask(gen, async () => {
          const reqPayload = sealedStage.buildSignedRequest();
          if (!reqPayload) return;
          const res = await checkpointSupabaseStage(SUPABASE_CONFIG, reqPayload);
          if (res?.token && gen === activeRunGeneration) {
            runTracker.updateToken(res.token);
          } else if (!res && gen === activeRunGeneration) {
            runTracker.markTainted();
          }
        });
      }
    } else if (ev.type === 'game_over') {
      audio.playGameOver();
      triggerHaptic(HAPTIC_PATTERNS.BUG_DEATH);
      snapshotCapturedForStatus = null;
      handleGameOverLeaderboard(state);
    } else if (ev.type === 'returned_to_title') {
      closeRecordOverlay();
      snapshotCapturedForStatus = null;
      lastStaticSplashKey = null;
      fetchServerLeaderboard();
    } else if (ev.type === 'upgrade_bought') {
      audio.playUpgradeBought();
    } else if (ev.type === 'purchase_failed') {
      audio.playDropBlocked();
    } else if (ev.type === 'countdown_tick') {
      audio.playCountdownTick(false);
    } else if (ev.type === 'countdown_go') {
      audio.playCountdownTick(true);
    }
  }
}

function startActualNewGame() {
  audio.getOrCreateContext();
  snapshotCapturedForStatus = null;
  shopCursorIndex = 0;
  shopActionFocus = 'buy';
  activeRunGeneration += 1;
  const gen = activeRunGeneration;
  startStage(state, 1, { resetScore: true, countdown: true });
  if (isSupabaseConfigured(SUPABASE_CONFIG)) {
    enqueueRunSessionTask(gen, async () => {
      const session = await startSupabaseRunSession(SUPABASE_CONFIG);
      if (session && gen === activeRunGeneration) {
        runTracker.attachSession(session);
      }
    });
  }
  audio.playCountdownTick(false);
  syncOverlays();
  updateHUD();
  music.sync(state);
}

function beginNewGame() {
  audio.getOrCreateContext();
  if (!hasSeenHelp()) {
    openHelpOverlay({ startAfterClose: true });
    return;
  }
  startActualNewGame();
}

function openShopOverlay() {
  audio.getOrCreateContext();
  snapshotCapturedForStatus = null;
  shopCursorIndex = 0;
  shopActionFocus = 'buy';
  openShop(state);
  syncOverlays();
  updateHUD();
  music.sync(state);
}

function buySelectedShopUpgrade() {
  if (state.status !== GAME_STATUS.SHOP) return;
  const items = getShopItemsView(state);
  const selected = items[shopCursorIndex];
  if (!selected) return;
  purchaseUpgrade(state, selected.id);
  handleEvents();
  renderShopUI();
  updateHUD();
}

function advanceNextStage() {
  audio.getOrCreateContext();
  snapshotCapturedForStatus = null;
  if (state.status === GAME_STATUS.SHOP) {
    proceedFromShop(state);
  } else {
    startStage(state, state.level + 1, { resetScore: false, countdown: true });
  }
  audio.playCountdownTick(false);
  syncOverlays();
  updateHUD();
  music.sync(state);
}

function handlePauseToggle() {
  if (helpOverlayOpen) {
    closeHelpOverlay();
    return;
  }
  if (state.status !== GAME_STATUS.PLAYING && state.status !== GAME_STATUS.PAUSED) {
    return;
  }
  const wasPaused = state.status === GAME_STATUS.PAUSED;
  togglePause(state);
  if (wasPaused) {
    audio.playCountdownTick(false);
  } else {
    updatePauseDetails();
  }
  syncOverlays();
  updateHUD();
  syncBezelIcons();
  music.sync(state);
}

// Keyboard Controls (GDD 7.1)
const KEY_DIR_MAP = {
  ArrowUp: 'UP',
  KeyW: 'UP',
  ArrowRight: 'RIGHT',
  KeyD: 'RIGHT',
  ArrowDown: 'DOWN',
  KeyS: 'DOWN',
  ArrowLeft: 'LEFT',
  KeyA: 'LEFT',
};

window.addEventListener('keydown', (e) => {
  if (helpOverlayOpen) {
    if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      audio.ensureContext();
      closeHelpOverlay();
    }
    return;
  }

  if (awaitingLeaderboardEntry) {
    if (e.code === 'Escape') {
      e.preventDefault();
      closeRecordOverlay();
      syncOverlays();
    }
    return;
  }

  if (state.status === GAME_STATUS.SHOP) {
    const items = getShopItemsView(state);
    if (e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      audio.ensureContext();
      shopCursorIndex = (shopCursorIndex - 1 + items.length) % items.length;
      shopActionFocus = 'buy';
      renderShopUI();
      return;
    }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      e.preventDefault();
      audio.ensureContext();
      shopCursorIndex = (shopCursorIndex + 1) % items.length;
      shopActionFocus = 'buy';
      renderShopUI();
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'Tab') {
      e.preventDefault();
      audio.ensureContext();
      shopActionFocus = shopActionFocus === 'buy' ? 'next' : 'buy';
      renderShopUI();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      audio.ensureContext();
      if (shopActionFocus === 'next') {
        advanceNextStage();
      } else {
        buySelectedShopUpgrade();
      }
      return;
    }
  }

  if (KEY_DIR_MAP[e.code]) {
    e.preventDefault();
    audio.ensureContext();
    queueBugDirection(state, KEY_DIR_MAP[e.code]);
    return;
  }

  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    audio.ensureContext();
    if (state.status === GAME_STATUS.PLAYING) {
      triggerDropBait(state);
      handleEvents();
      updateHUD();
    } else if (state.status === GAME_STATUS.TITLE || state.status === GAME_STATUS.GAME_OVER) {
      beginNewGame();
    } else if (state.status === GAME_STATUS.STAGE_CLEAR) {
      openShopOverlay();
    }
    return;
  }

  if (e.code === 'KeyP' || e.code === 'Escape') {
    e.preventDefault();
    handlePauseToggle();
  }
});

// Tactile Rounded Drop-Bait Buttons & Full-Screen Swipe Steering
for (const btn of dropBtns) {
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.ensureContext();
    if (state.status === GAME_STATUS.PLAYING) {
      triggerDropBait(state);
      handleEvents();
      updateHUD();
    }
  });
}

// Canvas Tap (Splash Screens Only) & Center SWIPE Pad Steering with Finger-Tracking Ring
let swipeStart = null;
const SWIPE_THRESHOLD_PX = 16;

function syncLayoutMode() {
  const mobile = detectBrowserMobileLayout();
  document.body.classList.toggle('mode-mobile', mobile);
  document.body.classList.toggle('mode-desktop', !mobile);
}

syncLayoutMode();
window.addEventListener('resize', syncLayoutMode);
if (typeof window.matchMedia === 'function') {
  const coarseMq = window.matchMedia('(pointer: coarse)');
  if (coarseMq.addEventListener) {
    coarseMq.addEventListener('change', syncLayoutMode);
  }
}

function updateFingerRingPosition(clientX, clientY) {
  if (!mobileSwipePad || !swipeFingerRing) return;
  const rect = mobileSwipePad.getBoundingClientRect();
  const margin = 20;
  const x = Math.max(margin, Math.min(rect.width - margin, clientX - rect.left));
  const y = Math.max(margin, Math.min(rect.height - margin, clientY - rect.top));
  swipeFingerRing.style.left = `${Math.round(x)}px`;
  swipeFingerRing.style.top = `${Math.round(y)}px`;
  swipeFingerRing.classList.remove('hidden');
}

function hideFingerRing() {
  if (swipeFingerRing) {
    swipeFingerRing.classList.add('hidden');
  }
}

function trySwipeTurn(dir) {
  if (!dir) return false;
  const prevQ = state.bug.inputQueue.length;
  const prevHead = state.bug.inputQueue[prevQ - 1] || state.bug.dir;
  queueBugDirection(state, dir);
  const nextHead = state.bug.inputQueue[state.bug.inputQueue.length - 1] || state.bug.dir;
  if (state.bug.inputQueue.length > prevQ || nextHead !== prevHead) {
    triggerHaptic(HAPTIC_PATTERNS.SWIPE);
    return true;
  }
  return false;
}

if (mobileSwipePad) {
  const supportsTouch = typeof window !== 'undefined' && 'ontouchstart' in window;

  if (supportsTouch) {
    mobileSwipePad.addEventListener(
      'touchstart',
      (e) => {
        if (helpOverlayOpen || awaitingLeaderboardEntry || state.status !== GAME_STATUS.PLAYING) {
          return;
        }
        const touch = e.changedTouches[0];
        if (!touch) return;
        e.preventDefault();
        audio.ensureContext();
        swipeStart = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
        updateFingerRingPosition(touch.clientX, touch.clientY);
      },
      { passive: false }
    );

    mobileSwipePad.addEventListener(
      'touchmove',
      (e) => {
        if (!swipeStart || state.status !== GAME_STATUS.PLAYING) return;
        const touch = Array.from(e.changedTouches).find((t) => t.identifier === swipeStart.id);
        if (!touch) return;
        e.preventDefault();
        updateFingerRingPosition(touch.clientX, touch.clientY);
        const dir = resolveSwipeDirection(
          touch.clientX - swipeStart.x,
          touch.clientY - swipeStart.y,
          SWIPE_THRESHOLD_PX
        );
        if (dir) {
          trySwipeTurn(dir);
          swipeStart = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
        }
      },
      { passive: false }
    );

    const endTouch = (e) => {
      if (!swipeStart) return;
      const touch = Array.from(e.changedTouches).find((t) => t.identifier === swipeStart.id);
      if (!touch) return;
      if (state.status === GAME_STATUS.PLAYING) {
        const dir = resolveSwipeDirection(
          touch.clientX - swipeStart.x,
          touch.clientY - swipeStart.y,
          SWIPE_THRESHOLD_PX
        );
        if (dir) trySwipeTurn(dir);
      }
      swipeStart = null;
      hideFingerRing();
    };

    mobileSwipePad.addEventListener('touchend', endTouch);
    mobileSwipePad.addEventListener('touchcancel', () => {
      swipeStart = null;
      hideFingerRing();
    });
  } else {
    mobileSwipePad.addEventListener('pointerdown', (e) => {
      if (helpOverlayOpen || awaitingLeaderboardEntry || state.status !== GAME_STATUS.PLAYING) {
        return;
      }
      e.preventDefault();
      audio.ensureContext();
      swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
      if (mobileSwipePad.setPointerCapture) {
        mobileSwipePad.setPointerCapture(e.pointerId);
      }
      updateFingerRingPosition(e.clientX, e.clientY);
    });

    mobileSwipePad.addEventListener('pointermove', (e) => {
      if (!swipeStart || e.pointerId !== swipeStart.id || state.status !== GAME_STATUS.PLAYING) {
        return;
      }
      updateFingerRingPosition(e.clientX, e.clientY);
      const dir = resolveSwipeDirection(
        e.clientX - swipeStart.x,
        e.clientY - swipeStart.y,
        SWIPE_THRESHOLD_PX
      );
      if (dir) {
        trySwipeTurn(dir);
        swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }
    });

    const endPointer = (e) => {
      if (!swipeStart || e.pointerId !== swipeStart.id) return;
      if (state.status === GAME_STATUS.PLAYING) {
        const dir = resolveSwipeDirection(
          e.clientX - swipeStart.x,
          e.clientY - swipeStart.y,
          SWIPE_THRESHOLD_PX
        );
        if (dir) trySwipeTurn(dir);
      }
      swipeStart = null;
      hideFingerRing();
    };

    mobileSwipePad.addEventListener('pointerup', endPointer);
    mobileSwipePad.addEventListener('pointercancel', () => {
      swipeStart = null;
      hideFingerRing();
    });
  }
}

document.addEventListener('pointerdown', (e) => {
  if (helpOverlayOpen || awaitingLeaderboardEntry) {
    return;
  }
  if (e.target.closest('button, input, a, label, form')) {
    return;
  }
  if (state.status === GAME_STATUS.TITLE || state.status === GAME_STATUS.GAME_OVER) {
    if (e.target.closest('.lcd-frame')) {
      e.preventDefault();
      beginNewGame();
    }
  }
});

// UI Buttons
btnNextLevel.addEventListener('click', openShopOverlay);
btnShopBuy.addEventListener('click', buySelectedShopUpgrade);
btnShopNext.addEventListener('click', advanceNextStage);
btnResume.addEventListener('click', handlePauseToggle);
btnRestartPause.addEventListener('click', beginNewGame);
btnHelp.addEventListener('click', () => {
  audio.ensureContext();
  if (helpOverlayOpen) {
    closeHelpOverlay();
  } else {
    openHelpOverlay();
  }
});
btnHelpClose.addEventListener('click', () => {
  audio.ensureContext();
  closeHelpOverlay();
});
btnPause.addEventListener('click', handlePauseToggle);

inputPlayerId.addEventListener('input', () => {
  inputPlayerId.value = sanitizePlayerId(inputPlayerId.value, '');
});

recordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!pendingRecordRun) {
    closeRecordOverlay();
    syncOverlays();
    return;
  }
  const defaultBugId = getNextDefaultBugId(cachedRecords.entries);
  const enteredId = sanitizePlayerId(inputPlayerId.value, defaultBugId);
  const runToSave = { ...pendingRecordRun, id: enteredId };
  closeRecordOverlay();
  syncOverlays();
  await submitLeaderboardEntry(runToSave);
  audio.playUpgradeBought();
});

btnSkipRecord.addEventListener('click', () => {
  closeRecordOverlay();
  syncOverlays();
});

btnPalette.addEventListener('click', () => {
  currentPalette = currentPalette === 'classic' ? 'backlight' : 'classic';
  document.body.classList.toggle('theme-backlight', currentPalette === 'backlight');
  document.body.classList.toggle('theme-classic', currentPalette === 'classic');
  renderer.setPalette(currentPalette);
  syncBezelIcons();
  lastStaticSplashKey = null;
});

btnSound.addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  syncBezelIcons();
  if (!audio.muted) {
    audio.ensureContext();
    audio.playAmmoPickup();
  }
});

btnMusic.addEventListener('click', () => {
  music.setMuted(!music.muted);
  syncBezelIcons();
  if (!music.muted) {
    audio.getOrCreateContext();
  }
  music.sync(state);
});

if (btnHandedness) {
  btnHandedness.addEventListener('click', () => {
    handedness = handedness === 'left' ? 'right' : 'left';
    try {
      localStorage.setItem(HANDEDNESS_KEY, handedness);
    } catch {
      // Ignore storage quota errors
    }
    syncHandednessClass();
    syncBezelIcons();
    audio.ensureContext();
  });
}

// Main Animation Loop
function loop(now) {
  const dt = now - lastFrameTime;
  lastFrameTime = now;

  if (state.status === GAME_STATUS.PLAYING) {
    lastStaticSplashKey = null;
    updateGame(state, dt);
    handleEvents();
    syncOverlays();
    updateHUD();
    music.sync(state);
  } else if (state.status === GAME_STATUS.GAME_OVER) {
    if (!awaitingLeaderboardEntry) {
      const prevStatus = state.status;
      updateGame(state, dt);
      if (state.status !== prevStatus) {
        handleEvents();
        syncOverlays();
        updateHUD();
      }
    }
    music.sync(state);
  } else {
    music.sync(state);
  }

  if (snapshotCapturedForStatus !== state.status) {
    const isStaticSplash =
      state.status === GAME_STATUS.TITLE || state.status === GAME_STATUS.GAME_OVER;
    if (isStaticSplash) {
      const entriesKey = (cachedRecords.entries || [])
        .map((e) => `${e.id}:${e.level}:${e.bestLength}:${e.score}:${e.availablePoints || 0}`)
        .join(',');
      const animPeriod =
        state.status === GAME_STATUS.TITLE ? TITLE_ANIM_FRAME_MS : GAMEOVER_ANIM_FRAME_MS;
      const animFrame = Math.floor(Math.max(0, now) / animPeriod) % 2;
      const splashKey = `${state.status}:${animFrame}:${currentPalette}:${state.level}:${state.levelBestLength}:${state.totalScore}:${entriesKey}`;
      if (splashKey !== lastStaticSplashKey) {
        renderer.render(state, now, { records: cachedRecords });
        lastStaticSplashKey = splashKey;
      }
    } else {
      renderer.render(state, now, { records: cachedRecords });
    }
  }

  requestAnimationFrame(loop);
}

// Initialize Title Screen preview (First-launch Help triggers on pressing Start in v3.0)
startStage(state, 1, { resetScore: true, countdown: false });
state.status = GAME_STATUS.TITLE;
syncHandednessClass();
syncOverlays();
updateHUD();
syncBezelIcons();
fetchServerLeaderboard();

// Dev-only deterministic debug hook (completely stripped by Vite in production builds)
if (import.meta.env.DEV) {
  import('./debug.js').then(({ attachDebugHook }) => {
    attachDebugHook({
      state,
      syncUI: () => {
        handleEvents();
        syncOverlays();
        updateHUD();
      },
      renderNow: () => renderer.render(state, performance.now(), { records: cachedRecords }),
      onStateReplaced: (updated) => {
        snapshotCapturedForStatus = null;
        if (updated.status === GAME_STATUS.PAUSED) {
          updatePauseDetails();
        } else if (updated.status === GAME_STATUS.STAGE_CLEAR && updated.lastClearSummary) {
          renderStageClearSummary(updated.lastClearSummary);
        } else if (updated.status === GAME_STATUS.SHOP) {
          renderShopUI();
        } else if (updated.status === GAME_STATUS.GAME_OVER) {
          handleGameOverLeaderboard(updated);
        }
        syncBezelIcons();
      },
    });
  });
}

requestAnimationFrame(loop);
