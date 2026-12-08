import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { analyzeFrame, frameDiffPct } from './png_vision.mjs';

const URL = 'https://jumpcade.com/game/color-path-io?utm_source=chatgpt.com';
const rootDir = path.resolve(process.cwd(), 'research', 'color-path-io');
const videosDir = path.join(rootDir, 'videos');
const logsDir = path.join(rootDir, 'playwright', 'logs');
fs.mkdirSync(videosDir, { recursive: true });
fs.mkdirSync(logsDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findCanvas(page) {
  for (const f of page.frames()) {
    if (f === page.mainFrame()) continue;
    try {
      const loc = f.locator('canvas').first();
      if ((await loc.count()) > 0) {
        const box = await loc.boundingBox({ timeout: 1000 });
        if (box && box.width >= 100 && box.height >= 100) return { frame: f, loc, box };
      }
    } catch {}
  }
  return null;
}

async function touchTap(cdp, x, y) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: Math.round(x), y: Math.round(y), id: 1 }],
  });
  await sleep(70);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

async function touchSwipe(cdp, x1, y1, x2, y2, moveMs = 220, holdMs = 450) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: Math.round(x1), y: Math.round(y1), id: 1 }],
  });
  const steps = Math.max(4, Math.round(moveMs / 25));
  for (let s = 1; s <= steps; s++) {
    const nx = Math.round(x1 + ((x2 - x1) * s) / steps);
    const ny = Math.round(y1 + ((y2 - y1) * s) / steps);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: nx, y: ny, id: 1 }],
    });
    await sleep(Math.round(moveMs / steps));
  }
  if (holdMs > 0) await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

