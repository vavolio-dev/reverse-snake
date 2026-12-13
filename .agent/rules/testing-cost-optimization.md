---
trigger: always_on
description: Strict CLI-first QA and browser cost-optimization rules for Reverse Snake.
---

# Testing & QA Cost Optimization Rules

1. **CLI First:** Never launch the `/browser` subagent to test game math, physics, collisions, AI, scoring, or state transitions. Always write and run Vitest unit tests (`npm test`) via `run_command` first.
2. **No Real-Time Gameplay:** When browser verification is necessary, use `window.__GAME_DEBUG__` (`setState`, `tick`, `fastForward`, `getState`) in development mode to jump directly to the target state and assert via console evaluation rather than playing through levels in real time.
3. **Minimal Visual Checks:** Reserve `/browser` strictly for final milestone smoke checks, HUD/UI layout verification, and confirming zero console/WebGL/Canvas errors.
4. **Architecture Purity:** All core simulation modules under `src/core/` must remain browser-agnostic and runnable in Node via Vitest.
