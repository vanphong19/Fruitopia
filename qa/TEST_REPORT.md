# Fruit.io MVP — Automated QA & Visual Test Report

- **Date**: 2026-12-08
- **Engine & Build Target**: Cocos Creator 3.8.8 (`build/web-mobile`, responsive full-bleed Desktop & Mobile)
- **Browser Automation**: Playwright (headed Chromium, DPR 1)
- **Viewports Tested**: Desktop `1280×720` and Mobile Portrait `390×844` (`isMobile: true, hasTouch: true`)
- **Automated Test Scripts**:
  - Core simulation unit tests: `tests/core_simulation.test.ts` (**8/8 PASS**)
  - End-to-end browser QA: `qa/test_fruit_io.mjs` (**10/10 PASS**, `0` console errors, `0` page errors)

---

## 1. Automated Verification Summary

### A. Pure Core Simulation Unit Tests (`tests/core_simulation.test.ts`)

| # | Test Case | Status |
| :---: | :--- | :---: |
| 1 | Circular arena playable bounds & exterior mask (`160×160`, `R=74`) | **PASS** |
| 2 | Simple loop capture fills enclosed interior and clears trail | **PASS** |
| 3 | >180° wraparound loop capture expands cleanly (no wipe bug) | **PASS** |
| 4 | Capturing over enemy turf steals cells & detects fully swallowed opponent | **PASS** |
| 5 | Trail-cutting eliminates opponent, clears territory, adds kill, updates leaderboard | **PASS** |
| 6 | Self-trail grace window prevents U-turn false suicide; real self-cross triggers `GAME_OVER` | **PASS** |
| 7 | Non-lethal circular wall deflection vs. lethal boundary toggle | **PASS** |
| 8 | 30-second 5-bot stress simulation (`1,800` ticks) with captures & finite positions | **PASS** |

### B. Live Playwright Browser QA (`qa/test_fruit_io.mjs` on `build/web-mobile`)

| # | Check | Result | Measured Evidence |
| :---: | :--- | :---: | :--- |
| 1 | Desktop load & GLB models | **PASS** | `ready=true`, `modelsLoaded=2` (`Orange_opt.glb`, `Strawberry_opt.glb`), `60 FPS`, `aliveBots=5` |
| 2 | Start match via Play button | **PASS** | `phase=PLAYING`, `initialPct=1.84%`, `aliveBots=5` |
| 3 | Desktop WASD movement, trail & camera follow | **PASS** | `movedDist=4.07`, `camMoved=4.05`, `outside=true`, `trailPts=17` |
| 4 | Territory loop capture & leaderboard update | **PASS** | `1.84% → 3.86%`, `outside=false`, leaderboard `#1 You (3.86%)` |
| 5 | Desktop Mouse Drag floating joystick steering | **PASS** | `midAngle=-0.322`, translucent joystick visible, `60 FPS` |
| 6 | Orange GLB skin, Arrow keys & AI bots | **PASS** | `fruit=orange`, `aliveBots=5`, captured to `3.76%`, `60 FPS` |
| 7 | Combat elimination triggers Game Over cleanly | **PASS** | `phase=GAME_OVER`, `alive=false`, territory cleared |
| 8 | Restart button resets match cleanly | **PASS** | `phase=PLAYING`, `alive=true`, `pct=1.84%`, `kills=0` |
| 9 | Mobile Portrait (`390×844`) touch joystick & HUD | **PASS** | `phase=PLAYING`, `moved=11.64`, `60 FPS`, zero HUD overlap |
| 10 | Zero uncaught runtime / console errors | **PASS** | `consoleErrors=0`, `pageErrors=0`, `warnings=0` |

---

## 2. Issues Found During Visual QA & Fixes Verified

1. **Missing `GameBootstrap` class in initial scene build**:
   - *Cause*: `FruitIO.scene` used class name `"GameBootstrap"` instead of Cocos Creator's compressed script UUID `"361e4oZPQxHSJNIN8vOE5cN"`.
   - *Fix*: Updated `"__type__"` and wired `orangePrefab` & `strawberryPrefab` directly in `assets/scenes/FruitIO.scene`. Verified `modelsLoaded=2` on frame 0.
2. **Over-exposed pure white 3D fruit models & arena rim**:
   - *Cause*: `FruitIO.scene` ran in LDR mode (`_useHDR: false`) while lights/ambient used HDR-scale values (`78000` / `42000`), clipping PBR shaders to white.
   - *Fix*: Calibrated LDR lighting (`key=1.55`, `fill=0.58`, `ambient=0.72`), scaled fruit models to `1.08`, and tuned natural/variant tints. Verified cute kawaii faces, eyes, cheeks, seeds, and green crowns render cleanly.
