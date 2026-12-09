import { ARENA_SHAPES, ArenaShapeId, isInsideArenaShape, sampleArenaBoundaryPoints } from '../assets/scripts/config/ArenaShapes';
import {
    RANDOM_FRUIT_ID,
    buildFruitCatalog,
    createDynamicFruitTheme,
    formatFruitDisplayName,
    normalizeFruitId,
    resolveFruitNameFromAsset,
} from '../assets/scripts/config/FruitCatalog';
import { GameConfig } from '../assets/scripts/config/GameConfig';
import { GAME_MODES, buildModeConfig } from '../assets/scripts/config/GameModes';
import { TerritoryGrid, CELL_EMPTY, CELL_OUTSIDE } from '../assets/scripts/core/TerritoryGrid';
import { CombatResolver } from '../assets/scripts/core/CombatResolver';
import { GameSimulation, MATCH_MILESTONES } from '../assets/scripts/core/GameSimulation';
import { SeededRandom } from '../assets/scripts/core/MathUtils';
import { PlayerProgressStore, REVIVE_GEM_COST, StorageBackend } from '../assets/scripts/data/PlayerProgressStore';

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

test('5. Trail-cutting eliminates opponent, transfers their territory to killer, credits kill, and removes from leaderboard', () => {
    const sim = new GameSimulation({ ...GameConfig, BOT_COUNT: 1 }, new SeededRandom(42));
    sim.startMatch('strawberry', 'Player');
    const player = sim.player!;
    const bot = sim.contestants.find((c) => c.isBot)!;
    assert.ok(player && bot && player.alive && bot.alive);

    const playerCellsBefore = sim.grid.getOwnerCellCount(player.id);
    const botCellsBefore = sim.grid.getOwnerCellCount(bot.id);
    assert.ok(botCellsBefore > 0, 'Bot must own starting territory');
    const botHomeCell = sim.grid.worldToGrid(bot.homeX, bot.homeZ);
    assert.equal(sim.grid.getOwnerAt(botHomeCell.gx, botHomeCell.gz), bot.id, 'Bot home center must belong to bot');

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
    sim.consumeEvents();

    let stolenPctFromEvent = 0;
    for (let step = 0; step < 30; step++) {
        sim.step(1 / 60);
        for (const ev of sim.consumeEvents()) {
            if (ev.type === 'ELIMINATED' && ev.victimId === bot.id) {
                stolenPctFromEvent = ev.stolenPercent;
            }
        }
    }

    assert.equal(bot.alive, false, 'Bot must be eliminated when player slices its trail');
    assert.equal(player.alive, true, 'Player slicing enemy trail must survive');
    assert.equal(player.kills, 1, 'Player must gain 1 kill');
    assert.equal(sim.grid.getOwnerCellCount(bot.id), 0, 'Eliminated bot must have 0 territory left');
    assert.ok(
        sim.grid.getOwnerCellCount(player.id) >= playerCellsBefore + botCellsBefore,
        `Killer must claim all victim territory (expected >= ${playerCellsBefore + botCellsBefore}, got ${sim.grid.getOwnerCellCount(player.id)})`
    );
    assert.equal(
        sim.grid.getOwnerAt(botHomeCell.gx, botHomeCell.gz),
        player.id,
        'Victim home territory cells must now belong to the killer'
    );
    assert.ok(stolenPctFromEvent > 0, 'ELIMINATED event must report stolenPercent > 0');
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

test('15. Wall-Edge Speed Boost activates near rim on Circle & Starfruit and decays away from wall', () => {
    const shapes: ArenaShapeId[] = ['circle', 'starfruit'];
    for (const shape of shapes) {
        const cfg = buildModeConfig(shape === 'circle' ? 'classic' : 'islands', shape);
        const sim = new GameSimulation(cfg, new SeededRandom(1501));
        sim.startMatch('strawberry', 'You');
        const p = sim.player!;

        // Clear bots so player has unobstructed coastal path
        for (const c of sim.contestants) {
            if (c.isBot) c.alive = false;
        }

        // Verify wallDistGrid distance is large at center and tiny near boundary
        const centerCell = sim.grid.worldToGrid(0, 0);
        assert.ok(sim.grid.getWallDistanceCells(centerCell.gx, centerCell.gz) > cfg.WALL_BOOST_CELLS);

        // Place player right beside the western coastline heading North (tangent to wall)
        let edgeGx = 0;
        const midGz = Math.floor(sim.grid.size / 2);
        for (let gx = 0; gx < sim.grid.size; gx++) {
            if (sim.grid.isPlayableCell(gx, midGz)) {
                edgeGx = gx + 2;
                break;
            }
        }
        const edgeW = sim.grid.gridToWorld(edgeGx, midGz);
        p.x = edgeW.wx;
        p.z = edgeW.wz;
        p.prevX = p.x;
        p.prevZ = p.z;
        p.angle = -Math.PI / 2;
        p.targetAngle = -Math.PI / 2;
        sim.consumeEvents();

        let sawWallBoostEvent = false;
        for (let i = 0; i < 30; i++) {
            sim.step(1 / 60);
            for (const ev of sim.consumeEvents()) {
                if (ev.type === 'WALL_BOOST_ENTER' && ev.isPlayer) {
                    sawWallBoostEvent = true;
                }
            }
        }
        assert.ok(p.wallBoosting, `${shape}: player near coastline must enter wallBoosting state`);
        assert.ok(sawWallBoostEvent, `${shape}: WALL_BOOST_ENTER event should emit for player`);
        assert.ok(
            p.speedMultiplier > 1.24 && p.speedMultiplier <= cfg.WALL_BOOST_MULTIPLIER + 0.001,
            `${shape}: speedMultiplier should ramp toward ${cfg.WALL_BOOST_MULTIPLIER}, got ${p.speedMultiplier}`
        );

        // Move player back to center and ensure speed multiplier decays cleanly back to 1.0
        p.x = 0;
        p.z = 0;
        p.prevX = 0;
        p.prevZ = 0;
        p.angle = 0;
        p.targetAngle = 0;
        for (let i = 0; i < 60; i++) {
            sim.step(1 / 60);
        }
        assert.equal(p.wallBoosting, false, `${shape}: player at center must not wallBoost`);
        assert.ok(p.speedMultiplier < 1.05, `${shape}: speedMultiplier must decay back near 1.0, got ${p.speedMultiplier}`);
    }
});

test('16. All 4 Shaped Islands (circle, starfruit, crescent, twin_lagoon) stay playable & watertight', () => {
    for (const shapeMeta of ARENA_SHAPES) {
        assert.ok(isInsideArenaShape(shapeMeta.id, 0, 0), `${shapeMeta.id} must include center (0,0)`);
        const cfg = buildModeConfig('islands', shapeMeta.id);
        const grid = new TerritoryGrid(cfg);
        assert.ok(grid.totalPlayableCells > 15000, `${shapeMeta.id} must have substantial playable area`);

        const boundary = sampleArenaBoundaryPoints(shapeMeta.id, cfg.ARENA_RADIUS_WORLD, 96);
        assert.equal(boundary.length, 96);
        for (const pt of boundary) {
            assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.z));
        }

        // Run 240 ticks of live simulation on each island shape and verify everyone stays inside playable bounds
        const sim = new GameSimulation(cfg, new SeededRandom(1600 + shapeMeta.id.length));
        sim.startMatch('orange', 'You');
        for (let tick = 0; tick < 240; tick++) {
            sim.step(1 / 60);
        }
        for (const c of sim.contestants) {
            if (!c.alive) continue;
            const cell = sim.grid.worldToGrid(c.x, c.z);
            assert.ok(
                sim.grid.isPlayableCell(cell.gx, cell.gz),
                `${shapeMeta.id}: alive contestant ${c.name} drifted outside playable mask at (${cell.gx},${cell.gz})`
            );
        }
    }
});

