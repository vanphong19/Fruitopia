# Quantitative Measurements — Color Path.io

> **Epistemic Disclaimer**: Every numerical value below is **Measured from real screenshots / video frames** (`Confirmed` for pixel/DOM dimensions) or **Estimated** mathematically from observed pixel displacements and JSONL event timestamps (`Estimated`). **No values were extracted from internal game configuration or source code.**

## 1. Viewport & Canvas Dimensions (`Confirmed`, High Confidence)

| Test Viewport | Outer Page / Iframe Size | Playable `#unity-canvas` Box | Canvas Aspect Ratio | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Desktop (`1920×1080`, DPR 1)** | Iframe `1520 × 855 px` at `(198, 217)` | **`498.75 × 855 px`** at `(708.6, 217)` | **`0.5833` (`7:12`)** | Centered portrait pillarbox inside 16:9 container |
| **Mobile Portrait (`390×844`, DPR 1)** | 16:9 mobile embed `358 × 201 px` | **`117.25 × 201 px`** at `(136.4, 295)` | **`0.5833` (`7:12`)** | Non-fullscreen double-boxed postage stamp |
| **Mobile Landscape (`844×390`, DPR 1)** | Embed exceeds `390 px` height | **`261.3 × 448 px`** at `(291.3, -29)` | **`0.5833` (`7:12`)** | Top/bottom cropped by Jumpcade header & nav bar |

*All pixel measurements below reference the crisp Desktop DPR=1 playable canvas (`498 × 855 px`) unless noted otherwise.*

## 2. Character, Territory & Trail Proportions (`Confirmed` / `Estimated`)

| Metric | Measured Value (`498×855` canvas) | Normalized (% of Canvas) | Source Frame(s) | Status |
| :--- | :---: | :---: | :--- | :---: |
| **Player Character Footprint** | **`~36 px` W × `~58 px` H** (`31–42 × 52–61 px` across stride) | `7.2%` W × `6.8%` H | `03-game-start/01_match_start_350ms.png`, `06-territory-capture/02_turning_east_trail.png` | `Confirmed` |
| **Starting Circular Base (Top Cap)** | **`272 px` W × `216 px` H** | `54.6%` W × `25.3%` H | `03-game-start/01_match_start_350ms.png` | `Confirmed` |
| **Territory 3D Extrusion Wall Height** | **`~18–24 px`** vertical rim at center | `~2.3%` H | `10-game-over/02_after_retry_600ms.png`, `06-territory-capture/05_loop1_captured_expanded.png` | `Estimated` |
| **Active Trail Width (Vertical, Center)** | **`44–46 px`** at `y = 480` | `~9.0%` W | `03-game-start/02_match_start_1200ms.png`, `06-territory-capture/02_turning_east_trail.png` | `Confirmed` |
| **Active Trail Width (Perspective Gradient)** | `46 px` (`y=480`) → `48 px` (`y=560`) → `50 px` (`y=660`) → `54 px` (`y=760`) | `+17.4%` over `280 px` | `06-territory-capture/02_turning_east_trail.png` | `Confirmed` |
| **Active Trail Thickness (Horizontal)** | `34 px` (`y=445`, upper) vs. `45 px` (`y=659`, lower) | `+32.4%` closer to camera | `05-trail-system/04_smooth_180_uturn_ribbon.png` | `Confirmed` |
| **Active Trail Opacity (Yellow over Ivory)** | **`~0.70–0.75` alpha** | — | Computed from `#F7C33E` over `#FFFFEF` → `#FECF63` | `Estimated` |
| **Extruded Wall Shading Factor** | **`~72%–74%`** top brightness | — | `#F7C33E → #B18F36`; `#FA475E → #B93C4D` | `Estimated` |

## 3. Kinematics: Speed, Turning Radius & Angular Rate (`Estimated`, High Confidence)

| Kinematic Parameter | Estimated Value | Derivation & Source Evidence | Confidence |
| :--- | :---: | :--- | :---: |
| **Vertical Screen Speed (at center)** | **`~384 px/s`** (`0.45` canvas-heights/s) | Starting circle top edge moved `y = 373 → 745` (`Δy = 372 px`) in `Δt = 0.969 s` (`03-game-start/01_match_start_350ms.png` at `124.034s` → `02_match_start_1200ms.png` at `125.003s`). | `High` |
| **Horizontal Screen Speed (at center)** | **`~371 px/s`** (`0.745` canvas-widths/s) | Starting circle right edge moved `x = 131 → 209` (`Δx = 78 px`) in `Δt = 0.210 s` during pure West travel (`06-territory-capture/04_loop1_close_f02` → `f03`, `videos/03_territory_capture.webm` `55.60s → 55.81s`). | `High` |
| **Speed Relative to Base & Trail** | **`~1.4` starting-circle diameters/sec** (`~8.2` trail widths/sec) | `378 px/s ÷ 272 px` (base width) and `378 px/s ÷ 46 px` (trail width). | `High` |
| **180° U-Turn Centerline Diameter** | **`214.5 px`** (vertical screen) | Measured in `05-trail-system/04_smooth_180_uturn_ribbon.png`: upper leg `y = 444.5`, lower leg `y = 659.0`. | `High` |
| **Turning Radius (`R`)** | **`~107 px`** screen-vertical (**`~135 px`** de-foreshortened world-plane) | `214.5 / 2 = 107.25 px`; dividing by `sin(52.6°) = 0.794` yields `~135 px` (`~3.0×` trail width). | `High` |
| **Angular Turn Rate (`ω`)** | **`~180°–200° / sec`** (`~3.1–3.5 rad/s`) | `ω ≈ v / R ≈ 378 / 115 ≈ 3.3 rad/s ≈ 189°/s` → `90°` turn in **`~0.47 s`**, `180°` U-turn in **`~0.95 s`**. | `Medium-High` |
| **Input-to-Turn Latency** | **`~50–100 ms`** | Visible heading deflection observed within `180 ms` of keydown in `06-territory-capture/02_turning_east_trail.png`. | `Medium` |

