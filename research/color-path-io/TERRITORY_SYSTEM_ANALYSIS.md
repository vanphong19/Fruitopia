# Territory System Analysis — Color Path.io

> **Methodological Note**: All structural conclusions below carefully distinguish **directly observable rendering characteristics** (`Confirmed`) from **inferred underlying algorithms** (`Inferred`). No source code or runtime memory was inspected.

## 1. Observable Geometry & Rendering Characteristics (`Confirmed`, High Confidence)

1. **Initial Base Shape**: Smooth multi-segment **circle** (not a square grid patch), extruded upward into a solid 3D disk with a flat top cap and darker vertical rim ([03-game-start/03_fresh_spawn_exiting_circle.png](screenshots/03-game-start/03_fresh_spawn_exiting_circle.png)).
2. **Expanded Territory Boundary Shape**: **Smooth polygon-based / hybrid straight-and-curved edges** — **definitely NOT a visible tile grid**!
   - Straight movement legs produce crisp, razor-straight polygon sides at arbitrary angles (including oblique diagonals; see `CHARLES`'s cyan territory in [05-trail-system/02_heading_west_to_base.png](screenshots/05-trail-system/02_heading_west_to_base.png) and `ROBBY`'s red polygon in [12-visual-details/01_red_territory_extrusion_zfighting.png](screenshots/12-visual-details/01_red_territory_extrusion_zfighting.png)).
   - Curved player turning arcs produce smoothly rounded outer territory corners that match the exact turning radius of the trail ([06-territory-capture/05_loop1_captured_expanded.png](screenshots/06-territory-capture/05_loop1_captured_expanded.png), [08_small_loop_after_capture.png](screenshots/06-territory-capture/08_small_loop_after_capture.png)).
   - Concave junctions where a captured loop meets the circular starting disk form crisp sharp interior vertices ([06-territory-capture/04_loop1_close_f04.png](screenshots/06-territory-capture/04_loop1_close_f04.png)).
3. **3D Extrusion & Z-Fighting**: Every territory renders as an elevated horizontal polygon cap plus a vertical side skirt (~`28%` darker than the top color). Grazing oblique/curved skirts exhibit characteristic horizontal striped **z-fighting** ([03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png), [12-visual-details/01_red_territory_extrusion_zfighting.png](screenshots/12-visual-details/01_red_territory_extrusion_zfighting.png)).

## 2. Trail System Characteristics (`Confirmed`, High Confidence)

- **Appearance**: Flat, unextruded, **semi-transparent** ribbon (`~72%` estimated alpha — darker enemy territory rims show cleanly through both `YOU`'s yellow trail and `ROBBY`'s red trail in [07-combat/testA_red_cross_f05.png](screenshots/07-combat/testA_red_cross_f05.png)).
- **Width**: Constant in world space — measures `~46 px` wide at screen center (`498×855` canvas), widening to `54 px` near the bottom edge due to perspective ([06-territory-capture/02_turning_east_trail.png](screenshots/06-territory-capture/02_turning_east_trail.png)).
- **Endpoints & Corners**:
  - Leading endpoint directly beneath the runner's feet terminates in a flat square cut perpendicular to travel direction ([04-player-movement/s2_11_after_drag_release.png](screenshots/04-player-movement/s2_11_after_drag_release.png)).
  - Trailing endpoint smoothly tucks under the vertical edge of the starting/home territory ([03-game-start/02_match_start_1200ms.png](screenshots/03-game-start/02_match_start_1200ms.png)).
  - Player corners are smoothly rounded continuous ribbons (`[05-trail-system/04_smooth_180_uturn_ribbon.png](screenshots/05-trail-system/04_smooth_180_uturn_ribbon.png)`), whereas **opponent bot trails display sharp polygonal mitered bends** ([12-visual-details/05_sharp_bot_trail_vs_smooth_player_trail.png](screenshots/12-visual-details/05_sharp_bot_trail_vs_smooth_player_trail.png)).
- **Layering / Depth Order**:
  - Bare floor (`y = 0`) < Active trails (just above floor) < Raised 3D territory polygons < Characters < Floating labels & HUD.
  - Because territories sit vertically above trails, a player's trail **visibly disappears beneath enemy territories** while remaining logically active — reappearing immediately if the enemy is eliminated ([05-trail-system/02_heading_west_to_base.png](screenshots/05-trail-system/02_heading_west_to_base.png) → `03_continuing_west.png` → [08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png)).
  - When two active trails intersect in bare space (`YOU` yellow vs. `PAUL` purple), one renders cleanly over the other without blending artifacts ([08-enemies/02_enemy_purple_r2.png](screenshots/08-enemies/02_enemy_purple_r2.png)).

