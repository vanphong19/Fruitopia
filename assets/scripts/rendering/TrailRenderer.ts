import { Color, Material, Mesh, MeshRenderer, Node, Vec3, utils } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, Vec2XZ } from '../core/GameSimulation';

// Pre-allocated dynamic mesh capacity (supports ~2,000 combined outer + gloss ribbon points in 1 draw call)
const MAX_VERTS = 8192;
const MAX_INDICES = 24576;

const CULL_HALF_X = 30;
const CULL_NORTH_Z = -28;
const CULL_SOUTH_Z = 18;

interface CachedTrailSig {
    id: number;
    themeId: string;
    pointCount: number;
    headX: number;
    headZ: number;
}

/**
 * Renders ALL visible contestants' glossy 3D fruit-juice trails (outer ribbon + white center gloss)
 * in ONE single draw call using a pre-allocated dynamic Mesh (`createDynamicMesh` + `updateSubMesh`).
 * - ZERO per-frame GPU Mesh allocations or destroys (eliminates WebGL/GLES VBO/IBO driver stalls)
 * - ZERO per-frame JS array/object allocations
 * - Single-sided +Y upward winding (cuts trail triangle count by 50%)
 * - Frustum-bounds visibility culling skips far-offscreen bot trails
 */
export class TrailRenderer {
    public readonly root: Node;
    private readonly _config: IGameConfig;
    private readonly _meshNode: Node;
    private readonly _mr: MeshRenderer;
    private readonly _material: Material;
    private readonly _mesh: Mesh;

    // Pre-allocated typed buffers written in-place each time visible trails move
    private readonly _positions: Float32Array = new Float32Array(MAX_VERTS * 3);
    private readonly _colors: Float32Array = new Float32Array(MAX_VERTS * 4);
    private readonly _indices: Uint16Array = new Uint16Array(MAX_INDICES);
    private readonly _minPos: Vec3 = new Vec3(-1, 0, -1);
    private readonly _maxPos: Vec3 = new Vec3(1, 0.2, 1);

    // Scratch arrays reused across frames (zero GC)
    private readonly _visibleScratch: ContestantState[] = [];
    private readonly _lastSigs: CachedTrailSig[] = [];
    private _lastVisibleCount: number = 0;
    private _forceRebuild: boolean = true;

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
        this.root = new Node('JuiceTrailsRoot');
        parent.addChild(this.root);

        this._material = new Material();
        this._material.initialize({
            effectName: 'builtin-unlit',
            technique: 1, // transparent
            defines: { USE_VERTEX_COLOR: true },
        });
        this._material.setProperty('mainColor', new Color(255, 255, 255, 255));

        this._mesh = new Mesh();
        // Seed initial attribute layout (ATTR_POSITION + ATTR_COLOR + 16-bit indices) with a tiny degenerate tri
        utils.MeshUtils.createDynamicMesh(
            0,
            {
                positions: new Float32Array(9),
                colors: new Float32Array(12),
                indices16: new Uint16Array([0, 1, 2]),
                minPos: new Vec3(-1, 0, -1),
                maxPos: new Vec3(1, 0.2, 1),
            },
            this._mesh,
            {
                maxSubMeshes: 1,
                maxSubMeshVertices: MAX_VERTS,
                maxSubMeshIndices: MAX_INDICES,
            }
        );

