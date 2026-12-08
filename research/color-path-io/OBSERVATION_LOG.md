# Observation Log — Chronological Field Notes & Video Timestamps

Every timestamp below maps directly to the finalized `.webm` recordings in `research/color-path-io/videos/` and corresponding JSONL logs in `research/color-path-io/playwright/logs/`.

---

## Session 1 — `videos/01_ftue_desktop.webm` (`06:25`, Desktop `1920×1080`)
- **`00:19`**: Jumpcade landing page loaded (`"Color Path IO"`, `"Click to Play Instantly"` button at `(958, 644)`).
- **`00:21–00:30`**: Unity WebGL loader progress bar → `"MADE WITH Unity"` splash → Main Menu appears in `~10.9 s`.
- **`01:23–01:25`**: Observed 5 colored 3D humanoid figures looping a run-and-cheer dance around the `"COLOR PATH.IO"` logo on `#FFEAA6` cream background (`02-main-menu/01`–`03`).
- **`02:03.6`**: Clicked green `START` button (`rx:0.5, ry:0.715`) → instant cut into arena (`<350 ms`). `YOU` spawns inside circular yellow 3D disk and immediately auto-runs North (`03-game-start/01`–`02`).
- **`02:06–02:54`**: GameMonetize pre-roll video ad (`OneChat`) plays automatically mid-run and finishes naturally.
- **`02:56`**: Gameplay resumes live (`01-loading/04_ad_check_full.png`): `YOU` pinned safely against North arena polygonal vertex; `ROBBY` already shows `5: KILLED!`.
- **`03:37–03:42`**: Control discovery sequence (`04-player-movement/01`–`06`): `ArrowRight` turns East; `KeyS` curves smoothly South; mouse hover ignored; mouse drag turns character.
- **`04:29–04:31`**: Steered West directly into `CHARLES`'s huge cyan extruded polygon (`05-trail-system/02`–`03`) — yellow trail vanished underneath cyan slab.
- **`05:29.1`**: `CHARLES` (`2: KILLED!`) and `JENNY` (`3: KILLED!`) eliminated — cyan territory instantly vanished back to bare cream floor beneath `YOU`, revealing `YOU`'s active yellow trail again (`08-enemies/01_match1_explore_01.png`).
- **`05:29.7`**: Holding `KeyS + KeyA` turned `YOU` back into own yellow trail → instant `YOU LOSE / GAME OVER` (`10-game-over/01_game_over_lose_screen.png`).
- **`06:21.7`**: Clicked red `RETRY` button (`rx:0.5, ry:0.68`) → arena reset within `600 ms` to all 5 contestants on fresh circular bases (`10-game-over/02_after_retry_600ms.png`).

## Session 2 — `videos/02_controls_movement.webm` (`11:50`, Desktop `1920×1080`)
- **`04:20–05:40`**: Observed post-retry `Ads by Google` interstitial; after ad dismissed, Unity WebGL stayed frozen/paused at the circular yellow base until receiving a canvas click (`06:32`).
- **`06:33.0`**: Static single click at `(0.15, 0.50)` unpaused Unity but did not steer West (`s2_07_after_single_click.png`).
- **`06:33.5–06:36.0`**: 3-segment continuous mouse drag (`s2_08` → `s2_10`) produced smooth 360° free-angle arcs matching active drag displacement (`~168°` → `~18°` → `~42°`), and releasing mouse retained `~42°` straight diagonal (`s2_11`).
- **`08:29`**: Oblique collision with NE boundary wall deflected `YOU` sharply along perimeter without death (`s2_12_before_iso.png`).

## Session 3 — `videos/03_territory_capture.webm` (`00:57`, Desktop `1920×1080`)
- **`00:20.6`**: Clicked `START`; waited out pre-roll ad cleanly (`00:50.0` live).
- **`00:50.1–00:55.1`**: Executed clean clockwise return loop (`East 500ms → South 4.5s → West`).
- **`00:55.81` (`04_loop1_close_f03.png`)**: `YOU` ~10 px outside yellow circular base; rank `3: YOU`, active trail `1,520` sampled px.
- **`00:56.03` (`04_loop1_close_f04.png`)**: **Exact capture moment (`+220 ms`)** — entire enclosed loop snapped instantaneously into a unified 3D yellow polygon (`2,234 → 7,301` px), trail cleared (`0`), zero VFX/animation, rank jumped **`3: YOU → 1: YOU`**.

## Session 3B — `videos/03b_territory_diagonal_steal.webm` (`01:34`, Desktop `1920×1080`)
- **`00:30.9–00:32.4`**: Held `KeyD` (`450 ms`) then held `KeyD + KeyS` simultaneously (`900 ms`) — confirmed smooth curve into razor-straight **45° SE diagonal** (`04-player-movement/07`–`09`).

