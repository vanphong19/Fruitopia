# Gameplay Analysis — Color Path.io

## 1. Core Gameplay Loop

Color Path.io is a fast-paced, portrait-oriented, 5-contestant casual territory-capture arena game built in Unity WebGL. Its moment-to-moment loop consists of five recurring phases:

```
[Spawn on Circular Home Base]
        │
        ▼ (Automatic forward movement starts immediately)
[Exit Owned Territory → Emit Active Translucent Trail]
        │
        ├──► [Steer Around Open Arena / Enemy Bases]
        │       ├── Risk: Running into ANY active trail (own or enemy) = Instant Defeat
        │       └── Opportunity: Lay trail across an opponent's path so they crash into it
        │
        ▼ (Re-enter Owned Territory)
[Instant Territory Expansion → Enclosed Loop Fills as 3D Extruded Polygon]
        │
        ▼
[Leaderboard Rank Updates → Repeat Until Defeated or Match Won]
```

- **Status**: `Confirmed` | **Confidence**: `High`
- **Evidence**: [03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png), [06-territory-capture/04_loop1_close_f03.png](screenshots/06-territory-capture/04_loop1_close_f03.png), [06-territory-capture/04_loop1_close_f04.png](screenshots/06-territory-capture/04_loop1_close_f04.png), `videos/03_territory_capture.webm` (`00:50–00:56`).

## 2. First-Time User Experience (FTUE)

| Stage | Observed Behavior | Evidence | Status / Confidence |
| :--- | :--- | :--- | :--- |
| **1. Portal Wrapper** | Jumpcade displays a 16:9 dark preview card (`1520×855` on `1920×1080`) with a centered purple `"Click to Play Instantly"` button. | [01-loading/01_jumpcade_landing.png](screenshots/01-loading/01_jumpcade_landing.png) | `Confirmed` (`High`) |
| **2. Engine Load** | Clicking Play embeds a GameMonetize Unity WebGL iframe (`7:12` portrait canvas centered in black pillarboxes). Shows Unity cube + white progress bar (`~4–6s`), then `"MADE WITH Unity"` splash (`~2–3s`). | [01-loading/02_unity_loading_bar.png](screenshots/01-loading/02_unity_loading_bar.png), [01-loading/03_unity_splash.png](screenshots/01-loading/03_unity_splash.png) | `Confirmed` (`High`) |
| **3. Main Menu** | Warm cream canvas (`#FFEAA6`) with 5 animated 3D colored humanoid figures running/cheering in a circle around the `"COLOR PATH.IO"` logo and a single green `"START"` button. Zero secondary buttons (no skins, settings, name entry, or mode selector). | [02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png), [02-main-menu/03_main_menu_cheer_animation.png](screenshots/02-main-menu/03_main_menu_cheer_animation.png) | `Confirmed` (`High`) |
| **4. Match Launch** | Clicking `START` immediately loads the arena with zero countdown and zero tutorial overlay. `YOU` spawns inside a yellow circular base and immediately auto-runs North. | [03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png), [03-game-start/02_match_start_1200ms.png](screenshots/03-game-start/02_match_start_1200ms.png) | `Confirmed` (`High`) |
| **5. Pre-Roll Ad Friction** | ~2–6 seconds **after** match start, GameMonetize triggers a video/display ad (`15–30s`), interrupting the player's very first run out of spawn. Gameplay pauses during the ad (and sometimes requires a tap/click to refocus after the ad closes). | `videos/01_ftue_desktop.webm` (`02:06–02:56`), `videos/02_controls_movement.webm` (`04:20–05:40`) | `Confirmed` (`High`) |

### FTUE Critique
- **Strength**: Zero-friction single-tap entry (`START` → immediate movement in `<0.4s`), instantly readable visual language (colored character, colored circular disk, matching ribbon trail, 4 colored directional arrows).
- **Weakness**: No brief gesture/key onboarding hint (a player who expects mouse-hover steering or Paper.io trail-cutting has zero visual explanation) and jarring mid-run pre-roll ad interruption right after clicking `START`.

## 3. Spatial Structure & Pacing

