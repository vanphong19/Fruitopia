import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

function parseArgs(argv) {
  const args = {
    session: 'session1',
    width: 1920,
    height: 1080,
    mobile: false,
    headless: false,
    channel: '',
    videoWidth: 0,
    videoHeight: 0,
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--session') args.session = argv[++i];
    else if (k === '--width') args.width = Number(argv[++i]);
    else if (k === '--height') args.height = Number(argv[++i]);
    else if (k === '--mobile') args.mobile = true;
    else if (k === '--headless') args.headless = true;
    else if (k === '--channel') args.channel = argv[++i];
    else if (k === '--video-width') args.videoWidth = Number(argv[++i]);
    else if (k === '--video-height') args.videoHeight = Number(argv[++i]);
  }
  if (!args.videoWidth || !args.videoHeight) {
    if (args.width >= 1280) {
      args.videoWidth = 1280;
      args.videoHeight = Math.round((1280 * args.height) / args.width);
    } else {
      args.videoWidth = args.width;
      args.videoHeight = args.height;
    }
  }
  return args;
}

const args = parseArgs(process.argv);
const rootDir = path.resolve(process.cwd(), 'research', 'color-path-io');
const videosDir = path.join(rootDir, 'videos');
const logsDir = path.join(rootDir, 'playwright', 'logs');
const ipcDir = path.join(rootDir, 'playwright', 'ipc', args.session);

fs.mkdirSync(videosDir, { recursive: true });
fs.mkdirSync(logsDir, { recursive: true });
fs.mkdirSync(ipcDir, { recursive: true });

const cmdFile = path.join(ipcDir, 'cmd.json');
const resFile = path.join(ipcDir, 'res.json');
const readyFile = path.join(ipcDir, 'ready.json');
const logFile = path.join(logsDir, `${args.session}.jsonl`);

for (const f of [cmdFile, resFile, readyFile]) {
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

let sessionStartMs = Date.now();
function logEvent(type, data = {}) {
  const entry = {
    ts: new Date().toISOString(),
    t_ms: Date.now() - sessionStartMs,
    type,
    ...data,
  };
  fs.appendFileSync(logFile, JSON.stringify(entry) + '\n');
  return entry;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function findPlayableCanvas(page) {
  // Check child frames first (e.g., Unity WebGL iframe)
  for (const f of page.frames()) {
    if (f === page.mainFrame()) continue;
    try {
      const loc = f.locator('canvas').first();
      if ((await loc.count()) > 0) {
        const box = await loc.boundingBox({ timeout: 1000 });
        if (box && box.width >= 150 && box.height >= 150) {
          return { frame: f, locator: loc, box };
        }
      }
    } catch {}
  }
  // Check main frame canvas
  try {
    const loc = page.locator('canvas').first();
    if ((await loc.count()) > 0) {
      const box = await loc.boundingBox({ timeout: 1000 });
      if (box && box.width >= 150 && box.height >= 150) {
        return { frame: page.mainFrame(), locator: loc, box };
      }
    }
  } catch {}
  return null;
}

async function getGameRect(page, preferCanvas = true) {
  const vp = page.viewportSize() || { width: args.width, height: args.height };

  if (preferCanvas) {
    const found = await findPlayableCanvas(page);
    if (found && found.box) {
      const b = found.box;
      const visX = Math.max(0, b.x);
      const visY = Math.max(0, b.y);
      const visW = Math.max(0, Math.min(b.x + b.width, vp.width) - visX);
      const visH = Math.max(0, Math.min(b.y + b.height, vp.height) - visY);
      if (visW >= 150 && visH >= 150) {
        return {
          tag: 'canvas',
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
          visX,
          visY,
          visW,
          visH,
          frameUrl: found.frame.url(),
        };
      }
    }
  }

  // Fallback to largest non-ad iframe
  try {
    const candidates = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('iframe, canvas')) {
        const r = el.getBoundingClientRect();
        if (r.width >= 200 && r.height >= 200) {
          out.push({
            tag: el.tagName.toLowerCase(),
            id: el.id || '',
            className: typeof el.className === 'string' ? el.className : '',
            src: el.getAttribute('src') || '',
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
          });
        }
      }
      return out;
    });
    const scored = candidates
      .map((c) => {
        const visX = Math.max(0, c.x);
        const visY = Math.max(0, c.y);
        const visW = Math.max(0, Math.min(c.x + c.width, vp.width) - visX);
        const visH = Math.max(0, Math.min(c.y + c.height, vp.height) - visY);
        const isAd = /doubleclick|googlesyndication|adservice|imasdk|banner/i.test(
          `${c.id} ${c.className} ${c.src}`
        );
        return { ...c, visX, visY, visW, visH, visArea: visW * visH, isAd };
      })
      .filter((c) => c.visArea > 20000 && !c.isAd)
      .sort((a, b) => b.visArea - a.visArea);
    if (scored.length > 0) return scored[0];
  } catch {}

  return {
    tag: 'viewport',
    x: 0,
    y: 0,
    width: vp.width,
    height: vp.height,
    visX: 0,
    visY: 0,
    visW: vp.width,
    visH: vp.height,
  };
}

