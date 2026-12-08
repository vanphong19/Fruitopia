import { Color, Material, Mesh, MeshRenderer, Node, gfx, primitives, utils } from 'cc';
import { ArenaOrb, OrbType } from '../core/GameSimulation';

interface OrbVisualSlot {
    root: Node;
    coreNode: Node;
    coreMr: MeshRenderer;
    ringNode: Node;
    ringMr: MeshRenderer;
    arrowNode: Node;
    lastType: OrbType | null;
}

const ORB_POOL_SIZE = 8;
const CULL_HALF_X = 28;
const CULL_NORTH_Z = -26;
const CULL_SOUTH_Z = 16;

/**
 * Pooled 3D renderer for collectible Paper.io 2-style glowing Power-Up Orbs on the arena:
 * - Speed Orb (vibrant turbo orange-gold)
 * - Shield Orb (luminous cyan-aqua)
 * - Freeze Orb (cool electric violet)
 * - Coin Orb (bright sunny yellow)
 * Zero per-frame allocations & automatic offscreen culling.
 */
export class OrbRenderer {
    public readonly root: Node;
    private readonly _coreMesh: Mesh;
    private readonly _ringMesh: Mesh;
    private readonly _arrowMesh: Mesh;
    private readonly _coreMats: Record<OrbType, Material>;
    private readonly _ringMats: Record<OrbType, Material>;
    private readonly _arrowMat: Material;
    private readonly _slots: OrbVisualSlot[] = [];
    private _time: number = 0;

    constructor(parent: Node) {
        this.root = new Node('ArenaOrbsRoot');
        parent.addChild(this.root);

        this._coreMesh = utils.MeshUtils.createMesh(primitives.sphere(0.46, { segments: 12 }));
        this._ringMesh = this._createRingMesh(0.56, 0.82, 20);
        this._arrowMesh = utils.MeshUtils.createMesh(primitives.cone(0.24, 0.36, { radialSegments: 4 }));

        this._coreMats = {
            speed: this._makeMat(new Color(255, 166, 18, 255), false),
            shield: this._makeMat(new Color(38, 214, 255, 255), false),
            freeze: this._makeMat(new Color(158, 96, 255, 255), false),
            coin: this._makeMat(new Color(255, 224, 46, 255), false),
        };
        this._ringMats = {
            speed: this._makeMat(new Color(255, 216, 92, 195), true),
            shield: this._makeMat(new Color(148, 242, 255, 195), true),
            freeze: this._makeMat(new Color(206, 168, 255, 195), true),
            coin: this._makeMat(new Color(255, 246, 152, 195), true),
        };
        this._arrowMat = this._makeMat(new Color(255, 232, 86, 240), false);

        for (let i = 0; i < ORB_POOL_SIZE; i++) {
            const root = new Node(`OrbSlot_${i}`);

            const coreNode = new Node('Core');
            const coreMr = coreNode.addComponent(MeshRenderer);
            coreMr.mesh = this._coreMesh;
            coreMr.setSharedMaterial(this._coreMats.speed, 0);
            root.addChild(coreNode);

            const ringNode = new Node('HaloRing');
            ringNode.setPosition(0, 0.08, 0);
            const ringMr = ringNode.addComponent(MeshRenderer);
            ringMr.mesh = this._ringMesh;
            ringMr.setSharedMaterial(this._ringMats.speed, 0);
            root.addChild(ringNode);

            const arrowNode = new Node('IndicatorArrow');
            arrowNode.setRotationFromEuler(180, 0, 0);
            const arrowMr = arrowNode.addComponent(MeshRenderer);
            arrowMr.mesh = this._arrowMesh;
            arrowMr.setSharedMaterial(this._arrowMat, 0);
            root.addChild(arrowNode);

            root.active = false;
            this.root.addChild(root);

            this._slots.push({
                root,
                coreNode,
                coreMr,
                ringNode,
                ringMr,
                arrowNode,
                lastType: null,
            });
        }
    }

    public sync(orbs: readonly ArenaOrb[], dt: number, camX?: number, camZ?: number): void {
        this._time += dt;
        const useCull = camX !== undefined && camZ !== undefined;
        let used = 0;

        for (let i = 0; i < orbs.length && used < this._slots.length; i++) {
            const o = orbs[i];
            if (!o.active) continue;
            if (useCull) {
                const dx = o.x - camX!;
                const dz = o.z - camZ!;
                if (Math.abs(dx) > CULL_HALF_X || dz < CULL_NORTH_Z || dz > CULL_SOUTH_Z) {
                    continue;
                }
            }

            const slot = this._slots[used++];
            if (!slot.root.active) slot.root.active = true;
            slot.root.setPosition(o.x, 0, o.z);

            if (slot.lastType !== o.type) {
                slot.lastType = o.type;
                slot.coreMr.setSharedMaterial(this._coreMats[o.type], 0);
                slot.ringMr.setSharedMaterial(this._ringMats[o.type], 0);
            }

            const phase = this._time * 3.8 + o.id * 1.1;
            const bob = Math.sin(phase) * 0.16;
            const pulse = 1.0 + Math.sin(phase * 1.4) * 0.1;

            slot.coreNode.setPosition(0, 0.68 + bob, 0);
            slot.coreNode.setScale(pulse, pulse, pulse);
            slot.ringNode.setScale(pulse * 1.08, 1, pulse * 1.08);
            slot.ringNode.setRotationFromEuler(0, (this._time * 75 + o.id * 40) % 360, 0);
            slot.arrowNode.setPosition(0, 1.62 + bob * 1.35, 0);
            slot.arrowNode.setRotationFromEuler(180, (this._time * 110) % 360, 0);
        }

        for (let i = used; i < this._slots.length; i++) {
            if (this._slots[i].root.active) {
                this._slots[i].root.active = false;
            }
        }
    }

    public reset(): void {
        for (let i = 0; i < this._slots.length; i++) {
            this._slots[i].root.active = false;
        }
    }

    private _makeMat(color: Color, transparent: boolean): Material {
        const mat = new Material();
        mat.initialize({ effectName: 'builtin-unlit', technique: transparent ? 1 : 0 });
        mat.setProperty('mainColor', color);
        return mat;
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
        this._coreMesh.destroy();
        this._ringMesh.destroy();
        this._arrowMesh.destroy();
        Object.values(this._coreMats).forEach((m) => m.destroy());
        Object.values(this._ringMats).forEach((m) => m.destroy());
        this._arrowMat.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
