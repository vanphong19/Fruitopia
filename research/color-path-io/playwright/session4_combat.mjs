import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const SESSION = '04_combat_opponents';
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

async function waitUntilLiveAndMoving(page, box, maxMs = 45000) {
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
          await sleep(120);
        }
        return { status: 'live', buf: buf2, info: info2 };
      }
    }
    await sleep(350);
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
  await sleep(7500);
  let live = await waitUntilLiveAndMoving(page, box, 50000);
  log('match4a_live', { status: live.status, counts: live.info?.counts });

  if (live.status === 'game_over_lose') {
    await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY');
    await sleep(1200);
    live = await waitUntilLiveAndMoving(page, box, 45000);
  }

  // === MATCH 4A: ISOLATED SELF-TRAIL COLLISION TEST ===
  log('exp_4A_self_trail_collision_start');
  await grabCanvas(page, box, 'screenshots/07-combat/01_self_trail_before_turn.png');
  // Turn East -> South -> West straight across our vertical trail!
  await holdKeys(page, ['KeyD'], 350);
  await grabCanvas(page, box, 'screenshots/07-combat/02_self_trail_curving_east.png');
  await holdKeys(page, ['KeyS'], 350);
  await grabCanvas(page, box, 'screenshots/07-combat/03_self_trail_curving_south.png');
  await page.keyboard.down('KeyA');
  for (let i = 1; i <= 5; i++) {
    await sleep(160);
    const b = await grabCanvas(page, box, `screenshots/07-combat/04_self_trail_hit_f0${i}.png`);
    const inf = analyzeFrame(b);
    log(`self_trail_hit_f0${i}`, { state: inf.state, yellowTrail: inf.counts.yellowTrail });
    if (inf.state === 'game_over_lose') break;
  }
  await page.keyboard.up('KeyA');

  // === MATCH 4B: ACTIVE ENEMY HUNTING, TRAIL CUTTING & COLLISION ===
  log('exp_4B_enemy_hunting_start');
  await sleep(500);
  await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY for 4B');
  await sleep(7500);
  live = await waitUntilLiveAndMoving(page, box, 65000);
  log('match4b_live', { status: live.status, counts: live.info?.counts });

  let activeKey = null;
  const opp = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' };
  const setDir = async (k) => {
    if (!k || activeKey === k) return;
    if (opp[activeKey] === k) return; // never 180 into own trail!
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

  let prevAlive = { red: true, green: true, purple: true };
  let encounterCount = 0;
  let enemyShotIdx = 1;
  let combatShotIdx = 1;

  // Run up to 2 hunting rounds so we maximize real enemy close-ups, trail cuts, and bot observations!
  for (let round = 1; round <= 2; round++) {
    log('hunt_round_start', { round });
    const roundStart = Date.now();
    // Alternate hunting priorities: Round 1 hunt Red (North) & Green (West); Round 2 hunt Purple (South) & Green (West)!
    const prio = round === 1 ? ['red', 'green', 'purple'] : ['purple', 'green', 'red'];
    activeKey = 'KeyW'; // spawn always moves North

    while (Date.now() - roundStart < 28000) {
      const b = await grabCanvas(page, box);
      const inf = analyzeFrame(b);
      if (inf.state === 'loading_or_ad' || inf.state === 'ad_or_transition') {
        log('mid_match_ad_detected_s4', { round });
        await releaseAll();
        const res = await waitUntilLiveAndMoving(page, box, 50000);
        if (res.status !== 'live') break;
        continue;
      }
      if (inf.state !== 'in_game') {
        log('hunt_round_ended', { round, state: inf.state });
        await grabCanvas(page, box, `screenshots/07-combat/09_round${round}_end_state.png`);
        break;
      }

      // Detect opponent eliminations!
      for (const c of ['red', 'green', 'purple']) {
        const aliveNow = inf.counts[c] > 0;
        if (prevAlive[c] && !aliveNow) {
          log('opponent_eliminated', { color: c, round, counts: inf.counts });
          await grabCanvas(page, box, `screenshots/07-combat/08_after_${c}_eliminated_r${round}.png`);
        }
        prevAlive[c] = aliveNow;
      }

      // Check if any opponent body/trail/territory is visually ON SCREEN (> 45 sampled px)
      const visibleEnemies = ['red', 'green', 'purple']
        .filter((c) => inf.counts[c] > 45 && inf.enemies[c])
        .sort((a, b2) => inf.counts[b2] - inf.counts[a]);

      if (visibleEnemies.length > 0) {
        const targetColor = visibleEnemies[0];
        const target = inf.enemies[targetColor];
        encounterCount++;
        if (encounterCount % 2 === 1 && enemyShotIdx <= 8) {
          await grabCanvas(page, box, `screenshots/08-enemies/0${enemyShotIdx}_enemy_${targetColor}_r${round}.png`);
          enemyShotIdx++;
        }
        if (inf.counts[targetColor] > 180 && combatShotIdx <= 6) {
          await grabCanvas(page, box, `screenshots/07-combat/0${4 + combatShotIdx}_close_combat_${targetColor}_r${round}.png`);
          combatShotIdx++;
        }
        // Steer aggressively toward visible enemy/trail!
        const dx = target.x - box.width * 0.5;
        const dy = target.y - box.height * 0.5;
        const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
        const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
        await setDir(opp[activeKey] === want1 ? want2 : want1);
        log('pursuing_visible_enemy', { targetColor, px: inf.counts[targetColor], dx: Math.round(dx), dy: Math.round(dy), dir: activeKey });
      } else {
        // Follow off-screen arrow toward priority living enemy!
        const chosen = prio.find((c) => inf.enemies[c]);
        if (chosen) {
          const t = inf.enemies[chosen];
          const dx = t.x - box.width * 0.5;
          const dy = t.y - box.height * 0.5;
          const want1 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'KeyD' : 'KeyA') : (dy > 0 ? 'KeyS' : 'KeyW');
          const want2 = Math.abs(dx) > Math.abs(dy) ? (dy > 0 ? 'KeyS' : 'KeyW') : (dx > 0 ? 'KeyD' : 'KeyA');
          await setDir(opp[activeKey] === want1 ? want2 : want1);
        }
      }
      await sleep(160);
    }

    await releaseAll();
    if (round === 1) {
      const check = analyzeFrame(await grabCanvas(page, box));
      if (check.state === 'game_over_lose') {
        await clickCanvasRel(page, box, 0.5, 0.68, 'RETRY for Hunt Round 2');
        await sleep(1500);
        await waitUntilLiveAndMoving(page, box, 45000);
        prevAlive = { red: true, green: true, purple: true };
      } else {
        // Still alive! Keep hunting in Round 2!
        log('survived_round1_continuing');
      }
    }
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
  console.error('Session 4 error:', err);
  log('fatal', { error: err.message });
  process.exit(1);
});
