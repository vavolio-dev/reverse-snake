import {
  stepFrames,
  fastForward as fastForwardSim,
  serializeState,
  applyDebugState,
} from './core/engine.js';

/**
 * Installs a deterministic simulation & inspection hook on `window.__GAME_DEBUG__`.
 * Loaded dynamically only when `import.meta.env.DEV` is true; stripped from production builds.
 */
export function attachDebugHook({ state, syncUI, renderNow, onStateReplaced }) {
  const api = {
    getState() {
      return serializeState(state);
    },
    setState(patch) {
      applyDebugState(state, patch);
      if (onStateReplaced) {
        onStateReplaced(state);
      }
      syncUI();
      renderNow();
      return serializeState(state);
    },
    tick(frames = 1, frameMs = 1000 / 60) {
      stepFrames(state, frames, frameMs);
      syncUI();
      renderNow();
      return serializeState(state);
    },
    fastForward(seconds = 1, frameMs = 1000 / 60) {
      fastForwardSim(state, seconds, frameMs);
      syncUI();
      renderNow();
      return serializeState(state);
    },
  };

  if (typeof window !== 'undefined') {
    window.__GAME_DEBUG__ = api;
  }
  return api;
}
