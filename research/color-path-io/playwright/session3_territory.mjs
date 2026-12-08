import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const SESSION = '03b_territory_diagonal_steal';
const URL = 'https://jumpcade.com/game/color-path-io?utm_source=chatgpt.com';
const rootDir = path.resolve(process.cwd(), 'research', 'color-path-io');
const videosDir = path.join(rootDir, 'videos');
const logsDir = path.join(rootDir, 'playwright', 'logs');
fs.mkdirSync(videosDir, { recursive: true });
fs.mkdirSync(logsDir, { recursive: true });
const logFile = path.join(logsDir, `${SESSION}.jsonl`);
if (fs.existsSync(logFile)) fs.unlinkSync(logFile);

let t0 = Date.now();
function log(type, data = {}) {
  const row = { ts: new Date().toISOString(), t_ms: Date.now() - t0, type, ...data };
  fs.appendFileSync(logFile, JSON.stringify(row) + '\n');
  console.log(`[${(row.t_ms / 1000).toFixed(2)}s] ${type}`, JSON.stringify(data));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findCanvas(page) {
  for (const f of page.frames()) {
    if (f === page.mainFrame()) continue;
    try {
      const loc = f.locator('canvas').first();
      if ((await loc.count()) > 0) {
        const box = await loc.boundingBox({ timeout: 1000 });
        if (box && box.width >= 150 && box.height >= 150) return { frame: f, loc, box };
      }
    } catch {}
  }
  return null;
}

async function grabCanvas(page, box, saveRelPath = null) {
  const clip = {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.floor(box.width),
    height: Math.floor(box.height),
  };
  const buf = await page.screenshot({ clip });
  if (saveRelPath) {
    const full = path.join(rootDir, saveRelPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buf);
    log('screenshot', { path: saveRelPath });
  }
  return buf;
}

async function waitForState(page, box, targetStates, maxMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const buf = await grabCanvas(page, box);
    const info = analyzeFrame(buf);
    if (targetStates.includes(info.state)) return { buf, info };
    await sleep(400);
  }
  return null;
}

async function waitUntilLiveAndMoving(page, box, maxMs = 50000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const buf1 = await grabCanvas(page, box);
    const info1 = analyzeFrame(buf1);
    if (info1.state === 'game_over_lose') return { status: 'game_over_lose', buf: buf1, info: info1 };
    if (info1.state === 'in_game') {
      await sleep(280);
      const buf2 = await grabCanvas(page, box);
      const diff = frameDiffPct(buf1, buf2);
      const info2 = analyzeFrame(buf2);
      if (info2.state === 'in_game') {
        if (diff < 0.25) {
          log('unpause_click', { diff });
          await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5, { delay: 50 });
          await sleep(140);
        }
        return { status: 'live', buf: buf2, info: info2 };
      }
    }
    await sleep(450);
  }
  return { status: 'timeout' };
}

async function clickCanvasRel(page, box, rx, ry, desc = '') {
  const x = Math.round(box.x + box.width * rx);
  const y = Math.round(box.y + box.height * ry);
  log('click_canvas', { rx, ry, x, y, desc });
  await page.mouse.click(x, y, { delay: 80 });
}

async function holdKeys(page, keys, ms) {
  for (const k of keys) await page.keyboard.down(k);
  log('keys_down', { keys, ms });
  await sleep(ms);
  for (const k of keys) await page.keyboard.up(k);
  log('keys_up', { keys });
}

