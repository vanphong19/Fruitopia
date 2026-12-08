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
import { DefaultRandom, moveTowardAngle, normalizeAngle, RandomSource } from './MathUtils';
import { CELL_OUTSIDE, TerritoryGrid } from './TerritoryGrid';

export type MatchPhase = 'MENU_ATTRACT' | 'PLAYING' | 'GAME_OVER' | 'VICTORY';

export interface Vec2XZ {
    x: number;
    z: number;
}

export interface ContestantState {
    readonly id: number;
    name: string;
    theme: FruitTheme;
    visualVersion: number;
    readonly isBot: boolean;
    alive: boolean;
    x: number;
    z: number;
    prevGx: number;
    prevGz: number;
    angle: number;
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
    botMemory: BotMemory | null;
}

export interface LeaderboardEntry {
    readonly id: number;
    readonly name: string;
    readonly isPlayer: boolean;
    readonly percent: number;
    readonly hexCss: string;
}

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
      }
    | { type: 'GAME_OVER'; reason: string; peakPercent: number; kills: number; survivedSec: number }
    | { type: 'VICTORY'; reason: string; peakPercent: number; kills: number; survivedSec: number };

/**
 * Authoritative pure-TypeScript simulation for Fruit.io.
 * Completely independent of Cocos Creator APIs for deterministic unit testing and clean architecture.
 */
export class GameSimulation {
    public readonly config: IGameConfig;
    public readonly grid: TerritoryGrid;
    public phase: MatchPhase = 'MENU_ATTRACT';
    public contestants: ContestantState[] = [];
    public player: ContestantState | null = null;
    public elapsedPlaySec: number = 0;
    public endReason: string = '';
    public stateVersion: number = 0;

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

