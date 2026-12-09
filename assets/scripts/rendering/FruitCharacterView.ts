import {
    Color,
    EffectAsset,
    Mat4,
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
import { FruitTheme } from '../config/FruitCatalog';
import { ContestantState } from '../core/GameSimulation';
import { normalizeAngle, shortestAngleDelta } from '../core/MathUtils';
import { CameraCullBounds } from './CameraFollowController';

interface ModelFitMetrics {
    scale: number;
    offsetX: number;
    offsetY: number;
    offsetZ: number;
    crownBaseY: number;
}

interface CompiledMeshPart {
    mesh: Mesh;
    materials: Material[];
    localMat: Mat4 | null;
}

interface CompiledFruitModel {
    fit: ModelFitMetrics;
    parts: CompiledMeshPart[];
    ownedMeshes: Mesh[];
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
    boostAuraNode: Node;
    shieldBubbleNode: Node;
    teamRingNode: Node;
    crownBaseY: number;
    hopPhase: number;
    currentBank: number;
    capturePopTimer: number;
    materials: Material[];
}

const CULL_HALF_X = 28;
const CULL_NORTH_Z = -26;
const CULL_SOUTH_Z = 16;
const MAX_MERGED_VERTS = 60000;

/**
 * Dynamically renders 3D cute fruit characters from any GLB prefab loaded into assets/resources/models/:
 * - Automatically merges same-material sub-meshes per GLB at runtime (e.g. Grape 21 -> 2 draw calls!)
 * - Automatically fits arbitrary GLB bounds/pivots to compact, agile tabletop proportions & flush ground contact
 * - Preserves authored single- and multi-material PBR textures/colors intact (stems, leaves, faces)
 * - Frustum-bounds offscreen culling skips rendering & transform updates for far-offscreen bots
 * - Procedural hop, squash-stretch, forward lean (+12°), curve banking (±18°), contact shadow, chevron & #1 crown
 */
export class FruitCharacterView {
    public readonly root: Node;
    private readonly _prefabs: Map<string, Prefab> = new Map();
    private readonly _compiledModels: Map<string, CompiledFruitModel> = new Map();
    private readonly _chevronMats: Map<string, Material> = new Map();
    private readonly _slots: Map<number, CharacterVisualSlot> = new Map();
    private readonly _seenIds: Set<number> = new Set();

    private readonly _sharedShadowMesh: Mesh;
    private readonly _sharedChevronMesh: Mesh;
    private readonly _sharedCrownMesh: Mesh;
    private readonly _sharedFallbackMesh: Mesh;
    private readonly _sharedAuraRingMesh: Mesh;
    private readonly _sharedShieldMesh: Mesh;
    private readonly _sharedShadowMat: Material;
    private readonly _sharedCrownMat: Material;
    private readonly _sharedBoostAuraMat: Material;
    private readonly _sharedShieldMat: Material;
    private readonly _sharedTeamRedMat: Material;
    private readonly _sharedTeamBlueMat: Material;
    private readonly _sharedVertexColorMat: Material;
    private readonly _sharedDefaultLitMat: Material;

    // Compact, nimble in-arena character proportions (~23% smaller than original 2.05/2.15)
    private static readonly TARGET_HEIGHT = 1.58;
    private static readonly MAX_FOOTPRINT = 1.65;
    private static readonly FALLBACK_FIT: ModelFitMetrics = {
        scale: 0.83,
        offsetX: 0,
        offsetY: 0.952 * 0.83,
        offsetZ: 0,
        crownBaseY: 1.88,
    };

    constructor(parent: Node) {
        this.root = new Node('FruitCharactersRoot');
        parent.addChild(this.root);

        this._sharedShadowMesh = this._createDiskMesh(0.74, 16, 0.025);
        this._sharedChevronMesh = this._createChevronMesh(0.04);
        this._sharedCrownMesh = this._createRoyalCrownMesh();
        this._sharedFallbackMesh = utils.MeshUtils.createMesh(primitives.sphere(0.74, { segments: 14 }));
        this._sharedAuraRingMesh = this._createRingMesh(0.78, 1.06, 20, 0.055);
        this._sharedShieldMesh = utils.MeshUtils.createMesh(primitives.sphere(1.06, { segments: 14 }));

        this._sharedShadowMat = new Material();
        this._sharedShadowMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._sharedShadowMat.setProperty('mainColor', new Color(26, 22, 36, 95));

        this._sharedBoostAuraMat = new Material();
        this._sharedBoostAuraMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._sharedBoostAuraMat.setProperty('mainColor', new Color(82, 236, 255, 195));

        this._sharedShieldMat = new Material();
        this._sharedShieldMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._sharedShieldMat.setProperty('mainColor', new Color(96, 232, 255, 82));

        this._sharedTeamRedMat = new Material();
        this._sharedTeamRedMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._sharedTeamRedMat.setProperty('mainColor', new Color(248, 68, 102, 205));

        this._sharedTeamBlueMat = new Material();
        this._sharedTeamBlueMat.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this._sharedTeamBlueMat.setProperty('mainColor', new Color(46, 152, 252, 205));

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
        this._destroyCompiledModels();
        this._prefabs.clear();
        prefabs.forEach((prefab, id) => {
            if (prefab) {
                this._prefabs.set(id, prefab);
            }
        });
    }

    /**
     * Incrementally registers a progressively loaded GLB prefab and upgrades any active fallback slots.
     */
    public addPrefab(id: string, prefab: Prefab): void {
        if (!id || !prefab) return;
        this._prefabs.set(id, prefab);
        const existingCompiled = this._compiledModels.get(id);
        if (existingCompiled) {
            for (const m of existingCompiled.ownedMeshes) m.destroy();
            this._compiledModels.delete(id);
        }
        // Destroy active slots using this fruit so they upgrade smoothly to the real GLB on next sync()
        const toUpgrade: number[] = [];
        this._slots.forEach((slot, cid) => {
            if (slot.themeId === id) toUpgrade.push(cid);
        });
        for (const cid of toUpgrade) {
            const s = this._slots.get(cid);
            if (s) {
                this._destroySlot(s);
                this._slots.delete(cid);
            }
        }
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

    public triggerCaptureBounce(contestantId: number): void {
        const slot = this._slots.get(contestantId);
        if (slot) slot.capturePopTimer = 0.32;
    }

    public sync(
        contestants: readonly ContestantState[],
        leaderId: number | null,
        dt: number,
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
        const seen = this._seenIds;
        seen.clear();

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
                if (slot.root.active) slot.root.active = false;
                continue;
            }

            const rx = c.prevX + (c.x - c.prevX) * a;
            const rz = c.prevZ + (c.z - c.prevZ) * a;
            const rAngle = normalizeAngle(c.prevAngle + shortestAngleDelta(c.prevAngle, c.angle) * a);

            // Offscreen frustum-bounds culling for distant AI bots
            if (useCull && c.isBot) {
                const dx = rx - camTargetX!;
                const dz = rz - camTargetZ!;
                if (Math.abs(dx) > halfX || dz < northZ || dz > southZ) {
                    if (slot.root.active) slot.root.active = false;
                    continue;
                }
            }

            if (!slot.root.active) slot.root.active = true;
            slot.root.setPosition(rx, 0, rz);

            const yawRad = Math.atan2(Math.cos(rAngle), Math.sin(rAngle));
            const yawDeg = (yawRad * 180) / Math.PI;
            slot.root.setRotationFromEuler(0, yawDeg, 0);

            // Speed-reactive hop, capture celebration pop, forward lean & banking
            const isBoosted = c.wallBoosting || c.speedOrbTimer > 0 || (!c.isBot && playerStreakActive);
            const hopRate = c.freezeTimer > 0 ? 6.5 : isBoosted ? 15.0 : 11.5;
            slot.hopPhase += dt * hopRate;
            const bounce = Math.abs(Math.sin(slot.hopPhase));
            let popBoost = 0;
            if (slot.capturePopTimer > 0) {
                slot.capturePopTimer = Math.max(0, slot.capturePopTimer - dt);
                const u = 1 - slot.capturePopTimer / 0.32;
                popBoost = Math.sin(u * Math.PI) * 0.28;
            }
            const hopY = bounce * (isBoosted ? 0.21 : 0.17) + popBoost;
            const squashY = 0.92 + bounce * 0.15 + popBoost * 0.35;
            const squashXZ = 1.0 / Math.sqrt(squashY);

            const targetBank = Math.max(-20, Math.min(20, -c.angularVelocity * 3.4));
            slot.currentBank += (targetBank - slot.currentBank) * Math.min(1, dt * 14);

            slot.animPivot.setPosition(0, hopY, 0);
            slot.animPivot.setScale(squashXZ, squashY, squashXZ);
            slot.animPivot.setRotationFromEuler(isBoosted ? 17 : 12, 0, slot.currentBank);

            const shadowScale = 1.0 - bounce * 0.14;
            slot.shadowNode.setScale(shadowScale, 1, shadowScale);

            // Wall-Boost / Speed-Orb spinning aura ring
            if (slot.boostAuraNode.active !== isBoosted) {
                slot.boostAuraNode.active = isBoosted;
            }
            if (isBoosted) {
                const pulse = 1.0 + Math.sin(slot.hopPhase * 1.4) * 0.1;
                slot.boostAuraNode.setScale(pulse, 1, pulse);
                slot.boostAuraNode.setRotationFromEuler(0, (slot.hopPhase * 42) % 360, 0);
            }

            // Shield Orb translucent bubble
            const hasShield = c.shieldTimer > 0;
            if (slot.shieldBubbleNode.active !== hasShield) {
                slot.shieldBubbleNode.active = hasShield;
            }
            if (hasShield) {
                const sp = 1.0 + Math.sin(slot.hopPhase * 1.2) * 0.05;
                slot.shieldBubbleNode.setScale(sp, sp, sp);
            }

            // Team ring (Teams mode)
            const showTeam = c.teamId > 0;
            if (slot.teamRingNode.active !== showTeam) {
                slot.teamRingNode.active = showTeam;
            }

            // Crown for current #1 leader
            const isLeader = leaderId === c.id;
            if (slot.crownNode.active !== isLeader) {
                slot.crownNode.active = isLeader;
            }
            if (isLeader) {
                slot.crownNode.setPosition(0, slot.crownBaseY + hopY * 1.15, 0);
                slot.crownNode.setRotationFromEuler(0, (slot.hopPhase * 32) % 360, 0);
            }
        }

        this._slots.forEach((slot, id) => {
            if (!seen.has(id) && slot.root.active) {
                slot.root.active = false;
            }
        });
    }

    private _destroySlot(slot: CharacterVisualSlot): void {
        for (const m of slot.materials) m.destroy();
        if (slot.root.isValid) slot.root.destroy();
    }

    /**
     * Instantiates an auto-fitted, material-repaired, runtime-batched 3D node for any FruitTheme.
     * Pass sizeMultiplier > 1 (e.g. 1.28) for the Start Menu showcase medallion.
     */
    public createFittedFruitNode(
        theme: FruitTheme,
        sizeMultiplier: number = 1.0
    ): {
        node: Node;
        crownBaseY: number;
        ownedMaterials: Material[];
    } {
        const modelKey = this._prefabs.has(theme.modelType) ? theme.modelType : theme.id;
        const prefab = this._prefabs.get(modelKey);
        const ownedMaterials: Material[] = [];

        if (prefab) {
            const compiled = this._getOrCompileModel(modelKey, prefab);
            if (compiled && compiled.parts.length > 0) {
                const fit = compiled.fit;
                const s = fit.scale * sizeMultiplier;
                const fitWrapper = new Node(`ModelFit_${theme.id}`);
                fitWrapper.setScale(s, s, s);
                fitWrapper.setPosition(
                    fit.offsetX * sizeMultiplier,
                    fit.offsetY * sizeMultiplier,
                    fit.offsetZ * sizeMultiplier
                );

                for (let i = 0; i < compiled.parts.length; i++) {
                    const part = compiled.parts[i];
                    const partNode = new Node(`Part_${i}`);
                    if (part.localMat) {
                        const pos = new Vec3();
                        const rot = new Quat();
                        const scale = new Vec3();
                        part.localMat.getTranslation(pos);
                        part.localMat.getRotation(rot);
                        part.localMat.getScale(scale);
                        partNode.setPosition(pos);
                        partNode.setRotation(rot);
                        partNode.setScale(scale);
                    }
                    const mr = partNode.addComponent(MeshRenderer);
                    mr.mesh = part.mesh;
                    for (let m = 0; m < part.materials.length; m++) {
                        mr.setSharedMaterial(part.materials[m], m);
                    }
                    fitWrapper.addChild(partNode);
                }

                return {
                    node: fitWrapper,
                    crownBaseY: fit.crownBaseY * sizeMultiplier,
                    ownedMaterials,
                };
            }

            // Safe fallback to direct prefab instantiation if compilation yielded no parts
            const fitWrapper = new Node(`ModelFit_${theme.id}`);
            const instance = instantiate(prefab);
            this._repairMissingMaterials(instance);
            const fit = this._computeModelFit(instance);
            const s = fit.scale * sizeMultiplier;
            fitWrapper.setScale(s, s, s);
            fitWrapper.setPosition(
                fit.offsetX * sizeMultiplier,
                fit.offsetY * sizeMultiplier,
                fit.offsetZ * sizeMultiplier
            );
            fitWrapper.addChild(instance);
            return { node: fitWrapper, crownBaseY: fit.crownBaseY * sizeMultiplier, ownedMaterials };
        }

        const fallbackNode = new Node(`FallbackFruit_${theme.id}`);
        fallbackNode.setPosition(0, 0.74 * sizeMultiplier, 0);
        fallbackNode.setScale(sizeMultiplier, sizeMultiplier, sizeMultiplier);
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
        return { node: fallbackNode, crownBaseY: 1.85 * sizeMultiplier, ownedMaterials };
    }

    /**
     * Compiles a GLB prefab once into a compact set of merged meshes grouped by shared Material.
     * Collapses multi-node GLBs (e.g. Grape: 21 meshes -> 2, Blueberry: 17 -> 2, Peach/Watermelon: 13 -> 2)
     * with automatic safety fallback for any incompatible vertex layouts.
     */
    private _getOrCompileModel(modelKey: string, prefab: Prefab): CompiledFruitModel | null {
        const cached = this._compiledModels.get(modelKey);
        if (cached) return cached;

        const instance = instantiate(prefab);
        try {
            this._repairMissingMaterials(instance);
            const fit = this._computeModelFit(instance);
            const renderers = instance.getComponentsInChildren(MeshRenderer);

            interface MeshBucketItem {
                mesh: Mesh;
                localMat: Mat4;
                verts: number;
            }

            const buckets = new Map<Material, MeshBucketItem[]>();
            const unmergedParts: CompiledMeshPart[] = [];
            const ownedMeshes: Mesh[] = [];

            for (let i = 0; i < renderers.length; i++) {
                const mr = renderers[i];
                const mesh = mr.mesh;
                if (!mesh) continue;

                const localMat = this._computeLocalMatrix(mr.node, instance);
                const subCount = Math.max(1, mesh.struct?.primitives?.length ?? mr.sharedMaterials.length);
                const mats: Material[] = [];
                for (let s = 0; s < subCount; s++) {
                    const mat = mr.getSharedMaterial(s) ?? this._sharedDefaultLitMat;
                    mats.push(mat);
                }

                // Multi-submesh primitives stay intact; single-submesh primitives group by material for merging
                if (subCount === 1) {
                    const mat = mats[0];
                    const verts = mesh.struct?.vertexBundles?.[0]?.view?.count ?? 0;
                    let list = buckets.get(mat);
                    if (!list) {
                        list = [];
                        buckets.set(mat, list);
                    }
                    list.push({ mesh, localMat, verts });
                } else {
                    unmergedParts.push({
                        mesh,
                        materials: mats,
                        localMat: this._isIdentityMat(localMat) ? null : localMat,
                    });
                }
            }

            const parts: CompiledMeshPart[] = [];

            buckets.forEach((items, mat) => {
                if (items.length === 1) {
                    const only = items[0];
                    parts.push({
                        mesh: only.mesh,
                        materials: [mat],
                        localMat: this._isIdentityMat(only.localMat) ? null : only.localMat,
                    });
                    return;
                }

                // Filter items that retain CPU vertex/index data for safe runtime merging
                const mergeable: MeshBucketItem[] = [];
                for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    const data = item.mesh.data;
                    if (item.mesh.allowDataAccess !== false && data && data.byteLength > 0) {
                        mergeable.push(item);
                    } else {
                        parts.push({
                            mesh: item.mesh,
                            materials: [mat],
                            localMat: this._isIdentityMat(item.localMat) ? null : item.localMat,
                        });
                    }
                }

                if (mergeable.length <= 1) {
                    if (mergeable.length === 1) {
                        const only = mergeable[0];
                        parts.push({
                            mesh: only.mesh,
                            materials: [mat],
                            localMat: this._isIdentityMat(only.localMat) ? null : only.localMat,
                        });
                    }
                    return;
                }

                // Group compatible meshes sharing the exact same Material into merged draw calls
                const consumed = new Uint8Array(mergeable.length);
                for (let i = 0; i < mergeable.length; i++) {
                    if (consumed[i]) continue;
                    consumed[i] = 1;
                    const base = mergeable[i];

                    // Find compatible peers before allocating a merged Mesh (avoids unnecessary 1-item clones)
                    const groupIndices: number[] = [i];
                    let totalVerts = base.verts;
                    for (let j = i + 1; j < mergeable.length; j++) {
                        if (consumed[j]) continue;
                        const peer = mergeable[j];
                        if (totalVerts + peer.verts > MAX_MERGED_VERTS) continue;
                        try {
                            if (base.mesh.validateMergingMesh(peer.mesh)) {
                                consumed[j] = 1;
                                groupIndices.push(j);
                                totalVerts += peer.verts;
                            }
                        } catch {
                            // Incompatible peer remains unmerged
                        }
                    }

                    if (groupIndices.length === 1) {
                        parts.push({
                            mesh: base.mesh,
                            materials: [mat],
                            localMat: this._isIdentityMat(base.localMat) ? null : base.localMat,
                        });
                        continue;
                    }

                    let merged: Mesh | null = null;
                    let mergedCount = 0;
                    const failedIndices: number[] = [];
                    try {
                        merged = new Mesh();
                        for (let k = 0; k < groupIndices.length; k++) {
                            const item = mergeable[groupIndices[k]];
                            if (merged.merge(item.mesh, item.localMat, true)) {
                                mergedCount++;
                            } else {
                                failedIndices.push(groupIndices[k]);
                            }
                        }
                    } catch {
                        if (merged) {
                            merged.destroy();
                            merged = null;
                        }
                        mergedCount = 0;
                    }

                    if (merged && mergedCount > 0) {
                        if (merged.renderingSubMeshes.length === 0) {
                            merged.initialize();
                        }
                        ownedMeshes.push(merged);
                        parts.push({ mesh: merged, materials: [mat], localMat: null });
                        for (let k = 0; k < failedIndices.length; k++) {
                            const item = mergeable[failedIndices[k]];
                            parts.push({
                                mesh: item.mesh,
                                materials: [mat],
                                localMat: this._isIdentityMat(item.localMat) ? null : item.localMat,
                            });
                        }
                    } else {
                        if (merged) merged.destroy();
                        for (let k = 0; k < groupIndices.length; k++) {
                            const item = mergeable[groupIndices[k]];
                            parts.push({
                                mesh: item.mesh,
                                materials: [mat],
                                localMat: this._isIdentityMat(item.localMat) ? null : item.localMat,
                            });
                        }
                    }
                }
            });

            for (let i = 0; i < unmergedParts.length; i++) {
                parts.push(unmergedParts[i]);
            }

            const compiled: CompiledFruitModel = { fit, parts, ownedMeshes };
            this._compiledModels.set(modelKey, compiled);
            return compiled;
        } catch {
            return null;
        } finally {
            if (instance.isValid) {
                instance.destroy();
            }
        }
    }

    private _getOrCreateChevronMaterial(theme: FruitTheme): Material {
        let mat = this._chevronMats.get(theme.id);
        if (!mat) {
            mat = new Material();
            mat.initialize({ effectName: 'builtin-unlit', technique: 1 });
            mat.setProperty(
                'mainColor',
                new Color(
                    Math.min(255, theme.territoryColor.r + 35),
                    Math.min(255, theme.territoryColor.g + 35),
                    Math.min(255, theme.territoryColor.b + 35),
                    220
                )
            );
            this._chevronMats.set(theme.id, mat);
        }
        return mat;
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

        // 2. Forward directional ground chevron (+Z front) — shown only for player so bots stay clean
        const chevronNode = new Node('DirectionChevron');
        const chevronMr = chevronNode.addComponent(MeshRenderer);
        chevronMr.mesh = this._sharedChevronMesh;
        chevronMr.setSharedMaterial(this._getOrCreateChevronMaterial(c.theme), 0);
        chevronNode.active = !c.isBot;
        root.addChild(chevronNode);

        // 3. Animation pivot holding the auto-fitted, batched GLB fruit model
        const animPivot = new Node('AnimPivot');
        root.addChild(animPivot);

        const fitted = this.createFittedFruitNode(c.theme, 1.0);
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

        // 5. Wall-Boost / Speed-Orb aura ring
        const boostAuraNode = new Node('BoostAura');
        const boostMr = boostAuraNode.addComponent(MeshRenderer);
        boostMr.mesh = this._sharedAuraRingMesh;
        boostMr.setSharedMaterial(this._sharedBoostAuraMat, 0);
        boostAuraNode.active = false;
        root.addChild(boostAuraNode);

        // 6. Shield Orb bubble
        const shieldBubbleNode = new Node('ShieldBubble');
        shieldBubbleNode.setPosition(0, 0.82, 0);
        const shieldMr = shieldBubbleNode.addComponent(MeshRenderer);
        shieldMr.mesh = this._sharedShieldMesh;
        shieldMr.setSharedMaterial(this._sharedShieldMat, 0);
        shieldBubbleNode.active = false;
        root.addChild(shieldBubbleNode);

        // 7. Team Squad indicator halo (y = 0.032 prevents ground Z-fighting)
        const teamRingNode = new Node('TeamRing');
        teamRingNode.setPosition(0, 0.032, 0);
        teamRingNode.setScale(0.92, 1, 0.92);
        const teamMr = teamRingNode.addComponent(MeshRenderer);
        teamMr.mesh = this._sharedAuraRingMesh;
        teamMr.setSharedMaterial(c.teamId === 2 ? this._sharedTeamBlueMat : this._sharedTeamRedMat, 0);
        teamRingNode.active = c.teamId > 0;
        root.addChild(teamRingNode);

        return {
            themeId: c.theme.id,
            visualVersion: c.visualVersion,
            root,
            animPivot,
            modelNode,
            shadowNode,
            chevronNode,
            crownNode,
            boostAuraNode,
            shieldBubbleNode,
            teamRingNode,
            crownBaseY,
            hopPhase: c.id * 1.17,
            currentBank: 0,
            capturePopTimer: 0,
            materials,
        };
    }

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

    private _computeLocalMatrix(node: Node, instanceRoot: Node): Mat4 {
        const accum = new Mat4();
        const local = new Mat4();
        const product = new Mat4();
        Mat4.identity(accum);
        let cur: Node | null = node;
        while (cur) {
            Mat4.fromRTS(local, cur.rotation, cur.position, cur.scale);
            Mat4.multiply(product, local, accum);
            accum.set(product);
            if (cur === instanceRoot) break;
            cur = cur.parent;
        }
        return accum;
    }

    private _isIdentityMat(m: Mat4): boolean {
        return (
            Math.abs(m.m00 - 1) < 1e-5 &&
            Math.abs(m.m05 - 1) < 1e-5 &&
            Math.abs(m.m10 - 1) < 1e-5 &&
            Math.abs(m.m15 - 1) < 1e-5 &&
            Math.abs(m.m01) < 1e-5 &&
            Math.abs(m.m02) < 1e-5 &&
            Math.abs(m.m03) < 1e-5 &&
            Math.abs(m.m04) < 1e-5 &&
            Math.abs(m.m06) < 1e-5 &&
            Math.abs(m.m07) < 1e-5 &&
            Math.abs(m.m08) < 1e-5 &&
            Math.abs(m.m09) < 1e-5 &&
            Math.abs(m.m11) < 1e-5 &&
            Math.abs(m.m12) < 1e-5 &&
            Math.abs(m.m13) < 1e-5 &&
            Math.abs(m.m14) < 1e-5
        );
    }

    private _computeModelFit(instanceRoot: Node): ModelFitMetrics {
        const renderers = instanceRoot.getComponentsInChildren(MeshRenderer);
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;
        let foundBounds = false;

        const corner = new Vec3();
        const transformed = new Vec3();

        for (let i = 0; i < renderers.length; i++) {
            const mr = renderers[i];
            const mesh = mr.mesh;
            const mMin = mesh?.struct?.minPosition;
            const mMax = mesh?.struct?.maxPosition;
            if (!mMin || !mMax) continue;

            const accum = this._computeLocalMatrix(mr.node, instanceRoot);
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

        if (!foundBounds) {
            return FruitCharacterView.FALLBACK_FIT;
        }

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

        return {
            scale,
            offsetX: -centerX * scale,
            offsetY: -minY * scale,
            offsetZ: -centerZ * scale,
            crownBaseY: finalHeight + 0.28,
        };
    }

    private _createRingMesh(innerR: number, outerR: number, segments: number, y: number): Mesh {
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i <= segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const cs = Math.cos(t);
            const sn = Math.sin(t);
            positions.push(cs * innerR, y, sn * innerR, cs * outerR, y, sn * outerR);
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
            0, y, 1.28,
            -0.42, y, 0.76,
            0.42, y, 0.76,
            0, y, 0.92,
        ];
        const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
        const uvs = [0.5, 1, 0, 0, 1, 0, 0.5, 0.3];
        // Single-sided +Y upward CCW winding for clean V-chevron facing +Z
        const indices = [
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

    /**
     * Procedural 5-point royal golden crown mesh (band + 5 flared prongs) replacing the plain cone.
     */
    private _createRoyalCrownMesh(): Mesh {
        const prongs = 5;
        const segs = prongs * 2; // alternating peak & valley around circumference
        const rBot = 0.25;
        const rValley = 0.29;
        const rPeak = 0.34;
        const yBot = 0.0;
        const yValley = 0.16;
        const yPeak = 0.38;

        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i <= segs; i++) {
            const ang = (i / segs) * Math.PI * 2;
            const cs = Math.cos(ang);
            const sn = Math.sin(ang);
            const isPeak = i % 2 === 0;
            const rTop = isPeak ? rPeak : rValley;
            const yTop = isPeak ? yPeak : yValley;

            // Outer bottom & top ring vertices
            positions.push(cs * rBot, yBot, sn * rBot);
            normals.push(cs, 0.2, sn);
            uvs.push(i / segs, 0);

            positions.push(cs * rTop, yTop, sn * rTop);
            normals.push(cs, 0.4, sn);
            uvs.push(i / segs, 1);
        }

        // Outer faces + inner back faces (so hollow crown interior renders cleanly from tilted camera)
        for (let i = 0; i < segs; i++) {
            const a = i * 2;
            const b = a + 1;
            const c = a + 2;
            const d = a + 3;
            indices.push(a, c, b, b, c, d);
            indices.push(a, b, c, b, d, c);
        }

        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _destroyCompiledModels(): void {
        this._compiledModels.forEach((compiled) => {
            for (const m of compiled.ownedMeshes) {
                m.destroy();
            }
        });
        this._compiledModels.clear();
    }

    public destroy(): void {
        this.reset();
        this._destroyCompiledModels();
        this._chevronMats.forEach((mat) => mat.destroy());
        this._chevronMats.clear();
        this._sharedShadowMesh.destroy();
        this._sharedChevronMesh.destroy();
        this._sharedCrownMesh.destroy();
        this._sharedFallbackMesh.destroy();
        this._sharedAuraRingMesh.destroy();
        this._sharedShieldMesh.destroy();
        this._sharedShadowMat.destroy();
        this._sharedCrownMat.destroy();
        this._sharedBoostAuraMat.destroy();
        this._sharedShieldMat.destroy();
        this._sharedTeamRedMat.destroy();
        this._sharedTeamBlueMat.destroy();
        this._sharedVertexColorMat.destroy();
        this._sharedDefaultLitMat.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
