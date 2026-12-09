import { Color, Material, Mesh, MeshRenderer, Node, gfx, utils } from 'cc';
import { getFruitThemeById } from '../config/FruitCatalog';
import { GameSimulation } from '../core/GameSimulation';
import { normalizeAngle, shortestAngleDelta } from '../core/MathUtils';
import { FruitCharacterView } from './FruitCharacterView';

interface TrainWagonSlot {
    id: string;
    root: Node;
    animPivot: Node;
    shadowNode: Node;
    materials: Material[];
    version: number;
    yawRad: number;
    hasYaw: boolean;
    popProgress: number;
    bankDeg: number;
}

/**
 * Six reusable 3D trophy wagons following a bounded, distance-sampled head path:
 * - Smooth damped yaw interpolation (`shortestAngleDelta`) removes sudden angular snaps
 * - Phase-staggered bouncy hop + squash-and-stretch + curve banking + soft ground contact shadow
 * - Elastic pop-in scale animation whenever a newly eliminated rival joins the Fruit Train
 */
export class FruitTrainView {
    private readonly _path = new Float32Array(1024);
    private _write = 0;
    private _count = 0;
    private _time = 0;
    private readonly _slots: TrainWagonSlot[] = [];
    private readonly _shadowMesh: Mesh;
    private readonly _shadowMat: Material;

    constructor(private readonly _parent: Node, private readonly _characters: FruitCharacterView) {
        this._shadowMesh = this._createDiskMesh(0.54, 14, 0.028);
        this._shadowMat = new Material();
        this._shadowMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._shadowMat.setProperty('mainColor', new Color(26, 22, 42, 86));
    }

    public reset(): void {
        this._count = this._write = 0;
        for (const slot of this._slots) {
            slot.root.active = false;
            slot.hasYaw = false;
            slot.popProgress = 0;
            slot.bankDeg = 0;
        }
    }

