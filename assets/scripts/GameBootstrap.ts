import {
    _decorator,
    Camera,
    Canvas,
    Color,
    Component,
    Layers,
    Node,
    Prefab,
    ResolutionPolicy,
    UITransform,
    Vec3,
    Widget,
    director,
    profiler,
    resources,
    screen,
    view,
} from 'cc';
import { SoundSynth } from './audio/SoundSynth';
import {
    RANDOM_FRUIT_ID,
    buildFruitCatalog,
    normalizeFruitId,
    resolveFruitNameFromAsset,
} from './config/FruitCatalog';
import { GameConfig } from './config/GameConfig';
import { GameSimulation } from './core/GameSimulation';
import { InputController } from './input/InputController';
import { ArenaEnvironment } from './rendering/ArenaEnvironment';
import { CameraFollowController } from './rendering/CameraFollowController';
import { FruitCharacterView } from './rendering/FruitCharacterView';
import { FruitPreviewStage } from './rendering/FruitPreviewStage';
import { TerritoryRenderer } from './rendering/TerritoryRenderer';
import { TrailRenderer } from './rendering/TrailRenderer';
import { VfxManager } from './rendering/VfxManager';
import { HudView } from './ui/HudView';
import { MenuScreensView } from './ui/MenuScreensView';

const { ccclass } = _decorator;

const BEST_SCORE_STORAGE_KEY = 'fruit_io_best_percent_v1';

export interface FruitIOQATelemetry {
    ready: boolean;
    modelsLoaded: number;
    loadedModelIds: string[];
    phase: string;
    selectedFruit: string;
    activePlayerFruit: string | null;
    activeBotFruits: string[];
    fps: number;
    player: {
        alive: boolean;
        x: number;
        z: number;
        angle: number;
        outside: boolean;
        trailPoints: number;
        territoryPercent: number;
        peakPercent: number;
        kills: number;
    } | null;
    aliveBots: number;
    leaderboard: { name: string; percent: number; isPlayer: boolean }[];
    cameraPos: { x: number; y: number; z: number };
    actions: {
        startMatch: (fruitId?: string) => void;
        restartMatch: () => void;
        backToMenu: () => void;
        selectFruit: (fruitId: string) => void;
        cycleFruit: (delta: number) => string;
        forceSelfEliminate: () => void;
    };
}

/**
 * Main entry component for Fruit.io.
 * Automatically discovers and loads all GLB fruit prefabs in assets/resources/models/
 * and wires the 3D camera, arena, territory renderer, trails, characters, VFX, audio, input, and UI.
 */
@ccclass('GameBootstrap')
export class GameBootstrap extends Component {
    private _sim!: GameSimulation;
    private _worldRoot!: Node;
    private _arenaEnv!: ArenaEnvironment;
    private _territoryRenderer!: TerritoryRenderer;
    private _trailRenderer!: TrailRenderer;
    private _characterView!: FruitCharacterView;
    private _previewStage!: FruitPreviewStage;
    private _cameraCtrl!: CameraFollowController;
    private _vfx!: VfxManager;
    private _sound!: SoundSynth;
    private _inputCtrl!: InputController;
    private _hud!: HudView;
    private _menus!: MenuScreensView;

    private _selectedFruitId: string = RANDOM_FRUIT_ID;
    private _bestPercent: number = 0;
    private _ready: boolean = false;
    private _fpsSmooth: number = 60;

