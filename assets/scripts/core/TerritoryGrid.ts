import { isInsideArenaShape } from '../config/ArenaShapes';
import { GameConfig, IGameConfig } from '../config/GameConfig';

export const CELL_EMPTY = 0;
export const CELL_OUTSIDE = 255;
const MAX_WALL_DIST = 32;

export interface GridCoord {
    gx: number;
    gz: number;
}

export interface GridDirtyRect {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
}

export interface CaptureResult {
    readonly trailCellsConverted: number;
    readonly interiorCellsCaptured: number;
    readonly totalGained: number;
    readonly deltaPercent: number;
    readonly centroidX: number;
    readonly centroidZ: number;
    readonly stolenFromIds: number[];
}

const MAX_DIRTY_RECTS = 4;
const DIRTY_MERGE_PAD = 12;

/**
 * Pure TypeScript 320x320 shaped-island territory & trail grid with:
 * - Zero-GC exterior BFS flood-fill inside per-owner bounding boxes
 * - Precomputed O(1) `wallDistGrid` for Wall-Edge Speed Boost & shaped-island coastal sliding
 * - Dirty-rect list tracking for partial CPU/GPU territory texture updates
 * - Team-safe `captureLoop(ownerId, trailOwnerId)` separation
 */
export class TerritoryGrid {
    public config: IGameConfig;
    public readonly size: number;
    public readonly centerCell: number;
    public readonly ownerGrid: Uint8Array;
    public readonly trailGrid: Uint8Array;
    /** Exact Manhattan cell distance (1..32) from nearest outer arena wall/coastline; 0 = outside */
    public readonly wallDistGrid: Uint8Array;
    public totalPlayableCells: number = 0;
    public dirty: boolean = true;
    public fullDirty: boolean = true;

    private readonly _bfsVisited: Uint8Array;
    private readonly _bfsQueue: Int32Array;
    private readonly _wallChamfer: Uint16Array;
    private readonly _ownerCounts: Int32Array;
    private readonly _stolenFlags: Uint8Array;
    private readonly _ownerMinX: Int16Array;
    private readonly _ownerMaxX: Int16Array;
    private readonly _ownerMinZ: Int16Array;
    private readonly _ownerMaxZ: Int16Array;
    private readonly _trailMinX: Int16Array;
    private readonly _trailMaxX: Int16Array;
    private readonly _trailMinZ: Int16Array;
    private readonly _trailMaxZ: Int16Array;
    private readonly _dirtyRects: GridDirtyRect[];
    private _dirtyRectCount: number = 0;

    constructor(config: IGameConfig = GameConfig) {
        this.config = config;
        this.size = config.GRID_SIZE;
        this.centerCell = config.GRID_SIZE / 2;
        const total = this.size * this.size;
        this.ownerGrid = new Uint8Array(total);
        this.trailGrid = new Uint8Array(total);
        this.wallDistGrid = new Uint8Array(total);
        this._bfsVisited = new Uint8Array(total);
        this._bfsQueue = new Int32Array(total);
        this._wallChamfer = new Uint16Array(total);
        this._ownerCounts = new Int32Array(256);
        this._stolenFlags = new Uint8Array(256);
        this._ownerMinX = new Int16Array(256);
        this._ownerMaxX = new Int16Array(256);
        this._ownerMinZ = new Int16Array(256);
        this._ownerMaxZ = new Int16Array(256);
        this._trailMinX = new Int16Array(256);
        this._trailMaxX = new Int16Array(256);
        this._trailMinZ = new Int16Array(256);
        this._trailMaxZ = new Int16Array(256);
        this._dirtyRects = [];
        for (let i = 0; i < MAX_DIRTY_RECTS; i++) {
            this._dirtyRects.push({ minX: 0, maxX: 0, minZ: 0, maxZ: 0 });
        }
        this.reset();
    }

    public applyConfig(config: IGameConfig): void {
        this.config = config;
        this.reset();
    }

    public get dirtyRects(): readonly GridDirtyRect[] {
        return this._dirtyRects;
    }

    public get dirtyRectCount(): number {
        return this._dirtyRectCount;
    }

    public clearDirty(): void {
        this.dirty = false;
        this.fullDirty = false;
        this._dirtyRectCount = 0;
    }

