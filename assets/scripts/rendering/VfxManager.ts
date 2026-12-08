import { Color, Material, Mesh, MeshRenderer, Node, gfx, primitives, utils } from 'cc';
import { RGB } from '../config/FruitCatalog';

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

/**
 * Lightweight pooled 3D VFX matching the Fruit.io Moodboard minimalist effects:
 * - Spawn glow ring
 * - Capture juice droplet splash
 * - Elimination puff cloud + fruit burst
 */
export class VfxManager {
    public readonly root: Node;
    private readonly _sphereMesh: Mesh;
    private readonly _ringMesh: Mesh;
    private readonly _particles: ParticleItem[] = [];
    private readonly _rings: RingItem[] = [];

    constructor(parent: Node) {
        this.root = new Node('VfxPoolRoot');
        parent.addChild(this.root);

        this._sphereMesh = utils.MeshUtils.createMesh(primitives.sphere(0.28, { segments: 10 }));
        this._ringMesh = this._createRingMesh(0.72, 1.0, 24);

        // Pre-allocate 42 pooled droplet/puff spheres
        for (let i = 0; i < 42; i++) {
            const node = new Node(`VfxSphere_${i}`);
            const mr = node.addComponent(MeshRenderer);
            mr.mesh = this._sphereMesh;
            const mat = new Material();
            mat.initialize({ effectName: 'builtin-unlit', technique: 1 });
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

        // Pre-allocate 6 pooled ground glow rings (spawn & capture pulses)
        for (let i = 0; i < 6; i++) {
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

    public spawnGlowRing(x: number, z: number, color: RGB, maxScale: number = 3.6): void {
        const ring = this._rings.find((r) => !r.active) || this._rings[0];
        ring.active = true;
        ring.life = 0.52;
        ring.maxLife = 0.52;
        ring.maxScale = maxScale;
        ring.node.active = true;
        ring.node.setPosition(x, 0.12, z);
        ring.node.setScale(0.6, 1, 0.6);
        ring.mat.setProperty('mainColor', new Color(color.r, color.g, color.b, 225));
    }

    public spawnCaptureSplash(x: number, z: number, color: RGB, intensity: number = 1.0): void {
        this.spawnGlowRing(x, z, color, 2.8 + Math.min(2.5, intensity * 1.4));
        const count = Math.min(12, Math.max(6, Math.round(6 + intensity * 3)));
        for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
            const spd = 2.2 + Math.random() * 3.8;
            this._spawnParticle(
                x,
                0.35,
                z,
                Math.cos(ang) * spd,
                4.2 + Math.random() * 3.2,
                Math.sin(ang) * spd,
                i % 3 === 0 ? { r: 255, g: 255, b: 255 } : color,
                0.75 + Math.random() * 0.55,
                0.48 + Math.random() * 0.2,
                16
            );
        }
    }

    public spawnEliminationBurst(x: number, z: number, color: RGB): void {
        this.spawnGlowRing(x, z, { r: 255, g: 255, b: 255 }, 4.2);
        // Cute cartoon white puff cloud + fruit juice droplets (Moodboard: "Bị loại")
        for (let i = 0; i < 16; i++) {
            const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
            const isCloud = i < 6;
            const spd = isCloud ? 1.5 + Math.random() * 2.0 : 3.2 + Math.random() * 4.6;
            this._spawnParticle(
                x,
                0.6,
                z,
                Math.cos(ang) * spd,
                isCloud ? 2.4 + Math.random() * 1.5 : 4.8 + Math.random() * 3.8,
                Math.sin(ang) * spd,
                isCloud ? { r: 255, g: 252, b: 248 } : color,
                isCloud ? 1.45 : 0.9,
                isCloud ? 0.58 : 0.65,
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
            const scale = 0.6 + progress * r.maxScale;
            r.node.setScale(scale, 1, scale);
        }
    }

    public clear(): void {
        for (const p of this._particles) {
            p.active = false;
            p.node.active = false;
        }
        for (const r of this._rings) {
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
        const p = this._particles.find((item) => !item.active) || this._particles[0];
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
        p.mat.setProperty('mainColor', new Color(col.r, col.g, col.b, 240));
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