async function runMobileConfig({ sessionName, width, height, prefix, playTouchLoop }) {
  const logFile = path.join(logsDir, `${sessionName}.jsonl`);
  if (fs.existsSync(logFile)) fs.unlinkSync(logFile);
  let t0 = Date.now();
  const log = (type, data = {}) => {
    const row = { ts: new Date().toISOString(), t_ms: Date.now() - t0, type, ...data };
    fs.appendFileSync(logFile, JSON.stringify(row) + '\n');
    console.log(`[${sessionName} ${(row.t_ms / 1000).toFixed(2)}s] ${type}`, JSON.stringify(data));
  };

  const browser = await chromium.launch({
    headless: false,
    args: ['--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required'],
  });
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    recordVideo: { dir: videosDir, size: { width, height } },
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  t0 = Date.now();
  log('session_start', { width, height });

  const saveShot = async (relPath, clip = null) => {
    const full = path.join(rootDir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const buf = await page.screenshot({ path: full, clip: clip || undefined });
    log('screenshot', { path: relPath, clip });
    return buf;
  };

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(1800);
  await saveShot(`screenshots/11-mobile/${prefix}_01_landing.png`);

  // Find and tap "Click to Play Instantly" button using Playwright's native tap()
  const playBtn = page.getByRole('button', { name: /click to play/i }).first();
  if (await playBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
    await playBtn.scrollIntoViewIfNeeded();
    await sleep(300);
    await playBtn.tap({ force: true });
    log('tapped_play_instantly');
  } else {
    // Fallback: click text "Click to Play Instantly"
    const alt = page.getByText(/click to play/i).first();
    if (await alt.isVisible({ timeout: 3000 }).catch(() => false)) {
      await alt.scrollIntoViewIfNeeded();
      await alt.tap({ force: true });
      log('tapped_play_instantly_alt');
    }
  }

  // Wait for canvas
  let canvas = null;
  for (let i = 0; i < 40; i++) {
    canvas = await findCanvas(page);
    if (canvas) break;
    await sleep(500);
  }
  if (!canvas) {
    log('canvas_not_found');
  } else {
    // Scroll iframe nicely into view
    await page.evaluate(() => {
      const f = Array.from(document.querySelectorAll('iframe')).find((el) => /gamemonetize/i.test(el.src || ''));
      if (f) f.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await sleep(400);
    canvas = await findCanvas(page);
    const box = canvas.box;
    log('canvas_found', { box, aspect: +(box.width / box.height).toFixed(3) });

    // Wait for main menu (up to 20s)
    for (let i = 0; i < 40; i++) {
      const buf = await page.screenshot({
        clip: {
          x: Math.max(0, Math.floor(box.x)),
          y: Math.max(0, Math.floor(box.y)),
          width: Math.min(width - Math.max(0, Math.floor(box.x)), Math.floor(box.width)),
          height: Math.min(height - Math.max(0, Math.floor(box.y)), Math.floor(box.height)),
        },
      });
      const inf = analyzeFrame(buf);
      if (inf.state === 'main_menu') {
        log('main_menu_detected');
        break;
      }
      await sleep(500);
    }

    await saveShot(`screenshots/11-mobile/${prefix}_02_main_menu_viewport.png`);

    if (playTouchLoop) {
      // Tap START button via touch!
      const sx = box.x + box.width * 0.5;
      const sy = box.y + box.height * 0.715;
      log('tapping_start', { sx, sy });
      await touchTap(cdp, sx, sy);
      await sleep(600);
      await saveShot(`screenshots/11-mobile/${prefix}_03_match_start_touch.png`);

      // Wait for pre-roll ad to complete and gameplay to be live
      await sleep(7500);
      const clip = {
        x: Math.max(0, Math.floor(box.x)),
        y: Math.max(0, Math.floor(box.y)),
        width: Math.min(width - Math.max(0, Math.floor(box.x)), Math.floor(box.width)),
        height: Math.min(height - Math.max(0, Math.floor(box.y)), Math.floor(box.height)),
      };
      let live = false;
      const wStart = Date.now();
      while (Date.now() - wStart < 55000) {
        const b1 = await page.screenshot({ clip });
        const i1 = analyzeFrame(b1);
        if (i1.state === 'in_game') {
          await sleep(280);
          const b2 = await page.screenshot({ clip });
          const d = frameDiffPct(b1, b2);
          if (d < 0.25) {
            await touchTap(cdp, box.x + box.width * 0.5, box.y + box.height * 0.5);
            await sleep(150);
          }
          live = true;
          log('mobile_gameplay_live', { counts: i1.counts });
          break;
        }
        await sleep(450);
      }

      if (live) {
        const cx = box.x + box.width * 0.5;
        const cy = box.y + box.height * 0.65;
        await saveShot(`screenshots/11-mobile/${prefix}_04_gameplay_before_touch_swipe.png`, clip);
        // Perform real touch swipe RIGHT (East)
        log('touch_swipe_east');
        await touchSwipe(cdp, cx, cy, cx + box.width * 0.32, cy, 200, 500);
        await saveShot(`screenshots/11-mobile/${prefix}_05_after_touch_swipe_east.png`, clip);
        // Perform real touch swipe DOWN (South)
        log('touch_swipe_south');
        await touchSwipe(cdp, cx, cy, cx, cy + box.height * 0.18, 200, 650);
        await saveShot(`screenshots/11-mobile/${prefix}_06_after_touch_swipe_south.png`, clip);
        // Perform real touch swipe LEFT (West)
        log('touch_swipe_west');
        await touchSwipe(cdp, cx, cy, cx - box.width * 0.32, cy, 200, 650);
        await saveShot(`screenshots/11-mobile/${prefix}_07_after_touch_swipe_west.png`, clip);
      }
    }
  }

  const video = page.video();
  const rawVideoPath = video ? await video.path() : null;
  await context.close();
  await browser.close();
  if (rawVideoPath && fs.existsSync(rawVideoPath)) {
    const dest = path.join(videosDir, `${sessionName}.webm`);
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
    fs.renameSync(rawVideoPath, dest);
    log('video_saved', { dest, durationMs: Date.now() - t0 });
  }
}

async function main() {
  // 1. Mobile Portrait 390x844 (full touch gameplay!)
  await runMobileConfig({
    sessionName: '06_mobile_portrait',
    width: 390,
    height: 844,
    prefix: 'portrait',
    playTouchLoop: true,
  });
  // 2. Mobile Landscape 844x390 (orientation & usability verification!)
  await runMobileConfig({
    sessionName: '07_mobile_landscape',
    width: 844,
    height: 390,
    prefix: 'landscape',
    playTouchLoop: true,
  });
}

main().catch((err) => {
  console.error('Mobile session error:', err);
  process.exit(1);
});