    /** Finish a conquered island atomically, including neutral cells and exposed trails. */
    public claimAll(ownerId: number): void {
        this._ownerCounts.fill(0);
        this._ownerMinX.fill(this.size); this._ownerMinZ.fill(this.size);
        this._ownerMaxX.fill(-1); this._ownerMaxZ.fill(-1);
        this.trailGrid.fill(0);
        for (let i = 0; i < this.ownerGrid.length; i++) {
            if (this.ownerGrid[i] === CELL_OUTSIDE) continue;
            this.ownerGrid[i] = ownerId;
            const x = i % this.size, z = Math.floor(i / this.size);
            this._ownerMinX[ownerId] = Math.min(this._ownerMinX[ownerId], x);
            this._ownerMaxX[ownerId] = Math.max(this._ownerMaxX[ownerId], x);
            this._ownerMinZ[ownerId] = Math.min(this._ownerMinZ[ownerId], z);
            this._ownerMaxZ[ownerId] = Math.max(this._ownerMaxZ[ownerId], z);
        }
        this._ownerCounts[ownerId] = this.totalPlayableCells;
        this.dirty = this.fullDirty = true;
        this.markDirtyRect(0, this.size - 1, 0, this.size - 1);
    }

    public markDirtyRect(minX: number, maxX: number, minZ: number, maxZ: number): void {
        const maxIdx = this.size - 1;
        const x0 = minX < 0 ? 0 : minX > maxIdx ? maxIdx : minX;
        const x1 = maxX < 0 ? 0 : maxX > maxIdx ? maxIdx : maxX;
        const z0 = minZ < 0 ? 0 : minZ > maxIdx ? maxIdx : minZ;
        const z1 = maxZ < 0 ? 0 : maxZ > maxIdx ? maxIdx : maxZ;
        if (x0 > x1 || z0 > z1) return;

        this.dirty = true;
        if (this.fullDirty) return;

        for (let i = 0; i < this._dirtyRectCount; i++) {
            const r = this._dirtyRects[i];
            if (
                x0 <= r.maxX + DIRTY_MERGE_PAD &&
                x1 >= r.minX - DIRTY_MERGE_PAD &&
                z0 <= r.maxZ + DIRTY_MERGE_PAD &&
                z1 >= r.minZ - DIRTY_MERGE_PAD
            ) {
                if (x0 < r.minX) r.minX = x0;
                if (x1 > r.maxX) r.maxX = x1;
                if (z0 < r.minZ) r.minZ = z0;
                if (z1 > r.maxZ) r.maxZ = z1;
                return;
            }
        }

        if (this._dirtyRectCount < MAX_DIRTY_RECTS) {
            const dst = this._dirtyRects[this._dirtyRectCount++];
            dst.minX = x0;
            dst.maxX = x1;
            dst.minZ = z0;
            dst.maxZ = z1;
        } else {
            this.fullDirty = true;
        }
    }

    public reset(): void {
        const s = this.size;
        const c = this.centerCell;
        const invR = 1 / Math.max(1, this.config.ARENA_RADIUS_CELLS);
        const shape = this.config.ARENA_SHAPE || 'circle';
        let playable = 0;

        this._ownerCounts.fill(0);
        this._ownerMinX.fill(s);
        this._ownerMaxX.fill(-1);
        this._ownerMinZ.fill(s);
        this._ownerMaxZ.fill(-1);
        this._trailMinX.fill(s);
        this._trailMaxX.fill(-1);
        this._trailMinZ.fill(s);
        this._trailMaxZ.fill(-1);

        const owner = this.ownerGrid;
        const trail = this.trailGrid;
        const wallDist = this.wallDistGrid;
        for (let gz = 0; gz < s; gz++) {
            const nz = (gz - c + 0.5) * invR;
            const row = gz * s;
            for (let gx = 0; gx < s; gx++) {
                const nx = (gx - c + 0.5) * invR;
                const idx = row + gx;
                trail[idx] = CELL_EMPTY;
                if (isInsideArenaShape(shape, nx, nz)) {
                    owner[idx] = CELL_EMPTY;
                    wallDist[idx] = MAX_WALL_DIST;
                    playable++;
                } else {
                    owner[idx] = CELL_OUTSIDE;
                    wallDist[idx] = 0;
                }
            }
        }

        this.totalPlayableCells = playable;
        this._buildWallDistanceField();
        this.dirty = true;
        this.fullDirty = true;
        this._dirtyRectCount = 0;
    }