    public sync(sim: GameSimulation, dt: number, alpha: number): void {
        const p = sim.player;
        this._time += dt;
        if (!p?.alive || sim.phase === 'MENU_ATTRACT') {
            this.reset();
            return;
        }

        const x = p.prevX + (p.x - p.prevX) * alpha;
        const z = p.prevZ + (p.z - p.prevZ) * alpha;

        // If player just revived with an intact Fruit Train, immediately seed the path behind them
        // so all wagons appear cleanly behind the player on frame 0 instead of popping in late!
        if (this._count === 0 && sim.trainFruitIds.length > 0) {
            const backX = -Math.cos(p.angle);
            const backZ = -Math.sin(p.angle);
            const steps = Math.min(80, Math.ceil(((sim.trainFruitIds.length + 1) * 1.55) / 0.2));
            for (let s = steps; s >= 0; s--) {
                const dist = s * 0.2;
                this._path[this._write * 2] = x + backX * dist;
                this._path[this._write * 2 + 1] = z + backZ * dist;
                this._write = (this._write + 1) % 512;
                this._count = Math.min(512, this._count + 1);
            }
        } else {
            const last = (this._write + 511) % 512;
            if (!this._count || Math.hypot(x - this._path[last * 2], z - this._path[last * 2 + 1]) > 0.09) {
                this._path[this._write * 2] = x;
                this._path[this._write * 2 + 1] = z;
                this._write = (this._write + 1) % 512;
                this._count = Math.min(512, this._count + 1);
            }
        }

        const yawAlpha = 1 - Math.exp(-15 * dt);
        let px = x;
        let pz = z;
        let distance = 0;
        let car = 0;

        for (let j = 0; j < this._count && car < sim.trainFruitIds.length; j++) {
            const index = (this._write + 511 - j) % 512;
            const nx = this._path[index * 2];
            const nz = this._path[index * 2 + 1];
            const step = Math.hypot(px - nx, pz - nz);
            const before = distance;
            distance += step;

            while (car < sim.trainFruitIds.length && distance >= (car + 1) * 1.48) {
                const id = sim.trainFruitIds[car];
                let slot = this._slots[car];
                if (!slot || slot.id !== id || slot.version !== this._characters.loadedModelCount) {
                    if (slot) {
                        slot.root.destroy();
                        for (const m of slot.materials) m.destroy();
                    }
                    const model = this._characters.createFittedFruitNode(getFruitThemeById(id, sim.availableThemes), 0.74);
                    const root = new Node('TrainCar_' + car);
                    const shadowNode = new Node('TrainShadow_' + car);
                    const smr = shadowNode.addComponent(MeshRenderer);
                    smr.mesh = this._shadowMesh;
                    smr.setMaterial(this._shadowMat, 0);
                    root.addChild(shadowNode);

                    const animPivot = new Node('TrainAnimPivot_' + car);
                    animPivot.addChild(model.node);
                    root.addChild(animPivot);
                    this._parent.addChild(root);

                    slot = {
                        id,
                        root,
                        animPivot,
                        shadowNode,
                        materials: model.ownedMaterials,
                        version: this._characters.loadedModelCount,
                        yawRad: 0,
                        hasYaw: false,
                        popProgress: 0,
                        bankDeg: 0,
                    };
                    this._slots[car] = slot;
                }

                const t = step > 1e-5 ? ((car + 1) * 1.48 - before) / step : 0;
                const wx = px + (nx - px) * t;
                const wz = pz + (nz - pz) * t;
                const targetYaw = Math.atan2(px - nx, pz - nz);

                if (!slot.hasYaw || !slot.root.active) {
                    slot.yawRad = targetYaw;
                    slot.hasYaw = true;
                    if (!slot.root.active) slot.popProgress = 0;
                }
                const yawDelta = shortestAngleDelta(slot.yawRad, targetYaw);
                slot.yawRad = normalizeAngle(slot.yawRad + yawDelta * yawAlpha);

                if (slot.popProgress < 1) {
                    slot.popProgress = Math.min(1, slot.popProgress + dt / 0.24);
                }
                const pt = slot.popProgress;
                const popScale =
                    pt < 1 ? 0.3 + (1 - (1 - pt) * (1 - pt)) * 0.85 - (pt > 0.65 ? (pt - 0.65) * 0.42 : 0) : 1.0;

                const bounce = Math.abs(Math.sin(this._time * 11.2 - car * 0.85));
                const hopY = bounce * 0.14;
                const squashY = 0.93 + bounce * 0.14;
                const squashXZ = 1 / Math.sqrt(squashY);
                const targetBank = Math.max(-16, Math.min(16, -yawDelta * 26));
                slot.bankDeg += (targetBank - slot.bankDeg) * Math.min(1, dt * 12);

                slot.root.active = true;
                slot.root.setPosition(wx, 0, wz);
                slot.root.setRotationFromEuler(0, (slot.yawRad * 180) / Math.PI, 0);

                slot.animPivot.setPosition(0, hopY, 0);
                slot.animPivot.setScale(popScale * squashXZ, popScale * squashY, popScale * squashXZ);
                slot.animPivot.setRotationFromEuler(10, 0, slot.bankDeg);

                const shadowS = popScale * (1.0 - bounce * 0.14);
                slot.shadowNode.setScale(shadowS, 1, shadowS);
                car++;
            }
            px = nx;
            pz = nz;
        }

        for (let i = car; i < this._slots.length; i++) {
            this._slots[i].root.active = false;
            this._slots[i].hasYaw = false;
        }
    }

    private _createDiskMesh(radius: number, segs: number, y: number): Mesh {
        const positions: number[] = [0, y, 0];
        const normals: number[] = [0, 1, 0];
        const indices: number[] = [];
        for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            positions.push(Math.cos(a) * radius, y, Math.sin(a) * radius);
            normals.push(0, 1, 0);
        }
        for (let i = 1; i <= segs; i++) {
            indices.push(0, i + 1, i);
        }
        return utils.MeshUtils.createMesh({
            positions,
            normals,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    public destroy(): void {
        for (const slot of this._slots) {
            if (slot.root.isValid) slot.root.destroy();
            for (const m of slot.materials) m.destroy();
        }
        this._slots.length = 0;
        this._shadowMesh.destroy();
        this._shadowMat.destroy();
    }
}
