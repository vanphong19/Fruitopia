# Fruitopia — Stitch UI and progression

The game uses native Cocos Creator 3.8.8 UI. `stitch_fruitopia/` remains the design reference; it is not a runtime HTML overlay.

## Screens and rendering

The home, map collection, fruit collection, daily streak, upgrades, profile, results and unlock showcase share `ArcadeUI` components. Settings, pause, revival and the tutorial use the same palette and typography. Scrollable content is masked between fixed headers and navigation. The engine's `mask` module is required.

`FruitPortraitAtlas` renders the ten real GLBs into one cached texture. It refreshes as progressive model loading completes, then disables its camera. The selected fruit's spinning showcase is used for unlocks and random selection. Opaque menu pages suspend the hidden arena render and attract simulation.

Baloo 2, Nunito and Sono are bundled under `assets/resources/fonts/`, each with its SIL Open Font License. Fonts were obtained from the Google Fonts repository. No remote images, fonts or CDN scripts are required while playing. Island illustrations use the same boundaries as the playable shapes.

## Economy and rules

`ProgressionConfig.ts` is the tuning source for worlds, daily rewards, missions, upgrade costs and score calculation.

- One resource: **Điểm**. New profiles start with 350 points. Legacy balances convert at 1 coin = 1 point and 1 gem = 50 points.
- A qualifying match finishes after at least 30 active seconds, or ends in victory. Paused time and abandoned matches do not qualify for streak/match missions.
- Daily streak rewards: 50, 75, 100, 150, 200, 250, 400 points; day seven also opens a 100-point chest. The seven-day gift cycle repeats, while a continuous streak retains its maximum x2 score multiplier.
- Score multipliers by streak length: x1, x1.1, x1.2, x1.3, x1.5, x1.75, x2. They multiply match points only. Daily claims, missions and chests are not multiplied.
- Match points: rounded territory gained beyond the starting base × 2.5, 12 per elimination, 120 per victory, 15 for qualifying completion, plus collected point orbs and milestones.
- Milestones at 50% and 75% award 100 points and one chest respectively, once per match. Victory at 95% claims every remaining playable cell and records 100% completion.
- Permanent speed, starting area and shield upgrades have five levels. Costs: 150/200/250/300/350. Speed adds 4% per level while outside; starting area adds 10% per level; shield blocks once during the first 3–7 seconds.
- One-match x3 starting **area** costs 150 points. Only the player's initial base is enlarged. Revival costs 150 points and succeeds at most once per match; spending occurs only after a successful respawn.
- Eliminations append up to six trophy cars, each adding 5% movement speed. Cars follow the head's sampled path without independent collision. Bots still respawn. Death removes the train; the result retains the number recruited.

The selected world supplies arena geometry in all five modes. Map progress records a best result rather than accumulating area across matches. Completed maps remain replayable.

## Persistence

`fruitopia_profile_v3` contains points, upgrades, daily claims, streak dates, world records, owned fruit, identity, settings and the last 64 settled match tokens. The v2 save is retained as a migration backup. Existing ownership, settings, played maps and records are preserved. Legacy 95% victories become completed islands; newly satisfied map/fruit requirements are evaluated on load.

The store is pure TypeScript with injectable storage and clock dependencies. The game supplies `sys.localStorage`, including on native Cocos targets. Reward claims validate the rendered day token. Local calendar ordinals handle month/year boundaries; a clock rollback cannot replay previously claimed days. This is offline local progression, with no account or server synchronization.

## Build and verification

From the project directory in PowerShell:

```powershell
.\qa\build_stitch.ps1
node qa/test_fruit_io.mjs
```

Pass `-CreatorPath` to the build script if Creator is installed elsewhere. Pass `-Targets @('web-mobile-staging')` to build only staging. The browser suite uses `qa/node_modules/playwright` when installed, otherwise the previously installed local cache; `FRUITOPIA_CHROME` can select an existing Chromium executable.

The pure tests are `tests/core_simulation.test.ts` and `tests/progression.test.ts`. Typecheck uses `qa/tsconfig.check.json`. Browser evidence is written to `qa/stitch-screenshots/` and `qa/stitch-results.json`.

The E2E suite uses progressed save fixtures and simulated eliminations to cover progression and wagon states deterministically. It uses real pointer, touch and keyboard input for navigation, scrolling, purchases, editing, controls and revival. The performance fixture protects the head from death so a full train remains present for the soak; this protection is not production code.
