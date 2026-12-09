# Fruit.io MVP — Implementation Plan

> Current UI and progression design: [FRUITOPIA_STITCH.md](FRUITOPIA_STITCH.md). The original MVP plan below is retained for context.

- **Engine**: Cocos Creator 3.8.8 (TypeScript)
- **Platforms**: Mobile & Web
- **Mode**: Offline Single-Player vs. 5 AI Fruit Bots
- **Visual Direction**: Cute, vibrant casual 3D fruit tabletop inspired by `research/color-path-io/` and the Fruit.io moodboard (patterned fruit territories, juicy trails, procedural bounce/lean/bank animations, contact shadows, directional ground chevrons).

---

## 1. Core Gameplay Design

| Feature | MVP Design |
| :--- | :--- |
| **Arena** | Circular tabletop arena (`radius = 25.9` world units on a `160×160` logical grid, playable radius `74` cells). Non-lethal smooth sliding circular rim by default (`GameConfig.LETHAL_BOUNDARY = false`, configurable). |
| **Movement & Controls** | Continuous auto-run (`7.2 u/s`) with smooth 360° curved turning (`5.4 rad/s`). Supports Desktop `WASD`/Arrows + Mouse drag joystick, and Mobile floating touch joystick. |
| **Territory System** | Initial circular base (`radius = 10` cells, `~1.8%` area). Leaving base writes to `trailGrid`; returning merges trail into `ownerGrid` and runs zero-GC bounding-box exterior BFS flood fill to capture enclosed areas (including stealing enemy turf and >180° wraparound loops without polygon bugs). |
| **Combat Rules** | Classic intuitive Paper.io trail-cutting: crossing an opponent's exposed trail eliminates the opponent and clears their territory; crossing own exposed trail (outside `11`-cell trailing grace zone) eliminates self; head-on body clash favors defender inside base or larger territory outside. |
| **AI Opponents** | 5 AI fruit bots (`Cam`, `Dưa Hấu`, `Nho`, `Chanh`, `Việt Quất`) using the same smooth angular steering controller with `EXPAND` (arc), `RETURN` (nearest owned cell), `HUNT` (nearby exposed trail), and boundary/self-trail avoidance. Eliminated bots respawn safely after `3.5s`. |
| **Win / Lose & Restart** | Defeat on elimination; Victory at `>= 95%` arena control; instant `PLAY AGAIN` or `MENU` restart with clean full state reset. |

---

## 2. Technical Architecture

Clean separation between pure game simulation (zero `cc` imports, unit-testable in Node) and Cocos Creator 3.8.8 rendering/UI:

```
assets/scripts/
├── config/
│   ├── GameConfig.ts              # Tunable arena, speed, turn, camera, AI, combat constants
│   └── FruitCatalog.ts            # Fruit themes, colors, procedural territory patterns, bot names
├── core/                          # Pure TypeScript (no 'cc' imports)
│   ├── MathUtils.ts               # Angle helpers & seeded RNG
│   ├── TerritoryGrid.ts           # 160x160 Uint8Array owner/trail grids + zero-GC BFS capture
│   ├── CombatResolver.ts          # Trail-cut, self-hit grace, head-on, boundary deflection
│   ├── BotBrain.ts                # Smooth AI decision-making
│   └── GameSimulation.ts          # Match state machine, contestants, respawn, events, leaderboard
├── input/
│   └── InputController.ts         # Unified WASD/Arrows, mouse drag, and mobile touch joystick
├── audio/
│   └── SoundSynth.ts              # Zero-asset Web Audio API synthesizer (capture/kill/death/win)
├── rendering/
│   ├── ArenaEnvironment.ts        # 3D lighting, pastel ocean/sky backdrop, circular 3D wood rim
│   ├── TerritoryRenderer.ts       # Single 512x512 dynamic Texture2D with fruit patterns + 3D bevel
│   ├── TrailRenderer.ts           # 6 pooled dynamic glossy 3D ribbon meshes (y = 0.08)
│   ├── FruitCharacterView.ts      # Orange/Strawberry GLB prefab + tint + hop/lean/bank + shadow + chevron
│   ├── CameraFollowController.ts  # 54° tilted perspective 3D camera + smooth follow + subtle zoom
│   └── VfxManager.ts              # Pooled 3D spawn rings, juice droplets, elimination puff clouds
├── ui/
│   ├── UIBuilder.ts               # Programmatic rounded fruit UI primitives & safe-area widgets
│   ├── HudView.ts                 # Live %, progress bar, kills, top-5 leaderboard, minimap, joystick, toasts
│   └── MenuScreensView.ts         # Title screen (fruit picker + Play) & Game Over / Victory card
└── GameBootstrap.ts               # Entry @ccclass component wiring all systems & QA telemetry handle
```