    /**
     * Two-pass 8-neighbor Chamfer distance transform (cardinal +2, diagonal +3, scaled by 1/2)
     * approximating smooth Euclidean cell distance (1..MAX_WALL_DIST) from outer coastline/wall.
     * Eliminates diamond Manhattan stepping on diagonal/curved island coastlines with zero GC.
     */
    private _buildWallDistanceField(): void {
        const s = this.size;
        const owner = this.ownerGrid;
        const dist = this.wallDistGrid;
        const ch = this._wallChamfer;
        const cap = MAX_WALL_DIST * 2;

        for (let gz = 0; gz < s; gz++) {
            const row = gz * s;
            const atZBorder = gz === 0 || gz === s - 1;
            for (let gx = 0; gx < s; gx++) {
                const idx = row + gx;
                if (owner[idx] === CELL_OUTSIDE) {
                    ch[idx] = 0;
                } else if (atZBorder || gx === 0 || gx === s - 1) {
                    ch[idx] = 2;
                } else {
                    ch[idx] = cap;
                }
            }
        }

        // Pass 1: Top-left -> bottom-right
        for (let gz = 0; gz < s; gz++) {
            const row = gz * s;
            const hasPrevZ = gz > 0;
            const prevRow = row - s;
            for (let gx = 0; gx < s; gx++) {
                const idx = row + gx;
                let v = ch[idx];
                if (v === 0) continue;
                if (gx > 0) {
                    const c = ch[idx - 1] + 2;
                    if (c < v) v = c;
                }
                if (hasPrevZ) {
                    const cN = ch[prevRow + gx] + 2;
                    if (cN < v) v = cN;
                    if (gx > 0) {
                        const cNW = ch[prevRow + gx - 1] + 3;
                        if (cNW < v) v = cNW;
                    }
                    if (gx < s - 1) {
                        const cNE = ch[prevRow + gx + 1] + 3;
                        if (cNE < v) v = cNE;
                    }
                }
                ch[idx] = v;
            }
        }

        // Pass 2: Bottom-right -> top-left
        for (let gz = s - 1; gz >= 0; gz--) {
            const row = gz * s;
            const hasNextZ = gz < s - 1;
            const nextRow = row + s;
            for (let gx = s - 1; gx >= 0; gx--) {
                const idx = row + gx;
                let v = ch[idx];
                if (v === 0) continue;
                if (gx < s - 1) {
                    const c = ch[idx + 1] + 2;
                    if (c < v) v = c;
                }
                if (hasNextZ) {
                    const cS = ch[nextRow + gx] + 2;
                    if (cS < v) v = cS;
                    if (gx < s - 1) {
                        const cSE = ch[nextRow + gx + 1] + 3;
                        if (cSE < v) v = cSE;
                    }
                    if (gx > 0) {
                        const cSW = ch[nextRow + gx - 1] + 3;
                        if (cSW < v) v = cSW;
                    }
                }
                ch[idx] = v;
            }
        }

        const total = s * s;
        for (let i = 0; i < total; i++) {
            const v = ch[i];
            if (v === 0) {
                dist[i] = 0;
            } else {
                const d = (v + 1) >> 1;
                dist[i] = d > MAX_WALL_DIST ? MAX_WALL_DIST : d < 1 ? 1 : d;
            }
        }
    }

    public getWallDistanceCells(gx: number, gz: number): number {
        if (!this.inBounds(gx, gz)) return 0;
        return this.wallDistGrid[gz * this.size + gx];
    }

