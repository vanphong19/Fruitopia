import {
    BOT_NAME_POOL,
    FRUIT_THEMES,
    FruitTheme,
    RANDOM_FRUIT_ID,
    getFruitThemeById,
} from '../config/FruitCatalog';
import { GameConfig, IGameConfig } from '../config/GameConfig';
import { BotBrain, BotMemory, createBotMemory } from './BotBrain';
import { CombatResolver } from './CombatResolver';
import { DefaultRandom, moveTowardAngle, normalizeAngle, RandomSource, shortestAngleDelta } from './MathUtils';
import { CELL_OUTSIDE, TerritoryGrid } from './TerritoryGrid';

export type MatchPhase = 'MENU_ATTRACT' | 'PLAYING' | 'GAME_OVER' | 'VICTORY';
export type OrbType = 'speed' | 'shield' | 'freeze' | 'coin';
export type ActiveSkillOrb = 'speed' | 'shield' | 'freeze';

export interface Vec2XZ {
    x: number;
    z: number;
}

export interface ArenaOrb {
    readonly id: number;
    type: OrbType;
    x: number;
    z: number;
    gx: number;
    gz: number;
    active: boolean;
    age: number;
}

export interface ContestantState {
    readonly id: number;
    readonly teamId: number;
    readonly territoryOwnerId: number;
    name: string;
    theme: FruitTheme;
    territoryTheme: FruitTheme;
    visualVersion: number;
    readonly isBot: boolean;
    alive: boolean;
    x: number;
    z: number;
    prevX: number;
    prevZ: number;
    prevGx: number;
    prevGz: number;
    angle: number;
    prevAngle: number;
    targetAngle: number;
    angularVelocity: number;
    outside: boolean;
    trailPoints: Vec2XZ[];
    trailCells: number[];
    territoryCells: number;
    territoryPercent: number;
    peakPercent: number;
    kills: number;
    respawnTimer: number;
    homeX: number;
    homeZ: number;
    // Fruitopia 2.0: Wall-Edge Speed Boost & Power-Up Orbs
    wallBoosting: boolean;
    speedMultiplier: number;
    storedOrb: ActiveSkillOrb | null;
    speedOrbTimer: number;
    shieldTimer: number;
    shieldGraceTimer: number;
    freezeTimer: number;
    orbsUsed: number;
    botMemory: BotMemory | null;
}

export interface LeaderboardEntry {
    readonly id: number;
    readonly name: string;
    readonly isPlayer: boolean;
    readonly percent: number;
    readonly hexCss: string;
    readonly rank: number;
    readonly teamId: number;
}

export interface MilestoneDef {
    readonly index: number;
    readonly threshold: number;
    readonly rewardType: 'coin' | 'gem' | 'chest';
    readonly coins: number;
    readonly gems: number;
}

export const MATCH_MILESTONES: readonly MilestoneDef[] = [
    { index: 0, threshold: 15, rewardType: 'coin', coins: 35, gems: 0 },
    { index: 1, threshold: 35, rewardType: 'gem', coins: 40, gems: 2 },
    { index: 2, threshold: 60, rewardType: 'chest', coins: 85, gems: 3 },
];

export type SimEvent =
    | { type: 'SPAWN'; contestantId: number; x: number; z: number; theme: FruitTheme }
    | {
          type: 'CAPTURE';
          contestantId: number;
          isPlayer: boolean;
          deltaPercent: number;
          totalGained: number;
          x: number;
          z: number;
          theme: FruitTheme;
      }
    | {
          type: 'ELIMINATED';
          victimId: number;
          victimName: string;
          victimIsPlayer: boolean;
          killerId: number | null;
          killerName: string | null;
          killerIsPlayer: boolean;
          reason: string;
          x: number;
          z: number;
          victimTheme: FruitTheme;
          killerTheme: FruitTheme | null;
          stolenPercent: number;
          stolenCentroidX: number;
          stolenCentroidZ: number;
      }
    | { type: 'WALL_BOOST_ENTER'; contestantId: number; isPlayer: boolean; x: number; z: number }
    | { type: 'ORB_PICKUP'; contestantId: number; isPlayer: boolean; orbType: OrbType; x: number; z: number; coins: number }
    | { type: 'ORB_ACTIVATE'; contestantId: number; isPlayer: boolean; orbType: ActiveSkillOrb; x: number; z: number }
    | { type: 'SHIELD_BLOCK'; contestantId: number; isPlayer: boolean; attackerName: string; x: number; z: number }
    | { type: 'MILESTONE'; milestone: MilestoneDef }
    | {
          type: 'GAME_OVER';
          reason: string;
          peakPercent: number;
          kills: number;
          orbsUsed: number;
          bonusCoins: number;
          bonusGems: number;
          survivedSec: number;
      }
    | {
          type: 'VICTORY';
          reason: string;
          peakPercent: number;
          kills: number;
          orbsUsed: number;
          bonusCoins: number;
          bonusGems: number;
          survivedSec: number;
      };

const TEAM_RED_THEME: FruitTheme = {
    id: 'team_red',
    displayName: 'Berry Squad',
    shortLabel: 'Berry',
    modelType: 'strawberry',
    modelTint: { r: 255, g: 255, b: 255 },
    territoryColor: { r: 248, g: 68, b: 102 },
    bevelColor: { r: 184, g: 26, b: 64 },
    patternColor: { r: 255, g: 162, b: 178 },
    patternAccent: { r: 214, g: 42, b: 78 },
    trailColor: { r: 255, g: 112, b: 142 },
    patternType: 'seeds',
    hexCss: '#F84466',
};