---

## 3. Scene Structure & Asset Usage

- **Preserved Existing Assets**: `assets/models/Orange.glb`, `assets/models/Strawberry.glb`, their `.meta` files, and `assets/scenes/scene-2d.scene` remain untouched.
- **Optimized Runtime GLB Siblings**: `assets/models/optimized/Orange_opt.glb` and `Strawberry_opt.glb` derived non-destructively from the originals (~`5k–8k` triangles + `512×512` textures, preserving sculpted `+Z` kawaii faces, UVs, and center pivot lifted by `+0.952 * scale`) for 60 FPS Web/Mobile play.
- **Engine Modules**: Enable `"3d"` and `"primitive"` in `settings/v2/packages/engine.json`.
- **Main Scene (`assets/scenes/FruitIO.scene`)**: Minimal scene with `MainCamera` (3D Perspective), `Canvas` (2D UI with `UICamera` `DEPTH_ONLY`), and `GameBootstrap` wired to the fruit prefabs; all 3D arena objects, lights, character pools, trails, VFX, and UI are initialized programmatically at runtime.

---

## 4. Implementation Milestones

1. **Milestone 1**: Save `docs/IMPLEMENTATION_PLAN.md`, enable 3D/primitive modules in `settings/v2/packages/engine.json`, and generate lightweight decimated GLB runtime copies.
2. **Milestone 2**: Implement `config/*` + `core/*` pure simulation modules and verify with automated Node unit tests.
3. **Milestone 3**: Implement 3D environment, single-texture fruit-patterned `TerritoryRenderer`, pooled `TrailRenderer`, `FruitCharacterView`, `CameraFollowController`, and `VfxManager`.
4. **Milestone 4**: Implement `InputController`, `SoundSynth`, programmatic `HudView` & `MenuScreensView`, `GameBootstrap`, and `assets/scenes/FruitIO.scene`.
5. **Milestone 5**: Build `web-desktop` via Cocos Creator 3.8.8 CLI, launch local HTTP server, run live Playwright gameplay QA across Desktop (`1280×720`) and Mobile (`390×844`), inspect screenshots, fix any discovered defects, and generate `qa/screenshots/` + `qa/TEST_REPORT.md`.

---

## 5. Testing Strategy

1. **Automated Unit Tests (`tests/core_simulation.test.mjs`)**: Verify arena bounds, base spawn %, loop captures, >180° wraparound loops, enemy turf stealing, trail-cutting kills, self-trail grace zone, AI expansion/return cycle, and active leaderboard sorting.
2. **TypeScript Compile Check**: Type-check all scripts cleanly against Cocos Creator 3.8.8 declarations (`temp/declarations/cc.d.ts`).
3. **Playwright E2E Gameplay QA (`qa/test_fruit_io.mjs`)**: Actually launch and play the built Cocos Creator web game in Chromium, verifying zero console errors, fruit GLB rendering, Desktop WASD/drag & Mobile touch steering, camera tracking, trails, territory capture & `%` updates, AI participation, combat elimination, Game Over, and Restart flow.