    protected onLoad(): void {
        profiler.hideStats();
        this._applyResponsiveResolution();
        screen.on('window-resize', this._applyResponsiveResolution, this);

        this._bestPercent = this._loadBestScore();
        this._sound = new SoundSynth();
        this._sim = new GameSimulation(GameConfig);

        const scene = director.getScene()!;
        this._worldRoot = new Node('FruitIOWorld');
        this._worldRoot.layer = Layers.Enum.DEFAULT;
        scene.addChild(this._worldRoot);

        // 1. Setup 3D Main Camera & 2D UI Canvas cleanly
        const mainCam = this._ensureMain3DCamera(scene);
        const canvasNode = this._ensureUICanvas(scene);

        // 2. Build Input & Fruit-Themed Menu UI (2D / unlit — no builtin-standard dependency)
        this._inputCtrl = new InputController(canvasNode);
        this._inputCtrl.setQuickStartHandler(() => {
            if (
                this._ready &&
                (this._sim.phase === 'MENU_ATTRACT' || this._sim.phase === 'GAME_OVER' || this._sim.phase === 'VICTORY')
            ) {
                this._startPlayableMatch();
            }
        });

        this._menus = new MenuScreensView(canvasNode, this._selectedFruitId, this._bestPercent, {
            onSelectFruit: (fruitId) => {
                this._sound.unlock();
                this._sound.playClick();
                this._selectedFruitId = fruitId;
                if (this._previewStage) {
                    this._previewStage.setSelectedFruit(fruitId);
                }
                this._publishQA();
            },
            onPlay: () => {
                if (!this._ready) return;
                this._sound.unlock();
                this._sound.playClick();
                this._startPlayableMatch();
            },
            onRestart: () => {
                if (!this._ready) return;
                this._sound.unlock();
                this._sound.playClick();
                this._startPlayableMatch();
            },
            onBackToMenu: () => {
                if (!this._ready) return;
                this._sound.unlock();
                this._sound.playClick();
                this._enterMenuAttract();
            },
        });

        // 3. Load all GLB fruit prefabs from assets/resources/models/ FIRST so Cocos registers
        // builtin-standard EffectAsset before constructing 3D lit renderers.
        this._loadFruitModels(mainCam, canvasNode);
    }

    private _loadFruitModels(mainCam: Camera, canvasNode: Node): void {
        const pathByUuid = new Map<string, string>();
        const dirInfos = resources.getDirWithPath('models', Prefab);
        for (let i = 0; i < dirInfos.length; i++) {
            const info = dirInfos[i];
            if (info && info.uuid && info.path) {
                pathByUuid.set(info.uuid, info.path);
            }
        }

        resources.loadDir('models', Prefab, (err, prefabs) => {
            if (!this.isValid || !this._worldRoot || !this._worldRoot.isValid) return;

            const prefabMap = new Map<string, Prefab>();
            const isOptMap = new Map<string, boolean>();

            if (!err && prefabs && prefabs.length > 0) {
                for (let i = 0; i < prefabs.length; i++) {
                    const p = prefabs[i];
                    const rawName = resolveFruitNameFromAsset(
                        pathByUuid.get(p.uuid),
                        p.name,
                        p.data ? p.data.name : ''
                    );
                    const id = normalizeFruitId(rawName);
                    if (!id || id === RANDOM_FRUIT_ID) continue;
                    const isOpt = /[-_\s]opt$/i.test(rawName.replace(/\.prefab$/i, ''));
                    if (!prefabMap.has(id) || (isOpt && !isOptMap.get(id))) {
                        prefabMap.set(id, p);
                        isOptMap.set(id, isOpt);
                    }
                }
            }

            // Build 3D World, Renderers & HUD now that dynamic GLB prefabs & builtin-standard are loaded
            this._cameraCtrl = new CameraFollowController(mainCam.node, mainCam, GameConfig);
            this._arenaEnv = new ArenaEnvironment(this._worldRoot, GameConfig);
            this._territoryRenderer = new TerritoryRenderer(this._worldRoot, GameConfig);
            this._trailRenderer = new TrailRenderer(this._worldRoot, GameConfig);
            this._characterView = new FruitCharacterView(this._worldRoot);
            this._vfx = new VfxManager(this._worldRoot);
            this._hud = new HudView(canvasNode, GameConfig, this._territoryRenderer.minimapTexture, () => {
                this._sound.unlock();
                return this._sound.toggleMute();
            });

            const catalog = buildFruitCatalog(Array.from(prefabMap.keys()));
            this._characterView.setPrefabMap(prefabMap);
            this._previewStage = new FruitPreviewStage(this._worldRoot, this._characterView);
            this._previewStage.setCatalog(catalog);
            this._previewStage.setSelectedFruit(this._selectedFruitId);
            this._menus.setPreviewTexture(this._previewStage.renderTexture);
            this._sim.setAvailableThemes(catalog);
            this._menus.setAvailableFruits(catalog, this._selectedFruitId);
            this._finishStartup();
        });
    }

