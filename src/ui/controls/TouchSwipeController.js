import { GAME_STATUS } from '../../core/constants.js';
import { resolveSwipeDirection } from '../../core/grid.js';
import { HAPTIC_PATTERNS, triggerHaptic } from '../graphics/haptics.js';

const SWIPE_THRESHOLD_PX = 16;

/**
 * Touch & pointer input controller for mobile swipe pad, finger-tracking ring,
 * tactile drop-bait buttons, and splash-screen taps. Implements { attach(), detach() }.
 */
export class TouchSwipeController {
  constructor({ elements, actions }) {
    this.el = elements;
    this.actions = actions;
    this.swipeStart = null;
    this.cleanups = [];
  }

  updateFingerRingPosition(clientX, clientY) {
    const { mobileSwipePad, swipeFingerRing } = this.el;
    if (!mobileSwipePad || !swipeFingerRing) return;
    const rect = mobileSwipePad.getBoundingClientRect();
    const margin = 20;
    const x = Math.max(margin, Math.min(rect.width - margin, clientX - rect.left));
    const y = Math.max(margin, Math.min(rect.height - margin, clientY - rect.top));
    swipeFingerRing.style.left = `${Math.round(x)}px`;
    swipeFingerRing.style.top = `${Math.round(y)}px`;
    swipeFingerRing.classList.remove('hidden');
  }

  hideFingerRing() {
    if (this.el.swipeFingerRing) {
      this.el.swipeFingerRing.classList.add('hidden');
    }
  }

  trySwipeTurn(dir) {
    if (!dir) return false;
    const state = this.actions.getState();
    const prevQ = state.bug.inputQueue.length;
    const prevHead = state.bug.inputQueue[prevQ - 1] || state.bug.dir;
    this.actions.steer(dir);
    const nextHead = state.bug.inputQueue[state.bug.inputQueue.length - 1] || state.bug.dir;
    if (state.bug.inputQueue.length > prevQ || nextHead !== prevHead) {
      triggerHaptic(HAPTIC_PATTERNS.SWIPE);
      return true;
    }
    return false;
  }

  on(target, event, handler, options) {
    target.addEventListener(event, handler, options);
    this.cleanups.push(() => target.removeEventListener(event, handler, options));
  }

  attach() {
    const { dropBtns, mobileSwipePad } = this.el;
    const a = this.actions;

    for (const btn of dropBtns) {
      this.on(btn, 'pointerdown', (e) => {
        e.preventDefault();
        a.ensureAudio();
        if (a.getState().status === GAME_STATUS.PLAYING) {
          a.dropBait();
        }
      });
    }

    if (mobileSwipePad) {
      const supportsTouch = typeof window !== 'undefined' && 'ontouchstart' in window;

      if (supportsTouch) {
        this.on(
          mobileSwipePad,
          'touchstart',
          (e) => {
            if (
              a.isHelpOpen() ||
              a.isAwaitingRecord() ||
              a.getState().status !== GAME_STATUS.PLAYING
            ) {
              return;
            }
            const touch = e.changedTouches[0];
            if (!touch) return;
            e.preventDefault();
            a.ensureAudio();
            this.swipeStart = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
            this.updateFingerRingPosition(touch.clientX, touch.clientY);
          },
          { passive: false }
        );

        this.on(
          mobileSwipePad,
          'touchmove',
          (e) => {
            if (!this.swipeStart || a.getState().status !== GAME_STATUS.PLAYING) return;
            const touch = Array.from(e.changedTouches).find(
              (t) => t.identifier === this.swipeStart.id
            );
            if (!touch) return;
            e.preventDefault();
            this.updateFingerRingPosition(touch.clientX, touch.clientY);
            const dir = resolveSwipeDirection(
              touch.clientX - this.swipeStart.x,
              touch.clientY - this.swipeStart.y,
              SWIPE_THRESHOLD_PX
            );
            if (dir) {
              this.trySwipeTurn(dir);
              this.swipeStart = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
            }
          },
          { passive: false }
        );

        const endTouch = (e) => {
          if (!this.swipeStart) return;
          const touch = Array.from(e.changedTouches).find(
            (t) => t.identifier === this.swipeStart.id
          );
          if (!touch) return;
          if (a.getState().status === GAME_STATUS.PLAYING) {
            const dir = resolveSwipeDirection(
              touch.clientX - this.swipeStart.x,
              touch.clientY - this.swipeStart.y,
              SWIPE_THRESHOLD_PX
            );
            if (dir) this.trySwipeTurn(dir);
          }
          this.swipeStart = null;
          this.hideFingerRing();
        };

        this.on(mobileSwipePad, 'touchend', endTouch);
        this.on(mobileSwipePad, 'touchcancel', () => {
          this.swipeStart = null;
          this.hideFingerRing();
        });
      } else {
        this.on(mobileSwipePad, 'pointerdown', (e) => {
          if (
            a.isHelpOpen() ||
            a.isAwaitingRecord() ||
            a.getState().status !== GAME_STATUS.PLAYING
          ) {
            return;
          }
          e.preventDefault();
          a.ensureAudio();
          this.swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
          if (mobileSwipePad.setPointerCapture) {
            mobileSwipePad.setPointerCapture(e.pointerId);
          }
          this.updateFingerRingPosition(e.clientX, e.clientY);
        });

        this.on(mobileSwipePad, 'pointermove', (e) => {
          if (
            !this.swipeStart ||
            e.pointerId !== this.swipeStart.id ||
            a.getState().status !== GAME_STATUS.PLAYING
          ) {
            return;
          }
          this.updateFingerRingPosition(e.clientX, e.clientY);
          const dir = resolveSwipeDirection(
            e.clientX - this.swipeStart.x,
            e.clientY - this.swipeStart.y,
            SWIPE_THRESHOLD_PX
          );
          if (dir) {
            this.trySwipeTurn(dir);
            this.swipeStart = { x: e.clientX, y: e.clientY, id: e.pointerId };
          }
        });

        const endPointer = (e) => {
          if (!this.swipeStart || e.pointerId !== this.swipeStart.id) return;
          if (a.getState().status === GAME_STATUS.PLAYING) {
            const dir = resolveSwipeDirection(
              e.clientX - this.swipeStart.x,
              e.clientY - this.swipeStart.y,
              SWIPE_THRESHOLD_PX
            );
            if (dir) this.trySwipeTurn(dir);
          }
          this.swipeStart = null;
          this.hideFingerRing();
        };

        this.on(mobileSwipePad, 'pointerup', endPointer);
        this.on(mobileSwipePad, 'pointercancel', () => {
          this.swipeStart = null;
          this.hideFingerRing();
        });
      }
    }

    this.on(document, 'pointerdown', (e) => {
      if (a.isHelpOpen() || a.isAwaitingRecord()) {
        return;
      }
      if (e.target.closest('button, input, a, label, form')) {
        return;
      }
      const status = a.getState().status;
      if (status === GAME_STATUS.TITLE || status === GAME_STATUS.GAME_OVER) {
        if (e.target.closest('.lcd-frame')) {
          e.preventDefault();
          a.beginNewGame();
        }
      }
    });
  }

  detach() {
    while (this.cleanups.length > 0) {
      const fn = this.cleanups.pop();
      fn();
    }
    this.swipeStart = null;
    this.hideFingerRing();
  }
}
