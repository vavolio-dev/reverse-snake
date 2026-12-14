# Game Design Document (GDD): Reverse Snake — Version 2.5

> **Changelog (v2.4 → v2.5):**
> * **Server-Guarded Leaderboard Anti-Cheat (`leaderboard-guard` Edge Function):** Closed direct client RPC writes to `public.submit_leaderboard_entry` (`service_role` only). All global Top-5 submissions now require a server-issued HMAC-signed run session ticket (`game_runs`), sequential verified stage checkpoints (`1 → 2 → … → N`), real server wall-clock elapsed time floors, `25 × 25` arena physics & bait-growth conservation bounds, exact score verification, and IP-hash rate limiting.
> * **Client Run Ledger & Production Hardening:** Added a closure-isolated tick ledger (`src/core/integrity.js`) producing a server-nonce-keyed rolling digest that automatically rejects DevTools state edits and debug-hook test sessions, paired with frozen config constants and targeted production bundle obfuscation.

---

## 1. High Concept & Vision
* **Genre:** Arcade Action / Reverse-Chase Survival with Roguelite-Lite Progression
* **Platform:** Web Browser (Responsive for both Desktop and Mobile Touch)
* **Visual & Audio Direction:** Freely inspired by the classic Nokia 3310 monochrome LCD aesthetic (`#9BBC0F` / `#C7F0D8` greenish backlight background with `#0F380F` / `#1A2B1A` crisp pixel-grid foreground and retro piezo-style Web Audio sound effects), infused with a cartoonish, slightly sarcastic personality on splash screens and character animations.
* **Elevator Pitch:** A twist on the classic Nokia *Snake* where you play as the **Bug** instead of the snake. Dodge a relentless, growing predator, linger dangerously close to rack up lure points, throw upgraded poisonous bait, and force the snake to eat its own tail—spending your hard-earned points in the between-level shop to build an unstoppable bug.

---

## 2. Core Gameplay Loop
0. **Run-Start Countdown (`3–2–1–GO!`):** Every run (every stage start, restart, and life-loss retry) begins with a crisp **`3`-second (`3000 ms`)** ready countdown on the arena (`3 → 2 → 1 → GO!`), freezing movement while letting players read starting positions before Bug/Snake action and the soundtrack begin.
1. **Evade, Lure & Scavenge:** Control the Bug across a grid arena while the Snake hunts you. Collect spawning **Ammo Pickups** (crumbs/nectar) and deliberately skirt the edge of the Snake's **Lure Radius** to build up proximity score.
2. **Throw Bait & Break Target Lock:** Once the Snake's head enters the Bug's **Lure Radius**, trigger **Throw Bait** (consumes 1 ammo) to launch a high-priority food item forward along the Bug's movement direction by **Throw Power** cells (bouncing off walls, closed arena borders, Shed Scales, or snake segments if obstructed). With **Multi-Bait** unlocked, up to `2` baits can be active simultaneously.
3. **Digestion, Dizzy Window & Trap:** Eating Bait lengthens the Snake, permanently increases its base speed, and triggers a **Digestion Slowdown + Dizzy Chance** scaled by the player's **Poison Potency** upgrade. Exploit the Snake's slowed, erratic turns to close a tight loop and force the Snake's head into colliding with its own body.
4. **Stage Clear & Between-Level Upgrade Shop:** Completing a stage awards Lure Time points, Snake Length points, and a Level Completion Bonus, then opens the **Upgrade Shop** where the player spends accumulated points on permanent run upgrades before entering the next level (with full upgraded lives restored).

---

## 3. Game Objectives, Lives & Scoring System

