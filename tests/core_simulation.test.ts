import {
    RANDOM_FRUIT_ID,
    buildFruitCatalog,
    createDynamicFruitTheme,
    formatFruitDisplayName,
    normalizeFruitId,
    resolveFruitNameFromAsset,
} from '../assets/scripts/config/FruitCatalog';
import { GameConfig } from '../assets/scripts/config/GameConfig';
import { TerritoryGrid, CELL_EMPTY, CELL_OUTSIDE } from '../assets/scripts/core/TerritoryGrid';
import { CombatResolver } from '../assets/scripts/core/CombatResolver';
import { GameSimulation } from '../assets/scripts/core/GameSimulation';
import { SeededRandom } from '../assets/scripts/core/MathUtils';

const assert = {
    ok(cond: unknown, msg?: string): void {
        if (!cond) throw new Error(msg || 'Assertion failed: expected truthy');
    },
    equal<T>(actual: T, expected: T, msg?: string): void {
        if (actual !== expected) {
            throw new Error(msg || `Assertion failed: expected ${String(expected)}, got ${String(actual)}`);
        }
    },
};

let passed = 0;
function test(name: string, fn: () => void) {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
}

console.log('=== Fruit.io Pure Core Simulation Unit Tests ===');

test('1. Circular arena initializes playable cells and outside ring accurately', () => {
    const grid = new TerritoryGrid(GameConfig);
    const expectedArea = Math.PI * GameConfig.ARENA_RADIUS_CELLS * GameConfig.ARENA_RADIUS_CELLS;
    assert.ok(Math.abs(grid.totalPlayableCells - expectedArea) / expectedArea < 0.01);
    assert.equal(grid.getOwnerAt(grid.centerCell, grid.centerCell), CELL_EMPTY);
    assert.equal(grid.getOwnerAt(0, 0), CELL_OUTSIDE);
    assert.equal(grid.getOwnerAt(GameConfig.GRID_SIZE - 1, GameConfig.GRID_SIZE - 1), CELL_OUTSIDE);
});

test('2. Simple rectangular loop capture fills enclosed interior and clears trail', () => {
    const grid = new TerritoryGrid(GameConfig);
    const cx = grid.centerCell;
    const cz = grid.centerCell;
    grid.stampCircle(cx, cz, 8, 1);
    const before = grid.getOwnerCellCount(1);

    // Draw closed U-loop extending 12 cells east of base
    for (let x = cx + 6; x <= cx + 20; x++) grid.setTrailCell(grid.indexOf(x, cz - 5), 1);
    for (let z = cz - 5; z <= cz + 5; z++) grid.setTrailCell(grid.indexOf(cx + 20, z), 1);
    for (let x = cx + 6; x <= cx + 20; x++) grid.setTrailCell(grid.indexOf(x, cz + 5), 1);

    const res = grid.captureLoop(1);
    assert.ok(res.interiorCellsCaptured > 60, `Expected >60 interior cells, got ${res.interiorCellsCaptured}`);
    assert.equal(grid.getOwnerAt(cx + 15, cz), 1, 'Interior cell must be captured');
    assert.equal(grid.getTrailAt(cx + 20, cz), CELL_EMPTY, 'Trail must be cleared after capture');
    assert.ok(grid.getOwnerCellCount(1) > before + 80);
});