test('17. All 5 Game Modes & Teams Mode friendly-fire immunity and shared territory', () => {
    for (const mode of GAME_MODES) {
        const cfg = buildModeConfig(mode.id, 'starfruit');
        const sim = new GameSimulation(cfg, new SeededRandom(1700));
        sim.startMatch('apple', 'You');
        for (let i = 0; i < 60; i++) {
            sim.step(1 / 60);
        }
        assert.ok(sim.contestants.length >= 6, `${mode.id} must spawn rivals`);
    }

    // Deep-verify Teams mode: teammates share territoryOwnerId & cannot slice each other
    const teamsCfg = buildModeConfig('teams');
    const sim = new GameSimulation(teamsCfg, new SeededRandom(1777));
    sim.startMatch('strawberry', 'You');
    const player = sim.player!;
    const teammate = sim.contestants.find((c) => c.isBot && c.teamId === player.teamId)!;
    const enemy = sim.contestants.find((c) => c.isBot && c.teamId !== player.teamId)!;
    assert.ok(teammate && enemy, 'Teams mode must have both teammates and enemies');
    assert.equal(player.territoryOwnerId, teammate.territoryOwnerId, 'Teammates must share territoryOwnerId');
    assert.ok(player.territoryOwnerId !== enemy.territoryOwnerId, 'Enemies must have distinct territoryOwnerId');

    // Place a player trail cell and drive teammate cleanly across it -> NO friendly-fire elimination!
    const cell = sim.grid.worldToGrid(player.x + 2, player.z);
    sim.grid.setTrailCell(sim.grid.indexOf(cell.gx, cell.gz), player.id);
    player.outside = true;
    const startW = sim.grid.gridToWorld(cell.gx - 1, cell.gz);
    teammate.x = startW.wx;
    teammate.z = startW.wz;
    teammate.prevGx = cell.gx - 1;
    teammate.prevGz = cell.gz;
    teammate.angle = 0;
    teammate.targetAngle = 0;

    sim.consumeEvents();
    for (let i = 0; i < 4; i++) sim.step(1 / 60);
    assert.equal(player.alive, true, 'Teammate crossing player trail must NOT eliminate player');

    // When a teammate dies, team territory must stay intact (only victim trail is cleared)
    const teamCellsBefore = sim.grid.getOwnerCellCount(player.territoryOwnerId);
    sim.eliminateContestant(teammate, enemy, 'Enemy sliced teammate');
    assert.equal(teammate.alive, false);
    assert.equal(
        sim.grid.getOwnerCellCount(player.territoryOwnerId),
        teamCellsBefore,
        'Teammate death in Teams mode must preserve shared team territory'
    );
});