### 3.1 Win, Retry & Lose Conditions
* **Primary Win Condition (Stage Clear):** Force the Snake's head to collide with any segment of its own body.
* **Life System, Retry & Stage Refill Rule:**
  * Players start a new run with **`1` Life** (`currentLives = 1`, `maxLives = 1`, `maxLivesCap = 3`).
  * Purchasing **Extra Life (`+1 ♥`)** in the Upgrade Shop increases `maxLives` (`1 → 2 → 3`) and refills `currentLives = maxLives`.
  * **New Stage Refill:** Whenever a **new stage** starts after clearing a stage, `currentLives` is restored back to `maxLives` according to the player's current upgrade status.
  * Colliding with the **Snake's head** or **any segment of the Snake's body** costs `1` life:
    * If **Remaining Lives > 0**: Decrement lives by `1` and **retry the current level** (preserving decremented remaining lives, all purchased shop upgrades, and bankable points).
    * If **Remaining Lives == 0**: Trigger the **Game Over** screen (auto-returning to Title after `30s`).

### 3.2 Risk-Reward Scoring & Shop Currency System
Points serve both as the player's **Wallet / Currency** in the Upgrade Shop and as their **Cumulative Run Score** (total points earned across the run, tracked separately so spending points in the shop does not penalize the player's high score):

1. **Lure Proximity Time Points (Real-Time Risk Bonus):**
   $$\text{Lure Score} = \lfloor \text{Time in Lure Radius (seconds)} \times 25\text{ pts/sec} \rfloor$$
2. **Final Snake Length Score (Fixed Per-Segment Value):**
   $$\text{Length Score} = \text{Final Snake Length} \times 50\text{ pts}$$
3. **Level Completion Bonus (Escalating Stage Reward):**
   $$\text{Level Bonus} = 200\text{ pts} \times \text{Level Number}$$

$$\text{Total Stage Earnings} = \text{Lure Score} + \text{Length Score} + \text{Level Bonus}$$

---

## 4. Entities, Mechanics & Upgradeable Stats

