import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const SESSION = '04b_combat_trail_rule_test';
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

async function waitUntilLiveAndMoving(page, box, maxMs = 60000) {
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
  let live = await waitUntilLiveAndMoving(page, box, 60000);
  log('live_testA', { status: live.status, counts: live.info?.counts });

  // === TEST A: RUN STRAIGHT NORTH DIRECTLY ACROSS ROBBY'S RED TRAIL (NO SELF-TURN!) ===
  // Notice from 02_self_trail_curving_east.png: ROBBY's red base & trail are literally 0.8s straight NORTH of our post-ad spot!
  // We press ZERO turns (keep moving straight North), wait until red > 80 appears on screen, and burst-capture EVERY 120ms!
  log('testA_straight_north_into_red_trail');
  let sawRed = false;
  let redShot = 0;
  const startA = Date.now();
  while (Date.now() - startA < 14000) {
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);
    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      await waitUntilLiveAndMoving(page, box, 50000);
      continue;
    }
    if (inf.counts.red > 50 || sawRed) {
      sawRed = true;
      redShot++;
      if (redShot <= 12) {
        await grabCanvas(page, box, `screenshots/07-combat/testA_red_cross_f${String(redShot).padStart(2, '0')}.png`);
      }
      log(`testA_f${redShot}`, { state: inf.state, red: inf.counts.red, yellowTrail: inf.counts.yellowTrail });
    }
    if (inf.state === 'game_over_lose') {
      log('testA_player_died');
      break;
    }
    if (sawRed && inf.counts.red === 0 && redShot >= 2) {
      log('testA_RED_ELIMINATED_PLAYER_SURVIVED', { redShot });
      await sleep(300);
      await grabCanvas(page, box, `screenshots/07-combat/testA_after_red_killed.png`);
      break;
    }
    await sleep(110);
  }

  // === TEST B: STEER TOWARD GREEN (JENNY) AND CROSS HER TRAIL CLEANLY IN STRAIGHT LINE ===
  let cur = analyzeFrame(await grabCanvas(page, box));
  if (cur.state === 'game_over_lose') {
    await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY for Test B');
    await sleep(7500);
    await waitUntilLiveAndMoving(page, box, 60000);
  }

  log('testB_seek_green_or_purple_trail_clean_cross');
  const opp = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' };
  let activeKey = 'KeyW';
  const setDir = async (k) => {
    if (!k || activeKey === k || opp[activeKey] === k) return;
    if (activeKey) await page.keyboard.up(activeKey);
    activeKey = k;
    await page.keyboard.down(k);
  };

  let greenShot = 0;
  let prevGreen = true;
  let prevPurple = true;
  const startB = Date.now();
  while (Date.now() - startB < 25000) {
    const b = await grabCanvas(page, box);
    const inf = analyzeFrame(b);
    if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
      if (activeKey) await page.keyboard.up(activeKey);
      activeKey = null;
      await waitUntilLiveAndMoving(page, box, 50000);
      continue;
    }
    if (inf.state === 'game_over_lose') {
      await grabCanvas(page, box, 'screenshots/07-combat/testB_end_lose.png');
      log('testB_player_died');
      break;
    }

    if (prevGreen && inf.counts.green === 0) {
      log('testB_GREEN_ELIMINATED');
      await grabCanvas(page, box, 'screenshots/07-combat/testB_green_eliminated.png');
      prevGreen = false;
    }
    if (prevPurple && inf.counts.purple === 0) {
      log('testB_PURPLE_ELIMINATED');
      await grabCanvas(page, box, 'screenshots/07-combat/testB_purple_eliminated.png');
      prevPurple = false;
    }

    // Focus on Jenny (green) first, then Paul (purple)
    const targetColor = inf.enemies.green ? 'green' : inf.enemies.purple ? 'purple' : null;
    if (targetColor) {
      const t = inf.enemies[targetColor];
      if (inf.counts[targetColor] > 55 && greenShot < 10) {
        greenShot++;
        await grabCanvas(page, box, `screenshots/07-combat/testB_${targetColor}_f${String(greenShot).padStart(2, '0')}.png`);
        log(`testB_encounter_${targetColor}`, { px: inf.counts[targetColor], x: t.x, y: t.y });
      }
      const dx = t.x - box.width * 0.5;
      const dy = t.y - box.height * 0.5;
      // Only steer when far or clearly off-axis so we NEVER self-turn into own trail!
      if (Math.abs(dx) > 45 || Math.abs(dy) > 45) {
        const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
        const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
        await setDir(opp[activeKey] === want1 ? want2 : want1);
      }
    }
    await sleep(140);
  }
  if (activeKey) await page.keyboard.up(activeKey);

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
  console.error('Session 4B error:', err);
  log('fatal', { error: err.message });
  process.exit(1);
});
