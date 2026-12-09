import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('C:/Users/DELL/AppData/Local/npm-cache/_npx/8399c221d38f6d1b/node_modules/playwright')); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'qa', 'stitch-screenshots'); fs.mkdirSync(SHOTS, { recursive: true });
let report = { generated: new Date().toISOString(), checks: [], errors: [], measurements: {}, fixtures: 'Progressed saves, simulated eliminations and an invulnerable benchmark head are test-only fixtures. Navigation, purchases, rewards, input and revival use real pointer/key events.' };
const productionOnly = process.env.FRUITOPIA_PRODUCTION_ONLY === '1';
if (productionOnly) {
    report = JSON.parse(fs.readFileSync(path.join(ROOT,'qa','stitch-results.json'),'utf8'));
    if (report.failure) throw new Error('Complete staging QA successfully before adding production checks');
    report.checks = report.checks.filter(check=>!check.name.endsWith('production boots without QA bridge'));
}
const servers = [], contexts = [];
const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.png':'image/png', '.jpg':'image/jpeg', '.ttf':'font/ttf', '.woff':'font/woff', '.wasm':'application/wasm' };
async function serve(dir) {
    const root = path.join(ROOT, 'build', dir);
    const server = http.createServer((req,res) => {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
        const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type':mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store' }); fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); servers.push(server);
    return `http://127.0.0.1:${server.address().port}/`;
}
const today = () => { const d=new Date(); return Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000); };
function richProfile() {
    return { version:3, points:5000, playerName:'DâuTâyPro', selectedFruitId:'strawberry', selectedModeId:'classic', selectedIslandId:'circle', selectedWorldId:'strawberry',
        unlockedFruitIds:['strawberry','orange','watermelon','grape','blueberry'], unlockedWorldIds:['strawberry','orange','watermelon','grape'], completedWorldIds:['orange'],
        bestPercentByKey:{'strawberry:classic':24,'orange:classic':100},bestPercentByWorld:{strawberry:24,orange:100},
        stats:{gamesPlayed:2,totalKills:6,orbsUsed:0,maxPercent:100,victories:1,modesPlayed:['classic'],chestsOpened:1},
        settings:{sfx:true,bgm:false,controlStyle:'floating',haptics:false,quality:'high'},upgrades:{speed:3,territory:2,shield:1},
        streak:{days:5,best:5,lastPlayedDay:today()},daily:{day:today(),territory:30,kills:6,matches:2,claimedMissions:[],streakClaimed:false},settledMatches:[] };
}
const boot = () => window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');
async function read(page) {
    return page.evaluate(() => { const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap'); return {
        phase:b._sim.phase, paused:b._isPaused, page:b._menus.page, points:b._store.points, profile:JSON.parse(JSON.stringify(b._store.profile)),
        player:b._sim.player ? {x:b._sim.player.x,z:b._sim.player.z,angle:b._sim.player.angle,territory:b._sim.player.territoryPercent,shield:b._sim.player.shieldTimer,starting:b._sim.startingPercent,elapsed:b._sim.elapsedPlaySec} : null,
        train:b._sim.trainFruitIds.slice(),recruited:b._sim.trainRecruited,revived:b._sim.hasRevivedThisMatch,
        mainCamera:b._cameraCtrl.camera.enabled, previewCamera:b._previewStage._camera.enabled,
    }; });
}
async function center(page, name) {
    return page.evaluate((name) => {
        const cc=window.cc; const root=cc.director.getScene(); let found;
        function visit(n) { if(!n.activeInHierarchy)return; if(n.name===name)found=n; for(const c of n.children)visit(c); } visit(root);
        if(!found)throw new Error('Missing active node: '+name);
        const t=found.getComponent(cc.UITransformComponent), rect=t.getBoundingBoxToWorld();
        const view=cc.view.getVisibleSize(), canvas=document.querySelector('canvas').getBoundingClientRect();
        const button=found.getComponent(cc.Button);
        return { x:canvas.left+(rect.x+rect.width/2)/view.width*canvas.width, y:canvas.top+(view.height-rect.y-rect.height/2)/view.height*canvas.height,
            enabled:button?.interactable ?? true, width:rect.width/view.width*canvas.width, height:rect.height/view.height*canvas.height };
    },name);
}
async function click(page,name) { const p=await center(page,name); assert(p.enabled, name+' disabled'); await page.mouse.click(p.x,p.y); await page.waitForTimeout(120); }
async function shot(page,name) { await page.screenshot({path:path.join(SHOTS,name+'.png')}); }
async function acknowledgeUnlocks(page) {
    for(let i=0;i<10;i++) {
        const open=await page.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._unlockModal.isOpen);
        if(!open)return;
        await click(page,'UnlockAcknowledgeBtn');
    }
    throw new Error('Unlock queue did not drain');
}
async function check(name,run) {
    const started=Date.now(); try { const details=await run(); report.checks.push({name,status:'PASS',ms:Date.now()-started,...(details?{details}:{})}); console.log('[PASS]',name); }
    catch(error) {
        const pages=browser.contexts().flatMap(c=>c.pages());const page=pages.at(-1);
        if(page){ await shot(page,'failure'); try{console.error('Failure state:',JSON.stringify(await read(page)));}catch{} }
        report.checks.push({name,status:'FAIL',error:String(error)}); console.error('[FAIL]',name,error); throw error;
    }
}
let browser;
async function open(url, {width=390,height=844,dpr=2,profile=null,legacy=null}={}) {
    const context=await browser.newContext({ viewport:{width,height},deviceScaleFactor:dpr,hasTouch:true }); contexts.push(context);
    await context.addInitScript(({profile,legacy}) => {
        if (!sessionStorage.getItem('fruitopia-test-seeded')) {
            localStorage.clear(); if(profile)localStorage.setItem('fruitopia_profile_v3',JSON.stringify(profile));
            if(legacy)localStorage.setItem('fruitopia_profile_v2',JSON.stringify(legacy));
            sessionStorage.setItem('fruitopia-test-seeded','1');
        }
    },{profile,legacy});
    const page=await context.newPage();
    page.on('pageerror',e=>report.errors.push(String(e))); page.on('console',message=>{ if(message.type()==='error')report.errors.push(message.text()); });
    const start=Date.now(); await page.goto(url); await page.waitForFunction(()=>window.__FRUIT_IO_QA__?.ready,{timeout:45000});
    await page.waitForFunction(()=>window.__FRUIT_IO_QA__.modelsLoaded===10);
    await page.waitForTimeout(150); return {page,context,readyMs:Date.now()-start};
}