        this._meshNode = new Node('BatchedJuiceTrails');
        this._mr = this._meshNode.addComponent(MeshRenderer);
        this._mr.mesh = this._mesh;
        this._mr.setMaterial(this._material, 0);
        this._mr.onGeometryChanged();
        this._meshNode.active = false;
        this.root.addChild(this._meshNode);
    }

    public sync(
        contestants: readonly ContestantState[],
        camTargetX?: number,
        camTargetZ?: number
    ): void {
        const useCull = camTargetX !== undefined && camTargetZ !== undefined;
        const vis = this._visibleScratch;
        vis.length = 0;

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            if (!c.alive || !c.outside || c.trailPoints.length < 1) continue;
            if (useCull && c.isBot && !this._isTrailNearCamera(c, camTargetX!, camTargetZ!)) {
                continue;
            }
            vis.push(c);
        }

        if (vis.length === 0) {
            if (this._meshNode.active) {
                this._meshNode.active = false;
            }
            this._lastVisibleCount = 0;
            this._forceRebuild = false;
            return;
        }

        // Check whether any visible trail grew, switched theme, or moved meaningfully
        let dirty = this._forceRebuild || vis.length !== this._lastVisibleCount || !this._meshNode.active;
        if (!dirty) {
            for (let i = 0; i < vis.length; i++) {
                const c = vis[i];
                const sig = this._lastSigs[i];
                const movedSq = (c.x - sig.headX) * (c.x - sig.headX) + (c.z - sig.headZ) * (c.z - sig.headZ);
                if (
                    sig.id !== c.id ||
                    sig.pointCount !== c.trailPoints.length ||
                    sig.themeId !== c.theme.id ||
                    movedSq > 0.004
                ) {
                    dirty = true;
                    break;
                }
            }
        }

        if (!dirty) return;

        // Record latest signatures
        this._lastVisibleCount = vis.length;
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            if (i >= this._lastSigs.length) {
                this._lastSigs.push({
                    id: c.id,
                    themeId: c.theme.id,
                    pointCount: c.trailPoints.length,
                    headX: c.x,
                    headZ: c.z,
                });
            } else {
                const sig = this._lastSigs[i];
                sig.id = c.id;
                sig.themeId = c.theme.id;
                sig.pointCount = c.trailPoints.length;
                sig.headX = c.x;
                sig.headZ = c.z;
            }
        }
        this._forceRebuild = false;

        // Compute stride if total points across all visible trails ever approach buffer limit
        let totalRawPts = 0;
        for (let i = 0; i < vis.length; i++) {
            totalRawPts += vis[i].trailPoints.length + 1;
        }
        // Each point emits 2 vertices for outer + 2 vertices for gloss = 4 vertices
        const maxPointsBudget = Math.floor(MAX_VERTS / 4) - vis.length * 2;
        const pointStride = totalRawPts > maxPointsBudget ? Math.ceil(totalRawPts / Math.max(1, maxPointsBudget)) : 1;

        let vCount = 0;
        let iCount = 0;
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;

        const halfW = this._config.TRAIL_HALF_WIDTH;
        const glossHalfW = halfW * 0.34;
        const inv255 = 1 / 255;

        // Pass 1: All outer juice ribbons (y = 0.075)
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            const tc = c.theme.trailColor;
            const res = this._appendRibbon(
                c,
                halfW,
                0.075,
                tc.r * inv255,
                tc.g * inv255,
                tc.b * inv255,
                215 * inv255,
                pointStride,
                vCount,
                iCount
            );
            vCount = res.vCount;
            iCount = res.iCount;
            if (res.hasBounds) {
                if (res.minX < minX) minX = res.minX;
                if (res.maxX > maxX) maxX = res.maxX;
                if (res.minZ < minZ) minZ = res.minZ;
                if (res.maxZ > maxZ) maxZ = res.maxZ;
            }
        }

        // Pass 2: All white glossy center streaks strictly on top (y = 0.092)
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            const res = this._appendRibbon(
                c,
                glossHalfW,
                0.092,
                1.0,
                1.0,
                1.0,
                130 * inv255,
                pointStride,
                vCount,
                iCount
            );
            vCount = res.vCount;
            iCount = res.iCount;
        }

        if (iCount < 3 || vCount < 3) {
            this._meshNode.active = false;
            return;
        }

        this._minPos.set(minX - halfW, 0.05, minZ - halfW);
        this._maxPos.set(maxX + halfW, 0.14, maxZ + halfW);

        this._mesh.updateSubMesh(0, {
            positions: this._positions.subarray(0, vCount * 3),
            colors: this._colors.subarray(0, vCount * 4),
            indices16: this._indices.subarray(0, iCount),
            minPos: this._minPos,
            maxPos: this._maxPos,
        });
        this._mr.onGeometryChanged();
        this._meshNode.active = true;
    }

    public reset(): void {
        this._lastVisibleCount = 0;
        this._forceRebuild = true;
        if (this._meshNode && this._meshNode.isValid) {
            this._meshNode.active = false;
        }
    }

    private _isTrailNearCamera(c: ContestantState, camX: number, camZ: number): boolean {
        const dxH = c.x - camX;
        const dzH = c.z - camZ;
        if (Math.abs(dxH) <= CULL_HALF_X && dzH >= CULL_NORTH_Z && dzH <= CULL_SOUTH_Z) {
            return true;
        }
        const pts = c.trailPoints;
        const len = pts.length;
        // Sample every 4th trail point + start point so long trails entering view are never culled
        const step = len > 16 ? 4 : 1;
        for (let i = 0; i < len; i += step) {
            const dx = pts[i].x - camX;
            const dz = pts[i].z - camZ;
            if (Math.abs(dx) <= CULL_HALF_X && dz >= CULL_NORTH_Z && dz <= CULL_SOUTH_Z) {
                return true;
            }
        }
        return false;
    }

    // Reused return record to avoid per-trail object allocations
    private readonly _appendOut = {
        vCount: 0,
        iCount: 0,
        hasBounds: false,
        minX: 0,
        maxX: 0,
        minZ: 0,
        maxZ: 0,
    };

    private _appendRibbon(
        c: ContestantState,
        halfWidth: number,
        y: number,
        r: number,
        g: number,
        b: number,
        a: number,
        stride: number,
        startVert: number,
        startIdx: number
    ): {
        vCount: number;
        iCount: number;
        hasBounds: boolean;
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
    } {
        const pts: readonly Vec2XZ[] = c.trailPoints;
        const rawLen = pts.length;
        const last = pts[rawLen - 1];
        const appendHead =
            !last || (c.x - last.x) * (c.x - last.x) + (c.z - last.z) * (c.z - last.z) > 0.002;
        const totalN = rawLen + (appendHead ? 1 : 0);

        const out = this._appendOut;
        out.vCount = startVert;
        out.iCount = startIdx;
        out.hasBounds = false;

        if (totalN < 2) return out;

        const positions = this._positions;
        const colors = this._colors;
        const indices = this._indices;

        let vCount = startVert;
        let iCount = startIdx;
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;

        let emittedPts = 0;
        const baseVert = vCount;

        for (let i = 0; i < totalN; ) {
            if (vCount + 2 > MAX_VERTS || iCount + emittedPts * 6 > MAX_INDICES) {
                break;
            }

            const prevIdx = i > 0 ? Math.max(0, i - stride) : 0;
            const nextIdx = i < totalN - 1 ? Math.min(totalN - 1, i + stride) : totalN - 1;
            const prevX = prevIdx < rawLen ? pts[prevIdx].x : c.x;
            const prevZ = prevIdx < rawLen ? pts[prevIdx].z : c.z;
            const nextX = nextIdx < rawLen ? pts[nextIdx].x : c.x;
            const nextZ = nextIdx < rawLen ? pts[nextIdx].z : c.z;
            let dx = nextX - prevX;
            let dz = nextZ - prevZ;
            const lenSq = dx * dx + dz * dz;
            if (lenSq > 1e-10) {
                const invLen = 1 / Math.sqrt(lenSq);
                dx *= invLen;
                dz *= invLen;
            } else {
                dx = 1;
                dz = 0;
            }

            const px = -dz * halfWidth;
            const pz = dx * halfWidth;
            const cx = i < rawLen ? pts[i].x : c.x;
            const cz = i < rawLen ? pts[i].z : c.z;

            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cz < minZ) minZ = cz;
            if (cz > maxZ) maxZ = cz;

            let pOff = vCount * 3;
            positions[pOff] = cx + px;
            positions[pOff + 1] = y;
            positions[pOff + 2] = cz + pz;
            positions[pOff + 3] = cx - px;
            positions[pOff + 4] = y;
            positions[pOff + 5] = cz - pz;

            let cOff = vCount * 4;
            colors[cOff] = r;
            colors[cOff + 1] = g;
            colors[cOff + 2] = b;
            colors[cOff + 3] = a;
            colors[cOff + 4] = r;
            colors[cOff + 5] = g;
            colors[cOff + 6] = b;
            colors[cOff + 7] = a;

            vCount += 2;
            emittedPts++;

            if (i === totalN - 1) break;
            i += stride;
            if (i >= totalN) i = totalN - 1;
        }

        // Single-sided +Y upward CCW winding: (a, c, b) and (b, c, d)
        for (let seg = 0; seg < emittedPts - 1; seg++) {
            const vA = baseVert + seg * 2;
            const vB = vA + 1;
            const vC = vA + 2;
            const vD = vA + 3;
            indices[iCount++] = vA;
            indices[iCount++] = vC;
            indices[iCount++] = vB;
            indices[iCount++] = vB;
            indices[iCount++] = vC;
            indices[iCount++] = vD;
        }

        out.vCount = vCount;
        out.iCount = iCount;
        out.hasBounds = emittedPts >= 2;
        out.minX = minX;
        out.maxX = maxX;
        out.minZ = minZ;
        out.maxZ = maxZ;
        return out;
    }

    public destroy(): void {
        this.reset();
        this._mesh.destroy();
        this._material.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
