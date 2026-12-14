# Game Design Document (GDD): Reverse Snake — Version 2.6

> **Changelog (v2.5 → v2.6):**
> * **Removed Stage Goal / Star Rating Mechanic:** Completely stripped the legacy `GOAL LEN` / star-rating target mechanic from the bottom status strip, stage-clear summary, and level progression rules so stages focus purely on surviving, growing the Snake for higher scores, and forcing a tail-bite.
> * **Opaque Pause Screen & Resume Countdown (`3–2–1–GO!`):** Pausing now completely replaces the playfield canvas with an opaque Nokia LCD pause screen (preventing players from studying the frozen board to cheat turns), and unpausing triggers the standard **`3–2–1–GO!`** ready countdown before resuming simulation ticks.
> * **First-Launch Story & How-To-Play Help Overlay (`?` Button):** Added a short, punchy revenge backstory ("The Bug's Revenge") paired with clean, icon-free rules on objectives, Lure Radius scoring, bait throwing/poisoning, and **platform-specific controls** (Desktop keyboard vs. Mobile swipe/buttons). Auto-opens once on a player's first launch (`localStorage` flag) and remains accessible anytime via a `?` icon button in the top bar.
> * **Top Bar Iconography & Splash/Leaderboard Polish:** Replaced top-bar text labels for palette toggle, SFX, and BGM with crisp pixel icons (dual-monitor palette preview icon, speaker SFX icon, music note BGM icon, plus `?` help icon; keeping **`PAUSE`** as text). Enlarged the Title/Game Over splash illustrations, added fancy pixel word-art styling for the **REVERSE SNAKE** title banner, and enlarged the Top-5 Leaderboard with larger typography framed inside a vintage **parchment scroll** pixel border.

---

## 1. High Concept & Vision
* **Genre:** Arcade Action / Reverse-Chase Survival with Roguelite-Lite Progression
* **Platform:** Web Browser (Responsive for both Desktop and Mobile Touch)
* **Visual & Audio Direction:** Freely inspired by the classic Nokia 3310 monochrome LCD aesthetic (`#9BBC0F` / `#C7F0D8` greenish backlight background with `#0F380F` / `#1A2B1A` crisp pixel-grid foreground and retro piezo-style Web Audio sound effects), infused with a cartoonish, slightly sarcastic personality on splash screens, parchment leaderboards, and character animations.
* **Elevator Pitch:** After years of being helpless Snake food on old Nokia screens, it's finally time for payback. Outsmart the predator, throw upgraded poisonous bait, and get the Bug's revenge by forcing the snake to eat its own tail.

---

## 2. Core Gameplay Loop
0. **First-Time Story & Help Briefing (`STATE_HELP`):** On a player's very first visit, an opaque Nokia LCD briefing screen introduces the Bug's revenge story, core rules, and device-tailored controls before starting. Players can reopen this screen anytime via the **`?`** button in the top bar.
1. **Ready Countdown (`3–2–1–GO!`):** Every run (stage start, restart, life-loss retry, and **resuming from Pause**) begins with a **`3`-second (`3000 ms`)** ready countdown on the arena (`3 → 2 → 1 → GO!`), freezing movement while letting players read positions before Bug/Snake action and soundtrack resume.
2. **Evade, Lure & Scavenge:** Control the Bug across a grid arena while the Snake hunts you. Collect spawning **Ammo Pickups** (crumbs/nectar) and deliberately skirt the edge of the Snake's **Lure Radius** to build up proximity score.
3. **Throw Bait & Break Target Lock:** Once the Snake's head enters the Bug's **Lure Radius**, trigger **Throw Bait** (consumes 1 ammo) to launch a high-priority food item forward along the Bug's movement direction by **Throw Power** cells (bouncing off walls, closed arena borders, Shed Scales, or snake segments if obstructed). With **Multi-Bait** unlocked, up to `2` baits can be active simultaneously.
4. **Digestion, Dizzy Window & Trap:** Eating Bait lengthens the Snake, permanently increases its base speed, and triggers a **Digestion Slowdown + Dizzy Chance** scaled by the player's **Poison Potency** upgrade. Exploit the Snake's slowed, erratic turns to close a tight loop and force the Snake's head into colliding with its own body.
5. **Stage Clear & Between-Level Upgrade Shop:** Completing a stage (at any snake length via fatal self-bite) awards Lure Time points, Snake Length points, and a Level Completion Bonus, then opens the **Upgrade Shop** where the player spends accumulated points on permanent run upgrades before entering the next level (with full upgraded lives restored).

---

## 3. Game Objectives, Lives & Scoring System

