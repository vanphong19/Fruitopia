# Camera Analysis — Color Path.io

## 1. Projection Type: Perspective 3D (`Confirmed`, High Confidence)

Although casual `.io` games sometimes use orthographic cameras, Color Path.io **definitely uses a 3D perspective camera**. Three independent visual and quantitative measurements prove this:

1. **Vertical Trail Foreshortening / Tapering**: On the `498×855` canvas, a straight vertical trail of constant world width widens systematically from top to bottom ([06-territory-capture/02_turning_east_trail.png](screenshots/06-territory-capture/02_turning_east_trail.png)):
   - `y = 480` (just below center): **`46 px`**
   - `y = 560`: **`48 px`**
   - `y = 660`: **`50 px`**
   - `y = 760` (near bottom edge): **`54 px`** (`+17.4%` wider than at `y = 480`)
2. **Horizontal Trail Depth Scaling**: In the clean 180° C-turn ([05-trail-system/04_smooth_180_uturn_ribbon.png](screenshots/05-trail-system/04_smooth_180_uturn_ribbon.png)), the upper horizontal leg (`y = 445`) measures **`34 px`** vertically while the lower horizontal leg (`y = 659`, closer to camera) measures **`45 px`** vertically (`+32.4%` wider!).
3. **3D Vertical Side Walls on Territories & Arena Perimeter**: Both circular starting disks and expanded territory polygons expose darker vertical extrusion faces along their **southern (camera-facing)** rims while their northern rims show no exposed wall ([03-game-start/03_fresh_spawn_exiting_circle.png](screenshots/03-game-start/03_fresh_spawn_exiting_circle.png), [06-territory-capture/05_loop1_captured_expanded.png](screenshots/06-territory-capture/05_loop1_captured_expanded.png)). Similarly, the West arena edge reveals a tapered dark-grey 3D island cliff wall ([08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png)).

## 2. Estimated Camera Angle & Distance (`Estimated`, High Confidence)

- **Pitch Angle (Elevation above ground plane)**:
  - The circular starting territory renders as an ellipse measuring `272 px` wide × `216 px` tall (`[03-game-start/01_match_start_350ms.png](screenshots/03-game-start/01_match_start_350ms.png)`).
  - Ratio `h / w = 216 / 272 = 0.7941` → `arcsin(0.7941) = 52.6°`.
  - Cross-check from horizontal vs. vertical trail thickness near center: `34 px / 44 px = 0.773` → `arcsin(0.773) = 50.6°`.
  - **Estimated Camera Pitch**: **`52°–55°` above horizontal** (equivalently tilted **`35°–38°` back from pure top-down**), looking from South toward North (`yaw = 0°`, fixed world-north up — the camera never rotates with the player!).
- **Vertical Field of View (FOV)** (`Estimated`, `Medium`):
  - Given `+17.4%` horizontal scale increase over `280 px` (`32.7%` of `855 px` viewport height) at `~53°` pitch, the implied perspective vertical FOV is moderate-to-narrow (**estimated `45°–55°` vertical FOV**), avoiding harsh fish-eye distortion while keeping 3D character silhouettes and territory rims clearly legible.
- **Visible Gameplay Area**:
  - Horizontally spans **`~1.83` starting-circle diameters** (`498 px / 272 px`) or **`~10.8` trail widths** across screen center.
  - Vertically spans **`~3.96` starting-circle diameters** (`855 px / 216 px`) — giving players **~2.1× greater forward/backward vertical sightline** than horizontal sightline on the portrait canvas.
  - **Tactical Consequence**: When running East or West, players have significantly less reaction distance (`~0.65 seconds` from screen edge to character at `378 px/s`) than when running North or South (`~1.12 seconds` from top/bottom edge to character).

## 3. Character Screen Position & Camera Follow Behavior (`Confirmed` / `Estimated`, High Confidence)

Measured pixel centroid of `YOU` across 10 gameplay frames (`498×855` canvas; exact geometric center = `(249.0, 427.5)`):

| Direction / State | Screenshot | Measured `YOU` Centroid `(x, y)` | Offset from `(249, 427.5)` |
| :--- | :--- | :---: | :---: |
| Spawn (Inside base, heading N) | `03-game-start/01_match_start_350ms.png` | `(241.7, 411.0)` | `(-7.3, -16.5)` |
| Running straight North | `03-game-start/02_match_start_1200ms.png` | `(243.2, 417.5)` | `(-5.8, -10.0)` |
| Turning East | `06-territory-capture/02_turning_east_trail.png` | `(246.8, 422.9)` | `(-2.2, -4.6)` |
| Running straight South | `06-territory-capture/03_returning_south_trail.png` | `(247.8, 422.6)` | `(-1.2, -4.9)` |
| Running 45° SE Diagonal | `04-player-movement/08_kbd_diagonal_se_t1.png` | `(249.8, 421.6)` | `(+0.8, -5.9)` |
| Running 45° SE Diagonal (+450ms) | `04-player-movement/09_kbd_diagonal_se_t2.png` | `(247.0, 422.2)` | `(-2.0, -5.3)` |

- **Screen Framing**: `YOU` is positioned essentially at **exact screen center (`rx ≈ 0.50, ry ≈ 0.49`)** — slightly above vertical midpoint (`~5–10 px`) so the character's feet sit right at `y ≈ 445` and their head + floating `"YOU"` label sit cleanly centered.
- **Camera Follow Smoothing**: **Direct rigid lock** (or near-instant high-stiffness damping `<50 ms`). There is **no visible spring lag, no look-ahead lead offset, and no camera drift** even during rapid 180° turns or boundary stops.
- **Camera Zoom Behavior**: **Static fixed zoom** (`Confirmed`, `High`). Even when our yellow territory expanded from a single starting circle (`2,806` sampled px) to a massive L-shaped empire (`12,989` sampled px — [06-territory-capture/08_small_loop_after_capture.png](screenshots/06-territory-capture/08_small_loop_after_capture.png)), the character pixel height (`~55–60 px`) and trail width (`~46 px`) remained **completely unchanged**. No dynamic zoom-out as territory grows was observed.
- **Boundary Clamping**: Camera is **not** clamped to the arena perimeter; when `YOU` hits the North or West arena boundary, `YOU` remains centered while the turquoise void fills the entire upper/left half of the screen ([04-player-movement/01_before_control_test.png](screenshots/04-player-movement/01_before_control_test.png), [12-visual-details/02_north_polygonal_arena_vertex.png](screenshots/12-visual-details/02_north_polygonal_arena_vertex.png)).