async function run() {
  const browser = await chromium.launch({
    headless: false,
    args: ['--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: { dir: videosDir, size: { width: 1280, height: 720 } },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  t0 = Date.now();
  log('session_start', { session: SESSION });

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(1500);
  await page.mouse.click(958, 644, { delay: 80 });

  let canvas = null;
  for (let i = 0; i < 40; i++) {
    canvas = await findCanvas(page);
    if (canvas) break;
    await sleep(500);
  }
  const box = canvas.box;
  await waitForState(page, box, ['main_menu'], 30000);
  await clickCanvasRel(page, box, 0.5, 0.715, 'START');

  // Wait up to 9s to see if pre-roll ad triggers right away; if it triggers, wait it out completely!
  log('waiting_for_initial_ad_window');
  await sleep(7500);
  let live = await waitUntilLiveAndMoving(page, box, 50000);
  log('live_ready', { status: live.status, counts: live.info?.counts });

  if (live.status === 'game_over_lose') {
    await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY');
    await sleep(4000);
    live = await waitUntilLiveAndMoving(page, box, 50000);
  }

  // First, return cleanly to our yellow base via East -> South -> West (handling any ad if one fires!)
  const opp = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' };
  const cw = { KeyW: 'KeyD', KeyD: 'KeyS', KeyS: 'KeyA', KeyA: 'KeyW' };
  let activeKey = null;
  const setDir = async (k) => {
    if (!k || activeKey === k) return;
    if (opp[activeKey] === k) return;
    if (activeKey) await page.keyboard.up(activeKey);
    activeKey = k;
    await page.keyboard.down(k);
  };
  const releaseAll = async () => {
    if (activeKey) {
      await page.keyboard.up(activeKey);
      activeKey = null;
    }
  };

  // === PHASE 1: TEST 8-WAY KEYBOARD DIAGONAL (KeyS + KeyD) IN OPEN SPACE ===
  log('phase1_diagonal_keyboard_test');
  await grabCanvas(page, box, 'screenshots/04-player-movement/07_before_kbd_diagonal.png');
  await holdKeys(page, ['KeyD'], 450);
  await page.keyboard.down('KeyD');
  await page.keyboard.down('KeyS');
  await sleep(450);
  await grabCanvas(page, box, 'screenshots/04-player-movement/08_kbd_diagonal_se_t1.png');
  await sleep(450);
  await grabCanvas(page, box, 'screenshots/04-player-movement/09_kbd_diagonal_se_t2.png');
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyS');

  // === PHASE 2: RETURN TO BASE, DO SMALL LOOP, LARGE LOOP, AND STEAL ENEMY TERRITORY ===
  log('phase2_adaptive_capture_and_enemy_steal');
  let phase = 'return_first';
  let outTicks = 0;
  let captures = 0;
  let didSmallLoop = false;
  let sawEnemyTerr = false;
  let stoleEnemy = false;
  activeKey = 'KeyS';
  await page.keyboard.down('KeyS');

  const runStart = Date.now();
  while (Date.now() - runStart < 55000) {
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);

    // Mid-match ad resilience!
    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      log('mid_match_ad_detected_pausing');
      await releaseAll();
      const res = await waitUntilLiveAndMoving(page, box, 50000);
      log('mid_match_ad_resumed', { status: res.status });
      if (res.status !== 'live') break;
      continue;
    }

    if (inf.state === 'game_over_lose') {
      log('died_during_phase2', { captures, sawEnemyTerr, stoleEnemy });
      if (captures < 2) {
        await releaseAll();
        await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY');
        await sleep(3000);
        const res = await waitUntilLiveAndMoving(page, box, 50000);
        if (res.status !== 'live') break;
        activeKey = 'KeyW';
        outTicks = 0;
        continue;
      }
      break;
    }

    const onSafe = inf.counts.yellowTrail < 28 && inf.counts.yellowTerr > 600;
    const enemyColor =
      (inf.counts.purple > 110 && 'purple') ||
      (inf.counts.green > 110 && 'green') ||
      (inf.counts.red > 110 && 'red') ||
      null;

    if (enemyColor && !sawEnemyTerr) {
      sawEnemyTerr = true;
      await grabCanvas(page, box, 'screenshots/06-territory-capture/08_entering_enemy_territory.png');
      log('SAW_ENEMY_TERRITORY', { enemyColor, counts: inf.counts });
    }

    if (onSafe) {
      if (outTicks >= 3) {
        captures++;
        log('CAPTURE_COMPLETED', { captures, sawEnemyTerr, yellowTerr: inf.counts.yellowTerr });
        if (captures === 1) {
          await grabCanvas(page, box, 'screenshots/06-territory-capture/06_after_return_capture.png');
        } else if (!didSmallLoop) {
          didSmallLoop = true;
          await grabCanvas(page, box, 'screenshots/06-territory-capture/07_small_loop_captured.png');
        } else if (sawEnemyTerr && !stoleEnemy) {
          stoleEnemy = true;
          await grabCanvas(page, box, 'screenshots/06-territory-capture/09_after_stealing_enemy_territory.png');
          log('STOLE_ENEMY_TERRITORY_SUCCESS');
        } else {
          await grabCanvas(page, box, `screenshots/06-territory-capture/10_large_expansion_cap${captures}.png`);
        }
      }
      outTicks = 0;

      // Once safe after 1st capture, do a tight small loop, then hunt enemy territory!
      if (captures === 1 && !didSmallLoop) {
        await releaseAll();
        log('executing_tight_small_loop');
        await holdKeys(page, ['KeyW'], 350);
        await holdKeys(page, ['KeyD'], 420);
        await grabCanvas(page, box, 'screenshots/06-territory-capture/06b_small_loop_mid.png');
        await holdKeys(page, ['KeyS'], 520);
        await setDir('KeyA');
        outTicks = 4;
        continue;
      }

      // Otherwise steer toward nearest living enemy (red/green/purple) to steal enemy territory!
      const targets = ['green', 'purple', 'red']
        .map((c) => ({ c, e: inf.enemies[c] }))
        .filter((x) => x.e);
      if (targets.length > 0) {
        const t = targets[captures % targets.length].e;
        const dx = t.x - box.width * 0.5;
        const dy = t.y - box.height * 0.5;
        const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
        const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
        await setDir(opp[activeKey] === want1 ? want2 : want1);
      } else {
        await setDir(cw[activeKey] || 'KeyD');
      }
    } else {
      outTicks++;
      if (outTicks === 5 && captures === 1) {
        await grabCanvas(page, box, 'screenshots/05-trail-system/04_active_loop_curve.png');
      }
      // Steer home when yellowTerr is visible or after 8 ticks (or after stepping on enemy territory!)
      const shouldReturn =
        phase === 'return_first'
          ? inf.counts.yellowTerr > 250 || outTicks >= 10
          : outTicks >= 8 || (enemyColor && outTicks >= 4);

      if (shouldReturn) {
        if (inf.yellowTerrCenter) {
          const dx = inf.yellowTerrCenter.x - box.width * 0.5;
          const dy = inf.yellowTerrCenter.y - box.height * 0.5;
          const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
          const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
          await setDir(opp[activeKey] === want1 ? want2 : want1);
        } else if (outTicks % 4 === 0) {
          await setDir(cw[activeKey] || 'KeyS');
        }
      }
      if (phase === 'return_first' && captures >= 1) phase = 'expand';
    }

    if (stoleEnemy && captures >= 3) {
      log('all_session3_goals_achieved');
      break;
    }

    await sleep(165);
  }

  await releaseAll();
  await grabCanvas(page, box, 'screenshots/09-ui-hud/01_gameplay_hud_expanded.png');

  const video = page.video();
  const rawVideoPath = video ? await video.path() : null;
  await context.close();
  await browser.close();
  if (rawVideoPath && fs.existsSync(rawVideoPath)) {
    const dest = path.join(videosDir, `${SESSION}.webm`);
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
    fs.renameSync(rawVideoPath, dest);
    log('video_saved', { dest, durationMs: Date.now() - t0 });
  }
}

run().catch((err) => {
  console.error('Session 3B error:', err);
  log('fatal', { error: err.message });
  process.exit(1);
});