### 3.1 Win, Retry & Lose Conditions
* **Primary Win Condition (Stage Clear):** Force the Snake's head to collide with any segment of its own body. *(There is no minimum target length or star-rating goal—longer snakes simply award proportionally higher Length Scores.)*
* **Life System, Retry & Stage Refill Rule:**
  * Players start a new run with **`1` Life** (`currentLives = 1`, `maxLives = 1`, `maxLivesCap = 3`).
  * Purchasing **Extra Life (`+1 ♥`)** in the Upgrade Shop increases `maxLives` (`1 → 2 → 3`) and refills `currentLives = maxLives`.
  * **New Stage Refill:** Whenever a **new stage** starts after clearing a stage, `currentLives` is restored back to `maxLives` according to the player's current upgrade status.
  * Colliding with the **Snake's head**, **any segment of the Snake's body**, or a **Shed Scale** costs `1` life:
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
* Triggered immediately after dismissing the **Stage Clear** score breakdown screen (which displays only Lure Time Bonus, Snake Length Bonus, and Level Clear Bonus—with no star/goal rating).
* Displays the player's available **Points Wallet (`walletPoints`)** and all **7 Upgrade Items**, ordered strictly from lowest to highest starting price, with enlarged pixel icons (`1.15rem` desktop / `0.95rem` mobile).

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

## 7. Controls, HUD, Help Screen & Splash Art (Desktop & Mobile)

### 7.1 Controls & Adaptive Layout
* **Desktop (`mode-desktop`):**
  * **Scaled Viewport:** Console scales up to **`1.5×`** standard size (`930 px` max width) with bottom on-screen controls removed.
  * **Gameplay:** `Arrow Keys` or `W / A / S / D` to steer (no 180° reverse); `Spacebar` or `Enter` to throw bait; `P` or `Escape` to pause/resume.
* **Mobile / Touch (`mode-mobile`):**
  * **Full-Height Layout:** Expanded `25 × 25` square LCD stage paired with **two rounded tactile `THROW` buttons** (left & right bottom corners, no directional arrows).
  * **Gameplay:** Swipe gestures (`>= 16 px` in any direction across all available screen space) to steer the Bug (supports continuous chained turns and rapid flicks); tap either rounded **`THROW`** button when armed to throw bait.
* **Upgrade Shop (Desktop & Mobile):**
  * **Desktop:** `Up / Down` or `W / S` to highlight items, `Left / Right / Tab` to toggle `[ BUY UPGRADE ]` vs `[ NEXT STAGE > ]`, `Space / Enter` to activate, plus full mouse click / double-click support.
  * **Mobile:** Direct tap on any upgrade row to select/purchase and tap `[ NEXT STAGE > ]` to proceed.

### 7.2 Top Utility Bar & Nokia LCD HUD
* **Top Utility Bar (Icon-Driven):**
  * **Palette Toggle Button (Icon):** Two overlapping miniature pixel monitor icons (`[▣][▢]`) previewing the two Nokia LCD color combinations (Classic Green `#9BBC0F` vs. Ice Mint `#C7F0D8`)—highlighting which theme will be activated when clicked.
  * **SFX Toggle Button (Icon):** Crisp pixel **speaker** icon (with sound waves when active, crossed/muted waves when off).
  * **BGM Toggle Button (Icon):** Crisp pixel **music note** (`♪` / eighth-note beam) icon (inverted/crossed when muted).
  * **Help Button (`?`):** Crisp pixel **`?`** button opening the Story & How-To-Play Help overlay (pausing active gameplay safely if opened mid-stage, and triggering the resume countdown on close).
  * **Pause Button (`PAUSE` / `RESUME`):** Kept explicitly as crisp pixel text (`PAUSE` during active play, `RESUME` while paused).
* **Arena Status Bar (Top of Canvas):**
  * **Left:** Current Level (`LVL 01`), Pixelated 3-Heart Life Counter (`1` filled + `2` empty hearts at run start, up to `3` filled hearts), and Cumulative Score (`00450`).
  * **Center:** Snake Length Counter (`LEN: 14`).
  * **Right:** Ammo Icons (`[●][●][○]` expanding dynamically up to 6 slots).
* **Bottom Status Strip (Goal Removed):**
  * Shows only AI state (`HUNTER`, `FRENZY!`, `DIZZY ?`), active Lure/Throw stats (`LURE R:3 · THW:2`), and border mode (`WRAP` vs. `CLOSED` on Level 10+). All `GOAL LEN` and star indicators are completely removed.

### 7.3 Opaque Pause Screen & Resume Countdown (`3–2–1–GO!`)
* **Zero-Transparency Pause Overlay:** When the player pauses (`PAUSE` button, `P`, or `Esc`), the game canvas is **100% replaced** by a solid, opaque LCD panel (`#9BBC0F` / `#C7F0D8` fill with `#0F380F` / `#1A2B1A` pixel framing)—completely hiding the grid, Bug, Snake, and pickups underneath so players cannot pause to plan moves.
* **Pause Display:** Shows a bold pixel **`PAUSED`** header, current run stats (`LVL`, `SCORE`, `SNAKE LEN`), and a `PRESS RESUME / P TO CONTINUE` prompt.
* **Mandatory Resume Countdown:** Unpausing transitions into the **`3–2–1–GO!`** countdown (`3000 ms`) over the restored arena before Bug/Snake movement and BGM resume.

