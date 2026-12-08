export type ArenaShapeId = 'circle' | 'starfruit' | 'crescent' | 'twin_lagoon';

export interface ArenaShapeMeta {
    readonly id: ArenaShapeId;
    readonly name: string;
    readonly subtitle: string;
    readonly accentHex: string;
    /** Normalized star-center inside shape used for smooth radial contour extraction */
    readonly starCenterX: number;
    readonly starCenterZ: number;
}

export const ARENA_SHAPES: readonly ArenaShapeMeta[] = [
    {
        id: 'circle',
        name: 'Tropical Disk',
        subtitle: 'Classic juicy round island',
        accentHex: '#38BDF8',
        starCenterX: 0,
        starCenterZ: 0,
    },
    {
        id: 'starfruit',
        name: 'Starfruit Atoll',
        subtitle: '5-point star island with fast corners',
        accentHex: '#F59E0B',
        starCenterX: 0,
        starCenterZ: 0,
    },
    {
        id: 'crescent',
        name: 'Citrus Crescent',
        subtitle: 'Curved bay made for wall surfing',
        accentHex: '#22C55E',
        starCenterX: -0.22,
        starCenterZ: 0,
    },
    {
        id: 'twin_lagoon',
        name: 'Twin Lagoon',
        subtitle: 'Dual islands linked by a narrow bridge',
        accentHex: '#A855F7',
        starCenterX: 0,
        starCenterZ: 0,
    },
];

export function getArenaShapeMeta(id: ArenaShapeId): ArenaShapeMeta {
    for (let i = 0; i < ARENA_SHAPES.length; i++) {
        if (ARENA_SHAPES[i].id === id) return ARENA_SHAPES[i];
    }
    return ARENA_SHAPES[0];
}

/**
 * Evaluates whether a normalized point (nx, nz) in [-1, 1] (where 1 = ARENA_RADIUS_CELLS)
 * lies inside the playable landmass of the specified island shape.
 * Guaranteed single connected landmass containing (0, 0) for every shape.
 */
export function isInsideArenaShape(shape: ArenaShapeId, nx: number, nz: number): boolean {
    if (shape === 'circle') {
        return nx * nx + nz * nz <= 1.0;
    }

    if (shape === 'starfruit') {
        const r = Math.hypot(nx, nz);
        const ang = Math.atan2(nz, nx);
        const limit = 0.80 + 0.17 * Math.cos(5 * ang - Math.PI * 0.5);
        return r <= limit;
    }

    if (shape === 'crescent') {
        const outerSq = nx * nx + nz * nz;
        if (outerSq > 0.96 * 0.96) return false;
        // East lagoon bay carving smoothly through the eastern rim (0.62 + 0.48 > 0.96)
        const bx = nx - 0.62;
        const bz = nz;
        return bx * bx + bz * bz >= 0.48 * 0.48;
    }

    if (shape === 'twin_lagoon') {
        const lx = nx + 0.42;
        const rx = nx - 0.42;
        const zSq = nz * nz;
        if (lx * lx + zSq <= 0.56 * 0.56) return true;
        if (rx * rx + zSq <= 0.56 * 0.56) return true;
        // Wide central bridge linking West and East islands
        return Math.abs(nx) <= 0.44 && Math.abs(nz) <= 0.30;
    }

    return nx * nx + nz * nz <= 1.0;
}

/**
 * Samples a smooth, watertight clockwise XZ perimeter loop around any ArenaShapeId
 * via binary-search radial raycasting from the shape's interior star-center.
 * Used identically by ArenaEnvironment (pedestal/rim) and TerritoryRenderer (floor mesh).
 */
export function sampleArenaBoundaryPoints(
    shape: ArenaShapeId,
    radiusWorld: number,
    segments: number = 96
): { x: number; z: number }[] {
    const meta = getArenaShapeMeta(shape);
    const cx = meta.starCenterX;
    const cz = meta.starCenterZ;
    const pts: { x: number; z: number }[] = [];

    for (let i = 0; i < segments; i++) {
        const theta = (i / segments) * Math.PI * 2;
        const dirX = Math.cos(theta);
        const dirZ = Math.sin(theta);

        let lo = 0.0;
        let hi = 1.45;
        for (let iter = 0; iter < 16; iter++) {
            const mid = (lo + hi) * 0.5;
            if (isInsideArenaShape(shape, cx + dirX * mid, cz + dirZ * mid)) {
                lo = mid;
            } else {
                hi = mid;
            }
        }

        const nx = cx + dirX * lo;
        const nz = cz + dirZ * lo;
        pts.push({
            x: nx * radiusWorld,
            z: nz * radiusWorld,
        });
    }

    return pts;
}