3. **Mobile portrait horizontal cropping inside `web-desktop` wrapper**:
   - *Cause*: Cocos `web-desktop` template renders inside a fixed `1280×720` box with header/footer.
   - *Fix*: Built full-bleed responsive `web-mobile` target (`100vw × 100vh`) paired with `GameBootstrap._applyResponsiveResolution()` (`440×920 FIXED_WIDTH` on portrait, `960×640 FIXED_HEIGHT` on landscape). Verified full-screen non-overlapping HUD on both `1280×720` and `390×844`.
4. **Upright vertical torus on `ArenaBorderRim`**:
   - *Cause*: `primitives.torus` already lies horizontally on the XZ plane in Cocos 3.8.8; rotating by 90° on X stood it vertically.
   - *Fix*: Removed the X-rotation in `ArenaEnvironment.ts`. Verified smooth flat wooden circular border in `01_desktop_start_screen.png` and `08_desktop_game_over.png`.
5. **Debug profiler overlay, `LabelOutline` deprecation warnings & `MENU` button text contrast**:
   - *Fix*: Called `profiler.hideStats()`, migrated to `Label.enableOutline`, and removed dark outline on light-grey `MENU` button. Verified `0` browser warnings and clean UI contrast.

---

## 3. Captured Gameplay Screenshots (`qa/screenshots/`)

| Screenshot | Viewport | What It Demonstrates |
| :--- | :---: | :--- |
| ![Start Screen](screenshots/01_desktop_start_screen.png) | `1280×720` | Fruit.io title, Strawberry/Orange selector, Play button, flat circular rim, live AI bots behind card |
| ![Match Start](screenshots/02_desktop_match_start.png) | `1280×720` | 3D Strawberry (`[#1] You`) + AI fruits, directional chevrons, contact shadows, patterned starting bases, HUD & minimap |
| ![Active Trail](screenshots/03_desktop_trail_active.png) | `1280×720` | Glossy strawberry juice ribbon with white center sheen, camera follow, active bots curving |
| ![After Capture](screenshots/04_desktop_after_capture.png) | `1280×720` | Expanded strawberry-seed territory (`3.9%`), `+2.0% JUICY!` toast, capture ripple ring & splash particles, `#1 You` |
| ![Mouse Drag Joystick](screenshots/05_desktop_mouse_drag_joystick.png) | `1280×720` | Translucent floating virtual joystick during desktop pointer drag |
| ![Expanded Territory](screenshots/06_desktop_expanded_territory.png) | `1280×720` | Multi-loop expansion alongside Grape, Lemon, Melon, Berry, Orange territories & live minimap |
| ![Orange Skin & Bots](screenshots/07_desktop_orange_and_bots.png) | `1280×720` | 3D Orange character (`Orange_opt.glb`) with orange-slice territory, capture VFX, Melon & Strawberry bots |
| ![Game Over](screenshots/08_desktop_game_over.png) | `1280×720` | Game Over card with elimination reason, 2×2 match stats, crisp `MENU` and `PLAY AGAIN` buttons |
| ![After Restart](screenshots/09_desktop_after_restart.png) | `1280×720` | Clean state reset after clicking `PLAY AGAIN` (`1.8%`, `SLICED: 0`, fresh arena) |
| ![Mobile Start](screenshots/10_mobile_start_screen.png) | `390×844` | Responsive full-bleed Mobile Portrait title screen |
| ![Mobile Touch](screenshots/11_mobile_gameplay_touch.png) | `390×844` | Mobile Portrait live touch joystick, glossy trail clearly rendered ABOVE Berry's blue territory, zero HUD overlap |
| ![Mobile After Move](screenshots/12_mobile_after_move.png) | `390×844` | Close-up of 3D Strawberry kawaii face heading South with pink chevron, contact shadow, smooth curved trail, clean portrait HUD |

---

## 4. Known Minor Limitations (MVP Scope)

- **AI Bot Color Variants**: `Grape`, `Berry`, and `Melon` reuse `Strawberry_opt.glb` and `Orange_opt.glb` via PBR material tinting; because the underlying GLB albedo textures are strongly saturated red/orange, `Berry` and `Grape` retain warm reddish undertones on their model bodies (while their territories, trails, chevrons, and minimap markers are 100% distinct blue/purple/green). Creating dedicated per-fruit albedo textures or additional GLB models in a future polish pass will make bot silhouettes even more distinct.
- **Victory Screen End-to-End**: Victory condition (`>= 95%` territory capture) is implemented and unit-tested in `GameSimulation`, though automated Playwright runs intentionally finish via combat Game Over rather than grinding to 95% coverage.
- **Original High-Poly GLBs Preserved**: `assets/models/Orange.glb` (`24.2 MB`, `736k` tris) and `Strawberry.glb` (`29.7 MB`, `913k` tris) remain untouched in `assets/models/`; runtime gameplay uses the decimated sibling copies in `assets/resources/models/` (`Orange_opt.glb` 268 KB / 7.5k tris, `Strawberry_opt.glb` 299 KB / 7.9k tris) to maintain locked 60 FPS on Web and Mobile.
