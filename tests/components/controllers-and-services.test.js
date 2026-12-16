// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { GAME_STATUS } from '../../src/core/constants.js';
import { createGameState, startStage } from '../../src/core/engine.js';
import { GameEventDispatcher } from '../../src/orchestration/GameEventDispatcher.js';
import { createPreferencesStore } from '../../src/services/preferencesStore.js';
import { createLeaderboardService } from '../../src/services/leaderboardService.js';
import { TouchSwipeController } from '../../src/ui/controls/TouchSwipeController.js';
import { RecordModalController } from '../../src/ui/presentation/RecordModalController.js';

describe('Refactored SOLID Controllers & Services', () => {
  it('supports Open/Closed handler registration on GameEventDispatcher', () => {
    const dispatcher = new GameEventDispatcher();
    const seen = [];
    dispatcher.register('custom_event', (ev, ctx) => seen.push(`${ev.value}:${ctx.tag}`));
    dispatcher.dispatch([{ type: 'custom_event', value: 42 }, { type: 'ignored' }], { tag: 'ok' });
    expect(seen).toEqual(['42:ok']);
  });

  it('persists preferences & offline leaderboard fallback in preferencesStore and leaderboardService', async () => {
    const mem = new Map();
    const mockStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
    };
    const prefs = createPreferencesStore(mockStorage);
    expect(prefs.getHandedness()).toBe('right');
    prefs.setHandedness('left');
    expect(prefs.getHandedness()).toBe('left');
    expect(prefs.hasSeenHelp()).toBe(false);
    prefs.markHelpSeen();
    expect(prefs.hasSeenHelp()).toBe(true);

    const lb = createLeaderboardService({
      preferences: prefs,
      supabaseConfig: { url: '', publishableKey: '' },
      fetchFn: vi.fn(async () => ({ ok: false })),
    });
    const state = createGameState();
    const updated = await lb.submitEntry(
      { id: 'BOB01', level: 2, bestLength: 30, score: 1200, availablePoints: 800 },
      { state, runTracker: { isTainted: () => false, getSession: () => null } }
    );
    expect(updated.entries[0].id).toBe('BOB01');
    expect(lb.getNextDefaultPlayerId()).toBe('BUG01');
  });

  it('attaches and detaches TouchSwipeController cleanly and steers on pointer drag', () => {
    const pad = document.createElement('div');
    pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
    const ring = document.createElement('div');
    ring.classList.add('hidden');
    const dropBtn = document.createElement('button');

    const state = createGameState();
    startStage(state, 1, { resetScore: true, countdown: false });
    state.bug.dir = 'RIGHT';
    const steered = [];

    const ctrl = new TouchSwipeController({
      elements: { mobileSwipePad: pad, swipeFingerRing: ring, dropBtns: [dropBtn] },
      actions: {
        getState: () => state,
        isHelpOpen: () => false,
        isAwaitingRecord: () => false,
        ensureAudio: vi.fn(),
        steer: (dir) => {
          steered.push(dir);
          state.bug.inputQueue.push(dir);
        },
        dropBait: vi.fn(),
        beginNewGame: vi.fn(),
      },
    });

    ctrl.attach();
    if ('ontouchstart' in window) {
      const mkTouch = (type, x, y) =>
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          changedTouches: [{ identifier: 1, clientX: x, clientY: y }],
        });
      pad.dispatchEvent(mkTouch('touchstart', 50, 50));
      pad.dispatchEvent(mkTouch('touchmove', 50, 10));
      pad.dispatchEvent(mkTouch('touchend', 50, 10));
    } else {
      const mkPtr = (type, x, y) =>
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          clientX: x,
          clientY: y,
          pointerId: 1,
        });
      pad.dispatchEvent(mkPtr('pointerdown', 50, 50));
      pad.dispatchEvent(mkPtr('pointermove', 50, 10));
      pad.dispatchEvent(mkPtr('pointerup', 50, 10));
    }
    expect(steered).toContain('UP');
    expect(ring.classList.contains('hidden')).toBe(true);

    ctrl.detach();
  });

  it('opens, consumes, and closes RecordModalController with BUGxx placeholder', () => {
    const overlayRecord = document.createElement('div');
    overlayRecord.classList.add('hidden');
    const recordDeathReason = document.createElement('p');
    const recordRunSummary = document.createElement('p');
    const inputPlayerId = document.createElement('input');

    const modal = new RecordModalController({
      elements: { overlayRecord, recordDeathReason, recordRunSummary, inputPlayerId },
      leaderboardService: { getNextDefaultPlayerId: () => 'BUG02' },
      onSplashDirty: vi.fn(),
    });

    modal.open({ level: 3, bestLength: 40, score: 1500, availablePoints: 600, reason: 'OOF' });
    expect(modal.isAwaitingEntry()).toBe(true);
    expect(inputPlayerId.placeholder).toBe('BUG02');
    expect(overlayRecord.classList.contains('hidden')).toBe(false);

    const consumed = modal.consumePendingRun('ACE07');
    expect(consumed.id).toBe('ACE07');
    expect(modal.isAwaitingEntry()).toBe(false);
    expect(overlayRecord.classList.contains('hidden')).toBe(true);
  });
});