test('18. Power-Up Orbs (Speed, Shield blocks 1 slice, Freeze slows rivals, Coin) & Milestones', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(1800));
    sim.startMatch('lemon', 'You');
    const p = sim.player!;
    const bot = sim.contestants.find((c) => c.isBot && c.alive)!;

    // 1. Coin orb grants immediate bonus coins
    sim.spawnOrbAt('coin', p.x, p.z);
    sim.step(1 / 60);
    let sawCoinPickup = false;
    for (const ev of sim.consumeEvents()) {
        if (ev.type === 'ORB_PICKUP' && ev.orbType === 'coin' && ev.coins > 0) sawCoinPickup = true;
    }
    assert.ok(sawCoinPickup, 'Coin orb pickup must emit ORB_PICKUP with coins');

    // 2. Speed orb activates speedOrbTimer immediately on pickup
    sim.spawnOrbAt('speed', p.x, p.z);
    sim.step(1 / 60);
    assert.equal(p.storedOrb, null, 'Speed orb auto-activates immediately instead of sitting in storedOrb');
    assert.ok(p.speedOrbTimer > 3.0, 'Picking up speed orb must immediately set speedOrbTimer');
    assert.equal(p.orbsUsed, 1, 'orbsUsed counter must increment only for actual skill orb activation (not coin orb)');

    // 3. Freeze orb immediately slows nearby alive rivals on pickup
    bot.x = p.x + 6;
    bot.z = p.z;
    sim.spawnOrbAt('freeze', p.x, p.z);
    sim.step(1 / 60);
    assert.ok(bot.freezeTimer > 2.5, 'Picking up freeze orb must immediately freeze nearby enemy bots');

    // 4. Shield orb immediately activates shieldTimer on pickup and absorbs 1 enemy trail cut
    sim.spawnOrbAt('shield', p.x, p.z);
    sim.step(1 / 60);
    assert.ok(p.shieldTimer > 4.0, 'Picking up shield orb must immediately enable shieldTimer');

    // Place player outside own territory and surround bot with player's trail cells so any bot step crosses it
    const pOutGx = sim.grid.centerCell + 35;
    const pOutGz = sim.grid.centerCell;
    const outW = sim.grid.gridToWorld(pOutGx, pOutGz);
    p.x = outW.wx;
    p.z = outW.wz;
    p.prevX = p.x;
    p.prevZ = p.z;
    p.prevGx = pOutGx;
    p.prevGz = pOutGz;
    p.angle = 0;
    p.targetAngle = 0;
    p.outside = true;
    const bc = sim.grid.worldToGrid(outW.wx - 3, outW.wz);
    const botW = sim.grid.gridToWorld(bc.gx, bc.gz);
    bot.x = botW.wx;
    bot.z = botW.wz;
    bot.prevGx = bc.gx;
    bot.prevGz = bc.gz;
    bot.freezeTimer = 0;
    for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dz === 0) continue;
            sim.grid.setTrailCell(sim.grid.indexOf(bc.gx + dx, bc.gz + dz), p.id);
        }
    }
    sim.consumeEvents();
    let shieldBlocked = false;
    for (let i = 0; i < 8; i++) {
        sim.step(1 / 60);
        if (sim.consumeEvents().some((e) => e.type === 'SHIELD_BLOCK' && e.isPlayer)) {
            shieldBlocked = true;
            break;
        }
    }

    assert.equal(p.alive, true, 'Active shield orb must save player from fatal trail slice');
    assert.equal(p.shieldTimer, 0, 'Shield must be consumed after blocking a slice');
    assert.ok(shieldBlocked, 'SHIELD_BLOCK event must be emitted');

    // 5. Milestone emission at 50% threshold (stamp a ~54% disk & force a capture refresh)
    const center = sim.grid.worldToGrid(0, 0);
    sim.grid.stampCircle(center.gx, center.gz, 110, p.territoryOwnerId);
    const homeW = sim.grid.gridToWorld(center.gx, center.gz);
    p.x = homeW.wx;
    p.z = homeW.wz;
    p.outside = true;
    sim.grid.setTrailCell(sim.grid.indexOf(center.gx + 1, center.gz), p.id);
    sim.step(1 / 60);
    assert.ok((sim.reachedMilestoneMask & 1) !== 0, 'First milestone (50%) bit must be set');
});