const TEAM_BLUE_THEME: FruitTheme = {
    id: 'team_blue',
    displayName: 'Ocean Squad',
    shortLabel: 'Ocean',
    modelType: 'blueberry',
    modelTint: { r: 255, g: 255, b: 255 },
    territoryColor: { r: 46, g: 152, b: 252 },
    bevelColor: { r: 22, g: 92, b: 204 },
    patternColor: { r: 138, g: 204, b: 255 },
    patternAccent: { r: 30, g: 112, b: 224 },
    trailColor: { r: 96, g: 186, b: 255 },
    patternType: 'berry',
    hexCss: '#2E98FC',
};

const ORB_WEIGHTED_TYPES: readonly OrbType[] = ['speed', 'shield', 'freeze', 'coin', 'speed', 'coin'];

/**
 * Authoritative pure-TypeScript simulation for Fruitopia 2.0.
 * Features:
 * - Shaped island arenas & 5 Game Modes (Classic, Small Map, Fast Speed, Teams, Fruit Islands)
 * - Wall-Edge Speed Boost ("Wall Surfing") powered by O(1) wallDistGrid
 * - Collectible & activatable Power-Up Orbs (Speed, Shield, Freeze, Coin)
 * - In-match Milestone rewards & interpolated render pose support
 */
export class GameSimulation {
    public config: IGameConfig;
    public readonly grid: TerritoryGrid;
    public phase: MatchPhase = 'MENU_ATTRACT';
    public contestants: ContestantState[] = [];
    public player: ContestantState | null = null;
    public readonly orbs: ArenaOrb[] = [];
    public elapsedPlaySec: number = 0;
    public endReason: string = '';
    public stateVersion: number = 0;
    public matchBonusCoins: number = 0;
    public matchBonusGems: number = 0;
    public reachedMilestoneMask: number = 0;

    private readonly _rng: RandomSource;
    private readonly _pendingEvents: SimEvent[] = [];
    private readonly _tempEntered: number[] = [];
    private readonly _leaderboardScratch: ContestantState[] = [];
    private _cachedLeaderboard: LeaderboardEntry[] = [];
    private _cachedLeaderboardVersion: number = -1;
    private _cachedLeaderboardLimit: number = -1;
    private _cachedLeaderId: number | null = null;
    private _availableThemes: FruitTheme[] = FRUIT_THEMES.slice();
    private _lastRandomPlayerFruitId: string | null = null;
    private _orbSpawnTimer: number = 2.0;
    private _nextOrbId: number = 1;

    constructor(config: IGameConfig = GameConfig, rng: RandomSource = new DefaultRandom()) {
        this.config = config;
        this._rng = rng;
        this.grid = new TerritoryGrid(config);
    }

    public configure(config: IGameConfig): void {
        this.config = config;
        this.grid.applyConfig(config);
    }

    public setAvailableThemes(themes: readonly FruitTheme[]): void {
        if (themes.length > 0) {
            this._availableThemes = themes.slice();
        }
    }

    public get availableThemes(): readonly FruitTheme[] {
        return this._availableThemes;
    }

    public startAttractMode(selectedFruitId: string = RANDOM_FRUIT_ID): void {
        this.phase = 'MENU_ATTRACT';
        this.elapsedPlaySec = 0;
        this.endReason = '';
        this._setupMatch(false, selectedFruitId, 'You');
    }

    public startMatch(
        selectedFruitId: string = RANDOM_FRUIT_ID,
        playerName: string = 'You',
        unlockedPool?: readonly string[]
    ): void {
        this.phase = 'PLAYING';
        this.elapsedPlaySec = 0;
        this.endReason = '';
        this._setupMatch(true, selectedFruitId, playerName, unlockedPool);
    }

    public setPlayerTargetAngle(targetAngle: number): void {
        if (this.player && this.player.alive && this.phase === 'PLAYING') {
            this.player.targetAngle = normalizeAngle(targetAngle);
        }
    }

    public activatePlayerOrb(): boolean {
        if (!this.player || !this.player.alive || this.phase !== 'PLAYING') return false;
        return this.activateContestantOrb(this.player);
    }

    public activateContestantOrb(c: ContestantState): boolean {
        if (!c.alive || !c.storedOrb) return false;
        const orbType = c.storedOrb;
        c.storedOrb = null;
        c.orbsUsed++;

        if (orbType === 'speed') {
            c.speedOrbTimer = 4.5;
        } else if (orbType === 'shield') {
            c.shieldTimer = 5.0;
        } else if (orbType === 'freeze') {
            const freezeRadiusSq = (this.config.CELL_WORLD_SIZE * 56) ** 2;
            for (let i = 0; i < this.contestants.length; i++) {
                const other = this.contestants[i];
                if (!other.alive || other.id === c.id) continue;
                if (c.teamId > 0 && other.teamId === c.teamId) continue;
                const dx = other.x - c.x;
                const dz = other.z - c.z;
                if (dx * dx + dz * dz <= freezeRadiusSq) {
                    other.freezeTimer = Math.max(other.freezeTimer, 4.0);
                }
            }
        }

        this.stateVersion++;
        this._pendingEvents.push({
            type: 'ORB_ACTIVATE',
            contestantId: c.id,
            isPlayer: !c.isBot,
            orbType,
            x: c.x,
            z: c.z,
        });
        return true;
    }

    public consumeEvents(): SimEvent[] {
        if (this._pendingEvents.length === 0) return [];
        const copy = this._pendingEvents.slice();
        this._pendingEvents.length = 0;
        return copy;
    }

