import { Color, Material, Mesh, MeshRenderer, Node, Vec3, utils } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, Vec2XZ } from '../core/GameSimulation';
import { CameraCullBounds } from './CameraFollowController';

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
    boosted: boolean;
}

/**
 * Renders ALL visible contestants' glossy 3D fruit-juice trails (outer ribbon + white center gloss)
 * in ONE single draw call using a pre-allocated dynamic Mesh (`createDynamicMesh` + `updateSubMesh`).
 * Fruitopia 2.0 enhancements:
 * - Fixed-timestep interpolated head position (`renderAlpha`) eliminates micro-gaps behind fast-moving fruits
 * - Wall-Boost / Speed-Orb glow widens & brightens the trail sheen automatically
 * - Team-color aware (`c.territoryTheme.trailColor`)
 */
export class TrailRenderer {
    public readonly root: Node;
    private _config: IGameConfig;
    private readonly _meshNode: Node;
    private readonly _mr: MeshRenderer;
    private readonly _material: Material;
    private readonly _mesh: Mesh;

    private readonly _positions: Float32Array = new Float32Array(MAX_VERTS * 3);
    private readonly _colors: Float32Array = new Float32Array(MAX_VERTS * 4);
    private readonly _indices: Uint16Array = new Uint16Array(MAX_INDICES);
    private readonly _minPos: Vec3 = new Vec3(-1, 0, -1);
    private readonly _maxPos: Vec3 = new Vec3(1, 0.2, 1);

    private readonly _visibleScratch: ContestantState[] = [];
    private readonly _lastSigs: CachedTrailSig[] = [];
    private readonly _capCos: Float32Array = new Float32Array(10);
    private readonly _capSin: Float32Array = new Float32Array(10);
    private readonly _capOut = { vCount: 0, iCount: 0 };
    private _lastVisibleCount: number = 0;
    private _forceRebuild: boolean = true;

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
        for (let s = 0; s < 10; s++) {
            const ang = (s / 10) * Math.PI * 2;
            this._capCos[s] = Math.cos(ang);
            this._capSin[s] = Math.sin(ang);
        }
        this.root = new Node('JuiceTrailsRoot');
        parent.addChild(this.root);

        this._material = new Material();
        this._material.initialize({
            effectName: 'builtin-unlit',
            technique: 1,
            defines: { USE_VERTEX_COLOR: true },
        });
        this._material.setProperty('mainColor', new Color(255, 255, 255, 255));

        this._mesh = new Mesh();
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

    public applyConfig(config: IGameConfig): void {
        this._config = config;
        this._forceRebuild = true;
    }

