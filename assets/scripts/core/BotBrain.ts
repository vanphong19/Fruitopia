import { IGameConfig } from '../config/GameConfig';
import { normalizeAngle, RandomSource } from './MathUtils';
import { TerritoryGrid } from './TerritoryGrid';

export type BotAIState = 'EXPAND' | 'RETURN' | 'HUNT';

export interface BotContestantView {
    readonly id: number;
    readonly teamId: number;
    readonly territoryOwnerId: number;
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

export interface BotOrbView {
    readonly active: boolean;
    readonly x: number;
    readonly z: number;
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
 * Computes smooth targetAngle for an AI fruit bot across all modes & island shapes:
 * - Coastline-aware turning via `wallDistGrid` (works on Starfruit, Crescent, Twin Lagoon, Circle)
 * - Team-aware (never hunts teammates in Teams mode)
 * - Opportunistic power-up orb collection & cached return-home pathing
 */
export class BotBrain {
    public static computeTargetAngle(
        bot: BotContestantView,
        mem: BotMemory,
        allContestants: readonly BotContestantView[],
        grid: TerritoryGrid,
        config: IGameConfig,
        dt: number,
        rng: RandomSource,
        orbs?: readonly BotOrbView[]
    ): number {
        mem.decisionTimer -= dt;
        if (mem.returnSearchTimer > 0) {
            mem.returnSearchTimer -= dt;
        }

        const coord = grid.worldToGrid(bot.x, bot.z);

        // 1. High-priority coastline / wall avoidance (works on ALL island shapes!)
        const wallDist = grid.getWallDistanceCells(coord.gx, coord.gz);
        if (wallDist <= 5) {
            const inward = grid.getInwardDirection(coord.gx, coord.gz);
            const inwardAngle = Math.atan2(inward.nz, inward.nx);
            // Bias slightly tangential so bots occasionally surf along the wall boost strip cleanly
            return normalizeAngle(inwardAngle + mem.turnDir * 0.55);
        }

        // 2. Danger check: is a hostile opponent close while bot has an exposed trail?
        let threatNearby = false;
        if (bot.outside && bot.trailCells.length > 5) {
            const dangerRadiusSq = (config.CELL_WORLD_SIZE * 16) ** 2;
            for (let i = 0; i < allContestants.length; i++) {
                const other = allContestants[i];
                if (!other.alive || other.id === bot.id) continue;
                if (bot.teamId > 0 && other.teamId === bot.teamId) continue;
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

        // 4. Opportunistic HUNT on hostile exposed trail
        let huntTarget: { x: number; z: number } | null = null;
        if (bot.trailCells.length < 14) {
            let bestDistSq = (config.CELL_WORLD_SIZE * 16) ** 2;
            for (let i = 0; i < allContestants.length; i++) {
                const other = allContestants[i];
                if (!other.alive || other.id === bot.id || !other.outside || other.trailPoints.length < 3) {
                    continue;
                }
                if (bot.teamId > 0 && other.teamId === bot.teamId) continue;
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

        // 4b. Opportunistic nearby Power-Up Orb grab when safe
        let orbTarget: BotOrbView | null = null;
        if (!huntTarget && mem.state !== 'RETURN' && orbs && orbs.length > 0 && bot.trailCells.length < 12) {
            let bestOrbSq = (config.CELL_WORLD_SIZE * 15) ** 2;
            for (let i = 0; i < orbs.length; i++) {
                const o = orbs[i];
                if (!o.active) continue;
                const dx = o.x - bot.x;
                const dz = o.z - bot.z;
                const d2 = dx * dx + dz * dz;
                if (d2 < bestOrbSq) {
                    bestOrbSq = d2;
                    orbTarget = o;
                }
            }
        }

        let targetAngle = bot.angle;

        if (huntTarget) {
            mem.state = 'HUNT';
            mem.hasReturnTarget = false;
            targetAngle = Math.atan2(huntTarget.z - bot.z, huntTarget.x - bot.x);
        } else if (orbTarget) {
            targetAngle = Math.atan2(orbTarget.z - bot.z, orbTarget.x - bot.x);
        } else if (mem.state === 'RETURN') {
            if (!mem.hasReturnTarget || mem.returnSearchTimer <= 0) {
                const nearest = grid.findNearestOwnedCell(bot.territoryOwnerId, coord.gx, coord.gz, 40);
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
            if (bot.outside) {
                targetAngle = normalizeAngle(
                    bot.angle + mem.turnDir * mem.arcRate * 1.35 * Math.max(dt, 0.016) * 3.2
                );
            } else if (mem.decisionTimer <= 0) {
                targetAngle = normalizeAngle(bot.angle + (rng.next() - 0.5) * 1.3);
                mem.decisionTimer = 0.6 + rng.next() * 0.8;
            }
        }

        // 5. Lookahead self-trail avoidance (always active when lethal; during EXPAND only when non-lethal)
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
