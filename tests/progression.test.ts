import { PlayerProgressStore, PROFILE_STORAGE_KEY, StorageBackend } from '../assets/scripts/data/PlayerProgressStore';
import {
    DAILY_REWARDS,
    IN_MATCH_STREAK_WINDOW_SEC,
    SKILL_GAUGE_MAX,
    STREAK_MULTIPLIERS,
    UPGRADE_COSTS,
    WORLDS,
    getInMatchStreakTier,
    getSurgeStats,
    localDay,
    matchBasePoints,
} from '../assets/scripts/config/ProgressionConfig';
import { GameSimulation } from '../assets/scripts/core/GameSimulation';
import { GameConfig } from '../assets/scripts/config/GameConfig';
import { GAME_MODES, buildModeConfig } from '../assets/scripts/config/GameModes';
import { SeededRandom } from '../assets/scripts/core/MathUtils';

const equal = (a: unknown, b: unknown, msg = '') => { if (a !== b) throw new Error(`${msg}: expected ${b}, got ${a}`); };
const ok = (condition: unknown, msg = '') => { if (!condition) throw new Error(msg || 'Expected truthy'); };
let passed = 0;
function test(name: string, run: () => void): void { run(); passed++; console.log('[PASS]', name); }
function harness(date = new Date(2026, 0, 30, 12)) {
    let now = date; const memory = new Map<string, string>();
    const storage: StorageBackend = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => { memory.set(key, value); }, removeItem: key => { memory.delete(key); } };
    const clock = () => now;
    return { memory, storage, clock, store: new PlayerProgressStore(storage, clock), advance: (days: number) => { now = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12); }, setDate: (value: Date) => { now = value; } };
}
const result = { modeId: 'classic' as const, islandId: 'circle' as const, peakPercent: 35, startingPercent: 2, kills: 2, orbsUsed: 1, isVictory: false, survivedSec: 40 };

