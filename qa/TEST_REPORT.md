# Fruitopia 2.0 — Automated QA & Verification Report

> Current UI and progression architecture: [FRUITOPIA_STITCH.md](../docs/FRUITOPIA_STITCH.md). The report below is the pre-Stitch baseline.

Generated: 2026-12-09 (branch `feat/fruitopia-2.0-production-hardening`)

## 1. Core Simulation Unit Tests
- Command: `tests/core_simulation.test.ts` (pure TypeScript, Node runner)
- Result: **28 / 28 PASSED**
  - Includes: Freeze Orb strict range & no-target non-consumption, Orb non-overwrite & coin `orbsUsed`, Shield head-on & home turf safety, Atomic 1× Revive offer/respawn/decline, Teams teammate milestone/victory, Idempotent match settlement, Save migration (v1/partial-v2/corrupt JSON/reset), Rounded `stampCircle` & Chamfer `wallDist`, Safe bot respawn.

## 2. Automated Browser E2E, Security, Leak & Soak Suite (`qa/test_fruit_io.mjs`)
- Result: **15 / 15 CHECKS PASSED — 0 Console/Page Errors**
- Production Security:
  - `build/web-mobile` (`debug: false`): `typeof window.__FRUIT_IO_QA__ === "undefined"` (**PASS**)
  - `build/web-desktop` (`debug: false`): `typeof window.__FRUIT_IO_QA__ === "undefined"` (**PASS**)
- Multi-Viewport & DPR:
  - `390×844` (DPR 2 & DPR 3), `375×667` (DPR 2), `1280×720` (DPR 1), dynamic resize `1280×720 -> 390×844 -> 1280×720`: **PASS**
- Gameplay & UI Flows:
  - Progressive GLB loading (`10/10` loaded, priority starters first): **PASS**
  - Modes modal stays open on selection; all 5 modes + 4 shaped islands launch cleanly: **PASS**
  - Pause freezes simulation & does not auto-resume: **PASS**
  - Atomic Revive (`REVIVE_OFFER`, `5 -> 2` Gems, Shield respawn, 2nd death → `GAME_OVER`): **PASS**

## 3. Benchmarks (Hardware ANGLE WebGL, Baseline-Matched)
| Metric | Baseline | Fruitopia 2.0 | Delta |
|---|---:|---:|---:|
| `web-mobile` Prod Bundle | 13.38 MB (12.76 MiB) | 11.67 MiB (12.24 MB) | **-1.15 MB** (0 Spine/Box2D) |
| `web-desktop` Prod Bundle | 14.61 MiB (`debug:true`) | 11.67 MiB (`debug:false`) | **-2.94 MiB** |
| Repo Raw Assets (`assets/models/`) | 52.6 MB | 0 MB (deleted) | **-52.6 MB** |
| Mobile `390×844` Time-to-Ready | 3,933 ms | 2,371 ms | **-39.7%** |
| Desktop `1280×720` Time-to-Ready | 3,016 ms | 2,143 ms | **-28.9%** |
| Mobile `390×844` High FPS / avg / p95 / max | 60.2 / 16.62 / 16.9 / 17.3 ms | 60.1 / 16.65 / 16.8 / 16.9 ms | Locked 60 FPS |
| Mobile Used JS Heap | 76.97 MB | 59.38 MB | **-17.59 MB** |
| Desktop `1280×720` High FPS / avg / p95 / DC | 60.0 / 16.67 / 16.8 ms / 67 DC | 60.2 / 16.62 / 16.9 ms / 67 DC | Locked 60 FPS |
| 15× Repeated Restart Leak Test | N/A | 69.4 → 72.2 MB (+2.8 MB) | **PASS (No Leak)** |
| 60s Active Gameplay Soak (3,599 frames) | N/A | 60.0 FPS, 16.67 ms avg, p95 16.9 ms, 0 errors | **PASS** |

## 4. Android Native / Device Status
- Signing configs (`config/android/staging.json`, `config/android/production.json`) preserved intact; no secrets committed.
- Signed Staging APK / Production AAB build & physical Android device test: **BLOCKED** (`FRUITOPIA_STAGING_STORE_PASSWORD` / `FRUITOPIA_PROD_STORE_PASSWORD` env vars not present; `adb devices` reports 0 connected physical devices).
