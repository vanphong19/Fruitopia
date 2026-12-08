import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const SESSION = '05_progression_victory';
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

async function holdKeys(page, keys, ms) {
  for (const k of keys) await page.keyboard.down(k);
  await sleep(ms);
  for (const k of keys) await page.keyboard.up(k);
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

  // === PART 1: CLEAN PERPENDICULAR CROSSING OF ROBBY'S RED TRAIL ===
  await sleep(7500);
  let live = await waitUntilLiveAndMoving(page, box, 65000);
  log('part1_live', { status: live.status, counts: live.info?.counts });

  if (live.status === 'live') {
    log('part1_perpendicular_red_trail_test');
    // Offset slightly East (550ms) then head straight North cleanly into ROBBY's diagonal red trail!
    await holdKeys(page, ['KeyD'], 550);
    await page.keyboard.down('KeyW');
    let shotN = 0;
    const sStart = Date.now();
    while (Date.now() - sStart < 8000) {
      const b = await grabCanvas(page, box);
      const inf = analyzeFrame(b);
      if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
        await page.keyboard.up('KeyW');
        await waitUntilLiveAndMoving(page, box, 60000);
        await page.keyboard.down('KeyW');
        continue;
      }
      if (inf.counts.red > 45 || shotN > 0) {
        shotN++;
        if (shotN <= 10) {
          await grabCanvas(page, box, `screenshots/07-combat/10_perp_red_trail_f${String(shotN).padStart(2, '0')}.png`);
        }
        log(`perp_red_f${shotN}`, { state: inf.state, red: inf.counts.red, yellowTrail: inf.counts.yellowTrail });
        if (inf.state === 'game_over_lose' || (shotN >= 2 && inf.counts.red === 0)) {
          await sleep(250);
          await grabCanvas(page, box, `screenshots/07-combat/11_perp_red_trail_outcome.png`);
          break;
        }
      }
      await sleep(110);
    }
    await page.keyboard.up('KeyW');
  }

  // === PART 2: FULL EXTENDED SURVIVAL, TERRITORY DOMINATION, & VICTORY ATTEMPT ===
  let checkEnd = analyzeFrame(await grabCanvas(page, box));
  if (checkEnd.state === 'game_over_lose') {
    await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY for Victory/Progression Match');
    await sleep(7500);
    await waitUntilLiveAndMoving(page, box, 65000);
  }

  log('part2_progression_and_victory_attempt_start');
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

  // Immediately loop East -> South -> West safely back into our starting yellow circle!
  await setDir('KeyD');
  await sleep(450);
  await setDir('KeyS');
  for (let i = 0; i < 18; i++) {
    await sleep(140);
    const inf = analyzeFrame(await grabCanvas(page, box));
    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      await releaseAll();
      await waitUntilLiveAndMoving(page, box, 60000);
      await setDir('KeyS');
      continue;
    }
    if (inf.state !== 'in_game') break;
    if (inf.counts.yellowTerr > 250 && inf.yellowTerrCenter && inf.yellowTerrCenter.y <= box.height * 0.64) {
      await setDir('KeyA');
      break;
    }
  }

  let outTicks = 0;
  let totalCaptures = 0;
  let prevAliveCount = 4;
  let sawEnemySteal = false;
  let lastProgressShot = Date.now();
  const matchStart = Date.now();

  while (Date.now() - matchStart < 95000) {
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);

    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      log('part2_mid_ad');
      await releaseAll();
      const res = await waitUntilLiveAndMoving(page, box, 65000);
      if (res.status !== 'live') break;
      continue;
    }

    if (inf.state !== 'in_game') {
      log('part2_match_ended', { state: inf.state, totalCaptures, elapsedSec: Math.round((Date.now() - matchStart) / 1000), ratios: inf.ratios });
      await grabCanvas(
        page,
        box,
        inf.state === 'game_over_lose'
          ? 'screenshots/10-game-over/03_s5_progression_lose.png'
          : 'screenshots/10-game-over/03_s5_VICTORY_OR_END.png'
      );
      break;
    }

    // Track living opponents from non-zero off-screen arrows / clusters
    const aliveColors = ['red', 'green', 'purple', 'cyan'].filter((c) => {
      if (c === 'cyan') return inf.counts.cyan > 5 && inf.counts.cyan < 4500;
      return inf.counts[c] > 0;
    });

    if (aliveColors.length < prevAliveCount) {
      log('opponents_remaining_changed', { remaining: aliveColors.length, aliveColors, totalCaptures, yellowTerr: inf.counts.yellowTerr });
      await grabCanvas(page, box, `screenshots/09-ui-hud/02_progression_${aliveColors.length}opponents_left.png`);
      prevAliveCount = aliveColors.length;
    }

    if (Date.now() - lastProgressShot > 15000) {
      lastProgressShot = Date.now();
      await grabCanvas(page, box, `screenshots/09-ui-hud/03_progression_${Math.round((Date.now() - matchStart) / 1000)}s.png`);
    }

    // Detect if we entered an enemy's colored territory (purple/green/red)
    const onEnemyTerr = inf.counts.purple > 140 || inf.counts.green > 140 || inf.counts.red > 140;
    if (onEnemyTerr && !sawEnemySteal) {
      sawEnemySteal = true;
      await grabCanvas(page, box, 'screenshots/06-territory-capture/08_carving_enemy_territory.png');
      log('carving_enemy_territory', { counts: inf.counts });
    }

    // Check if near outer cyan void (cyan > 2500 -> turn safely back toward yellowTerrCenter!)
    const nearVoid = inf.counts.cyan > 2500;
    const onSafe = inf.counts.yellowTrail < 28 && inf.counts.yellowTerr > 450;

    if (onSafe) {
      if (outTicks >= 3) {
        totalCaptures++;
        log('SAFE_CAPTURE', { totalCaptures, yellowTerr: inf.counts.yellowTerr, alive: aliveColors.length });
        if (totalCaptures === 2 || totalCaptures === 4 || totalCaptures === 7) {
          await grabCanvas(page, box, `screenshots/12-visual-details/01_expanded_territory_cap${totalCaptures}.png`);
        }
        if (sawEnemySteal && totalCaptures >= 2) {
          await grabCanvas(page, box, 'screenshots/06-territory-capture/09_after_enemy_territory_stolen.png');
          sawEnemySteal = false; // captured!
        }
      }
      outTicks = 0;
      // Rotate exit directions safely to grow a massive territory around center
      const dirs = ['KeyD', 'KeyS', 'KeyA', 'KeyW'];
      const want = dirs[totalCaptures % 4];
      await setDir(opp[activeKey] === want ? cw[activeKey] : want);
    } else {
      outTicks++;
      // Very safe compact/medium loops so we survive long, build massive #1 territory, and outlast bots!
      if (nearVoid || outTicks >= 6 || onEnemyTerr) {
        if (inf.yellowTerrCenter) {
          const dx = inf.yellowTerrCenter.x - box.width * 0.5;
          const dy = inf.yellowTerrCenter.y - box.height * 0.5;
          const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
          const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
          await setDir(opp[activeKey] === want1 ? want2 : want1);
        } else if (outTicks % 3 === 0) {
          await setDir(cw[activeKey] || 'KeyS');
        }
      } else if (outTicks === 3) {
        await setDir(cw[activeKey] || 'KeyS');
      }
    }

    await sleep(165);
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
  console.error('Session 5 error:', err);
  log('fatal', { error: err.message });
  process.exit(1);
});
