import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const SESSION = '08_enemy_steal_and_victory';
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

async function waitUntilLiveAndMoving(page, box, maxMs = 65000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const buf1 = await grabCanvas(page, box);
    const info1 = analyzeFrame(buf1);
    if (info1.state === 'game_over_lose') return { status: 'game_over_lose', buf: buf1, info: info1 };
    if (info1.state === 'in_game') {
      await sleep(260);
      const buf2 = await grabCanvas(page, box);
      const diff = frameDiffPct(buf1, buf2);
      const info2 = analyzeFrame(buf2);
      if (info2.state === 'in_game') {
        if (diff < 0.25) {
          log('unpause_click', { diff });
          await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5, { delay: 50 });
          await sleep(120);
        }
        return { status: 'live', buf: buf2, info: info2 };
      }
    }
    await sleep(400);
  }
  return { status: 'timeout' };
}

async function clickCanvasRel(page, box, rx, ry, desc = '') {
  const x = Math.round(box.x + box.width * rx);
  const y = Math.round(box.y + box.height * ry);
  log('click_canvas', { rx, ry, x, y, desc });
  await page.mouse.click(x, y, { delay: 80 });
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

  await sleep(7500);
  let live = await waitUntilLiveAndMoving(page, box, 65000);
  log('match_live', { status: live.status, counts: live.info?.counts });
  if (live.status === 'game_over_lose') {
    await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY from initial ad defeat');
    await sleep(4500);
    live = await waitUntilLiveAndMoving(page, box, 65000);
    log('match_live_after_retry', { status: live.status, counts: live.info?.counts });
  }
  if (live.status !== 'live') throw new Error('Not live: ' + live.status);

  const opp = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' };
  const cw = { KeyW: 'KeyD', KeyD: 'KeyS', KeyS: 'KeyA', KeyA: 'KeyW' };
  let activeKey = 'KeyW';
  const setDir = async (k) => {
    if (!k || activeKey === k || opp[activeKey] === k) return;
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

  // === STEP 1: CAPTURE #1 (CLEAN LARGE VERTICAL COLUMN) ===
  await setDir('KeyD');
  await sleep(480);
  await setDir('KeyS');
  for (let i = 0; i < 24; i++) {
    await sleep(140);
    const inf = analyzeFrame(await grabCanvas(page, box));
    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      await releaseAll();
      await waitUntilLiveAndMoving(page, box, 60000);
      await setDir('KeyS');
      continue;
    }
    if (inf.state !== 'in_game') break;
    if (inf.counts.yellowTerr > 250 && inf.yellowTerrCenter && inf.yellowTerrCenter.y <= box.height * 0.62) {
      await setDir('KeyA');
      break;
    }
  }
  for (let i = 0; i < 12; i++) {
    await sleep(140);
    const inf = analyzeFrame(await grabCanvas(page, box));
    if (inf.state === 'in_game' && inf.counts.yellowTrail < 25 && inf.counts.yellowTerr > 1500) {
      log('CAPTURE_1_DONE', { yellowTerr: inf.counts.yellowTerr });
      break;
    }
  }

  // === STEP 2: SMALL LOOP CAPTURE (WEST SIDE) ===
  // Currently heading West across our yellow base. Keep going West until we just exit, then tight small loop (North 450ms -> East back in)!
  log('step2_small_loop_attempt');
  let exitedForSmall = false;
  let smallCaptured = false;
  for (let i = 0; i < 20; i++) {
    await sleep(140);
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);
    if (inf.state !== 'in_game') break;
    if (!exitedForSmall && inf.counts.yellowTrail > 40) {
      exitedForSmall = true;
      await sleep(220);
      await grabCanvas(page, box, 'screenshots/06-territory-capture/06_small_loop_exited.png');
      await setDir('KeyW');
      await sleep(420);
      await grabCanvas(page, box, 'screenshots/06-territory-capture/07_small_loop_before_close.png');
      await setDir('KeyD');
    } else if (exitedForSmall && inf.counts.yellowTrail < 25 && inf.counts.yellowTerr > 1500) {
      smallCaptured = true;
      await grabCanvas(page, box, 'screenshots/06-territory-capture/08_small_loop_after_capture.png');
      log('SMALL_LOOP_CAPTURED', { yellowTerr: inf.counts.yellowTerr });
      break;
    }
  }

  // === STEP 3: STAY SAFE & EXPAND + ATTEMPT TO STEAL ENEMY TERRITORY + SURVIVE TO VICTORY! ===
  log('step3_safe_patrol_steal_and_victory_watch');
  let totalCaptures = (smallCaptured ? 2 : 1);
  let outTicks = 0;
  let safeTicks = 0;
  let sawEnemyTerr = false;
  let stoleEnemy = false;
  let prevAlive = 4;
  const startWatch = Date.now();
  let lastDetailShot = Date.now();

  while (Date.now() - startWatch < 110000) {
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);

    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      log('possible_victory_or_ad', { ratios: inf.ratios, counts: inf.counts });
      await grabCanvas(page, box, 'screenshots/10-game-over/03_s8_non_ingame_screen.png');
      await releaseAll();
      // Wait 5s to see if it's an ad that resumes or a permanent Victory screen!
      const res = await waitUntilLiveAndMoving(page, box, 15000);
      if (res.status !== 'live') {
        log('s8_ended_in_special_screen', { status: res.status });
        await grabCanvas(page, box, 'screenshots/10-game-over/04_s8_victory_confirmed_or_final.png');
        break;
      }
      continue;
    }

    if (inf.state === 'game_over_lose') {
      log('s8_defeated', { elapsedSec: Math.round((Date.now() - startWatch) / 1000), totalCaptures });
      await grabCanvas(page, box, 'screenshots/10-game-over/03_s8_defeat.png');
      break;
    }

    if (inf.state === 'game_over_win_or_menu') {
      log('VICTORY_SCREEN_DETECTED', { elapsedSec: Math.round((Date.now() - startWatch) / 1000), totalCaptures });
      await grabCanvas(page, box, 'screenshots/10-game-over/03_VICTORY_SCREEN.png');
      break;
    }

    // Track enemy presence & living bots (check red/green/purple arrows/territories; cyan < 3500)
    const aliveList = ['red', 'green', 'purple', 'cyan'].filter((c) => {
      if (c === 'cyan') return inf.counts.cyan > 5 && inf.counts.cyan < 3500;
      return inf.counts[c] > 0;
    });

    if (aliveList.length < prevAlive) {
      prevAlive = aliveList.length;
      log('ALIVE_DROPPED', { remaining: prevAlive, aliveList, totalCaptures, elapsedSec: Math.round((Date.now() - startWatch) / 1000) });
      await grabCanvas(page, box, `screenshots/09-ui-hud/05_s8_${prevAlive}opponents_left.png`);
    }

    // Detect if we entered an enemy territory (red/green/purple > 120)
    const onEnemyTerr = inf.counts.red > 120 || inf.counts.green > 120 || inf.counts.purple > 120;
    if (onEnemyTerr && !sawEnemyTerr) {
      sawEnemyTerr = true;
      await grabCanvas(page, box, 'screenshots/06-territory-capture/09_on_enemy_territory_before_steal.png');
      log('ENTERED_ENEMY_TERRITORY', { counts: inf.counts });
    }

    const onSafe = inf.counts.yellowTrail < 25 && inf.counts.yellowTerr > 900;
    if (onSafe) {
      if (outTicks >= 2) {
        totalCaptures++;
        log('SAFE_CAPTURE', { totalCaptures, yellowTerr: inf.counts.yellowTerr, alive: prevAlive });
        if (sawEnemyTerr && !stoleEnemy) {
          stoleEnemy = true;
          await grabCanvas(page, box, 'screenshots/06-territory-capture/10_after_stealing_enemy_territory.png');
          log('STOLE_ENEMY_TERRITORY_COMPLETE');
        }
        if (totalCaptures === 3 || totalCaptures === 6) {
          await grabCanvas(page, box, `screenshots/12-visual-details/01_expanded_territory_cap${totalCaptures}.png`);
        }
      }
      outTicks = 0;
      safeTicks++;
      // Orbit smoothly inside our own giant yellow base so we stay virtually invincible!
      // Every 3 safe ticks steer back toward yellowTerrCenter (gentle spiral inside home base),
      // with brief safe edge bites!
      if (safeTicks % 3 === 0 && inf.yellowTerrCenter) {
        const dx = inf.yellowTerrCenter.x - box.width * 0.5;
        const dy = inf.yellowTerrCenter.y - box.height * 0.5;
        if (Math.hypot(dx, dy) > 45) {
          const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
          const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
          await setDir(opp[activeKey] === want1 ? want2 : want1);
        } else {
          await setDir(cw[activeKey] || 'KeyS');
        }
      }
    } else {
      safeTicks = 0;
      outTicks++;
      // Immediately curve back into our yellow territory after just 2-3 ticks outside (ultra safe!)
      if (outTicks >= 2) {
        if (inf.yellowTerrCenter) {
          const dx = inf.yellowTerrCenter.x - box.width * 0.5;
          const dy = inf.yellowTerrCenter.y - box.height * 0.5;
          const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
          const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
          await setDir(opp[activeKey] === want1 ? want2 : want1);
        } else if (outTicks % 3 === 0) {
          await setDir(cw[activeKey] || 'KeyS');
        }
      }
    }

    if (Date.now() - lastDetailShot > 22000) {
      lastDetailShot = Date.now();
      await grabCanvas(page, box, `screenshots/12-visual-details/02_survival_${Math.round((Date.now() - startWatch) / 1000)}s.png`);
    }

    await sleep(160);
  }

  await releaseAll();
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
  console.error('Session 8 error:', err);
  log('fatal', { error: err.message });
  process.exit(1);
});