### 4.1 The Bug (Player)
* **Movement:** Smooth grid-aligned movement (`Math.max(82, round(baseTickMs * 0.78))`, always faster than the Snake's `100 ms` floor).
* **No 180° Reverse Constraint:** Matching the Snake's steering rules, the Bug cannot reverse 180° directly back into the direction it came from; players steer using 90° turns (`Left` / `Right` relative to travel, or perpendicular directional inputs).
* **Fragility:** Colliding with any segment of the Snake's body/head **or any Shed Scale** costs `1` life (Game Over if `0` lives remain); solid arena walls and Level 10+ closed outer edges block Bug movement cleanly without dealing damage.
* **Upgradeable Player Attributes (Persistent Across Run):**
  * **Max Ammo Capacity (`maxAmmo`):** Starts at **`3` ammo**; upgradeable in `3` steps (`3 → 4 → 5 → 6` ammo).
  * **Max Lives (`maxLives`):** Starts at **`1`**; upgradeable in `2` steps (`1 → 2 → 3` lives), refilled at the start of every new stage.
  * **Lure Radius (`lureRadius`):** Starts at **`3` tiles**; upgradeable in `2` steps (`3 → 4 → 5` tiles).
  * **Bait Spawns (`maxPickups`):** Starts at **`3` pickups** on the stage; upgradeable in `2` steps (`3 → 4 → 5` simultaneous pickups).
  * **Bait Throw Power (`throwPower`):** Starts at **`2` cells**; upgradeable in `2` steps (`2 → 3 → 4` cells).
  * **Bait Poison Potency (`poisonLevel`):** Starts at **`Lv 0`**; upgradeable in `5` steps (`Lv 0 → Lv 5`), enhancing post-bait slowdown and dizziness.
  * **Multi-Bait Special Move (`maxActiveBaits`):** Starts at **`1`**; `1`-step unlock upgrades it to **`2`** simultaneous active baits on the arena.

### 4.2 Pickups & Thrown Bait
* **Ammo Pickups:**
  * Spawn periodically (`every 3800 ms`) on empty, non-occupied grid tiles up to `maxPickups` (`3` default, upgradeable to `5`).
  * Visual: Small blinking cross/dot pixel sprite.
* **Thrown Bait & Bounce Rule:**
  * Up to `maxActiveBaits` (`1` default, `2` once Multi-Bait is purchased) can exist on the grid simultaneously.
  * Launched from the Bug's tile along the Bug's current movement direction for `throwPower` cells (`2` to `4` cells), wrapping in Levels 1–9 and bouncing off outer borders in Level 10+.
  * **Obstacle Bounce:** If an inner wall, closed outer border (Level 10+), Shed Scale, active bait, or Snake segment is in the path on a throw step, the bait bounces from its current tile in a **random unobstructed direction, excluding the direction it came from**. If all non-backtracking directions are blocked, the bait lands on the current tile.
  * **Throw Constraint:** Bait can **only** be thrown when `ammo > 0`, `activeBaits.length < maxActiveBaits`, **AND** the Snake's head is currently inside the Bug's `lureRadius`.

### 4.3 Arena Rules & Shed Scales
* **Wrap-Around Edges (Levels 1–9):** Both the Bug, the Snake, thrown Bait, Lure distance, and AI flood-fill wrap seamlessly across top/bottom and left/right screen edges.
* **Closed-Edge Arenas (Level 10+):** From **Level 10** onward, screen wrap-around is disabled and a solid Nokia perimeter border encloses the `25 × 25` grid. Outer borders block Bug movement, prevent Snake AI/flood-fill from wrapping, bounce thrown bait, and constrain Lure checks cleanly to in-bounds tiles.
* **Inner Obstacles (Mid-to-Late Levels):** Classic Nokia pixel wall blocks placed symmetrically in the arena with guaranteed zero dead ends.
* **Shed Scales (Active Level 1+):**
  * Once the Snake reaches the stage's **Shed Threshold Length** (inversely proportional to level, starting at **`25` segments** on Level 1 and capping at **`15` segments** on Level 10+: `max(15, round(25 - ((Level - 1) * 10) / 9))`), **every bait eaten** queues an **indestructible Shed Scale** dropped behind its vacated tail tip.
  * Colliding with a Shed Scale causes **instant bug collision death** (`-1` life / retry if extra lives remain, or Game Over on last life), identically to touching the Snake; Snake AI avoids Shed Scales and thrown bait bounces off them.

---

## 5. Evolving Snake AI & Dynamic Speed

### 5.1 Movement & Target Priority
* The Snake steps one grid tile per movement tick and can only choose between **3 relative directions**: `Left`, `Straight`, or `Right` (no instant 180° reverse).
* **Target Selection:**
  1. **Active Thrown Bait** (highest priority; targets nearest/newest active Bait when Multi-Bait is active and triggers *Feeding Frenzy*).
  2. **The Bug** (default pursuit target).

### 5.2 Intelligence Scaling (Self-Preservation vs. Tunnel Vision)
* **Short Snake / Early Levels (Greedy Rookie):** Evaluates 1 step ahead, avoiding immediate collisions and minimizing Manhattan distance to the target.
* **Long Snake / Later Levels (Cautious Veteran):** Runs a bounded **Flood-Fill (reachable open-tile count)** from each candidate tile (respecting closed outer edges on Level 10+), penalizing enclosed pockets smaller than the Snake's current length.
  * *Progression Gate:* Disabled below length `14` in Levels 1–2; active at length `10+` in Levels 3–4; always active in Levels 5+.
* **The "Feeding Frenzy" Flaw:** While chasing an active Bait, the Snake lowers its self-preservation lookahead, letting the player trap it in tight corridors.

### 5.3 Dynamic Pacing, Digestion & Upgradeable Poison Effect
* **Base Speed Progression & Level 10 Cap:**
  $$\text{Base Tick (ms)} = \max\big(120,\; 210 - (\text{Level} - 1) \times 10\big)$$
  Scales smoothly by `-10 ms` per level (`210 ms` on Level 1 → `140 ms` on Level 8 → `130 ms` on Level 9), reaching its **maximum base speed cap of `120 ms` only at Level 10** and remaining capped at `120 ms` for Level 10+.
* **Growth Acceleration:** Every Bait eaten accelerates the Snake's base tick by `0.965×` (`~3.5%` faster) within the current stage.
* **Feeding Frenzy Burst:** Temporary `+10%` speed boost (`÷ 1.1`) while chasing an active Bait.
* **Hard Tick Cap (`MIN_SNAKE_TICK_MS = 100 ms`):** Even under combined Growth Acceleration + Frenzy on Level 10+, the Snake's tick duration never drops below **`100 ms`** (keeping it slower than the Bug's `94 ms` Level 10 tick and preserving smooth readable animation frames).
* **Post-Bait Digestion Slowdown & Poison/Dizzy Window:**
  * Upon eating a Bait, the Snake enters Digestion for:
    $$\text{Digestion Duration (ms)} = \max\left(200,\; \frac{12000}{\text{Snake Length}}\right)$$
  * **Effective Slowdown Percentage (Scaled by `poisonLevel` `0..5`):**
    $$\text{Slowdown \%} = 30\% + (\text{poisonLevel} \times 6\%)$$
    *(Scales from `30%` at `Lv 0` up to `60%` slowdown at `Lv 5`.)*
  * **Effective Dizzy Confusion Rate (Scaled by `poisonLevel` `0..5`):**
    $$\text{Effective Dizzy Chance} = \min\Big(85\%,\; \text{Stage Base Dizzy Chance} + (\text{poisonLevel} \times 8\%)\Big)$$
    *(Adds `+8%` random 90°-turn confusion rate per Poison upgrade step, up to `+40%` at `Lv 5`, telegraphed by inverted head pixels and a blinking `?` indicator.)*