test('3. >180-degree wraparound loop never wipes player territory (fixes Color Path.io bug)', () => {
    const grid = new TerritoryGrid(GameConfig);
    const cx = grid.centerCell;
    const cz = grid.centerCell;
    grid.stampCircle(cx, cz, 8, 1);
    const before = grid.getOwnerCellCount(1);

    // Draw massive 270-degree loop wrapping North -> East -> South -> West around base
    const r = 18;
    for (let z = cz - 8; z >= cz - r; z--) grid.setTrailCell(grid.indexOf(cx, z), 1);
    for (let x = cx; x <= cx + r; x++) grid.setTrailCell(grid.indexOf(x, cz - r), 1);
    for (let z = cz - r; z <= cz + r; z++) grid.setTrailCell(grid.indexOf(cx + r, z), 1);
    for (let x = cx + r; x >= cx - r; x--) grid.setTrailCell(grid.indexOf(x, cz + r), 1);
    for (let z = cz + r; z >= cz; z--) grid.setTrailCell(grid.indexOf(cx - r, z), 1);
    for (let x = cx - r; x <= cx - 7; x++) grid.setTrailCell(grid.indexOf(x, cz), 1);

    const res = grid.captureLoop(1);
    assert.ok(grid.getOwnerCellCount(1) > before + 400, 'Wraparound capture must strictly expand territory');
    assert.equal(grid.getOwnerAt(cx, cz), 1, 'Original base center must stay intact');
    assert.equal(grid.getOwnerAt(cx + 12, cz + 12), 1, 'Wrapped SE quadrant must be captured');
    assert.ok(res.totalGained > 400);
});

test('4. Capturing over enemy territory steals cells and detects fully swallowed enemy', () => {
    const grid = new TerritoryGrid(GameConfig);
    const cx = grid.centerCell;
    const cz = grid.centerCell;
    grid.stampCircle(cx - 10, cz, 8, 1);
    grid.stampCircle(cx + 10, cz, 5, 2); // small enemy base completely inside player's next loop
    const enemyBefore = grid.getOwnerCellCount(2);
    assert.ok(enemyBefore > 60);

    // Enclose enemy base (cx+10, cz, radius 5 -> x in [5..15], z in [-5..5]) anchored solidly onto player's circle
    for (let x = cx - 10; x <= cx + 20; x++) grid.setTrailCell(grid.indexOf(x, cz - 7), 1);
    for (let z = cz - 7; z <= cz + 7; z++) grid.setTrailCell(grid.indexOf(cx + 20, z), 1);
    for (let x = cx - 10; x <= cx + 20; x++) grid.setTrailCell(grid.indexOf(x, cz + 7), 1);

    const res = grid.captureLoop(1);
    assert.ok(res.stolenFromIds.includes(2), 'Enemy id=2 must be reported in stolenFromIds');
    assert.equal(grid.getOwnerCellCount(2), 0, 'Swallowed enemy must have 0 cells left');
});

test('5. Trail-cutting eliminates opponent, clears territory, credits kill, and removes from leaderboard', () => {
    const sim = new GameSimulation({ ...GameConfig, BOT_COUNT: 1 }, new SeededRandom(42));
    sim.startMatch('strawberry', 'Player');
    const player = sim.player!;
    const bot = sim.contestants.find((c) => c.isBot)!;
    assert.ok(player && bot && player.alive && bot.alive);

    // Place bot outside its own base & lay its exposed trail segment directly ahead of player (North of player)
    const pCoord = sim.grid.worldToGrid(player.x, player.z);
    const botOutWorld = sim.grid.gridToWorld(pCoord.gx + 6, pCoord.gz - 14);
    bot.x = botOutWorld.wx;
    bot.z = botOutWorld.wz;
    bot.prevGx = pCoord.gx + 6;
    bot.prevGz = pCoord.gz - 14;
    for (let dx = -4; dx <= 4; dx++) {
        const idx = sim.grid.indexOf(pCoord.gx + dx, pCoord.gz - 3);
        sim.grid.setTrailCell(idx, bot.id);
        bot.trailCells.push(idx);
    }
    bot.outside = true;
    player.angle = -Math.PI / 2;
    player.targetAngle = -Math.PI / 2;

    for (let step = 0; step < 30; step++) {
        sim.step(1 / 60);
    }

    assert.equal(bot.alive, false, 'Bot must be eliminated when player slices its trail');
    assert.equal(player.alive, true, 'Player slicing enemy trail must survive');
    assert.equal(player.kills, 1, 'Player must gain 1 kill');
    assert.equal(sim.grid.getOwnerCellCount(bot.id), 0, 'Eliminated bot territory must be cleared immediately');
    const lb = sim.getLeaderboard(5);
    assert.ok(!lb.some((e) => e.id === bot.id), 'Dead bot must NOT appear in leaderboard');
});

