# Controls Analysis — Color Path.io

## 1. Input Discovery Matrix

Every desktop and mobile input modality was empirically tested on the live Unity WebGL canvas using Playwright keyboard, mouse, and CDP touchscreen events (`Input.dispatchTouchEvent`).

| Input Method | Works? | Behavior Observed | Evidence | Status / Confidence |
| :--- | :---: | :--- | :--- | :--- |
| **Keyboard Arrow Keys** (`ArrowUp/Down/Left/Right`) | **YES** | Steers character smoothly toward cardinal (and diagonal if two held) heading. | [04-player-movement/01_before_control_test.png](screenshots/04-player-movement/01_before_control_test.png) → [02_after_arrow_right.png](screenshots/04-player-movement/02_after_arrow_right.png) | `Confirmed` (`High`) |
| **Keyboard WASD** (`KeyW/A/S/D`) | **YES** | Identical smooth directional steering to Arrow keys. | [04-player-movement/02_after_arrow_right.png](screenshots/04-player-movement/02_after_arrow_right.png) → [03_after_key_s.png](screenshots/04-player-movement/03_after_key_s.png) | `Confirmed` (`High`) |
| **Simultaneous Diagonal Keys** (`KeyS + KeyD`) | **YES** | Produces a razor-straight **45° diagonal** trajectory after a smooth turn arc (confirming 8-way keyboard vector input, not 4-way lock). | [04-player-movement/07_before_kbd_diagonal.png](screenshots/04-player-movement/07_before_kbd_diagonal.png) → [08_kbd_diagonal_se_t1.png](screenshots/04-player-movement/08_kbd_diagonal_se_t1.png) → [09_kbd_diagonal_se_t2.png](screenshots/04-player-movement/09_kbd_diagonal_se_t2.png) | `Confirmed` (`High`) |
| **Mouse Hover (No Button Held)** | **NO** | Moving cursor to `(0.20, 0.80)` without pressing the mouse button causes **zero** direction change; character continues straight South. | [04-player-movement/03_after_key_s.png](screenshots/04-player-movement/03_after_key_s.png) → [04_after_mouse_hover.png](screenshots/04-player-movement/04_after_mouse_hover.png) | `Confirmed` (`High`) |
| **Single Mouse Click (Tap)** | **NO** (Focus/UI only) | A brief static click on the left side of the canvas `(0.15, 0.50)` does **not** steer toward the click point (though clicking the canvas does focus/unpause Unity after an ad). | [04-player-movement/s2_07_after_single_click.png](screenshots/04-player-movement/s2_07_after_single_click.png) | `Confirmed` (`High`) |
| **Mouse Click-and-Drag** | **YES** | Holding left mouse button and dragging steers smoothly in **free 360° angles** matching the drag displacement vector; releasing preserves the final heading continuously. | [04-player-movement/s2_08_mouse_drag_west.png](screenshots/04-player-movement/s2_08_mouse_drag_west.png) → [s2_09_mouse_drag_nw.png](screenshots/04-player-movement/s2_09_mouse_drag_nw.png) → [s2_10_mouse_drag_north.png](screenshots/04-player-movement/s2_10_mouse_drag_north.png) → [s2_11_after_drag_release.png](screenshots/04-player-movement/s2_11_after_drag_release.png) | `Confirmed` (`High`) |
| **Mobile Touch Tap (UI)** | **YES** | `touchStart` / `touchEnd` activates Jumpcade Play button and Unity `START` button cleanly. | [11-mobile/portrait_02_main_menu_viewport.png](screenshots/11-mobile/portrait_02_main_menu_viewport.png) → [portrait_03_match_start_touch.png](screenshots/11-mobile/portrait_03_match_start_touch.png) | `Confirmed` (`High`) |
| **Mobile Touch Swipe / Drag** | **YES** | Real CDP `touchStart → touchMove → touchEnd` swipe West turned `YOU` cleanly West across the arena on the `390×844` mobile portrait viewport. | [11-mobile/portrait_04_gameplay_before_touch_swipe.png](screenshots/11-mobile/portrait_04_gameplay_before_touch_swipe.png) → [portrait_07_after_touch_swipe_west.png](screenshots/11-mobile/portrait_07_after_touch_swipe_west.png), `videos/06_mobile_portrait.webm` (`00:29–00:32`) | `Confirmed` (`High`) |

## 2. Deep Dive: Mouse-Drag & Touch Steering Model

Analysis of Session 2 (`videos/02_controls_movement.webm`, `06:33–06:36`) reveals **how** drag steering maps pointer motion to character heading:

1. **Before Drag (`s2_07`)**: Character heading `~68°` (ENE).
2. **Segment 1 (`(0.50, 0.60) → (0.18, 0.60)`, `dx = -0.32, dy = 0`)**: Character turned clockwise through East toward South-South-East (`~168°` captured mid-turn in `s2_08_mouse_drag_west.png`), heading toward West.
3. **Segment 2 (`(0.18, 0.60) → (0.22, 0.32)`, `dx = +0.04, dy = -0.28`, direction `~NNE`)**: Despite still being *left* of the original `mouse_down` anchor `(0.50, 0.60)` (which would point NW `315°` for a fixed-anchor joystick), the character executed a smooth counter-clockwise U-turn to **`~18°` NNE** (`s2_09_mouse_drag_nw.png`) — matching the **active drag displacement vector**!
4. **Segment 3 (`(0.22, 0.32) → (0.50, 0.25)`, `dx = +0.28, dy = -0.07`, direction `~ENE`)**: Despite pointing Due North (`0°`) relative to the original anchor, the character curved **clockwise** from `~18°` to **`~42°` NE** (`s2_10_mouse_drag_north.png`), again tracking the **updated drag vector**!
5. **Release (`s2_11`)**: Upon `mouse_up`, the character locked onto **`~42°` NE** and ran in a perfectly straight diagonal line until colliding with the arena boundary (`s2_12_before_iso.png`).

- **Conclusion**: Pointer/touch input operates as an **invisible floating / sliding-origin virtual joystick (or continuous swipe-direction controller)** with **no on-screen joystick graphic**. It accepts arbitrary `360°` angles and preserves the last heading on release (`Inferred` for exact origin-sliding math; `Confirmed` for free-angle directional drag + heading retention; **Confidence: High**).

## 3. Turning Mechanics, Speed & Responsiveness

- **Movement Mode**: Continuous constant-speed run (`~370–385 px/s` at center of `498×855` canvas; see [MEASUREMENTS.md](MEASUREMENTS.md)). No observable acceleration ramp or turn deceleration (`Estimated`, `Medium`).
- **Turning Radius & Angular Rate**:
  - Measured directly from the clean 180° U-turn in [05-trail-system/04_smooth_180_uturn_ribbon.png](screenshots/05-trail-system/04_smooth_180_uturn_ribbon.png): vertical centerline diameter = `214.5 px` → screen-vertical radius `≈ 107 px` → de-foreshortened world-plane turning radius `≈ 135 px` (~`3.0×` trail width, ~`0.50×` starting circle diameter) (`Estimated`, `High`).
  - Implied angular velocity: `ω ≈ 180°–200°/s` (`~0.45–0.50s` for a 90° turn; `~0.95s` for a 180° U-turn) (`Estimated`, `High`).
- **180° Reversal Danger**: Because keyboard/drag steering does **not** block opposite-direction inputs, pressing the opposite key (e.g., `S` while going `N` near a wall, or a tight U-turn) forces the character through an arc that can clip their own trail (`Confirmed`, [07-combat/04_self_trail_hit_f01.png](screenshots/07-combat/04_self_trail_hit_f01.png)).
- **Input Responsiveness & WebGL Focus Caveat**:
  - During active gameplay, keyboard and drag inputs begin rotating the character within `~50–100 ms` (`Confirmed`, `High`).
  - **Focus/Pause Edge Case**: After a GameMonetize interstitial ad closes, Unity WebGL occasionally remains paused/unfocused until the user clicks or taps the canvas once (`Confirmed` in Session 2, `videos/02_controls_movement.webm` `05:41–06:33`).
  - **DPI Scaling Bug on Desktop WebGL**: On Windows hosts with non-100% OS display scaling (e.g. `125%`), the GameMonetize iframe CSS and Unity canvas pointer coordinates desynchronize by `1.25×` unless DPR is `1.0`, causing button clicks on `START` to miss (`Confirmed` in initial Session 1 diagnostic run; resolved cleanly with `--force-device-scale-factor=1`).

## 4. Map Boundary Control Behavior

When colliding with the outer polygonal arena wall:
- **Direct Head-On Impact (North Vertex)**: Character remains alive, running in place against the boundary edge while retaining their active trail ([04-player-movement/01_before_control_test.png](screenshots/04-player-movement/01_before_control_test.png)) (`Confirmed`, `High`).
- **Oblique Impact (NE / West Walls)**: Character automatically deflects sharply along the polygonal edge, creating a crisp angular bend in the trail, and slides along the perimeter ([04-player-movement/s2_12_before_iso.png](screenshots/04-player-movement/s2_12_before_iso.png), [08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png)) (`Confirmed`, `High`).
- Steering cleanly away from the wall with an inward key (`KeyD` or `KeyS`) immediately detaches the character back into open space ([04-player-movement/02_after_arrow_right.png](screenshots/04-player-movement/02_after_arrow_right.png)).