    public getInterpolatedPose(
        c: ContestantState,
        alpha: number,
        out: { x: number; z: number; angle: number }
    ): void {
        const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
        out.x = c.prevX + (c.x - c.prevX) * a;
        out.z = c.prevZ + (c.z - c.prevZ) * a;
        out.angle = normalizeAngle(c.prevAngle + shortestAngleDelta(c.prevAngle, c.angle) * a);
    }

    public getLeaderboard(limit: number = 5): readonly LeaderboardEntry[] {
        if (this._cachedLeaderboardVersion === this.stateVersion && this._cachedLeaderboardLimit === limit) {
            return this._cachedLeaderboard;
        }

        const out: LeaderboardEntry[] = [];
        if (this.config.TEAM_COUNT > 0) {
            const teams = [
                {
                    id: 1,
                    name: TEAM_RED_THEME.displayName,
                    isPlayer: Boolean(this.player && this.player.teamId === 1),
                    percent: this.grid.getAreaPercent(1),
                    hexCss: TEAM_RED_THEME.hexCss,
                    teamId: 1,
                },
                {
                    id: 2,
                    name: TEAM_BLUE_THEME.displayName,
                    isPlayer: Boolean(this.player && this.player.teamId === 2),
                    percent: this.grid.getAreaPercent(2),
                    hexCss: TEAM_BLUE_THEME.hexCss,
                    teamId: 2,
                },
            ];
            teams.sort((a, b) => b.percent - a.percent || a.id - b.id);
            for (let i = 0; i < Math.min(limit, teams.length); i++) {
                out.push({ ...teams[i], rank: i + 1 });
            }
        } else {
            const active = this._leaderboardScratch;
            active.length = 0;
            for (let i = 0; i < this.contestants.length; i++) {
                const c = this.contestants[i];
                if (c.alive) active.push(c);
            }
            active.sort((a, b) => b.territoryCells - a.territoryCells || a.id - b.id);
            const count = Math.min(limit, active.length);
            for (let i = 0; i < count; i++) {
                const c = active[i];
                out.push({
                    id: c.id,
                    name: c.name,
                    isPlayer: !c.isBot,
                    percent: c.territoryPercent,
                    hexCss: c.theme.hexCss,
                    rank: i + 1,
                    teamId: c.teamId,
                });
            }
        }

        this._cachedLeaderboard = out;
        this._cachedLeaderboardVersion = this.stateVersion;
        this._cachedLeaderboardLimit = limit;
        return out;
    }

    public getPlayerRankEntry(): LeaderboardEntry | null {
        const p = this.player;
        if (!p || !p.alive) return null;
        if (this.config.TEAM_COUNT > 0) {
            const lb = this.getLeaderboard(2);
            return lb.find((e) => e.teamId === p.teamId) ?? null;
        }
        let rank = 1;
        for (let i = 0; i < this.contestants.length; i++) {
            const c = this.contestants[i];
            if (c.alive && c.id !== p.id) {
                if (c.territoryCells > p.territoryCells || (c.territoryCells === p.territoryCells && c.id < p.id)) {
                    rank++;
                }
            }
        }
        return {
            id: p.id,
            name: p.name,
            isPlayer: true,
            percent: p.territoryPercent,
            hexCss: p.theme.hexCss,
            rank,
            teamId: p.teamId,
        };
    }

    public getLeaderId(): number | null {
        return this._cachedLeaderId;
    }