## 4. Camera & Sightline Estimates (`Estimated`, High Confidence)

| Camera Parameter | Estimated Value | Derivation |
| :--- | :---: | :--- |
| **Projection** | **Perspective 3D** | `+17.4%` vertical trail widening across `280 px` + exposed southern 3D walls (`Confirmed`). |
| **Pitch Angle (Elevation above ground)** | **`~52°–55°`** (`~35°–38°` off vertical) | `arcsin(216 / 272) = 52.6°` (starting circle) & `arcsin(34 / 44) = 50.6°` (trail). |
| **Vertical FOV** | **`~45°–55°`** | Inferred from mild perspective foreshortening gradient (`Medium` confidence). |
| **Character Screen Anchor** | **`(rx ≈ 0.50, ry ≈ 0.49)`** (`±5 px`) | Mean centroid `(246, 420)` on `498×855` across N/E/S/W/SE directions. |
| **Reaction Sightline (Center → Edge)** | Horizontal: **`~0.66 s`** (`249 px`); Vertical: **`~1.12 s`** (`427 px`) | Distance to screen border ÷ `~378 px/s`. |

## 5. UI & Timing Measurements (`Confirmed`, High Confidence)

| UI / Timing Element | Measured Value | Evidence |
| :--- | :---: | :--- |
| **Leaderboard Bounding Box** | `180 × 163 px` (`x: 318..497, y: 0..163`), `36.1% W × 19.1% H` | `03-game-start/02_match_start_1200ms.png` |
| **Leaderboard Row Height** | `~30 px` per row + `~3 px` gap (5 rows) | `03-game-start/02_match_start_1200ms.png` |
| **Floating `"YOU"` Label** | `40 × 15 px` (`y: 340..355`, ~`40 px` above head) | `03-game-start/02_match_start_1200ms.png` |
| **`START` Button (`02-main-menu`)** | `178 × 65 px` at `(160, 580)` (`35.7% W × 7.6% H`) | `02-main-menu/01_main_menu_clean.png` |
| **`RETRY` Button (`10-game-over`)** | `178 × 64 px` at `(161, 554)` (`35.7% W × 7.5% H`) | `10-game-over/01_game_over_lose_screen.png` |
| **Off-Screen Arrow Icon Area** | `~278–293 px²` solid triangles (~`22 × 22 px` bbox) | `03-game-start/01_match_start_350ms.png` |
| **Unity WebGL Cold Load Time** | **`~8–11 seconds`** (Play click → Main Menu ready) | Session logs (`03`, `03b`, `04`, `05b`, `08`) |
| **Pre-Roll Ad Trigger Delay** | **`~2–6 seconds`** after clicking `START` (ad lasts `~15–30 s`) | Session logs (`01`–`08`) |

## 6. Recorded Gameplay Video Inventory (`Confirmed`)

| Video File | Resolution | FPS | Frames | Duration | Size (MB) | Focus |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `videos/01_ftue_desktop.webm` | `1280×720` | 25 | 9,635 | `385.4 s` | 40.00 | FTUE, loading, menu, Match 1, control discovery, Game Over, Retry |
| `videos/02_controls_movement.webm` | `1280×720` | 25 | 17,738 | `709.5 s` | 47.06 | Mouse hover/click/drag free-angle steering, boundary deflection, post-ad pause |
| `videos/03_territory_capture.webm` | `1280×720` | 25 | 1,427 | `57.1 s` | 7.09 | Exact frame-by-frame loop closure, instant 3D polygon merge, rank jump #3→#1 |
| `videos/03b_territory_diagonal_steal.webm` | `1280×720` | 25 | 2,362 | `94.5 s` | 6.58 | Keyboard 8-way 45° diagonal (`S+D`) steering proof |
| `videos/04_combat_opponents.webm` | `1280×720` | 25 | 3,035 | `121.4 s` | 24.40 | Isolated self-trail death proof + live `PAUL` head-on body overlap & trail death |
| `videos/04b_combat_trail_rule_test.webm` | `1280×720` | 25 | 3,892 | `155.7 s` | 19.84 | Traversing `ROBBY`'s red base safely + `ROBBY` dying on our yellow trail |
| `videos/05_progression_victory.webm` | `1280×720` | 25 | 4,714 | `188.6 s` | 18.02 | Perpendicular red-trail death proof (`ROBBY` lives) + wraparound territory-wipe bug |
| `videos/05b_victory_and_enemy_steal.webm` | `1280×720` | 25 | 2,918 | `116.7 s` | 14.65 | Extended progression & `KILLED!` leaderboard sorting above living player |
| `videos/06_mobile_portrait.webm` | `390×844` | 25 | 826 | `33.0 s` | 2.68 | Mobile portrait double-boxed embed + live CDP touch tap & touch swipe West |
| `videos/07_mobile_landscape.webm` | `844×390` | 25 | 1,951 | `78.0 s` | 3.99 | Mobile landscape orientation clipping proof (HUD & arrows cropped off) |
| `videos/08_enemy_steal_and_victory.webm` | `1280×720` | 25 | 2,448 | `97.9 s` | 18.07 | Multi-capture L-shaped empire (`1: YOU`), enemy red territory entry, `1: KILLED!` |
| **TOTAL (11 Videos)** | — | **25** | **50,946** | **2,037.8 s (~34.0 min)** | **202.4 MB** | — |
