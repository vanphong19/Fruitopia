import {
    _decorator,
    Camera,
    Canvas,
    Color,
    Component,
    ImageAsset,
    Layers,
    Node,
    Prefab,
    ResolutionPolicy,
    SpriteFrame,
    UITransform,
    Vec3,
    Widget,
    director,
    game,
    profiler,
    resources,
    screen,
    sys,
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
import { SplashScreenView } from './ui/SplashScreenView';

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
    private _splash: SplashScreenView | null = null;

    private _selectedFruitId: string = RANDOM_FRUIT_ID;
    private _bestPercent: number = 0;
    private _worldBuilt: boolean = false;
    private _ready: boolean = false;
    private _fpsSmooth: number = 60;
    private _qaTelemetry: FruitIOQATelemetry | null = null;
    private _qaLastStateVersion: number = -1;
    private _qaLastLoadedCount: number = -1;
    private readonly _qaPlayerSnap = {
        alive: false,
        x: 0,
        z: 0,
        angle: 0,
        outside: false,
        trailPoints: 0,
        territoryPercent: 0,
        peakPercent: 0,
        kills: 0,
    };

    protected onLoad(): void {
        profiler.hideStats();
        game.frameRate = 60;
        if (typeof document !== 'undefined') {
            document.title = 'Fruitopia';
        }
        // Cap runaway 3x Retina GPU fill-rate on high-PPI mobile web browsers while keeping desktop/1x crisp
        if (sys.isMobile && sys.isBrowser && screen.devicePixelRatio > 2.0) {
            view.enableRetina(false);
        }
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
        this._menus.hideAll();

        // 3. Show Fruitopia Splash Screen with live progress bar immediately on frame 0
        // Prefer imported SpriteFrame (supports GPU compression & ref-counted VRAM release), with ImageAsset fallback
        this._splash = new SplashScreenView(canvasNode);
        this._splash.setProgress(0.08, 'LOADING FRUITOPIA...');
        this._loadSplashArtwork();

        // 4. Load all GLB fruit prefabs from assets/resources/models/ FIRST so Cocos registers
        // builtin-standard EffectAsset before constructing 3D lit renderers.
        this._loadFruitModels(mainCam, canvasNode);
    }

    private _loadSplashArtwork(): void {
        resources.load('textures/splash_bg/spriteFrame', SpriteFrame, (sfErr, spriteFrame) => {
            if (!this.isValid || !this._splash || this._splash.isFinished) {
                if (!sfErr && spriteFrame) {
                    spriteFrame.addRef();
                    spriteFrame.decRef();
                }
                return;
            }
            if (!sfErr && spriteFrame) {
                this._splash.setSplashSpriteFrame(spriteFrame);
                this._splash.setProgress(0.14, 'LOADING FRUITS...');
                return;
            }
            // Fallback when splash_bg.jpg has not yet been switched to Type = sprite-frame in Inspector
            resources.load('textures/splash_bg', ImageAsset, (imgErr, imgAsset) => {
                if (!this.isValid || !this._splash || this._splash.isFinished) {
                    if (!imgErr && imgAsset) {
                        imgAsset.addRef();
                        imgAsset.decRef();
                    }
                    return;
                }
                if (!imgErr && imgAsset) {
                    this._splash.setSplashImage(imgAsset);
                    this._splash.setProgress(0.14, 'LOADING FRUITS...');
                }
            });
        });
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

        resources.loadDir(
            'models',
            Prefab,
            (finished, total) => {
                if (!this.isValid || !this._splash) return;
                const frac = total > 0 ? Math.min(1, finished / total) : 0.5;
                // Map GLB prefab loading across 14%..86% of the splash progress bar
                this._splash.setProgress(0.14 + frac * 0.72, 'LOADING FRUITS...');
            },
            (err, prefabs) => {
                if (!this.isValid || !this._worldRoot || !this._worldRoot.isValid) return;

                if (this._splash) {
                    this._splash.setProgress(0.9, 'PREPARING ARENA...');
                }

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

                // Keep Splash Screen strictly above Start Menu & HUD while it completes fade-out
                if (this._splash && this._splash.root.isValid) {
                    this._splash.root.setSiblingIndex(canvasNode.children.length - 1);
                }

                const catalog = buildFruitCatalog(Array.from(prefabMap.keys()));
                this._characterView.setPrefabMap(prefabMap);
                this._previewStage = new FruitPreviewStage(this._worldRoot, this._characterView);
                this._previewStage.setCatalog(catalog);
                this._previewStage.setSelectedFruit(this._selectedFruitId);
                this._menus.setPreviewTexture(this._previewStage.renderTexture);
                this._sim.setAvailableThemes(catalog);
                this._menus.setAvailableFruits(catalog, this._selectedFruitId);
                this._finishStartup();
            }
        );
    }

    private _finishStartup(): void {
        this._worldBuilt = true;
        this._enterMenuAttract();
        if (this._splash && !this._splash.isFinished) {
            this._splash.setProgress(0.96, 'READY TO PLAY!');
            this._splash.markAssetsReady(() => {
                this._splash = null;
                if (!this.isValid) return;
                this._ready = true;
                this._publishQA(true);
            });
        } else {
            this._splash = null;
            this._ready = true;
            this._publishQA(true);
        }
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
        this._vfx.setCameraFocus(0, 0);
        this._publishQA(true);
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
            this._vfx.setCameraFocus(this._sim.player.x, this._sim.player.z);
        }
        this._publishQA(true);
    }

    private _resetVisualPools(): void {
        this._trailRenderer.reset();
        this._characterView.reset();
        this._vfx.clear();
        this._hud.clearNameTags();
    }

    protected update(dt: number): void {
        if (this._splash && !this._splash.isFinished) {
            this._splash.update(dt);
        }
        if (!this._worldBuilt) return;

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

        // 2. Advance pure game simulation & update camera focus first so culling uses fresh coordinates
        this._sim.step(dt);
        this._cameraCtrl.update(this._sim, dt);
        const camX = this._cameraCtrl.targetX;
        const camZ = this._cameraCtrl.targetZ;
        this._vfx.setCameraFocus(camX, camZ);

        // 3. Handle emitted gameplay events (VFX, Audio, Toasts, Game Over / Victory)
        const events = this._sim.consumeEvents();
        for (let i = 0; i < events.length; i++) {
            const e = events[i];
            if (e.type === 'SPAWN') {
                this._vfx.spawnGlowRing(e.x, e.z, e.theme.territoryColor, 3.2);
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

        // 4. Sync all 3D visual renderers with camera-focus frustum culling
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants, dt);
        this._trailRenderer.sync(this._sim.contestants, camX, camZ);
        this._characterView.sync(this._sim.contestants, this._sim.getLeaderId(), dt, camX, camZ);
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

    private _publishQA(forceRefreshCollections: boolean = false): void {
        if (typeof window === 'undefined') return;

        if (!this._qaTelemetry) {
            this._qaTelemetry = {
                ready: false,
                modelsLoaded: 0,
                loadedModelIds: [],
                phase: this._sim.phase,
                selectedFruit: this._selectedFruitId,
                activePlayerFruit: null,
                activeBotFruits: [],
                fps: 60,
                player: null,
                aliveBots: 0,
                leaderboard: [],
                cameraPos: { x: 0, y: 0, z: 0 },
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
            (window as unknown as { __FRUIT_IO_QA__?: FruitIOQATelemetry }).__FRUIT_IO_QA__ = this._qaTelemetry;
        }

        const t = this._qaTelemetry;
        t.ready = this._ready;
        t.phase = this._sim.phase;
        t.selectedFruit = this._selectedFruitId;
        t.fps = Math.round(this._fpsSmooth);

        const loadedCount = this._characterView ? this._characterView.loadedModelCount : 0;
        if (loadedCount !== this._qaLastLoadedCount) {
            this._qaLastLoadedCount = loadedCount;
            t.modelsLoaded = loadedCount;
            t.loadedModelIds = this._characterView ? this._characterView.loadedModelIds : [];
        }

        const p = this._sim.player;
        if (p) {
            const ps = this._qaPlayerSnap;
            ps.alive = p.alive;
            ps.x = Math.round(p.x * 100) / 100;
            ps.z = Math.round(p.z * 100) / 100;
            ps.angle = Math.round(p.angle * 1000) / 1000;
            ps.outside = p.outside;
            ps.trailPoints = p.trailPoints.length;
            ps.territoryPercent = Math.round(p.territoryPercent * 100) / 100;
            ps.peakPercent = Math.round(p.peakPercent * 100) / 100;
            ps.kills = p.kills;
            t.player = ps;
            t.activePlayerFruit = p.theme.id;
        } else {
            t.player = null;
            t.activePlayerFruit = null;
        }

        const cp = this._cameraCtrl ? this._cameraCtrl.cameraNode.position : Vec3.ZERO;
        t.cameraPos.x = Math.round(cp.x * 100) / 100;
        t.cameraPos.y = Math.round(cp.y * 100) / 100;
        t.cameraPos.z = Math.round(cp.z * 100) / 100;

        if (forceRefreshCollections || this._qaLastStateVersion !== this._sim.stateVersion) {
            this._qaLastStateVersion = this._sim.stateVersion;
            const botFruits = t.activeBotFruits;
            botFruits.length = 0;
            const contestants = this._sim.contestants;
            for (let i = 0; i < contestants.length; i++) {
                const c = contestants[i];
                if (c.isBot && c.alive) {
                    botFruits.push(c.theme.id);
                }
            }
            t.aliveBots = botFruits.length;

            const lb = this._sim.getLeaderboard(5);
            const outLb = t.leaderboard;
            outLb.length = 0;
            for (let i = 0; i < lb.length; i++) {
                outLb.push({
                    name: lb[i].name,
                    percent: Math.round(lb[i].percent * 100) / 100,
                    isPlayer: lb[i].isPlayer,
                });
            }
        }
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
        if (this._splash && !this._splash.isFinished) {
            this._splash.refreshLayout();
        }
    }

    protected onDestroy(): void {
        screen.off('window-resize', this._applyResponsiveResolution, this);
        if (this._inputCtrl) this._inputCtrl.destroy();
        if (this._splash) {
            this._splash.destroy();
            this._splash = null;
        }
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
