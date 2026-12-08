import { Color, Material, Mesh, MeshRenderer, Node, gfx, primitives, utils } from 'cc';
import { ArenaOrb, OrbType } from '../core/GameSimulation';
import { CameraCullBounds } from './CameraFollowController';

interface OrbVisualSlot {
    root: Node;
    coreNode: Node;
    coreMr: MeshRenderer;
    accentNode: Node;
    accentMr: MeshRenderer;
    ringNode: Node;
    ringMr: MeshRenderer;
    arrowNode: Node;
    lastType: OrbType | null;
}

const ORB_POOL_SIZE = 8;
const DEFAULT_CULL_HALF_X = 32;
const DEFAULT_CULL_NORTH_Z = -30;
const DEFAULT_CULL_SOUTH_Z = 18;

/**
 * Pooled 3D renderer for collectible Power-Up Orbs with distinct recognizable silhouettes per type:
 * - Speed Orb: blazing orange turbo diamond + orbiting slanted energy ring
 * - Shield Orb: luminous cyan sphere enclosed in a translucent protective bubble
 * - Freeze Orb: faceted electric-violet ice crystal spire
 * - Coin Orb: spinning thick golden arcade coin disc
 * Zero per-frame allocations & dynamic camera-frustum culling.
 */
export class OrbRenderer {
    public readonly root: Node;
    private readonly _meshesByType: Record<OrbType, Mesh>;
    private readonly _accentBubbleMesh: Mesh;
    private readonly _accentTiltRingMesh: Mesh;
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

        this._meshesByType = {
            speed: this._createOctahedronMesh(0.48, 0.56),
            shield: utils.MeshUtils.createMesh(primitives.sphere(0.36, { segments: 12 })),
            freeze: this._createCrystalMesh(0.34, 0.62),
            coin: utils.MeshUtils.createMesh(primitives.cylinder(0.46, 0.46, 0.14, { radialSegments: 16 })),
        };
        this._accentBubbleMesh = utils.MeshUtils.createMesh(primitives.sphere(0.56, { segments: 12 }));
        this._accentTiltRingMesh = this._createRingMesh(0.52, 0.68, 18);
        this._ringMesh = this._createRingMesh(0.56, 0.82, 20);
        this._arrowMesh = utils.MeshUtils.createMesh(primitives.cone(0.24, 0.36, { radialSegments: 4 }));

        this._coreMats = {
            speed: this._makeMat(new Color(255, 158, 18, 255), false),
            shield: this._makeMat(new Color(42, 214, 255, 255), false),
            freeze: this._makeMat(new Color(162, 98, 255, 255), false),
            coin: this._makeMat(new Color(255, 214, 38, 255), false),
        };
        this._ringMats = {
            speed: this._makeMat(new Color(255, 224, 96, 200), true),
            shield: this._makeMat(new Color(148, 242, 255, 130), true),
            freeze: this._makeMat(new Color(206, 172, 255, 195), true),
            coin: this._makeMat(new Color(255, 246, 152, 195), true),
        };
        this._arrowMat = this._makeMat(new Color(255, 232, 86, 240), false);

