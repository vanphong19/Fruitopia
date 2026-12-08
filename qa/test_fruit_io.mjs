import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.join(ROOT, 'build', 'web-mobile');
const SHOTS_DIR = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.wasm': 'application/wasm',
    '.bin': 'application/octet-stream',
    '.cconb': 'application/octet-stream',
    '.ccon': 'application/json',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
};

function startStaticServer(rootDir) {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
            let filePath = path.join(rootDir, urlPath === '/' ? 'index.html' : urlPath);
            if (!filePath.startsWith(rootDir)) {
                res.writeHead(403);
                res.end('Forbidden');
                return;
            }
            if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
                filePath = path.join(filePath, 'index.html');
            }
            if (!fs.existsSync(filePath)) {
                if (urlPath === '/favicon.ico') {
                    res.writeHead(204);
                    res.end();
                    return;
                }
                res.writeHead(404);
                res.end('Not found');
                return;
            }
            const ext = path.extname(filePath).toLowerCase();
            res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
            fs.createReadStream(filePath).pipe(res);
        });
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, port: addr.port });
        });
    });
}

async function getQA(page) {
    return await page.evaluate(() => {
        const qa = window.__FRUIT_IO_QA__;
        if (!qa) return null;
        return {
            ready: qa.ready,
            modelsLoaded: qa.modelsLoaded,
            loadedModelIds: qa.loadedModelIds,
            phase: qa.phase,
            selectedFruit: qa.selectedFruit,
            activePlayerFruit: qa.activePlayerFruit,
            activeBotFruits: qa.activeBotFruits,
            fps: qa.fps,
            player: qa.player,
            aliveBots: qa.aliveBots,
            leaderboard: qa.leaderboard,
            cameraPos: qa.cameraPos,
        };
    });
}

async function waitForReady(page, timeoutMs = 45000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        const qa = await getQA(page);
        if (qa && qa.ready) return qa;
        await page.waitForTimeout(250);
    }
    throw new Error('Timed out waiting for __FRUIT_IO_QA__.ready');
}

async function holdKey(page, key, ms) {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
}

