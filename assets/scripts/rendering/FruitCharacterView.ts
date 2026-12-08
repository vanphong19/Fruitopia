import {
    Color,
    EffectAsset,
    Mat4,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Prefab,
    Vec3,
    gfx,
    instantiate,
    primitives,
    utils,
} from 'cc';
import { FruitTheme } from '../config/FruitCatalog';
import { ContestantState } from '../core/GameSimulation';

interface ModelFitMetrics {
    scale: number;
    offsetX: number;
    offsetY: number;
    offsetZ: number;
    crownBaseY: number;
}

interface CharacterVisualSlot {
    themeId: string;
    visualVersion: number;
    root: Node;
    animPivot: Node;
    modelNode: Node;
    shadowNode: Node;
    chevronNode: Node;
    crownNode: Node;
    crownBaseY: number;
    hopPhase: number;
    currentBank: number;
    materials: Material[];
}

/**
 * Dynamically renders 3D cute fruit characters from any GLB prefab loaded into assets/resources/models/:
 * - Automatically fits arbitrary GLB bounds/pivots to balanced tabletop proportions & flush ground contact
 * - Preserves authored single- and multi-material PBR textures/colors intact (stems, leaves, faces)
 * - Rebuilds character slots automatically when bots rotate onto a different fruit on respawn
 * - Procedural hop, squash-stretch, forward lean (+12°), curve banking (±18°), contact shadow, chevron & #1 crown
 */
export class FruitCharacterView {
    public readonly root: Node;
    private readonly _prefabs: Map<string, Prefab> = new Map();
    private readonly _fitCache: Map<string, ModelFitMetrics> = new Map();
    private readonly _slots: Map<number, CharacterVisualSlot> = new Map();
    private readonly _sharedShadowMesh: Mesh;
    private readonly _sharedChevronMesh: Mesh;
    private readonly _sharedCrownMesh: Mesh;
    private readonly _sharedFallbackMesh: Mesh;
    private readonly _sharedShadowMat: Material;
    private readonly _sharedCrownMat: Material;
    private readonly _sharedVertexColorMat: Material;
    private readonly _sharedDefaultLitMat: Material;

    // Matches the visual presence of reference models while preventing wide fruits (e.g. Watermelon) from oversizing
    private static readonly TARGET_HEIGHT = 2.05;
    private static readonly MAX_FOOTPRINT = 2.15;
    private static readonly FALLBACK_FIT: ModelFitMetrics = {
        scale: 1.08,
        offsetX: 0,
        offsetY: 0.952 * 1.08,
        offsetZ: 0,
        crownBaseY: 2.38,
    };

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
        if (EffectAsset.get('builtin-standard')) {
            this._sharedCrownMat.initialize({ effectName: 'builtin-standard' });
            this._sharedCrownMat.setProperty('albedo', new Color(255, 212, 42, 255));
            this._sharedCrownMat.setProperty('emissive', new Color(45, 32, 0, 255));
            this._sharedCrownMat.setProperty('metallic', 0.25);
            this._sharedCrownMat.setProperty('roughness', 0.32);
        } else {
            this._sharedCrownMat.initialize({ effectName: 'builtin-unlit' });
            this._sharedCrownMat.setProperty('mainColor', new Color(255, 212, 42, 255));
        }