test('19. Points profile persists settings, quest unlocks and world records without fruit purchases', () => {
    const mem = new Map<string, string>();
    const storage: StorageBackend = { getItem: k => mem.get(k) ?? null, setItem: (k,v) => { mem.set(k,v); } };
    const store = new PlayerProgressStore(storage);
    assert.equal(store.points, 350);
    assert.equal(store.isFruitUnlocked('apple'), false);
    assert.equal(store.isFruitUnlocked('strawberry'), true);
    const first = store.recordMatchResult({ modeId: 'classic', islandId: 'circle', peakPercent: 30, kills: 3, orbsUsed: 1, isVictory: false, survivedSec: 40 });
    assert.ok(first.newlyUnlocked.some(u => u.fruitId === 'watermelon'));
    assert.ok(first.newlyUnlocked.some(u => u.fruitId === 'grape'));
    assert.equal(store.isWorldUnlocked('orange'), true);
    store.recordMatchResult({ modeId: 'islands', islandId: 'starfruit', peakPercent: 18, kills: 1, orbsUsed: 2, isVictory: false });
    assert.equal(store.isFruitUnlocked('peach'), true);
    assert.equal(store.isFruitUnlocked('pear'), true);
    assert.equal(store.isFruitUnlocked('lemon'), false);
    assert.equal(store.unlockFruitWithCoins('pineapple'), false);
    store.recordMatchResult({ modeId: 'classic', islandId: 'circle', peakPercent: 5, kills: 0, orbsUsed: 0, isVictory: false });
    assert.equal(store.isFruitUnlocked('pineapple'), true);
    store.updateSettings({ controlStyle: 'fixed', quality: 'balanced', bgm: true });
    store.setSelection('pineapple', 'islands', 'starfruit');
    const reload = new PlayerProgressStore(storage);
    assert.equal(reload.selectedFruitId, 'pineapple');
    assert.equal(reload.selectedIslandId, 'starfruit');
    assert.equal(reload.settings.controlStyle, 'fixed');
    assert.equal(reload.settings.bgm, true);
    assert.equal(reload.getBestPercent('islands', 'starfruit'), 18);
});

test('20. Freeze Orb ONLY freezes in-range rivals and does NOT consume orb when 0 targets exist', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(2001));
    sim.startMatch('lemon', 'You');
    const p = sim.player!;
    // Push all bots far outside freeze radius (56 * 0.35 = 19.6u)
    for (const c of sim.contestants) {
        if (c.isBot) {
            c.x = p.x + 35;
            c.z = p.z;
            c.freezeTimer = 0;
        }
    }
    p.storedOrb = 'freeze';
    p.orbsUsed = 0;
    sim.consumeEvents();

    const activatedEmpty = sim.activatePlayerOrb();
    assert.equal(activatedEmpty, false, 'Freeze with 0 in-range targets must return false');
    assert.equal(p.storedOrb, 'freeze', 'Freeze with 0 targets must NOT consume storedOrb');
    assert.equal(p.orbsUsed, 0, 'Freeze with 0 targets must NOT increment orbsUsed');
    for (const c of sim.contestants) {
        if (c.isBot) assert.equal(c.freezeTimer, 0, 'Out-of-range bots must NOT be frozen');
    }
    const evsEmpty = sim.consumeEvents();
    assert.ok(
        evsEmpty.some((e) => e.type === 'ORB_NO_TARGET' && e.orbType === 'freeze' && e.isPlayer),
        'Must emit ORB_NO_TARGET when no rivals are in freeze range'
    );

    // Move exactly ONE bot into range (10u) and keep another far (35u)
    const bots = sim.contestants.filter((c) => c.isBot);
    bots[0].x = p.x + 10;
    bots[0].z = p.z;
    const activatedHit = sim.activatePlayerOrb();
    assert.equal(activatedHit, true, 'Freeze with 1 in-range target must activate');
    assert.equal(p.storedOrb, null, 'Freeze must consume orb on valid hit');
    assert.equal(p.orbsUsed, 1);
    assert.ok(bots[0].freezeTimer >= 3.5, 'In-range bot must be frozen');
    assert.equal(bots[1].freezeTimer, 0, 'Out-of-range bot must remain unfrozen (no global map freeze)');
});