    public sync(
        contestants: readonly ContestantState[],
        camTargetX?: number,
        camTargetZ?: number,
        renderAlpha: number = 1.0,
        cullBounds?: CameraCullBounds,
        playerStreakActive: boolean = false
    ): void {
        const a = renderAlpha < 0 ? 0 : renderAlpha > 1 ? 1 : renderAlpha;
        const useCull = camTargetX !== undefined && camTargetZ !== undefined;
        const halfX = cullBounds ? cullBounds.halfX : CULL_HALF_X;
        const northZ = cullBounds ? cullBounds.northZ : CULL_NORTH_Z;
        const southZ = cullBounds ? cullBounds.southZ : CULL_SOUTH_Z;
        const vis = this._visibleScratch;
        vis.length = 0;

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            if (!c.alive || !c.outside || c.trailPoints.length < 1) continue;
            if (useCull && c.isBot && !this._isTrailNearCamera(c, camTargetX!, camTargetZ!, halfX, northZ, southZ)) {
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

        let dirty = this._forceRebuild || vis.length !== this._lastVisibleCount || !this._meshNode.active;
        if (!dirty) {
            for (let i = 0; i < vis.length; i++) {
                const c = vis[i];
                const sig = this._lastSigs[i];
                const hx = c.prevX + (c.x - c.prevX) * a;
                const hz = c.prevZ + (c.z - c.prevZ) * a;
                const boosted = c.wallBoosting || c.speedOrbTimer > 0 || (!c.isBot && playerStreakActive);
                const movedSq = (hx - sig.headX) * (hx - sig.headX) + (hz - sig.headZ) * (hz - sig.headZ);
                if (
                    sig.id !== c.id ||
                    sig.pointCount !== c.trailPoints.length ||
                    sig.themeId !== c.territoryTheme.id ||
                    sig.boosted !== boosted ||
                    movedSq > 0.0025
                ) {
                    dirty = true;
                    break;
                }
            }
        }

        if (!dirty) return;

        this._lastVisibleCount = vis.length;
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            const hx = c.prevX + (c.x - c.prevX) * a;
            const hz = c.prevZ + (c.z - c.prevZ) * a;
            const boosted = c.wallBoosting || c.speedOrbTimer > 0 || (!c.isBot && playerStreakActive);
            if (i >= this._lastSigs.length) {
                this._lastSigs.push({
                    id: c.id,
                    themeId: c.territoryTheme.id,
                    pointCount: c.trailPoints.length,
                    headX: hx,
                    headZ: hz,
                    boosted,
                });
            } else {
                const sig = this._lastSigs[i];
                sig.id = c.id;
                sig.themeId = c.territoryTheme.id;
                sig.pointCount = c.trailPoints.length;
                sig.headX = hx;
                sig.headZ = hz;
                sig.boosted = boosted;
            }
        }
        this._forceRebuild = false;

        let totalRawPts = 0;
        for (let i = 0; i < vis.length; i++) {
            totalRawPts += vis[i].trailPoints.length + 1;
        }
        const maxPointsBudget = Math.floor(MAX_VERTS / 4) - vis.length * 2;
        const pointStride = totalRawPts > maxPointsBudget ? Math.ceil(totalRawPts / Math.max(1, maxPointsBudget)) : 1;

        let vCount = 0;
        let iCount = 0;
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;

        const baseHalfW = this._config.TRAIL_HALF_WIDTH;
        const inv255 = 1 / 255;

        // Pass 1: All outer juice ribbons (y = 0.075)
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            const boosted = c.wallBoosting || c.speedOrbTimer > 0 || (!c.isBot && playerStreakActive);
            const halfW = boosted ? baseHalfW * 1.15 : baseHalfW;
            const hx = c.prevX + (c.x - c.prevX) * a;
            const hz = c.prevZ + (c.z - c.prevZ) * a;
            const tc = c.territoryTheme.trailColor;
            const res = this._appendRibbon(
                c,
                hx,
                hz,
                halfW,
                0.075,
                tc.r * inv255,
                tc.g * inv255,
                tc.b * inv255,
                (boosted ? 236 : 216) * inv255,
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
            // Smooth rounded head cap so the juice trail merges seamlessly beneath the character
            const cap = this._appendCap(hx, hz, halfW, 0.076, tc.r * inv255, tc.g * inv255, tc.b * inv255, (boosted ? 236 : 216) * inv255, vCount, iCount);
            vCount = cap.vCount;
            iCount = cap.iCount;
        }

        // Pass 2: All white/gold glossy center streaks strictly on top (y = 0.092)
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            const isGoldFever = !c.isBot && playerStreakActive;
            const boosted = c.wallBoosting || c.speedOrbTimer > 0 || isGoldFever;
            const glossW = baseHalfW * (boosted ? 0.48 : 0.36);
            const hx = c.prevX + (c.x - c.prevX) * a;
            const hz = c.prevZ + (c.z - c.prevZ) * a;
            const res = this._appendRibbon(
                c,
                hx,
                hz,
                glossW,
                0.092,
                1.0,
                isGoldFever ? 0.94 : 1.0,
                isGoldFever ? 0.62 : 1.0,
                (boosted ? 208 : 148) * inv255,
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

        const boundPad = baseHalfW * 1.25;
        this._minPos.set(minX - boundPad, 0.05, minZ - boundPad);
        this._maxPos.set(maxX + boundPad, 0.14, maxZ + boundPad);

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

    private _isTrailNearCamera(
        c: ContestantState,
        camX: number,
        camZ: number,
        halfX: number,
        northZ: number,
        southZ: number
    ): boolean {
        const dxH = c.x - camX;
        const dzH = c.z - camZ;
        if (Math.abs(dxH) <= halfX && dzH >= northZ && dzH <= southZ) {
            return true;
        }
        const pts = c.trailPoints;
        const len = pts.length;
        const step = len > 16 ? 4 : 1;
        for (let i = 0; i < len; i += step) {
            const dx = pts[i].x - camX;
            const dz = pts[i].z - camZ;
            if (Math.abs(dx) <= halfX && dz >= northZ && dz <= southZ) {
                return true;
            }
        }
        return false;
    }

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
        headX: number,
        headZ: number,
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
            !last || (headX - last.x) * (headX - last.x) + (headZ - last.z) * (headZ - last.z) > 0.002;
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
            const prevX = prevIdx < rawLen ? pts[prevIdx].x : headX;
            const prevZ = prevIdx < rawLen ? pts[prevIdx].z : headZ;
            const nextX = nextIdx < rawLen ? pts[nextIdx].x : headX;
            const nextZ = nextIdx < rawLen ? pts[nextIdx].z : headZ;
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
            const cx = i < rawLen ? pts[i].x : headX;
            const cz = i < rawLen ? pts[i].z : headZ;

            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cz < minZ) minZ = cz;
            if (cz > maxZ) maxZ = cz;

            const pOff = vCount * 3;
            positions[pOff] = cx + px;
            positions[pOff + 1] = y;
            positions[pOff + 2] = cz + pz;
            positions[pOff + 3] = cx - px;
            positions[pOff + 4] = y;
            positions[pOff + 5] = cz - pz;

            const cOff = vCount * 4;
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

        for (let seg = 0; seg < emittedPts - 1; seg++) {
            const vA = baseVert + seg * 2;
            const vB = vA + 1;
            const vC = vA + 2;
            const vD = vA + 3;

            const ax = positions[vA * 3];
            const az = positions[vA * 3 + 2];
            const bx = positions[vB * 3];
            const bz = positions[vB * 3 + 2];
            const cx = positions[vC * 3];
            const cz = positions[vC * 3 + 2];
            const dx = positions[vD * 3];
            const dz = positions[vD * 3 + 2];

            // Guarantee +Y upward winding even on sharp hairpin bends / wall deflections so backface culling never pokes holes
            const ny1 = (cz - az) * (bx - ax) - (cx - ax) * (bz - az);
            if (ny1 >= 0) {
                indices[iCount++] = vA;
                indices[iCount++] = vC;
                indices[iCount++] = vB;
            } else {
                indices[iCount++] = vA;
                indices[iCount++] = vB;
                indices[iCount++] = vC;
            }

            const ny2 = (cz - bz) * (dx - bx) - (cx - bx) * (dz - bz);
            if (ny2 >= 0) {
                indices[iCount++] = vB;
                indices[iCount++] = vC;
                indices[iCount++] = vD;
            } else {
                indices[iCount++] = vB;
                indices[iCount++] = vD;
                indices[iCount++] = vC;
            }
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

    private _appendCap(
        cx: number,
        cz: number,
        radius: number,
        y: number,
        r: number,
        g: number,
        b: number,
        a: number,
        startVert: number,
        startIdx: number
    ): { vCount: number; iCount: number } {
        const segs = 10;
        const out = this._capOut;
        if (startVert + segs + 1 > MAX_VERTS || startIdx + segs * 3 > MAX_INDICES) {
            out.vCount = startVert;
            out.iCount = startIdx;
            return out;
        }
        const positions = this._positions;
        const colors = this._colors;
        const indices = this._indices;
        const cosT = this._capCos;
        const sinT = this._capSin;
        let v = startVert;
        let idx = startIdx;
        const centerV = v++;
        positions[centerV * 3] = cx;
        positions[centerV * 3 + 1] = y;
        positions[centerV * 3 + 2] = cz;
        colors[centerV * 4] = r;
        colors[centerV * 4 + 1] = g;
        colors[centerV * 4 + 2] = b;
        colors[centerV * 4 + 3] = a;
        for (let s = 0; s < segs; s++) {
            const pv = v++;
            positions[pv * 3] = cx + cosT[s] * radius;
            positions[pv * 3 + 1] = y;
            positions[pv * 3 + 2] = cz + sinT[s] * radius;
            colors[pv * 4] = r;
            colors[pv * 4 + 1] = g;
            colors[pv * 4 + 2] = b;
            colors[pv * 4 + 3] = a;
        }
        for (let s = 0; s < segs; s++) {
            const next = s + 1 < segs ? s + 1 : 0;
            indices[idx++] = centerV;
            indices[idx++] = centerV + 1 + next;
            indices[idx++] = centerV + 1 + s;
        }
        out.vCount = v;
        out.iCount = idx;
        return out;
    }

    public destroy(): void {
        this.reset();
        this._mesh.destroy();
        this._material.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
