import { Color, Material, Mesh, MeshRenderer, Node, Vec3, utils } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, Vec2XZ } from '../core/GameSimulation';
import { CameraCullBounds } from './CameraFollowController';

const MAX_VERTS = 12288;
const MAX_INDICES = 36864;
const MAX_CLEAN_PTS = 1024;
const CAP_SEGS = 8;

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
 * Renders ALL visible contestants' glossy 3D fruit-juice trails (outer ribbon + white/gold center gloss)
 * in ONE single draw call using a pre-allocated dynamic Mesh (`createDynamicMesh` + `updateSubMesh`).
 *
 * Geometry guarantees (zero broken/shattered trails on bots or player):
 * - Deduplicates micro-segments & trims any trail points ahead of fractional `renderAlpha` head
 *   so interpolated trail tips NEVER fold 180° backwards into bowties!
 * - Builds clean per-segment quads with strictly +Y upward winding plus outer-bend round wedge fans,
 *   eliminating sharp-turn bowtie cracks & interior semi-transparent overdraw seams completely.
 * - Non-overlapping forward head semi-cap & backward tail semi-cap anchor seamlessly into territory & fruit.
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
    private readonly _cleanX: Float32Array = new Float32Array(MAX_CLEAN_PTS);
    private readonly _cleanZ: Float32Array = new Float32Array(MAX_CLEAN_PTS);
    private readonly _minPos: Vec3 = new Vec3(-1, 0, -1);
    private readonly _maxPos: Vec3 = new Vec3(1, 0.2, 1);

    private readonly _visibleScratch: ContestantState[] = [];
    private readonly _lastSigs: CachedTrailSig[] = [];
    private readonly _appendOut = {
        vCount: 0,
        iCount: 0,
        hasBounds: false,
        minX: 0,
        maxX: 0,
        minZ: 0,
        maxZ: 0,
    };
    private _lastVisibleCount: number = 0;
    private _forceRebuild: boolean = true;

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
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
                    movedSq > 0.0016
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
        const maxPointsBudget = Math.floor(MAX_VERTS / 12) - vis.length * 4;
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
            const halfW = boosted ? baseHalfW * 1.14 : baseHalfW;
            const hx = c.prevX + (c.x - c.prevX) * a;
            const hz = c.prevZ + (c.z - c.prevZ) * a;
            const tc = c.territoryTheme.trailColor;
            const res = this._appendSmoothRibbon(
                c,
                hx,
                hz,
                halfW,
                0.075,
                tc.r * inv255,
                tc.g * inv255,
                tc.b * inv255,
                (boosted ? 252 : 244) * inv255,
                pointStride,
                true,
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

        // Pass 2: All white/gold glossy center streaks strictly on top (y = 0.092)
        for (let i = 0; i < vis.length; i++) {
            const c = vis[i];
            const isGoldFever = !c.isBot && playerStreakActive;
            const boosted = c.wallBoosting || c.speedOrbTimer > 0 || isGoldFever;
            const glossW = baseHalfW * (boosted ? 0.46 : 0.34);
            const hx = c.prevX + (c.x - c.prevX) * a;
            const hz = c.prevZ + (c.z - c.prevZ) * a;
            const res = this._appendSmoothRibbon(
                c,
                hx,
                hz,
                glossW,
                0.092,
                1.0,
                isGoldFever ? 0.94 : 1.0,
                isGoldFever ? 0.62 : 1.0,
                (boosted ? 205 : 156) * inv255,
                pointStride,
                false,
                vCount,
                iCount
            );
            vCount = res.vCount;
            iCount = res.iCount;
        }

        if (iCount < 3 || vCount < 3 || !Number.isFinite(minX)) {
            this._meshNode.active = false;
            return;
        }

        const boundPad = baseHalfW * 1.4;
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

    /**
     * Builds a clean, strictly forward-moving polyline into `_cleanX/_cleanZ`:
     * - Drops micro-steps (< 0.08u) that cause degenerate normal spikes
     * - Trims trailing sim points ahead of fractional `renderAlpha` head so tips NEVER fold backwards
     */
    private _buildCleanPolyline(pts: readonly Vec2XZ[], headX: number, headZ: number, stride: number): number {
        const rawLen = pts.length;
        if (rawLen === 0) return 0;

        const cx = this._cleanX;
        const cz = this._cleanZ;
        let count = 0;
        cx[0] = pts[0].x;
        cz[0] = pts[0].z;
        count = 1;

        const minSegSq = 0.08 * 0.08;
        for (let i = stride; i < rawLen && count < MAX_CLEAN_PTS - 2; i += stride) {
            const px = pts[i].x;
            const pz = pts[i].z;
            const dx = px - cx[count - 1];
            const dz = pz - cz[count - 1];
            if (dx * dx + dz * dz >= minSegSq) {
                cx[count] = px;
                cz[count] = pz;
                count++;
            }
        }
        // Ensure the last raw point is considered before head trimming
        if (rawLen > 1 && count < MAX_CLEAN_PTS - 2) {
            const lp = pts[rawLen - 1];
            const dx = lp.x - cx[count - 1];
            const dz = lp.z - cz[count - 1];
            if (dx * dx + dz * dz >= minSegSq) {
                cx[count] = lp.x;
                cz[count] = lp.z;
                count++;
            }
        }

        // Trim any final point(s) that lie AHEAD of the fractional-alpha interpolated head!
        while (count >= 2) {
            const lx = cx[count - 1];
            const lz = cz[count - 1];
            const px = cx[count - 2];
            const pz = cz[count - 2];
            const segX = lx - px;
            const segZ = lz - pz;
            const toHeadX = headX - lx;
            const toHeadZ = headZ - lz;
            if (toHeadX * segX + toHeadZ * segZ < 0) {
                count--;
            } else {
                break;
            }
        }

        // Append interpolated head cleanly
        const lastDx = headX - cx[count - 1];
        const lastDz = headZ - cz[count - 1];
        const lastDistSq = lastDx * lastDx + lastDz * lastDz;
        if (lastDistSq >= 0.0016) {
            cx[count] = headX;
            cz[count] = headZ;
            count++;
        } else if (count >= 2) {
            cx[count - 1] = headX;
            cz[count - 1] = headZ;
        }

        return count;
    }

    private _appendSmoothRibbon(
        c: ContestantState,
        headX: number,
        headZ: number,
        halfW: number,
        y: number,
        r: number,
        g: number,
        b: number,
        a: number,
        stride: number,
        addCaps: boolean,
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
        const out = this._appendOut;
        out.vCount = startVert;
        out.iCount = startIdx;
        out.hasBounds = false;

        const n = this._buildCleanPolyline(c.trailPoints, headX, headZ, stride);
        if (n < 2) return out;

        const cx = this._cleanX;
        const cz = this._cleanZ;
        const pos = this._positions;
        const col = this._colors;
        const idx = this._indices;

        let v = startVert;
        let ic = startIdx;
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;

        const pushVert = (vx: number, vz: number): number => {
            const vi = v++;
            const po = vi * 3;
            pos[po] = vx;
            pos[po + 1] = y;
            pos[po + 2] = vz;
            const co = vi * 4;
            col[co] = r;
            col[co + 1] = g;
            col[co + 2] = b;
            col[co + 3] = a;
            if (vx < minX) minX = vx;
            if (vx > maxX) maxX = vx;
            if (vz < minZ) minZ = vz;
            if (vz > maxZ) maxZ = vz;
            return vi;
        };

        // Track previous segment tangent & endpoint vertices for smooth outer-corner round wedges
        let hasPrevSeg = false;
        let prevTx = 0;
        let prevTz = 0;
        let prevRightV = -1;
        let prevLeftV = -1;
        let firstTx = 0;
        let firstTz = 0;

        for (let i = 0; i < n - 1; i++) {
            const x0 = cx[i];
            const z0 = cz[i];
            const x1 = cx[i + 1];
            const z1 = cz[i + 1];
            const ddx = x1 - x0;
            const ddz = z1 - z0;
            const lenSq = ddx * ddx + ddz * ddz;
            if (lenSq < 1e-8) continue;

            // Budget guard: 4 verts + 6 indices for quad + up to 6 verts + 15 indices for corner fan
            if (v + 12 > MAX_VERTS || ic + 24 > MAX_INDICES) break;

            const invLen = 1 / Math.sqrt(lenSq);
            const tx = ddx * invLen;
            const tz = ddz * invLen;
            // Right-hand side vector in XZ (+Y up): P = (-tz, tx)
            const px = -tz * halfW;
            const pz = tx * halfW;

            const vR0 = pushVert(x0 + px, z0 + pz);
            const vL0 = pushVert(x0 - px, z0 - pz);
            const vR1 = pushVert(x1 + px, z1 + pz);
            const vL1 = pushVert(x1 - px, z1 - pz);

            // Strictly +Y upward winding: (vR0, vR1, vL0) & (vL0, vR1, vL1)
            idx[ic++] = vR0;
            idx[ic++] = vR1;
            idx[ic++] = vL0;
            idx[ic++] = vL0;
            idx[ic++] = vR1;
            idx[ic++] = vL1;

            if (!hasPrevSeg) {
                firstTx = tx;
                firstTz = tz;
            } else {
                // Fill ONLY the outer bend wedge around (x0, z0) so curved trails are silky with zero overdraw!
                const crossY = prevTz * tx - prevTx * tz;
                const dot = Math.max(-1, Math.min(1, prevTx * tx + prevTz * tz));
                if (dot < 0.996 && Math.abs(crossY) > 1e-4) {
                    const bendAngle = Math.acos(dot);
                    const arcSteps = bendAngle > 1.0 ? 4 : bendAngle > 0.4 ? 2 : 1;
                    const vCenter = pushVert(x0, z0);

                    if (crossY > 0) {
                        // Turning left (e.g. East -> North) -> right edge (+P) is on the OUTER side
                        const a0 = Math.atan2(prevTx, -prevTz);
                        const a1 = Math.atan2(tx, -tz);
                        let da = a1 - a0;
                        while (da > Math.PI) da -= Math.PI * 2;
                        while (da < -Math.PI) da += Math.PI * 2;
                        let prevArcV = prevRightV;
                        for (let s = 1; s < arcSteps; s++) {
                            const ang = a0 + (da * s) / arcSteps;
                            const midV = pushVert(x0 + Math.cos(ang) * halfW, z0 + Math.sin(ang) * halfW);
                            idx[ic++] = vCenter;
                            idx[ic++] = prevArcV;
                            idx[ic++] = midV;
                            prevArcV = midV;
                        }
                        idx[ic++] = vCenter;
                        idx[ic++] = prevArcV;
                        idx[ic++] = vR0;
                    } else {
                        // Turning right (e.g. East -> South) -> left edge (-P) is on the OUTER side
                        const a0 = Math.atan2(-prevTx, prevTz);
                        const a1 = Math.atan2(-tx, tz);
                        let da = a1 - a0;
                        while (da > Math.PI) da -= Math.PI * 2;
                        while (da < -Math.PI) da += Math.PI * 2;
                        let prevArcV = prevLeftV;
                        for (let s = 1; s < arcSteps; s++) {
                            const ang = a0 + (da * s) / arcSteps;
                            const midV = pushVert(x0 + Math.cos(ang) * halfW, z0 + Math.sin(ang) * halfW);
                            idx[ic++] = vCenter;
                            idx[ic++] = midV;
                            idx[ic++] = prevArcV;
                            prevArcV = midV;
                        }
                        idx[ic++] = vCenter;
                        idx[ic++] = vL0;
                        idx[ic++] = prevArcV;
                    }
                }
            }

            hasPrevSeg = true;
            prevTx = tx;
            prevTz = tz;
            prevRightV = vR1;
            prevLeftV = vL1;
        }

        // Non-overlapping semi-circle caps at head (+forward) and tail (-backward)
        if (addCaps && hasPrevSeg && v + (CAP_SEGS + 2) * 2 <= MAX_VERTS && ic + CAP_SEGS * 6 <= MAX_INDICES) {
            // Head forward semi-cap around (cx[n-1], cz[n-1]) from Right (+P) -> Forward (+T) -> Left (-P)
            const hxEnd = cx[n - 1];
            const hzEnd = cz[n - 1];
            const headCenter = pushVert(hxEnd, hzEnd);
            const startAng = Math.atan2(prevTx, -prevTz);
            let prevCapV = pushVert(hxEnd - prevTz * halfW, hzEnd + prevTx * halfW);
            for (let s = 1; s <= CAP_SEGS; s++) {
                // Sweep -PI from +P through +T to -P (in XZ where +Z is down/south, -PI goes through +T)
                const frac = s / CAP_SEGS;
                const ang = startAng - frac * Math.PI;
                const nextV = pushVert(hxEnd + Math.cos(ang) * halfW, hzEnd + Math.sin(ang) * halfW);
                idx[ic++] = headCenter;
                idx[ic++] = prevCapV;
                idx[ic++] = nextV;
                prevCapV = nextV;
            }

            // Tail backward semi-cap around (cx[0], cz[0]) from Left (-P) -> Backward (-T) -> Right (+P)
            const txStart = cx[0];
            const tzStart = cz[0];
            const tailCenter = pushVert(txStart, tzStart);
            const tailAng0 = Math.atan2(-firstTx, firstTz);
            let prevTailV = pushVert(txStart + firstTz * halfW, tzStart - firstTx * halfW);
            for (let s = 1; s <= CAP_SEGS; s++) {
                const frac = s / CAP_SEGS;
                const ang = tailAng0 - frac * Math.PI;
                const nextV = pushVert(txStart + Math.cos(ang) * halfW, tzStart + Math.sin(ang) * halfW);
                idx[ic++] = tailCenter;
                idx[ic++] = prevTailV;
                idx[ic++] = nextV;
                prevTailV = nextV;
            }
        }

        out.vCount = v;
        out.iCount = ic;
        out.hasBounds = hasPrevSeg && Number.isFinite(minX);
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