test('6. Crossing own trail is safe by default (LETHAL_SELF_TRAIL=false) and still captures cleanly on return', () => {
    assert.equal(GameConfig.LETHAL_SELF_TRAIL, false, 'Default GameConfig must have LETHAL_SELF_TRAIL=false');
    const sim = new GameSimulation({ ...GameConfig, BOT_COUNT: 0 }, new SeededRandom(7));
    sim.startMatch('orange', 'Tester');
    const p = sim.player!;
    const beforeCells = p.territoryCells;

    // Drive straight North out of base, then loop East -> South -> West directly across own older trail
    p.angle = -Math.PI / 2;
    p.targetAngle = -Math.PI / 2;
    for (let i = 0; i < 65; i++) sim.step(1 / 60);
    assert.equal(p.outside, true);
    assert.equal(p.alive, true);

    sim.setPlayerTargetAngle(0);
    for (let i = 0; i < 25; i++) sim.step(1 / 60);

    sim.setPlayerTargetAngle(Math.PI / 2);
    for (let i = 0; i < 25; i++) sim.step(1 / 60);

    // Deliberately drive West straight through our older Northbound trail -> MUST survive!
    sim.setPlayerTargetAngle(Math.PI);
    for (let i = 0; i < 90; i++) sim.step(1 / 60);

    assert.equal(p.alive, true, 'Crossing own trail must NOT eliminate player when LETHAL_SELF_TRAIL=false');
    assert.equal(sim.phase, 'PLAYING', 'Match must stay PLAYING after crossing own trail');

    // Now steer back to base center (0, 0) and confirm capture succeeds cleanly
    for (let i = 0; i < 180 && p.outside; i++) {
        sim.setPlayerTargetAngle(Math.atan2(-p.z, -p.x));
        sim.step(1 / 60);
    }
    assert.equal(p.alive, true, 'Player must survive return after self-crossed trail');
    assert.equal(p.outside, false, 'Player should return inside territory');
    assert.ok(p.territoryCells > beforeCells, 'Self-crossed loop must expand territory cleanly upon return');

    // Optional lethal self-trail mode still behaves cleanly when explicitly enabled
    const lethalSim = new GameSimulation({ ...GameConfig, BOT_COUNT: 0, LETHAL_SELF_TRAIL: true }, new SeededRandom(7));
    lethalSim.startMatch('orange', 'Hardcore');
    const lp = lethalSim.player!;
    lp.angle = -Math.PI / 2;
    lp.targetAngle = -Math.PI / 2;
    for (let i = 0; i < 65; i++) lethalSim.step(1 / 60);
    lethalSim.setPlayerTargetAngle(0);
    for (let i = 0; i < 25; i++) lethalSim.step(1 / 60);
    assert.equal(lp.alive, true, 'Grace window prevents false kill on 90 deg turn');
    lethalSim.setPlayerTargetAngle(Math.PI / 2);
    for (let i = 0; i < 25; i++) lethalSim.step(1 / 60);
    assert.equal(lp.alive, true, 'Grace window prevents false kill on U-turn');
    lethalSim.setPlayerTargetAngle(Math.PI);
    for (let i = 0; i < 90 && lp.alive; i++) lethalSim.step(1 / 60);
    assert.equal(lp.alive, false, 'With LETHAL_SELF_TRAIL=true, crossing own older trail eliminates player');
    assert.equal(lethalSim.phase, 'GAME_OVER');
});

