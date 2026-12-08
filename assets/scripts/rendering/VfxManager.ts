import { Color, Material, Mesh, MeshRenderer, Node, Vec3, utils } from 'cc';
import { RGB } from '../config/FruitCatalog';
import { GraphicsQuality } from '../data/PlayerProgressStore';
import { CameraCullBounds } from './CameraFollowController';

interface ParticleItem {
    active: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
    startScale: number;
    gravity: number;
    r: number;
    g: number;
    b: number;
}

interface RingItem {
    active: boolean;
    x: number;
    z: number;
    life: number;
    maxLife: number;
    maxScale: number;
    r: number;
    g: number;
    b: number;
    baseAlpha: number;
}

const MAX_PARTICLES = 48;
const MAX_RINGS = 10;
const RING_SEGS = 20;
// Octahedron: 6 verts, 8 tris = 24 indices per particle
const MAX_PARTICLE_VERTS = MAX_PARTICLES * 6;
const MAX_PARTICLE_INDICES = MAX_PARTICLES * 24;
// Ring: (RING_SEGS + 1) * 2 verts, RING_SEGS * 6 indices per ring
const MAX_RING_VERTS = MAX_RINGS * (RING_SEGS + 1) * 2;
const MAX_RING_INDICES = MAX_RINGS * RING_SEGS * 6;

const DEFAULT_CULL_HALF_X = 32;
const DEFAULT_CULL_NORTH_Z = -30;
const DEFAULT_CULL_SOUTH_Z = 18;
const WHITE_RGB: RGB = { r: 255, g: 255, b: 255 };
const GOLD_SPARK_RGB: RGB = { r: 255, g: 242, b: 120 };
const AQUA_SPARK_RGB: RGB = { r: 108, g: 240, b: 255 };
const CLOUD_RGB: RGB = { r: 255, g: 252, b: 248 };

/**
 * Fully batched 2-draw-call 3D VFX system for Fruitopia 2.0:
 * - ALL 48 particles render in ONE dynamic batched mesh (`VfxParticlesBatch`)
 * - ALL 10 expanding glow rings render in ONE dynamic batched mesh (`VfxRingsBatch`) with smooth alpha fade-out
 * - FPS-independent exponential drag (`Math.exp(-3.1 * dt)`) and dynamic frustum culling
 * - Eliminates up to 48 draw calls compared to individual per-particle Material instances
 */
export class VfxManager {
    public readonly root: Node;

    private readonly _particleMat: Material;
    private readonly _particleMesh: Mesh;
    private readonly _particleNode: Node;
    private readonly _particleMr: MeshRenderer;
    private readonly _pPos = new Float32Array(MAX_PARTICLE_VERTS * 3);
    private readonly _pCol = new Float32Array(MAX_PARTICLE_VERTS * 4);
    private readonly _pIdx = new Uint16Array(MAX_PARTICLE_INDICES);

    private readonly _ringMat: Material;
    private readonly _ringMesh: Mesh;
    private readonly _ringNode: Node;
    private readonly _ringMr: MeshRenderer;
    private readonly _rPos = new Float32Array(MAX_RING_VERTS * 3);
    private readonly _rCol = new Float32Array(MAX_RING_VERTS * 4);
    private readonly _rIdx = new Uint16Array(MAX_RING_INDICES);
    private readonly _ringCos = new Float32Array(RING_SEGS + 1);
    private readonly _ringSin = new Float32Array(RING_SEGS + 1);

    private readonly _minPos = new Vec3(-1, 0, -1);
    private readonly _maxPos = new Vec3(1, 2, 1);

    private readonly _particles: ParticleItem[] = [];
    private readonly _rings: RingItem[] = [];

    private _particleCursor: number = 0;
    private _ringCursor: number = 0;
    private _camX: number = 0;
    private _camZ: number = 0;
    private _cullHalfX: number = DEFAULT_CULL_HALF_X;
    private _cullNorthZ: number = DEFAULT_CULL_NORTH_Z;
    private _cullSouthZ: number = DEFAULT_CULL_SOUTH_Z;
    private _hasCamFocus: boolean = false;
    private _densityScale: number = 1.0;

