# Project Engineering & QA Rules

## Architecture Boundaries
- Keep all pure game state, physics, grid math, AI, scoring, and win/loss rules inside `src/core/` with zero browser, DOM, Canvas, `window`, or `localStorage` dependencies.
- Keep DOM manipulation, Canvas rendering, Web Audio, and `localStorage` persistence inside `src/ui/` and `src/main.js`.
- Keep the deterministic debug hook (`src/debug.js`, `window.__GAME_DEBUG__`) strictly gated behind `import.meta.env.DEV` so production builds (`npm run build`) strip it completely.

## Testing & Cost-Optimization Workflow
- **CLI First:** Never launch the `/browser` subagent to test game math, physics, collisions, AI, scoring, or state transitions. Always write and run Vitest unit tests (`npm test`) via `run_command` first.
- **No Real-Time Gameplay:** When browser verification is necessary, use `window.__GAME_DEBUG__` (`setState`, `tick`, `fastForward`, `getState`) to jump directly to the target state and assert via console evaluation rather than playing through levels in real time.
- **Minimal Visual Checks:** Reserve `/browser` strictly for final milestone smoke checks, HUD/UI layout verification, and confirming zero console/WebGL/Canvas errors.