## 3. Loop Closure & Capture Sequence (`Confirmed`, High Confidence)

Observed frame-by-frame in Session 3 (`videos/03_territory_capture.webm`, `00:55.38–00:56.12`) and Session 8 (`videos/08_enemy_steal_and_victory.webm`, `00:59–01:03`):

1. **Before Closure (`04_loop1_close_f03.png`, `t = 55.81s`)**: `YOU` is ~10 px outside the circular yellow base; yellow trail encloses a large open rectangle extending north; leaderboard shows `3: YOU`.
2. **Exact Closure (`04_loop1_close_f04.png`, `t = 56.03s`, `+220 ms`)**:
   - **Instantaneous fill**: Entire enclosed area converts in a single frame into a unified extruded 3D yellow polygon merged seamlessly with the starting circle (`sampled yellow territory jumps from 2,234 → 7,301 px`).
   - **Trail removal**: Active trail vanishes instantaneously (`1,520 → 0 px`).
   - **Capture Animation**: **None observed** — zero rising/popping scale tween, zero color wave sweep, zero particles, zero screen shake, zero score popup.
   - **Leaderboard Update**: Instantaneous in the same frame (`3: YOU` → `1: YOU`).
3. **Second Expansion (`08_small_loop_after_capture.png`, `t = 63.42s`)**: Completing a subsequent loop cleanly unions onto the already-expanded polygon into a massive unified L-shaped territory (`sampled yellow territory: 12,989 px`, `1: YOU`) with no internal seam lines between old and newly captured regions.

## 4. Inferred Internal Architecture & Observed Edge-Case Failure

- **Inferred Implementation (`Inferred`, Medium-High Confidence)**:
  - The combination of smooth curved arcs, sharp arbitrary-angle straight edges, crisp concave union junctions, extruded side skirts with grazing z-fighting, and zero visible grid aliasing strongly points to **2D vector polygon boolean union (e.g., Clipper-style polyline/polygon merging) followed by runtime 2D triangulation + vertical skirt mesh extrusion**.
- **Critical Observed Polygon-Wipe Bug (`Confirmed`, High Confidence)**:
  - In Session 5 (`videos/05_progression_victory.webm`, `01:54–02:01`), when `YOU` exited the North edge of the circular starting disk, circled >180° around the entire disk clockwise, and re-entered the **West** edge ([12-visual-details/03_before_wraparound_territory_bug.png](screenshots/12-visual-details/03_before_wraparound_territory_bug.png)), closing the loop **completely deleted `YOU`'s yellow territory mesh and stopped all future trail emission** while leaving `YOU` alive (`4: YOU`) wandering empty floor ([12-visual-details/04_after_wraparound_territory_wipe_bug.png](screenshots/12-visual-details/04_after_wraparound_territory_wipe_bug.png)).
  - **Root Cause Hypothesis (`Inferred`, Medium Confidence)**: A classic degenerate/inverted winding-order or hole-handling failure in a naive 2D polygon union/triangulator when a closed trail wraps around a large arc of the existing polygon (or creates an interior hole/self-touching vertex).
  - **Design Lesson for Fruit.io**: Never ship an untested custom polygon unionizer without fallback/stress-testing wraparound loops — or use a **high-resolution grid/signed-distance + smoothed marching-squares contour** (or battle-tested Clipper2 with strict winding validation) so territory can **never** collapse to zero!

## 5. Enemy Territory Interactions
- **Walking across enemy territory**: Confirmed safe (`05-trail-system/03_continuing_west.png`, [07-combat/testA_red_cross_f05.png](screenshots/07-combat/testA_red_cross_f05.png), [06-territory-capture/09_on_enemy_territory_before_steal.png](screenshots/06-territory-capture/09_on_enemy_territory_before_steal.png)).
- **Eliminated enemy territory**: Confirmed to vanish **100% instantaneously** upon elimination (observed directly when `CHARLES`'s cyan territory disappeared beneath `YOU` in [08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png) and when `ROBBY`'s red territory vanished in Session 8).
- **Partial enemy-territory steal while enemy survives**: `Unknown` — entered `ROBBY`'s red polygon in Session 8 (`09_on_enemy_territory_before_steal.png`), but `ROBBY` died `1.2s` later before we could close the loop back into yellow territory.
