import { GAME_STATUS } from '../../core/constants.js';
import { getShopItemsView } from '../../core/shop.js';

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

/**
 * Keyboard input controller implementing { attach(), detach() }.
 * Translates keyboard events into semantic game actions without owning game state.
 */
export class KeyboardController {
  constructor(actions) {
    this.actions = actions;
    this.onKeyDown = this.handleKeyDown.bind(this);
  }

  attach() {
    window.addEventListener('keydown', this.onKeyDown);
  }

  detach() {
    window.removeEventListener('keydown', this.onKeyDown);
  }

  handleKeyDown(e) {
    const a = this.actions;
    const state = a.getState();

    if (a.isHelpOpen()) {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        a.ensureAudio();
        a.closeHelp();
      }
      return;
    }

    if (a.isAwaitingRecord()) {
      if (e.code === 'Escape') {
        e.preventDefault();
        a.closeRecord();
      }
      return;
    }

    if (state.status === GAME_STATUS.SHOP) {
      const items = getShopItemsView(state);
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        a.ensureAudio();
        a.moveShopCursor(-1, items.length);
        return;
      }
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        a.ensureAudio();
        a.moveShopCursor(1, items.length);
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'Tab') {
        e.preventDefault();
        a.ensureAudio();
        a.toggleShopFocus();
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        a.ensureAudio();
        a.confirmShopAction();
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        a.advanceNextStage();
      }
      return;
    }

    if (KEY_DIR_MAP[e.code]) {
      e.preventDefault();
      a.ensureAudio();
      a.steer(KEY_DIR_MAP[e.code]);
      return;
    }

    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      a.ensureAudio();
      if (state.status === GAME_STATUS.PLAYING) {
        a.dropBait();
      } else if (state.status === GAME_STATUS.TITLE || state.status === GAME_STATUS.GAME_OVER) {
        a.beginNewGame();
      } else if (state.status === GAME_STATUS.STAGE_CLEAR) {
        a.openShop();
      }
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      e.preventDefault();
      a.togglePause();
    }
  }
}