test('7. Non-lethal circular boundary slides smoothly; lethal boundary eliminates cleanly', () => {
    const soft = CombatResolver.resolveBoundary(GameConfig.ARENA_RADIUS_WORLD + 1.0, 0, 0, {
        ...GameConfig,
        LETHAL_BOUNDARY: false,
    });
    assert.equal(soft.eliminated, false);
    assert.ok(Math.hypot(soft.clampedX, soft.clampedZ) <= GameConfig.ARENA_RADIUS_WORLD);
    assert.ok(Math.abs(soft.deflectedAngle) > 0.2, 'Head-on wall contact should deflect tangentially');

    const hard = CombatResolver.resolveBoundary(GameConfig.ARENA_RADIUS_WORLD + 1.0, 0, 0, {
        ...GameConfig,
        LETHAL_BOUNDARY: true,
    });
    assert.equal(hard.eliminated, true);
});

test('8. 30-second live simulation with 5 AI bots runs smoothly with captures and zero NaNs', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(99));
    sim.startAttractMode('strawberry');
    let captures = 0;
    for (let tick = 0; tick < 1800; tick++) {
        sim.step(1 / 60);
        const evts = sim.consumeEvents();
        for (const e of evts) {
            if (e.type === 'CAPTURE') captures++;
        }
    }
    assert.ok(captures >= 3, `Expected AI bots to complete multiple captures in 30s, got ${captures}`);
    for (const c of sim.contestants) {
        assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z), `Contestant ${c.name} coords must stay finite`);
    }
    const lb = sim.getLeaderboard(5);
    assert.ok(lb.length >= 1 && lb[0].percent > 0);
});

test('9. Dynamic catalog normalizes filenames, uses curated 10 fruits, and synthesizes zero-code themes', () => {
    assert.equal(normalizeFruitId('Orange_opt.prefab'), 'orange');
    assert.equal(normalizeFruitId('DragonFruit_opt.glb'), 'dragon_fruit');
    assert.equal(formatFruitDisplayName('dragon_fruit'), 'Dragon Fruit');

    const catalog = buildFruitCatalog(['Apple.prefab', 'Orange_opt.prefab', 'DragonFruit.glb', 'random', '']);
    assert.equal(catalog.length, 3, `Expected 3 deduplicated fruit themes, got ${catalog.length}`);
    assert.equal(catalog[0].id, 'apple');
    assert.equal(catalog[0].hexCss, '#E63946', 'Curated Apple color must be preserved');
    assert.equal(catalog[1].id, 'dragon_fruit');
    assert.equal(catalog[1].displayName, 'Dragon Fruit');
    assert.ok(/^#[0-9A-F]{6}$/.test(catalog[1].hexCss), `Dynamic theme hex must be valid: ${catalog[1].hexCss}`);
    assert.equal(catalog[2].id, 'orange');

    // Editor Preview regression check: library Prefab._name is empty '', while path or data.name holds the fruit name
    assert.equal(normalizeFruitId(resolveFruitNameFromAsset('models/Grape/Grape', '', 'Grape')), 'grape');
    assert.equal(normalizeFruitId(resolveFruitNameFromAsset(undefined, '', 'Grape')), 'grape');
    assert.equal(resolveFruitNameFromAsset('models/Mango/Scene', '', 'Scene'), 'Mango');
    assert.equal(normalizeFruitId(resolveFruitNameFromAsset('models/Orange_opt/Orange_opt', '', 'Orange_opt')), 'orange');

    // Deterministic synthesis for identical model ids
    const mangoA = createDynamicFruitTheme('Mango_opt');
    const mangoB = createDynamicFruitTheme('mango');
    assert.equal(mangoA.hexCss, mangoB.hexCss, 'Zero-code theme generation must be deterministic');
    assert.equal(mangoA.patternType, mangoB.patternType);
});

test('10. Random match selection yields 6 unique fruits and varies player fruit on restart', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(2026));
    const full10 = buildFruitCatalog([
        'apple',
        'blueberry',
        'grape',
        'lemon',
        'orange',
        'peach',
        'pear',
        'pineapple',
        'strawberry',
        'watermelon',
    ]);
    sim.setAvailableThemes(full10);

    const expectedUnique = Math.min(full10.length, GameConfig.BOT_COUNT + 1);
    sim.startMatch(RANDOM_FRUIT_ID, 'You');
    const firstPlayerFruit = sim.player!.theme.id;
    const match1Ids = sim.contestants.map((c) => c.theme.id);
    assert.equal(
        new Set(match1Ids).size,
        expectedUnique,
        `All ${expectedUnique} contestants must have unique fruits, got ${match1Ids.join(',')}`
    );

    // Restarting in random mode must pick a different player fruit back-to-back
    sim.startMatch(RANDOM_FRUIT_ID, 'You');
    const secondPlayerFruit = sim.player!.theme.id;
    assert.ok(
        secondPlayerFruit !== firstPlayerFruit,
        `Random restart should avoid repeating ${firstPlayerFruit} back-to-back`
    );
    const match2Ids = sim.contestants.map((c) => c.theme.id);
    assert.equal(new Set(match2Ids).size, expectedUnique, `All ${expectedUnique} contestants on match 2 must be unique`);
});

