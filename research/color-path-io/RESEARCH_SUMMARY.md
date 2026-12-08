# Research Summary — Color Path.io

## 1. Execution Totals

| Metric | Result |
| :--- | :--- |
| **Gameplay Sessions Completed** | **11** recorded sessions (spanning all 5 required research domains + dedicated follow-up verification runs + mobile portrait & landscape sessions) |
| **Curated Screenshots Captured** | **82** verified, non-duplicate PNG screenshots across all 12 required folders (`01-loading/` to `12-visual-details/`) |
| **Gameplay Videos Recorded** | **11** finalized `.webm` recordings (**2,027.7 seconds / 33.8 minutes** total recorded footage, 25 FPS) |
| **Viewports Tested** | Desktop `1920x1080` (DPR 1), Mobile Portrait `390x844` (`isMobile/hasTouch`), Mobile Landscape `844x390` (`isMobile/hasTouch`) |
| **Intended Orientation** | **Portrait-first (`7:12` / ~`9:15.4`, aspect ratio `0.5833`)** — Confirmed across all 3 viewports |

## 2. Headline Empirical Findings (Why Playing Actually Mattered)

### Finding A: Combat Uses **Lethal Barrier Trails** (Inverted from Standard Paper.io) — `Confirmed` (High Confidence)
Had we assumed Color Path.io cloned standard Paper.io rules without playing it, we would have documented the **exact opposite** combat rule:
- Running head-first into **your own trail** kills **you** (`07-combat/04_self_trail_hit_f01.png` → `f02.png`).
- Running head-first into an **enemy's trail** (`PAUL`'s purple trail and `ROBBY`'s red trail in separate isolated tests) kills **you**, while the enemy trail owner **survives** (`07-combat/07_stepping_on_paul_purple_trail.png` → `08_killed_by_paul_trail.png`; `07-combat/09_before_crossing_robby_red_trail.png` → `10_killed_by_robby_red_trail.png`).
- When an **enemy (`ROBBY`) runs into your yellow trail**, **the enemy dies (`KILLED!`) and you survive** (`07-combat/11_before_robby_hits_yellow_trail.png` → `12_after_robby_killed_by_yellow_trail.png`).
- **Character-to-character body overlap** does **not** kill either player (`07-combat/06_paul_body_overlap_no_kill.png`).
- Notice that even Jumpcade's mobile description reinforces this exact observation: *"Strategize by drawing paths around your opponents to trap them"* (`11-mobile/portrait_01_landing.png`).

### Finding B: Instant Extruded 3D Polygon Territory Capture — With Zero Juice & a Wraparound Wipe Bug — `Confirmed` (High Confidence)
- Starting territory is a **circular 3D extruded disk** (`272 × 216 px` on `498×855` canvas) with a darker vertical side wall (`03-game-start/01_match_start_350ms.png`).
- Returning to owned territory merges the enclosed loop **instantaneously in a single frame** into a unified 3D extruded polygon mesh (straight lines + smooth curved outer corners), with **no capture wave, no particles, no floating score text, and no camera punch** (`06-territory-capture/04_loop1_close_f03.png` → `04_loop1_close_f04.png`).
- **Severe Reference Bug Observed**: Closing a giant >180° wraparound loop back onto the starting circle caused the yellow territory and trail to **vanish completely** while leaving `YOU` alive as a trail-less ghost runner (`12-visual-details/03_before_wraparound_territory_bug.png` → `04_after_wraparound_territory_wipe_bug.png`).

### Finding C: Hybrid Control Scheme — Continuous Auto-Run + Smooth Turn Rate — `Confirmed` (High Confidence)
- Characters run forward continuously from frame 1 (cannot stop).
- **WASD & Arrow keys** steer smoothly in **8 directions** (confirmed 45° diagonal with `S+D` in `04-player-movement/09_kbd_diagonal_se_t2.png`).
- **Mouse drag** (click-and-hold) and **mobile touch swipe/drag** steer in **free 360° angles** (`04-player-movement/s2_08_mouse_drag_west.png` → `s2_11_after_drag_release.png`; `11-mobile/portrait_07_after_touch_swipe_west.png`).
- **Mouse hover** (without holding button) and **single static clicks** do **not** steer (`04-player-movement/04_after_mouse_hover.png`).
- Turning has a capped angular velocity (`~190°/s` estimated, U-turn radius `~107 px` screen vertical / `~135 px` world-plane equivalent) and **never** snaps 90° on a grid.

