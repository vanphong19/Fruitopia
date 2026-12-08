import { IGameConfig } from '../config/GameConfig';
import { normalizeAngle, RandomSource } from './MathUtils';
import { TerritoryGrid } from './TerritoryGrid';

export type BotAIState = 'EXPAND' | 'RETURN' | 'HUNT';

export interface BotContestantView {
    readonly id: number;
    readonly alive: boolean;
    readonly outside: boolean;
    readonly x: number;
    readonly z: number;
    readonly angle: number;
    readonly homeX: number;
    readonly homeZ: number;
    readonly trailCells: readonly number[];
    readonly trailPoints: readonly { x: number; z: number }[];
}

export interface BotMemory {
    state: BotAIState;
    turnDir: number;
    decisionTimer: number;
    maxTrailBudget: number;
    arcRate: number;
    returnTargetX: number;
    returnTargetZ: number;
    returnSearchTimer: number;
    hasReturnTarget: boolean;
}

export function createBotMemory(rng: RandomSource): BotMemory {
    return {
        state: 'EXPAND',
        turnDir: rng.next() < 0.5 ? 1 : -1,
        decisionTimer: 0.6 + rng.next() * 0.9,
        maxTrailBudget: 18 + Math.floor(rng.next() * 24),
        arcRate: 0.75 + rng.next() * 0.55,
        returnTargetX: 0,
        returnTargetZ: 0,
        returnSearchTimer: 0,
        hasReturnTarget: false,
    };
}

/**
 * Computes smooth targetAngle for an AI fruit bot using the exact same angular turning rules as the player.
 */
export class BotBrain {
    public static computeTargetAngle(
        bot: BotContestantView,
        mem: BotMemory,
        allContestants: readonly BotContestantView[],
        grid: TerritoryGrid,
        config: IGameConfig,
        dt: number,
        rng: RandomSource
    ): number {
        mem.decisionTimer -= dt;
        if (mem.returnSearchTimer > 0) {
            mem.returnSearchTimer -= dt;
        }

        // 1. High-priority circular arena boundary avoidance
        const distCenter = Math.hypot(bot.x, bot.z);
        const safeMargin = config.ARENA_RADIUS_WORLD - config.CELL_WORLD_SIZE * 10;
        if (distCenter > safeMargin) {
            const inward = Math.atan2(-bot.z, -bot.x);
            return normalizeAngle(inward + mem.turnDir * 0.25);
        }

        // 2. Danger check: is an opponent close while bot has an exposed trail?
        let threatNearby = false;
        if (bot.outside && bot.trailCells.length > 5) {
            const dangerRadiusSq = (config.CELL_WORLD_SIZE * 16) ** 2;
            for (let i = 0; i < allContestants.length; i++) {
                const other = allContestants[i];
                if (!other.alive || other.id === bot.id) continue;
                const dx = other.x - bot.x;
                const dz = other.z - bot.z;
                if (dx * dx + dz * dz < dangerRadiusSq) {
                    threatNearby = true;
                    break;
                }
            }
        }

        // 3. State transition: EXPAND vs RETURN
        if (bot.outside && (bot.trailCells.length >= mem.maxTrailBudget || threatNearby)) {
            mem.state = 'RETURN';
        } else if (!bot.outside) {
            mem.state = 'EXPAND';
            mem.hasReturnTarget = false;
            if (mem.decisionTimer <= 0) {
                mem.turnDir = rng.next() < 0.5 ? 1 : -1;
                mem.maxTrailBudget = 16 + Math.floor(rng.next() * 26);
                mem.arcRate = 0.7 + rng.next() * 0.65;
                mem.decisionTimer = 0.9 + rng.next() * 1.1;
            }
        }

        // 4. Opportunistic HUNT when an opponent has a nearby exposed trail & bot's own trail is short
        let huntTarget: { x: number; z: number } | null = null;
        if (bot.trailCells.length < 14) {
            let bestDistSq = (config.CELL_WORLD_SIZE * 16) ** 2;
            for (let i = 0; i < allContestants.length; i++) {
                const other = allContestants[i];
                if (!other.alive || other.id === bot.id || !other.outside || other.trailPoints.length < 3) {
                    continue;
                }
                const mid = other.trailPoints[(other.trailPoints.length * 0.5) | 0];
                const dx = mid.x - bot.x;
                const dz = mid.z - bot.z;
                const d2 = dx * dx + dz * dz;
                if (d2 < bestDistSq) {
                    bestDistSq = d2;
                    huntTarget = mid;
                }
            }
        }

        let targetAngle = bot.angle;

        if (huntTarget) {
            mem.state = 'HUNT';
            mem.hasReturnTarget = false;
            targetAngle = Math.atan2(huntTarget.z - bot.z, huntTarget.x - bot.x);
        } else if (mem.state === 'RETURN') {
            if (!mem.hasReturnTarget || mem.returnSearchTimer <= 0) {
                const coord = grid.worldToGrid(bot.x, bot.z);
                const nearest = grid.findNearestOwnedCell(bot.id, coord.gx, coord.gz, 36);
                if (nearest) {
                    const w = grid.gridToWorld(nearest.gx, nearest.gz);
                    mem.returnTargetX = w.wx;
                    mem.returnTargetZ = w.wz;
                } else {
                    mem.returnTargetX = bot.homeX;
                    mem.returnTargetZ = bot.homeZ;
                }
                mem.hasReturnTarget = true;
                mem.returnSearchTimer = 0.22;
            }
            targetAngle = Math.atan2(mem.returnTargetZ - bot.z, mem.returnTargetX - bot.x);
        } else {
            // EXPAND: smooth looping arc outside base, gentle directional wandering inside base
            if (bot.outside) {
                targetAngle = normalizeAngle(bot.angle + mem.turnDir * mem.arcRate * 1.35 * Math.max(dt, 0.016) * 3.2);
            } else if (mem.decisionTimer <= 0) {
                targetAngle = normalizeAngle(bot.angle + (rng.next() - 0.5) * 1.3);
                mem.decisionTimer = 0.6 + rng.next() * 0.8;
            }
        }

        // 5. Lookahead self-trail avoidance (always active when lethal; during EXPAND only when non-lethal so RETURN takes shortest path home)
        if (config.LETHAL_SELF_TRAIL || mem.state !== 'RETURN') {
            const lookDist = config.CELL_WORLD_SIZE * 3.5;
            const lx = bot.x + Math.cos(targetAngle) * lookDist;
            const lz = bot.z + Math.sin(targetAngle) * lookDist;
            const lCoord = grid.worldToGrid(lx, lz);
            if (grid.getTrailAt(lCoord.gx, lCoord.gz) === bot.id) {
                targetAngle = normalizeAngle(targetAngle + mem.turnDir * 1.35);
            }
        }

        return normalizeAngle(targetAngle);
    }
}