test('11. Eliminated bot respawns with an unused fruit theme and increments visualVersion', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(1234));
    sim.startMatch('strawberry', 'You');
    const victim = sim.contestants.find((c) => c.isBot)!;
    const oldThemeId = victim.theme.id;
    const oldVersion = victim.visualVersion;

    const otherAliveThemesBefore = new Set(
        sim.contestants.filter((c) => c.alive && c.id !== victim.id).map((c) => c.theme.id)
    );

    sim.eliminateContestant(victim, sim.player, 'Test elimination');
    assert.equal(victim.alive, false);

    // Advance past BOT_RESPAWN_DELAY (3.5s) in 0.05s steps
    const stepsNeeded = Math.ceil((GameConfig.BOT_RESPAWN_DELAY + 0.25) / 0.05);
    for (let i = 0; i < stepsNeeded && !victim.alive; i++) {
        sim.step(0.05);
    }

    assert.equal(victim.alive, true, 'Bot must respawn after BOT_RESPAWN_DELAY');
    assert.ok(victim.theme.id !== oldThemeId, `Respawned bot should switch off ${oldThemeId}, got ${victim.theme.id}`);
    assert.ok(
        !otherAliveThemesBefore.has(victim.theme.id),
        `Respawned bot should pick an unused fruit when pool has spare models, got ${victim.theme.id}`
    );
    assert.equal(victim.visualVersion, oldVersion + 1, 'visualVersion must increment on theme change');
});

test('12. Small model pools (1 or 2 models) work cleanly without crashes or undefined themes', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(77));
    const singlePool = buildFruitCatalog(['Mango.glb']);
    assert.equal(singlePool.length, 1);
    sim.setAvailableThemes(singlePool);
    sim.startMatch(RANDOM_FRUIT_ID, 'You');

    assert.equal(sim.player!.theme.id, 'mango');
    assert.equal(sim.contestants.length, GameConfig.BOT_COUNT + 1);
    for (const c of sim.contestants) {
        assert.equal(c.theme.id, 'mango');
    }

    // Respawn on 1-model pool should not crash
    const bot = sim.contestants.find((c) => c.isBot)!;
    sim.eliminateContestant(bot, sim.player, 'Test');
    for (let i = 0; i < 85 && !bot.alive; i++) sim.step(0.05);
    assert.equal(bot.alive, true);
    assert.equal(bot.theme.id, 'mango');
});

