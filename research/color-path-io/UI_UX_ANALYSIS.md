# UI / UX Analysis — Color Path.io

## 1. HUD Layout & Visual Hierarchy (`Confirmed`, High Confidence)

Color Path.io uses an ultra-minimalist HUD containing only **three** on-screen UI elements during active play ([03-game-start/02_match_start_1200ms.png](screenshots/03-game-start/02_match_start_1200ms.png)):

| HUD Element | Screen Position (`498×855` canvas) | Visual Style | Functional Role |
| :--- | :--- | :--- | :--- |
| **1. Top-Right Leaderboard** | `x: 318..497` (`36.1%` width), `y: 0..163` (`19.1%` height), flush to top-right corner | 5 stacked semi-transparent dark grey bars (`~30 px` high, `3 px` gap); bold white outlined rank digits `1:`–`5:` + bold comic-style player names colored by team with dark outline | Displays live area ranking and elimination state (`KILLED!`) |
| **2. Off-Screen Opponent Arrows** | Floating around screen perimeter (~`15–30 px` inset from edges) | Flat solid-color chevron/dart triangles (`~280 px²` area each) in Red (`#FF0000`), Green (`#38FA27`), Cyan (`#27D7FA`), Purple (`#A727FA`) | Real-time directional radar pointing toward each living opponent's world position; disappears when opponent is on screen or `KILLED!` |
| **3. Floating Character Nameplates** | Centered `~40 px` above each character's head (`40×15 px` for `"YOU"`) | Bold comic/bubbly uppercase font matching character color with crisp dark stroke | Identifies `YOU` and nearby enemies (`PAUL` visible in [08-enemies/01_enemy_purple_r2.png](screenshots/08-enemies/01_enemy_purple_r2.png)) |

### Elements Explicitly Absent (`Confirmed`, High Confidence)
- **No territory percentage (`%`) or numeric score display**
- **No minimap** (compensated only by perimeter directional arrows)
- **No kill counter / elimination toast**
- **No match timer**
- **No pause / audio mute / settings button**
- **No virtual joystick visual indicator**

## 2. Typography, Buttons & Icons

- **Typography**: Single playful, chunky cartoon display font (all-caps rounded sans with hand-drawn bounce) used uniformly across the title logo, buttons (`START`, `RETRY`), leaderboard names, character nameplates, and `YOU LOSE / GAME OVER`. Strong dark/white outlines keep text legible against most backgrounds — except when scaled down on non-fullscreen mobile portrait.
- **Buttons**: Shared glossy 2-tone pill prefab (`178×65 px`, `35.7%` canvas width × `7.6%` height) with thick white outer border, subtle top white sheen, darker bottom rim bevel, and centered white outlined label:
  - Main Menu: Bright green **`START`** at `(rx: 0.50, ry: 0.715)` ([02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png)).
  - Game Over: Bright red **`RETRY`** at `(rx: 0.50, ry: 0.680)` ([10-game-over/01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png)).
- **Game Over Icon**: Flat vector-style dark-outlined red angry face (`😠`) centered on screen that smoothly scales up and down (pulsing animation visible across Session 1 & 4 captures).

## 3. Screen Transitions & UX Flow

1. **Menu → Match**: Instant cut with zero fade/wipe (`<350 ms`, [02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png) → [03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png)).
2. **Match → Game Over**: Instant dark dimming overlay + angry emoji + `RETRY` button appear first ([07-combat/04_self_trail_hit_f02.png](screenshots/07-combat/04_self_trail_hit_f02.png)); then `"YOU LOSE / GAME OVER"` slides/drops down from the top edge over `~300 ms` ([10-game-over/03_s8_defeat.png](screenshots/10-game-over/03_s8_defeat.png) → [01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png)).
3. **Game Over → Retry**: Clicking `RETRY` immediately resets the arena to spawn (`<600 ms`, [10-game-over/02_after_retry_600ms.png](screenshots/10-game-over/02_after_retry_600ms.png)), though GameMonetize frequently interrupts ~1–2s later with an interstitial ad.

## 4. Documented UI / UX Flaws (Confirmed Empirical Evidence)