        for (let i = 0; i < ORB_POOL_SIZE; i++) {
            const root = new Node(`OrbSlot_${i}`);

            const coreNode = new Node('Core');
            const coreMr = coreNode.addComponent(MeshRenderer);
            coreMr.mesh = this._meshesByType.speed;
            coreMr.setSharedMaterial(this._coreMats.speed, 0);
            root.addChild(coreNode);

            const accentNode = new Node('Accent');
            const accentMr = accentNode.addComponent(MeshRenderer);
            accentMr.mesh = this._accentTiltRingMesh;
            accentMr.setSharedMaterial(this._ringMats.speed, 0);
            accentNode.active = false;
            root.addChild(accentNode);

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
                accentNode,
                accentMr,
                ringNode,
                ringMr,
                arrowNode,
                lastType: null,
            });
        }
    }

    public sync(
        orbs: readonly ArenaOrb[],
        dt: number,
        camX?: number,
        camZ?: number,
        cullBounds?: CameraCullBounds
    ): void {
        this._time += dt;
        const useCull = camX !== undefined && camZ !== undefined;
        const halfX = cullBounds ? cullBounds.halfX : DEFAULT_CULL_HALF_X;
        const northZ = cullBounds ? cullBounds.northZ : DEFAULT_CULL_NORTH_Z;
        const southZ = cullBounds ? cullBounds.southZ : DEFAULT_CULL_SOUTH_Z;
        let used = 0;

        for (let i = 0; i < orbs.length && used < this._slots.length; i++) {
            const o = orbs[i];
            if (!o.active) continue;
            if (useCull) {
                const dx = o.x - camX!;
                const dz = o.z - camZ!;
                if (Math.abs(dx) > halfX || dz < northZ || dz > southZ) {
                    continue;
                }
            }

            const slot = this._slots[used++];
            if (!slot.root.active) slot.root.active = true;
            slot.root.setPosition(o.x, 0, o.z);

            if (slot.lastType !== o.type) {
                slot.lastType = o.type;
                slot.coreMr.mesh = this._meshesByType[o.type];
                slot.coreMr.setSharedMaterial(this._coreMats[o.type], 0);
                slot.ringMr.setSharedMaterial(this._ringMats[o.type], 0);

                if (o.type === 'shield') {
                    slot.accentNode.active = true;
                    slot.accentMr.mesh = this._accentBubbleMesh;
                    slot.accentMr.setSharedMaterial(this._ringMats.shield, 0);
                } else if (o.type === 'speed') {
                    slot.accentNode.active = true;
                    slot.accentMr.mesh = this._accentTiltRingMesh;
                    slot.accentMr.setSharedMaterial(this._ringMats.speed, 0);
                } else {
                    slot.accentNode.active = false;
                }
            }

            const phase = this._time * 3.8 + o.id * 1.1;
            const bob = Math.sin(phase) * 0.16;
            const pulse = 1.0 + Math.sin(phase * 1.4) * 0.08;
            const spinDeg = (this._time * 125 + o.id * 45) % 360;

            slot.coreNode.setPosition(0, 0.72 + bob, 0);
            slot.coreNode.setScale(pulse, pulse, pulse);
            if (o.type === 'coin') {
                // Stand upright & spin like a golden arcade coin
                slot.coreNode.setRotationFromEuler(90, spinDeg, 0);
            } else if (o.type === 'freeze' || o.type === 'speed') {
                slot.coreNode.setRotationFromEuler(0, spinDeg, 0);
            } else {
                slot.coreNode.setRotationFromEuler(0, 0, 0);
            }

            if (slot.accentNode.active) {
                slot.accentNode.setPosition(0, 0.72 + bob, 0);
                if (o.type === 'speed') {
                    slot.accentNode.setRotationFromEuler(32, -spinDeg * 1.4, 24);
                    slot.accentNode.setScale(pulse, pulse, pulse);
                } else {
                    slot.accentNode.setRotationFromEuler(0, 0, 0);
                    slot.accentNode.setScale(pulse * 1.02, pulse * 1.02, pulse * 1.02);
                }
            }

            slot.ringNode.setScale(pulse * 1.08, 1, pulse * 1.08);
            slot.ringNode.setRotationFromEuler(0, (this._time * 75 + o.id * 40) % 360, 0);
            slot.arrowNode.setPosition(0, 1.66 + bob * 1.35, 0);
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

    private _createOctahedronMesh(radius: number, height: number): Mesh {
        const positions = [
            0, height, 0,
            radius, 0, 0,
            0, 0, radius,
            -radius, 0, 0,
            0, 0, -radius,
            0, -height, 0,
        ];
        const indices = [
            0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4,
            5, 1, 2, 5, 2, 3, 5, 3, 4, 5, 4, 1,
        ];
        return utils.MeshUtils.createMesh({
            positions,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _createCrystalMesh(radius: number, halfH: number): Mesh {
        const sides = 6;
        const positions: number[] = [0, halfH, 0];
        for (let i = 0; i < sides; i++) {
            const ang = (i / sides) * Math.PI * 2;
            positions.push(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
        }
        positions.push(0, -halfH, 0);
        const botIdx = sides + 1;
        const indices: number[] = [];
        for (let i = 0; i < sides; i++) {
            const cur = 1 + i;
            const nxt = 1 + ((i + 1) % sides);
            indices.push(0, nxt, cur);
            indices.push(botIdx, cur, nxt);
        }
        return utils.MeshUtils.createMesh({
            positions,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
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
        Object.values(this._meshesByType).forEach((m) => m.destroy());
        this._accentBubbleMesh.destroy();
        this._accentTiltRingMesh.destroy();
        this._ringMesh.destroy();
        this._arrowMesh.destroy();
        Object.values(this._coreMats).forEach((m) => m.destroy());
        Object.values(this._ringMats).forEach((m) => m.destroy());
        this._arrowMat.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