test('13. TerritoryGrid dirty rects and per-owner bounding boxes stay exact across captures and eliminations', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(314159));
    sim.startMatch('apple', 'You');
    const grid = sim.grid;
    const prevOwner = new Uint8Array(grid.ownerGrid);
    grid.clearDirty();

    let checkedDirtyFrames = 0;
    for (let tick = 0; tick < 900; tick++) {
        sim.step(1 / 60);
        if (grid.dirty) {
            checkedDirtyFrames++;
            if (!grid.fullDirty) {
                const s = grid.size;
                for (let gz = 0; gz < s; gz++) {
                    const row = gz * s;
                    for (let gx = 0; gx < s; gx++) {
                        const idx = row + gx;
                        if (grid.ownerGrid[idx] !== prevOwner[idx]) {
                            let covered = false;
                            for (let r = 0; r < grid.dirtyRectCount; r++) {
                                const rect = grid.dirtyRects[r];
                                if (gx >= rect.minX && gx <= rect.maxX && gz >= rect.minZ && gz <= rect.maxZ) {
                                    covered = true;
                                    break;
                                }
                            }
                            assert.ok(
                                covered,
                                `Mutated cell (${gx},${gz}) at tick ${tick} was not covered by any dirty rect`
                            );
                        }
                    }
                }
            }
            prevOwner.set(grid.ownerGrid);
            grid.clearDirty();
        }
    }
    assert.ok(checkedDirtyFrames >= 5, `Expected multiple dirty-rect updates, got ${checkedDirtyFrames}`);

    // Verify tracked owner counts match full brute-force count & no dead contestant leaves stray cells/trails
    const actualCounts = new Int32Array(256);
    for (let i = 0; i < grid.ownerGrid.length; i++) {
        const o = grid.ownerGrid[i];
        if (o > 0 && o !== CELL_OUTSIDE) actualCounts[o]++;
    }
    for (const c of sim.contestants) {
        assert.equal(
            grid.getOwnerCellCount(c.id),
            actualCounts[c.id],
            `Owner count mismatch for contestant ${c.id}`
        );
        if (!c.alive) {
            assert.equal(actualCounts[c.id], 0, `Dead contestant ${c.id} must have 0 territory cells left`);
            for (let i = 0; i < grid.trailGrid.length; i++) {
                assert.ok(grid.trailGrid[i] !== c.id, `Dead contestant ${c.id} must have 0 trail cells left`);
            }
        }
    }
});

test('14. GameSimulation caches leaderId & leaderboard accurately via stateVersion', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(555));
    sim.startMatch('strawberry', 'You');
    const v0 = sim.stateVersion;
    assert.ok(v0 > 0);

    const lb1 = sim.getLeaderboard(5);
    const lb2 = sim.getLeaderboard(5);
    assert.equal(lb1, lb2, 'Unchanged stateVersion should return cached leaderboard reference');
    assert.equal(sim.getLeaderId(), lb1[0].id, 'Cached leaderId must match top leaderboard contestant');

    // Capture territory to trigger stateVersion bump
    const p = sim.player!;
    const c = sim.grid.worldToGrid(p.x, p.z);
    for (let x = c.gx + 8; x <= c.gx + 22; x++) sim.grid.setTrailCell(sim.grid.indexOf(x, c.gz - 4), p.id);
    for (let z = c.gz - 4; z <= c.gz + 4; z++) sim.grid.setTrailCell(sim.grid.indexOf(c.gx + 22, z), p.id);
    for (let x = c.gx + 8; x <= c.gx + 22; x++) sim.grid.setTrailCell(sim.grid.indexOf(x, c.gz + 4), p.id);
    p.outside = true;
    // Step back onto own cell to complete capture
    sim.step(1 / 60);

    assert.ok(sim.stateVersion > v0, 'Capture must increment stateVersion');
    const lb3 = sim.getLeaderboard(5);
    assert.ok(lb3 !== lb1, 'Leaderboard cache must refresh when stateVersion changes');
    assert.equal(sim.getLeaderId(), p.id, 'Player with largest territory must become cached leaderId');
});

console.log(`\nALL ${passed}/${passed} CORE SIMULATION TESTS PASSED!`);
