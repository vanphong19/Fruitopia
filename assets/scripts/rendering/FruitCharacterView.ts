import {
    Color,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Prefab,
    Quat,
    Vec3,
    gfx,
    instantiate,
    primitives,
    utils,
} from 'cc';
import { FruitModelType, FruitTheme } from '../config/FruitCatalog';
import { ContestantState } from '../core/GameSimulation';

interface CharacterVisualSlot {
    root: Node;
    animPivot: Node;
    modelNode: Node;
    shadowNode: Node;
    chevronNode: Node;
    crownNode: Node;
    hopPhase: number;
    currentBank: number;
    materials: Material[];
}

/**
 * Renders 3D cute fruit characters reusing Orange_opt.glb & Strawberry_opt.glb with:
 * - Natural +Z kawaii face aligned smoothly to movement heading
 * - Moodboard direction readability: forward lean (+12°), curve banking (±16°), bouncy squash-stretch hop
 * - Soft dark contact shadow underneath + crisp colored ground directional chevron
 * - Floating golden 3D crown above the current #1 leader
 */
export class FruitCharacterView {
    public readonly root: Node;
    private readonly _prefabs: Partial<Record<FruitModelType, Prefab>> = {};
    private readonly _slots: Map<number, CharacterVisualSlot> = new Map();
    private readonly _sharedShadowMesh: Mesh;
    private readonly _sharedChevronMesh: Mesh;
    private readonly _sharedCrownMesh: Mesh;
    private readonly _sharedFallbackMesh: Mesh;
    private readonly _sharedShadowMat: Material;
    private readonly _sharedCrownMat: Material;

    // Both Orange_opt.glb and Strawberry_opt.glb span Y in [-0.952, +0.950] with center pivot at (0,0,0)
    private static readonly MODEL_SCALE = 1.08;
    private static readonly MODEL_Y_LIFT = 0.952 * FruitCharacterView.MODEL_SCALE;

    constructor(parent: Node) {
        this.root = new Node('FruitCharactersRoot');
        parent.addChild(this.root);

        this._sharedShadowMesh = this._createDiskMesh(0.95, 20, 0.025);
        this._sharedChevronMesh = this._createChevronMesh(0.04);
        this._sharedCrownMesh = utils.MeshUtils.createMesh(
            primitives.cone(0.36, 0.48, { radialSegments: 5 })
        );
        this._sharedFallbackMesh = utils.MeshUtils.createMesh(primitives.sphere(0.95, { segments: 18 }));

        this._sharedShadowMat = new Material();
        this._sharedShadowMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._sharedShadowMat.setProperty('mainColor', new Color(26, 22, 36, 95));

        this._sharedCrownMat = new Material();
        this._sharedCrownMat.initialize({ effectName: 'builtin-standard' });
        this._sharedCrownMat.setProperty('albedo', new Color(255, 212, 42, 255));
        this._sharedCrownMat.setProperty('emissive', new Color(45, 32, 0, 255));
        this._sharedCrownMat.setProperty('metallic', 0.25);
        this._sharedCrownMat.setProperty('roughness', 0.32);
    }

    public setPrefabs(orangePrefab: Prefab | null, strawberryPrefab: Prefab | null): void {
        if (orangePrefab) this._prefabs.orange = orangePrefab;
        if (strawberryPrefab) this._prefabs.strawberry = strawberryPrefab;
    }

    public get loadedModelCount(): number {
        return (this._prefabs.orange ? 1 : 0) + (this._prefabs.strawberry ? 1 : 0);
    }

    public reset(): void {
        this._slots.forEach((slot) => {
            for (const m of slot.materials) m.destroy();
            if (slot.root.isValid) slot.root.destroy();
        });
        this._slots.clear();
    }