try {
    browser=await chromium.launch({headless:true,executablePath:process.env.FRUITOPIA_CHROME || 'C:/Users/DELL/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',args:['--enable-precise-memory-info','--js-flags=--expose-gc']});
    if (!productionOnly) {
    const staging=await serve('web-mobile-staging');
    const fresh=await open(staging), p=fresh.page;
    report.measurements.readyMs=fresh.readyMs;
    await check('Fresh home, fonts, 3D rotatable preview, points economy and hidden arena',async()=>{
        const s=await read(p); assert.equal(s.points,350); assert.equal(s.page,'home'); assert.equal(s.mainCamera,false); assert.equal(s.previewCamera,true);
        report.measurements.renderer=await p.evaluate(()=>{
            const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
            const extension=gl?.getExtension('WEBGL_debug_renderer_info');return extension?gl.getParameter(extension.UNMASKED_RENDERER_WEBGL):gl?.getParameter(gl.RENDERER);
        });
        const fonts=await p.evaluate(()=>{const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');return b._menus.startRoot.getComponentsInChildren(window.cc.Label).map(l=>l.font?.name);});
        assert(fonts.includes('Baloo2')&&fonts.includes('Nunito')&&fonts.includes('Sono'));
        // Verify interactive 360-degree 3D drag rotation on Home IslandShowcase
        const showcase=await center(p,'IslandShowcase');
        const yawBefore=await p.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._previewStage.yawDeg);
        await p.mouse.move(showcase.x-60,showcase.y); await p.mouse.down();
        for(let i=1;i<=8;i++){ await p.mouse.move(showcase.x-60+i*18,showcase.y-i*2); await p.waitForTimeout(16); }
        await p.mouse.up(); await p.waitForTimeout(120);
        const yawAfter=await p.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._previewStage.yawDeg);
        assert(Math.abs(yawAfter-yawBefore)>20,'Home 3D showcase must rotate on drag');
        await shot(p,'01-home');
    });
    await check('Real navigation, 3D fruit inspection drag and vertical scroll show all ten fruit cards',async()=>{
        await click(p,'Tab_fruits'); assert.equal((await read(p)).page,'fruits'); assert.equal((await read(p)).previewCamera,true);
        // Inspect a locked fruit in 3D and drag-rotate it
        await click(p,'Fruit_pineapple');
        const pad=await center(p,'Fruit3DPreviewPad');
        const yaw0=await p.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._previewStage.yawDeg);
        await p.mouse.move(pad.x-40,pad.y); await p.mouse.down();
        for(let i=1;i<=6;i++){ await p.mouse.move(pad.x-40+i*16,pad.y); await p.waitForTimeout(16); }
        await p.mouse.up(); await p.waitForTimeout(100);
        const yaw1=await p.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._previewStage.yawDeg);
        assert(Math.abs(yaw1-yaw0)>15,'Fruits 3D inspection pad must rotate on drag');
        await shot(p,'02-fruits');
        const before=await p.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._menus.startRoot.getChildByName('PageSurfaceHolder').getChildByName('PageScroll').getComponent(window.cc.ScrollView).content.position.y);
        const cdp=await p.context().newCDPSession(p); await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:190,y:680}]});
        for(let i=1;i<=12;i++) {await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:190,y:680-i*26}]});await p.waitForTimeout(16);}
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(180);
        const after=await p.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._menus.startRoot.getChildByName('PageSurfaceHolder').getChildByName('PageScroll').getComponent(window.cc.ScrollView).content.position.y);
        assert(after>before+30); await shot(p,'03-fruits-scrolled');
        await click(p,'DockHome'); await click(p,'Tab_maps'); await shot(p,'04-maps');
        await click(p,'DockHome'); await click(p,'Tab_streak'); await shot(p,'05-streak-new');
    });
    await check('Upgrade buttons deduct exact costs and persist after reload',async()=>{
        await click(p,'Tab_upgrades'); await click(p,'BuyUpgrade_speed'); let s=await read(p); assert.equal(s.points,200);assert.equal(s.profile.upgrades.speed,1);
        await click(p,'BuyUpgrade_speed');s=await read(p);assert.equal(s.points,0);assert.equal(s.profile.upgrades.speed,2);
        assert.equal((await center(p,'BuyUpgrade_speed')).enabled,false);
        await p.reload();await p.waitForFunction(()=>window.__FRUIT_IO_QA__?.ready);s=await read(p);assert.equal(s.points,0);assert.equal(s.profile.upgrades.speed,2);
    });
    await fresh.context.close();
    await check('Legacy save migration opens earned maps and drains every startup unlock notice',async()=>{
        const legacy={coins:123,gems:7,selectedFruitId:'apple',selectedModeId:'classic',selectedIslandId:'circle',unlockedFruitIds:['strawberry','orange','apple'],
            bestPercentByKey:{classic:50},stats:{gamesPlayed:4,totalKills:3,orbsUsed:3,maxPercent:50,victories:0,modesPlayed:['classic','islands']}};
        const {page,context}=await open(staging,{legacy});await acknowledgeUnlocks(page);
        const state=await read(page);assert.equal(state.points,473);assert.equal(state.profile.version,3);
        assert(state.profile.unlockedWorldIds.includes('watermelon'));assert(state.profile.unlockedFruitIds.includes('pineapple'));
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('fruitopia_profile_v2')).coins),123);
        await click(page,'Tab_maps');assert.equal((await center(page,'PlayMap_watermelon')).enabled,true);await context.close();
    });
    const progressed=await open(staging,{profile:richProfile()}), page=progressed.page;
    await check('Daily claims grant once and refresh points across pages',async()=>{
        await click(page,'Tab_streak');await shot(page,'06-streak-day5');let s=await read(page),before=s.points;
        await click(page,'ClaimStreak');s=await read(page);assert.equal(s.points,before+200);assert.equal(s.profile.daily.streakClaimed,true);
        await acknowledgeUnlocks(page);
        await click(page,'ClaimMission_territory');assert.equal((await read(page)).points,before+350);
        assert.equal((await center(page,'ClaimMission_territory')).enabled,false); await shot(page,'07-streak-claimed');
        await click(page,'Tab_upgrades'); await shot(page,'08-upgrades');
    });
    await check('Profile name editor, career data, settings and tutorial work',async()=>{
        await click(page,'DockHome'); await click(page,'OpenProfile'); await shot(page,'09-profile');
        await click(page,'EditPlayerName');const input=page.locator('input:visible');await input.fill('CamVui');await input.press('Enter');await page.mouse.click(195,90);await page.waitForTimeout(100);
        assert.equal((await read(page)).profile.playerName,'CamVui');
        await click(page,'ProfileBackHome'); await click(page,'OpenSettings');await shot(page,'10-settings');
        const before=(await read(page)).profile.settings.sfx;await click(page,'SfxToggle');assert.equal((await read(page)).profile.settings.sfx,!before);
        await click(page,'ControlsToggle');assert.equal((await read(page)).profile.settings.controlStyle,'fixed');
        await click(page,'OpenTutorial');await shot(page,'11-guide');for(let i=0;i<3;i++)await click(page,'GuideNext');assert.equal((await read(page)).page,'home');
    });
    await check('Boost is player-only, real keyboard/touch steering and pause/resume',async()=>{
        const before=(await read(page)).points;await click(page,'StartBiggerBtn');await click(page,'PlayNowBtn');await page.waitForTimeout(120);
        let s=await read(page);assert.equal(s.phase,'PLAYING');assert.equal(s.points,before-150);assert(s.player.starting>1.5);
        await page.keyboard.down('KeyD');await page.waitForTimeout(350);await page.keyboard.up('KeyD');
        const moved=await read(page);assert(Math.hypot(moved.player.x-s.player.x,moved.player.z-s.player.z)>0.5);
        const cdp=await page.context().newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:180,y:610}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:130,y:560}]});await page.waitForTimeout(250);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await shot(page,'12-gameplay');await click(page,'PauseBtn');s=await read(page);assert.equal(s.paused,true);await shot(page,'13-pause');
        await page.waitForTimeout(250);assert.equal((await read(page)).player.elapsed,s.player.elapsed);await click(page,'ResumeBtn');assert.equal((await read(page)).paused,false);
    });
    await check('Six real 3D trophy wagons, combo streak, Fruit Surge and revival transaction',async()=>{
        await page.evaluate(()=>{const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap'); const p=b._sim.player;for(const bot of b._sim.contestants.filter(c=>c.isBot).slice(0,6)) b._sim.eliminateContestant(bot,p,'QA trail-cut fixture');});
        await page.waitForTimeout(350);let s=await read(page);assert.equal(s.train.length,6);assert.equal(s.recruited,6);await shot(page,'14-fruit-train');
        const comboInfo=await page.evaluate(()=>{const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');return {streak:b._sim.playerComboStreak,gauge:b._sim.playerSkillGauge,comboPts:b._sim.matchComboPoints};});
        assert(comboInfo.streak>=6 && comboInfo.gauge===100 && comboInfo.comboPts>0,'Six kills must build combo streak and charge 100% Skill Gauge');
        await click(page,'ActivateOrbBtn');
        const postSurge=await page.evaluate(()=>{const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');return {gauge:b._sim.playerSkillGauge,speed:b._sim.player.speedOrbTimer,shield:b._sim.player.shieldTimer};});
        assert(postSurge.gauge===0 && postSurge.speed>2 && postSurge.shield>2,'Activating 100% Skill Gauge must trigger Fruit Surge');
        const rendered=await page.evaluate(()=>window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap')._trainView._slots.filter(s=>s.root.active).length);assert(rendered>0);
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:170,y:610}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:150,y:570}]});await page.waitForTimeout(100);
        const joystick=await center(page,'JoystickBase'), train=await center(page,'FruitTrainDock');
        assert(joystick.y+joystick.height/2<train.y-train.height/2,'Fixed joystick must clear the train dock');
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        const orbAuto=await page.evaluate(()=>{const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');const p=b._sim.player;p.speedOrbTimer=0;p.shieldTimer=0;const o1=b._sim.spawnOrbAt('speed',p.x+0.4,p.z);const o2=b._sim.spawnOrbAt('shield',p.x-0.4,p.z);b._sim.step(1/60);return {o1Active:o1.active,o2Active:o2.active,speed:p.speedOrbTimer,shield:p.shieldTimer};});
        assert(!orbAuto.o1Active && !orbAuto.o2Active && orbAuto.speed>3 && orbAuto.shield>3,'Touching items must immediately collect and activate them');
        await page.evaluate(()=>window.__FRUIT_IO_QA__.actions.forceSelfEliminate());await page.waitForTimeout(150);assert.equal((await read(page)).phase,'REVIVE_OFFER');await shot(page,'15-revive');
        const before=(await read(page)).points;await click(page,'ConfirmReviveBtn');s=await read(page);assert.equal(s.phase,'PLAYING');assert.equal(s.points,before-150);assert.equal(s.train.length,6,'Revive must preserve the 6-car Fruit Train');assert.equal(s.revived,true);assert(s.player.shield>1);
        await page.evaluate(()=>window.__FRUIT_IO_QA__.actions.forceSelfEliminate());await page.waitForTimeout(150);assert.equal((await read(page)).phase,'GAME_OVER');
    });
    await check('Result rewards, sequential unlock showcase and replay/home',async()=>{
        await page.waitForTimeout(260);
        await shot(page,'16-unlock');
        await acknowledgeUnlocks(page);
        await page.waitForTimeout(820);
        await shot(page,'17-result');const s=await read(page);assert(s.profile.unlockedFruitIds.includes('pineapple'));
        await click(page,'RestartBtn');assert.equal((await read(page)).phase,'PLAYING');await click(page,'PauseBtn');await click(page,'PauseHomeBtn');assert.equal((await read(page)).page,'home');
    });
    await progressed.context.close();
    for(const viewport of [{width:375,height:667,dpr:2},{width:390,height:844,dpr:3},{width:1280,height:720,dpr:1}]){
        await check(`Viewport ${viewport.width}x${viewport.height} DPR${viewport.dpr}`,async()=>{
            const {page,context}=await open(staging,{...viewport,profile:richProfile()});await shot(page,`18-home-${viewport.width}-dpr${viewport.dpr}`);
            for(const tab of ['Tab_maps','Tab_fruits','Tab_streak','Tab_upgrades']){await click(page,tab);const r=await center(page,'DockHome');assert(r.y>0&&r.y<viewport.height);await shot(page,`19-${tab}-${viewport.width}-dpr${viewport.dpr}`);}
            await click(page,'DockHome');await click(page,'PlayNowBtn');await page.waitForTimeout(150);await shot(page,`20-gameplay-${viewport.width}-dpr${viewport.dpr}`);
            await page.setViewportSize({width:viewport.height,height:viewport.width});await page.waitForTimeout(200);await shot(page,`21-rotated-${viewport.width}`);await context.close();
        });
    }
    await check('All five mode cards in Maps tab launch the selected world',async()=>{
        const {page,context}=await open(staging,{profile:richProfile()});
        for(const mode of ['classic','small_map','fast_speed','teams','islands']){
            await click(page,'Tab_maps');
            await click(page,'Mode_'+mode);await click(page,'DockHome');await click(page,'PlayNowBtn');assert.equal((await read(page)).phase,'PLAYING');
            await click(page,'PauseBtn');await click(page,'PauseHomeBtn');
        }await context.close();
    });
    await check('All four map cards launch the actual shaped arena',async()=>{
        const {page,context}=await open(staging,{profile:richProfile()});
        for(const world of ['strawberry','orange','watermelon','grape']) {
            await click(page,'Tab_maps');await click(page,'PlayMap_'+world);await page.waitForTimeout(150);
            const state=await read(page);assert.equal(state.profile.selectedWorldId,world);assert.equal(state.phase,'PLAYING');
            await shot(page,'24-world-'+world);await click(page,'PauseBtn');await click(page,'PauseHomeBtn');
        }
        await context.close();
    });
    await check('15 restarts release scene resources and a 60-second six-wagon soak stays responsive',async()=>{
        const {page,context}=await open(staging,{profile:richProfile()});await click(page,'PlayNowBtn');await page.waitForTimeout(400);
        const before=await page.evaluate(()=>{window.gc?.();return performance.memory?.usedJSHeapSize;});
        for(let i=0;i<15;i++){await page.evaluate(()=>window.__FRUIT_IO_QA__.actions.restartMatch());await page.waitForTimeout(100);}
        const after=await page.evaluate(()=>{window.gc?.();return performance.memory?.usedJSHeapSize;});
        report.measurements.restartHeapMB={before:before/1048576,after:after/1048576,delta:(after-before)/1048576};assert(after-before<12*1048576);
        await page.evaluate(()=>{const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');b._sim.trainFruitIds.push('orange','grape','watermelon','lemon','apple','pineapple');});
        const duration=Number(process.env.FRUITOPIA_SOAK_MS||60000);
        report.measurements.soak=await page.evaluate((duration)=>new Promise(resolve=>{
            const b=window.cc.director.getScene().getChildByName('Canvas').getComponent('GameBootstrap');const frames=[];let previous=performance.now(),start=previous;
            const tick=(now)=>{const p=b._sim.player;if(p){p.shieldGraceTimer=2;b._sim.setPlayerTargetAngle(Math.atan2(-p.z,-p.x)+0.5);}
                frames.push(now-previous);previous=now;if(now-start<duration)requestAnimationFrame(tick);else{const sorted=frames.slice(1).sort((a,b)=>a-b);resolve({durationMs:now-start,frames:sorted.length,avgMs:sorted.reduce((a,b)=>a+b,0)/sorted.length,p95Ms:sorted[Math.floor(sorted.length*.95)],phase:b._sim.phase,cars:b._sim.trainFruitIds.length});}};requestAnimationFrame(tick);
        }),duration);
        assert.equal(report.measurements.soak.phase,'PLAYING');assert.equal(report.measurements.soak.cars,6);await shot(page,'22-soak-six-cars');await context.close();
    });
    }
    if(!process.env.FRUITOPIA_SKIP_PRODUCTION) for(const platform of ['web-mobile','web-desktop']){
        await check(platform+' production boots without QA bridge',async()=>{
            const url=await serve(platform),context=await browser.newContext({viewport:{width:390,height:844}});contexts.push(context);const page=await context.newPage();
            page.on('pageerror',e=>report.errors.push(String(e)));
            page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});await page.goto(url);
            await page.waitForFunction(()=>{const c=window.cc?.director?.getScene()?.getChildByName('Canvas');return c?.getChildByName('StartScreenRoot')?.active && !c?.getChildByName('SplashScreenRoot');},{timeout:45000});
            assert.equal(await page.evaluate(()=>typeof window.__FRUIT_IO_QA__),'undefined');
            if(!report.measurements.renderer)report.measurements.renderer=await page.evaluate(()=>{
                const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
                const extension=gl?.getExtension('WEBGL_debug_renderer_info');return extension?gl.getParameter(extension.UNMASKED_RENDERER_WEBGL):gl?.getParameter(gl.RENDERER);
            });
            await shot(page,'23-production-'+platform);await context.close();
        });
    }
    assert.deepEqual(report.errors,[],'Runtime console/page errors');
} catch(error){report.failure=String(error);process.exitCode=1;}
finally{
    fs.writeFileSync(path.join(ROOT,'qa','stitch-results.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({passed:report.checks.filter(c=>c.status==='PASS').length,failed:report.checks.filter(c=>c.status==='FAIL').length,errors:report.errors,measurements:report.measurements,failure:report.failure},null,2));
    await browser?.close();for(const server of servers)server.close();
}
