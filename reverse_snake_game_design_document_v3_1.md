# Game Design Document (GDD): Reverse Snake — Version 3.1

> **Changelog (v3.0 → v3.1 — Playability & Fairness Tuning Pass):**
> * **25% Snake Fill Capacity Peak Anchor (`fillProgress25`):** Lowered the scaling anchor for stage max speed, full post-bait slowdown, and full dizzy confusion from `50%` fill capacity (`~313` segments) down to **`25%` Snake Fill Capacity** (`~156` segments on an open `25 × 25` board), while preserving **uncapped Snake growth** above `25%` fill for high-score chasers.
> * **35% Baseline Floor for Post-Bait Slowdown & Dizziness:** Decoupled early-stage poison/dizzy utility from speed—Slowdown and Dizzy Chance now start at **`35%` of their stage/upgrade peak** from the very first bait and ramp linearly to **`100%` of peak at `25%` fill capacity**, giving players an immediate tactical tool early in every stage.
> * **Delayed Flood-Fill AI & 100% Feeding Frenzy Tunnel Vision:** Raised the "Cautious Veteran" Flood-Fill self-preservation activation threshold from `10%` fill (`~62` segments) to **`20%` fill (`~125` segments)** in Levels 1–3 (`15%` in Levels 4+), and disabled Flood-Fill lookahead completely while the Snake is in **Feeding Frenzy** chasing active thrown bait.
> * **Softened Max Speed Curve & Dynamic Bug Agility Ratio:** Eased Level 1's max speed tick from `135 ms` to **`150 ms`** (scaling down to `115 ms` on Level 10+) and coupled the Bug's movement cadence dynamically to the Snake's active tick (`~25%` faster than the Snake's current tick, floored at `82 ms`) so weaving through 1-tile body gaps always feels crisp and responsive.
> * **Endgame Shed Scale Threshold (`45%` Fill Capacity):** Raised the Shed Scale trigger from `35%` fill (`~218` segments) to **`45%` fill (`~280` segments)** so standard stage clears (`20%–35%` fill) remain uncluttered while record-chasers pushing past `45%` fill still face endgame obstacles.

---

## 1. High Concept & Vision
* **Genre:** Arcade Action / Reverse-Chase Survival with Roguelite-Lite Progression
* **Platform:** Web Browser (Responsive for both Desktop and Mobile Touch)
* **Visual & Audio Direction:** Freely inspired by the classic Nokia 3310 monochrome LCD aesthetic (`#9BBC0F` / `#C7F0D8` greenish backlight background with `#0F380F` / `#1A2B1A` crisp pixel-grid foreground and retro piezo-style Web Audio sound effects), infused with a cartoonish, slightly sarcastic personality on splash screens, parchment leaderboards, and character animations.
* **Elevator Pitch:** After years of being helpless Snake food on old Nokia screens, it's finally time for payback. Outmaneuver the predator, throw dizzying bait to bend its path, and get the Bug's revenge by forcing the giant snake to eat its own tail.

---

## 2. Core Gameplay Loop
0. **Title Screen & First-Game Help Briefing (`STATE_HELP`):** The game opens directly onto the **Title Screen**. On a player's very first run, pressing **Start** opens the opaque Nokia LCD **Bug's Revenge Help Briefing** before gameplay begins; confirming the briefing immediately launches the run (subsequent runs start directly, while `?` remains available anytime in the top bar).
1. **Ready Countdown (`3–2–1–GO!`):** Every run (stage start, restart, life-loss retry, and resuming from Pause) begins with a **`3`-second (`3000 ms`)** ready countdown on the arena (`3 → 2 → 1 → GO!`), freezing movement while letting players read positions before Bug/Snake action and soundtrack resume.
2. **Evade, Lure & Scavenge:** Control the Bug across the `25 × 25` grid arena while the Snake hunts you. Collect spawning **Ammo Pickups** (`[+]`) and skirt the Snake's **Lure Radius** to build proximity score.
3. **Feed & Bait-Trap (`0% → 25%+` Fill Capacity):** Throw bait (`1` ammo) when the Snake's head enters your **Lure Radius**. Even on the first few baits, the Snake experiences `35%` of its peak slowdown and dizziness, ramping to `100%` peak potency at **`25%` Snake Fill Capacity** (`~156` segments). While chasing active bait (*Feeding Frenzy*), the Snake drops its self-preservation lookahead completely, letting skilled players bait it into tight self-loops—or keep feeding it past `25%` fill with **no upper growth cap** for massive scores.
4. **Stage Clear & Between-Level Upgrade Shop:** Completing a stage awards Lure Time points, Snake Length points, and a Level Completion Bonus, then opens the **Upgrade Shop** where the player spends accumulated points on permanent run upgrades before entering the next level (with full upgraded lives restored).

