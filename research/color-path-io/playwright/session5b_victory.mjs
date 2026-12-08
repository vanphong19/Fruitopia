import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const SESSION = '05b_victory_and_enemy_steal';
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

  // Wait for pre-roll ad to complete cleanly on Match 1 (NO retry!)
  await sleep(7500);
  const live = await waitUntilLiveAndMoving(page, box, 65000);
  log('match_live', { status: live.status, counts: live.info?.counts });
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

  // Step 1: Immediately return to starting base cleanly (East 500ms -> South until base in sight -> West)
  await setDir('KeyD');
  await sleep(500);
  await setDir('KeyS');
  for (let i = 0; i < 22; i++) {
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

  // Wait for Capture #1 to land safely inside our yellow territory
  let landed = false;
  for (let i = 0; i < 12; i++) {
    await sleep(150);
    const inf = analyzeFrame(await grabCanvas(page, box));
    if (inf.state === 'in_game' && inf.counts.yellowTrail < 25 && inf.counts.yellowTerr > 1500) {
      landed = true;
      log('capture1_landed', { yellowTerr: inf.counts.yellowTerr });
      break;
    }
  }

  // Step 2: Safe rhythmic territory expansion & survival loop up to 110s!
  // Stay mostly safe inside our giant #1 yellow territory, making small/medium bites on its edges
  // and waiting out / trapping remaining bots until all 4 are KILLED! (or we steal enemy territory!)
  let totalCaptures = landed ? 1 : 0;
  let outTicks = 0;
  let safeTicks = 0;
  let sawEnemyTerr = false;
  let stoleEnemy = false;
  let prevAlive = 4;
  let nextTurnTick = 4;
  const startPlay = Date.now();
  let lastSnapshot = Date.now();

  while (Date.now() - startPlay < 115000) {
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);

    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      log('mid_ad_pausing');
      await releaseAll();
      const res = await waitUntilLiveAndMoving(page, box, 60000);
      if (res.status !== 'live') break;
      continue;
    }

    if (inf.state !== 'in_game') {
      log('MATCH_ENDED_STATE', {
        state: inf.state,
        elapsedSec: Math.round((Date.now() - startPlay) / 1000),
        totalCaptures,
        ratios: inf.ratios,
        counts: inf.counts,
      });
      await grabCanvas(
        page,
        box,
        inf.state === 'game_over_lose'
          ? 'screenshots/10-game-over/03_s5b_defeat.png'
          : 'screenshots/10-game-over/03_s5b_VICTORY_SCREEN.png'
      );
      break;
    }

    // Count remaining living opponents by arrows/clusters (note: cyan void can be >2500)
    const aliveList = ['red', 'green', 'purple', 'cyan'].filter((c) => {
      if (c === 'cyan') return inf.counts.cyan > 5 && inf.counts.cyan < 3500;
      return inf.counts[c] > 0;
    });

    if (aliveList.length !== prevAlive && aliveList.length < prevAlive) {
      log('OPPONENTS_LEFT', { remaining: aliveList.length, aliveList, totalCaptures, elapsedSec: Math.round((Date.now() - startPlay) / 1000) });
      await grabCanvas(page, box, `screenshots/09-ui-hud/03_s5b_${aliveList.length}opponents_left.png`);
      prevAlive = aliveList.length;
    }

    if (Date.now() - lastSnapshot > 20000) {
      lastSnapshot = Date.now();
      await grabCanvas(page, box, `screenshots/12-visual-details/02_s5b_${Math.round((Date.now() - startPlay) / 1000)}s.png`);
    }

    // Detect stepping onto enemy territory (purple/green/red)
    const enemyOnScreen = inf.counts.purple > 130 || inf.counts.green > 130 || inf.counts.red > 130;
    if (enemyOnScreen && !sawEnemyTerr) {
      sawEnemyTerr = true;
      await grabCanvas(page, box, 'screenshots/06-territory-capture/08_carving_enemy_territory.png');
      log('CARVING_ENEMY_TERRITORY', { counts: inf.counts });
    }

    const onSafe = inf.counts.yellowTrail < 28 && inf.counts.yellowTerr > 800;
    if (onSafe) {
      if (outTicks >= 3) {
        totalCaptures++;
        log('CAPTURE_OK', { totalCaptures, yellowTerr: inf.counts.yellowTerr, sawEnemyTerr });
        if (totalCaptures === 2) {
          await grabCanvas(page, box, 'screenshots/06-territory-capture/06_small_loop_captured.png');
        } else if (totalCaptures === 4) {
          await grabCanvas(page, box, 'screenshots/06-territory-capture/07_large_territory_expanded.png');
        }
        if (sawEnemyTerr && !stoleEnemy) {
          stoleEnemy = true;
          await grabCanvas(page, box, 'screenshots/06-territory-capture/09_enemy_territory_stolen.png');
          log('ENEMY_TERRITORY_STOLEN');
        }
      }
      outTicks = 0;
      safeTicks++;
      // Orbit comfortably inside our safe yellow base, stepping out briefly for clean compact bites!
      if (safeTicks % 5 === 0) {
        await setDir(cw[activeKey] || 'KeyD');
      }
    } else {
      safeTicks = 0;
      outTicks++;
      // Compact safe bites (never giant wraparound loops!): turn after 3 ticks, steer back into yellowTerrCenter after 5 ticks!
      if (outTicks === 3) {
        await setDir(cw[activeKey] || 'KeyS');
      } else if (outTicks >= 5 || enemyOnScreen || inf.counts.cyan > 2500) {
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

    await sleep(165);
  }

  await releaseAll();
  await grabCanvas(page, box, 'screenshots/09-ui-hud/04_s5b_final_hud.png');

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
  console.error('Session 5B error:', err);
  log('fatal', { error: err.message });
  process.exit(1);
});
