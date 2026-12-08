import { Camera, Color, Material, Node, RenderTexture } from 'cc';
import { FruitTheme, RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { FruitCharacterView } from './FruitCharacterView';

// Isolated layer bit (distinct from DEFAULT = 1<<30 and UI_2D = 1<<25) so MainCamera never sees the preview stage
const PREVIEW_LAYER = 1 << 1;

interface CachedPreviewEntry {
    node: Node;
    ownedMaterials: Material[];
}

/**
 * Isolated off-screen 3D turntable stage rendering the currently selected fruit into a transparent
 * 256x256 RenderTexture displayed inside the Home Hub, Heroes Modal, and Unlock Showcase.
 * - Specific fruit: smoothly spins & bobs the exact GLB model (supports inspecting locked heroes in Heroes Modal)
 * - RANDOM mode: cycles strictly across `unlockedCatalog` (so turntable matches real spawn pool)
 * - Supports progressive GLB refresh via `invalidateFruitCache(fruitId)` when background assets finish loading
 */
export class FruitPreviewStage {
    public readonly root: Node;
    public readonly renderTexture: RenderTexture;

    private readonly _characterView: FruitCharacterView;
    private readonly _camera: Camera;
    private readonly _turntable: Node;
    private readonly _cache: Map<string, CachedPreviewEntry> = new Map();

    private _catalog: FruitTheme[] = [];
    private _unlockedCatalog: FruitTheme[] = [];
    private _selectedId: string = RANDOM_FRUIT_ID;
    private _displayedId: string | null = null;
    private _active: boolean = false;

    private _yawDeg: number = 18;
    private _bobTime: number = 0;
    private _popProgress: number = 1;
    private _randomCycleTimer: number = 0;
    private _randomCycleIndex: number = 0;

    constructor(parent: Node, characterView: FruitCharacterView) {
        this._characterView = characterView;

        this.root = new Node('FruitPreviewStage');
        this.root.layer = PREVIEW_LAYER;
        this.root.setPosition(0, -180, 0);
        parent.addChild(this.root);

        this.renderTexture = new RenderTexture();
        this.renderTexture.reset({ width: 256, height: 256 });

        this._turntable = new Node('PreviewTurntable');
        this._turntable.layer = PREVIEW_LAYER;
        this.root.addChild(this._turntable);

        const camNode = new Node('PreviewCamera');
        camNode.layer = PREVIEW_LAYER;
        camNode.setPosition(0, 1.42, 4.85);
        camNode.setRotationFromEuler(-5.5, 0, 0);
        this.root.addChild(camNode);

        const cam = camNode.addComponent(Camera);
        cam.projection = Camera.ProjectionType.PERSPECTIVE;
        cam.fov = 36;
        cam.near = 0.2;
        cam.far = 30;
        cam.visibility = PREVIEW_LAYER;
        cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        cam.clearColor = new Color(0, 0, 0, 0);
        cam.priority = -5;
        cam.targetTexture = this.renderTexture;
        this._camera = cam;

        this.setActive(false);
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

    /**
     * Restricts RANDOM turntable cycling strictly to unlocked player heroes while keeping full `_catalog`
     * available when inspecting locked fruits in Heroes Modal or Unlock Showcase.
     */
    public setUnlockedCatalog(unlockedThemes: readonly FruitTheme[]): void {
        this._unlockedCatalog = unlockedThemes.length > 0 ? unlockedThemes.slice() : this._catalog.slice();
        this._randomCycleIndex = 0;
        if (this._selectedId === RANDOM_FRUIT_ID) {
            this._applySelection();
        }
    }

    /**
     * Evicts a cached fallback preview mesh when its background GLB prefab finishes loading progressively.
     */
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

    public setSelectedFruit(selectedId: string): void {
        this._selectedId = selectedId || RANDOM_FRUIT_ID;
        this._randomCycleTimer = 0;
        this._applySelection();
    }

    public setActive(active: boolean): void {
        this._active = active;
        this.root.active = active;
        this._camera.enabled = active;
    }

    public update(dt: number): void {
        if (!this._active || this._catalog.length === 0) return;

        const randomPool = this._unlockedCatalog.length > 0 ? this._unlockedCatalog : this._catalog;
        if (this._selectedId === RANDOM_FRUIT_ID && randomPool.length > 1) {
            this._randomCycleTimer += dt;
            if (this._randomCycleTimer >= 1.35) {
                this._randomCycleTimer = 0;
                this._randomCycleIndex = (this._randomCycleIndex + 1) % randomPool.length;
                this._showTheme(randomPool[this._randomCycleIndex], true);
            }
        }

        this._bobTime += dt;
        this._yawDeg = (this._yawDeg + dt * 52) % 360;

        if (this._popProgress < 1) {
            this._popProgress = Math.min(1, this._popProgress + dt / 0.18);
        }
        const t = this._popProgress;
        const popScale =
            t < 1 ? 0.78 + (1 - (1 - t) * (1 - t)) * 0.28 - (t > 0.65 ? (t - 0.65) * 0.17 : 0) : 1.0;

        const bobY = Math.sin(this._bobTime * 3.1) * 0.065;
        this._turntable.setPosition(0, bobY, 0);
        this._turntable.setRotationFromEuler(8, this._yawDeg, 0);
        this._turntable.setScale(popScale, popScale, popScale);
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
            const fitted = this._characterView.createFittedFruitNode(theme, 1.28);
            this._setLayerRecursive(fitted.node, PREVIEW_LAYER);
            this._turntable.addChild(fitted.node);
            entry = { node: fitted.node, ownedMaterials: fitted.ownedMaterials };
            this._cache.set(theme.id, entry);
        }

        if (this._displayedId !== theme.id) {
            this._cache.forEach((cached, id) => {
                cached.node.active = id === theme.id;
            });
            this._displayedId = theme.id;
            this._popProgress = 0;
            if (!keepSpin) {
                this._yawDeg = 16;
            }
        }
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
        if (this._camera && this._camera.isValid) {
            this._camera.targetTexture = null;
        }
        this.renderTexture.destroy();
        if (this.root.isValid) this.root.destroy();
    }
}