    private _finishStartup(): void {
        this._ready = true;
        this._enterMenuAttract();
        this._publishQA();
    }

    private _enterMenuAttract(): void {
        this._resetVisualPools();
        this._sim.startAttractMode(this._selectedFruitId);
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._inputCtrl.setGameplayEnabled(false);
        this._hud.setVisible(false);
        this._menus.showStart(this._bestPercent);
        if (this._previewStage) {
            this._previewStage.setSelectedFruit(this._selectedFruitId);
            this._previewStage.setActive(true);
        }
        this._cameraCtrl.snapTo(0, 0);
        this._publishQA();
    }

    private _startPlayableMatch(): void {
        this._resetVisualPools();
        if (this._previewStage) {
            this._previewStage.setActive(false);
        }
        this._sim.startMatch(this._selectedFruitId, 'You');
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._inputCtrl.resetMatchInput();
        this._inputCtrl.setGameplayEnabled(true);
        this._menus.hideAll();
        this._hud.setVisible(true);
        if (this._sim.player) {
            this._cameraCtrl.snapTo(this._sim.player.x, this._sim.player.z);
        }
        this._publishQA();
    }

    private _resetVisualPools(): void {
        this._trailRenderer.reset();
        this._characterView.reset();
        this._vfx.clear();
        this._hud.clearNameTags();
    }

    protected update(dt: number): void {
        if (!this._ready) return;

        if (dt > 0.0001) {
            this._fpsSmooth += (Math.min(120, 1 / dt) - this._fpsSmooth) * 0.1;
        }

        // 1. Apply desktop/mobile steering input
        if (this._sim.phase === 'PLAYING') {
            const desiredAngle = this._inputCtrl.sampleTargetAngle();
            if (desiredAngle !== null) {
                this._sim.setPlayerTargetAngle(desiredAngle);
            }
        }

        // 2. Advance pure game simulation
        this._sim.step(dt);

        // 3. Handle emitted gameplay events (VFX, Audio, Toasts, Game Over / Victory)
        const events = this._sim.consumeEvents();
        for (let i = 0; i < events.length; i++) {
            const e = events[i];
            if (e.type === 'SPAWN') {
                this._vfx.spawnGlowRing(e.x, e.z, e.theme.territoryColor, 3.8);
            } else if (e.type === 'CAPTURE') {
                this._vfx.spawnCaptureSplash(e.x, e.z, e.theme.territoryColor, e.deltaPercent);
                if (e.isPlayer) {
                    this._sound.playCapture(e.deltaPercent);
                    if (e.deltaPercent >= 0.4) {
                        const c = e.theme.territoryColor;
                        this._hud.showToast(`+${e.deltaPercent.toFixed(1)}% JUICY!`, new Color(c.r, c.g, c.b, 235));
                    }
                }
            } else if (e.type === 'ELIMINATED') {
                this._vfx.spawnEliminationBurst(e.x, e.z, e.victimTheme.territoryColor);
                if (e.killerIsPlayer) {
                    this._sound.playKill();
                    this._hud.showToast(`SLICED ${e.victimName.toUpperCase()}!`, new Color(242, 68, 108, 240));
                }
            } else if (e.type === 'GAME_OVER') {
                this._sound.playGameOver();
                this._saveBestIfHigher(e.peakPercent);
                this._inputCtrl.setGameplayEnabled(false);
                this._hud.setVisible(false);
                this._menus.showEndScreen({
                    isVictory: false,
                    reason: e.reason,
                    peakPercent: e.peakPercent,
                    kills: e.kills,
                    survivedSec: e.survivedSec,
                    bestPercent: this._bestPercent,
                });
            } else if (e.type === 'VICTORY') {
                this._sound.playVictory();
                this._saveBestIfHigher(e.peakPercent);
                this._inputCtrl.setGameplayEnabled(false);
                this._hud.setVisible(false);
                this._menus.showEndScreen({
                    isVictory: true,
                    reason: e.reason,
                    peakPercent: e.peakPercent,
                    kills: e.kills,
                    survivedSec: e.survivedSec,
                    bestPercent: this._bestPercent,
                });
            }
        }

        // 4. Sync all 3D visual renderers & camera
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._trailRenderer.sync(this._sim.contestants);
        this._characterView.sync(this._sim.contestants, this._sim.getLeaderId(), dt);
        this._cameraCtrl.update(this._sim, dt);
        this._vfx.update(dt);
        if (this._previewStage) {
            this._previewStage.update(dt);
        }

        // 5. Update HUD overlays
        this._hud.update(
            this._sim,
            this._cameraCtrl,
            this._inputCtrl.joystick,
            this._inputCtrl.hasReceivedGameplayInput,
            dt
        );

        this._publishQA();
    }