    constructor(parent: Node) {
        this.root = new Node('VfxPoolRoot');
        parent.addChild(this.root);

        for (let s = 0; s <= RING_SEGS; s++) {
            const ang = (s / RING_SEGS) * Math.PI * 2;
            this._ringCos[s] = Math.cos(ang);
            this._ringSin[s] = Math.sin(ang);
        }

        // Batch 1: Particles (single vertex-colored unlit transparent material)
        this._particleMat = new Material();
        this._particleMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1,
            defines: { USE_VERTEX_COLOR: true },
        });
        this._particleMat.setProperty('mainColor', new Color(255, 255, 255, 255));

        this._particleMesh = new Mesh();
        utils.MeshUtils.createDynamicMesh(
            0,
            {
                positions: new Float32Array(9),
                colors: new Float32Array(12),
                indices16: new Uint16Array([0, 1, 2]),
                minPos: new Vec3(-1, 0, -1),
                maxPos: new Vec3(1, 2, 1),
            },
            this._particleMesh,
            {
                maxSubMeshes: 1,
                maxSubMeshVertices: MAX_PARTICLE_VERTS,
                maxSubMeshIndices: MAX_PARTICLE_INDICES,
            }
        );

        this._particleNode = new Node('VfxParticlesBatch');
        this._particleMr = this._particleNode.addComponent(MeshRenderer);
        this._particleMr.mesh = this._particleMesh;
        this._particleMr.setMaterial(this._particleMat, 0);
        this._particleNode.active = false;
        this.root.addChild(this._particleNode);

        // Batch 2: Expanding glow rings (single vertex-colored unlit transparent material with smooth fade)
        this._ringMat = new Material();
        this._ringMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1,
            defines: { USE_VERTEX_COLOR: true },
        });
        this._ringMat.setProperty('mainColor', new Color(255, 255, 255, 255));

        this._ringMesh = new Mesh();
        utils.MeshUtils.createDynamicMesh(
            0,
            {
                positions: new Float32Array(9),
                colors: new Float32Array(12),
                indices16: new Uint16Array([0, 1, 2]),
                minPos: new Vec3(-1, 0, -1),
                maxPos: new Vec3(1, 0.3, 1),
            },
            this._ringMesh,
            {
                maxSubMeshes: 1,
                maxSubMeshVertices: MAX_RING_VERTS,
                maxSubMeshIndices: MAX_RING_INDICES,
            }
        );

        this._ringNode = new Node('VfxRingsBatch');
        this._ringMr = this._ringNode.addComponent(MeshRenderer);
        this._ringMr.mesh = this._ringMesh;
        this._ringMr.setMaterial(this._ringMat, 0);
        this._ringNode.active = false;
        this.root.addChild(this._ringNode);

        for (let i = 0; i < MAX_PARTICLES; i++) {
            this._particles.push({
                active: false,
                x: 0,
                y: 0,
                z: 0,
                vx: 0,
                vy: 0,
                vz: 0,
                life: 0,
                maxLife: 0.6,
                startScale: 1,
                gravity: 16,
                r: 1,
                g: 1,
                b: 1,
            });
        }

        for (let i = 0; i < MAX_RINGS; i++) {
            this._rings.push({
                active: false,
                x: 0,
                z: 0,
                life: 0,
                maxLife: 0.5,
                maxScale: 3.5,
                r: 1,
                g: 1,
                b: 1,
                baseAlpha: 0.78,
            });
        }
    }

    public setQuality(quality: GraphicsQuality): void {
        this._densityScale = quality === 'lite' ? 0.5 : quality === 'balanced' ? 0.78 : 1.0;
    }

    public setCameraFocus(x: number, z: number, cullBounds?: CameraCullBounds): void {
        this._camX = x;
        this._camZ = z;
        if (cullBounds) {
            this._cullHalfX = cullBounds.halfX;
            this._cullNorthZ = cullBounds.northZ;
            this._cullSouthZ = cullBounds.southZ;
        }
        this._hasCamFocus = true;
    }

    private _isVisible(x: number, z: number): boolean {
        if (!this._hasCamFocus) return true;
        const dx = x - this._camX;
        const dz = z - this._camZ;
        return Math.abs(dx) <= this._cullHalfX && dz >= this._cullNorthZ && dz <= this._cullSouthZ;
    }

    private _acquireRing(): RingItem {
        const rings = this._rings;
        const len = rings.length;
        for (let i = 0; i < len; i++) {
            const idx = (this._ringCursor + i) % len;
            if (!rings[idx].active) {
                this._ringCursor = (idx + 1) % len;
                return rings[idx];
            }
        }
        const picked = rings[this._ringCursor];
        this._ringCursor = (this._ringCursor + 1) % len;
        return picked;
    }

    private _acquireParticle(): ParticleItem {
        const particles = this._particles;
        const len = particles.length;
        for (let i = 0; i < len; i++) {
            const idx = (this._particleCursor + i) % len;
            if (!particles[idx].active) {
                this._particleCursor = (idx + 1) % len;
                return particles[idx];
            }
        }
        const picked = particles[this._particleCursor];
        this._particleCursor = (this._particleCursor + 1) % len;
        return picked;
    }

    public spawnGlowRing(x: number, z: number, color: RGB, maxScale: number = 3.2): void {
        if (!this._isVisible(x, z)) return;
        const ring = this._acquireRing();
        ring.active = true;
        ring.x = x;
        ring.z = z;
        ring.life = 0.48;
        ring.maxLife = 0.48;
        ring.maxScale = maxScale;
        // Blend softly toward bright pastel white so SPAWN/capture rings look luminous instead of slicing over turf
        ring.r = (color.r * 0.45 + 255 * 0.55) / 255;
        ring.g = (color.g * 0.45 + 255 * 0.55) / 255;
        ring.b = (color.b * 0.45 + 255 * 0.55) / 255;
        ring.baseAlpha = 0.78;
    }

    public spawnCaptureSplash(x: number, z: number, color: RGB, intensity: number = 1.0): void {
        if (!this._isVisible(x, z)) return;
        this.spawnGlowRing(x, z, color, 2.5 + Math.min(2.6, intensity * 1.4));
        if (intensity >= 0.4) {
            this.spawnGlowRing(x, z, WHITE_RGB, 2.0 + Math.min(2.2, intensity * 1.1));
        }
        const rawCount = Math.min(12, Math.max(5, Math.round(5 + intensity * 2.8)));
        const count = Math.max(3, Math.round(rawCount * this._densityScale));
        for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
            const spd = 2.0 + Math.random() * 3.8;
            const sparkle = i % 3 === 0;
            this._spawnParticle(
                x,
                0.32,
                z,
                Math.cos(ang) * spd,
                sparkle ? 5.2 + Math.random() * 2.5 : 3.8 + Math.random() * 2.8,
                Math.sin(ang) * spd,
                sparkle ? (i % 2 === 0 ? WHITE_RGB : GOLD_SPARK_RGB) : color,
                sparkle ? 0.55 + Math.random() * 0.35 : 0.72 + Math.random() * 0.45,
                0.46 + Math.random() * 0.22,
                sparkle ? 12 : 16
            );
        }
    }

    public spawnWallSpark(x: number, z: number, headingAngle: number): void {
        if (!this._isVisible(x, z)) return;
        const back = headingAngle + Math.PI + (Math.random() - 0.5) * 0.7;
        const spd = 1.8 + Math.random() * 2.4;
        this._spawnParticle(
            x,
            0.22,
            z,
            Math.cos(back) * spd,
            1.6 + Math.random() * 1.4,
            Math.sin(back) * spd,
            Math.random() < 0.55 ? AQUA_SPARK_RGB : GOLD_SPARK_RGB,
            0.42 + Math.random() * 0.25,
            0.26 + Math.random() * 0.12,
            7
        );
    }

    public spawnOrbBurst(x: number, z: number, color: RGB): void {
        if (!this._isVisible(x, z)) return;
        this.spawnGlowRing(x, z, color, 3.6);
        const count = Math.max(4, Math.round(10 * this._densityScale));
        for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2;
            const spd = 2.6 + Math.random() * 2.8;
            this._spawnParticle(
                x,
                0.45,
                z,
                Math.cos(ang) * spd,
                4.4 + Math.random() * 2.4,
                Math.sin(ang) * spd,
                i % 2 === 0 ? color : WHITE_RGB,
                0.62,
                0.44,
                14
            );
        }
    }

    public spawnEliminationBurst(x: number, z: number, color: RGB): void {
        if (!this._isVisible(x, z)) return;
        this.spawnGlowRing(x, z, WHITE_RGB, 3.8);
        const count = Math.max(6, Math.round(14 * this._densityScale));
        for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
            const isCloud = i < 4;
            const spd = isCloud ? 1.4 + Math.random() * 1.8 : 3.0 + Math.random() * 4.2;
            this._spawnParticle(
                x,
                0.5,
                z,
                Math.cos(ang) * spd,
                isCloud ? 2.2 + Math.random() * 1.4 : 4.5 + Math.random() * 3.4,
                Math.sin(ang) * spd,
                isCloud ? CLOUD_RGB : color,
                isCloud ? 1.3 : 0.82,
                isCloud ? 0.54 : 0.6,
                isCloud ? 4.5 : 17
            );
        }
    }

    public update(dt: number): void {
        const drag = Math.exp(-3.1 * dt);

        // 1. Update & batch all active particles into 1 draw call
        let pv = 0;
        let pi = 0;
        let pMinX = Number.POSITIVE_INFINITY;
        let pMaxX = Number.NEGATIVE_INFINITY;
        let pMinY = Number.POSITIVE_INFINITY;
        let pMaxY = Number.NEGATIVE_INFINITY;
        let pMinZ = Number.POSITIVE_INFINITY;
        let pMaxZ = Number.NEGATIVE_INFINITY;

        const pPos = this._pPos;
        const pCol = this._pCol;
        const pIdx = this._pIdx;

        for (let i = 0; i < this._particles.length; i++) {
            const p = this._particles[i];
            if (!p.active) continue;
            p.life -= dt;
            if (p.life <= 0) {
                p.active = false;
                continue;
            }

            p.vy -= p.gravity * dt;
            p.x += p.vx * dt;
            p.y = Math.max(0.08, p.y + p.vy * dt);
            p.z += p.vz * dt;
            p.vx *= drag;
            p.vz *= drag;

            const t = p.life / p.maxLife;
            const rad = 0.24 * p.startScale * Math.max(0.14, t);
            const alpha = Math.min(1, t * 2.2);

            if (p.x - rad < pMinX) pMinX = p.x - rad;
            if (p.x + rad > pMaxX) pMaxX = p.x + rad;
            if (p.y - rad < pMinY) pMinY = p.y - rad;
            if (p.y + rad > pMaxY) pMaxY = p.y + rad;
            if (p.z - rad < pMinZ) pMinZ = p.z - rad;
            if (p.z + rad > pMaxZ) pMaxZ = p.z + rad;

            // Emit 6-vertex octahedron
            const base = pv;
            let o = pv * 3;
            pPos[o++] = p.x; pPos[o++] = p.y + rad; pPos[o++] = p.z;
            pPos[o++] = p.x + rad; pPos[o++] = p.y; pPos[o++] = p.z;
            pPos[o++] = p.x; pPos[o++] = p.y; pPos[o++] = p.z + rad;
            pPos[o++] = p.x - rad; pPos[o++] = p.y; pPos[o++] = p.z;
            pPos[o++] = p.x; pPos[o++] = p.y; pPos[o++] = p.z - rad;
            pPos[o++] = p.x; pPos[o++] = p.y - rad; pPos[o++] = p.z;

            let c = pv * 4;
            for (let k = 0; k < 6; k++) {
                pCol[c++] = p.r;
                pCol[c++] = p.g;
                pCol[c++] = p.b;
                pCol[c++] = alpha;
            }

            pIdx[pi++] = base; pIdx[pi++] = base + 2; pIdx[pi++] = base + 1;
            pIdx[pi++] = base; pIdx[pi++] = base + 3; pIdx[pi++] = base + 2;
            pIdx[pi++] = base; pIdx[pi++] = base + 4; pIdx[pi++] = base + 3;
            pIdx[pi++] = base; pIdx[pi++] = base + 1; pIdx[pi++] = base + 4;
            pIdx[pi++] = base + 5; pIdx[pi++] = base + 1; pIdx[pi++] = base + 2;
            pIdx[pi++] = base + 5; pIdx[pi++] = base + 2; pIdx[pi++] = base + 3;
            pIdx[pi++] = base + 5; pIdx[pi++] = base + 3; pIdx[pi++] = base + 4;
            pIdx[pi++] = base + 5; pIdx[pi++] = base + 4; pIdx[pi++] = base + 1;
            pv += 6;
        }

        if (pi > 0) {
            this._minPos.set(pMinX - 0.5, pMinY - 0.5, pMinZ - 0.5);
            this._maxPos.set(pMaxX + 0.5, pMaxY + 0.5, pMaxZ + 0.5);
            this._particleMesh.updateSubMesh(0, {
                positions: pPos.subarray(0, pv * 3),
                colors: pCol.subarray(0, pv * 4),
                indices16: pIdx.subarray(0, pi),
                minPos: this._minPos,
                maxPos: this._maxPos,
            });
            this._particleMr.onGeometryChanged();
            if (!this._particleNode.active) this._particleNode.active = true;
        } else if (this._particleNode.active) {
            this._particleNode.active = false;
        }

        // 2. Update & batch all active expanding rings into 1 draw call with smooth alpha fade-out
        let rv = 0;
        let ri = 0;
        let rMinX = Number.POSITIVE_INFINITY;
        let rMaxX = Number.NEGATIVE_INFINITY;
        let rMinZ = Number.POSITIVE_INFINITY;
        let rMaxZ = Number.NEGATIVE_INFINITY;

        const rPos = this._rPos;
        const rCol = this._rCol;
        const rIdx = this._rIdx;
        const rCos = this._ringCos;
        const rSin = this._ringSin;

        for (let i = 0; i < this._rings.length; i++) {
            const r = this._rings[i];
            if (!r.active) continue;
            r.life -= dt;
            if (r.life <= 0) {
                r.active = false;
                continue;
            }
            const progress = 1 - r.life / r.maxLife;
            const scale = 0.55 + progress * r.maxScale;
            const innerR = 0.78 * scale;
            const outerR = 1.0 * scale;
            const alpha = r.baseAlpha * (1 - progress) * (1 - progress * 0.35);

            if (r.x - outerR < rMinX) rMinX = r.x - outerR;
            if (r.x + outerR > rMaxX) rMaxX = r.x + outerR;
            if (r.z - outerR < rMinZ) rMinZ = r.z - outerR;
            if (r.z + outerR > rMaxZ) rMaxZ = r.z + outerR;

            const base = rv;
            const y = 0.115;
            for (let s = 0; s <= RING_SEGS; s++) {
                const cs = rCos[s];
                const sn = rSin[s];

                let o = rv * 3;
                rPos[o++] = r.x + cs * innerR;
                rPos[o++] = y;
                rPos[o++] = r.z + sn * innerR;
                rPos[o++] = r.x + cs * outerR;
                rPos[o++] = y;
                rPos[o++] = r.z + sn * outerR;

                let c = rv * 4;
                rCol[c++] = r.r; rCol[c++] = r.g; rCol[c++] = r.b; rCol[c++] = alpha;
                rCol[c++] = r.r; rCol[c++] = r.g; rCol[c++] = r.b; rCol[c++] = alpha;
                rv += 2;
            }

            for (let s = 0; s < RING_SEGS; s++) {
                const a = base + s * 2;
                rIdx[ri++] = a;
                rIdx[ri++] = a + 2;
                rIdx[ri++] = a + 1;
                rIdx[ri++] = a + 1;
                rIdx[ri++] = a + 2;
                rIdx[ri++] = a + 3;
            }
        }

        if (ri > 0) {
            this._minPos.set(rMinX - 0.5, 0.05, rMinZ - 0.5);
            this._maxPos.set(rMaxX + 0.5, 0.25, rMaxZ + 0.5);
            this._ringMesh.updateSubMesh(0, {
                positions: rPos.subarray(0, rv * 3),
                colors: rCol.subarray(0, rv * 4),
                indices16: rIdx.subarray(0, ri),
                minPos: this._minPos,
                maxPos: this._maxPos,
            });
            this._ringMr.onGeometryChanged();
            if (!this._ringNode.active) this._ringNode.active = true;
        } else if (this._ringNode.active) {
            this._ringNode.active = false;
        }
    }

    public clear(): void {
        for (let i = 0; i < this._particles.length; i++) {
            this._particles[i].active = false;
        }
        for (let i = 0; i < this._rings.length; i++) {
            this._rings[i].active = false;
        }
        if (this._particleNode.isValid) this._particleNode.active = false;
        if (this._ringNode.isValid) this._ringNode.active = false;
    }

    private _spawnParticle(
        x: number,
        y: number,
        z: number,
        vx: number,
        vy: number,
        vz: number,
        col: RGB,
        scale: number,
        life: number,
        gravity: number
    ): void {
        const p = this._acquireParticle();
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.life = life;
        p.maxLife = life;
        p.startScale = scale;
        p.gravity = gravity;
        p.r = col.r / 255;
        p.g = col.g / 255;
        p.b = col.b / 255;
    }

    public destroy(): void {
        this._particleMesh.destroy();
        this._particleMat.destroy();
        this._ringMesh.destroy();
        this._ringMat.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