    public step(rawDt: number): void {
        const dt = Math.min(0.05, Math.max(0, rawDt));
        if (dt <= 0) return;

        if (this.phase === 'PLAYING') {
            this.elapsedPlaySec += dt;
        }

        // 0. Update & spawn Power-Up Orbs
        if (this.config.ORBS_ENABLED) {
            this._updateOrbs(dt);
        }

        // 1. Update contestants movement, Wall-Edge Boost, trails, captures, and combat
        for (let i = 0; i < this.contestants.length; i++) {
            const c = this.contestants[i];
            if (!c.alive) {
                if (c.isBot && (this.phase === 'PLAYING' || this.phase === 'MENU_ATTRACT')) {
                    c.respawnTimer -= dt;
                    if (c.respawnTimer <= 0) {
                        this._rotateBotThemeForRespawn(c);
                        this.spawnContestant(c);
                    }
                }
                continue;
            }

            // Snapshot previous tick pose for fixed-timestep render interpolation
            c.prevX = c.x;
            c.prevZ = c.z;
            c.prevAngle = c.angle;

            // Tick status timers
            if (c.speedOrbTimer > 0) c.speedOrbTimer = Math.max(0, c.speedOrbTimer - dt);
            if (c.shieldTimer > 0) c.shieldTimer = Math.max(0, c.shieldTimer - dt);
            if (c.shieldGraceTimer > 0) c.shieldGraceTimer = Math.max(0, c.shieldGraceTimer - dt);
            if (c.freezeTimer > 0) c.freezeTimer = Math.max(0, c.freezeTimer - dt);

            if (c.isBot && c.botMemory) {
                c.targetAngle = BotBrain.computeTargetAngle(
                    c,
                    c.botMemory,
                    this.contestants,
                    this.grid,
                    this.config,
                    dt,
                    this._rng,
                    this.orbs
                );
                // Bots tactically pop stored combat orbs when venturing outside
                if (c.storedOrb && c.outside && c.trailCells.length > 6) {
                    this.activateContestantOrb(c);
                }
            }

            // Smooth capped angular steering (slightly snappier while speed-boosted)
            const turnBoost = c.speedMultiplier > 1.15 ? 1.12 : 1.0;
            const turnStep = this.config.TURN_RATE_RAD * turnBoost * dt;
            const turned = moveTowardAngle(c.angle, c.targetAngle, turnStep);
            c.angle = turned.angle;
            c.angularVelocity = dt > 1e-5 ? turned.delta / dt : 0;

            // Evaluate Wall-Edge Speed Boost ("Wall Surfing") via O(1) wallDistGrid
            const curCoord = this.grid.worldToGrid(c.x, c.z);
            const wallDist = this.grid.getWallDistanceCells(curCoord.gx, curCoord.gz);
            const wasWallBoosting = c.wallBoosting;
            c.wallBoosting = wallDist > 0 && wallDist <= this.config.WALL_BOOST_CELLS;

            if (c.wallBoosting && !wasWallBoosting) {
                this._pendingEvents.push({
                    type: 'WALL_BOOST_ENTER',
                    contestantId: c.id,
                    isPlayer: !c.isBot,
                    x: c.x,
                    z: c.z,
                });
            }

            // Compute target speed multiplier combining Wall Boost + Speed Orb + Freeze debuff
            let targetMult = 1.0;
            if (c.wallBoosting) targetMult *= this.config.WALL_BOOST_MULTIPLIER;
            if (c.speedOrbTimer > 0) targetMult *= 1.36;
            if (targetMult > 1.55) targetMult = 1.55;
            if (c.freezeTimer > 0) targetMult *= 0.58;

            const rampRate = targetMult > c.speedMultiplier ? this.config.WALL_BOOST_RAMP_UP : this.config.WALL_BOOST_RAMP_DOWN;
            const alphaSpeed = 1 - Math.exp(-rampRate * dt);
            c.speedMultiplier += (targetMult - c.speedMultiplier) * alphaSpeed;

            // Advance position
            const moveDist = this.config.MOVE_SPEED * c.speedMultiplier * dt;
            c.x += Math.cos(c.angle) * moveDist;
            c.z += Math.sin(c.angle) * moveDist;

            // Arena boundary resolution (supports both circular arenas and shaped islands)
            const bound = CombatResolver.resolveBoundary(c.x, c.z, c.angle, this.config, this.grid, c.prevX, c.prevZ);
            if (bound.eliminated) {
                this.eliminateContestant(c, null, 'Ran outside the arena boundary!');
                continue;
            }
            c.x = bound.clampedX;
            c.z = bound.clampedZ;
            if (bound.deflectedAngle !== c.angle) {
                c.angle = bound.deflectedAngle;
                if (c.isBot) {
                    c.targetAngle = bound.deflectedAngle;
                }
            }

            const coord = this.grid.worldToGrid(c.x, c.z);
            if (!this.grid.isPlayableCell(coord.gx, coord.gz)) {
                const inward = this.grid.getInwardDirection(c.prevGx, c.prevGz);
                c.x = c.prevX + inward.nx * this.config.CELL_WORLD_SIZE * 0.7;
                c.z = c.prevZ + inward.nz * this.config.CELL_WORLD_SIZE * 0.7;
                continue;
            }

            // Step through every 4-connected cell traversed since last tick
            this._tempEntered.length = 0;
            this.grid.stampTrailSegment(c.prevGx, c.prevGz, coord.gx, coord.gz, c.id, this._tempEntered);
            c.prevGx = coord.gx;
            c.prevGz = coord.gz;

            let diedThisTick = false;

            for (let k = 0; k < this._tempEntered.length; k++) {
                const idx = this._tempEntered[k];
                const cellOwner = this.grid.ownerGrid[idx];
                const cellTrail = this.grid.trailGrid[idx];

                if (cellOwner === CELL_OUTSIDE) continue;

                // Trail-cutting: stepping on a HOSTILE opponent's active trail slices them (unless shielded!)
                if (cellTrail !== 0 && cellTrail !== c.id) {
                    const victim = this._findById(cellTrail);
                    if (victim && victim.alive && !(c.teamId > 0 && victim.teamId === c.teamId)) {
                        if (victim.shieldTimer > 0) {
                            victim.shieldTimer = 0;
                            victim.shieldGraceTimer = 1.0;
                            this._pendingEvents.push({
                                type: 'SHIELD_BLOCK',
                                contestantId: victim.id,
                                isPlayer: !victim.isBot,
                                attackerName: c.name,
                                x: victim.x,
                                z: victim.z,
                            });
                        } else if (victim.shieldGraceTimer <= 0) {
                            this.eliminateContestant(victim, c, `Your trail was sliced by ${c.name}!`);
                        }
                    }
                }

                // Self-trail check (disabled by default when LETHAL_SELF_TRAIL=false)
                if (
                    this.config.LETHAL_SELF_TRAIL &&
                    CombatResolver.isSelfTrailHit(
                        idx,
                        this.grid.trailGrid[idx],
                        c.id,
                        c.trailCells,
                        this.config.SELF_TRAIL_GRACE_CELLS
                    )
                ) {
                    this.eliminateContestant(c, null, 'Sliced into your own juice trail!');
                    diedThisTick = true;
                    break;
                }

                if (cellOwner === c.territoryOwnerId) {
                    if (c.outside) {
                        this._completeCapture(c);
                    }
                    c.homeX = c.x;
                    c.homeZ = c.z;
                } else {
                    if (!c.outside) {
                        c.trailPoints.length = 0;
                        c.trailPoints.push({ x: c.homeX, z: c.homeZ });
                        c.trailPoints.push({ x: c.x, z: c.z });
                        c.outside = true;
                    }
                    if (this.grid.trailGrid[idx] !== c.id) {
                        this.grid.setTrailCell(idx, c.id);
                        c.trailCells.push(idx);
                    }
                }
            }

            if (diedThisTick) continue;

            // Append smooth polyline point for 3D ribbon rendering
            if (c.outside) {
                const last = c.trailPoints[c.trailPoints.length - 1];
                const minStepSq = this.config.TRAIL_POINT_STEP * this.config.TRAIL_POINT_STEP;
                if (!last || (c.x - last.x) ** 2 + (c.z - last.z) ** 2 >= minStepSq) {
                    c.trailPoints.push({ x: c.x, z: c.z });
                }
            }

            // Collect nearby Power-Up Orbs
            if (this.config.ORBS_ENABLED) {
                this._checkOrbPickups(c);
            }
        }

        // 2. Head-on body collision resolution
        for (let i = 0; i < this.contestants.length; i++) {
            const a = this.contestants[i];
            if (!a.alive) continue;
            for (let j = i + 1; j < this.contestants.length; j++) {
                const b = this.contestants[j];
                if (!b.alive) continue;
                const outcome = CombatResolver.resolveHeadOn(a, b, this.config);
                if (outcome) {
                    const loser = outcome.loserId === a.id ? a : b;
                    const winner = outcome.winnerId === a.id ? a : b;
                    this.eliminateContestant(loser, winner, outcome.reason);
                    if (!a.alive) break;
                }
            }
        }
    }