test('21. Sequential orb pickups auto-activate immediately without blocking and coin orb never inflates orbsUsed', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(2101));
    sim.startMatch('apple', 'You');
    const p = sim.player!;
    p.orbsUsed = 0;

    // Walking over shield then speed back-to-back must collect & activate BOTH immediately (never stuck on floor!)
    const shieldOrb = sim.spawnOrbAt('shield', p.x, p.z);
    sim.step(1 / 60);
    assert.equal(shieldOrb.active, false, 'Shield orb must be collected immediately');
    assert.ok(p.shieldTimer > 4.0, 'Shield orb must immediately activate shield');
    assert.equal(p.orbsUsed, 1);

    const speedOrb = sim.spawnOrbAt('speed', p.x + 1.2, p.z);
    sim.step(1 / 60);
    assert.equal(speedOrb.active, false, 'Second skill orb must ALSO be collected immediately without blocking');
    assert.ok(p.speedOrbTimer > 4.0, 'Speed orb must immediately activate speed boost');
    assert.equal(p.orbsUsed, 2);

    // Walking over a coin orb collects points without inflating orbsUsed
    const coinOrb = sim.spawnOrbAt('coin', p.x, p.z);
    sim.step(1 / 60);
    assert.equal(coinOrb.active, false, 'Coin orb must be collected immediately');
    assert.equal(p.orbsUsed, 2, 'Coin orb must NOT increment orbsUsed');
    assert.ok(sim.matchBonusCoins >= 15);
});

test('22. Shield head-on rules: safe home turf, dual shield block, and ram shield consumption', () => {
    const baseActor = {
        alive: true,
        x: 0,
        z: 0,
        angle: 0,
        trailCells: [] as number[],
    };

    // Case A: Shielded attacker outside rams defender standing safely on home turf -> defender survives, attacker shield blocks
    const defenderHome = { ...baseActor, id: 1, name: 'You', outside: false, territoryCells: 100, shieldTimer: 0, isBot: false };
    const shieldedAttacker = { ...baseActor, id: 2, name: 'Bot', outside: true, territoryCells: 500, shieldTimer: 4.0, isBot: true };
    const outA = CombatResolver.resolveHeadOn(defenderHome, shieldedAttacker, GameConfig);
    assert.ok(outA && outA.kind === 'shield_block', 'Shielded attacker outside must NOT kill defender inside home turf');
    assert.equal(outA!.blockedIds[0], 2);

    // Case B: Both outside & both shielded -> mutual shield block, neither dies
    const s1 = { ...baseActor, id: 1, name: 'You', outside: true, territoryCells: 100, shieldTimer: 3.0, isBot: false };
    const s2 = { ...baseActor, id: 2, name: 'Bot', outside: true, territoryCells: 400, shieldTimer: 2.0, isBot: true };
    const outB = CombatResolver.resolveHeadOn(s1, s2, GameConfig);
    assert.ok(outB && outB.kind === 'shield_block' && outB.blockedIds.length === 2, 'Dual shield clash must protect both');

    // Case C: Both outside, only one shielded -> shielded wins AND consumes shield
    const s3 = { ...baseActor, id: 2, name: 'Bot', outside: true, territoryCells: 400, shieldTimer: 0, isBot: true };
    const outC = CombatResolver.resolveHeadOn(s1, s3, GameConfig);
    assert.ok(outC && outC.kind === 'eliminate' && outC.winnerId === 1 && outC.loserId === 2 && outC.consumeWinnerShield === true);

    // Case D: Post-shield grace prevents instant follow-up head-on death
    const graced = { ...baseActor, id: 1, name: 'You', outside: true, territoryCells: 50, shieldTimer: 0, shieldGraceTimer: 0.5, isBot: false };
    assert.equal(CombatResolver.resolveHeadOn(graced, s3, GameConfig), null, 'shieldGraceTimer must prevent instant head-on kill');
});