    private _ensureMain3DCamera(scene: Node): Camera {
        const existing = scene.getChildByName('MainCamera');
        if (existing) {
            const cam = existing.getComponent(Camera);
            if (cam) {
                cam.visibility = Layers.Enum.DEFAULT;
                cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
                cam.clearColor = new Color(102, 206, 240, 255);
                cam.priority = 0;
                return cam;
            }
        }

        const camNode = new Node('MainCamera');
        camNode.layer = Layers.Enum.DEFAULT;
        const cam = camNode.addComponent(Camera);
        cam.projection = Camera.ProjectionType.PERSPECTIVE;
        cam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        cam.clearColor = new Color(102, 206, 240, 255);
        cam.visibility = Layers.Enum.DEFAULT;
        cam.priority = 0;
        scene.addChild(camNode);
        return cam;
    }

    private _ensureUICanvas(scene: Node): Node {
        let canvasNode = this.node.getComponent(Canvas) ? this.node : scene.getChildByName('Canvas');
        if (!canvasNode) {
            canvasNode = new Node('Canvas');
            canvasNode.layer = Layers.Enum.UI_2D;
            canvasNode.addComponent(UITransform);
            canvasNode.addComponent(Canvas);
            const w = canvasNode.addComponent(Widget);
            w.isAlignTop = w.isAlignBottom = w.isAlignLeft = w.isAlignRight = true;
            w.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
            scene.addChild(canvasNode);
        }

        const canvas = canvasNode.getComponent(Canvas)!;
        let uiCam = canvas.cameraComponent;
        if (!uiCam) {
            const camNode = new Node('UICamera');
            camNode.layer = Layers.Enum.UI_2D;
            uiCam = camNode.addComponent(Camera);
            uiCam.projection = Camera.ProjectionType.ORTHO;
            canvasNode.addChild(camNode);
            canvas.cameraComponent = uiCam;
        }
        // Crucial: UI camera overlays cleanly on top of the 3D scene without wiping color buffer!
        uiCam.visibility = Layers.Enum.UI_2D;
        uiCam.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        uiCam.priority = 10;
        return canvasNode;
    }