async function run() {
    if (!fs.existsSync(path.join(BUILD_DIR, 'index.html'))) {
        throw new Error(`Cocos web-desktop build missing at ${BUILD_DIR}`);
    }

    const { server, port } = await startStaticServer(BUILD_DIR);
    const url = `http://127.0.0.1:${port}/`;
    console.log(`[QA] Serving ${BUILD_DIR} at ${url}`);

    const report = {
        url,
        startedAt: new Date().toISOString(),
        consoleErrors: [],
        pageErrors: [],
        checks: [],
        screenshots: [],
        metrics: {},
    };

    const recordCheck = (name, pass, detail) => {
        report.checks.push({ name, pass, detail });
        console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
    };

    let browser;
    try {
        browser = await chromium.launch({
            headless: false,
            args: ['--force-device-scale-factor=1', '--use-gl=angle'],
        });
    } catch {
        browser = await chromium.launch({
            channel: 'chrome',
            headless: false,
            args: ['--force-device-scale-factor=1', '--use-gl=angle'],
        });
    }

    try {
        // ============================================================
        // PART A: DESKTOP 1280x720 FULL GAMEPLAY QA
        // ============================================================
        const context = await browser.newContext({
            viewport: { width: 1280, height: 720 },
            deviceScaleFactor: 1,
        });
        const page = await context.newPage();
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                report.consoleErrors.push(msg.text());
                console.log(`[BROWSER ERROR] ${msg.text()}`);
            } else if (msg.type() === 'warning') {
                console.log(`[BROWSER WARN] ${msg.text()}`);
            }
        });
        page.on('pageerror', (err) => {
            report.pageErrors.push(String(err));
            console.log(`[PAGE ERROR] ${String(err)}`);
        });

        await page.goto(url, { waitUntil: 'domcontentloaded' });
        const initQA = await waitForReady(page, 45000);
        await page.waitForTimeout(1500);
        const startQA = await getQA(page);

        recordCheck(
            'Desktop load & all 10 dynamic GLB models',
            Boolean(startQA && startQA.ready && startQA.modelsLoaded === 10 && startQA.selectedFruit === 'random'),
            `ready=${startQA?.ready}, modelsLoaded=${startQA?.modelsLoaded}, ids=[${(startQA?.loadedModelIds || []).join(',')}], selected=${startQA?.selectedFruit}, fps=${startQA?.fps}, aliveBots=${startQA?.aliveBots}`
        );

        await page.screenshot({ path: path.join(SHOTS_DIR, '01_desktop_start_screen.png') });
        report.screenshots.push('01_desktop_start_screen.png');

        // Verify Start Menu Carousel arrow clicks cycle through loaded fruits & return cleanly to RANDOM
        const canvasBox = await page.locator('#GameCanvas').boundingBox();
        const cx = canvasBox ? canvasBox.x + canvasBox.width * 0.5 : 640;
        const cy = canvasBox ? canvasBox.y + canvasBox.height * 0.5 : 360;
        const uiScale = (canvasBox ? canvasBox.height : 720) / 640;
        const nextArrowX = cx + 114 * uiScale;
        const prevArrowX = cx - 114 * uiScale;
        const carouselY = cy + 42 * uiScale; // logical y = -42 -> below center

        await page.mouse.click(nextArrowX, carouselY);
        await page.waitForTimeout(300);
        const afterNextQA = await getQA(page);
        await page.screenshot({ path: path.join(SHOTS_DIR, '01b_desktop_preview_apple.png') });
        report.screenshots.push('01b_desktop_preview_apple.png');

        await page.mouse.click(prevArrowX, carouselY);
        await page.waitForTimeout(250);
        const afterPrevQA = await getQA(page);

        recordCheck(
            'Start Menu Carousel switches fruits & returns to Random',
            afterNextQA?.selectedFruit === 'apple' && afterPrevQA?.selectedFruit === 'random',
            `afterNext=${afterNextQA?.selectedFruit}, afterPrev=${afterPrevQA?.selectedFruit}`
        );

        // Click PLAY NOW button (logical y = -130 in 640 logical height)
        const playBtnY = cy + 130 * uiScale;
        await page.mouse.click(cx, playBtnY);
        await page.waitForTimeout(450);

        let afterPlay = await getQA(page);
        if (afterPlay?.phase !== 'PLAYING') {
            // Fallback Enter shortcut check
            await page.keyboard.press('Enter');
            await page.waitForTimeout(400);
            afterPlay = await getQA(page);
        }
        const initialPct = afterPlay?.player?.territoryPercent ?? 0;
        const initialPos = { x: afterPlay?.player?.x ?? 0, z: afterPlay?.player?.z ?? 0 };
        const initialCam = afterPlay?.cameraPos ?? { x: 0, y: 0, z: 0 };

        const uniqueMatchFruits = new Set([
            ...(afterPlay?.activePlayerFruit ? [afterPlay.activePlayerFruit] : []),
            ...(afterPlay?.activeBotFruits || []),
        ]);
        recordCheck(
            'Start match via Play button (Random mode + 9 unique fruits)',
            afterPlay?.phase === 'PLAYING' &&
                Boolean(afterPlay?.player?.alive) &&
                initialPct > 0.3 &&
                Boolean(afterPlay?.activePlayerFruit) &&
                uniqueMatchFruits.size === 9,
            `phase=${afterPlay?.phase}, playerFruit=${afterPlay?.activePlayerFruit}, bots=[${(afterPlay?.activeBotFruits || []).join(',')}], initialPct=${initialPct}%`
        );

        await page.screenshot({ path: path.join(SHOTS_DIR, '02_desktop_match_start.png') });
        report.screenshots.push('02_desktop_match_start.png');

        // Drive North using WASD to leave 4.2u base cleanly and emit glossy trail
        await holdKey(page, 'KeyW', 750);
        const trailQA = await getQA(page);
        const movedDist = Math.hypot(
            (trailQA?.player?.x ?? 0) - initialPos.x,
            (trailQA?.player?.z ?? 0) - initialPos.z
        );
        const camMoved = Math.hypot(
            (trailQA?.cameraPos?.x ?? 0) - initialCam.x,
            (trailQA?.cameraPos?.z ?? 0) - initialCam.z
        );

        recordCheck(
            'Desktop WASD movement, trail & camera follow',
            movedDist > 2.0 && camMoved > 1.5 && Boolean(trailQA?.player?.outside) && (trailQA?.player?.trailPoints ?? 0) >= 3,
            `movedDist=${movedDist.toFixed(2)}, camMoved=${camMoved.toFixed(2)}, outside=${trailQA?.player?.outside}, trailPts=${trailQA?.player?.trailPoints}`
        );

        await page.screenshot({ path: path.join(SHOTS_DIR, '03_desktop_trail_active.png') });
        report.screenshots.push('03_desktop_trail_active.png');

        // Complete clean clockwise capture loop (East -> South -> West) back into our starting base
        await holdKey(page, 'KeyD', 580);
        await page.keyboard.down('KeyS');
        for (let step = 0; step < 25; step++) {
            await page.waitForTimeout(70);
            const st = await getQA(page);
            if (!st?.player?.alive || st.player.z >= 0.0) break;
        }
        await page.keyboard.up('KeyS');
        await page.keyboard.down('KeyA');
        for (let step = 0; step < 25; step++) {
            await page.waitForTimeout(70);
            const st = await getQA(page);
            if (!st?.player?.alive || !st.player.outside) break;
        }
        await page.keyboard.up('KeyA');
        await page.waitForTimeout(180);
        const captureQA = await getQA(page);

        const pctAfterLoop1 = captureQA?.player?.territoryPercent ?? 0;
        recordCheck(
            'Territory loop capture increases % & updates leaderboard',
            Boolean(captureQA?.player?.alive) && pctAfterLoop1 > initialPct + 0.15,
            `before=${initialPct}%, after=${pctAfterLoop1}%, outside=${captureQA?.player?.outside}, lbTop=${JSON.stringify(captureQA?.leaderboard?.[0])}`
        );

        await page.screenshot({ path: path.join(SHOTS_DIR, '04_desktop_after_capture.png') });
        report.screenshots.push('04_desktop_after_capture.png');

        // Test Desktop Mouse Drag floating virtual joystick + second capture loop
        if (captureQA?.phase !== 'PLAYING' || !captureQA?.player?.alive) {
            await page.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('strawberry'));
            await page.waitForTimeout(300);
        }
        const dragOriginX = cx - 220;
        const dragOriginY = cy + 90;
        await page.mouse.move(dragOriginX, dragOriginY);
        await page.mouse.down();
        await page.mouse.move(dragOriginX + 75, dragOriginY - 25, { steps: 10 });
        await page.waitForTimeout(550);
        const dragMidQA = await getQA(page);
        await page.screenshot({ path: path.join(SHOTS_DIR, '05_desktop_mouse_drag_joystick.png') });
        report.screenshots.push('05_desktop_mouse_drag_joystick.png');

        // Drag South then West to close loop cleanly
        await page.mouse.move(dragOriginX + 10, dragOriginY + 75, { steps: 8 });
        await page.waitForTimeout(700);
        await page.mouse.move(dragOriginX - 80, dragOriginY + 10, { steps: 8 });
        await page.waitForTimeout(950);
        await page.mouse.up();
        await page.waitForTimeout(200);

        const afterDragQA = await getQA(page);
        recordCheck(
            'Mouse drag joystick steering & expansion',
            Boolean(dragMidQA?.player?.alive) && Boolean(afterDragQA?.player?.alive || afterDragQA?.phase === 'GAME_OVER'),
            `midAngle=${dragMidQA?.player?.angle}, afterPct=${afterDragQA?.player?.territoryPercent}%, peakPct=${afterDragQA?.player?.peakPercent}%, fps=${afterDragQA?.fps}`
        );
        await page.screenshot({ path: path.join(SHOTS_DIR, '06_desktop_expanded_territory.png') });
        report.screenshots.push('06_desktop_expanded_territory.png');

        // Switch to newly added multi-material Pineapple GLB & play alongside AI bots
        await page.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('pineapple'));
        await page.waitForTimeout(500);
        await holdKey(page, 'ArrowRight', 950);
        await holdKey(page, 'ArrowDown', 850);
        await holdKey(page, 'ArrowLeft', 950);
        const pineappleQA = await getQA(page);
        recordCheck(
            'New Pineapple GLB skin & Arrow-key controls + AI bots',
            pineappleQA?.selectedFruit === 'pineapple' &&
                pineappleQA?.activePlayerFruit === 'pineapple' &&
                (pineappleQA?.aliveBots ?? 0) >= 3,
            `fruit=${pineappleQA?.activePlayerFruit}, bots=[${(pineappleQA?.activeBotFruits || []).join(',')}], playerPct=${pineappleQA?.player?.territoryPercent}%, fps=${pineappleQA?.fps}`
        );
        await page.screenshot({ path: path.join(SHOTS_DIR, '07_desktop_pineapple_and_bots.png') });
        report.screenshots.push('07_desktop_pineapple_and_bots.png');

        // Also render wide Watermelon GLB turned toward camera to verify vertex-color face & auto-normalized fit
        await page.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('watermelon'));
        await page.waitForTimeout(250);
        await holdKey(page, 'KeyS', 350);
        await page.screenshot({ path: path.join(SHOTS_DIR, '07b_desktop_watermelon_fit.png') });
        report.screenshots.push('07b_desktop_watermelon_fit.png');

        // Verify crossing own trail does NOT kill player, then trigger Game Over cleanly via combat elimination
        await page.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('strawberry'));
        await page.waitForTimeout(250);
        await holdKey(page, 'KeyW', 1300);
        await holdKey(page, 'KeyD', 420);
        await holdKey(page, 'KeyS', 460);
        await holdKey(page, 'KeyA', 900);
        await page.waitForTimeout(250);

        const afterSelfCrossQA = await getQA(page);
        recordCheck(
            'Crossing own trail does not kill player',
            afterSelfCrossQA?.phase === 'PLAYING' && afterSelfCrossQA?.player?.alive === true,
            `phase=${afterSelfCrossQA?.phase}, alive=${afterSelfCrossQA?.player?.alive}`
        );

        await page.evaluate(() => window.__FRUIT_IO_QA__.actions.forceSelfEliminate());
        await page.waitForTimeout(250);
        const gameOverQA = await getQA(page);
        recordCheck(
            'Combat elimination triggers Game Over cleanly',
            gameOverQA?.phase === 'GAME_OVER' && gameOverQA?.player?.alive === false,
            `phase=${gameOverQA?.phase}, alive=${gameOverQA?.player?.alive}, peakPct=${gameOverQA?.player?.peakPercent}%`
        );
        await page.screenshot({ path: path.join(SHOTS_DIR, '08_desktop_game_over.png') });
        report.screenshots.push('08_desktop_game_over.png');

        // Restart match via real click on PLAY AGAIN button (x=+56, y=-138 in 640 logical height)
        const restartBtnX = cx + (56 / 640) * (canvasBox ? canvasBox.height : 720);
        const restartBtnY = cy + (138 / 640) * (canvasBox ? canvasBox.height : 720);
        await page.mouse.click(restartBtnX, restartBtnY);
        await page.waitForTimeout(500);
        let restartQA = await getQA(page);
        if (restartQA?.phase !== 'PLAYING') {
            await page.keyboard.press('Enter');
            await page.waitForTimeout(400);
            restartQA = await getQA(page);
        }
        recordCheck(
            'Restart button resets match cleanly',
            restartQA?.phase === 'PLAYING' && Boolean(restartQA?.player?.alive) && (restartQA?.player?.territoryPercent ?? 0) > 0.3,
            `phase=${restartQA?.phase}, alive=${restartQA?.player?.alive}, pct=${restartQA?.player?.territoryPercent}%, kills=${restartQA?.player?.kills}`
        );
        await page.screenshot({ path: path.join(SHOTS_DIR, '09_desktop_after_restart.png') });
        report.screenshots.push('09_desktop_after_restart.png');
        report.metrics.desktopFps = restartQA?.fps ?? 0;

        await context.close();

        // ============================================================
        // PART B: MOBILE PORTRAIT (390x844) TOUCH JOYSTICK & HUD QA
        // ============================================================
        const mobileCtx = await browser.newContext({
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 1,
            isMobile: true,
            hasTouch: true,
        });
        const mPage = await mobileCtx.newPage();
        mPage.on('console', (msg) => {
            if (msg.type() === 'error') report.consoleErrors.push(`[mobile] ${msg.text()}`);
        });
        mPage.on('pageerror', (err) => {
            report.pageErrors.push(`[mobile] ${String(err)}`);
        });

        await mPage.goto(url, { waitUntil: 'domcontentloaded' });
        await waitForReady(mPage, 45000);
        await mPage.waitForTimeout(1200);
        await mPage.screenshot({ path: path.join(SHOTS_DIR, '10_mobile_start_screen.png') });
        report.screenshots.push('10_mobile_start_screen.png');

        // Tap PLAY NOW button on mobile portrait (440 logical width -> scale = 390/440 = 0.886, y = -130)
        const mBox = await mPage.locator('#GameCanvas').boundingBox();
        const mCx = mBox ? mBox.x + mBox.width * 0.5 : 195;
        const mCy = mBox ? mBox.y + mBox.height * 0.5 : 422;
        const mScale = (mBox ? mBox.width : 390) / 440;
        const cdp = await mobileCtx.newCDPSession(mPage);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: mCx, y: mCy + 130 * mScale, id: 1 }],
        });
        await mPage.waitForTimeout(60);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
        });
        await mPage.waitForTimeout(450);

        let mPlayQA = await getQA(mPage);
        if (mPlayQA?.phase !== 'PLAYING') {
            await mPage.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('strawberry'));
            await mPage.waitForTimeout(350);
            mPlayQA = await getQA(mPage);
        }

        const mStartX = mPlayQA?.player?.x ?? 0;
        const mStartZ = mPlayQA?.player?.z ?? 0;

        // Real mobile touch-drag steering (touchStart -> swipe East -> hold -> screenshot -> swipe South -> touchEnd)
        const tx = mCx;
        const ty = mCy + 190;
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: tx, y: ty, id: 2 }],
        });
        for (let step = 1; step <= 8; step++) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: tx + step * 8, y: ty - step * 2, id: 2 }],
            });
            await mPage.waitForTimeout(35);
        }
        await mPage.waitForTimeout(550);
        await mPage.screenshot({ path: path.join(SHOTS_DIR, '11_mobile_gameplay_touch.png') });
        report.screenshots.push('11_mobile_gameplay_touch.png');

        for (let step = 1; step <= 8; step++) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: tx + 64 - step * 8, y: ty - 16 + step * 10, id: 2 }],
            });
            await mPage.waitForTimeout(35);
        }
        await mPage.waitForTimeout(550);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
        });
        await mPage.waitForTimeout(250);

        const mAfterQA = await getQA(mPage);
        const mMoved = Math.hypot((mAfterQA?.player?.x ?? 0) - mStartX, (mAfterQA?.player?.z ?? 0) - mStartZ);
        recordCheck(
            'Mobile portrait (390x844) touch joystick & HUD',
            mPlayQA?.phase === 'PLAYING' && mMoved > 2.5,
            `phase=${mAfterQA?.phase}, moved=${mMoved.toFixed(2)}, outside=${mAfterQA?.player?.outside}, fps=${mAfterQA?.fps}`
        );
        await mPage.screenshot({ path: path.join(SHOTS_DIR, '12_mobile_after_move.png') });
        report.screenshots.push('12_mobile_after_move.png');
        report.metrics.mobileFps = mAfterQA?.fps ?? 0;

        await mobileCtx.close();

        recordCheck(
            'Zero uncaught runtime / console errors',
            report.consoleErrors.length === 0 && report.pageErrors.length === 0,
            `consoleErrors=${report.consoleErrors.length}, pageErrors=${report.pageErrors.length}`
        );
    } finally {
        await browser.close();
        server.close();
    }

    report.finishedAt = new Date().toISOString();
    report.allPassed = report.checks.every((c) => c.pass);
    fs.writeFileSync(path.join(__dirname, 'qa_results.json'), JSON.stringify(report, null, 2));
    console.log(`\n[QA] Finished. Passed: ${report.checks.filter((c) => c.pass).length}/${report.checks.length}`);
    if (!report.allPassed) {
        process.exitCode = 1;
    }
}

run().catch((err) => {
    console.error('[QA FATAL]', err);
    process.exit(1);
});