    constructor(config: IGameConfig = GameConfig, rng: RandomSource = new DefaultRandom()) {
        this.config = config;
        this._rng = rng;
        this.grid = new TerritoryGrid(config);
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

    public startMatch(selectedFruitId: string = RANDOM_FRUIT_ID, playerName: string = 'You'): void {
        this.phase = 'PLAYING';
        this.elapsedPlaySec = 0;
        this.endReason = '';
        this._setupMatch(true, selectedFruitId, playerName);
    }

    public setPlayerTargetAngle(targetAngle: number): void {
        if (this.player && this.player.alive && this.phase === 'PLAYING') {
            this.player.targetAngle = normalizeAngle(targetAngle);
        }
    }

    public consumeEvents(): SimEvent[] {
        if (this._pendingEvents.length === 0) return [];
        const copy = this._pendingEvents.slice();
        this._pendingEvents.length = 0;
        return copy;
    }

    public getLeaderboard(limit: number = 5): readonly LeaderboardEntry[] {
        if (this._cachedLeaderboardVersion === this.stateVersion && this._cachedLeaderboardLimit === limit) {
            return this._cachedLeaderboard;
        }
        const active = this._leaderboardScratch;
        active.length = 0;
        for (let i = 0; i < this.contestants.length; i++) {
            const c = this.contestants[i];
            if (c.alive) active.push(c);
        }
        active.sort((a, b) => b.territoryCells - a.territoryCells || a.id - b.id);
        const count = Math.min(limit, active.length);
        const out: LeaderboardEntry[] = [];
        for (let i = 0; i < count; i++) {
            const c = active[i];
            out.push({
                id: c.id,
                name: c.name,
                isPlayer: !c.isBot,
                percent: c.territoryPercent,
                hexCss: c.theme.hexCss,
            });
        }
        this._cachedLeaderboard = out;
        this._cachedLeaderboardVersion = this.stateVersion;
        this._cachedLeaderboardLimit = limit;
        return out;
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

        // 1. Update contestants movement, trails, captures, and trail combat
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

            if (c.isBot && c.botMemory) {
                c.targetAngle = BotBrain.computeTargetAngle(
                    c,
                    c.botMemory,
                    this.contestants,
                    this.grid,
                    this.config,
                    dt,
                    this._rng
                );
            }

            // Smooth capped angular steering
            const turnStep = this.config.TURN_RATE_RAD * dt;
            const turned = moveTowardAngle(c.angle, c.targetAngle, turnStep);
            c.angle = turned.angle;
            c.angularVelocity = dt > 1e-5 ? turned.delta / dt : 0;

            // Advance position
            c.x += Math.cos(c.angle) * this.config.MOVE_SPEED * dt;
            c.z += Math.sin(c.angle) * this.config.MOVE_SPEED * dt;

            // Circular arena boundary resolution
            const bound = CombatResolver.resolveBoundary(c.x, c.z, c.angle, this.config);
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
                // Edge safety clamp inside playable circle
                const backAngle = Math.atan2(-c.z, -c.x);
                c.x += Math.cos(backAngle) * this.config.CELL_WORLD_SIZE;
                c.z += Math.sin(backAngle) * this.config.CELL_WORLD_SIZE;
                continue;
            }

            // Step through every 4-connected cell traversed since last tick (prevents diagonal trail leaks)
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

                // Trail-cutting: stepping on an opponent's active trail slices & eliminates the opponent!
                if (cellTrail !== 0 && cellTrail !== c.id) {
                    const victim = this._findById(cellTrail);
                    if (victim && victim.alive) {
                        this.eliminateContestant(victim, c, `Your trail was sliced by ${c.name}!`);
                    }
                }

                // Self-trail check (disabled when LETHAL_SELF_TRAIL=false so crossing your own tail is safe)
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

                if (cellOwner === c.id) {
                    if (c.outside) {
                        this._completeCapture(c);
                    }
                    c.homeX = c.x;
                    c.homeZ = c.z;
                } else {
                    if (!c.outside) {
                        // Anchor trail cleanly at boundary exit point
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

        if (forcedCoord) {
            spawnGx = forcedCoord.gx;
            spawnGz = forcedCoord.gz;
        } else {
            const safeDistSq = (this.config.CELL_WORLD_SIZE * 24) ** 2;
            const maxSpawnR = this.config.ARENA_RADIUS_CELLS - this.config.START_BASE_RADIUS_CELLS - 5;

            for (let attempt = 0; attempt < 80; attempt++) {
                const r = (0.15 + this._rng.next() * 0.72) * maxSpawnR;
                const theta = this._rng.next() * Math.PI * 2;
                const gx = Math.floor(this.grid.centerCell + Math.cos(theta) * r);
                const gz = Math.floor(this.grid.centerCell + Math.sin(theta) * r);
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
                    for (let dz = -checkR; dz <= checkR && safe; dz += 2) {
                        for (let dx = -checkR; dx <= checkR; dx += 2) {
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
        c.homeX = world.wx;
        c.homeZ = world.wz;
        c.prevGx = spawnGx;
        c.prevGz = spawnGz;
        // Face smoothly toward arena center with small variety so player starts comfortably oriented
        const toCenter = Math.atan2(-c.z, -c.x);
        c.angle = c.isBot ? normalizeAngle(toCenter + (this._rng.next() - 0.5) * 1.4) : -Math.PI * 0.5;
        c.targetAngle = c.angle;
        c.angularVelocity = 0;
        c.alive = true;
        c.outside = false;
        c.trailPoints.length = 0;
        c.trailCells.length = 0;
        c.kills = c.isBot ? 0 : c.kills;
        if (c.isBot) {
            c.botMemory = createBotMemory(this._rng);
        }

        this.grid.stampCircle(spawnGx, spawnGz, this.config.START_BASE_RADIUS_CELLS, c.id);
        this._syncAllCounts();

        this._pendingEvents.push({
            type: 'SPAWN',
            contestantId: c.id,
            x: c.x,
            z: c.z,
            theme: c.theme,
        });
    }

    public eliminateContestant(victim: ContestantState, killer: ContestantState | null, reason: string): void {
        if (!victim.alive) return;

        victim.alive = false;
        victim.outside = false;
        victim.trailPoints.length = 0;
        victim.trailCells.length = 0;
        victim.respawnTimer = this.config.BOT_RESPAWN_DELAY;

        this.grid.clearOwner(victim.id);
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
            victimTheme: victim.theme,
        });

        if (!victim.isBot && this.phase === 'PLAYING') {
            this.phase = 'GAME_OVER';
            this.endReason = reason;
            this._pendingEvents.push({
                type: 'GAME_OVER',
                reason,
                peakPercent: victim.peakPercent,
                kills: victim.kills,
                survivedSec: this.elapsedPlaySec,
            });
        }
    }

    private _completeCapture(c: ContestantState): void {
        const result = this.grid.captureLoop(c.id);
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
                theme: c.theme,
            });
        }

        // Check if any living opponent lost 100% of their territory
        for (let i = 0; i < result.stolenFromIds.length; i++) {
            const victimId = result.stolenFromIds[i];
            const victim = this._findById(victimId);
            if (victim && victim.alive && victim.territoryCells === 0) {
                this.eliminateContestant(victim, c, `All territory swallowed by ${c.name}!`);
            }
        }

        // Check Victory condition for player
        if (!c.isBot && this.phase === 'PLAYING' && c.territoryPercent >= this.config.VICTORY_PERCENT) {
            this.phase = 'VICTORY';
            this.endReason = `You conquered ${c.territoryPercent.toFixed(1)}% of the fruit arena!`;
            this._pendingEvents.push({
                type: 'VICTORY',
                reason: this.endReason,
                peakPercent: c.peakPercent,
                kills: c.kills,
                survivedSec: this.elapsedPlaySec,
            });
        }
    }

    private _setupMatch(includePlayer: boolean, selectedFruitId: string, playerName: string): void {
        this.grid.reset();
        this.contestants = [];
        this._pendingEvents.length = 0;
        this._cachedLeaderId = null;
        this.stateVersion++;

        const pool = this._availableThemes.length > 0 ? this._availableThemes : FRUIT_THEMES;
        let nextId = 1;
        let excludedPlayerThemeId: string | null = null;

        if (includePlayer) {
            const playerTheme = this._resolvePlayerTheme(selectedFruitId);
            excludedPlayerThemeId = playerTheme.id;
            const player = this._createContestant(nextId++, playerName || 'You', playerTheme, false);
            this.player = player;
            this.contestants.push(player);
        } else {
            this.player = null;
        }

        // Shuffle distinct bot themes (always excluding player's active theme when other models exist)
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
            const bot = this._createContestant(nextId++, botName, theme, true);
            this.contestants.push(bot);
        }

        // Spawn player centered comfortably near center-south, and bots evenly ringed around the arena
        if (this.player) {
            this.spawnContestant(this.player, {
                gx: this.grid.centerCell,
                gz: this.grid.centerCell,
            });
        }

        const bots = this.contestants.filter((c) => c.isBot);
        for (let i = 0; i < bots.length; i++) {
            const theta = (i / Math.max(1, bots.length)) * Math.PI * 2 + 0.35;
            const ringFactor = bots.length >= 6 ? (i % 2 === 0 ? 0.42 : 0.72) : 0.58;
            const ringR = this.config.ARENA_RADIUS_CELLS * ringFactor;
            const gx = Math.floor(this.grid.centerCell + Math.cos(theta) * ringR);
            const gz = Math.floor(this.grid.centerCell + Math.sin(theta) * ringR);
            this.spawnContestant(bots[i], { gx, gz });
        }
    }

    private _resolvePlayerTheme(selectedFruitId: string): FruitTheme {
        const pool = this._availableThemes.length > 0 ? this._availableThemes : FRUIT_THEMES;
        if (!selectedFruitId || selectedFruitId === RANDOM_FRUIT_ID) {
            let candidates = pool;
            if (pool.length > 1 && this._lastRandomPlayerFruitId) {
                const withoutLast = pool.filter((t) => t.id !== this._lastRandomPlayerFruitId);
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

    private _createContestant(id: number, name: string, theme: FruitTheme, isBot: boolean): ContestantState {
        return {
            id,
            name,
            theme,
            visualVersion: 1,
            isBot,
            alive: false,
            x: 0,
            z: 0,
            prevGx: this.grid.centerCell,
            prevGz: this.grid.centerCell,
            angle: -Math.PI * 0.5,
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
            botMemory: isBot ? createBotMemory(this._rng) : null,
        };
    }

    private _syncAllCounts(): void {
        let best: ContestantState | null = null;
        for (let i = 0; i < this.contestants.length; i++) {
            const c = this.contestants[i];
            c.territoryCells = this.grid.getOwnerCellCount(c.id);
            c.territoryPercent = this.grid.getAreaPercent(c.id);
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
