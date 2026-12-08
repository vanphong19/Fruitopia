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

test('6. Self-trail grace window avoids false U-turn suicide, while real self-cross triggers GAME_OVER', () => {
    const sim = new GameSimulation({ ...GameConfig, BOT_COUNT: 0 }, new SeededRandom(7));
    sim.startMatch('orange', 'Tester');
    const p = sim.player!;

    // Drive straight North out of base, then execute tight 180° U-turn East -> South -> West
    p.angle = -Math.PI / 2;
    p.targetAngle = -Math.PI / 2;
    for (let i = 0; i < 65; i++) sim.step(1 / 60); // well outside base
    assert.equal(p.outside, true);
    assert.equal(p.alive, true);

    // Tight U-turn to East then South (should NOT trigger false self-collision!)
    sim.setPlayerTargetAngle(0);
    for (let i = 0; i < 25; i++) sim.step(1 / 60);
    assert.equal(p.alive, true, 'Turning 90 deg East must not false-kill on own trail');

    sim.setPlayerTargetAngle(Math.PI / 2);
    for (let i = 0; i < 25; i++) sim.step(1 / 60);
    assert.equal(p.alive, true, 'Tight U-turn South must not false-kill on own trail');

    // Now deliberately steer West directly across our older Northbound trail -> MUST die!
    sim.setPlayerTargetAngle(Math.PI);
    for (let i = 0; i < 90 && p.alive; i++) sim.step(1 / 60);

    assert.equal(p.alive, false, 'Deliberately crossing own older trail must eliminate player');
    assert.equal(sim.phase, 'GAME_OVER', 'Self-slice must transition match to GAME_OVER');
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

console.log(`\nALL ${passed}/${passed} CORE SIMULATION TESTS PASSED!`);
