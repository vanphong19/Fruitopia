# Visual Design Analysis — Color Path.io

## 1. Visual Direction & Overall Color Palette

Color Path.io adopts an ultra-clean, hyper-casual toy-like 3D look characterized by high-saturation primary/candy character colors set against a bright, untextured warm-cream arena floor and a vibrant turquoise outer void.

### Measured Palette Swatches (`Confirmed`, Exact Sampled Median RGB/Hex)

| Element | Swatch Hex | RGB | Visual Role / Contrast Notes | Evidence |
| :--- | :---: | :---: | :--- | :--- |
| **Main Menu Background** | `#FFEAA6` | `(255, 234, 166)` | Warm pastel butter-yellow backdrop | [02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png) |
| **Arena Bare Floor** | `#FFFFEF` | `(255, 255, 239)` | Bright ivory/cream flat plane; **no grid, no texture** | [03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png) |
| **Outer Void / Water** | `#4BDBE7` | `(75, 219, 231)` | Flat turquoise void surrounding the island (contrast hazard with Cyan!) | [04-player-movement/01_before_control_test.png](screenshots/04-player-movement/01_before_control_test.png) |
| **YOU (Yellow) Territory Top / Wall / Trail** | `#F7C33E` / `#B18F36` / `#FECF63` | `(247,195,62)` / `(177,143,54)` / `(254,207,99)` | Golden yellow top; ~72% brightness side wall; ~72% opacity trail | [03-game-start/02_match_start_1200ms.png](screenshots/03-game-start/02_match_start_1200ms.png) |
| **ROBBY (Red) Territory Top / Wall / Trail** | `#FA475E` / `#B93C4D` / `#FF787A` | `(250,71,94)` / `(185,60,77)` / `(255,120,122)` | Vivid coral-red; darker crimson side wall; salmon-pink trail | [07-combat/testA_red_cross_f04.png](screenshots/07-combat/testA_red_cross_f04.png) |
| **CHARLES (Cyan) Territory Top / Wall** | `#43E8FF` / `#39AECD` | `(67,232,255)` / `(57,174,205)` | Bright aqua — **dangerously close to `#4BDBE7` outer void**! | [05-trail-system/02_heading_west_to_base.png](screenshots/05-trail-system/02_heading_west_to_base.png) |
| **PAUL (Purple) Trail / Arrow** | `#CA77F5` / `#A727FA` | `(202,119,245)` / `(167,39,250)` | Vibrant violet/lavender | [08-enemies/01_enemy_purple_r2.png](screenshots/08-enemies/01_enemy_purple_r2.png) |
| **JENNY (Green) Arrow** | `#38FA27` | `(56, 250, 39)` | Neon lime-green | [03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png) |
| **START / RETRY Buttons** | `#70EC33` / `#EF161C` | `(112,236,51)` / `(239,22,28)` | Glossy pill buttons with thick white outer stroke | [02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png), [10-game-over/01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png) |
| **Leaderboard Bar BG** | `#999991` | `(153, 153, 145)` | Translucent dark grey (~40% black over `#FFFFEF` floor) | [03-game-start/02_match_start_1200ms.png](screenshots/03-game-start/02_match_start_1200ms.png) |

## 2. Characters (`Confirmed`, High Confidence)

- **Silhouette & Proportions**: Smooth, featureless, rounded hyper-casual 3D humanoid ("marshmallow/gumby stickman") with a large spherical head (~33% of total height), stubby rounded limbs without fingers/feet details, and zero facial features (no eyes, mouth, or accessories). Evidence: [02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png), [08-enemies/01_enemy_purple_r2.png](screenshots/08-enemies/01_enemy_purple_r2.png).
- **Scale Relative to Environment**:
  - Screen footprint during gameplay: **`~36 px wide × ~58 px tall`** (`7.2%` of canvas width, `6.8%` of canvas height).
  - Width is slightly narrower than the active trail (`~36 px` vs. `~46 px` trail width), ensuring the trail acts as a crisp visual cradle behind the runner.
  - Approximately `1/7.5` of the starting circular base diameter (`272 px`).