---

## 6. Between-Level Upgrade Shop Specification (`STATE_SHOP`)

### 6.1 Flow & Economy Calibration
* Triggered immediately after dismissing the **Stage Clear** score breakdown screen.
* Displays the player's available **Points Wallet (`walletPoints`)** and all **7 Upgrade Items**, ordered strictly from lowest to highest starting price, with enlarged pixel icons (`1.15rem` desktop / `0.95rem` mobile).
* **Economy Calibration Rules:**
  1. **Tighter Level 1 Threshold:** Clearing Level 1 at baseline target length `11` (`200 + 550 + 50–100 ≈ 800–850 pts`) is slightly short of **MAX AMMO (`900 PTS`)**, rewarding players who grow to `12+` segments or lure longer before catching the snake.
  2. **Position-4 Economy:** **BAIT SPAWNS (`1,550 PTS`)** sits cleanly between **LURE RADIUS (`1,450 PTS`)** and **THROW POWER (`1,650 PTS`)**.
  3. **Strict Step Escalation:** Every additional upgrade within any category costs strictly more than the previous step (`Step 1 < Step 2 < Step 3 ...`).

### 6.2 Upgrade Catalog & Escalating Pricing Curve (Ordered Lowest to Highest Base Cost)

| # | Upgrade Name | Icon | Starting Value | Max Value | Steps | Effect per Step | Escalating Cost Curve (Pts) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **MAX AMMO** | `●` | `3` ammo | `6` ammo | `3` | `+1` Max Ammo capacity | `900` → `1,600` → `2,500` |
| **2** | **EXTRA LIFE** | `♥` | `1` max life | `3` max lives | `2` | `+1` Max Life (refilled each new stage) | `1,350` → `2,700` |
| **3** | **LURE RADIUS** | `◎` | `3` tiles | `5` tiles | `2` | `+1` Lure Radius tile | `1,450` → `2,900` |
| **4** | **BAIT SPAWNS** | `⊕` | `3` spawns | `5` spawns | `2` | `+1` simultaneous `[+]` pickup on stage | `1,550` → `3,050` |
| **5** | **THROW POWER** | `»` | `2` cells | `4` cells | `2` | `+1` Bait Throw distance | `1,650` → `3,200` |
| **6** | **POISON BAIT** | `☠` | `Lv 0` (`30%` slow, `+0%` dizzy) | `Lv 5` (`60%` slow, `+40%` dizzy) | `5` | `+6%` Digestion Slow & `+8%` Dizzy Rate | `1,800` → `2,550` → `3,400` → `4,350` → `5,400` |
| **7** | **MULTI-BAIT** | `●●` | `1` active bait | `2` active baits | `1` | Unlocks `2` simultaneous baits on grid | `3,000` |

