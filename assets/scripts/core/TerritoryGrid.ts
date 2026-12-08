import { GameConfig, IGameConfig } from '../config/GameConfig';

export const CELL_EMPTY = 0;
export const CELL_OUTSIDE = 255;

export interface GridCoord {
    gx: number;
    gz: number;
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

    private readonly _bfsVisited: Uint8Array;
    private readonly _bfsQueue: Int32Array;
    private readonly _ownerCounts: Int32Array;
    private readonly _stolenFlags: Uint8Array;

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
        this.reset();
    }

    public reset(): void {
        const s = this.size;
        const c = this.centerCell;
        const rSq = this.config.ARENA_RADIUS_CELLS * this.config.ARENA_RADIUS_CELLS;
        let playable = 0;

        this._ownerCounts.fill(0);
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
                }
            }
        }

        if (stamped > 0) {
            this.dirty = true;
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
        }
    }

    public clearTrail(ownerId: number): void {
        const len = this.trailGrid.length;
        for (let i = 0; i < len; i++) {
            if (this.trailGrid[i] === ownerId) {
                this.trailGrid[i] = CELL_EMPTY;
            }
        }
    }

    public clearOwner(ownerId: number): void {
        const len = this.ownerGrid.length;
        let changed = false;
        for (let i = 0; i < len; i++) {
            if (this.ownerGrid[i] === ownerId) {
                this.ownerGrid[i] = CELL_EMPTY;
                changed = true;
            }
            if (this.trailGrid[i] === ownerId) {
                this.trailGrid[i] = CELL_EMPTY;
            }
        }
        this._ownerCounts[ownerId] = 0;
        if (changed) {
            this.dirty = true;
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
        let trailConverted = 0;
        let sumGx = 0;
        let sumGz = 0;

        for (let gz = 0; gz < s; gz++) {
            const row = gz * s;
            for (let gx = 0; gx < s; gx++) {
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

        if (minX > maxX || minZ > maxZ) {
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
                }
            }
        }

        const totalGained = trailConverted + interiorCaptured;
        if (totalGained > 0) {
            this.dirty = true;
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