### Finding D: Perspective 3D Camera + Rigid Center Lock — `Confirmed` / `Estimated` (High Confidence)
- Trail width widens by **+17.4%** from screen center (`46 px` at `y=480`) to bottom (`54 px` at `y=760`), mathematically confirming a **perspective** (not orthographic) camera.
- Starting circle aspect ratio (`216 / 272 = 0.794`) gives an estimated camera pitch of **~52°–55° above horizontal** (`~35°–38°` off vertical).
- The player character stays rigidly locked near exact screen center `(rx ≈ 0.50, ry ≈ 0.49)` within `±5 px` regardless of heading.

### Finding E: Deterministic 5-Contestant Local AI Bots — `Inferred` (High Confidence)
- Every match starts instantly (`0 ms` matchmaking) with the exact same 5 contestants (`YOU` yellow, `ROBBY` red North, `JENNY` green West, `CHARLES` cyan East, `PAUL` purple South), identical spawn positions, sharp polygonal waypoint trail bends on opponents vs. smooth curved player turns (`12-visual-details/05_sharp_bot_trail_vs_smooth_player_trail.png`), and complete simulation freeze during local client ads.

### Finding F: Minimalist UI With Notable Polish Deficits — `Confirmed` (High Confidence)
- **No percentage readout, no numerical score, no kill counter, no match timer, no minimap, no tutorial, no skin selector, no settings menu.**
- Leaderboard ranks 1–5 by name only, and **retains eliminated players as `KILLED!` at their historical peak rank** — even showing `1: KILLED!` above living `2: YOU` (`09-ui-hud/05_s8_2opponents_left.png`).
- Off-screen directional arrows overlap the leaderboard text (`09-ui-hud/03_s5b_3opponents_left.png`), `"YOU LOSE / GAME OVER"` overlaps the leaderboard (`10-game-over/01_game_over_lose_screen.png`), and outer turquoise void (`#4BDBE7`) nearly matches `CHARLES`'s cyan territory (`#43E8FF`).
- On mobile portrait inside Jumpcade's 16:9 wrapper, the hardcoded portrait canvas shrinks to `117×201 px` non-fullscreen (`11-mobile/portrait_02_main_menu_viewport.png`); on mobile landscape (`844×390`), Jumpcade's header/footer crop off the entire leaderboard and vertical arrows (`11-mobile/landscape_03_match_start_touch.png`).

## 3. Unknown / Unverified Mechanics
Explicitly documented in [UNKNOWN_MECHANICS.md](UNKNOWN_MECHANICS.md):
1. **Victory screen & exact win condition** (whether victory triggers immediately upon all 4 opponents showing `KILLED!`, upon reaching 100% map coverage, or both).
2. **Partial enemy-territory overwrite behavior** (we entered enemy territory safely and confirmed enemy territory vanishes on elimination, but did not complete a closed loop cutting through a living enemy's territory before that enemy died).
3. **In-game audio & SFX cues** (automated Chromium run had no audio capture/inspection).
4. **Exact arena polygon vertex count & total world area** (polygonal convex island observed at North, NE, and West walls; full perimeter not circumnavigated).
5. **Exact leaderboard area calculation formula & tie-breaking**.

## 4. Top Strategic Recommendations for Fruit.io
Full blueprint in [FRUIT_IO_ADAPTATION.md](FRUIT_IO_ADAPTATION.md):
1. **Choose the right combat rule intentionally**: Decide explicitly between classic Paper.io (cutting enemy trails kills the enemy — far more intuitive for casual players!) vs. Color Path.io's Tron barrier rule (must be telegraphed visually with spikes/glow if chosen). **Recommended for Fruit.io: Classic Paper.io trail-cutting** for clearer causal satisfaction and higher casual retention.
2. **Decimate existing GLB models immediately**: Workspace inspection revealed `Orange.glb` has **736,022 triangles (24.2 MB)** and `Strawberry.glb` has **913,640 triangles (29.7 MB)** with zero skeletons — **must be decimated to ~2,000–3,500 triangles each** (~200–400 KB) with procedural bounce/roll/squash-and-stretch for smooth 60 FPS mobile play.
3. **Upgrade the game feel & territory reliability**: Add juice that Color Path.io completely lacks (capture pop/wave animation, fruit juice splash particles, `+X.X%` floating callout, clean grid/Clipper-backed territory that cannot suffer wraparound wipe bugs, crisp non-z-fighting extrusion, and distinct ground/void contrast).
4. **Fix all reference UX defects**: Show live territory `%`, push eliminated players below active players, prevent HUD/arrow overlap, support true responsive portrait-first mobile fullscreen with a floating thumb joystick, and add a concise 2-second visual drag hint on first spawn.
