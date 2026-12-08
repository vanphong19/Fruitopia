import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let playwrightMod;
try {
    playwrightMod = require('playwright');
} catch {
    playwrightMod = require('C:\\Users\\DELL\\AppData\\Local\\npm-cache\\_npx\\8399c221d38f6d1b\\node_modules\\playwright');
}
const { chromium } = playwrightMod;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STAGING_DIR = path.join(ROOT, 'build', 'web-mobile-staging');
const PROD_MOBILE_DIR = path.join(ROOT, 'build', 'web-mobile');
const PROD_DESKTOP_DIR = path.join(ROOT, 'build', 'web-desktop');
const SHOTS_DIR = process.env.FRUITOPIA_SHOTS_DIR || path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const CHROME_FALLBACK = 'C:\\Users\\DELL\\AppData\\Local\\ms-playwright\\chromium-1255\\chrome-win64\\chrome.exe';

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
    '.wav': 'audio/wav',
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
                res.writeHead(urlPath === '/favicon.ico' ? 204 : 404);
                res.end();
                return;
            }
            const ext = path.extname(filePath).toLowerCase();
            res.writeHead(200, {
                'Content-Type': MIME[ext] || 'application/octet-stream',
                'Cache-Control': 'no-cache',
            });
            fs.createReadStream(filePath).pipe(res);
        });
        server.listen(0, '127.0.0.1', () => {
            resolve({ server, url: `http://127.0.0.1:${server.address().port}/` });
        });
    });
}

function measureDir(dir) {
    if (!fs.existsSync(dir)) return null;
    let bytes = 0;
    let files = 0;
    const unwanted = [];
    const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else {
                files++;
                bytes += fs.statSync(p).size;
                if (/spine|box2d|dragon/i.test(e.name)) unwanted.push(e.name);
            }
        }
    };
    walk(dir);
    return { bytes, mb: Number((bytes / 1048576).toFixed(2)), files, unwanted };
}

async function waitReady(page, timeoutMs = 30000) {
    await page.waitForFunction(() => Boolean(window.__FRUIT_IO_QA__ && window.__FRUIT_IO_QA__.ready), {
        timeout: timeoutMs,
    });
}

async function samplePerf(page, durationMs) {
    return await page.evaluate(async (ms) => {
        const frameTimes = [];
        let last = performance.now();
        const start = last;
        await new Promise((resolve) => {
            function tick(now) {
                const dt = now - last;
                last = now;
                if (dt > 0 && dt < 250) frameTimes.push(dt);
                if (now - start >= ms) resolve();
                else requestAnimationFrame(tick);
            }
            requestAnimationFrame(tick);
        });

        frameTimes.sort((a, b) => a - b);
        const avg = frameTimes.reduce((s, v) => s + v, 0) / Math.max(1, frameTimes.length);
        const p95 = frameTimes[Math.min(frameTimes.length - 1, Math.floor(frameTimes.length * 0.95))] || 0;
        const p99 = frameTimes[Math.min(frameTimes.length - 1, Math.floor(frameTimes.length * 0.99))] || 0;
        const max = frameTimes[frameTimes.length - 1] || 0;

        let drawCalls = null;
        let tris = null;
        try {
            const dev = window.cc?.director?.root?.device;
            if (dev) {
                drawCalls = dev.numDrawCalls ?? null;
                tris = dev.numTris ?? null;
            }
        } catch {}

        const mem = performance.memory
            ? {
                  usedMB: Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2)),
                  totalMB: Number((performance.memory.totalJSHeapSize / 1048576).toFixed(2)),
              }
            : null;

        return {
            samples: frameTimes.length,
            fps: Number((1000 / Math.max(1, avg)).toFixed(1)),
            avgMs: Number(avg.toFixed(2)),
            p95Ms: Number(p95.toFixed(2)),
            p99Ms: Number(p99.toFixed(2)),
            maxMs: Number(max.toFixed(2)),
            drawCalls,
            tris,
            memory: mem,
        };
    }, durationMs);
}