    public spawnContestant(c: ContestantState, forcedCoord?: { gx: number; gz: number }): void {
        let spawnGx = this.grid.centerCell;
        let spawnGz = this.grid.centerCell;

        if (forcedCoord && this.grid.getWallDistanceCells(forcedCoord.gx, forcedCoord.gz) >= 6) {
            spawnGx = forcedCoord.gx;
            spawnGz = forcedCoord.gz;
        } else {
            const safeDistSq = (this.config.CELL_WORLD_SIZE * 22) ** 2;
            const maxSpawnR = this.config.ARENA_RADIUS_CELLS - this.config.START_BASE_RADIUS_CELLS - 5;

            for (let attempt = 0; attempt < 96; attempt++) {
                const r = (0.12 + this._rng.next() * 0.74) * maxSpawnR;
                const theta = this._rng.next() * Math.PI * 2;
                const gx = Math.floor(this.grid.centerCell + Math.cos(theta) * r);
                const gz = Math.floor(this.grid.centerCell + Math.sin(theta) * r);
                if (this.grid.getWallDistanceCells(gx, gz) < Math.min(10, this.config.START_BASE_RADIUS_CELLS)) {
                    continue;
                }
                const w = this.grid.gridToWorld(gx, gz);

                let safe = true;
                for (let i = 0; i < this.contestants.length; i++) {
                    const other = this.contestants[i];
                    if (other.alive && other.id !== c.id) {
                        const d2 = (other.x - w.wx) ** 2 + (other.z - w.wz) ** 2;
                        if (d2 < safeDistSq) {
                            safe = false;
                            break;
                        }
                    }
                }
                if (safe) {
                    const checkR = this.config.START_BASE_RADIUS_CELLS + 2;
                    for (let dz = -checkR; dz <= checkR && safe; dz += 3) {
                        for (let dx = -checkR; dx <= checkR; dx += 3) {
                            if (!this.grid.isPlayableCell(gx + dx, gz + dz)) {
                                safe = false;
                                break;
                            }
                            if (this.grid.getTrailAt(gx + dx, gz + dz) !== 0) {
                                safe = false;
                                break;
                            }
                        }
                    }
                }
                if (safe) {
                    spawnGx = gx;
                    spawnGz = gz;
                    break;
                }
            }
        }

        const world = this.grid.gridToWorld(spawnGx, spawnGz);
        c.x = world.wx;
        c.z = world.wz;
        c.prevX = world.wx;
        c.prevZ = world.wz;
        c.homeX = world.wx;
        c.homeZ = world.wz;
        c.prevGx = spawnGx;
        c.prevGz = spawnGz;
        const toCenter = Math.atan2(-c.z, -c.x);
        c.angle = c.isBot ? normalizeAngle(toCenter + (this._rng.next() - 0.5) * 1.4) : -Math.PI * 0.5;
        c.prevAngle = c.angle;
        c.targetAngle = c.angle;
        c.angularVelocity = 0;
        c.alive = true;
        c.outside = false;
        c.wallBoosting = false;
        c.speedMultiplier = 1.0;
        c.storedOrb = null;
        c.speedOrbTimer = 0;
        c.shieldTimer = 0;
        c.shieldGraceTimer = 0;
        c.freezeTimer = 0;
        c.trailPoints.length = 0;
        c.trailCells.length = 0;
        c.kills = c.isBot ? 0 : c.kills;
        if (c.isBot) {
            c.botMemory = createBotMemory(this._rng);
        }

        this.grid.stampCircle(spawnGx, spawnGz, this.config.START_BASE_RADIUS_CELLS, c.territoryOwnerId);
        this._syncAllCounts();

        this._pendingEvents.push({
            type: 'SPAWN',
            contestantId: c.id,
            x: c.x,
            z: c.z,
            theme: c.territoryTheme,
        });
    }