test('Local calendar days remain consecutive across month and year boundaries', () => {
    equal(localDay(new Date(2026, 1, 1)) - localDay(new Date(2026, 0, 31)), 1);
    equal(localDay(new Date(2027, 0, 1)) - localDay(new Date(2026, 11, 31)), 1);
});
test('Streak increments once daily and reward claims remain idempotent after reload', () => {
    const h = harness(), s = h.store;
    s.settleMatchIdempotent('first', result); equal(s.streakDays, 1);
    s.settleMatchIdempotent('second', result); equal(s.streakDays, 1);
    const day = s.daily.day, before = s.points;
    equal(s.claimStreakReward(day)!.points, 50); equal(s.points, before + 50);
    equal(s.claimStreakReward(day), null);
    const reload = new PlayerProgressStore(h.storage, h.clock);
    equal(reload.claimStreakReward(day), null); equal(reload.streakDays, 1);
    h.advance(1); reload.settleMatchIdempotent('third', result); equal(reload.streakDays, 2);
});
test('Seven-day rewards, x1.5 at day five, day-seven chest and fruit unlock', () => {
    const h = harness();
    for (let i = 0; i < 7; i++) {
        const summary = h.store.settleMatchIdempotent('day-' + i, result);
        equal(summary.multiplier, STREAK_MULTIPLIERS[i]);
        equal(summary.streakBonus, Math.floor(summary.basePoints * (summary.multiplier - 1) + 1e-8));
        const reward = h.store.claimStreakReward(h.store.daily.day)!;
        equal(reward.points, DAILY_REWARDS[i] + (i === 6 ? 100 : 0)); h.advance(1);
    }
    equal(h.store.stats.chestsOpened, 1); equal(h.store.isFruitUnlocked('lemon'), true);
    h.store.settleMatchIdempotent('day-8', result); equal(h.store.streakDays, 8); equal(h.store.streakMultiplier, 2); equal(h.store.streakCycleDay, 0);
    equal(h.store.claimStreakReward(h.store.daily.day)!.points, 50);
});
test('Missed day resets streak without losing the best streak or previously owned fruit', () => {
    const h = harness(); h.store.recordMatchResult(result); h.advance(1); h.store.recordMatchResult(result);
    h.advance(2); equal(h.store.streakDays, 0); h.store.recordMatchResult(result);
    equal(h.store.streakDays, 1); equal(h.store.profile.streak.best, 2); equal(h.store.isFruitUnlocked('watermelon'), true);
});
test('Clock rollback and stale reward buttons cannot grant duplicate rewards', () => {
    const h = harness(); h.store.recordMatchResult(result); const day = h.store.daily.day;
    h.store.claimStreakReward(day); h.advance(-3); equal(h.store.daily.day, day); equal(h.store.claimStreakReward(day), null);
    h.advance(4); equal(h.store.claimStreakReward(day), null); equal(h.store.daily.matches, 0);
});
test('Early defeat, abandonment and short pause do not count as a daily qualifying match', () => {
    const h = harness(); h.store.recordMatchResult({ ...result, survivedSec: 29.9 }); equal(h.store.streakDays, 0);
    const games = h.store.stats.gamesPlayed;
    h.store.recordMatchResult({ ...result, abandoned: true, survivedSec: 300 }); equal(h.store.streakDays, 0);
    equal(h.store.stats.gamesPlayed, games); equal(h.store.daily.matches, 0);
    h.store.recordMatchResult({ ...result, survivedSec: 1, isVictory: true }); equal(h.store.streakDays, 1);
});
test('Daily missions grant fixed points once and roll over without carrying claimed state', () => {
    const h = harness(); for (let i = 0; i < 3; i++) h.store.recordMatchResult({ ...result, kills: 4 });
    const day = h.store.daily.day, before = h.store.points;
    equal(h.store.claimMissionReward('territory', day), 150); equal(h.store.claimMissionReward('kills', day), 200); equal(h.store.claimMissionReward('matches', day), 150);
    equal(h.store.points, before + 500); equal(h.store.claimMissionReward('kills', day), 0);
    h.advance(1); equal(h.store.daily.matches, 0); equal(h.store.daily.claimedMissions.length, 0); equal(h.store.claimMissionReward('matches', day), 0);
});
test('Upgrade costs, maximum level, spending validation and persistence', () => {
    const h = harness(); h.store.addCurrency(10000); const before = h.store.points;
    for (let i = 0; i < 5; i++) { equal(h.store.purchaseUpgrade('speed'), true); equal(h.store.profile.upgrades.speed, i + 1); }
    equal(h.store.points, before - UPGRADE_COSTS.reduce((a,b) => a+b,0)); equal(h.store.purchaseUpgrade('speed'), false);
    const reload = new PlayerProgressStore(h.storage, h.clock); equal(reload.profile.upgrades.speed, 5);
    equal(reload.spendPoints(NaN), false); equal(reload.spendPoints(-10), false); equal(reload.spendPoints(1.5), false);
});
test('Map prerequisites, paid unlock, best records and victory completion use real progress', () => {
    const h = harness(); equal(h.store.selectWorld('orange'), false);
    h.store.recordMatchResult({ ...result, peakPercent: 25 }); equal(h.store.isWorldUnlocked('orange'), true);
    equal(h.store.unlockWorldWithPoints('watermelon'), false); h.store.addCurrency(1000);
    const before = h.store.points; equal(h.store.unlockWorldWithPoints('watermelon'), true); equal(h.store.points, before - 500);
    equal(h.store.unlockWorldWithPoints('watermelon'), true); equal(h.store.points, before - 500);
    h.store.recordMatchResult({ ...result, islandId: 'crescent', peakPercent: 50 }); equal(h.store.isWorldUnlocked('grape'), true);
    h.store.recordMatchResult({ ...result, isVictory: true, peakPercent: 95 }); equal(h.store.getWorldBest('strawberry'), 100); equal(h.store.isFruitUnlocked('blueberry'), true);
});
test('Chest payout is separate from streak multiplier and two chests unlock apple', () => {
    const h = harness(); h.store.recordMatchResult({ ...result, chestsEarned: 1 }); h.advance(1);
    const summary = h.store.recordMatchResult({ ...result, chestsEarned: 1 }); equal(summary.chestPoints, 100);
    equal(h.store.stats.chestsOpened, 2); equal(h.store.isFruitUnlocked('apple'), true);
    equal(summary.pointsEarned, summary.basePoints + summary.streakBonus + 100);
});
test('Legacy coins/gems, played maps, settings and owned fruits migrate without changing the v2 backup', () => {
    const h = harness(); h.memory.delete(PROFILE_STORAGE_KEY);
    const old = JSON.stringify({ coins: 321, gems: 7, unlockedFruitIds: ['apple', 'pineapple'], selectedFruitId: 'pineapple', selectedModeId: 'islands', selectedIslandId: 'crescent', bestPercentByKey: { 'classic': 95, 'island:crescent': 44 }, settings: { sfx: false }, stats: { gamesPlayed: 12, totalKills: 6 } });
    h.memory.set('fruitopia_profile_v2', old); const s = new PlayerProgressStore(h.storage, h.clock);
    equal(s.points, 671); equal(s.isFruitUnlocked('apple'), true); equal(s.selectedWorldId, 'watermelon'); equal(s.getWorldBest('strawberry'), 100);
    equal(s.getWorldBest('watermelon'), 44); equal(s.settings.sfx, false); equal(h.memory.get('fruitopia_profile_v2'), old);
    equal(s.stats.maxPercent,100); equal(s.isWorldUnlocked('orange'),true);
    equal(s.isFruitUnlocked('blueberry'),true); ok(s.consumePendingUnlocks().some(n=>n.fruitId==='blueberry'));
});
test('Malformed v3 data is sanitized and reset retains only settings', () => {
    const h = harness(); h.memory.set(PROFILE_STORAGE_KEY, JSON.stringify({ points: -5, upgrades: { speed: 99, territory: -3, shield: 'x' }, streak: { days: -2 }, unlockedWorldIds: ['fake'], selectedWorldId: 'fake', settings: { sfx: false }, stats: { totalKills: 'x' } }));
    const s = new PlayerProgressStore(h.storage, h.clock); equal(s.points, 0); equal(s.profile.upgrades.speed, 5); equal(s.profile.upgrades.territory, 0); equal(s.selectedWorldId, 'strawberry');
    s.resetProgress(); equal(s.points, 350); equal(s.settings.sfx, false); equal(s.profile.upgrades.speed, 0); equal(s.streakDays, 0);
});
test('Starting-area perks affect only player and x3 means area rather than radius', () => {
    const cfg = { ...GameConfig, ORBS_ENABLED: false };
    const base = new GameSimulation(cfg, new SeededRandom(123)); base.startMatch('strawberry');
    const boosted = new GameSimulation(cfg, new SeededRandom(123)); boosted.startMatch('strawberry', 'Bạn', undefined, { upgrades: { speed: 0, territory: 5, shield: 5 }, startBigger: true });
    const ratio = boosted.player!.territoryCells / base.player!.territoryCells;
    ok(ratio > 4.0 && ratio < 4.8, 'Area should be approximately 1.5 × 3, with integer raster tolerance');
    equal(boosted.contestants[1].territoryCells, base.contestants[1].territoryCells); equal(boosted.player!.shieldTimer, 7);
});
test('Kills append six trophy cars, further kills still count and revive preserves the train', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(14)); sim.startMatch('strawberry', 'Bạn', undefined, { allowReviveOffer: true });
    const bots = sim.contestants.filter(c => c.isBot);
    for (const bot of bots) sim.eliminateContestant(bot, sim.player!, 'test cut');
    equal(sim.trainFruitIds.length, 6); equal(sim.trainRecruited, bots.length); equal(sim.player!.kills, bots.length); equal(sim.trainPeak, 6);
    sim.eliminateContestant(sim.player!, null, 'test death'); equal(sim.trainFruitIds.length, 6);
    equal(sim.revivePlayer(), true); equal(sim.trainFruitIds.length, 6); equal(sim.trainPeak, 6);
});
test('Speed upgrades and train stack with the existing temporary speed cap', () => {
    const sim = new GameSimulation({ ...GameConfig, BOT_COUNT: 0, ORBS_ENABLED: false }, new SeededRandom(15));
    sim.startMatch('strawberry', 'Bạn', undefined, { upgrades: { speed: 5, territory: 0, shield: 0 } });
    sim.trainFruitIds.push('orange','apple','lemon','grape','pear','peach');
    const p = sim.player!; p.speedOrbTimer = 10; p.x = 20; p.z = 0; p.prevGx = 217; p.prevGz = 160;
    for (let i = 0; i < 60; i++) { p.angle = p.targetAngle = Math.PI / 2; sim.step(1/60); }
    ok(p.speedMultiplier > 1.8, 'Permanent and train bonuses must not be clipped at 1.55');
});
test('All twenty mode/world combinations support spawning, perks and safe movement', () => {
    for (const mode of GAME_MODES) for (const world of WORLDS) {
        const sim = new GameSimulation(buildModeConfig(mode.id, world.shape), new SeededRandom(16));
        sim.startMatch('strawberry', 'Bạn', undefined, { upgrades: { speed: 5, territory: 5, shield: 5 }, startBigger: true });
        for (let i = 0; i < 120; i++) sim.step(1/60);
        for (const actor of sim.contestants) if (actor.alive) { const cell = sim.grid.worldToGrid(actor.x, actor.z); ok(sim.grid.isPlayableCell(cell.gx,cell.gz), `${mode.id}/${world.id}`); }
    }
});
test('Victory claims every playable cell and stops later simulation steps', () => {
    const sim = new GameSimulation(GameConfig, new SeededRandom(17)); sim.startMatch('strawberry');
    const p = sim.player!, center = sim.grid.centerCell;
    sim.grid.stampCircle(center,center,GameConfig.ARENA_RADIUS_CELLS,p.territoryOwnerId);
    p.outside = true; sim.grid.setTrailCell(sim.grid.indexOf(center+1,center),p.id); sim.step(1/60);
    equal(sim.phase,'VICTORY'); equal(p.territoryPercent,100); equal(sim.grid.getOwnerCellCount(p.territoryOwnerId),sim.grid.totalPlayableCells);
    const x=p.x, t=sim.elapsedPlaySec; sim.step(1); equal(p.x,x); equal(sim.elapsedPlaySec,t);
});
test('Base score excludes starting land and abandoned completion bonuses', () => {
    equal(matchBasePoints({ peakPercent:10, startingPercent:10, kills:0, isVictory:false, abandoned:true }),0);
    equal(matchBasePoints({ peakPercent:20, startingPercent:10, kills:1, isVictory:false, survivedSec:30 }),52);
});
test('In-match combo streak tiers, bonus points, decay timer and revive reset', () => {
    equal(getInMatchStreakTier(0).multiplier, 1);
    equal(getInMatchStreakTier(2).multiplier, 1.25);
    equal(getInMatchStreakTier(4).multiplier, 1.5);
    equal(getInMatchStreakTier(6).multiplier, 2);
    equal(getInMatchStreakTier(9).multiplier, 3);

    const sim = new GameSimulation({ ...GameConfig, ORBS_ENABLED: false }, new SeededRandom(21));
    sim.startMatch('strawberry', 'Bạn', undefined, { allowReviveOffer: true });
    const bots = sim.contestants.filter(c => c.isBot);
    sim.eliminateContestant(bots[0], sim.player!, 'cut 1');
    equal(sim.playerComboStreak, 2);
    ok(sim.playerComboTimer > 0 && sim.playerComboTimer <= IN_MATCH_STREAK_WINDOW_SEC, 'Combo timer should arm');
    ok(sim.matchComboPoints > 0, 'Tier 1 kill should award combo points');
    ok(sim.playerSkillGauge >= 35, 'Kill should charge skill gauge');

    sim.eliminateContestant(bots[1], sim.player!, 'cut 2');
    sim.eliminateContestant(bots[2], sim.player!, 'cut 3');
    equal(sim.playerComboStreak, 6);
    equal(sim.playerMaxComboStreak, 6);
    equal(sim.playerSkillGauge, SKILL_GAUGE_MAX);

    const events = sim.consumeEvents();
    ok(events.some(e => e.type === 'STREAK_UP' && e.multiplier >= 2), 'STREAK_UP event emitted');
    ok(events.some(e => e.type === 'SKILL_READY'), 'SKILL_READY event emitted when gauge hits 100');

    // Revive resets active combo timer/streak & active gauge while retaining matchComboPoints & playerMaxComboStreak
    const savedComboPts = sim.matchComboPoints;
    sim.eliminateContestant(sim.player!, null, 'self');
    equal(sim.revivePlayer(), true);
    equal(sim.playerComboStreak, 0);
    equal(sim.playerComboTimer, 0);
    equal(sim.playerSkillGauge, 0);
    equal(sim.playerMaxComboStreak, 6);
    equal(sim.matchComboPoints, savedComboPts);

    // Decay timer resets active streak after IN_MATCH_STREAK_WINDOW_SEC
    const aliveBot = sim.contestants.find(c => c.isBot && c.alive)!;
    sim.eliminateContestant(aliveBot, sim.player!, 'cut 4');
    equal(sim.playerComboStreak, 2);
    for (let i = 0; i < Math.ceil((IN_MATCH_STREAK_WINDOW_SEC + 0.5) * 60); i++) {
        sim.player!.x = sim.player!.homeX; sim.player!.z = sim.player!.homeZ;
        sim.step(1 / 60);
    }
    equal(sim.playerComboStreak, 0);
    equal(sim.playerComboTimer, 0);
});
test('Skill Gauge triggers Fruit Surge scaled by upgrades without overriding stored orbs or failing freeze', () => {
    const low = getSurgeStats({ speed: 0, territory: 0, shield: 0 });
    const high = getSurgeStats({ speed: 5, territory: 5, shield: 5 });
    ok(high.speedDurationSec > low.speedDurationSec && high.shieldDurationSec > low.shieldDurationSec, 'Upgrades scale Fruit Surge duration');

    const sim = new GameSimulation({ ...GameConfig, BOT_COUNT: 0, ORBS_ENABLED: false }, new SeededRandom(22));
    sim.startMatch('strawberry', 'Bạn', undefined, { upgrades: { speed: 4, territory: 2, shield: 3 } });
    const p = sim.player!;
    p.shieldTimer = 0;
    sim.playerSkillGauge = SKILL_GAUGE_MAX;

    // When holding a Freeze orb with 0 rivals in range, activating must NOT consume the orb OR the skill gauge!
    p.storedOrb = 'freeze';
    equal(sim.activatePlayerOrb(), false);
    equal(p.storedOrb, 'freeze');
    equal(sim.playerSkillGauge, SKILL_GAUGE_MAX);

    // When holding a Speed orb, activating uses the orb first (leaving gauge intact) and adds upgrade duration bonus
    p.storedOrb = 'speed';
    equal(sim.activatePlayerOrb(), true);
    equal(p.storedOrb, null);
    equal(sim.playerSkillGauge, SKILL_GAUGE_MAX);
    ok(p.speedOrbTimer > 4.5, 'Speed upgrade extends Speed orb duration');

    // Now with no stored orb and full gauge, activating triggers Fruit Surge
    p.speedOrbTimer = 0;
    const bonusBefore = sim.matchBonusCoins;
    equal(sim.activatePlayerOrb(), true);
    equal(sim.playerSkillGauge, 0);
    const expected = getSurgeStats({ speed: 4, territory: 2, shield: 3 });
    equal(p.speedOrbTimer, expected.speedDurationSec);
    equal(p.shieldTimer, expected.shieldDurationSec);
    equal(sim.matchBonusCoins, bonusBefore + expected.bonusPoints);
    ok(sim.consumeEvents().some(e => e.type === 'SURGE_ACTIVATE'), 'SURGE_ACTIVATE emitted');
});
test('Combo points settle into profile, persist maxComboStreak and expose UI notification badges', () => {
    const h = harness(), s = h.store;
    equal(s.hasClaimableStreakOrMission(), false);
    equal(s.canAffordAnyUpgrade(), true); // starts with 350 >= 150
    const summary = s.settleMatchIdempotent('combo-1', { ...result, comboPoints: 65, maxComboStreak: 9 });
    equal(summary.comboPoints, 65);
    equal(summary.maxComboStreak, 9);
    equal(s.stats.maxComboStreak, 9);
    equal(s.hasClaimableStreakOrMission(), true); // qualified match unlocks streak claim + territory mission (35 >= 30)
    const reload = new PlayerProgressStore(h.storage, h.clock);
    equal(reload.stats.maxComboStreak, 9);
});
console.log(`ALL ${passed}/${passed} PROGRESSION TESTS PASSED`);