- **Contestant Count**: Always **5 total** (`YOU` + 4 named opponents: `ROBBY`, `JENNY`, `CHARLES`, `PAUL`) (`Confirmed`, `High`).
- **Spawn Geometry**: `YOU` spawns near the arena center on a circular yellow disk; the 4 opponents spawn around `YOU` in cardinal quadrants — `ROBBY` (Red) directly North, `JENNY` (Green) West, `CHARLES` (Cyan) East, and `PAUL` (Purple) South ([03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png), [07-combat/testA_red_cross_f02.png](screenshots/07-combat/testA_red_cross_f02.png)) (`Confirmed`, `High`).
- **Match Tempo**:
  - **0–10s (Opening Sprint)**: All 5 characters immediately sprint out of their circular bases. Early rankings fluctuate within 1–2 seconds as bots close their first loops ([03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png) → `02_match_start_1200ms.png`).
  - **10–40s (Mid-Match Attrition)**: Opponents rapidly expand large polygonal territories and frequently eliminate each other (commonly 1–3 bots die within the first 30–50 seconds; see [08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png), [09-ui-hud/04_s5b_final_hud.png](screenshots/09-ui-hud/04_s5b_final_hud.png)).
  - **40s+ (Endgame)**: Remaining survivors roam a mostly open arena because dead players' territories vanish completely upon elimination. No shrinking zone or match timer was ever observed across matches lasting up to ~2 minutes (`Confirmed` no visible timer; `Unknown` whether a hidden timer exists).

## 4. Risk–Reward Dynamics

1. **Loop Size vs. Trail Exposure**: Larger loops capture huge chunks of territory in one burst (jumping from `#3` to `#1` in a single closure, [06-territory-capture/04_loop1_close_f03.png](screenshots/06-territory-capture/04_loop1_close_f03.png) → `f04.png`), **and** because active trails act as lethal barriers to opponents, long trails also double as offensive tripwires!
2. **Turning Constraint Risk**: Because turning radius is relatively wide (`~107 px` screen vertical radius, `~0.95s` for a 180° turn), making a tight turn back toward your own trail easily causes accidental self-collision ([07-combat/04_self_trail_hit_f01.png](screenshots/07-combat/04_self_trail_hit_f01.png) → `f02.png`).
3. **Hidden-Trail Risk on Enemy Territory**: When crossing over an enemy's raised 3D territory polygon, your own active trail is visually hidden underneath their slab ([05-trail-system/03_continuing_west.png](screenshots/05-trail-system/03_continuing_west.png), [06-territory-capture/09_on_enemy_territory_before_steal.png](screenshots/06-territory-capture/09_on_enemy_territory_before_steal.png)), creating blind-navigation risk where you cannot see where your own trail lies until you exit their territory.
4. **Wraparound Stability Risk (Reference Bug)**: Attempting to encircle your entire starting base in a single >180° loop can trigger a territory-wipe bug ([12-visual-details/03_before_wraparound_territory_bug.png](screenshots/12-visual-details/03_before_wraparound_territory_bug.png) → `04_after_wraparound_territory_wipe_bug.png`).

## 5. Match Progression, Defeat & Restart Flow

- **Defeat Flow**: Instant freeze of the game world → dark translucent overlay dims the viewport → red angry-face icon pulses in center + glossy red `RETRY` button appears → blue bubbly `"YOU LOSE / GAME OVER"` text drops down from the top edge (`~0.3s` drop-in animation, visible mid-drop in [10-game-over/03_s8_defeat.png](screenshots/10-game-over/03_s8_defeat.png) and settled in [10-game-over/01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png)).
- **Rewards / Meta-Progression**: None observed. No coins, XP, stars, skins, unlocks, or persistent high-score display exist anywhere in the game (`Confirmed`, `High`).
- **Restart Flow**: Clicking `RETRY` immediately resets the arena to all 5 contestants on fresh circular starting disks ([10-game-over/02_after_retry_600ms.png](screenshots/10-game-over/02_after_retry_600ms.png)), typically followed ~1–2s later by a GameMonetize interstitial ad on subsequent retries (`Confirmed`, `High`).