    public eliminateContestant(victim: ContestantState, killer: ContestantState | null, reason: string): void {
        if (!victim.alive) return;

        victim.alive = false;
        victim.outside = false;
        victim.wallBoosting = false;
        victim.storedOrb = null;
        victim.speedOrbTimer = 0;
        victim.shieldTimer = 0;
        victim.freezeTimer = 0;
        victim.trailPoints.length = 0;
        victim.trailCells.length = 0;
        victim.respawnTimer = this.config.BOT_RESPAWN_DELAY;

        let stolenPercent = 0;
        let stolenCentroidX = victim.x;
        let stolenCentroidZ = victim.z;

        if (this.config.TEAM_COUNT > 0) {
            // In Teams mode, eliminating one squad member clears ONLY their trail so team turf stays intact
            this.grid.clearTrail(victim.id);
        } else if (killer && killer.alive && killer.id !== victim.id) {
            // In FFA modes, killing a rival claims 100% of their territory for the killer!
            const transfer = this.grid.transferOwner(victim.id, killer.territoryOwnerId);
            stolenPercent = transfer.deltaPercent;
            if (transfer.transferredCells > 0) {
                stolenCentroidX = transfer.centroidX;
                stolenCentroidZ = transfer.centroidZ;
            }
        } else {
            this.grid.clearOwner(victim.id);
        }
        this._syncAllCounts();

        if (killer && killer.id !== victim.id) {
            killer.kills++;
        }

        this._pendingEvents.push({
            type: 'ELIMINATED',
            victimId: victim.id,
            victimName: victim.name,
            victimIsPlayer: !victim.isBot,
            killerId: killer ? killer.id : null,
            killerName: killer ? killer.name : null,
            killerIsPlayer: killer ? !killer.isBot : false,
            reason,
            x: victim.x,
            z: victim.z,
            victimTheme: victim.territoryTheme,
            killerTheme: killer ? killer.territoryTheme : null,
            stolenPercent,
            stolenCentroidX,
            stolenCentroidZ,
        });

        if (killer && killer.alive && !killer.isBot && stolenPercent > 0) {
            this._checkPlayerMilestonesAndVictory(killer);
        }

        if (!victim.isBot && this.phase === 'PLAYING') {
            this.phase = 'GAME_OVER';
            this.endReason = reason;
            this._pendingEvents.push({
                type: 'GAME_OVER',
                reason,
                peakPercent: victim.peakPercent,
                kills: victim.kills,
                orbsUsed: victim.orbsUsed,
                bonusCoins: this.matchBonusCoins,
                bonusGems: this.matchBonusGems,
                survivedSec: this.elapsedPlaySec,
            });
        }
    }

    private _completeCapture(c: ContestantState): void {
        const result = this.grid.captureLoop(c.territoryOwnerId, c.id);
        c.trailPoints.length = 0;
        c.trailCells.length = 0;
        c.outside = false;
        this._syncAllCounts();

        if (result.totalGained > 0) {
            this._pendingEvents.push({
                type: 'CAPTURE',
                contestantId: c.id,
                isPlayer: !c.isBot,
                deltaPercent: result.deltaPercent,
                totalGained: result.totalGained,
                x: result.centroidX || c.x,
                z: result.centroidZ || c.z,
                theme: c.territoryTheme,
            });
        }

        // Check if any living opponent lost 100% of their territory (FFA only)
        if (this.config.TEAM_COUNT === 0) {
            for (let i = 0; i < result.stolenFromIds.length; i++) {
                const victimId = result.stolenFromIds[i];
                const victim = this._findById(victimId);
                if (victim && victim.alive && victim.territoryCells === 0) {
                    this.eliminateContestant(victim, c, `All territory swallowed by ${c.name}!`);
                }
            }
        }

        // Check in-match Milestones & Victory condition for player
        if (!c.isBot) {
            this._checkPlayerMilestonesAndVictory(c);
        }
    }

    private _checkPlayerMilestonesAndVictory(c: ContestantState): void {
        if (this.phase !== 'PLAYING' || !c.alive) return;

        for (let i = 0; i < MATCH_MILESTONES.length; i++) {
            const m = MATCH_MILESTONES[i];
            const bit = 1 << m.index;
            if ((this.reachedMilestoneMask & bit) === 0 && c.territoryPercent >= m.threshold) {
                this.reachedMilestoneMask |= bit;
                this.matchBonusCoins += m.coins;
                this.matchBonusGems += m.gems;
                this._pendingEvents.push({ type: 'MILESTONE', milestone: m });
            }
        }

        if (c.territoryPercent >= this.config.VICTORY_PERCENT) {
            this.phase = 'VICTORY';
            this.endReason = `You conquered ${c.territoryPercent.toFixed(1)}% of the Fruitopia arena!`;
            this._pendingEvents.push({
                type: 'VICTORY',
                reason: this.endReason,
                peakPercent: c.peakPercent,
                kills: c.kills,
                orbsUsed: c.orbsUsed,
                bonusCoins: this.matchBonusCoins,
                bonusGems: this.matchBonusGems,
                survivedSec: this.elapsedPlaySec,
            });
        }
    }

    private _updateOrbs(dt: number): void {
        let activeCount = 0;
        for (let i = 0; i < this.orbs.length; i++) {
            if (this.orbs[i].active) {
                this.orbs[i].age += dt;
                activeCount++;
            }
        }
        this._orbSpawnTimer -= dt;
        if (this._orbSpawnTimer <= 0 && activeCount < this.config.ORB_MAX_COUNT) {
            this._orbSpawnTimer = this.config.ORB_SPAWN_INTERVAL;
            this._spawnRandomOrb();
        }
    }

