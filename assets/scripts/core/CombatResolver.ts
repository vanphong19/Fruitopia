import { IGameConfig } from '../config/GameConfig';
import { normalizeAngle } from './MathUtils';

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
}

export interface BoundaryOutcome {
    readonly eliminated: boolean;
    readonly clampedX: number;
    readonly clampedZ: number;
    readonly deflectedAngle: number;
}

export interface HeadOnOutcome {
    readonly loserId: number;
    readonly winnerId: number;
    readonly reason: string;
}

/**
 * Pure combat & boundary collision rules for Fruit.io.
 */
export class CombatResolver {
    /**
     * Resolves circular arena boundary interaction.
     * When lethalBoundary=false, smoothly clamps inside the rim and deflects tangentially along the wall.
     */
    public static resolveBoundary(
        x: number,
        z: number,
        angle: number,
        config: IGameConfig
    ): BoundaryOutcome {
        const maxR = config.ARENA_RADIUS_WORLD - config.CHARACTER_RADIUS * 0.55;
        const dist = Math.hypot(x, z);
        if (dist <= maxR) {
            return { eliminated: false, clampedX: x, clampedZ: z, deflectedAngle: angle };
        }

        if (config.LETHAL_BOUNDARY) {
            return { eliminated: true, clampedX: x, clampedZ: z, deflectedAngle: angle };
        }

        // Clamp cleanly inside boundary & gently steer tangentially so the fruit slides along the rim
        const inv = dist > 1e-6 ? 1 / dist : 1;
        const nx = x * inv;
        const nz = z * inv;
        const clampedX = nx * maxR;
        const clampedZ = nz * maxR;

        const vx = Math.cos(angle);
        const vz = Math.sin(angle);
        const outwardDot = vx * nx + vz * nz;
        if (outwardDot > 0) {
            // Project velocity onto tangent + slight inward bias so character never pins motionless
            let tx = vx - nx * outwardDot * 1.15;
            let tz = vz - nz * outwardDot * 1.15;
            if (tx * tx + tz * tz < 0.01) {
                // Nearly perpendicular hit: deflect cleanly clockwise along tangent
                tx = -nz - nx * 0.25;
                tz = nx - nz * 0.25;
            }
            const deflectedAngle = normalizeAngle(Math.atan2(tz, tx));
            return { eliminated: false, clampedX, clampedZ, deflectedAngle };
        }

        return { eliminated: false, clampedX, clampedZ, deflectedAngle: angle };
    }

    /**
     * Checks if actor stepped onto their own active trail outside the recent-cells grace window.
     */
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
     */
    public static resolveHeadOn(
        a: CombatActorView,
        b: CombatActorView,
        config: IGameConfig
    ): HeadOnOutcome | null {
        if (!a.alive || !b.alive) return null;
        const hitDist = config.CHARACTER_RADIUS * 1.6;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        if (dx * dx + dz * dz >= hitDist * hitDist) {
            return null;
        }

        // Both safely inside their own bases -> no kill
        if (!a.outside && !b.outside) {
            return null;
        }
        // Defender inside base beats outside intruder
        if (!a.outside && b.outside) {
            return { loserId: b.id, winnerId: a.id, reason: `Collided with ${a.name} on their turf!` };
        }
        if (a.outside && !b.outside) {
            return { loserId: a.id, winnerId: b.id, reason: `Collided with ${b.name} on their turf!` };
        }
        // Both outside: larger territory wins (tie broken deterministically by id)
        if (a.territoryCells >= b.territoryCells) {
            return { loserId: b.id, winnerId: a.id, reason: `Head-on clash with ${a.name}!` };
        }
        return { loserId: a.id, winnerId: b.id, reason: `Head-on clash with ${b.name}!` };
    }
}