test('23. Atomic Revive Offer holds territory, respawns safely with Shield, blocks double-revive, and finalizes on decline', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(2301));
    sim.startMatch('strawberry', 'You', undefined, { allowReviveOffer: true });
    const p = sim.player!;
    const bot = sim.contestants.find((c) => c.isBot && c.alive)!;
    p.kills = 2;
    p.storedOrb = 'speed';
    const cellsBefore = sim.grid.getOwnerCellCount(p.territoryOwnerId);
    assert.ok(cellsBefore > 100);

    // Trigger 1st fatal elimination -> enters REVIVE_OFFER, holds territory, freezes simulation
    sim.consumeEvents();
    sim.eliminateContestant(p, bot, 'Your trail was sliced by bot!');
    assert.equal(sim.phase, 'REVIVE_OFFER');
    assert.equal(sim.canRevivePlayer(), true);
    assert.equal(sim.grid.getOwnerCellCount(p.territoryOwnerId), cellsBefore, 'Territory must stay intact during REVIVE_OFFER');
    const offerEvs = sim.consumeEvents();
    assert.ok(offerEvs.some((e) => e.type === 'REVIVE_OFFER'), 'Must emit REVIVE_OFFER');
    assert.equal(offerEvs.some((e) => e.type === 'GAME_OVER'), false, 'Must NOT emit GAME_OVER before player declines');

    // Step simulation while in REVIVE_OFFER -> world must stay frozen
    const botXBefore = bot.x;
    sim.step(1 / 60);
    assert.equal(bot.x, botXBefore, 'Simulation must freeze while in REVIVE_OFFER');

    // Execute atomic revivePlayer() -> restores player safely on owned turf with Shield & preserves kills/orb
    assert.equal(sim.revivePlayer(), true);
    assert.equal(sim.phase, 'PLAYING');
    assert.equal(sim.hasRevivedThisMatch, true);
    assert.equal(p.alive, true);
    assert.equal(p.outside, false);
    assert.ok(p.shieldTimer >= 2.0 && p.shieldGraceTimer >= 1.0, 'Revive must grant protective shield & grace');
    assert.equal(p.kills, 2, 'Revive must preserve kills');
    assert.equal(p.storedOrb, 'speed', 'Revive must preserve storedOrb');
    assert.equal(sim.revivePlayer(), false, 'Second revive call must fail safely');

    // 2nd death in same match -> goes directly to GAME_OVER & transfers territory to killer
    sim.consumeEvents();
    sim.eliminateContestant(p, bot, 'Second death');
    assert.equal(sim.phase, 'GAME_OVER');
    assert.equal(sim.grid.getOwnerCellCount(p.territoryOwnerId), 0, 'Final death must transfer player territory');
    assert.ok(sim.consumeEvents().some((e) => e.type === 'GAME_OVER'));

    // Separate match: declining revive finalizes territory transfer & emits single GAME_OVER
    const sim2 = new GameSimulation(GameConfig, new SeededRandom(2302));
    sim2.startMatch('orange', 'You', undefined, { allowReviveOffer: true });
    const p2 = sim2.player!;
    const bot2 = sim2.contestants.find((c) => c.isBot && c.alive)!;
    const bot2CellsBefore = sim2.grid.getOwnerCellCount(bot2.territoryOwnerId);
    sim2.eliminateContestant(p2, bot2, 'Sliced');
    assert.equal(sim2.phase, 'REVIVE_OFFER');
    sim2.consumeEvents();
    assert.equal(sim2.declineRevive(), true);
    assert.equal(sim2.phase, 'GAME_OVER');
    assert.equal(sim2.grid.getOwnerCellCount(p2.territoryOwnerId), 0);
    assert.ok(sim2.grid.getOwnerCellCount(bot2.territoryOwnerId) > bot2CellsBefore, 'Declining revive must transfer turf to killer');
    assert.equal(sim2.declineRevive(), false, 'Double decline must be no-op');
});

test('24. Teams mode teammate capture triggers player milestones & victory cleanly (no soft-lock)', () => {
    const teamsCfg = buildModeConfig('teams');
    const sim = new GameSimulation(teamsCfg, new SeededRandom(2401));
    sim.startMatch('strawberry', 'You');
    const p = sim.player!;
    const mate = sim.contestants.find((c) => c.isBot && c.teamId === p.teamId)!;
    assert.ok(mate);

    const c = sim.grid.centerCell;
    const wHome = sim.grid.gridToWorld(c, c);

    // 1. Stamp >50% team territory and let TEAMMATE complete a capture -> triggers the points milestone
    sim.grid.stampCircle(c, c, 105, p.territoryOwnerId);
    mate.x = wHome.wx;
    mate.z = wHome.wz;
    mate.prevGx = c + 1;
    mate.prevGz = c;
    mate.outside = true;
    sim.grid.setTrailCell(sim.grid.indexOf(c + 1, c), mate.id);
    sim.consumeEvents();
    sim.step(1 / 60);
    assert.ok((sim.reachedMilestoneMask & 1) !== 0, 'Teammate capture past 50% must trigger player milestone 1');

    // 2. Stamp >96% team territory and let TEAMMATE complete a capture -> triggers VICTORY for player
    sim.grid.stampCircle(c, c, teamsCfg.ARENA_RADIUS_CELLS, p.territoryOwnerId);
    mate.x = wHome.wx;
    mate.z = wHome.wz;
    mate.prevGx = c + 1;
    mate.prevGz = c;
    mate.outside = true;
    sim.grid.setTrailCell(sim.grid.indexOf(c + 1, c), mate.id);
    sim.consumeEvents();
    sim.step(1 / 60);
    assert.equal(sim.phase, 'VICTORY', 'Teammate reaching >=95% team territory must trigger VICTORY for player');
    assert.equal(sim.reachedMilestoneMask, 0b11, 'Both point and chest milestones must trigger');
    assert.equal(p.territoryPercent, 100);
    assert.equal(sim.matchChests, 1);
});