    public spawnOrbAt(type: OrbType, x: number, z: number): ArenaOrb {
        const coord = this.grid.worldToGrid(x, z);
        const orb: ArenaOrb = {
            id: this._nextOrbId++,
            type,
            x,
            z,
            gx: coord.gx,
            gz: coord.gz,
            active: true,
            age: 0,
        };
        const freeIdx = this.orbs.findIndex((o) => !o.active);
        if (freeIdx >= 0) {
            this.orbs[freeIdx] = orb;
        } else {
            this.orbs.push(orb);
        }
        return orb;
    }

    private _spawnRandomOrb(): void {
        const maxR = this.config.ARENA_RADIUS_CELLS - 12;
        for (let attempt = 0; attempt < 24; attempt++) {
            const r = (0.12 + this._rng.next() * 0.78) * maxR;
            const theta = this._rng.next() * Math.PI * 2;
            const gx = Math.floor(this.grid.centerCell + Math.cos(theta) * r);
            const gz = Math.floor(this.grid.centerCell + Math.sin(theta) * r);
            if (this.grid.getWallDistanceCells(gx, gz) < 5) continue;
            const w = this.grid.gridToWorld(gx, gz);
            const type = ORB_WEIGHTED_TYPES[Math.floor(this._rng.next() * ORB_WEIGHTED_TYPES.length)] ?? 'speed';
            this.spawnOrbAt(type, w.wx, w.wz);
            return;
        }
    }

    private _checkOrbPickups(c: ContestantState): void {
        const rSq = this.config.ORB_PICKUP_RADIUS * this.config.ORB_PICKUP_RADIUS;
        for (let i = 0; i < this.orbs.length; i++) {
            const o = this.orbs[i];
            if (!o.active) continue;
            const dx = o.x - c.x;
            const dz = o.z - c.z;
            if (dx * dx + dz * dz <= rSq) {
                o.active = false;
                let coins = 0;
                if (o.type === 'coin') {
                    coins = 15;
                    if (!c.isBot) {
                        this.matchBonusCoins += coins;
                    }
                    c.orbsUsed++;
                } else {
                    c.storedOrb = o.type;
                }
                this.stateVersion++;
                this._pendingEvents.push({
                    type: 'ORB_PICKUP',
                    contestantId: c.id,
                    isPlayer: !c.isBot,
                    orbType: o.type,
                    x: o.x,
                    z: o.z,
                    coins,
                });
            }
        }
    }

    private _setupMatch(
        includePlayer: boolean,
        selectedFruitId: string,
        playerName: string,
        unlockedPool?: readonly string[]
    ): void {
        this.grid.reset();
        this.contestants = [];
        this.orbs.length = 0;
        this._pendingEvents.length = 0;
        this._cachedLeaderId = null;
        this.matchBonusCoins = 0;
        this.matchBonusGems = 0;
        this.reachedMilestoneMask = 0;
        this._orbSpawnTimer = 2.0;
        this.stateVersion++;

        const pool = this._availableThemes.length > 0 ? this._availableThemes : FRUIT_THEMES;
        const isTeams = this.config.TEAM_COUNT > 0;
        let nextId = 1;
        let excludedPlayerThemeId: string | null = null;

        if (includePlayer) {
            const playerTheme = this._resolvePlayerTheme(selectedFruitId, unlockedPool);
            excludedPlayerThemeId = playerTheme.id;
            const teamId = isTeams ? 1 : 0;
            const player = this._createContestant(nextId++, playerName || 'You', playerTheme, false, teamId);
            this.player = player;
            this.contestants.push(player);
        } else {
            this.player = null;
        }

        let botCandidates = excludedPlayerThemeId
            ? pool.filter((t) => t.id !== excludedPlayerThemeId)
            : pool.slice();
        if (botCandidates.length === 0) {
            botCandidates = pool.slice();
        }
        const shuffledBotThemes = this._shuffle(botCandidates);
        const usedNames = new Set<string>();
        const botCount = this.config.BOT_COUNT;

        for (let i = 0; i < botCount; i++) {
            const theme = shuffledBotThemes[i % shuffledBotThemes.length];
            let botName = theme.displayName;
            if (usedNames.has(botName)) {
                const alt = BOT_NAME_POOL.find((n) => !usedNames.has(n));
                botName = alt ?? BOT_NAME_POOL[i % BOT_NAME_POOL.length];
            }
            usedNames.add(botName);
            const teamId = isTeams ? (i < Math.floor(botCount / 2) ? 1 : 2) : 0;
            const bot = this._createContestant(nextId++, botName, theme, true, teamId);
            this.contestants.push(bot);
        }

        // Spawn player near center (guaranteed playable across all 4 island shapes)
        if (this.player) {
            const spawnGx = this.config.ARENA_SHAPE === 'crescent'
                ? Math.floor(this.grid.centerCell - this.config.ARENA_RADIUS_CELLS * 0.32)
                : this.grid.centerCell;
            this.spawnContestant(this.player, { gx: spawnGx, gz: this.grid.centerCell });
        }

        const bots = this.contestants.filter((c) => c.isBot);
        for (let i = 0; i < bots.length; i++) {
            const theta = (i / Math.max(1, bots.length)) * Math.PI * 2 + 0.35;
            const ringFactor = bots.length >= 6 ? (i % 2 === 0 ? 0.42 : 0.68) : 0.56;
            const ringR = this.config.ARENA_RADIUS_CELLS * ringFactor;
            const gx = Math.floor(this.grid.centerCell + Math.cos(theta) * ringR);
            const gz = Math.floor(this.grid.centerCell + Math.sin(theta) * ringR);
            this.spawnContestant(bots[i], { gx, gz });
        }

        // Seed 2 starter Power-Up Orbs so the arena feels alive right away
        if (this.config.ORBS_ENABLED) {
            this._spawnRandomOrb();
            this._spawnRandomOrb();
        }
    }