async function run() {
    const launchOpts = {
        headless: true,
        args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
    };
    if (fs.existsSync(CHROME_FALLBACK)) {
        launchOpts.executablePath = CHROME_FALLBACK;
    }

    const browser = await chromium.launch(launchOpts);
    const report = {
        timestamp: new Date().toISOString(),
        bundles: {
            webMobileProd: measureDir(PROD_MOBILE_DIR),
            webMobileStaging: measureDir(STAGING_DIR),
            webDesktopProd: measureDir(PROD_DESKTOP_DIR),
        },
        checks: [],
        errors: [],
        benchmarks: {},
        leakTest: null,
        soakTest: null,
    };

    const record = (name, pass, detail) => {
        report.checks.push({ name, pass, detail });
        console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
    };

    try {
        // ============================================================
        // 1. PRODUCTION SECURITY & SMOKE (web-mobile, debug: false)
        // ============================================================
        console.log('\n[1/5] Production web-mobile security & UI smoke...');
        {
            const { server, url } = await startStaticServer(PROD_MOBILE_DIR);
            try {
                const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
                const page = await ctx.newPage();
                const errs = [];
                page.on('pageerror', (e) => errs.push(`prod-mobile pageerror: ${e.message}`));
                page.on('console', (m) => {
                    if (m.type() === 'error') errs.push(`prod-mobile console: ${m.text()}`);
                });

                await page.goto(url, { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(3500);
                const qaType = await page.evaluate(() => typeof window.__FRUIT_IO_QA__);
                record(
                    'Production web-mobile QA Telemetry Stripped',
                    qaType === 'undefined',
                    `typeof window.__FRUIT_IO_QA__ === "${qaType}"`
                );
                await page.screenshot({ path: path.join(SHOTS_DIR, 'prod_01_mobile_home.png') });

                // Real tap on PLAY button (center, y ~ 558 in 390x844)
                await page.mouse.click(195, 558);
                await page.waitForTimeout(1000);
                await page.keyboard.down('KeyD');
                await page.waitForTimeout(600);
                await page.keyboard.up('KeyD');
                await page.screenshot({ path: path.join(SHOTS_DIR, 'prod_02_mobile_playing.png') });

                record('Production web-mobile 0 runtime errors', errs.length === 0, `${errs.length} errors`);
                report.errors.push(...errs);
                await ctx.close();
            } finally {
                server.close();
            }
        }

        // ============================================================
        // 2. PRODUCTION DESKTOP SMOKE (web-desktop, debug: false)
        // ============================================================
        console.log('\n[2/5] Production web-desktop security & smoke...');
        {
            const { server, url } = await startStaticServer(PROD_DESKTOP_DIR);
            try {
                const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
                const page = await ctx.newPage();
                const errs = [];
                page.on('pageerror', (e) => errs.push(`prod-desktop pageerror: ${e.message}`));
                page.on('console', (m) => {
                    if (m.type() === 'error') errs.push(`prod-desktop console: ${m.text()}`);
                });

                await page.goto(url, { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(3500);
                const qaType = await page.evaluate(() => typeof window.__FRUIT_IO_QA__);
                record(
                    'Production web-desktop QA Telemetry Stripped',
                    qaType === 'undefined',
                    `typeof window.__FRUIT_IO_QA__ === "${qaType}"`
                );
                await page.screenshot({ path: path.join(SHOTS_DIR, 'prod_03_desktop_home.png') });
                record('Production web-desktop 0 runtime errors', errs.length === 0, `${errs.length} errors`);
                report.errors.push(...errs);
                await ctx.close();
            } finally {
                server.close();
            }
        }

        // ============================================================
        // 3. STAGING MULTI-VIEWPORT E2E (390x844 DPR2/3, 375x667, 1280x720)
        // ============================================================
        console.log('\n[3/5] Staging full E2E across viewports, modes, modals, Pause & Revive...');
        const { server: stgServer, url: stgUrl } = await startStaticServer(STAGING_DIR);
        try {
            // 3A. Mobile 390x844 DPR 2
            const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
            const pageM = await ctxM.newPage();
            const errsM = [];
            pageM.on('pageerror', (e) => errsM.push(`stg-mobile pageerror: ${e.message}`));
            pageM.on('console', (m) => {
                if (m.type() === 'error') errsM.push(`stg-mobile console: ${m.text()}`);
            });

            const t0M = Date.now();
            await pageM.goto(stgUrl, { waitUntil: 'domcontentloaded' });
            await waitReady(pageM);
            const mobileReadyMs = Date.now() - t0M;
            await pageM.waitForFunction(() => window.__FRUIT_IO_QA__.modelsLoaded >= 10, { timeout: 12000 });
            const loadedM = await pageM.evaluate(() => window.__FRUIT_IO_QA__.modelsLoaded);
            record('Progressive GLB loading reaches 10/10', loadedM === 10, `loaded=${loadedM}, readyMs=${mobileReadyMs}`);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_01_mobile_home.png') });

            // Modes stays open when selecting mode
            await pageM.mouse.click(82, 804);
            await pageM.waitForTimeout(300);
            await pageM.mouse.click(278, 355);
            await pageM.waitForTimeout(300);
            const modePicked = await pageM.evaluate(() => window.__FRUIT_IO_QA__.mode);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_02_mobile_modes.png') });
            record('Modes modal stays open & selects mode', modePicked === 'teams', `mode=${modePicked}`);
            await pageM.keyboard.press('Escape');
            await pageM.waitForTimeout(200);

            // Heroes modal with live 3D preview
            await pageM.mouse.click(195, 804);
            await pageM.waitForTimeout(350);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_03_mobile_heroes.png') });
            await pageM.keyboard.press('Escape');
            await pageM.waitForTimeout(200);

            // Settings modal
            await pageM.mouse.click(308, 804);
            await pageM.waitForTimeout(300);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_04_mobile_settings.png') });
            await pageM.keyboard.press('Escape');
            await pageM.waitForTimeout(200);

            // Verify all 5 modes + 4 islands launch cleanly
            const modeCombos = [
                ['classic', 'circle'],
                ['small', 'circle'],
                ['fast', 'circle'],
                ['teams', 'circle'],
                ['islands', 'starfruit'],
                ['islands', 'crescent'],
                ['islands', 'twin_lagoon'],
            ];
            let allModesOk = true;
            for (const [mId, iId] of modeCombos) {
                await pageM.evaluate(([m, isl]) => {
                    window.__FRUIT_IO_QA__.actions.selectMode(m, isl);
                    window.__FRUIT_IO_QA__.actions.startMatch('apple');
                }, [mId, iId]);
                await pageM.waitForTimeout(260);
                const snap = await pageM.evaluate(() => ({
                    phase: window.__FRUIT_IO_QA__.phase,
                    alive: window.__FRUIT_IO_QA__.player?.alive,
                    mode: window.__FRUIT_IO_QA__.mode,
                }));
                if (snap.phase !== 'PLAYING' || !snap.alive || snap.mode !== mId) {
                    allModesOk = false;
                }
                if (mId === 'teams') {
                    await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_05_mobile_teams_hud.png') });
                }
                if (iId === 'starfruit') {
                    await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_06_mobile_starfruit_hud.png') });
                }
            }
            record('All 5 Modes + 4 Shaped Islands start cleanly', allModesOk, `${modeCombos.length} configs tested`);

            // Classic match -> Pause & Revive test
            await pageM.evaluate(() => {
                window.__FRUIT_IO_QA__.actions.selectMode('classic', 'circle');
                window.__FRUIT_IO_QA__.actions.startMatch('orange');
            });
            await pageM.waitForTimeout(450);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_07_mobile_hud_playing.png') });

            // Pause freeze
            await pageM.keyboard.press('Escape');
            await pageM.waitForTimeout(250);
            const p1 = await pageM.evaluate(() => ({ paused: window.__FRUIT_IO_QA__.paused, x: window.__FRUIT_IO_QA__.player?.x, z: window.__FRUIT_IO_QA__.player?.z }));
            await pageM.waitForTimeout(450);
            const p2 = await pageM.evaluate(() => ({ paused: window.__FRUIT_IO_QA__.paused, x: window.__FRUIT_IO_QA__.player?.x, z: window.__FRUIT_IO_QA__.player?.z }));
            record('Pause freezes simulation & stays paused', p1.paused && p2.paused && p1.x === p2.x && p1.z === p2.z, `x=${p1.x}, z=${p1.z}`);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_08_mobile_pause.png') });
            await pageM.keyboard.press('Escape');
            await pageM.waitForTimeout(200);

            // Atomic Revive transaction
            const g0 = await pageM.evaluate(() => window.__FRUIT_IO_QA__.gems);
            await pageM.evaluate(() => window.__FRUIT_IO_QA__.actions.forceSelfEliminate());
            await pageM.waitForTimeout(300);
            const revPhase = await pageM.evaluate(() => window.__FRUIT_IO_QA__.phase);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_09_mobile_revive.png') });
            await pageM.mouse.click(195, 512);
            await pageM.waitForTimeout(300);
            const afterRev = await pageM.evaluate(() => ({
                phase: window.__FRUIT_IO_QA__.phase,
                alive: window.__FRUIT_IO_QA__.player?.alive,
                gems: window.__FRUIT_IO_QA__.gems,
            }));
            record(
                'Atomic Revive modal & Gem deduction',
                revPhase === 'REVIVE_OFFER' && afterRev.phase === 'PLAYING' && afterRev.alive && afterRev.gems === g0 - 3,
                `offer=${revPhase}, after=${afterRev.phase}, gems ${g0}->${afterRev.gems}`
            );

            // Second death -> GAME_OVER
            await pageM.evaluate(() => window.__FRUIT_IO_QA__.actions.forceSelfEliminate());
            await pageM.waitForTimeout(350);
            const goPhase = await pageM.evaluate(() => window.__FRUIT_IO_QA__.phase);
            await pageM.screenshot({ path: path.join(SHOTS_DIR, 'final_10_mobile_gameover.png') });
            record('Second death skips Revive -> GAME_OVER', goPhase === 'GAME_OVER', `phase=${goPhase}`);

            // Mobile 390x844 baseline-matched perf sample (4s active gameplay)
            await pageM.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('strawberry'));
            await pageM.waitForTimeout(500);
            await pageM.keyboard.down('KeyD');
            const mobilePerf = await samplePerf(pageM, 4000);
            await pageM.keyboard.up('KeyD');
            report.benchmarks.mobile390x844 = { timeToReadyMs: mobileReadyMs, ...mobilePerf };

            // ============================================================
            // 4. 15x REPEATED RESTART MEMORY LEAK TEST
            // ============================================================
            console.log('\n[4/5] Running 15x repeated restart memory leak test...');
            const heapSamples = [];
            for (let r = 0; r < 15; r++) {
                await pageM.evaluate(() => window.__FRUIT_IO_QA__.actions.restartMatch());
                await pageM.waitForTimeout(220);
                const snap = await pageM.evaluate(() => ({
                    usedMB: performance.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2)) : null,
                    phase: window.__FRUIT_IO_QA__.phase,
                    aliveBots: window.__FRUIT_IO_QA__.aliveBots,
                }));
                heapSamples.push(snap.usedMB);
            }
            const firstHeap = heapSamples[0] ?? 0;
            const lastHeap = heapSamples[heapSamples.length - 1] ?? 0;
            const heapDeltaMB = Number((lastHeap - firstHeap).toFixed(2));
            report.leakTest = {
                restarts: 15,
                firstHeapMB: firstHeap,
                lastHeapMB: lastHeap,
                deltaMB: heapDeltaMB,
                samples: heapSamples,
            };
            record(
                '15x Repeated Restart Memory Leak Test',
                heapDeltaMB < 35,
                `heap ${firstHeap} MB -> ${lastHeap} MB (delta ${heapDeltaMB} MB)`
            );

            // ============================================================
            // 5. 60-SECOND GAMEPLAY SOAK TEST (Mobile 390x844)
            // ============================================================
            console.log('\n[5/5] Running 60-second active gameplay soak test...');
            await pageM.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('orange'));
            await pageM.waitForTimeout(300);
            const soakStartHeap = await pageM.evaluate(() =>
                performance.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2)) : 0
            );
            const dirs = ['KeyW', 'KeyD', 'KeyS', 'KeyA'];
            // Drive active movement during 60s soak
            const steerPromise = (async () => {
                for (let step = 0; step < 30; step++) {
                    const key = dirs[step % 4];
                    await pageM.keyboard.down(key);
                    await pageM.waitForTimeout(1800);
                    await pageM.keyboard.up(key);
                    const phase = await pageM.evaluate(() => window.__FRUIT_IO_QA__.phase);
                    if (phase === 'REVIVE_OFFER' || phase === 'GAME_OVER' || phase === 'VICTORY') {
                        await pageM.evaluate(() => window.__FRUIT_IO_QA__.actions.restartMatch());
                    }
                }
            })();
            const soakPerf = await samplePerf(pageM, 60000);
            await steerPromise;
            const soakEndHeap = await pageM.evaluate(() =>
                performance.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2)) : 0
            );
            report.soakTest = {
                durationSec: 60,
                startHeapMB: soakStartHeap,
                endHeapMB: soakEndHeap,
                heapDeltaMB: Number((soakEndHeap - soakStartHeap).toFixed(2)),
                ...soakPerf,
            };
            record(
                '60s Active Gameplay Soak Test',
                errsM.length === 0 && soakPerf.fps >= 45,
                `FPS=${soakPerf.fps}, avg=${soakPerf.avgMs}ms, p95=${soakPerf.p95Ms}ms, DC=${soakPerf.drawCalls}, heap ${soakStartHeap}->${soakEndHeap}MB`
            );

            report.errors.push(...errsM);
            await ctxM.close();

            // 3B. Compact Portrait 375x667 DPR 2 & High DPR 390x844 DPR 3
            for (const cfg of [
                { name: 'compact_375x667_dpr2', w: 375, h: 667, dpr: 2 },
                { name: 'iphone_390x844_dpr3', w: 390, h: 844, dpr: 3 },
            ]) {
                const ctxV = await browser.newContext({ viewport: { width: cfg.w, height: cfg.h }, deviceScaleFactor: cfg.dpr });
                const pageV = await ctxV.newPage();
                const errsV = [];
                pageV.on('pageerror', (e) => errsV.push(`${cfg.name} pageerror: ${e.message}`));
                pageV.on('console', (m) => { if (m.type() === 'error') errsV.push(`${cfg.name} console: ${m.text()}`); });
                await pageV.goto(stgUrl, { waitUntil: 'domcontentloaded' });
                await waitReady(pageV);
                await pageV.screenshot({ path: path.join(SHOTS_DIR, `final_${cfg.name}_home.png`) });
                await pageV.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('pineapple'));
                await pageV.waitForTimeout(500);
                await pageV.screenshot({ path: path.join(SHOTS_DIR, `final_${cfg.name}_hud.png`) });
                record(`Viewport ${cfg.name} renders cleanly`, errsV.length === 0, `${errsV.length} errors`);
                report.errors.push(...errsV);
                await ctxV.close();
            }

            // 3C. Desktop 1280x720 DPR 1 + Dynamic Resize + Perf Benchmark
            const ctxD = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
            const pageD = await ctxD.newPage();
            const errsD = [];
            pageD.on('pageerror', (e) => errsD.push(`stg-desktop pageerror: ${e.message}`));
            pageD.on('console', (m) => { if (m.type() === 'error') errsD.push(`stg-desktop console: ${m.text()}`); });

            const t0D = Date.now();
            await pageD.goto(stgUrl, { waitUntil: 'domcontentloaded' });
            await waitReady(pageD);
            const desktopReadyMs = Date.now() - t0D;
            await pageD.screenshot({ path: path.join(SHOTS_DIR, 'final_11_desktop_home.png') });

            await pageD.evaluate(() => window.__FRUIT_IO_QA__.actions.startMatch('watermelon'));
            await pageD.waitForTimeout(500);
            await pageD.screenshot({ path: path.join(SHOTS_DIR, 'final_12_desktop_hud.png') });
            const desktopPerf = await samplePerf(pageD, 4000);
            report.benchmarks.desktop1280x720 = { timeToReadyMs: desktopReadyMs, ...desktopPerf };

            // Dynamic resize Landscape -> Portrait -> Landscape
            await pageD.setViewportSize({ width: 390, height: 844 });
            await pageD.waitForTimeout(450);
            await pageD.screenshot({ path: path.join(SHOTS_DIR, 'final_13_dynamic_resize_portrait.png') });
            await pageD.setViewportSize({ width: 1280, height: 720 });
            await pageD.waitForTimeout(450);
            await pageD.screenshot({ path: path.join(SHOTS_DIR, 'final_14_dynamic_resize_landscape.png') });
            record('Desktop 1280x720 & dynamic resize clean', errsD.length === 0, `FPS=${desktopPerf.fps}, DC=${desktopPerf.drawCalls}, readyMs=${desktopReadyMs}`);
            report.errors.push(...errsD);
            await ctxD.close();
        } finally {
            stgServer.close();
        }
    } finally {
        await browser.close();
    }

    const reportPath = process.env.FRUITOPIA_REPORT_JSON || path.join(__dirname, 'qa_report_v2.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log('\n=== SUMMARY ===');
    const passed = report.checks.filter((c) => c.pass).length;
    console.log(`CHECKS: ${passed}/${report.checks.length} PASSED, ERRORS: ${report.errors.length}`);
    console.log('BUNDLES:', JSON.stringify(report.bundles));
    console.log('BENCHMARKS:', JSON.stringify(report.benchmarks));
    console.log('LEAK:', JSON.stringify({ first: report.leakTest?.firstHeapMB, last: report.leakTest?.lastHeapMB, delta: report.leakTest?.deltaMB }));
    console.log('SOAK:', JSON.stringify(report.soakTest));
    if (passed !== report.checks.length || report.errors.length > 0) {
        console.error('FAILURES:', report.checks.filter((c) => !c.pass), report.errors);
        process.exit(1);
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