## Session 4 — `videos/04_combat_opponents.webm` (`02:01`, Desktop `1920×1080`)
- **`00:42.4–00:44.2`**: **Match 4A (Self-Trail Proof)** — curved East → South → West directly into own yellow trail in clear arena space → instant `GAME OVER` (`07-combat/01`–`04`).
- **`01:18`**: Clean 180° C-turn ribbon captured (`05-trail-system/04_smooth_180_uturn_ribbon.png`, `214.5 px` diameter).
- **`01:59.4–02:00.2`**: **Match 4B (`PAUL` Clash)** — `YOU` and `PAUL` overlapped body-to-body (`01:59.6`, `07-combat/06`) with **neither dying**; `YOU` then curved onto `PAUL`'s active purple trail (`02:00.0`, `07-combat/07`) and **`YOU` died at `02:00.2` while `4: PAUL` survived** (`07-combat/08`).

## Session 4B — `videos/04b_combat_trail_rule_test.webm` (`02:35`, Desktop `1920×1080`)
- **`00:53.0–00:54.1`**: Ran straight North across center of `ROBBY`'s circular red base unharmed (`07-combat/testA_red_cross_f02`–`f06`), confirming safe enemy-territory traversal and translucent ground-level trails.
- **`00:56.5–00:58.0`**: While `YOU` held at North boundary, `ROBBY`'s red arrow converged directly into our vertical yellow trail → **`5: KILLED!`**, red arrow vanished, `YOU` survived intact (`07-combat/11`–`12`).

## Session 5 — `videos/05_progression_victory.webm` (`03:08`, Desktop `1920×1080`)
- **`00:26.0–00:26.8`**: Observed `ROBBY`'s red trail making sharp angular polygonal bot waypoint corners (`08-enemies/03`, `12-visual-details/05`).
- **`00:27.4–00:27.8`**: **Definitive Perpendicular Enemy-Trail Proof** — `YOU` ran straight East cleanly into `ROBBY`'s red trail (`07-combat/09`) → **`YOU` died instantly while `5: ROBBY` survived** (`07-combat/10`).
- **`01:54.0–02:01.0`**: **Wraparound Territory-Wipe Bug** — `YOU` encircled starting yellow disk >180° clockwise and re-entered its West edge (`12-visual-details/03`); upon closure, `YOU`'s entire yellow territory and trail vanished permanently while `4: YOU` stayed alive running trail-less (`12-visual-details/04`).

## Session 5B — `videos/05b_victory_and_enemy_steal.webm` (`01:56`, Desktop `1920×1080`)
- **`00:46.9`**: Caught red off-screen arrow rendering directly over leaderboard row `2: JENNY` (`09-ui-hud/03_s5b_3opponents_left.png`).
- **`01:56.0`**: Observed two dead bots (`3: KILLED!`, `4: KILLED!`) remaining ranked above living `5: YOU` (`09-ui-hud/04_s5b_final_hud.png`).

## Session 6 — `videos/06_mobile_portrait.webm` (`00:33`, Mobile Portrait `390×844`)
- **`00:04.1`**: Unity canvas pillarboxed inside Jumpcade's 16:9 mobile embed to `117×201 px` (`0.583` portrait).
- **`00:10.0`**: Touch tap on `START` launched match immediately (`11-mobile/portrait_02`–`03`).
- **`00:29.0–00:32.2`**: Real CDP touch swipe West (`touchStart → touchMove → touchEnd`) steered `YOU` cleanly West across the arena (`11-mobile/portrait_04` → `portrait_07`).

## Session 7 — `videos/07_mobile_landscape.webm` (`01:18`, Mobile Landscape `844×390`)
- **`00:04.1–00:14.3`**: Unity canvas forced portrait (`261×448 px`, `y = -29`) and was cropped vertically by Jumpcade's top header and sticky bottom nav bar, hiding the entire leaderboard and N/S arrows (`11-mobile/landscape_02`–`03`).

## Session 8 — `videos/08_enemy_steal_and_victory.webm` (`01:38`, Desktop `1920×1080`)
- **`00:59.1–01:03.4`**: Completed multi-stage capture into a huge unified L-shaped yellow territory (`12,989` sampled px, `1: YOU`, `06-territory-capture/06`–`08`).
- **`01:09.3–01:10.7`**: Entered `1: ROBBY`'s expanded red polygonal territory cleanly (`12-visual-details/01`, `06-territory-capture/09`).
- **`01:12.4`**: `ROBBY` died on our yellow trail while `#1` and remained pinned at **`1: KILLED!`** above living `2: YOU` (`09-ui-hud/05_s8_2opponents_left.png`), later overtaken and pushed down to `4: KILLED!` by `01:25.7` (`12-visual-details/02`).