---

## 7. Controls, HUD & Splash Screens (Desktop & Mobile)

### 7.1 Controls & Adaptive Layout
* **Desktop (`mode-desktop`):**
  * **Scaled Viewport:** Console scales up to **`1.5×`** standard size (`930 px` max width) with bottom on-screen controls removed.
  * **Gameplay:** `Arrow Keys` or `W / A / S / D` to steer (no 180° reverse); `Spacebar` or `Enter` to throw bait.
* **Mobile / Touch (`mode-mobile`):**
  * **Full-Height Layout:** Expanded `25 × 25` square LCD stage paired with **two rounded tactile `THROW` buttons** (left & right bottom corners, no directional arrows).
  * **Gameplay:** Swipe gestures (`>= 16 px` in any direction across all available screen space) to steer the Bug (supports continuous chained turns and rapid flicks); tap either rounded **`THROW`** button when armed to throw bait.
* **Upgrade Shop (Desktop & Mobile):**
  * **Desktop:** `Up / Down` or `W / S` to highlight items, `Left / Right / Tab` to toggle `[ BUY UPGRADE ]` vs `[ NEXT STAGE > ]`, `Space / Enter` to activate, plus full mouse click / double-click support.
  * **Mobile:** Direct tap on any upgrade row to select/purchase and tap `[ NEXT STAGE > ]` to proceed.

### 7.2 Nokia LCD HUD
Top status bar separated by a crisp 2px pixel divider:
* **Left:** Current Level (`LVL 01`), Pixelated 3-Heart Life Counter (showing all `3` maximum slots: `1` filled + `2` empty hearts at run start, scaling up to `3` filled hearts), and Cumulative Score (`00450`)
* **Center:** Snake Length Counter (`LEN: 14`)
* **Right:** Ammo Icons (`[●][●][○]` expanding dynamically up to 6 slots)
* **Bottom Status Strip:** Shows AI state (`HUNTER`, `FRENZY!`, `DIZZY ?`), active Lure/Throw stats (`LURE R:3 · THW:2`), and stage target length (`CLOSED · GOAL: ...` on Level 10+).

### 7.3 Static 8-Bit Monochrome Splash Screens & Top-5 Leaderboard
Both splash screens are rendered as **static (non-animated)** 8-bit monochrome graphic illustrations strictly in the Nokia 3310 LCD palette (`#9BBC0F` / `#C7F0D8` screen background, `#0F380F` / `#1A2B1A` crisp pixel art, zero anti-aliasing), with the current version (`v2.5`) shown in the bottom-right corner of the Title Screen and a compact **Top-5 Leaderboard panel** rendered along the bottom edge of both screens:
1. **Title Screen:** Front-view perspective of a worried-looking cartoon Bug sprinting forward toward the viewer while tossing a piece of bait backward over its shoulder, with a huge, menacing, cobra-like Snake (flared hood, wide-open mouth, visible fangs) lunging after the food in the background, plus the Top-5 leaderboard below the Start prompt.
2. **Game Over Screen:** Side-view profile of the cobra-like Snake curled up fast asleep with its mouth closed and a smug expression, featuring an opaque bug-sized belly bulge midway along its body and a static **`*BURP!*`** speech bubble, beneath a crisp **`GAME OVER`** header and above the Top-5 leaderboard. If the finished run qualifies for Top 5, an LCD modal prompts the player to enter a **5-character identifier** (`SAVE` / `SKIP`) while pausing the 30-second auto-return timer.