---

## 3. Snake Fill Capacity, Objectives & Scoring

### 3.1 Snake Fill Capacity (`fillRatio`) & `25%` Peak Anchor
At the start of every stage, compute the arena's **Initial Available Tiles**:
$$\text{initialAvailableTiles} = (\text{GRID\_W} \times \text{GRID\_H}) - \text{solidWallTiles} - \text{closedBorderTiles}$$

At any moment during the stage, the Snake's **Fill Capacity Ratio** and **25% Peak Progress** are:
$$\text{fillRatio} = \frac{\text{snake.length}}{\text{initialAvailableTiles}}, \qquad \text{fillProgress}_{25} = \min\left(1.0,\; \frac{\text{fillRatio}}{0.25}\right)$$
* **Uncapped Snake Length:** There is **no maximum size limit**—the Snake continues growing for as long as the player feeds it. `fillProgress_25` simply reaches `1.0` at **`25%` fill capacity** (`~150–156` segments), where the Snake reaches its **stage maximum speed** and **100% peak slowdown & dizziness potency**, while longer snakes (`30%–80%+` fill) continue awarding linearly higher Length Scores.

### 3.2 Win, Retry & Lose Conditions
* **Primary Win Condition (Stage Clear):** Force the Snake's head to collide with any segment of its own body at any length.
* **Life System, Retry & Stage Refill Rule:**
  * Players start a new run with **`1` Life** (`currentLives = 1`, `maxLives = 1`, `maxLivesCap = 3`).
  * Purchasing **Extra Life (`+1 ♥`)** in the Upgrade Shop increases `maxLives` (`1 → 2 → 3`) and refills `currentLives = maxLives`.
  * **New Stage Refill:** Whenever a **new stage** starts after clearing a stage, `currentLives` is restored back to `maxLives`.
  * Colliding with the **Snake's head**, **any segment of the Snake's body**, or a **Shed Scale** costs `1` life (retrying the current stage if `lives > 0`, or triggering **Game Over** when `lives == 0`).

### 3.3 Risk-Reward Scoring Formula
1. **Lure Proximity Time Points:**
   $$\text{Lure Score} = \lfloor \text{Time in Lure Radius (seconds)} \times 8\text{ pts/sec} \rfloor$$
2. **Final Snake Length Score:**
   $$\text{Length Score} = \text{Final Snake Length} \times 10\text{ pts}$$
3. **Level Completion Bonus:**
   $$\text{Level Bonus} = 250\text{ pts} \times \text{Level Number}$$

$$\text{Total Stage Earnings} = \text{Lure Score} + \text{Length Score} + \text{Level Bonus}$$

---

## 4. Entities, Mechanics & Upgradeable Stats

### 4.1 The Bug (Player) & Dynamic Agility Ratio
* **Dynamic Movement Agility:** To ensure weaving through narrow 1-tile body corridors never feels sluggish as the Snake accelerates, the Bug's movement tick scales dynamically with the Snake's active base tick (`~25%` faster than the Snake at all stages of growth):
  $$\text{bugTickMs} = \max\Big(82,\; \text{round}(\text{currentSnakeBaseTickMs} \times 0.78)\Big)$$
* **No 180° Reverse Constraint:** The Bug cannot reverse 180° directly back into the direction it came from; players steer using 90° turns.
* **Fragility:** Colliding with any segment of the Snake's body/head **or any Shed Scale** costs `1` life; solid arena walls and Level 10+ closed outer edges block Bug movement cleanly without dealing damage.
* **Upgradeable Player Attributes (Persistent Across Run):**
  * **Max Ammo Capacity (`maxAmmo`):** `3 → 4 → 5 → 6` ammo (`3` steps).
  * **Max Lives (`maxLives`):** `1 → 2 → 3` lives (`2` steps), refilled at the start of every new stage.
  * **Lure Radius (`lureRadius`):** `3 → 4 → 5` tiles (`2` steps).
  * **Bait Spawns (`maxPickups`):** `3 → 4 → 5` simultaneous pickups on the stage (`2` steps).
  * **Bait Throw Power (`throwPower`):** `2 → 3 → 4` cells (`2` steps).
  * **Bait Poison Potency (`poisonLevel`):** `Lv 0 → Lv 5` (`5` steps), scaling peak slowdown and peak dizziness.
  * **Multi-Bait Special Move (`maxActiveBaits`):** `1 → 2` simultaneous active baits on the arena (`1` step).

