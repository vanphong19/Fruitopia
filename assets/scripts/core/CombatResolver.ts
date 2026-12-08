import { IGameConfig } from '../config/GameConfig';
import { normalizeAngle } from './MathUtils';
import { TerritoryGrid } from './TerritoryGrid';

export interface CombatActorView {
    readonly id: number;
    readonly name: string;
    readonly alive: boolean;
    readonly outside: boolean;
    readonly x: number;
    readonly z: number;
    readonly angle: number;
    readonly territoryCells: number;
    readonly trailCells: readonly number[];
    readonly teamId?: number;
    readonly shieldTimer?: number;
}

export interface BoundaryOutcome {
    readonly eliminated: boolean;
    readonly clampedX: number;
    readonly clampedZ: number;
    readonly deflectedAngle: number;
    readonly hitWall: boolean;
}

export interface HeadOnOutcome {
    readonly loserId: number;
    readonly winnerId: number;
    readonly reason: string;
}

/**
 * Pure combat & boundary collision rules for Fruitopia 2.0.
 * Supports circular & arbitrary shaped island coastlines, Team friendly-fire protection, and Shield Orbs.
 */
export class CombatResolver {
    /**
     * Resolves arena boundary interaction across both circular arenas and shaped islands.
     * When LETHAL_BOUNDARY=false, smoothly clamps inside the coastline and slides tangentially
     * (pairing naturally with Wall-Edge Speed Boost / Wall Surfing!).
     */
    public static resolveBoundary(
        x: number,
        z: number,
        angle: number,
        config: IGameConfig,
        grid?: TerritoryGrid,
        prevX?: number,
        prevZ?: number
    ): BoundaryOutcome {
        // Fast analytical path for circular arenas
        if (!grid || config.ARENA_SHAPE === 'circle') {
            const maxR = config.ARENA_RADIUS_WORLD - config.CHARACTER_RADIUS * 0.55;
            const dist = Math.hypot(x, z);
            if (dist <= maxR) {
                return { eliminated: false, clampedX: x, clampedZ: z, deflectedAngle: angle, hitWall: false };
            }

            if (config.LETHAL_BOUNDARY) {
                return { eliminated: true, clampedX: x, clampedZ: z, deflectedAngle: angle, hitWall: true };
            }

            const inv = dist > 1e-6 ? 1 / dist : 1;
            const nx = x * inv;
            const nz = z * inv;
            const clampedX = nx * maxR;
            const clampedZ = nz * maxR;

            const vx = Math.cos(angle);
            const vz = Math.sin(angle);
            const outwardDot = vx * nx + vz * nz;
            if (outwardDot > 0) {
                let tx = vx - nx * outwardDot * 1.12;
                let tz = vz - nz * outwardDot * 1.12;
                if (tx * tx + tz * tz < 0.01) {
                    tx = -nz - nx * 0.25;
                    tz = nx - nz * 0.25;
                }
                const deflectedAngle = normalizeAngle(Math.atan2(tz, tx));
                return { eliminated: false, clampedX, clampedZ, deflectedAngle, hitWall: true };
            }

            return { eliminated: false, clampedX, clampedZ, deflectedAngle: angle, hitWall: true };
        }

        // General shaped-island path using precomputed `wallDistGrid`
        const coord = grid.worldToGrid(x, z);
        const wallDist = grid.getWallDistanceCells(coord.gx, coord.gz);
        if (wallDist >= 2) {
            return { eliminated: false, clampedX: x, clampedZ: z, deflectedAngle: angle, hitWall: false };
        }

        if (config.LETHAL_BOUNDARY && wallDist === 0) {
            return { eliminated: true, clampedX: x, clampedZ: z, deflectedAngle: angle, hitWall: true };
        }

        const baseX = wallDist === 0 && prevX !== undefined ? prevX : x;
        const baseZ = wallDist === 0 && prevZ !== undefined ? prevZ : z;
        const bCoord = grid.worldToGrid(baseX, baseZ);
        const inward = grid.getInwardDirection(bCoord.gx, bCoord.gz);
        // Outward normal is opposite of inward gradient
        const outNx = -inward.nx;
        const outNz = -inward.nz;

        const pushStep = config.CELL_WORLD_SIZE * (wallDist === 0 ? 1.1 : 0.45);
        const clampedX = baseX + inward.nx * pushStep;
        const clampedZ = baseZ + inward.nz * pushStep;

        const vx = Math.cos(angle);
        const vz = Math.sin(angle);
        const outwardDot = vx * outNx + vz * outNz;
        if (outwardDot > 0) {
            let tx = vx - outNx * outwardDot * 1.12;
            let tz = vz - outNz * outwardDot * 1.12;
            if (tx * tx + tz * tz < 0.01) {
                tx = -outNz + inward.nx * 0.25;
                tz = outNx + inward.nz * 0.25;
            }
            const deflectedAngle = normalizeAngle(Math.atan2(tz, tx));
            return { eliminated: false, clampedX, clampedZ, deflectedAngle, hitWall: true };
        }

        return { eliminated: false, clampedX, clampedZ, deflectedAngle: angle, hitWall: true };
    }

    public static isSelfTrailHit(
        cellIdx: number,
        trailOwnerAtCell: number,
        actorId: number,
        trailCells: readonly number[],
        graceCells: number
    ): boolean {
        if (trailOwnerAtCell !== actorId) return false;
        if (trailCells.length <= graceCells) return false;
        const safeStart = trailCells.length - graceCells;
        for (let i = safeStart; i < trailCells.length; i++) {
            if (trailCells[i] === cellIdx) {
                return false;
            }
        }
        return true;
    }

    /**
     * Evaluates head-on body overlap between two living characters.
     * Teammates never eliminate each other; active Shield Orb overrides territory tiebreakers.
     */
    public static resolveHeadOn(
        a: CombatActorView,
        b: CombatActorView,
        config: IGameConfig
    ): HeadOnOutcome | null {
        if (!a.alive || !b.alive) return null;
        if (a.teamId && b.teamId && a.teamId === b.teamId) return null;

        const hitDist = config.CHARACTER_RADIUS * 1.6;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        if (dx * dx + dz * dz >= hitDist * hitDist) {
            return null;
        }

        if (!a.outside && !b.outside) {
            return null;
        }

        const aShield = (a.shieldTimer ?? 0) > 0;
        const bShield = (b.shieldTimer ?? 0) > 0;
        if (aShield && !bShield) {
            return { loserId: b.id, winnerId: a.id, reason: `Smashed by ${a.name}'s Shield!` };
        }
        if (bShield && !aShield) {
            return { loserId: a.id, winnerId: b.id, reason: `Smashed by ${b.name}'s Shield!` };
        }

        if (!a.outside && b.outside) {
            return { loserId: b.id, winnerId: a.id, reason: `Collided with ${a.name} on their turf!` };
        }
        if (a.outside && !b.outside) {
            return { loserId: a.id, winnerId: b.id, reason: `Collided with ${b.name} on their turf!` };
        }
        if (a.territoryCells >= b.territoryCells) {
            return { loserId: b.id, winnerId: a.id, reason: `Head-on clash with ${a.name}!` };
        }
        return { loserId: a.id, winnerId: b.id, reason: `Head-on clash with ${b.name}!` };
    }
}