function resolveCoords(rect, spec) {
  if (typeof spec.x === 'number' && typeof spec.y === 'number') {
    return { x: spec.x, y: spec.y };
  }
  const rx = typeof spec.rx === 'number' ? spec.rx : 0.5;
  const ry = typeof spec.ry === 'number' ? spec.ry : 0.5;
  return {
    x: Math.round(rect.visX + rect.visW * rx),
    y: Math.round(rect.visY + rect.visH * ry),
  };
}

async function run() {
  const launchOpts = {
    headless: args.headless,
    args: [
      '--force-device-scale-factor=1',
      '--autoplay-policy=no-user-gesture-required',
    ],
  };
  if (args.channel) {
    launchOpts.channel = args.channel;
  }

  let browser;
  try {
    browser = await chromium.launch(launchOpts);
  } catch (err) {
    if (!args.channel) {
      console.error('Default chromium launch failed, trying channel=chrome:', err.message);
      launchOpts.channel = 'chrome';
      browser = await chromium.launch(launchOpts);
    } else {
      throw err;
    }
  }

  const contextOpts = {
    viewport: { width: args.width, height: args.height },
    recordVideo: {
      dir: videosDir,
      size: { width: args.videoWidth, height: args.videoHeight },
    },
    isMobile: args.mobile,
    hasTouch: args.mobile,
    deviceScaleFactor: 1,
  };
  if (args.mobile) {
    contextOpts.userAgent =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  }

  const context = await browser.newContext(contextOpts);
  const page = await context.newPage();
  const cdp = args.mobile ? await context.newCDPSession(page) : null;

  page.on('pageerror', (err) => logEvent('pageerror', { message: err.message }));
  page.on('dialog', async (d) => {
    logEvent('dialog', { type: d.type(), message: d.message() });
    await d.dismiss().catch(() => {});
  });

  sessionStartMs = Date.now();
  logEvent('session_start', { args, launchChannel: launchOpts.channel || 'bundled-chromium' });

  let lockedGameRect = null;

  async function captureShot(shotPath, target = 'canvas', customClip = null) {
    const fullPath = path.isAbsolute(shotPath) ? shotPath : path.join(rootDir, shotPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    let clip = customClip;
    if (!clip && target !== 'page') {
      const r = lockedGameRect || (await getGameRect(page, target === 'canvas'));
      if (r.visW >= 150 && r.visH >= 150) {
        clip = {
          x: Math.floor(r.visX),
          y: Math.floor(r.visY),
          width: Math.floor(r.visW),
          height: Math.floor(r.visH),
        };
      }
    }
    await page.screenshot({ path: fullPath, clip: clip || undefined });
    logEvent('screenshot', { path: path.relative(rootDir, fullPath), target, clip });
    return { path: fullPath, clip };
  }

  fs.writeFileSync(
    readyFile,
    JSON.stringify({
      session: args.session,
      pid: process.pid,
      startedAt: new Date().toISOString(),
      viewport: { width: args.width, height: args.height },
      mobile: args.mobile,
      headless: args.headless,
      channel: launchOpts.channel || 'bundled-chromium',
    })
  );

  let running = true;
  while (running) {
    if (!fs.existsSync(cmdFile)) {
      await sleep(40);
      continue;
    }

    let raw;
    try {
      raw = fs.readFileSync(cmdFile, 'utf8');
      if (!raw.trim()) {
        await sleep(30);
        continue;
      }
    } catch {
      await sleep(30);
      continue;
    }

    let cmd;
    try {
      cmd = JSON.parse(raw);
    } catch {
      await sleep(30);
      continue;
    }

    try {
      fs.unlinkSync(cmdFile);
    } catch {}

    const result = { id: cmd.id || Date.now(), ok: true, t_ms: Date.now() - sessionStartMs };

    try {
      const getRect = async () => lockedGameRect || (await getGameRect(page, true));

      if (cmd.action === 'goto') {
        logEvent('goto', { url: cmd.url });
        await page.goto(cmd.url, { waitUntil: cmd.waitUntil || 'domcontentloaded', timeout: 60000 });
        if (cmd.waitMs) await sleep(cmd.waitMs);
        result.url = page.url();
        result.title = await page.title();
        result.gameRect = await getGameRect(page, true);
      } else if (cmd.action === 'inspect') {
        const vp = page.viewportSize();
        const frames = page.frames().map((f) => ({ name: f.name(), url: f.url().slice(0, 160) }));
        const canvas = await findPlayableCanvas(page);
        const iframeRect = await getGameRect(page, false);
        const topButtons = await page.evaluate(() => {
          const out = [];
          for (const el of document.querySelectorAll('button, [role="button"], iframe, canvas')) {
            const r = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            if (r.width < 15 || r.height < 15 || style.display === 'none' || style.visibility === 'hidden') continue;
            if (r.top > window.innerHeight + 200) continue;
            out.push({
              tag: el.tagName.toLowerCase(),
              text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0, 60),
              rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
            });
          }
          return out.slice(0, 40);
        });
        result.url = page.url();
        result.viewport = vp;
        result.dpr = await page.evaluate(() => window.devicePixelRatio);
        result.canvasBox = canvas ? canvas.box : null;
        result.canvasFrameUrl = canvas ? canvas.frame.url() : null;
        result.iframeRect = iframeRect;
        result.frames = frames;
        result.topButtons = topButtons;
        logEvent('inspect', { canvasBox: result.canvasBox, iframeRect: result.iframeRect, dpr: result.dpr });
      } else if (cmd.action === 'scroll_to_game') {
        const info = await page.evaluate(() => {
          const iframes = Array.from(document.querySelectorAll('iframe'))
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ el, r }) => r.width >= 200 && r.height >= 200 && !/ads|doubleclick|imasdk/i.test(el.src || ''))
            .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
          if (iframes.length > 0) {
            iframes[0].el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
            const r = iframes[0].el.getBoundingClientRect();
            return { found: true, x: r.x, y: r.y, width: r.width, height: r.height };
          }
          return { found: false };
        });
        await sleep(300);
        result.scroll = info;
        result.canvasBox = (await findPlayableCanvas(page))?.box || null;
      } else if (cmd.action === 'lock_game_rect') {
        if (cmd.rect) {
          lockedGameRect = {
            visX: cmd.rect.x,
            visY: cmd.rect.y,
            visW: cmd.rect.width,
            visH: cmd.rect.height,
          };
        } else {
          lockedGameRect = await getGameRect(page, true);
        }
        result.lockedGameRect = lockedGameRect;
        logEvent('lock_game_rect', { lockedGameRect });
      } else if (cmd.action === 'unlock_game_rect') {
        lockedGameRect = null;
        result.lockedGameRect = null;
      } else if (cmd.action === 'screenshot') {
        result.screenshot = await captureShot(cmd.path, cmd.target || 'canvas', cmd.clip || null);
      } else if (cmd.action === 'click') {
        const rect = await getRect();
        const pt = resolveCoords(rect, cmd);
        logEvent('click', { pt, desc: cmd.desc || '' });
        await page.mouse.click(pt.x, pt.y, { delay: cmd.delay || 80 });
        if (cmd.waitMs) await sleep(cmd.waitMs);
        result.clicked = pt;
      } else if (cmd.action === 'click_canvas') {
        const found = await findPlayableCanvas(page);
        if (!found) throw new Error('Playable canvas not found');
        const rx = typeof cmd.rx === 'number' ? cmd.rx : 0.5;
        const ry = typeof cmd.ry === 'number' ? cmd.ry : 0.5;
        const px = Math.round(found.box.width * rx);
        const py = Math.round(found.box.height * ry);
        logEvent('click_canvas', { rx, ry, px, py, box: found.box, desc: cmd.desc || '' });
        await found.locator.click({ position: { x: px, y: py }, delay: cmd.delay || 80, force: true });
        if (cmd.waitMs) await sleep(cmd.waitMs);
        result.clicked = { px, py, pageX: Math.round(found.box.x + px), pageY: Math.round(found.box.y + py) };
      } else if (cmd.action === 'sequence') {
        const rect = await getRect();
        const shots = [];
        logEvent('sequence_start', { name: cmd.name || '', stepCount: (cmd.steps || []).length });
        for (const step of cmd.steps || []) {
          if (step.type === 'wait') {
            await sleep(step.ms || 100);
          } else if (step.type === 'screenshot') {
            const shot = await captureShot(step.path, step.target || 'canvas', step.clip || null);
            shots.push(shot.path);
          } else if (step.type === 'click') {
            const curRect = step.useViewport ? { visX: 0, visY: 0, visW: args.width, visH: args.height } : rect;
            const pt = resolveCoords(curRect, step);
            await page.mouse.click(pt.x, pt.y, { delay: step.delay || 80 });
            logEvent('seq_click', { pt, desc: step.desc || '' });
          } else if (step.type === 'click_canvas') {
            const found = await findPlayableCanvas(page);
            if (found) {
              const px = Math.round(found.box.width * (step.rx ?? 0.5));
              const py = Math.round(found.box.height * (step.ry ?? 0.5));
              await found.locator.click({ position: { x: px, y: py }, delay: step.delay || 80, force: true });
              logEvent('seq_click_canvas', { px, py, box: found.box, desc: step.desc || '' });
            }
          } else if (step.type === 'key_down') {
            await page.keyboard.down(step.key);
            logEvent('seq_key_down', { key: step.key });
          } else if (step.type === 'key_up') {
            await page.keyboard.up(step.key);
            logEvent('seq_key_up', { key: step.key });
          } else if (step.type === 'key_press') {
            await page.keyboard.press(step.key, { delay: step.delay || 60 });
            logEvent('seq_key_press', { key: step.key });
          } else if (step.type === 'mouse_move') {
            const pt = resolveCoords(rect, step);
            await page.mouse.move(pt.x, pt.y, { steps: step.steps || 8 });
            logEvent('seq_mouse_move', { pt });
          } else if (step.type === 'mouse_down') {
            if (step.x !== undefined || step.rx !== undefined) {
              const pt = resolveCoords(rect, step);
              await page.mouse.move(pt.x, pt.y);
            }
            await page.mouse.down();
            logEvent('seq_mouse_down', {});
          } else if (step.type === 'mouse_up') {
            await page.mouse.up();
            logEvent('seq_mouse_up', {});
          } else if (step.type === 'mouse_drag') {
            const pts = step.points.map((p) => resolveCoords(rect, p));
            if (pts.length > 0) {
              await page.mouse.move(pts[0].x, pts[0].y);
              await page.mouse.down();
              logEvent('seq_mouse_drag_start', { pt: pts[0] });
              for (let i = 1; i < pts.length; i++) {
                const segMs = step.points[i].ms || 200;
                const steps = Math.max(2, Math.round(segMs / 25));
                const prev = pts[i - 1];
                const cur = pts[i];
                for (let s = 1; s <= steps; s++) {
                  const nx = prev.x + ((cur.x - prev.x) * s) / steps;
                  const ny = prev.y + ((cur.y - prev.y) * s) / steps;
                  await page.mouse.move(nx, ny);
                  await sleep(Math.round(segMs / steps));
                }
                if (step.points[i].holdMs) {
                  await sleep(step.points[i].holdMs);
                }
                if (step.points[i].screenshot) {
                  const shot = await captureShot(step.points[i].screenshot, step.target || 'canvas');
                  shots.push(shot.path);
                }
              }
              if (!step.keepDown) {
                await page.mouse.up();
                logEvent('seq_mouse_drag_end', {});
              }
            }
          } else if (step.type === 'touch_drag') {
            if (!cdp) throw new Error('touch_drag requires --mobile session');
            const pts = step.points.map((p) => resolveCoords(rect, p));
            if (pts.length > 0) {
              await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchStart',
                touchPoints: [{ x: pts[0].x, y: pts[0].y, id: 1 }],
              });
              logEvent('seq_touch_drag_start', { pt: pts[0] });
              for (let i = 1; i < pts.length; i++) {
                const segMs = step.points[i].ms || 200;
                const steps = Math.max(2, Math.round(segMs / 25));
                const prev = pts[i - 1];
                const cur = pts[i];
                for (let s = 1; s <= steps; s++) {
                  const nx = Math.round(prev.x + ((cur.x - prev.x) * s) / steps);
                  const ny = Math.round(prev.y + ((cur.y - prev.y) * s) / steps);
                  await cdp.send('Input.dispatchTouchEvent', {
                    type: 'touchMove',
                    touchPoints: [{ x: nx, y: ny, id: 1 }],
                  });
                  await sleep(Math.round(segMs / steps));
                }
                if (step.points[i].holdMs) {
                  await sleep(step.points[i].holdMs);
                }
                if (step.points[i].screenshot) {
                  const shot = await captureShot(step.points[i].screenshot, step.target || 'canvas');
                  shots.push(shot.path);
                }
              }
              if (!step.keepDown) {
                await cdp.send('Input.dispatchTouchEvent', {
                  type: 'touchEnd',
                  touchPoints: [],
                });
                logEvent('seq_touch_drag_end', {});
              }
            }
          } else if (step.type === 'touch_tap') {
            if (!cdp) throw new Error('touch_tap requires --mobile session');
            const pt = resolveCoords(rect, step);
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: [{ x: pt.x, y: pt.y, id: 1 }],
            });
            await sleep(step.delay || 60);
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchEnd',
              touchPoints: [],
            });
            logEvent('seq_touch_tap', { pt });
          } else if (step.type === 'burst') {
            const count = step.count || 5;
            const intervalMs = step.intervalMs || 250;
            for (let i = 0; i < count; i++) {
              const p = step.pattern.replace('{i}', String(i + 1).padStart(2, '0'));
              const shot = await captureShot(p, step.target || 'canvas');
              shots.push(shot.path);
              if (i < count - 1) await sleep(intervalMs);
            }
          }
        }
        logEvent('sequence_end', { name: cmd.name || '', shotCount: shots.length });
        result.shots = shots;
      } else if (cmd.action === 'close') {
        logEvent('session_closing', {});
        const video = page.video();
        const rawVideoPath = video ? await video.path() : null;
        await context.close();
        await browser.close();
        let finalVideoPath = null;
        if (rawVideoPath && fs.existsSync(rawVideoPath)) {
          finalVideoPath = path.join(videosDir, `${args.session}.webm`);
          if (fs.existsSync(finalVideoPath)) fs.unlinkSync(finalVideoPath);
          fs.renameSync(rawVideoPath, finalVideoPath);
        }
        result.videoPath = finalVideoPath;
        result.durationMs = Date.now() - sessionStartMs;
        logEvent('session_closed', { videoPath: finalVideoPath, durationMs: result.durationMs });
        running = false;
      } else {
        result.ok = false;
        result.error = `Unknown action: ${cmd.action}`;
      }
    } catch (err) {
      result.ok = false;
      result.error = err.message;
      logEvent('error', { action: cmd.action, error: err.message });
    }

    fs.writeFileSync(resFile, JSON.stringify(result, null, 2));
  }
}

run().catch((err) => {
  console.error('Fatal session error:', err);
  logEvent('fatal', { error: err.message, stack: err.stack });
  process.exit(1);
});