| Flaw | Description | Evidence |
| :--- | :--- | :--- |
| **1. Game Over Title Overlaps Leaderboard** | `"YOU LOSE / GAME OVER"` renders directly on top of the unhidden top-right leaderboard rows, creating messy text collision. | [10-game-over/01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png) |
| **2. Off-Screen Arrows Overlap Leaderboard** | The red/cyan perimeter arrows draw directly **over** leaderboard names (`2: PAUL`, `2: JENNY`), obscuring text. | [09-ui-hud/03_s5b_3opponents_left.png](screenshots/09-ui-hud/03_s5b_3opponents_left.png) |
| **3. Dead Players Rank Above Living Players** | Eliminated bots (`KILLED!`) stay sorted by their pre-death territory area, producing confusing states like `1: KILLED!` above `2: YOU`, or `3: KILLED!` & `4: KILLED!` above living `5: YOU`. | [09-ui-hud/05_s8_2opponents_left.png](screenshots/09-ui-hud/05_s8_2opponents_left.png), [04_s5b_final_hud.png](screenshots/09-ui-hud/04_s5b_final_hud.png) |
| **4. Zero Numeric Progress Feedback** | Without territory `%`, players cannot gauge how close they are to overtaking `#1` or winning the match. | [06-territory-capture/05_loop1_captured_expanded.png](screenshots/06-territory-capture/05_loop1_captured_expanded.png) |
| **5. No Return-to-Menu or Mute Control** | Once in a match or on Game Over, there is no Home button and no audio toggle. | [10-game-over/01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png) |
| **6. Pre-Roll Ad Fires *During* Active Gameplay** | Ad triggers 2–6s *after* pressing `START`/`RETRY` rather than before match launch, breaking player momentum and sometimes leaving Unity unfocused afterward. | `videos/01_ftue_desktop.webm` (`02:06`), `videos/02_controls_movement.webm` (`04:20`) |

## 5. Multi-Viewport & Mobile Usability Evaluation (`Confirmed`, High Confidence)

| Viewport | Observed Canvas Size & Aspect | Usability Verdict | Evidence |
| :--- | :---: | :--- | :--- |
| **Desktop (`1920×1080`)** | `498.75 × 855 px` (`0.5833` / `7:12` portrait pillarboxed inside `1520×855` iframe) | **Good** (crisp UI, full HUD visible; wide black sidebars waste ~67% of iframe width). Requires DPR=1 alignment on Windows to avoid Unity pointer offset bugs. | [01-loading/04_ad_check_full.png](screenshots/01-loading/04_ad_check_full.png) |
| **Mobile Portrait (`390×844`)** | `117.25 × 201 px` (`0.583` portrait) inside Jumpcade's embedded 16:9 box (non-fullscreen) | **Poor embedded / Good intended**: Touch tap & touch swipe steering work responsively, **but** the 16:9 embed + portrait pillarbox double-shrinks the game to a blurry `117×201 px` postage stamp unless the player taps `"Play fullscreen"`. | [11-mobile/portrait_02_main_menu_viewport.png](screenshots/11-mobile/portrait_02_main_menu_viewport.png), [portrait_07_after_touch_swipe_west.png](screenshots/11-mobile/portrait_07_after_touch_swipe_west.png) |
| **Mobile Landscape (`844×390`)** | `261.3 × 448 px` (`0.583` portrait) clipped at `y = -29` by Jumpcade's header + bottom nav bar | **Broken / Unplayable embedded**: Entire top-right leaderboard, top red arrow, and bottom purple arrow are cropped completely off-screen, and the bottom nav Search icon covers the lower arena. | [11-mobile/landscape_02_main_menu_viewport.png](screenshots/11-mobile/landscape_02_main_menu_viewport.png), [landscape_03_match_start_touch.png](screenshots/11-mobile/landscape_03_match_start_touch.png) |

**Intended Orientation Conclusion**: Color Path.io is unambiguously designed as a **Portrait-only mobile game (`~7:12` / `9:16`)** wrapped unmodified in a web iframe (`Confirmed`, `High`).
