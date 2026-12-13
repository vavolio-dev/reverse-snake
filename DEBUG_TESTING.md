# Live Browser Testing & Debug Commands (`window.__GAME_DEBUG__`)

In development mode (`import.meta.env.DEV`), Reverse Snake exposes `window.__GAME_DEBUG__` (defined in `src/debug.js` and `src/core/engine.js`) so you can jump directly to any level, upgrade loadout, or game state from the browser DevTools Console.

> **Note:** Production builds (`npm run build`) strip `window.__GAME_DEBUG__` completely.

---

## 1. Start the Dev Server

```powershell
npm run dev
```

Open the local URL printed by Vite (by default `http://127.0.0.1:5173/` or `http://localhost:5173/`) and open **DevTools → Console**.

---

## 2. Available Debug API Methods

| Method | Description |
| :--- | :--- |
| `window.__GAME_DEBUG__.getState()` | Returns a serialized snapshot of the current game state. |
| `window.__GAME_DEBUG__.setState(patch)` | Applies a state patch (`level`, `lives`, `upgrades`, `status`, `walletPoints`, `bug`, `snake`, etc.), syncs overlays/HUD, and re-renders immediately. |
| `window.__GAME_DEBUG__.tick(frames = 1, frameMs = 1000 / 60)` | Steps the simulation deterministically by `frames` frames without waiting for `requestAnimationFrame`. |
| `window.__GAME_DEBUG__.fastForward(seconds = 1, frameMs = 1000 / 60)` | Fast-forwards the simulation by `seconds` seconds. |

---

## 3. Jump to a Specific Level & Upgrades

`patch.level` resets/initializes that stage first, then `patch.lives`, `patch.upgrades`, and `patch.bug` are applied on top. Pass `bug: { ammo: ... }` when you also want to override starting ammo cleanly.

```js
window.__GAME_DEBUG__.setState({
  level: 4,
  lives: 3,            // 1..3
  upgrades: {
    maxAmmo: 6,        // 3..6
    lureRadius: 5,     // 3..5
    maxPickups: 5,     // 3..5
    throwPower: 4,     // 2..4
    poisonLevel: 3,    // 0..5
    maxActiveBaits: 2, // 1..2
  },
  bug: { ammo: 6 },
});
```

### Valid Upgrade Ranges

| Key | Allowed Values | Effect |
| :--- | :--- | :--- |
| `lives` (top-level) | `1` to `3` | Remaining player lives (`MAX_LIVES_CAP = 3`) |
| `upgrades.maxAmmo` | `3` to `6` | Maximum bait ammo slots |
| `upgrades.lureRadius` | `3` to `5` | Lure detection radius (tiles) |
| `upgrades.maxPickups` | `3` to `5` | Simultaneous `[+]` pickup spawns on stage |
| `upgrades.throwPower` | `2` to `4` | Bait throw distance (cells) |
| `upgrades.poisonLevel` | `0` to `5` | Digestion slowdown (`30%..60%`) & `+8%/tier` dizzy chance (capped at `85%`) |
| `upgrades.maxActiveBaits` | `1` to `2` | Simultaneous active baits allowed on the arena |

---

## 4. Common Testing Presets

### Test the Between-Level Bug Shop (`SHOP`)
```js
window.__GAME_DEBUG__.setState({
  level: 2,
  status: 'SHOP',
  walletPoints: 5000,
});
```

### Test Stage Clear Overlay (`STAGE_CLEAR`)
```js
window.__GAME_DEBUG__.setState({
  level: 1,
  status: 'STAGE_CLEAR',
  stageLureTimeMs: 4000,
});
```

### Test Game Over Screen & Auto-Return Timer (`GAME_OVER`)
```js
window.__GAME_DEBUG__.setState({
  level: 3,
  status: 'GAME_OVER',
  totalScore: 2450,
});

// Optional: advance 29s without waiting in real time (auto-return triggers at 30s)
window.__GAME_DEBUG__.fastForward(29);
```

### Inspect Current State & Step Deterministically
```js
window.__GAME_DEBUG__.getState();
window.__GAME_DEBUG__.tick(10);       // step 10 frames (~166.7ms)
window.__GAME_DEBUG__.fastForward(5); // advance simulation 5 seconds
```