### 4.2 Pickups, Growth-Per-Bait & Thrown Bait
* **Ammo Pickups:** Spawn periodically (`every 3200 ms`) on empty, non-occupied grid tiles up to `maxPickups` (`3` default, upgradeable to `5`).
* **Growth per Bait (Uncapped):** Each Bait eaten adds **`+4` segments** in Levels 1–3 and **`+3` segments** in Levels 4+ with **no maximum length cap**.
* **Thrown Bait & Bounce Rule:** Launched forward by `throwPower` cells (`2–4`), bouncing in a random non-backtracking unobstructed direction off walls, borders, Shed Scales, active baits, or snake segments.

### 4.3 Arena Rules & Shed Scales
* **Wrap-Around Edges (Levels 1–9):** Seamless wrap-around across all 4 borders.
* **Closed-Edge Arenas (Level 10+):** Solid Nokia perimeter border enclosing the `25 × 25` grid.
* **Shed Scales (`45%` Fill Capacity Endgame Twist):**
  * Shed Scales trigger only once the Snake crosses **`45%` Snake Fill Capacity** (`Math.round(initialAvailableTiles * 0.45)`, ~`280` segments on an open board), dropping `1` indestructible Shed Scale every **`3` baits eaten** above that threshold so normal clears (`20%–35%` fill) stay uncluttered while `45%+` record chasers face endgame hazard tension.

---

## 5. Evolving Snake AI & `25%` Fill-Capacity Scaling

### 5.1 Movement, Target Priority & Self-Kill Resolution
* Steps one grid tile per movement tick (`Left`, `Straight`, or `Right`—no 180° reverse), prioritizing active Thrown Bait (triggering *Feeding Frenzy*) over pursuing the Bug.
* **Self-Kill Collision Resolution:** Retains the verified v3.0 self-collision fix—checking the Snake's next head coordinate against its occupied body segments (accounting accurately for tail advancement vs. pending growth segments) so any valid head-into-body impact reliably triggers Stage Clear.

### 5.2 Intelligence Scaling (Delayed Flood-Fill & 100% Feeding Frenzy Tunnel Vision)
* **Greedy Rookie (`< 20%` Fill in Levels 1–3; `< 15%` Fill in Levels 4+):** Evaluates 1 step ahead, avoiding immediate wall/body collisions while remaining susceptible to matador turns and U-traps.
* **Cautious Veteran (`>= 20%` Fill in Levels 1–3; `>= 15%` Fill in Levels 4+):** Runs bounded Flood-Fill open-space checks when hunting the Bug normally so the Snake doesn't trivially suicide in open space.
* **100% Feeding Frenzy Tunnel Vision (Active Bait Override):** Whenever an active thrown bait is on the arena, the Snake disables its Flood-Fill self-preservation lookahead completely (`frenzyMode = true`) and commits greedily toward the bait—allowing the player to spring self-bite traps by throwing or bouncing bait across narrow body loops.

### 5.3 Progressive Speed, `35%`-Floor Slowdown & Dizzy Curve (`0% → 25%` Fill Capacity)
Let $\text{fillProgress}_{25} = \min\left(1.0,\; \frac{\text{snake.length}}{0.25 \times \text{initialAvailableTiles}}\right)$:

1. **Progressive Speed Ramp (Peaks at `25%` Fill Capacity):**
   * Interpolates smoothly from `stageStartTickMs` (`220 ms` on Level 1 down to `180 ms` on Level 10+) to `stageMaxTickMs` (`150 ms` on Level 1 down to `115 ms` on Level 10+) as `fillRatio` climbs from `0%` to **`25%` fill capacity**:
     $$\text{currentBaseTickMs} = \text{stageStartTickMs} - \text{fillProgress}_{25} \times (\text{stageStartTickMs} - \text{stageMaxTickMs})$$
   * Applying `+10%` Feeding Frenzy burst (`÷ 1.1`) while chasing active bait, clamped at `MIN_SNAKE_TICK_MS = 104 ms`.