test('25. Settlement replay protection survives reload and point spending cannot overspend', () => {
    const mem = new Map<string,string>();
    const storage: StorageBackend = { getItem:k=>mem.get(k)??null, setItem:(k,v)=>{mem.set(k,v);} };
    const store = new PlayerProgressStore(storage);
    const input = { modeId: 'classic' as const, islandId: 'circle' as const, peakPercent: 15, kills: 2, orbsUsed: 1, isVictory: false, survivedSec: 40, bonusPoints: 35 };
    const first = store.settleMatchIdempotent('match-1', input);
    const points = store.points;
    assert.equal(store.settleMatchIdempotent('match-1', input), first);
    const reload = new PlayerProgressStore(storage);
    assert.equal(reload.settleMatchIdempotent('match-1', input).pointsEarned, first.pointsEarned);
    assert.equal(reload.points, points);
    assert.equal(reload.stats.gamesPlayed, 1);
    assert.equal(reload.spendPoints(REVIVE_GEM_COST), true);
    assert.equal(reload.points, points - REVIVE_GEM_COST);
    assert.equal(reload.spendPoints(99999), false);
    assert.equal(reload.spendPoints(-1), false);
    assert.equal(reload.spendPoints(0.1), false);
    assert.equal(reload.unlockFruitWithGems('lemon'), false);
});

test('26. Save migration handles v1 legacy key, partial/invalid v2, corrupt JSON, and resetProgress clears legacy key', () => {
    // 1. Legacy v1 migration
    const mem1 = new Map<string, string>([['fruit_io_best_percent_v1', '42.5']]);
    const st1: StorageBackend = {
        getItem: (k) => mem1.get(k) ?? null,
        setItem: (k, v) => mem1.set(k, v),
        removeItem: (k) => { mem1.delete(k); },
    };
    const migrated = new PlayerProgressStore(st1);
    assert.equal(migrated.getBestPercent('classic', 'circle'), 42.5);
    assert.equal(migrated.stats.maxPercent, 42.5);

    // resetProgress MUST wipe legacy key so 42.5 does not come back!
    migrated.resetProgress();
    assert.equal(migrated.getBestPercent('classic', 'starfruit'), 0);
    assert.equal(migrated.stats.maxPercent, 0);
    assert.equal(mem1.has('fruit_io_best_percent_v1'), false, 'resetProgress must remove legacy v1 key');

    // 2. Partial / invalid v2 values sanitized cleanly
    const mem2 = new Map<string, string>([
        [
            'fruitopia_profile_v2',
            JSON.stringify({
                coins: -50,
                gems: NaN,
                selectedModeId: 'hacked_mode',
                selectedIslandId: 'invalid_island',
                selectedFruitId: 'pineapple', // locked!
                unlockedFruitIds: ['lemon'],
                settings: { quality: 'ultra_99k', controlStyle: 'invalid', sfx: false },
                stats: { gamesPlayed: 4, totalKills: -2 },
            }),
        ],
    ]);
    const st2: StorageBackend = { getItem: (k) => mem2.get(k) ?? null, setItem: (k, v) => mem2.set(k, v) };
    const sanitized = new PlayerProgressStore(st2);
    assert.equal(sanitized.points, 250);
    assert.equal(sanitized.selectedModeId, 'classic');
    assert.equal(sanitized.selectedIslandId, 'circle');
    assert.equal(sanitized.selectedFruitId, 'strawberry', 'Locked selectedFruitId must fallback to starter');
    assert.equal(sanitized.isFruitUnlocked('lemon'), true, 'Valid unlocked fruit must be preserved');
    assert.equal(sanitized.isFruitUnlocked('strawberry'), true, 'Starter fruits always preserved');
    assert.equal(sanitized.settings.sfx, false, 'Valid setting must be preserved');
    assert.equal(sanitized.settings.quality, 'high', 'Invalid enum must fallback safely');
    assert.equal(sanitized.stats.gamesPlayed, 4);
    assert.equal(sanitized.stats.totalKills, 0);

    // 3. Corrupted JSON recovers cleanly
    const mem3 = new Map<string, string>([['fruitopia_profile_v2', '{broken json!!!']]);
    const st3: StorageBackend = { getItem: (k) => mem3.get(k) ?? null, setItem: (k, v) => mem3.set(k, v) };
    const recovered = new PlayerProgressStore(st3);
    assert.equal(recovered.points, 350);
});