    public sync(contestants: readonly ContestantState[], leaderId: number | null, dt: number): void {
        const seen = new Set<number>();

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            seen.add(c.id);

            let slot = this._slots.get(c.id);
            if (!slot) {
                slot = this._createSlot(c);
                this._slots.set(c.id, slot);
            }

            if (!c.alive) {
                slot.root.active = false;
                continue;
            }

            slot.root.active = true;
            slot.root.setPosition(c.x, 0, c.z);

            // Model face points along local +Z -> yawY = atan2(cos(angle), sin(angle))
            const yawRad = Math.atan2(Math.cos(c.angle), Math.sin(c.angle));
            const yawDeg = (yawRad * 180) / Math.PI;
            slot.root.setRotationFromEuler(0, yawDeg, 0);

            // Procedural cute hop + squash-and-stretch + forward lean + curve banking (zero skeleton needed!)
            slot.hopPhase += dt * 11.5;
            const bounce = Math.abs(Math.sin(slot.hopPhase));
            const hopY = bounce * 0.22;
            const squashY = 0.92 + bounce * 0.16;
            const squashXZ = 1.0 / Math.sqrt(squashY);

            const targetBank = Math.max(-18, Math.min(18, -c.angularVelocity * 3.4));
            slot.currentBank += (targetBank - slot.currentBank) * Math.min(1, dt * 14);

            slot.animPivot.setPosition(0, hopY, 0);
            slot.animPivot.setScale(squashXZ, squashY, squashXZ);
            // Pitch +12° forward lean (+X tilts +Y toward +Z) + curve banking around local Z
            slot.animPivot.setRotationFromEuler(12, 0, slot.currentBank);

            // Contact shadow subtly shrinks slightly at peak of hop
            const shadowScale = 1.0 - bounce * 0.14;
            slot.shadowNode.setScale(shadowScale, 1, shadowScale);

            // Crown for current #1 leader
            const isLeader = leaderId === c.id;
            slot.crownNode.active = isLeader;
            if (isLeader) {
                slot.crownNode.setPosition(0, 2.38 + hopY * 1.15, 0);
                slot.crownNode.setRotationFromEuler(0, (slot.hopPhase * 32) % 360, 0);
            }
        }

