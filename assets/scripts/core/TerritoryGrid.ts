import { GameConfig, IGameConfig } from '../config/GameConfig';

export const CELL_EMPTY = 0;
export const CELL_OUTSIDE = 255;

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

const MAX_DIRTY_RECTS = 4;
const DIRTY_MERGE_PAD = 12;

export interface CaptureResult {
    readonly trailCellsConverted: number;
    readonly interiorCellsCaptured: number;
    readonly totalGained: number;
    readonly deltaPercent: number;
    readonly centroidX: number;
    readonly centroidZ: number;
    readonly stolenFromIds: number[];
}

/**
 * Pure TypeScript 160x160 circular territory & trail grid with zero-GC BFS flood-fill.
 * No Cocos engine imports — directly unit-testable.
 */
export class TerritoryGrid {
    public readonly config: IGameConfig;
    public readonly size: number;
    public readonly centerCell: number;
    public readonly ownerGrid: Uint8Array;
    public readonly trailGrid: Uint8Array;
    public totalPlayableCells: number = 0;
    public dirty: boolean = true;
    public fullDirty: boolean = true;

    private readonly _bfsVisited: Uint8Array;
    private readonly _bfsQueue: Int32Array;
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
        this._bfsVisited = new Uint8Array(total);
        this._bfsQueue = new Int32Array(total);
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

    public markDirtyRect(minX: number, maxX: number, minZ: number, maxZ: number): void {
        const maxIdx = this.size - 1;
        const x0 = minX < 0 ? 0 : minX > maxIdx ? maxIdx : minX;
        const x1 = maxX < 0 ? 0 : maxX > maxIdx ? maxIdx : maxX;
        const z0 = minZ < 0 ? 0 : minZ > maxIdx ? maxIdx : minZ;
        const z1 = maxZ < 0 ? 0 : maxZ > maxIdx ? maxIdx : maxZ;
        if (x0 > x1 || z0 > z1) return;

        this.dirty = true;
        if (this.fullDirty) return;

        // Merge with an overlapping or nearby dirty rect to avoid duplicate sub-uploads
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
        const rSq = this.config.ARENA_RADIUS_CELLS * this.config.ARENA_RADIUS_CELLS;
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
        for (let gz = 0; gz < s; gz++) {
            const dz = gz - c + 0.5;
            const row = gz * s;
            for (let gx = 0; gx < s; gx++) {
                const dx = gx - c + 0.5;
                const idx = row + gx;
                this.trailGrid[idx] = CELL_EMPTY;
                if (dx * dx + dz * dz <= rSq) {
                    this.ownerGrid[idx] = CELL_EMPTY;
                    playable++;
                } else {
                    this.ownerGrid[idx] = CELL_OUTSIDE;
                }
            }
        }
        this.totalPlayableCells = playable;
        this.dirty = true;
        this.fullDirty = true;
        this._dirtyRectCount = 0;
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
        const rCeil = Math.ceil(radiusCells);
        const rSq = radiusCells * radiusCells;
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

    /**
     * Stamps a 4-connected path from (x0, z0) to (x1, z1) into trailGrid for ownerId,
     * ensuring zero diagonal leaks during BFS flood fill.
     * Returns newly stamped cell indices in order.
     */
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

        // 4-connected supercover step: move horizontally then vertically per step so diagonals stay watertight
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

    public setTrailCell(idx: number, ownerId: number): void {
        if (idx >= 0 && idx < this.trailGrid.length && this.ownerGrid[idx] !== CELL_OUTSIDE) {
            this.trailGrid[idx] = ownerId;
            if (ownerId > 0) {
                const s = this.size;
                const gx = idx % s;
                const gz = (idx / s) | 0;
                if (gx < this._trailMinX[ownerId]) this._trailMinX[ownerId] = gx;
                if (gx > this._trailMaxX[ownerId]) this._trailMaxX[ownerId] = gx;
                if (gz < this._trailMinZ[ownerId]) this._trailMinZ[ownerId] = gz;
                if (gz > this._trailMaxZ[ownerId]) this._trailMaxZ[ownerId] = gz;
            }
        }
    }

    public clearTrail(ownerId: number): void {
        const minX = this._trailMinX[ownerId];
        const maxX = this._trailMaxX[ownerId];
        const minZ = this._trailMinZ[ownerId];
        const maxZ = this._trailMaxZ[ownerId];
        if (minX <= maxX && minZ <= maxZ) {
            const s = this.size;
            const trail = this.trailGrid;
            for (let gz = minZ; gz <= maxZ; gz++) {
                const row = gz * s;
                for (let gx = minX; gx <= maxX; gx++) {
                    const idx = row + gx;
                    if (trail[idx] === ownerId) {
                        trail[idx] = CELL_EMPTY;
                    }
                }
            }
        }
        this._trailMinX[ownerId] = this.size;
        this._trailMaxX[ownerId] = -1;
        this._trailMinZ[ownerId] = this.size;
        this._trailMaxZ[ownerId] = -1;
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
     * Converts ownerId's trail to owned territory and runs zero-GC exterior BFS flood-fill
     * inside a 1-cell padded bounding box of ownerId's cells. Handles arbitrary concave,
     * donut, enemy-crossing, and >180° wraparound loops reliably.
     */
    public captureLoop(ownerId: number): CaptureResult {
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

        const scanMinX = Math.max(0, Math.min(this._ownerMinX[ownerId], this._trailMinX[ownerId]));
        const scanMaxX = Math.min(s - 1, Math.max(this._ownerMaxX[ownerId], this._trailMaxX[ownerId]));
        const scanMinZ = Math.max(0, Math.min(this._ownerMinZ[ownerId], this._trailMinZ[ownerId]));
        const scanMaxZ = Math.min(s - 1, Math.max(this._ownerMaxZ[ownerId], this._trailMaxZ[ownerId]));

        for (let gz = scanMinZ; gz <= scanMaxZ; gz++) {
            const row = gz * s;
            for (let gx = scanMinX; gx <= scanMaxX; gx++) {
                const idx = row + gx;
                if (trail[idx] === ownerId) {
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

        // Trail cells for ownerId are now completely cleared
        this._trailMinX[ownerId] = s;
        this._trailMaxX[ownerId] = -1;
        this._trailMinZ[ownerId] = s;
        this._trailMaxZ[ownerId] = -1;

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

        // Pad bounding box by 1 cell on each side so exterior BFS can flow freely around ownerId's silhouette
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

        // Tighten ownerId's tracked bounding box to its exact current silhouette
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

    /**
     * Finds the nearest cell owned by ownerId around (gx, gz) using an expanding stride search.
     */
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