test('27. TerritoryGrid stampCircle has no cardinal spikes & Chamfer wallDist is smooth on diagonals', () => {
    const grid = new TerritoryGrid(GameConfig);
    const c = grid.centerCell;
    grid.stampCircle(c, c, 12, 1);
    // Cardinal tip at exactly +12 must NOT protrude as a 1-cell spike
    assert.equal(grid.getOwnerAt(c + 12, c), 0, 'stampCircle(12) must not create single-cell cardinal spike at +12');
    assert.equal(grid.getOwnerAt(c + 11, c), 1, 'Interior cell at +11 must be owned');

    // Chamfer wallDist at 45-degree boundary must approximate Euclidean distance (not Manhattan 1.41x error)
    const r = GameConfig.ARENA_RADIUS_CELLS;
    const diagDistFromCenter = r - 8;
    const gx = Math.round(c + diagDistFromCenter * Math.SQRT1_2);
    const gz = Math.round(c + diagDistFromCenter * Math.SQRT1_2);
    const wd = grid.getWallDistanceCells(gx, gz);
    assert.ok(wd >= 7 && wd <= 10, `Diagonal cell 8u from rim should have smooth Chamfer wallDist ~8, got ${wd}`);
});

test('28. Safe bot respawn avoids dropping bots on top of player in crowded Small Map', () => {
    const smallCfg = buildModeConfig('small_map');
    const sim = new GameSimulation(smallCfg, new SeededRandom(2801));
    sim.startMatch('apple', 'You');
    const p = sim.player!;
    const bot = sim.contestants.find((c) => c.isBot)!;
    // Stamp huge territory around center owned by player so center is crowded
    sim.grid.stampCircle(sim.grid.centerCell, sim.grid.centerCell, 42, p.territoryOwnerId);
    bot.alive = false;
    sim.spawnContestant(bot);
    const distFromPlayer = Math.hypot(bot.x - p.x, bot.z - p.z);
    assert.ok(distFromPlayer > 4.0, `Respawned bot must stay clear of player, got dist=${distFromPlayer.toFixed(2)}`);
});

test('29. Slicing a rival on their own territory transfers 100% of their cells and closes killer trail immediately', () => {
    const sim = new GameSimulation({ ...GameConfig, ORBS_ENABLED: false }, new SeededRandom(2901));
    sim.startMatch('strawberry', 'You');
    const p = sim.player!;
    const bot = sim.contestants.find((c) => c.isBot && c.alive)!;

    // Place bot base adjacent to player, put bot trail cell right on bot's own territory edge
    const bgx = sim.grid.centerCell + 26;
    const bgz = sim.grid.centerCell;
    sim.grid.clearOwner(bot.id);
    sim.grid.stampCircle(bgx, bgz, 10, bot.territoryOwnerId);
    const botCellsBefore = sim.grid.getOwnerCellCount(bot.id);
    assert.ok(botCellsBefore > 200);

    const cutGx = bgx - 8;
    const cutIdx = sim.grid.indexOf(cutGx, bgz);
    assert.equal(sim.grid.ownerGrid[cutIdx], bot.territoryOwnerId, 'Cut cell must initially belong to bot');
    sim.grid.setTrailCell(cutIdx, bot.id);
    bot.outside = true;

    // Drive player from outside straight across cutIdx
    const startW = sim.grid.gridToWorld(cutGx - 2, bgz);
    p.x = startW.wx;
    p.z = startW.wz;
    p.prevX = p.x;
    p.prevZ = p.z;
    p.prevGx = cutGx - 2;
    p.prevGz = bgz;
    p.outside = true;
    sim.grid.setTrailCell(sim.grid.indexOf(cutGx - 2, bgz), p.id);
    p.trailCells.push(sim.grid.indexOf(cutGx - 2, bgz));
    p.angle = 0;
    p.targetAngle = 0;

    for (let i = 0; i < 6 && bot.alive; i++) {
        sim.step(1 / 60);
    }
    assert.equal(bot.alive, false, 'Bot must be eliminated by trail slice');
    assert.equal(sim.grid.getOwnerCellCount(bot.id), 0, 'Bot must have 0 cells remaining');
    assert.equal(sim.grid.ownerGrid[cutIdx], p.territoryOwnerId, 'Bot cell must belong to player');
    assert.equal(p.outside, false, 'Player trail must close immediately upon conquering cell under feet');
    assert.equal(sim.grid.trailGrid[cutIdx], 0, 'No stray player trail may remain on newly conquered territory');
});

console.log(`\nALL ${passed}/${passed} CORE SIMULATION TESTS PASSED!`);