        this._slots.forEach((slot, id) => {
            if (!seen.has(id)) {
                slot.root.active = false;
            }
        });
    }

    private _createSlot(c: ContestantState): CharacterVisualSlot {
        const root = new Node(`Fruit_${c.id}_${c.name}`);
        this.root.addChild(root);

        const materials: Material[] = [];

        // 1. Ground contact blob shadow
        const shadowNode = new Node('ContactShadow');
        const shadowMr = shadowNode.addComponent(MeshRenderer);
        shadowMr.mesh = this._sharedShadowMesh;
        shadowMr.setMaterial(this._sharedShadowMat, 0);
        root.addChild(shadowNode);

        // 2. Forward directional ground chevron (+Z front)
        const chevronNode = new Node('DirectionChevron');
        const chevronMr = chevronNode.addComponent(MeshRenderer);
        const chevronMat = new Material();
        chevronMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        chevronMat.setProperty(
            'mainColor',
            new Color(
                Math.min(255, c.theme.territoryColor.r + 35),
                Math.min(255, c.theme.territoryColor.g + 35),
                Math.min(255, c.theme.territoryColor.b + 35),
                220
            )
        );
        materials.push(chevronMat);
        chevronMr.mesh = this._sharedChevronMesh;
        chevronMr.setMaterial(chevronMat, 0);
        root.addChild(chevronNode);

        // 3. Animation pivot holding the actual GLB fruit model
        const animPivot = new Node('AnimPivot');
        root.addChild(animPivot);

        const prefab = this._prefabs[c.theme.modelType];
        let modelNode: Node;
        if (prefab) {
            modelNode = instantiate(prefab);
            modelNode.setScale(
                FruitCharacterView.MODEL_SCALE,
                FruitCharacterView.MODEL_SCALE,
                FruitCharacterView.MODEL_SCALE
            );
            modelNode.setPosition(0, FruitCharacterView.MODEL_Y_LIFT, 0);
            this._applyFruitTint(modelNode, c.theme);
        } else {
            // Safe geometric fallback only if prefab hasn't loaded yet
            modelNode = new Node('FallbackFruit');
            modelNode.setPosition(0, 0.72, 0);
            const mr = modelNode.addComponent(MeshRenderer);
            mr.mesh = this._sharedFallbackMesh;
            const mat = new Material();
            mat.initialize({ effectName: 'builtin-standard' });
            mat.setProperty(
                'albedo',
                new Color(c.theme.territoryColor.r, c.theme.territoryColor.g, c.theme.territoryColor.b, 255)
            );
            mat.setProperty('roughness', 0.45);
            materials.push(mat);
            mr.setMaterial(mat, 0);
        }
        animPivot.addChild(modelNode);

        // 4. Floating golden #1 leader crown
        const crownNode = new Node('LeaderCrown');
        crownNode.setPosition(0, 1.9, 0);
        const crownMr = crownNode.addComponent(MeshRenderer);
        crownMr.mesh = this._sharedCrownMesh;
        crownMr.setMaterial(this._sharedCrownMat, 0);
        crownNode.active = false;
        root.addChild(crownNode);

        return {
            root,
            animPivot,
            modelNode,
            shadowNode,
            chevronNode,
            crownNode,
            hopPhase: c.id * 1.17,
            currentBank: 0,
            materials,
        };
    }

    private _applyFruitTint(modelNode: Node, theme: FruitTheme): void {
        const renderers = modelNode.getComponentsInChildren(MeshRenderer);
        const isNatural = theme.id === 'strawberry' || theme.id === 'orange';

        for (let i = 0; i < renderers.length; i++) {
            const mr = renderers[i];
            const mat = mr.getMaterialInstance(0);
            if (!mat) continue;

            if (isNatural) {
                // Crisp, vivid natural Strawberry & Orange GLB textures with zero washout
                mat.setProperty('albedo', new Color(255, 255, 255, 255));
                mat.setProperty('emissive', new Color(0, 0, 0, 255));
            } else {
                // Vibrant fruit variant tint while preserving cute dark eyes & leaf contrast
                const t = theme.modelTint;
                const tc = theme.territoryColor;
                mat.setProperty('albedo', new Color(t.r, t.g, t.b, 255));
                mat.setProperty(
                    'emissive',
                    new Color(Math.round(tc.r * 0.14), Math.round(tc.g * 0.14), Math.round(tc.b * 0.14), 255)
                );
            }
        }
    }

    private _createDiskMesh(radius: number, segments: number, y: number): Mesh {
        const positions: number[] = [0, y, 0];
        const normals: number[] = [0, 1, 0];
        const uvs: number[] = [0.5, 0.5];
        const indices: number[] = [];

        for (let i = 0; i <= segments; i++) {
            const a = (i / segments) * Math.PI * 2;
            positions.push(Math.cos(a) * radius, y, Math.sin(a) * radius);
            normals.push(0, 1, 0);
            uvs.push(Math.cos(a) * 0.5 + 0.5, Math.sin(a) * 0.5 + 0.5);
        }
        for (let i = 1; i <= segments; i++) {
            indices.push(0, i + 1, i);
        }

        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    /**
     * Crisp forward-pointing triangle chevron sitting right ahead of the fruit along +Z.
     */
    private _createChevronMesh(y: number): Mesh {
        const positions = [
            // Front arrowhead pointing along +Z ahead of the larger fruit
            0, y, 1.62,
            -0.54, y, 0.96,
            0.54, y, 0.96,
            0, y, 1.16,
        ];
        const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
        const uvs = [0.5, 1, 0, 0, 1, 0, 0.5, 0.3];
        // Two triangles forming a clean V-chevron facing +Z
        const indices = [
            0, 1, 3,
            0, 3, 2,
            0, 3, 1,
            0, 2, 3,
        ];
        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    public destroy(): void {
        this.reset();
        this._sharedShadowMesh.destroy();
        this._sharedChevronMesh.destroy();
        this._sharedCrownMesh.destroy();
        this._sharedFallbackMesh.destroy();
        this._sharedShadowMat.destroy();
        this._sharedCrownMat.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
