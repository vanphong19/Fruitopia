import {
    Camera,
    Color,
    EffectAsset,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    RenderTexture,
    gfx,
    primitives,
    utils,
} from 'cc';
import { ArenaShapeId, getArenaShapeMeta, sampleArenaBoundaryPoints } from '../config/ArenaShapes';
import { FruitTheme, RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { WorldId, getWorld } from '../config/ProgressionConfig';
import { GraphicsQuality } from '../data/PlayerProgressStore';
import { FruitCharacterView } from './FruitCharacterView';

// Isolated layer bit (distinct from DEFAULT = 1<<30 and UI_2D = 1<<25) so MainCamera never sees the preview stage
const PREVIEW_LAYER = 1 << 1;

export type PreviewStageMode = 'home_island' | 'pedestal' | 'unlock_spotlight';
export type PreviewCelebrationKind = 'tap' | 'select' | 'unlock';

interface CachedPreviewEntry {
    node: Node;
    ownedMaterials: Material[];
}

/**
 * Interactive off-screen 3D turntable stage rendering crisp 512x512 transparent RenderTexture previews
 * for Home (3D mini-island + fruit), Fruit Collection (3D inspection pedestal), and Unlock Celebration:
 * - Full 360° pointer/touch drag rotation with smooth angular momentum & pitch inspection tilt
 * - Expressive procedural animations: breathing squash-stretch, periodic micro-hops, tap 360° jump-spin,
 *   selection pop-in bounce, and unlock celebration sparkles
 * - Real 3D miniature shaped islands (Circle, Starfruit, Crescent, Twin Lagoon) with waving flag on Home
 */
export class FruitPreviewStage {
    public readonly root: Node;
    public readonly renderTexture: RenderTexture;

    private readonly _characterView: FruitCharacterView;
    private readonly _camera: Camera;
    private readonly _camNode: Node;
    private readonly _stagePivot: Node;
    private readonly _fruitHolder: Node;
    private readonly _fruitAnimNode: Node;
    private readonly _islandRoot: Node;
    private readonly _pedestalRoot: Node;
    private readonly _sparkleRoot: Node;
    private readonly _shadowNode: Node;
    private readonly _lockedRingNode: Node;
    private _flagBannerNode: Node | null = null;
    private _foamHaloNode: Node | null = null;

    private readonly _cache: Map<string, CachedPreviewEntry> = new Map();
    private readonly _sparkleNodes: Node[] = [];
    private readonly _staticMeshes: Mesh[] = [];
    private readonly _islandMeshes: Mesh[] = [];
    private readonly _ownedMaterials: Material[] = [];
    private _islandTopMat: Material;
    private _islandCreamMat: Material;
    private _islandCliffMat: Material;
    private _foamMat: Material;
    private _flagRedMat: Material;
    private _poleMat: Material;

    private _catalog: FruitTheme[] = [];
    private _unlockedCatalog: FruitTheme[] = [];
    private _selectedId: string = RANDOM_FRUIT_ID;
    private _displayedId: string | null = null;
    private _mode: PreviewStageMode = 'home_island';
    private _worldId: WorldId = 'strawberry';
    private _builtWorldId: WorldId | null = null;
    private _active: boolean = false;
    private _lockedVisual: boolean = false;
    private _texSize: number = 512;

    // Interactive rotation & physics state
    private _yawDeg: number = 14;
    private _pitchDeg: number = 6;
    private _yawVelocity: number = 0;
    private _dragging: boolean = false;
    private _idleResumeTimer: number = 1.4;

    // Procedural animation clocks
    private _animTime: number = 0;
    private _popProgress: number = 1;
    private _celebrateKind: PreviewCelebrationKind | null = null;
    private _celebrateTimer: number = 0;
    private _celebrateDuration: number = 0.45;
    private _randomCycleTimer: number = 0;
    private _randomCycleIndex: number = 0;

    constructor(parent: Node, characterView: FruitCharacterView) {
        this._characterView = characterView;

        this.root = new Node('FruitPreviewStage');
        this.root.layer = PREVIEW_LAYER;
        this.root.setPosition(0, -180, 0);
        parent.addChild(this.root);

        this.renderTexture = new RenderTexture();
        this.renderTexture.reset({ width: this._texSize, height: this._texSize });
        this.renderTexture.setFilters(RenderTexture.Filter.LINEAR, RenderTexture.Filter.LINEAR);

        // Master pivot rotates on yaw + pitch when player drags 360°
        this._stagePivot = new Node('PreviewStagePivot');
        this._stagePivot.layer = PREVIEW_LAYER;
        this.root.addChild(this._stagePivot);

        this._islandRoot = new Node('PreviewMiniIsland');
        this._islandRoot.layer = PREVIEW_LAYER;
        this._stagePivot.addChild(this._islandRoot);

        this._pedestalRoot = new Node('PreviewPedestal');
        this._pedestalRoot.layer = PREVIEW_LAYER;
        this._stagePivot.addChild(this._pedestalRoot);

        this._sparkleRoot = new Node('PreviewSparkles');
        this._sparkleRoot.layer = PREVIEW_LAYER;
        this._stagePivot.addChild(this._sparkleRoot);

        this._fruitHolder = new Node('PreviewFruitHolder');
        this._fruitHolder.layer = PREVIEW_LAYER;
        this._stagePivot.addChild(this._fruitHolder);

        this._fruitAnimNode = new Node('PreviewFruitAnim');
        this._fruitAnimNode.layer = PREVIEW_LAYER;
        this._fruitHolder.addChild(this._fruitAnimNode);

        // Shared materials
        this._islandTopMat = this._createLitMat(new Color(255, 68, 108, 255), 0.48);
        this._islandCreamMat = this._createLitMat(new Color(255, 247, 230, 255), 0.55);
        this._islandCliffMat = this._createLitMat(new Color(124, 77, 48, 255), 0.72);
        this._foamMat = this._createUnlitMat(new Color(255, 255, 255, 118), true);
        this._flagRedMat = this._createUnlitMat(new Color(255, 59, 92, 255), false);
        this._poleMat = this._createLitMat(new Color(255, 245, 224, 255), 0.35);

        // Contact shadow beneath fruit
        this._shadowNode = this._createDiskNode('FruitContactShadow', 0.82, 0.02, new Color(24, 20, 48, 92), true);
        this._fruitHolder.addChild(this._shadowNode);

        // Subtle mystery halo ring for locked fruit inspection
        this._lockedRingNode = this._createRingNode('LockedInspectRing', 0.92, 1.18, 0.04, new Color(255, 217, 46, 175));
        this._lockedRingNode.active = false;
        this._fruitHolder.addChild(this._lockedRingNode);

        this._buildPedestal();
        this._buildUnlockSparkles();
        this._rebuildMiniIsland(this._worldId);

        this._camNode = new Node('PreviewCamera');
        this._camNode.layer = PREVIEW_LAYER;
        this.root.addChild(this._camNode);

        const cam = this._camNode.addComponent(Camera);
        cam.projection = Camera.ProjectionType.PERSPECTIVE;
        cam.fov = 34;
        cam.near = 0.2;
        cam.far = 35;
        cam.visibility = PREVIEW_LAYER;
        cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        cam.clearColor = new Color(0, 0, 0, 0);
        cam.priority = -5;
        cam.targetTexture = this.renderTexture;
        this._camera = cam;

        this._applyStageModeLayout();
        this.setActive(false);
    }

    public get yawDeg(): number {
        return this._yawDeg;
    }

    public get pitchDeg(): number {
        return this._pitchDeg;
    }

    public get isDragging(): boolean {
        return this._dragging;
    }

    public get stageMode(): PreviewStageMode {
        return this._mode;
    }

    public setQuality(quality: GraphicsQuality): void {
        const nextSize = quality === 'lite' ? 384 : 512;
        if (nextSize === this._texSize) return;
        this._texSize = nextSize;
        this.renderTexture.reset({ width: nextSize, height: nextSize });
    }

    public setStageMode(mode: PreviewStageMode): void {
        if (this._mode === mode) return;
        this._mode = mode;
        if (!this._dragging) {
            this._yawDeg = 14;
            this._yawVelocity = 0;
            this._idleResumeTimer = 1.4;
        }
        this._applyStageModeLayout();
    }

    public setWorld(worldId: WorldId): void {
        this._worldId = worldId;
        if (this._builtWorldId !== worldId) {
            this._rebuildMiniIsland(worldId);
        }
    }

    public setLockedVisual(locked: boolean): void {
        this._lockedVisual = locked;
        this._lockedRingNode.active = locked && this._mode === 'pedestal';
    }

    public setCatalog(catalog: readonly FruitTheme[]): void {
        this._clearCache();
        this._catalog = catalog.slice();
        if (this._unlockedCatalog.length === 0) {
            this._unlockedCatalog = this._catalog.slice();
        }
        this._randomCycleIndex = 0;
        this._randomCycleTimer = 0;
        this._applySelection();
    }

    public setUnlockedCatalog(unlockedThemes: readonly FruitTheme[]): void {
        this._unlockedCatalog = unlockedThemes.length > 0 ? unlockedThemes.slice() : this._catalog.slice();
        this._randomCycleIndex = 0;
        if (this._selectedId === RANDOM_FRUIT_ID) {
            this._applySelection();
        }
    }

    public invalidateFruitCache(fruitId: string): void {
        const entry = this._cache.get(fruitId);
        if (!entry) return;
        for (const m of entry.ownedMaterials) m.destroy();
        if (entry.node.isValid) entry.node.destroy();
        this._cache.delete(fruitId);
        if (this._displayedId === fruitId) {
            this._displayedId = null;
            this._applySelection();
        }
    }

    public setSelectedFruit(selectedId: string, celebrate: boolean = false): void {
        const next = selectedId || RANDOM_FRUIT_ID;
        const changed = next !== this._selectedId;
        if (!changed && !celebrate && this._displayedId !== null) return;
        this._selectedId = next;
        this._randomCycleTimer = 0;
        this._applySelection();
        if (celebrate || changed) {
            this.triggerCelebration('select');
        }
    }

    public setActive(active: boolean): void {
        this._active = active;
        this.root.active = active;
        this._camera.enabled = active;
        if (!active) {
            this._dragging = false;
            this._yawVelocity = 0;
        }
    }

    /** Begins manual 360° pointer/touch orbit rotation. */
    public beginDrag(): void {
        this._dragging = true;
        this._yawVelocity = 0;
        this._idleResumeTimer = 2.4;
    }

    /** Applies horizontal yaw & vertical pitch delta in UI pixels. */
    public dragBy(deltaX: number, deltaY: number): void {
        if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;
        this._dragging = true;
        this._yawDeg = (this._yawDeg + deltaX * 0.78) % 360;
        this._pitchDeg = Math.max(-14, Math.min(24, this._pitchDeg + deltaY * 0.28));
        this._yawVelocity = Math.max(-540, Math.min(540, deltaX * 34));
        this._idleResumeTimer = 2.2;
    }

    /** Ends manual drag; coasts with smooth angular inertia or triggers joyful hop on tap. */
    public endDrag(wasTap: boolean = false): void {
        this._dragging = false;
        this._idleResumeTimer = 2.0;
        if (wasTap) {
            this._yawVelocity = 0;
            this.triggerCelebration('tap');
        }
    }

    /** Triggers an expressive procedural fruit bounce/spin animation. */
    public triggerCelebration(kind: PreviewCelebrationKind): void {
        this._celebrateKind = kind;
        this._celebrateTimer = 0;
        this._celebrateDuration = kind === 'unlock' ? 0.88 : kind === 'tap' ? 0.52 : 0.28;
        if (kind === 'select') {
            this._popProgress = 0;
        }
    }

    public update(dt: number): void {
        if (!this._active || this._catalog.length === 0) return;
        const safeDt = Math.min(0.05, Math.max(0, dt));

        const randomPool = this._unlockedCatalog.length > 0 ? this._unlockedCatalog : this._catalog;
        if (this._selectedId === RANDOM_FRUIT_ID && randomPool.length > 1 && !this._dragging) {
            this._randomCycleTimer += safeDt;
            if (this._randomCycleTimer >= 1.55) {
                this._randomCycleTimer = 0;
                this._randomCycleIndex = (this._randomCycleIndex + 1) % randomPool.length;
                this._showTheme(randomPool[this._randomCycleIndex], true);
            }
        }

        this._animTime += safeDt;

        // 1. Turntable yaw & inertia + gentle return of inspection pitch
        if (!this._dragging) {
            if (Math.abs(this._yawVelocity) > 2.5) {
                this._yawDeg = (this._yawDeg + this._yawVelocity * safeDt) % 360;
                this._yawVelocity *= Math.exp(-4.6 * safeDt);
            } else {
                this._yawVelocity = 0;
                if (this._idleResumeTimer > 0) {
                    this._idleResumeTimer = Math.max(0, this._idleResumeTimer - safeDt);
                } else {
                    const idleRate = this._mode === 'unlock_spotlight' ? 20 : this._mode === 'home_island' ? 14 : 18;
                    this._yawDeg = (this._yawDeg + safeDt * idleRate) % 360;
                }
            }
            const restPitch = this._mode === 'home_island' ? 8 : 5;
            this._pitchDeg += (restPitch - this._pitchDeg) * (1 - Math.exp(-5.0 * safeDt));
        }

        // 2. Pop-in entrance easing
        if (this._popProgress < 1) {
            this._popProgress = Math.min(1, this._popProgress + safeDt / 0.22);
        }
        const pt = this._popProgress;
        const popScale =
            pt < 1 ? 0.72 + (1 - (1 - pt) * (1 - pt)) * 0.36 - (pt > 0.62 ? (pt - 0.62) * 0.21 : 0) : 1.0;

        // 3. Expressive procedural fruit animation (breathing, periodic micro-hop, tap/unlock celebration)
        let extraHopY = 0;
        let extraSpinY = 0;
        let squashY = 1 + Math.sin(this._animTime * 2.9) * 0.036;
        let swayZ = Math.sin(this._animTime * 2.0) * 3.4;

        // Subtle periodic cheerful micro-hop every ~3.4s while idle
        const cycle = this._animTime % 3.4;
        if (!this._dragging && !this._celebrateKind && cycle < 0.42) {
            const ht = cycle / 0.42;
            const arc = Math.sin(ht * Math.PI);
            extraHopY = arc * 0.16;
            squashY *= ht < 0.18 ? 0.92 : 1.0 + arc * 0.09;
        }

        if (this._celebrateKind) {
            this._celebrateTimer += safeDt;
            const u = Math.min(1, this._celebrateTimer / this._celebrateDuration);
            if (this._celebrateKind === 'tap') {
                const arc = Math.sin(u * Math.PI);
                extraHopY = arc * 0.56;
                extraSpinY = u * 360;
                squashY = u < 0.14 ? 0.84 : u > 0.86 ? 0.88 + ((u - 0.86) / 0.14) * 0.12 : 1.0 + arc * 0.14;
                swayZ = Math.sin(u * Math.PI * 2) * 8;
            } else if (this._celebrateKind === 'unlock') {
                const hop1 = u < 0.52 ? Math.sin((u / 0.52) * Math.PI) * 0.62 : 0;
                const hop2 = u >= 0.52 ? Math.sin(((u - 0.52) / 0.48) * Math.PI) * 0.34 : 0;
                extraHopY = hop1 + hop2;
                extraSpinY = u < 0.68 ? (u / 0.68) * 360 : 360;
                squashY = 1.0 + (hop1 + hop2) * 0.24;
                swayZ = Math.sin(u * Math.PI * 4) * 9 * (1 - u);
            } else {
                const arc = Math.sin(u * Math.PI);
                extraHopY = arc * 0.22;
                swayZ = Math.sin(u * Math.PI * 2) * 7;
            }
            if (u >= 1) {
                this._celebrateKind = null;
            }
        }

        const invXZ = 1 / Math.sqrt(Math.max(0.65, squashY));
        const finalScale = popScale * (this._lockedVisual && this._mode === 'pedestal' ? 0.94 : 1.0);

        this._stagePivot.setRotationFromEuler(this._pitchDeg, this._yawDeg, 0);
        this._fruitAnimNode.setPosition(0, extraHopY, 0);
        this._fruitAnimNode.setRotationFromEuler(0, extraSpinY, swayZ);
        this._fruitAnimNode.setScale(finalScale * invXZ, finalScale * squashY, finalScale * invXZ);

        const shadowScale = Math.max(0.55, 1.0 - extraHopY * 0.48);
        this._shadowNode.setScale(shadowScale, 1, shadowScale);

        // Animate home mini-island flag wave & ocean foam ripple
        if (this._islandRoot.active) {
            if (this._flagBannerNode && this._flagBannerNode.isValid) {
                this._flagBannerNode.setRotationFromEuler(0, Math.sin(this._animTime * 5.2) * 16, 0);
            }
            if (this._foamHaloNode && this._foamHaloNode.isValid) {
                const ripple = 1.0 + Math.sin(this._animTime * 2.4) * 0.035;
                this._foamHaloNode.setScale(ripple, 1, ripple);
            }
        }

        // Animate locked ring or unlock orbiting 3D sparkles
        if (this._lockedRingNode.active) {
            this._lockedRingNode.setRotationFromEuler(0, (this._animTime * 48) % 360, 0);
        }
        if (this._sparkleRoot.active) {
            this._sparkleRoot.setRotationFromEuler(0, (this._animTime * 42) % 360, 0);
            for (let i = 0; i < this._sparkleNodes.length; i++) {
                const s = this._sparkleNodes[i];
                const ang = (i / this._sparkleNodes.length) * Math.PI * 2;
                const rad = 1.48 + Math.sin(this._animTime * 2.5 + i) * 0.14;
                const y = 0.65 + Math.sin(this._animTime * 3.1 + i * 1.4) * 0.36;
                const pulse = 0.72 + Math.sin(this._animTime * 4.5 + i * 2) * 0.28;
                s.setPosition(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
                s.setScale(pulse, pulse, pulse);
                s.setRotationFromEuler(this._animTime * 90, this._animTime * 120, 0);
            }
        }
    }

    private _applyStageModeLayout(): void {
        const isHome = this._mode === 'home_island';
        const isUnlock = this._mode === 'unlock_spotlight';
        this._islandRoot.active = isHome;
        this._pedestalRoot.active = !isHome;
        this._sparkleRoot.active = isUnlock;
        this._lockedRingNode.active = this._lockedVisual && this._mode === 'pedestal';

        if (isHome) {
            this._fruitHolder.setPosition(0, 0.05, 0);
            this._camNode.setPosition(0, 2.52, 6.45);
            this._camNode.setRotationFromEuler(-17.5, 0, 0);
            this._camera.fov = 34;
        } else if (isUnlock) {
            this._fruitHolder.setPosition(0, 0.04, 0);
            this._camNode.setPosition(0, 1.65, 5.45);
            this._camNode.setRotationFromEuler(-9.5, 0, 0);
            this._camera.fov = 34;
        } else {
            this._fruitHolder.setPosition(0, 0.04, 0);
            this._camNode.setPosition(0, 1.56, 4.95);
            this._camNode.setRotationFromEuler(-8.5, 0, 0);
            this._camera.fov = 33;
        }
    }

    private _buildPedestal(): void {
        const base = this._createCylinderNode('PedestalCocoaLip', 1.28, 0.22, new Color(124, 77, 48, 255));
        base.setPosition(0, -0.15, 0);
        this._pedestalRoot.addChild(base);

        const top = this._createCylinderNode('PedestalCreamTop', 1.22, 0.14, new Color(255, 247, 230, 255));
        top.setPosition(0, -0.05, 0);
        this._pedestalRoot.addChild(top);

        const ring = this._createRingNode('PedestalGoldTrim', 1.06, 1.22, 0.03, new Color(255, 217, 46, 220));
        this._pedestalRoot.addChild(ring);
    }

    private _buildUnlockSparkles(): void {
        const octMesh = this._createOctahedronMesh(0.14);
        this._staticMeshes.push(octMesh);
        const colors = [
            new Color(255, 217, 46, 255),
            new Color(255, 255, 255, 255),
            new Color(122, 216, 38, 255),
        ];
        for (let i = 0; i < 6; i++) {
            const mat = this._createUnlitMat(colors[i % colors.length], false);
            const node = new Node(`UnlockSparkle_${i}`);
            node.layer = PREVIEW_LAYER;
            const mr = node.addComponent(MeshRenderer);
            mr.mesh = octMesh;
            mr.setMaterial(mat, 0);
            this._sparkleRoot.addChild(node);
            this._sparkleNodes.push(node);
        }
    }

    private _rebuildMiniIsland(worldId: WorldId): void {
        this._builtWorldId = worldId;
        for (const m of this._islandMeshes) m.destroy();
        this._islandMeshes.length = 0;
        for (const child of this._islandRoot.children.slice()) {
            if (child.isValid) child.destroy();
        }
        this._flagBannerNode = null;
        this._foamHaloNode = null;

        const world = getWorld(worldId);
        const accent = new Color().fromHEX(world.color);
        if (EffectAsset.get('builtin-standard')) {
            this._islandTopMat.setProperty('albedo', accent);
        } else {
            this._islandTopMat.setProperty('mainColor', accent);
        }

        const shape: ArenaShapeId = world.shape;
        const meta = getArenaShapeMeta(shape);
        const radius = 1.66;
        const cx = meta.starCenterX * radius;
        const cz = meta.starCenterZ * radius;
        const pts = sampleArenaBoundaryPoints(shape, radius, 64);

        // 1. Soft ocean foam halo below island
        const foamMesh = this._createShapeDiskMesh(
            sampleArenaBoundaryPoints(shape, radius * 1.18, 64),
            meta.starCenterX * radius * 1.18,
            meta.starCenterZ * radius * 1.18,
            -0.34
        );
        this._islandMeshes.push(foamMesh);
        this._foamHaloNode = this._addMeshNode(this._islandRoot, 'MiniOceanFoam', foamMesh, this._foamMat);

        // 2. Extruded warm cocoa cliff skirt
        const cliffMesh = this._createShapeSkirtMesh(pts, cx, cz, 0.0, -0.32);
        this._islandMeshes.push(cliffMesh);
        this._addMeshNode(this._islandRoot, 'MiniIslandCliff', cliffMesh, this._islandCliffMat);

        // 3. Cream coastal rim top
        const creamMesh = this._createShapeDiskMesh(pts, cx, cz, 0.0);
        this._islandMeshes.push(creamMesh);
        this._addMeshNode(this._islandRoot, 'MiniIslandBeach', creamMesh, this._islandCreamMat);

        // 4. Inner vibrant colored territory plate
        const innerPts = sampleArenaBoundaryPoints(shape, radius * 0.78, 64);
        const innerMesh = this._createShapeDiskMesh(
            innerPts,
            meta.starCenterX * radius * 0.78,
            meta.starCenterZ * radius * 0.78,
            0.025
        );
        this._islandMeshes.push(innerMesh);
        this._addMeshNode(this._islandRoot, 'MiniIslandTurf', innerMesh, this._islandTopMat);

        // 5. Cute 3D waving flag planted cleanly at the outer island rim (never occludes the fruit's face)
        const flagAnchor = new Node('MiniIslandFlag');
        flagAnchor.layer = PREVIEW_LAYER;
        const fx = shape === 'crescent' ? -1.12 : 1.12;
        flagAnchor.setPosition(fx, 0.02, -0.62);
        this._islandRoot.addChild(flagAnchor);

        const poleMesh = utils.MeshUtils.createMesh(primitives.cylinder(0.028, 0.034, 0.82, { radialSegments: 8 }));
        this._islandMeshes.push(poleMesh);
        const poleNode = this._addMeshNode(flagAnchor, 'FlagPole', poleMesh, this._poleMat);
        poleNode.setPosition(0, 0.41, 0);

        const bannerMesh = utils.MeshUtils.createMesh({
            positions: [0, 0.14, 0, 0.48, 0.02, 0, 0, -0.12, 0, 0, 0.14, 0, 0, -0.12, 0, 0.48, 0.02, 0],
            normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1],
            indices: [0, 2, 1, 3, 4, 5],
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
        this._islandMeshes.push(bannerMesh);
        const banner = this._addMeshNode(flagAnchor, 'FlagBanner', bannerMesh, this._flagRedMat);
        banner.setPosition(0.02, 0.68, 0);
        this._flagBannerNode = banner;
    }

    private _applySelection(): void {
        if (this._catalog.length === 0) return;

        if (this._selectedId === RANDOM_FRUIT_ID) {
            const pool = this._unlockedCatalog.length > 0 ? this._unlockedCatalog : this._catalog;
            const theme = pool[this._randomCycleIndex % pool.length];
            this._showTheme(theme, true);
            return;
        }

        const matched = this._catalog.find((t) => t.id === this._selectedId) ?? this._catalog[0];
        this._showTheme(matched, false);
    }

    private _showTheme(theme: FruitTheme, keepSpin: boolean): void {
        if (!theme) return;

        let entry = this._cache.get(theme.id);
        if (!entry) {
            const fitted = this._characterView.createFittedFruitNode(theme, 1.32);
            this._setLayerRecursive(fitted.node, PREVIEW_LAYER);
            this._fruitAnimNode.addChild(fitted.node);
            entry = { node: fitted.node, ownedMaterials: fitted.ownedMaterials };
            this._cache.set(theme.id, entry);
        }

        if (this._displayedId !== theme.id) {
            this._cache.forEach((cached, id) => {
                cached.node.active = id === theme.id;
            });
            this._displayedId = theme.id;
            this._popProgress = 0;
            if (!keepSpin && !this._dragging) {
                this._yawDeg = 14;
                this._idleResumeTimer = 1.4;
            }
        }
    }

    private _createLitMat(color: Color, roughness: number): Material {
        const mat = new Material();
        if (EffectAsset.get('builtin-standard')) {
            mat.initialize({ effectName: 'builtin-standard' });
            mat.setProperty('albedo', color);
            mat.setProperty('metallic', 0.04);
            mat.setProperty('roughness', roughness);
        } else {
            mat.initialize({ effectName: 'builtin-unlit' });
            mat.setProperty('mainColor', color);
        }
        this._ownedMaterials.push(mat);
        return mat;
    }

    private _createUnlitMat(color: Color, transparent: boolean): Material {
        const mat = new Material();
        mat.initialize({ effectName: 'builtin-unlit', technique: transparent ? 1 : 0 });
        mat.setProperty('mainColor', color);
        this._ownedMaterials.push(mat);
        return mat;
    }

    private _addMeshNode(parent: Node, name: string, mesh: Mesh, mat: Material): Node {
        const node = new Node(name);
        node.layer = PREVIEW_LAYER;
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setMaterial(mat, 0);
        parent.addChild(node);
        return node;
    }

    private _createCylinderNode(name: string, radius: number, height: number, color: Color): Node {
        const mesh = utils.MeshUtils.createMesh(primitives.cylinder(radius, radius * 1.04, height, { radialSegments: 28 }));
        this._staticMeshes.push(mesh);
        const node = new Node(name);
        node.layer = PREVIEW_LAYER;
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setMaterial(this._createLitMat(color, 0.52), 0);
        return node;
    }

    private _createDiskNode(name: string, radius: number, y: number, color: Color, transparent: boolean): Node {
        const pts: { x: number; z: number }[] = [];
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            pts.push({ x: Math.cos(a) * radius, z: Math.sin(a) * radius });
        }
        const mesh = this._createShapeDiskMesh(pts, 0, 0, y);
        this._staticMeshes.push(mesh);
        const node = new Node(name);
        node.layer = PREVIEW_LAYER;
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setMaterial(this._createUnlitMat(color, transparent), 0);
        return node;
    }

    private _createRingNode(name: string, innerR: number, outerR: number, y: number, color: Color): Node {
        const segs = 28;
        const positions: number[] = [];
        const normals: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            const cs = Math.cos(a), sn = Math.sin(a);
            positions.push(cs * innerR, y, sn * innerR, cs * outerR, y, sn * outerR);
            normals.push(0, 1, 0, 0, 1, 0);
        }
        for (let i = 0; i < segs; i++) {
            const k = i * 2;
            indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
        const mesh = utils.MeshUtils.createMesh({
            positions,
            normals,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
        this._staticMeshes.push(mesh);
        const node = new Node(name);
        node.layer = PREVIEW_LAYER;
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setMaterial(this._createUnlitMat(color, true), 0);
        return node;
    }

    private _createOctahedronMesh(r: number): Mesh {
        return utils.MeshUtils.createMesh({
            positions: [0, r, 0, r, 0, 0, 0, 0, r, -r, 0, 0, 0, 0, -r, 0, -r, 0],
            normals: [0, 1, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, -1, 0, -1, 0],
            indices: [0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4, 5, 1, 2, 5, 2, 3, 5, 3, 4, 5, 4, 1],
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _createShapeDiskMesh(pts: readonly { x: number; z: number }[], cx: number, cz: number, y: number): Mesh {
        const n = pts.length;
        const positions: number[] = [cx, y, cz];
        const normals: number[] = [0, 1, 0];
        const indices: number[] = [];
        for (let i = 0; i <= n; i++) {
            const pt = pts[i % n];
            positions.push(pt.x, y, pt.z);
            normals.push(0, 1, 0);
        }
        for (let i = 1; i <= n; i++) {
            indices.push(0, i + 1, i);
        }
        return utils.MeshUtils.createMesh({
            positions,
            normals,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _createShapeSkirtMesh(
        pts: readonly { x: number; z: number }[],
        cx: number,
        cz: number,
        topY: number,
        botY: number
    ): Mesh {
        const n = pts.length;
        const positions: number[] = [];
        const normals: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i <= n; i++) {
            const pt = pts[i % n];
            const dx = pt.x - cx, dz = pt.z - cz;
            const len = Math.hypot(dx, dz) || 1;
            const nx = dx / len, nz = dz / len;
            positions.push(pt.x, topY, pt.z, pt.x * 1.03, botY, pt.z * 1.03);
            normals.push(nx, 0.2, nz, nx, 0.2, nz);
        }
        for (let i = 0; i < n; i++) {
            const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
            indices.push(a, c, b, b, c, d);
        }
        return utils.MeshUtils.createMesh({
            positions,
            normals,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _setLayerRecursive(node: Node, layer: number): void {
        node.layer = layer;
        const children = node.children;
        for (let i = 0; i < children.length; i++) {
            this._setLayerRecursive(children[i], layer);
        }
    }

    private _clearCache(): void {
        this._cache.forEach((entry) => {
            for (const m of entry.ownedMaterials) m.destroy();
            if (entry.node.isValid) entry.node.destroy();
        });
        this._cache.clear();
        this._displayedId = null;
    }

    public destroy(): void {
        this._clearCache();
        for (const m of this._staticMeshes) m.destroy();
        for (const m of this._islandMeshes) m.destroy();
        for (const mat of this._ownedMaterials) mat.destroy();
        this._staticMeshes.length = 0;
        this._islandMeshes.length = 0;
        this._ownedMaterials.length = 0;
        if (this._camera && this._camera.isValid) {
            this._camera.targetTexture = null;
        }
        this.renderTexture.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