### 7.4 Persistent Storage, Anti-Cheat Verification & Concurrent Write Locking
* **Cloud Static-Host Leaderboard & Edge Gatekeeper (Supabase):** When built with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, the browser client reads Top-5 scores directly from `public.leaderboard_entries` (RLS read-only `SELECT`), while all writes pass through the `leaderboard-guard` Edge Function:
  1. **Run Session Ticket (`/start`):** Issues a single-use `run_id`, cryptographic `nonce`, and HMAC-SHA256 session token stored in `public.game_runs` (`service_role` only, with per-IP hash rate limiting).
  2. **Sequential Stage Checkpoints (`/checkpoint`):** Verifies each cleared level (`1 → 2 → … → N`), enforcing real server wall-clock elapsed time floors, bait/pickup/growth conservation, exact stage clear score math, and a rolling integrity digest before rotating the token.
  3. **Atomic Submission (`/submit`):** Validates final stage length (`≤ 625 - walls`), wall-clock lure score cap, and final digest, atomically consumes the run ticket (`consumed = true`), and invokes `public.submit_leaderboard_entry` (`pg_advisory_xact_lock`, trimmed to Top 5 by `level DESC`, `best_length DESC`, `score DESC`) via `service_role`.
* **Client Integrity & Build Hardening:** A closure-isolated `RunIntegrityTracker` (`src/core/integrity.js`) mirrors simulation ticks independently of mutable `state` properties (disqualifying tampered runs and `window.__GAME_DEBUG__` sessions), while production builds freeze config tables, strip sourcemaps/console/debugger statements, and obfuscate the integrity and network modules.
* **Local Node Fallback (`server/leaderboardStore.js`) & Offline Cache:** When Supabase credentials are omitted, `GET`/`POST /api/leaderboard` stores Top-5 entries (`id`, `level`, `bestLength`, `score`, `date`) in `leaderboard.json` protected by an exclusive `.lock` file (`wx` creation + stale-lock recovery + per-file async queue) and atomic temp-file `rename`, falling back to `localStorage` offline.

---

## 8. Level Progression Outline

| Level | Start Len | Base Tick | Shed Threshold | Stage Base Dizzy | Level Bonus | Arena Edges & Layout Twist |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | 5 | 210 ms | 25 segs | 35% | 200 pts | Open Wrap-Around · **Shed Scales** |
| **2** | 6 | 200 ms | 24 segs | 35% | 400 pts | Open Wrap-Around · **Shed Scales** |
| **3** | 7 | 190 ms | 23 segs | 20% | 600 pts | Wrap-Around · 2 Center Pillar Blocks |
| **4** | 8 | 180 ms | 22 segs | 20% | 800 pts | Wrap-Around · 4 Corner L-Brackets |
| **5** | 9 | 170 ms | 21 segs | 10% | 1000 pts | Wrap-Around · Central Cross |
| **6–9** | 10–13 | 160 → 130 ms | 19 → 16 segs | 10% | 1200–1800 pts | Wrap-Around · Procedural |
| **10+** | 14–20 | **120 ms (Cap)** | **15 segs (Cap)** | 10% | 2000+ pts | **Closed Edges** · Procedural |

*(Note: `maxLives`, `lureRadius`, `maxPickups`, `throwPower`, `maxAmmo`, `poisonLevel`, and `maxActiveBaits` are driven by the player's persistent run stats and Upgrade Shop purchases rather than resetting per level.)*

---

## 9. Future Backlog / Bonus Modes
* **Bonus Stage ("Tactical Baiter" — Option 2):** Periodically between levels, play a puzzle-style bonus stage where the Bug is stationary and the player taps/clicks grid tiles to place a limited queue of baits, steering a fast-moving Snake into its own tail within a move limit.
* **Shareable "Snake Length" Replay Snapshot:** Displays the final grid state showing the massive coiled snake at the moment of defeat.