    private _resolvePlayerTheme(selectedFruitId: string, unlockedPool?: readonly string[]): FruitTheme {
        const pool = this._availableThemes.length > 0 ? this._availableThemes : FRUIT_THEMES;
        if (!selectedFruitId || selectedFruitId === RANDOM_FRUIT_ID) {
            let candidates =
                unlockedPool && unlockedPool.length > 0
                    ? pool.filter((t) => unlockedPool.includes(t.id))
                    : pool;
            if (candidates.length === 0) candidates = pool;
            if (candidates.length > 1 && this._lastRandomPlayerFruitId) {
                const withoutLast = candidates.filter((t) => t.id !== this._lastRandomPlayerFruitId);
                if (withoutLast.length > 0) {
                    candidates = withoutLast;
                }
            }
            const pick = candidates[Math.floor(this._rng.next() * candidates.length)] ?? pool[0];
            this._lastRandomPlayerFruitId = pick.id;
            return pick;
        }
        return getFruitThemeById(selectedFruitId, pool);
    }

    private _rotateBotThemeForRespawn(bot: ContestantState): void {
        const pool = this._availableThemes.length > 0 ? this._availableThemes : FRUIT_THEMES;
        if (pool.length <= 1) return;

        const aliveThemeIds = new Set<string>();
        const aliveNames = new Set<string>();
        for (let i = 0; i < this.contestants.length; i++) {
            const other = this.contestants[i];
            if (other.alive && other.id !== bot.id) {
                aliveThemeIds.add(other.theme.id);
                aliveNames.add(other.name);
            }
        }

        let candidates = pool.filter((t) => !aliveThemeIds.has(t.id) && t.id !== bot.theme.id);
        if (candidates.length === 0) {
            candidates = pool.filter((t) => !aliveThemeIds.has(t.id));
        }
        if (candidates.length === 0) {
            candidates = pool.filter((t) => (!this.player || t.id !== this.player.theme.id) && t.id !== bot.theme.id);
        }
        if (candidates.length === 0) {
            candidates = pool.filter((t) => t.id !== bot.theme.id);
        }
        if (candidates.length === 0) return;

        const nextTheme = candidates[Math.floor(this._rng.next() * candidates.length)] ?? candidates[0];
        if (nextTheme.id !== bot.theme.id) {
            bot.theme = nextTheme;
            if (bot.teamId === 0) {
                bot.territoryTheme = nextTheme;
            }
            bot.visualVersion++;
        }

        let nextName = nextTheme.displayName;
        if (aliveNames.has(nextName)) {
            const alt = BOT_NAME_POOL.find((n) => !aliveNames.has(n));
            if (alt) nextName = alt;
        }
        bot.name = nextName;
    }

    private _shuffle<T>(items: readonly T[]): T[] {
        const out = items.slice();
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(this._rng.next() * (i + 1));
            const tmp = out[i];
            out[i] = out[j];
            out[j] = tmp;
        }
        return out;
    }

    private _createContestant(
        id: number,
        name: string,
        theme: FruitTheme,
        isBot: boolean,
        teamId: number
    ): ContestantState {
        const territoryOwnerId = teamId > 0 ? teamId : id;
        const territoryTheme =
            teamId === 1 ? TEAM_RED_THEME : teamId === 2 ? TEAM_BLUE_THEME : theme;
        return {
            id,
            teamId,
            territoryOwnerId,
            name,
            theme,
            territoryTheme,
            visualVersion: 1,
            isBot,
            alive: false,
            x: 0,
            z: 0,
            prevX: 0,
            prevZ: 0,
            prevGx: this.grid.centerCell,
            prevGz: this.grid.centerCell,
            angle: -Math.PI * 0.5,
            prevAngle: -Math.PI * 0.5,
            targetAngle: -Math.PI * 0.5,
            angularVelocity: 0,
            outside: false,
            trailPoints: [],
            trailCells: [],
            territoryCells: 0,
            territoryPercent: 0,
            peakPercent: 0,
            kills: 0,
            respawnTimer: 0,
            homeX: 0,
            homeZ: 0,
            wallBoosting: false,
            speedMultiplier: 1.0,
            storedOrb: null,
            speedOrbTimer: 0,
            shieldTimer: 0,
            shieldGraceTimer: 0,
            freezeTimer: 0,
            orbsUsed: 0,
            botMemory: isBot ? createBotMemory(this._rng) : null,
        };
    }

    private _syncAllCounts(): void {
        let best: ContestantState | null = null;
        for (let i = 0; i < this.contestants.length; i++) {
            const c = this.contestants[i];
            c.territoryCells = this.grid.getOwnerCellCount(c.territoryOwnerId);
            c.territoryPercent = this.grid.getAreaPercent(c.territoryOwnerId);
            if (c.territoryPercent > c.peakPercent) {
                c.peakPercent = c.territoryPercent;
            }
            if (c.alive && (!best || c.territoryCells > best.territoryCells)) {
                best = c;
            }
        }
        this._cachedLeaderId = best ? best.id : null;
        this.stateVersion++;
    }

    private _findById(id: number): ContestantState | null {
        for (let i = 0; i < this.contestants.length; i++) {
            if (this.contestants[i].id === id) return this.contestants[i];
        }
        return null;
    }
}
