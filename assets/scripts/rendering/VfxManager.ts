import { Color, Material, Mesh, MeshRenderer, Node, gfx, primitives, utils } from 'cc';
import { RGB } from '../config/FruitCatalog';
import { GraphicsQuality } from '../data/PlayerProgressStore';

interface ParticleItem {
    node: Node;
    mr: MeshRenderer;
    mat: Material;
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
}

interface RingItem {
    node: Node;
    mat: Material;
    active: boolean;
    life: number;
    maxLife: number;
    maxScale: number;
}

const VFX_CULL_HALF_X = 26;
const VFX_CULL_NORTH_Z = -24;
const VFX_CULL_SOUTH_Z = 15;
const WHITE_RGB: RGB = { r: 255, g: 255, b: 255 };
const GOLD_SPARK_RGB: RGB = { r: 255, g: 242, b: 120 };
const AQUA_SPARK_RGB: RGB = { r: 108, g: 240, b: 255 };
const CLOUD_RGB: RGB = { r: 255, g: 252, b: 248 };

/**
 * Lightweight pooled 3D VFX for Fruitopia 2.0:
 * - Capture Sparkle Wave + juice droplet splash (inspired by Paper.io 2 sparkle highlight!)
 * - Wall-Boost turbo sparks trailing behind wall-surfing characters
 * - Orb Pickup / Shield Block celebratory bursts
 * - Elimination puff cloud + fruit burst
 * Respects GraphicsQuality (`high` / `balanced` / `lite`) and offscreen camera culling.
 */
export class VfxManager {
    public readonly root: Node;
    private readonly _sphereMesh: Mesh;
    private readonly _ringMesh: Mesh;
    private readonly _particles: ParticleItem[] = [];
    private readonly _rings: RingItem[] = [];
    private readonly _tmpColor: Color = new Color(255, 255, 255, 255);

    private _particleCursor: number = 0;
    private _ringCursor: number = 0;
    private _camX: number = 0;
    private _camZ: number = 0;
    private _hasCamFocus: boolean = false;
    private _densityScale: number = 1.0;

    constructor(parent: Node) {
        this.root = new Node('VfxPoolRoot');
        parent.addChild(this.root);

        this._sphereMesh = utils.MeshUtils.createMesh(primitives.sphere(0.24, { segments: 7 }));
        this._ringMesh = this._createRingMesh(0.72, 1.0, 20);

        for (let i = 0; i < 42; i++) {
            const node = new Node(`VfxSphere_${i}`);
            const mr = node.addComponent(MeshRenderer);
            mr.mesh = this._sphereMesh;
            const mat = new Material();
            mat.initialize({ effectName: 'builtin-unlit' });
            mat.setProperty('mainColor', new Color(255, 255, 255, 255));
            mr.setMaterial(mat, 0);
            node.active = false;
            this.root.addChild(node);

            this._particles.push({
                node,
                mr,
                mat,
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
            });
        }

        for (let i = 0; i < 8; i++) {
            const node = new Node(`VfxRing_${i}`);
            const mr = node.addComponent(MeshRenderer);
            mr.mesh = this._ringMesh;
            const mat = new Material();
            mat.initialize({ effectName: 'builtin-unlit', technique: 1 });
            mat.setProperty('mainColor', new Color(255, 248, 190, 220));
            mr.setMaterial(mat, 0);
            node.active = false;
            this.root.addChild(node);

            this._rings.push({
                node,
                mat,
                active: false,
                life: 0,
                maxLife: 0.55,
                maxScale: 4.0,
            });
        }
    }

    public setQuality(quality: GraphicsQuality): void {
        this._densityScale = quality === 'lite' ? 0.5 : quality === 'balanced' ? 0.78 : 1.0;
    }

    public setCameraFocus(x: number, z: number): void {
        this._camX = x;
        this._camZ = z;
        this._hasCamFocus = true;
    }

    private _isVisible(x: number, z: number): boolean {
        if (!this._hasCamFocus) return true;
        const dx = x - this._camX;
        const dz = z - this._camZ;
        return Math.abs(dx) <= VFX_CULL_HALF_X && dz >= VFX_CULL_NORTH_Z && dz <= VFX_CULL_SOUTH_Z;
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
        ring.life = 0.5;
        ring.maxLife = 0.5;
        ring.maxScale = maxScale;
        ring.node.active = true;
        ring.node.setPosition(x, 0.12, z);
        ring.node.setScale(0.55, 1, 0.55);
        this._tmpColor.set(color.r, color.g, color.b, 225);
        ring.mat.setProperty('mainColor', this._tmpColor);
    }

    public spawnCaptureSplash(x: number, z: number, color: RGB, intensity: number = 1.0): void {
        if (!this._isVisible(x, z)) return;
        this.spawnGlowRing(x, z, color, 2.5 + Math.min(2.6, intensity * 1.4));
        if (intensity >= 0.4) {
            // Secondary bright white sparkle pulse mimicking Paper.io 2's glossy capture shimmer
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
        for (let i = 0; i < this._particles.length; i++) {
            const p = this._particles[i];
            if (!p.active) continue;
            p.life -= dt;
            if (p.life <= 0) {
                p.active = false;
                p.node.active = false;
                continue;
            }
            p.vy -= p.gravity * dt;
            p.x += p.vx * dt;
            p.y = Math.max(0.08, p.y + p.vy * dt);
            p.z += p.vz * dt;
            p.vx *= 0.95;
            p.vz *= 0.95;

            const t = p.life / p.maxLife;
            const s = p.startScale * Math.max(0.1, t);
            p.node.setPosition(p.x, p.y, p.z);
            p.node.setScale(s, s, s);
        }

        for (let i = 0; i < this._rings.length; i++) {
            const r = this._rings[i];
            if (!r.active) continue;
            r.life -= dt;
            if (r.life <= 0) {
                r.active = false;
                r.node.active = false;
                continue;
            }
            const progress = 1 - r.life / r.maxLife;
            const scale = 0.55 + progress * r.maxScale;
            r.node.setScale(scale, 1, scale);
        }
    }

    public clear(): void {
        for (let i = 0; i < this._particles.length; i++) {
            const p = this._particles[i];
            p.active = false;
            p.node.active = false;
        }
        for (let i = 0; i < this._rings.length; i++) {
            const r = this._rings[i];
            r.active = false;
            r.node.active = false;
        }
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
        p.node.active = true;
        p.node.setPosition(x, y, z);
        p.node.setScale(scale, scale, scale);
        this._tmpColor.set(col.r, col.g, col.b, 255);
        p.mat.setProperty('mainColor', this._tmpColor);
    }

    private _createRingMesh(innerR: number, outerR: number, segments: number): Mesh {
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i <= segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const cs = Math.cos(t);
            const sn = Math.sin(t);
            positions.push(cs * innerR, 0, sn * innerR, cs * outerR, 0, sn * outerR);
            normals.push(0, 1, 0, 0, 1, 0);
            uvs.push(i / segments, 0, i / segments, 1);
        }
        for (let i = 0; i < segments; i++) {
            const a = i * 2;
            indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    public destroy(): void {
        for (const p of this._particles) p.mat.destroy();
        for (const r of this._rings) r.mat.destroy();
        this._sphereMesh.destroy();
        this._ringMesh.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