2. **Decoupled Digestion Slowdown (`35%` Floor → `100%` Peak at `25%` Fill Capacity):**
   * Upon eating a Bait, the Snake enters Digestion for:
     $$\text{Digestion Duration (ms)} = \max\left(550,\; \min\left(2800,\; \frac{26000}{\text{Snake Length}}\right)\right)$$
   * Slowdown starts at **`35%` of peak** on the very first bait and ramps linearly to `100%` of peak at **`25%` fill capacity**:
     $$\text{effectScale} = 0.35 + 0.65 \times \text{fillProgress}_{25}$$
     $$\text{Effective Slowdown \%} = \text{effectScale} \times \big(30\% + \text{poisonLevel} \times 6\%\big)$$

3. **Decoupled Dizzy Confusion Rate (`35%` Floor → `100%` Peak at `25%` Fill Capacity):**
   * Dizzy confusion rate also uses `effectScale` (`35%` of peak at `0%` fill up to `100%` of peak at `25%` fill):
     $$\text{Effective Dizzy Chance} = \text{effectScale} \times \min\Big(85\%,\; \text{stageBaseDizzy} + \text{poisonLevel} \times 8\%\Big)$$
   * Telegraphed during Digestion by inverted Snake head pixels and a blinking `?` indicator.

---

## 6. Between-Level Upgrade Shop Specification (`STATE_SHOP`)
* Identical 7-item catalog and escalating pricing curve as v3.0 (`MAX AMMO: 900`, `EXTRA LIFE: 1350`, `LURE RADIUS: 1450`, `BAIT SPAWNS: 1550`, `THROW POWER: 1650`, `POISON BAIT: 1800`, `MULTI-BAIT: 3000`).

---

## 7. Controls, Mobile Touch Deck, Haptics, HUD & Splash Art
* Retains all v3.0 UI, UX, and multiplayer/leaderboard features:
  * **Desktop (`mode-desktop`):** `1.5×` scaled console, `Arrows / WASD`, `Space / Enter`, `P / Esc`.
  * **Mobile (`mode-mobile`):** `1 : 3 : 1` bottom touch deck (`THROW | SWIPE | THROW`) with strict swipe isolation to the center pad, live finger-tracking pixel circle, and tiered `navigator.vibrate` haptics (`15 ms` swipe, `20 ms` throw, `45 ms` pickup, `[90, 40, 140]` death).
  * **Top Bar & Flow:** Icon-driven top utility bar (`[▣][▢]` palette, speaker SFX, music note BGM, `?` help, `PAUSE` text), opaque pause screen + `3–2–1–GO!` resume countdown, post-Start first-run Help overlay (`v3.1` badge on Title Screen), `+10%` parchment Top-5 Leaderboard displaying and ranking by unspent `availablePoints` at death, and server-guarded Supabase / Node `.lock` leaderboard verification.

---

## 8. Level Progression Outline

| Level | Start Len | Start Tick | Max Speed Tick (at 25% Fill) | Growth / Bait | Peak Stage Dizzy (at 25% Fill) | Level Bonus | Arena Edges & Layout Twist |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | 5 | 220 ms | 150 ms | +4 | 45% | 250 pts | Open Wrap-Around (`625` tiles) |
| **2** | 6 | 215 ms | 145 ms | +4 | 42% | 500 pts | Open Wrap-Around (`625` tiles) |
| **3** | 7 | 210 ms | 140 ms | +4 | 38% | 750 pts | Wrap-Around · 2 Center Pillars |
| **4** | 8 | 205 ms | 135 ms | +3 | 34% | 1000 pts | Wrap-Around · 4 Corner L-Brackets |
| **5** | 9 | 200 ms | 130 ms | +3 | 30% | 1250 pts | Wrap-Around · Central Cross |
| **6–9** | 10–13 | 195 → 184 ms | 126 → 118 ms | +3 | 26% → 22% | 1500–2250 pts | Wrap-Around · Procedural |
| **10+** | 14–18 | 180 ms | **115 ms (Cap)** | +3 | 20% | 2500+ pts | **Closed Edges** · Procedural |

---

## 9. Future Backlog / Bonus Modes
* **Bonus Stage ("Tactical Baiter" — Option 2):** Periodically between levels, play a puzzle-style bonus stage where the Bug is stationary and the player taps/clicks grid tiles to place a limited queue of baits, steering a fast-moving Snake into its own tail within a move limit.
* **Shareable "Snake Length" Replay Snapshot:** Displays the final grid state showing the massive coiled snake at the moment of defeat.
