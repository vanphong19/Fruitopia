# Color Path.io — Empirical Gameplay & UX Research Archive

> **Project**: Fruit.io (Cocos Creator 3.8.8 / TypeScript)  
> **Reference Game**: [Color Path IO on Jumpcade](https://jumpcade.com/game/color-path-io?utm_source=chatgpt.com) (Unity WebGL build hosted via GameMonetize)  
> **Research Method**: Live headed Chromium gameplay via isolated Playwright automation, visual frame inspection, pixel-level measurements, and video keyframe verification — **zero source extraction or decompilation**.

## Archive Structure

| File / Directory | Purpose |
| :--- | :--- |
| [RESEARCH_SUMMARY.md](RESEARCH_SUMMARY.md) | Executive summary of sessions, confirmed mechanics, visual findings, unknowns, and Fruit.io strategy |
| [GAMEPLAY_ANALYSIS.md](GAMEPLAY_ANALYSIS.md) | Core loop, match structure, pacing, risk-reward dynamics, and FTUE walkthrough |
| [GAME_RULES.md](GAME_RULES.md) | Formalized rule catalog with status (`Confirmed` / `Estimated` / `Inferred` / `Unknown`) and evidence |
| [CONTROLS_ANALYSIS.md](CONTROLS_ANALYSIS.md) | Empirical test results for WASD, Arrows, diagonal keys, mouse hover/click/drag, and mobile touch swipes |
| [CAMERA_ANALYSIS.md](CAMERA_ANALYSIS.md) | Projection proof, estimated camera pitch angle, tracking rigidity, and visible playfield coverage |
| [VISUAL_ANALYSIS.md](VISUAL_ANALYSIS.md) | Characters, arena environment, lighting, exact RGB/Hex palettes, extrusion geometry, and visual flaws |
| [UI_UX_ANALYSIS.md](UI_UX_ANALYSIS.md) | HUD layout, leaderboard behavior, off-screen arrows, menus, ad interruptions, and mobile usability |
| [TERRITORY_SYSTEM_ANALYSIS.md](TERRITORY_SYSTEM_ANALYSIS.md) | Base shape, trail rendering, loop closure mechanics, z-fighting, and observed polygon-wipe edge-case bug |
| [COMBAT_ANALYSIS.md](COMBAT_ANALYSIS.md) | Critical empirical finding: lethal-barrier trail rule vs. Paper.io, body overlap, and elimination flow |
| [OPPONENT_BEHAVIOR.md](OPPONENT_BEHAVIOR.md) | Evidence for local AI bots, deterministic spawns, angular bot trails, and survival patterns |
| [GAME_FEEL_ANALYSIS.md](GAME_FEEL_ANALYSIS.md) | Responsiveness, turning feel, capture feedback deficits, camera stability, and pacing assessment |
| [MEASUREMENTS.md](MEASUREMENTS.md) | Quantitative pixel/time/angle/color measurements with formulas and confidence ratings |
| [SCREENSHOT_INDEX.md](SCREENSHOT_INDEX.md) | Complete visual catalog of all **82** curated screenshots with relative links and captions |
| [GAMEPLAY_TEST_LOG.md](GAMEPLAY_TEST_LOG.md) | Structured log of all **11** recorded sessions, actions executed, and empirical outcomes |
| [OBSERVATION_LOG.md](OBSERVATION_LOG.md) | Chronological field notes and exact video timestamps across all sessions |
| [UNKNOWN_MECHANICS.md](UNKNOWN_MECHANICS.md) | Explicit catalog of unverified/unreached states (victory screen, audio, partial enemy steal, etc.) |
| [FRUIT_IO_ADAPTATION.md](FRUIT_IO_ADAPTATION.md) | Actionable design & technical adaptation plan for Fruit.io in Cocos Creator 3.8.8 using `Orange.glb` & `Strawberry.glb` |
| `screenshots/` | 82 curated, non-duplicate PNG screenshots organized across `01-loading/` through `12-visual-details/` |
| `videos/` | 11 finalized `.webm` gameplay recordings (~33.8 minutes total) |
| `playwright/` | Isolated Playwright Node.js harness (`package.json`, session scripts, pure-vision PNG helper, JSONL logs) |

## Evidence & Epistemic Labeling Convention

Every substantive claim in this archive specifies:
1. **Observation**: What was directly seen on screen or in recorded video frames.
2. **Test Method**: Exact Playwright inputs, viewport, and session ID used.
3. **Evidence**: Relative link to screenshot(s) and/or video filename with timestamp (`mm:ss`).
4. **Confidence**: `High`, `Medium`, or `Low`.
5. **Status**:
   - **Confirmed**: Directly and reproducibly observed through live interaction.
   - **Estimated**: Quantified from pixel/frame measurements on real captures (not read from engine config).
   - **Inferred**: Logical deduction supported by multiple consistent behavioral observations.
   - **Unknown**: Not reached or not conclusively verifiable through external gameplay alone.

## Reproducing the Research Harness

The Playwright research environment is completely isolated from the Cocos Creator project (`research/color-path-io/playwright/package.json`):

```powershell
npm install --prefix research\color-path-io\playwright
research\color-path-io\playwright\node_modules\.bin\playwright.cmd install chromium ffmpeg
node research\color-path-io\playwright\session3_territory.mjs
```

No Cocos Creator scenes, GLB models, or Fruit.io scripts were modified during this research phase.