### 7.4 First-Launch Lore & How-To-Play Help Overlay (`?`)
* **Trigger Behavior:** Automatically displayed as an opaque Nokia LCD modal/screen on the player's **very first launch** (persisted via `localStorage` key `reverse_snake_help_seen_v26`), and reopenable at any time via the top-bar **`?`** button.
* **Streamlined Content Structure (No Section Subheaders or Inline Rule Icons):**
  1. **Short Revenge Intro:** A punchy 2-line hook about the Bug finally getting payback after years of being eaten in classic Nokia *Snake*.
  2. **Clean Rules Bullets:** Plain, icon-free bullets explaining **Objective** (force a tail/body self-bite; longer snakes = huge bonus points), **Lure Zone** (stay inside the dotted ring to earn points and arm throws), **Bait & Poison** (collect `[+]` pickups and throw bait to trigger a Slow + Dizzy window), and **Bug Shop** (spend points between stages).
  3. **Adaptive Controls Block (Device-Specific):**
     * **Desktop Users:** Displays `ARROWS / WASD` to steer (no 180° U-turns), `SPACE / ENTER` to throw bait, and `P / ESC` to pause.
     * **Mobile / Touch Users:** Displays `SWIPE ANYWHERE` to steer (no 180° U-turns), `TAP THROW BUTTONS` (bottom corners) when armed to launch bait, and `TAP PAUSE` on the top bar.

### 7.5 Enlarged Splash Screens, Fancy Word-Art Title & Parchment Top-5 Leaderboard
Both splash screens are rendered in the crisp monochrome Nokia 3310 LCD palette (`#9BBC0F` / `#C7F0D8` background, `#0F380F` / `#1A2B1A` pixel art, zero anti-aliasing) with upgraded proportions and framing:
1. **Fancy Word-Art Title Banner:**
   * Replaces plain block lettering with custom **8-bit pixel word-art** for **`REVERSE SNAKE`**: arched/staggered retro arcade lettering with thick pixel drop-shadows, decorative snake-scale/fang flourishes, and a pixel banner ribbon.
2. **Enlarged Splash Illustrations (Title & Game Over):**
   * Scaled up (`~25–35%` larger sprite footprint) to fill the upper/middle canvas with richer pixel detail:
     * **Title Screen:** Larger front-view perspective of the panicked cartoon Bug sprinting forward while tossing bait over its shoulder, pursued by an imposing, oversized cobra-like Snake with flared hood and fangs.
     * **Game Over Screen:** Larger side-view profile of the smug, sleeping cobra-like Snake curled up with an unmistakable Bug-shaped belly bulge and a crisp **`*BURP!*`** pixel speech bubble beneath a bold **`GAME OVER`** header.
3. **Larger Parchment-Style Top-5 Leaderboard:**
   * Enlarged container width/height and stepped-up pixel font size (`1.15×–1.25×` larger) for easy readability on both desktop and mobile screens.
   * **Parchment Scroll Frame:** Drawn in pure 2-tone monochrome pixel art with rolled top/bottom scroll cylinders, curled parchment corners, subtle notched/aged edges, and a **`TOP 5 LEGENDS`** header etched into the top scroll bar.

### 7.6 Persistent Storage, Anti-Cheat Verification & Concurrent Write Locking
* **Cloud Static-Host Leaderboard & Edge Gatekeeper (Supabase):** Top-5 scores read from `public.leaderboard_entries` (`SELECT`), while writes flow through `leaderboard-guard` (`/start`, `/checkpoint`, `/submit`) with HMAC-signed session tickets, server wall-clock elapsed time floors, `25 × 25` arena physics validation, and `pg_advisory_xact_lock`.
* **Client Integrity & Build Hardening:** Closure-isolated `RunIntegrityTracker` (`src/core/integrity.js`) mirrors ticks independently of mutable state, disqualifying DevTools edits and debug sessions.
* **Local Node Fallback & Offline Cache:** `GET`/`POST /api/leaderboard` with `.lock` + atomic `rename`, falling back to `localStorage` offline.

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
* **Big-Snake Rebalancing Pass:** Tune growth-per-bait scaling, speed acceleration curve, Shed Scale thresholds, and arena breathing room so players can more consistently build epic, screen-filling snakes (`40–80+` segments) without premature soft-locks.
* **Bonus Stage ("Tactical Baiter" — Option 2):** Periodically between levels, play a puzzle-style bonus stage where the Bug is stationary and the player taps/clicks grid tiles to place a limited queue of baits, steering a fast-moving Snake into its own tail within a move limit.
* **Shareable "Snake Length" Replay Snapshot:** Displays the final grid state showing the massive coiled snake at the moment of defeat.