    /**
     * Computes unit inward vector pointing away from the nearest arena coastline/wall using
     * smoothed finite differences of `wallDistGrid`.
     */
    public getInwardDirection(gx: number, gz: number): { nx: number; nz: number } {
        const s = this.size;
        const cx = gx < 2 ? 2 : gx > s - 3 ? s - 3 : gx;
        const cz = gz < 2 ? 2 : gz > s - 3 ? s - 3 : gz;
        const d = this.wallDistGrid;
        const idx = cz * s + cx;
        const dx =
            (d[idx + 1] - d[idx - 1]) * 2 +
            (d[idx + 2] - d[idx - 2]) +
            (d[idx - s + 1] - d[idx - s - 1]) +
            (d[idx + s + 1] - d[idx + s - 1]);
        const dz =
            (d[idx + s] - d[idx - s]) * 2 +
            (d[idx + 2 * s] - d[idx - 2 * s]) +
            (d[idx + s - 1] - d[idx - s - 1]) +
            (d[idx + s + 1] - d[idx - s + 1]);
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
            return { nx: dx / len, nz: dz / len };
        }
        // Fallback toward arena center
        const w = this.gridToWorld(cx, cz);
        const wLen = Math.hypot(w.wx, w.wz);
        if (wLen > 1e-4) {
            return { nx: -w.wx / wLen, nz: -w.wz / wLen };
        }
        return { nx: 0, nz: -1 };
    }

    public worldToGrid(wx: number, wz: number): GridCoord {
        const half = this.config.WORLD_SIZE * 0.5;
        const gx = Math.floor((wx + half) / this.config.CELL_WORLD_SIZE);
        const gz = Math.floor((wz + half) / this.config.CELL_WORLD_SIZE);
        return { gx, gz };
    }

    public gridToWorld(gx: number, gz: number): { wx: number; wz: number } {
        const half = this.config.WORLD_SIZE * 0.5;
        return {
            wx: (gx + 0.5) * this.config.CELL_WORLD_SIZE - half,
            wz: (gz + 0.5) * this.config.CELL_WORLD_SIZE - half,
        };
    }

    public inBounds(gx: number, gz: number): boolean {
        return gx >= 0 && gx < this.size && gz >= 0 && gz < this.size;
    }

    public indexOf(gx: number, gz: number): number {
        return gz * this.size + gx;
    }

    public isPlayableCell(gx: number, gz: number): boolean {
        if (!this.inBounds(gx, gz)) return false;
        return this.ownerGrid[gz * this.size + gx] !== CELL_OUTSIDE;
    }

    public getOwnerAt(gx: number, gz: number): number {
        if (!this.inBounds(gx, gz)) return CELL_OUTSIDE;
        return this.ownerGrid[gz * this.size + gx];
    }

    public getTrailAt(gx: number, gz: number): number {
        if (!this.inBounds(gx, gz)) return CELL_EMPTY;
        return this.trailGrid[gz * this.size + gx];
    }

    public getOwnerCellCount(ownerId: number): number {
        return this._ownerCounts[ownerId] || 0;
    }

    public getAreaPercent(ownerId: number): number {
        if (this.totalPlayableCells <= 0) return 0;
        return (this.getOwnerCellCount(ownerId) / this.totalPlayableCells) * 100;
    }

    public stampCircle(cx: number, cz: number, radiusCells: number, ownerId: number): number {
        const s = this.size;
        const effR = radiusCells >= 2 ? radiusCells - 0.35 : radiusCells;
        const rCeil = Math.ceil(effR);
        const rSq = effR * effR;
        let stamped = 0;
        let minX = s;
        let maxX = -1;
        let minZ = s;
        let maxZ = -1;

        for (let dz = -rCeil; dz <= rCeil; dz++) {
            const gz = cz + dz;
            if (gz < 0 || gz >= s) continue;
            const row = gz * s;
            for (let dx = -rCeil; dx <= rCeil; dx++) {
                if (dx * dx + dz * dz > rSq) continue;
                const gx = cx + dx;
                if (gx < 0 || gx >= s) continue;
                const idx = row + gx;
                const prev = this.ownerGrid[idx];
                if (prev === CELL_OUTSIDE) continue;
                if (prev !== ownerId) {
                    if (prev > 0) this._ownerCounts[prev]--;
                    this.ownerGrid[idx] = ownerId;
                    this._ownerCounts[ownerId]++;
                    stamped++;
                    if (gx < minX) minX = gx;
                    if (gx > maxX) maxX = gx;
                    if (gz < minZ) minZ = gz;
                    if (gz > maxZ) maxZ = gz;
                }
            }
        }

        if (stamped > 0) {
            if (minX < this._ownerMinX[ownerId]) this._ownerMinX[ownerId] = minX;
            if (maxX > this._ownerMaxX[ownerId]) this._ownerMaxX[ownerId] = maxX;
            if (minZ < this._ownerMinZ[ownerId]) this._ownerMinZ[ownerId] = minZ;
            if (maxZ > this._ownerMaxZ[ownerId]) this._ownerMaxZ[ownerId] = maxZ;
            this.markDirtyRect(minX, maxX, minZ, maxZ);
        }
        return stamped;
    }

    public stampTrailSegment(
        x0: number,
        z0: number,
        x1: number,
        z1: number,
        ownerId: number,
        outEnteredCells: number[]
    ): void {
        let cx = x0;
        let cz = z0;
        const dx = Math.abs(x1 - x0);
        const dz = Math.abs(z1 - z0);
        const sx = x0 < x1 ? 1 : -1;
        const sz = z0 < z1 ? 1 : -1;

        const visit = (gx: number, gz: number) => {
            if (!this.inBounds(gx, gz)) return;
            const idx = gz * this.size + gx;
            if (this.ownerGrid[idx] === CELL_OUTSIDE) return;
            outEnteredCells.push(idx);
        };

        let err = dx - dz;
        let guard = 0;
        const maxSteps = dx + dz + 4;
        while ((cx !== x1 || cz !== z1) && guard++ < maxSteps) {
            const e2 = err * 2;
            if (e2 > -dz && cx !== x1) {
                err -= dz;
                cx += sx;
                visit(cx, cz);
            }
            if (e2 < dx && cz !== z1) {
                err += dx;
                cz += sz;
                visit(cx, cz);
            }
        }
        if (dx === 0 && dz === 0) {
            visit(x1, z1);
        }
    }

    public setTrailCell(idx: number, trailOwnerId: number): void {
        if (idx >= 0 && idx < this.trailGrid.length && this.ownerGrid[idx] !== CELL_OUTSIDE) {
            this.trailGrid[idx] = trailOwnerId;
            if (trailOwnerId > 0) {
                const s = this.size;
                const gx = idx % s;
                const gz = (idx / s) | 0;
                if (gx < this._trailMinX[trailOwnerId]) this._trailMinX[trailOwnerId] = gx;
                if (gx > this._trailMaxX[trailOwnerId]) this._trailMaxX[trailOwnerId] = gx;
                if (gz < this._trailMinZ[trailOwnerId]) this._trailMinZ[trailOwnerId] = gz;
                if (gz > this._trailMaxZ[trailOwnerId]) this._trailMaxZ[trailOwnerId] = gz;
            }
        }
    }

    public clearTrail(trailOwnerId: number): void {
        const minX = this._trailMinX[trailOwnerId];
        const maxX = this._trailMaxX[trailOwnerId];
        const minZ = this._trailMinZ[trailOwnerId];
        const maxZ = this._trailMaxZ[trailOwnerId];
        if (minX <= maxX && minZ <= maxZ) {
            const s = this.size;
            const trail = this.trailGrid;
            for (let gz = minZ; gz <= maxZ; gz++) {
                const row = gz * s;
                for (let gx = minX; gx <= maxX; gx++) {
                    const idx = row + gx;
                    if (trail[idx] === trailOwnerId) {
                        trail[idx] = CELL_EMPTY;
                    }
                }
            }
        }
        this._trailMinX[trailOwnerId] = this.size;
        this._trailMaxX[trailOwnerId] = -1;
        this._trailMinZ[trailOwnerId] = this.size;
        this._trailMaxZ[trailOwnerId] = -1;
    }

    public clearOwner(ownerId: number): void {
        const s = this.size;
        const oMinX = this._ownerMinX[ownerId];
        const oMaxX = this._ownerMaxX[ownerId];
        const oMinZ = this._ownerMinZ[ownerId];
        const oMaxZ = this._ownerMaxZ[ownerId];
        const tMinX = this._trailMinX[ownerId];
        const tMaxX = this._trailMaxX[ownerId];
        const tMinZ = this._trailMinZ[ownerId];
        const tMaxZ = this._trailMaxZ[ownerId];

        const scanMinX = Math.min(oMinX, tMinX);
        const scanMaxX = Math.max(oMaxX, tMaxX);
        const scanMinZ = Math.min(oMinZ, tMinZ);
        const scanMaxZ = Math.max(oMaxZ, tMaxZ);

        let changed = false;
        let dMinX = s;
        let dMaxX = -1;
        let dMinZ = s;
        let dMaxZ = -1;

        if (scanMinX <= scanMaxX && scanMinZ <= scanMaxZ) {
            const owner = this.ownerGrid;
            const trail = this.trailGrid;
            for (let gz = scanMinZ; gz <= scanMaxZ; gz++) {
                const row = gz * s;
                for (let gx = scanMinX; gx <= scanMaxX; gx++) {
                    const idx = row + gx;
                    if (owner[idx] === ownerId) {
                        owner[idx] = CELL_EMPTY;
                        changed = true;
                        if (gx < dMinX) dMinX = gx;
                        if (gx > dMaxX) dMaxX = gx;
                        if (gz < dMinZ) dMinZ = gz;
                        if (gz > dMaxZ) dMaxZ = gz;
                    }
                    if (trail[idx] === ownerId) {
                        trail[idx] = CELL_EMPTY;
                    }
                }
            }
        }

        this._ownerCounts[ownerId] = 0;
        this._ownerMinX[ownerId] = s;
        this._ownerMaxX[ownerId] = -1;
        this._ownerMinZ[ownerId] = s;
        this._ownerMaxZ[ownerId] = -1;
        this._trailMinX[ownerId] = s;
        this._trailMaxX[ownerId] = -1;
        this._trailMinZ[ownerId] = s;
        this._trailMaxZ[ownerId] = -1;

        if (changed) {
            this.markDirtyRect(dMinX, dMaxX, dMinZ, dMaxZ);
        }
    }

    /**
     * Transfers 100% of `fromOwnerId`'s territory cells directly to `toOwnerId` in O(victim bbox)
     * and clears `fromOwnerId`'s active trail. Used when a contestant eliminates a rival.
     */
    public transferOwner(
        fromOwnerId: number,
        toOwnerId: number
    ): { transferredCells: number; deltaPercent: number; centroidX: number; centroidZ: number } {
        if (fromOwnerId === toOwnerId) {
            this.clearTrail(fromOwnerId);
            return { transferredCells: 0, deltaPercent: 0, centroidX: 0, centroidZ: 0 };
        }

        const s = this.size;
        const oMinX = this._ownerMinX[fromOwnerId];
        const oMaxX = this._ownerMaxX[fromOwnerId];
        const oMinZ = this._ownerMinZ[fromOwnerId];
        const oMaxZ = this._ownerMaxZ[fromOwnerId];

        let transferred = 0;
        let sumGx = 0;
        let sumGz = 0;
        let dMinX = s;
        let dMaxX = -1;
        let dMinZ = s;
        let dMaxZ = -1;

        if (oMinX <= oMaxX && oMinZ <= oMaxZ) {
            const owner = this.ownerGrid;
            for (let gz = oMinZ; gz <= oMaxZ; gz++) {
                const row = gz * s;
                for (let gx = oMinX; gx <= oMaxX; gx++) {
                    const idx = row + gx;
                    if (owner[idx] === fromOwnerId) {
                        owner[idx] = toOwnerId;
                        transferred++;
                        sumGx += gx;
                        sumGz += gz;
                        if (gx < dMinX) dMinX = gx;
                        if (gx > dMaxX) dMaxX = gx;
                        if (gz < dMinZ) dMinZ = gz;
                        if (gz > dMaxZ) dMaxZ = gz;
                    }
                }
            }
        }

        this.clearTrail(fromOwnerId);

        this._ownerCounts[fromOwnerId] = 0;
        this._ownerMinX[fromOwnerId] = s;
        this._ownerMaxX[fromOwnerId] = -1;
        this._ownerMinZ[fromOwnerId] = s;
        this._ownerMaxZ[fromOwnerId] = -1;

        let centroidX = 0;
        let centroidZ = 0;
        if (transferred > 0) {
            this._ownerCounts[toOwnerId] = (this._ownerCounts[toOwnerId] || 0) + transferred;
            if (dMinX < this._ownerMinX[toOwnerId]) this._ownerMinX[toOwnerId] = dMinX;
            if (dMaxX > this._ownerMaxX[toOwnerId]) this._ownerMaxX[toOwnerId] = dMaxX;
            if (dMinZ < this._ownerMinZ[toOwnerId]) this._ownerMinZ[toOwnerId] = dMinZ;
            if (dMaxZ > this._ownerMaxZ[toOwnerId]) this._ownerMaxZ[toOwnerId] = dMaxZ;
            this.markDirtyRect(dMinX, dMaxX, dMinZ, dMaxZ);

            const half = this.config.WORLD_SIZE * 0.5;
            centroidX = (sumGx / transferred + 0.5) * this.config.CELL_WORLD_SIZE - half;
            centroidZ = (sumGz / transferred + 0.5) * this.config.CELL_WORLD_SIZE - half;
        }

        const deltaPercent = this.totalPlayableCells > 0 ? (transferred / this.totalPlayableCells) * 100 : 0;
        return { transferredCells: transferred, deltaPercent, centroidX, centroidZ };
    }

    /**
     * Converts `trailOwnerId`'s trail into `ownerId`'s territory and runs zero-GC exterior BFS flood-fill.
     * In FFA mode `trailOwnerId === ownerId`; in Teams mode `ownerId` is the shared team territory id while
     * `trailOwnerId` is the individual contestant id so teammates' active trails remain untouched.
     */
    public captureLoop(ownerId: number, trailOwnerId: number = ownerId): CaptureResult {
        const s = this.size;
        const owner = this.ownerGrid;
        const trail = this.trailGrid;
        const visited = this._bfsVisited;
        const queue = this._bfsQueue;

        this._stolenFlags.fill(0);

        let minX = s;
        let maxX = -1;
        let minZ = s;
        let maxZ = -1;
        let gainMinX = s;
        let gainMaxX = -1;
        let gainMinZ = s;
        let gainMaxZ = -1;
        let trailConverted = 0;
        let sumGx = 0;
        let sumGz = 0;

        const scanMinX = Math.max(0, Math.min(this._ownerMinX[ownerId], this._trailMinX[trailOwnerId]));
        const scanMaxX = Math.min(s - 1, Math.max(this._ownerMaxX[ownerId], this._trailMaxX[trailOwnerId]));
        const scanMinZ = Math.max(0, Math.min(this._ownerMinZ[ownerId], this._trailMinZ[trailOwnerId]));
        const scanMaxZ = Math.min(s - 1, Math.max(this._ownerMaxZ[ownerId], this._trailMaxZ[trailOwnerId]));

        for (let gz = scanMinZ; gz <= scanMaxZ; gz++) {
            const row = gz * s;
            for (let gx = scanMinX; gx <= scanMaxX; gx++) {
                const idx = row + gx;
                if (trail[idx] === trailOwnerId) {
                    trail[idx] = CELL_EMPTY;
                    const prev = owner[idx];
                    if (prev !== CELL_OUTSIDE && prev !== ownerId) {
                        if (prev > 0) {
                            this._ownerCounts[prev]--;
                            this._stolenFlags[prev] = 1;
                        }
                        owner[idx] = ownerId;
                        this._ownerCounts[ownerId]++;
                        trailConverted++;
                        sumGx += gx;
                        sumGz += gz;
                        if (gx < gainMinX) gainMinX = gx;
                        if (gx > gainMaxX) gainMaxX = gx;
                        if (gz < gainMinZ) gainMinZ = gz;
                        if (gz > gainMaxZ) gainMaxZ = gz;
                    }
                }
                if (owner[idx] === ownerId) {
                    if (gx < minX) minX = gx;
                    if (gx > maxX) maxX = gx;
                    if (gz < minZ) minZ = gz;
                    if (gz > maxZ) maxZ = gz;
                }
            }
        }

        this._trailMinX[trailOwnerId] = s;
        this._trailMaxX[trailOwnerId] = -1;
        this._trailMinZ[trailOwnerId] = s;
        this._trailMaxZ[trailOwnerId] = -1;

        if (minX > maxX || minZ > maxZ) {
            this._ownerMinX[ownerId] = s;
            this._ownerMaxX[ownerId] = -1;
            this._ownerMinZ[ownerId] = s;
            this._ownerMaxZ[ownerId] = -1;
            return {
                trailCellsConverted: 0,
                interiorCellsCaptured: 0,
                totalGained: 0,
                deltaPercent: 0,
                centroidX: 0,
                centroidZ: 0,
                stolenFromIds: [],
            };
        }

        const bMinX = Math.max(0, minX - 1);
        const bMaxX = Math.min(s - 1, maxX + 1);
        const bMinZ = Math.max(0, minZ - 1);
        const bMaxZ = Math.min(s - 1, maxZ + 1);

        for (let gz = bMinZ; gz <= bMaxZ; gz++) {
            const row = gz * s;
            for (let gx = bMinX; gx <= bMaxX; gx++) {
                visited[row + gx] = 0;
            }
        }

        let head = 0;
        let tail = 0;
        const enqueueOutside = (gx: number, gz: number) => {
            const idx = gz * s + gx;
            if (owner[idx] !== ownerId && visited[idx] === 0) {
                visited[idx] = 1;
                queue[tail++] = idx;
            }
        };

        for (let gx = bMinX; gx <= bMaxX; gx++) {
            enqueueOutside(gx, bMinZ);
            enqueueOutside(gx, bMaxZ);
        }
        for (let gz = bMinZ + 1; gz < bMaxZ; gz++) {
            enqueueOutside(bMinX, gz);
            enqueueOutside(bMaxX, gz);
        }

        while (head < tail) {
            const curr = queue[head++];
            const gx = curr % s;
            const gz = (curr / s) | 0;

            if (gx > bMinX) {
                const n = curr - 1;
                if (visited[n] === 0 && owner[n] !== ownerId) {
                    visited[n] = 1;
                    queue[tail++] = n;
                }
            }
            if (gx < bMaxX) {
                const n = curr + 1;
                if (visited[n] === 0 && owner[n] !== ownerId) {
                    visited[n] = 1;
                    queue[tail++] = n;
                }
            }
            if (gz > bMinZ) {
                const n = curr - s;
                if (visited[n] === 0 && owner[n] !== ownerId) {
                    visited[n] = 1;
                    queue[tail++] = n;
                }
            }
            if (gz < bMaxZ) {
                const n = curr + s;
                if (visited[n] === 0 && owner[n] !== ownerId) {
                    visited[n] = 1;
                    queue[tail++] = n;
                }
            }
        }

        let interiorCaptured = 0;
        for (let gz = minZ; gz <= maxZ; gz++) {
            const row = gz * s;
            for (let gx = minX; gx <= maxX; gx++) {
                const idx = row + gx;
                if (visited[idx] === 0 && owner[idx] !== ownerId && owner[idx] !== CELL_OUTSIDE) {
                    const prev = owner[idx];
                    if (prev > 0) {
                        this._ownerCounts[prev]--;
                        this._stolenFlags[prev] = 1;
                    }
                    owner[idx] = ownerId;
                    this._ownerCounts[ownerId]++;
                    interiorCaptured++;
                    sumGx += gx;
                    sumGz += gz;
                    if (gx < gainMinX) gainMinX = gx;
                    if (gx > gainMaxX) gainMaxX = gx;
                    if (gz < gainMinZ) gainMinZ = gz;
                    if (gz > gainMaxZ) gainMaxZ = gz;
                }
            }
        }

        this._ownerMinX[ownerId] = minX;
        this._ownerMaxX[ownerId] = maxX;
        this._ownerMinZ[ownerId] = minZ;
        this._ownerMaxZ[ownerId] = maxZ;

        const totalGained = trailConverted + interiorCaptured;
        if (totalGained > 0) {
            this.markDirtyRect(gainMinX, gainMaxX, gainMinZ, gainMaxZ);
        }

        const stolenFromIds: number[] = [];
        for (let id = 1; id < 255; id++) {
            if (this._stolenFlags[id] === 1) {
                stolenFromIds.push(id);
            }
        }

        let centroidX = 0;
        let centroidZ = 0;
        if (totalGained > 0) {
            const avgGx = sumGx / totalGained;
            const avgGz = sumGz / totalGained;
            const half = this.config.WORLD_SIZE * 0.5;
            centroidX = (avgGx + 0.5) * this.config.CELL_WORLD_SIZE - half;
            centroidZ = (avgGz + 0.5) * this.config.CELL_WORLD_SIZE - half;
        }

        const deltaPercent = this.totalPlayableCells > 0 ? (totalGained / this.totalPlayableCells) * 100 : 0;

        return {
            trailCellsConverted: trailConverted,
            interiorCellsCaptured: interiorCaptured,
            totalGained,
            deltaPercent,
            centroidX,
            centroidZ,
            stolenFromIds,
        };
    }

    public findNearestOwnedCell(ownerId: number, gx: number, gz: number, maxRadius: number = 32): GridCoord | null {
        const s = this.size;
        const owner = this.ownerGrid;
        let bestDistSq = Infinity;
        let bestX = -1;
        let bestZ = -1;

        const minZ = Math.max(0, gz - maxRadius);
        const maxZ = Math.min(s - 1, gz + maxRadius);
        const minX = Math.max(0, gx - maxRadius);
        const maxX = Math.min(s - 1, gx + maxRadius);

        for (let z = minZ; z <= maxZ; z += 2) {
            const row = z * s;
            const dz = z - gz;
            for (let x = minX; x <= maxX; x += 2) {
                if (owner[row + x] === ownerId) {
                    const dx = x - gx;
                    const d2 = dx * dx + dz * dz;
                    if (d2 < bestDistSq) {
                        bestDistSq = d2;
                        bestX = x;
                        bestZ = z;
                    }
                }
            }
        }

        if (bestX < 0) return null;
        return { gx: bestX, gz: bestZ };
    }
}