        // Auto-repair materials for GLB sub-meshes with omitted glTF material slots (e.g., vertex-colored faces/stems)
        this._sharedVertexColorMat = new Material();
        this._sharedDefaultLitMat = new Material();
        if (EffectAsset.get('builtin-standard')) {
            this._sharedVertexColorMat.initialize({
                effectName: 'builtin-standard',
                defines: { USE_VERTEX_COLOR: true },
            });
            this._sharedVertexColorMat.setProperty('albedo', new Color(255, 255, 255, 255));
            this._sharedVertexColorMat.setProperty('metallic', 0.05);
            this._sharedVertexColorMat.setProperty('roughness', 0.45);

            this._sharedDefaultLitMat.initialize({ effectName: 'builtin-standard' });
            this._sharedDefaultLitMat.setProperty('albedo', new Color(255, 255, 255, 255));
            this._sharedDefaultLitMat.setProperty('metallic', 0.05);
            this._sharedDefaultLitMat.setProperty('roughness', 0.45);
        } else {
            this._sharedVertexColorMat.initialize({
                effectName: 'builtin-unlit',
                defines: { USE_VERTEX_COLOR: true },
            });
            this._sharedVertexColorMat.setProperty('mainColor', new Color(255, 255, 255, 255));

            this._sharedDefaultLitMat.initialize({ effectName: 'builtin-unlit' });
            this._sharedDefaultLitMat.setProperty('mainColor', new Color(255, 255, 255, 255));
        }
    }

    public setPrefabMap(prefabs: ReadonlyMap<string, Prefab>): void {
        this._prefabs.clear();
        this._fitCache.clear();
        prefabs.forEach((prefab, id) => {
            if (prefab) {
                this._prefabs.set(id, prefab);
            }
        });
    }

    public get loadedModelCount(): number {
        return this._prefabs.size;
    }

    public get loadedModelIds(): string[] {
        return Array.from(this._prefabs.keys()).sort();
    }

    public reset(): void {
        this._slots.forEach((slot) => {
            this._destroySlot(slot);
        });
        this._slots.clear();
    }

    public sync(contestants: readonly ContestantState[], leaderId: number | null, dt: number): void {
        const seen = new Set<number>();

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            seen.add(c.id);

            let slot = this._slots.get(c.id);
            if (slot && (slot.themeId !== c.theme.id || slot.visualVersion !== c.visualVersion)) {
                this._destroySlot(slot);
                this._slots.delete(c.id);
                slot = undefined;
            }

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
                slot.crownNode.setPosition(0, slot.crownBaseY + hopY * 1.15, 0);
                slot.crownNode.setRotationFromEuler(0, (slot.hopPhase * 32) % 360, 0);
            }
        }

        this._slots.forEach((slot, id) => {
            if (!seen.has(id)) {
                slot.root.active = false;
            }
        });
    }

    private _destroySlot(slot: CharacterVisualSlot): void {
        for (const m of slot.materials) m.destroy();
        if (slot.root.isValid) slot.root.destroy();
    }

    /**
     * Instantiates an auto-fitted, material-repaired 3D node for any FruitTheme (reused by both
     * gameplay contestants and the Start Menu 3D fruit preview showcase).
     */
    public createFittedFruitNode(theme: FruitTheme): {
        node: Node;
        crownBaseY: number;
        ownedMaterials: Material[];
    } {
        const prefab = this._prefabs.get(theme.modelType) ?? this._prefabs.get(theme.id);
        const ownedMaterials: Material[] = [];

        if (prefab) {
            const fitWrapper = new Node(`ModelFit_${theme.id}`);
            const instance = instantiate(prefab);
            this._repairMissingMaterials(instance);
            const fit = this._getOrComputeModelFit(theme.modelType, instance);
            fitWrapper.setScale(fit.scale, fit.scale, fit.scale);
            fitWrapper.setPosition(fit.offsetX, fit.offsetY, fit.offsetZ);
            fitWrapper.addChild(instance);
            return { node: fitWrapper, crownBaseY: fit.crownBaseY, ownedMaterials };
        }

        const fallbackNode = new Node(`FallbackFruit_${theme.id}`);
        fallbackNode.setPosition(0, 0.95, 0);
        const mr = fallbackNode.addComponent(MeshRenderer);
        mr.mesh = this._sharedFallbackMesh;
        const mat = new Material();
        const fallbackCol = new Color(theme.territoryColor.r, theme.territoryColor.g, theme.territoryColor.b, 255);
        if (EffectAsset.get('builtin-standard')) {
            mat.initialize({ effectName: 'builtin-standard' });
            mat.setProperty('albedo', fallbackCol);
            mat.setProperty('roughness', 0.45);
        } else {
            mat.initialize({ effectName: 'builtin-unlit' });
            mat.setProperty('mainColor', fallbackCol);
        }
        ownedMaterials.push(mat);
        mr.setMaterial(mat, 0);
        return { node: fallbackNode, crownBaseY: 2.25, ownedMaterials };
    }

    private _createSlot(c: ContestantState): CharacterVisualSlot {
        const root = new Node(`Fruit_${c.id}_${c.theme.id}`);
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

        // 3. Animation pivot holding the auto-fitted GLB fruit model
        const animPivot = new Node('AnimPivot');
        root.addChild(animPivot);

        const fitted = this.createFittedFruitNode(c.theme);
        const modelNode = fitted.node;
        const crownBaseY = fitted.crownBaseY;
        for (let i = 0; i < fitted.ownedMaterials.length; i++) {
            materials.push(fitted.ownedMaterials[i]);
        }
        animPivot.addChild(modelNode);

        // 4. Floating golden #1 leader crown
        const crownNode = new Node('LeaderCrown');
        crownNode.setPosition(0, crownBaseY, 0);
        const crownMr = crownNode.addComponent(MeshRenderer);
        crownMr.mesh = this._sharedCrownMesh;
        crownMr.setMaterial(this._sharedCrownMat, 0);
        crownNode.active = false;
        root.addChild(crownNode);

        return {
            themeId: c.theme.id,
            visualVersion: c.visualVersion,
            root,
            animPivot,
            modelNode,
            shadowNode,
            chevronNode,
            crownNode,
            crownBaseY,
            hopPhase: c.id * 1.17,
            currentBank: 0,
            materials,
        };
    }

    /**
     * Repairs GLB sub-meshes whose glTF primitive omitted a material slot (which Cocos otherwise renders
     * as magenta missing-material), automatically enabling USE_VERTEX_COLOR when the mesh carries a_color.
     */
    private _repairMissingMaterials(instanceRoot: Node): void {
        const renderers = instanceRoot.getComponentsInChildren(MeshRenderer);
        for (let i = 0; i < renderers.length; i++) {
            const mr = renderers[i];
            const mesh = mr.mesh;
            const subCount = Math.max(1, mesh?.struct?.primitives?.length ?? mr.sharedMaterials.length);
            const hasVertexColor = Boolean(
                mesh?.struct?.vertexBundles?.some((bundle) =>
                    bundle.attributes.some((attr) => attr.name === 'a_color')
                )
            );
            const fallbackMat = hasVertexColor ? this._sharedVertexColorMat : this._sharedDefaultLitMat;

            for (let s = 0; s < subCount; s++) {
                const mat = mr.getSharedMaterial(s);
                if (!mat || mat.name === 'missing-material') {
                    mr.setSharedMaterial(fallbackMat, s);
                }
            }
        }
    }

    /**
     * Computes and caches combined local-space bounding-box fit metrics across all child MeshRenderers,
     * keeping authored GLB root transforms intact while grounding every model cleanly at y = 0.
     */
    private _getOrComputeModelFit(modelId: string, instanceRoot: Node): ModelFitMetrics {
        const cached = this._fitCache.get(modelId);
        if (cached) return cached;

        const renderers = instanceRoot.getComponentsInChildren(MeshRenderer);
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;
        let foundBounds = false;

        const accum = new Mat4();
        const local = new Mat4();
        const product = new Mat4();
        const corner = new Vec3();
        const transformed = new Vec3();

        for (let i = 0; i < renderers.length; i++) {
            const mr = renderers[i];
            const mesh = mr.mesh;
            const mMin = mesh?.struct?.minPosition;
            const mMax = mesh?.struct?.maxPosition;
            if (!mMin || !mMax) continue;

            Mat4.identity(accum);
            let cur: Node | null = mr.node;
            while (cur) {
                Mat4.fromRTS(local, cur.rotation, cur.position, cur.scale);
                Mat4.multiply(product, local, accum);
                accum.set(product);
                if (cur === instanceRoot) break;
                cur = cur.parent;
            }

            const xs = [mMin.x, mMax.x];
            const ys = [mMin.y, mMax.y];
            const zs = [mMin.z, mMax.z];
            for (let ix = 0; ix < 2; ix++) {
                for (let iy = 0; iy < 2; iy++) {
                    for (let iz = 0; iz < 2; iz++) {
                        corner.set(xs[ix], ys[iy], zs[iz]);
                        Vec3.transformMat4(transformed, corner, accum);
                        if (transformed.x < minX) minX = transformed.x;
                        if (transformed.y < minY) minY = transformed.y;
                        if (transformed.z < minZ) minZ = transformed.z;
                        if (transformed.x > maxX) maxX = transformed.x;
                        if (transformed.y > maxY) maxY = transformed.y;
                        if (transformed.z > maxZ) maxZ = transformed.z;
                    }
                }
            }
            foundBounds = true;
        }

        let metrics: ModelFitMetrics = FruitCharacterView.FALLBACK_FIT;
        if (foundBounds) {
            const sizeX = Math.max(0.001, maxX - minX);
            const sizeY = Math.max(0.001, maxY - minY);
            const sizeZ = Math.max(0.001, maxZ - minZ);
            const horiz = Math.max(sizeX, sizeZ);

            const scale = Math.min(
                FruitCharacterView.TARGET_HEIGHT / sizeY,
                FruitCharacterView.MAX_FOOTPRINT / horiz
            );
            const centerX = (minX + maxX) * 0.5;
            const centerZ = (minZ + maxZ) * 0.5;
            const finalHeight = sizeY * scale;

            metrics = {
                scale,
                offsetX: -centerX * scale,
                offsetY: -minY * scale,
                offsetZ: -centerZ * scale,
                crownBaseY: finalHeight + 0.34,
            };
        }

        this._fitCache.set(modelId, metrics);
        return metrics;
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
        this._sharedVertexColorMat.destroy();
        this._sharedDefaultLitMat.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