    private _loadBestScore(): number {
        try {
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
                const val = raw ? parseFloat(raw) : 0;
                return Number.isFinite(val) ? val : 0;
            }
        } catch {
            // ignore
        }
        return 0;
    }

    private _saveBestIfHigher(pct: number): void {
        if (pct > this._bestPercent) {
            this._bestPercent = pct;
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(BEST_SCORE_STORAGE_KEY, pct.toFixed(1));
                }
            } catch {
                // ignore
            }
        }
    }

    private _publishQA(): void {
        if (typeof window === 'undefined') return;
        const p = this._sim.player;
        const cp = this._cameraCtrl ? this._cameraCtrl.cameraNode.position : Vec3.ZERO;
        const telemetry: FruitIOQATelemetry = {
            ready: this._ready,
            modelsLoaded: this._characterView ? this._characterView.loadedModelCount : 0,
            loadedModelIds: this._characterView ? this._characterView.loadedModelIds : [],
            phase: this._sim.phase,
            selectedFruit: this._selectedFruitId,
            activePlayerFruit: p ? p.theme.id : null,
            activeBotFruits: this._sim.contestants.filter((c) => c.isBot && c.alive).map((c) => c.theme.id),
            fps: Math.round(this._fpsSmooth),
            player: p
                ? {
                      alive: p.alive,
                      x: Number(p.x.toFixed(2)),
                      z: Number(p.z.toFixed(2)),
                      angle: Number(p.angle.toFixed(3)),
                      outside: p.outside,
                      trailPoints: p.trailPoints.length,
                      territoryPercent: Number(p.territoryPercent.toFixed(2)),
                      peakPercent: Number(p.peakPercent.toFixed(2)),
                      kills: p.kills,
                  }
                : null,
            aliveBots: this._sim.contestants.filter((c) => c.isBot && c.alive).length,
            leaderboard: this._sim.getLeaderboard(5).map((e) => ({
                name: e.name,
                percent: Number(e.percent.toFixed(2)),
                isPlayer: e.isPlayer,
            })),
            cameraPos: {
                x: Number(cp.x.toFixed(2)),
                y: Number(cp.y.toFixed(2)),
                z: Number(cp.z.toFixed(2)),
            },
            actions: {
                startMatch: (fruitId?: string) => {
                    if (fruitId) {
                        this._selectedFruitId = fruitId;
                        this._menus.highlightSelectedFruit(fruitId);
                    }
                    this._startPlayableMatch();
                },
                restartMatch: () => this._startPlayableMatch(),
                backToMenu: () => this._enterMenuAttract(),
                selectFruit: (fruitId: string) => {
                    this._selectedFruitId = fruitId;
                    this._menus.highlightSelectedFruit(fruitId);
                    if (this._previewStage) {
                        this._previewStage.setSelectedFruit(fruitId);
                    }
                },
                cycleFruit: (delta: number) => this._menus.cycleFruit(delta),
                forceSelfEliminate: () => {
                    if (this._sim.player && this._sim.player.alive) {
                        this._sim.eliminateContestant(this._sim.player, null, 'Sliced into your own juice trail!');
                    }
                },
            },
        };
        (window as unknown as { __FRUIT_IO_QA__?: FruitIOQATelemetry }).__FRUIT_IO_QA__ = telemetry;
    }

    private _applyResponsiveResolution(): void {
        const sz = screen.windowSize;
        if (sz.width < sz.height) {
            // Mobile Portrait: logical width 440 keeps top-left stats + top-right leaderboard completely non-overlapping
            view.setDesignResolutionSize(440, 920, ResolutionPolicy.FIXED_WIDTH);
        } else {
            // Desktop / Landscape: crisp 640 logical height with full edge-to-edge width
            view.setDesignResolutionSize(960, 640, ResolutionPolicy.FIXED_HEIGHT);
        }
    }

    protected onDestroy(): void {
        screen.off('window-resize', this._applyResponsiveResolution, this);
        if (this._inputCtrl) this._inputCtrl.destroy();
        if (this._hud) this._hud.destroy();
        if (this._menus) this._menus.destroy();
        if (this._vfx) this._vfx.destroy();
        if (this._previewStage) this._previewStage.destroy();
        if (this._characterView) this._characterView.destroy();
        if (this._trailRenderer) this._trailRenderer.destroy();
        if (this._territoryRenderer) this._territoryRenderer.destroy();
        if (this._arenaEnv) this._arenaEnv.destroy();
        if (this._worldRoot && this._worldRoot.isValid) this._worldRoot.destroy();
    }
}