- **Orientation & Movement Animation**:
  - Character mesh rotates smoothly around the vertical Y-axis to face its instantaneous movement heading.
  - Plays a continuous energetic bipedal sprint cycle (alternating pumping arms and high-stepping knees) whenever moving — including while running in place against an arena wall ([04-player-movement/01_before_control_test.png](screenshots/04-player-movement/01_before_control_test.png)).
  - On the Main Menu, all 5 characters loop through a cute celebratory choreography (running in a circle → facing camera → jumping with arms raised → rhythmic bounce) ([02-main-menu/01_main_menu_clean.png](screenshots/02-main-menu/01_main_menu_clean.png) → `03_main_menu_cheer_animation.png`).
  - No squash-and-stretch deformation or turn-banking tilt was observed (`Confirmed`, `Medium`).
- **Material & Lighting**: Smooth diffuse/matte plastic shading (subtle directional light from upper-left/front-top creating gentle specular-free gradients on the spherical head and limbs, with soft darkened undersides).
- **Shadows**: **No cast ground shadows and no blob contact shadow** beneath the characters during gameplay or on the main menu (`Confirmed`, `High` — clearly visible in [03-game-start/02_match_start_1200ms.png](screenshots/03-game-start/02_match_start_1200ms.png) and [08-enemies/01_enemy_purple_r2.png](screenshots/08-enemies/01_enemy_purple_r2.png)). This slightly reduces visual grounding when crossing large empty regions.
- **Facial Visibility**: None — characters are faceless smooth spheres; heading readability relies purely on body limb pose and trailing ribbon direction. *(Key takeaway for Fruit.io: fruit models need clear forward-facing cues like cute eyes, leaf tilt, or directional arrows since round fruits like an orange have rotational symmetry!)*

## 3. Environment & Arena (`Confirmed`, High Confidence)

- **Map Shape**: Large flat **convex polygonal island** (approximating a circle/multi-sided polygon — distinct straight perimeter edges meeting at wide obtuse vertices observed at the North, Northeast, and West borders in [04-player-movement/01_before_control_test.png](screenshots/04-player-movement/01_before_control_test.png), [06_after_mouse_drag_downright.png](screenshots/04-player-movement/06_after_mouse_drag_downright.png), and [08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png)).
- **Ground Appearance**: Completely flat, solid untextured ivory-cream (`#FFFFEF`) — **zero grid lines, zero tile patterns, zero decorative props**. While clean, the total absence of floor texture means players lose motion-speed cues whenever running through bare arena space far from territory edges.
- **Boundary Style**: Sharp flat drop-off edge with a medium-grey (`#6A6D6C`) 3D extruded island skirt visible along vertical/angled sides ([08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png)), floating over an untextured solid turquoise void (`#4BDBE7`). No boundary fence, warning stripe, or water ripples.

## 4. Territory, Trails & Observed Rendering Flaws

- **3D Extrusion Aesthetic**: Owned territories appear as crisp flat-topped 3D slabs raised slightly above the `#FFFFEF` floor with a uniformly shaded ~28% darker vertical rim (`~18–22 px` tall vertically at screen center). This 2.5D tabletop-block feel is the single strongest aesthetic asset of Color Path.io ([03-game-start/03_fresh_spawn_exiting_circle.png](screenshots/03-game-start/03_fresh_spawn_exiting_circle.png)).
- **Visual Flaws Observed (Must Avoid in Fruit.io)**:
  1. **Severe Z-Fighting Striations on Extruded Rims**: Horizontal white/colored striped artifacts flash across nearly every curved and angled territory side wall ([03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png), [12-visual-details/01_red_territory_extrusion_zfighting.png](screenshots/12-visual-details/01_red_territory_extrusion_zfighting.png)).
  2. **Trail Occlusion Under Enemy Territories**: Trails render at ground level (`y=0`), causing the player's own trail to vanish behind/beneath raised enemy territories while traversing them ([05-trail-system/03_continuing_west.png](screenshots/05-trail-system/03_continuing_west.png), [07-combat/testA_red_cross_f05.png](screenshots/07-combat/testA_red_cross_f05.png)).
  3. **Void vs. Cyan Territory Color Clash**: Outer turquoise void (`#4BDBE7`) and `CHARLES`'s cyan territory (`#43E8FF`) are virtually identical in hue/brightness ([05-trail-system/01_turning_south_trail.png](screenshots/05-trail-system/01_turning_south_trail.png) vs. [02_heading_west_to_base.png](screenshots/05-trail-system/02_heading_west_to_base.png)), causing immediate player confusion until the extruded darker teal wall enters view.
  4. **Micro-Seams on Trail Segments**: Occasional 1-pixel horizontal white gaps appear between sequential straight trail segments ([06-territory-capture/04_loop1_close_f01.png](screenshots/06-territory-capture/04_loop1_close_f01.png)).
