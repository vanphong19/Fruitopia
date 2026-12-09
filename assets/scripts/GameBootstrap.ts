import {
    _decorator,
    Camera,
    Canvas,
    Color,
    Component,
    Game,
    ImageAsset,
    Font,
    sys,
    Layers,
    Label,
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
    view,
} from 'cc';
import { DEBUG, DEV, PREVIEW } from 'cc/env';
import { SoundSynth } from './audio/SoundSynth';
import { ArenaShapeId, getArenaShapeMeta } from './config/ArenaShapes';
import {
    FruitTheme,
    RANDOM_FRUIT_ID,
    RGB,
    buildFruitCatalog,
    normalizeFruitId,
    resolveFruitNameFromAsset,
} from './config/FruitCatalog';
import { GameConfig, IGameConfig } from './config/GameConfig';
import { GameModeId, buildModeConfig, getGameModeById } from './config/GameModes';
import { GameSimulation, OrbType } from './core/GameSimulation';
import {
    PlayerProgressStore,
    PlayerSettings,
    UnlockedFruitNotice,
    getQualityTextureRes,
} from './data/PlayerProgressStore';
import { InputController } from './input/InputController';
import { ArenaEnvironment } from './rendering/ArenaEnvironment';
import { CameraFollowController } from './rendering/CameraFollowController';
import { FruitAssetLoader } from './rendering/FruitAssetLoader';
import { FruitCharacterView } from './rendering/FruitCharacterView';
import { FruitPreviewStage } from './rendering/FruitPreviewStage';
import { FruitPortraitAtlas } from './rendering/FruitPortraitAtlas';
import { FruitTrainView } from './rendering/FruitTrainView';
import { getWorld, REVIVE_POINT_COST, START_BIGGER_POINT_COST } from './config/ProgressionConfig';
import { UIBuilder } from './ui/UIBuilder';
import { OrbRenderer } from './rendering/OrbRenderer';
import { TerritoryRenderer } from './rendering/TerritoryRenderer';
import { TrailRenderer } from './rendering/TrailRenderer';
import { VfxManager } from './rendering/VfxManager';
import { HudView } from './ui/HudView';
import { MenuScreensView } from './ui/MenuScreensView';
import { PauseModalView } from './ui/PauseModalView';
import { ResponsiveLayout } from './ui/ResponsiveLayout';
import { ReviveModalView } from './ui/ReviveModalView';
import { SettingsModalView } from './ui/SettingsModalView';
import { SplashScreenView } from './ui/SplashScreenView';
import { UnlockShowcaseModal } from './ui/UnlockShowcaseModal';

const { ccclass } = _decorator;

const FIXED_SIM_DT = 1 / 60;
const MAX_FIXED_SUBSTEPS = 3;
const QA_TELEMETRY_ENABLED = Boolean(DEBUG || DEV || PREVIEW);

const ORB_VFX_RGB: Record<OrbType, RGB> = {
    speed: { r: 255, g: 168, b: 22 },
    shield: { r: 44, g: 214, b: 255 },
    freeze: { r: 162, g: 98, b: 255 },
    coin: { r: 255, g: 224, b: 48 },
};

interface PendingUnlockItem extends UnlockedFruitNotice {
    isPurchase?: boolean;
}

export interface FruitIOQATelemetry {
    ready: boolean;
    paused: boolean;
    modelsLoaded: number;
    loadedModelIds: string[];
    phase: string;
    selectedFruit: string;
    activePlayerFruit: string | null;
    activeBotFruits: string[];
    mode: GameModeId;
    island: ArenaShapeId;
    coins: number;
    gems: number;
    points: number;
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
        wallBoosting: boolean;
        storedOrb: string | null;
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
        selectMode: (modeId: GameModeId, islandId?: ArenaShapeId) => void;
        activateOrb: () => boolean;
        togglePause: () => void;
        forceSelfEliminate: () => void;
    };
}

/**
 * Main entry component for Fruitopia 2.0:
 * - Fixed-timestep 60Hz core simulation + render interpolation (`renderAlpha`)
 * - 5 Game Modes + 4 Shaped Fruit Islands + Wall-Edge Speed Boost + Power-Up Orbs
 * - Atomic 1x-per-match Point Revive, Idempotent Match Settlement, Safe Pause/Resume lifecycle
 * - Responsive UI across Mobile Portrait & Desktop Landscape via ResponsiveLayout
 */
@ccclass('GameBootstrap')
export class GameBootstrap extends Component {
    private _store!: PlayerProgressStore;
    private _activeConfig: IGameConfig = GameConfig;
    private _sim!: GameSimulation;
    private _worldRoot!: Node;
    private _canvasNode!: Node;
    private _arenaEnv!: ArenaEnvironment;
    private _territoryRenderer!: TerritoryRenderer;
    private _trailRenderer!: TrailRenderer;
    private _orbRenderer!: OrbRenderer;
    private _characterView!: FruitCharacterView;
    private _assetLoader: FruitAssetLoader | null = null;
    private _previewStage!: FruitPreviewStage;
    private _portraitAtlas!: FruitPortraitAtlas;
    private _trainView!: FruitTrainView;
    private _cameraCtrl!: CameraFollowController;
    private _vfx!: VfxManager;
    private _sound!: SoundSynth;
    private _inputCtrl!: InputController;
    private _hud!: HudView;
    private _menus!: MenuScreensView;
    private _settingsModal!: SettingsModalView;
    private _pauseModal!: PauseModalView;
    private _reviveModal!: ReviveModalView;
    private _unlockModal!: UnlockShowcaseModal;
    private _splash: SplashScreenView | null = null;

    private _catalog: FruitTheme[] = [];
    private _selectedFruitId: string = RANDOM_FRUIT_ID;
    private _startBiggerArmed: boolean = false;
    private _pendingUnlocks: PendingUnlockItem[] = [];
    private _worldBuilt: boolean = false;
    private _ready: boolean = false;
    private _isPaused: boolean = false;
    private _reviveInFlight: boolean = false;
    private _matchSeq: number = 0;
    private _matchToken: string = '';
    private _matchSettled: boolean = false;
    private _simAccumulator: number = 0;
    private _wallSparkTimer: number = 0;
    private _fpsSmooth: number = 60;
    private _boundBeforeUnload: (() => void) | null = null;
    private _fontsReady: Promise<void> = Promise.resolve();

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
        wallBoosting: false,
        storedOrb: null as string | null,
    };

    protected onLoad(): void {
        profiler.hideStats();
        game.frameRate = 60;
        if (typeof document !== 'undefined') {
            document.title = 'Fruitopia';
        }
        if (typeof window !== 'undefined') {
            const hideBoot = (window as unknown as { __HIDE_BOOT_SPLASH__?: () => void }).__HIDE_BOOT_SPLASH__;
            if (typeof hideBoot === 'function') hideBoot();
        }

        this._applyResponsiveResolution();
        screen.on('window-resize', this._applyResponsiveResolution, this);
        game.on(Game.EVENT_HIDE, this._onAppHide, this);

        this._store = new PlayerProgressStore(sys.localStorage);
        this._fontsReady = this._loadUIFonts();
        this._selectedFruitId = this._store.selectedFruitId;
        this._activeConfig = this._buildCurrentConfig(false);

        this._sound = new SoundSynth(this.node);
        this._sound.setSfxEnabled(this._store.settings.sfx);
        this._sound.setBgmEnabled(this._store.settings.bgm);

        this._sim = new GameSimulation(this._activeConfig);

        const scene = director.getScene()!;
        this._worldRoot = new Node('FruitIOWorld');
        this._worldRoot.layer = Layers.Enum.DEFAULT;
        scene.addChild(this._worldRoot);

        // 1. Setup 3D Main Camera & 2D UI Canvas cleanly
        const mainCam = this._ensureMain3DCamera(scene);
        const canvasNode = this._ensureUICanvas(scene);
        this._canvasNode = canvasNode;

        // 2. Input controller (Desktop WASD/Mouse + Mobile Floating/Fixed Joystick + Space/Shift Orb + Esc/P Pause)
        this._inputCtrl = new InputController(canvasNode);
        this._inputCtrl.setControlStyle(this._store.settings.controlStyle);
        this._inputCtrl.setHapticsEnabled(this._store.settings.haptics);
        this._inputCtrl.setQuickStartHandler(() => {
            if (!this._ready || this._hasAnyModalOpen()) return;
            if (this._menus?.startRoot.active && !this._menus.isHome) return;
            if (
                this._sim.phase === 'MENU_ATTRACT' ||
                this._sim.phase === 'GAME_OVER' ||
                this._sim.phase === 'VICTORY'
            ) {
                this._startPlayableMatch();
            }
        });
        this._inputCtrl.setOrbActivateHandler(() => {
            if (this._sim.phase === 'PLAYING' && !this._isPaused) {
                this._triggerPlayerOrb();
            }
        });
        this._inputCtrl.setPauseToggleHandler(() => {
            this._handlePauseShortcut();
        });

        // 3. Home Hub, End Screen & Modals (ordered Z-index!)
        const initialBest = this._store.getBestPercent(this._store.selectedModeId, this._store.selectedIslandId);
        this._menus = new MenuScreensView(canvasNode, this._selectedFruitId, initialBest, {
            onSelectFruit: (fruitId) => {
                this._sound.unlock();
                this._sound.playClick();
                this._selectHeroFruit(fruitId);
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
            onOpenModes: () => this._menus.navigate('maps'),
            onOpenHeroes: () => this._menus.navigate('fruits'),
            onSelectMode: (modeId, shape) => this._selectModeAndIsland(modeId, shape),
            onProgressChanged: (notices = []) => {
                this._pendingUnlocks.push(...notices);
                this._syncAvailableFruitsToMenu();
                this._syncHomeHubUI();
                this._syncPreviewStageState();
                this._showNextUnlockShowcase();
            },
            onPageChanged: () => {
                this._syncPreviewStageState();
            },
            onOpenSettings: () => {
                if (!this._ready) return;
                this._sound.unlock();
                this._sound.playClick();
                this._closeAllModals();
                this._settingsModal.open();
                this._syncPreviewStageState();
            },
            onToggleMute: () => {
                this._sound.unlock();
                const nextSfx = !this._store.settings.sfx;
                this._store.updateSettings({ sfx: nextSfx });
                this._sound.setSfxEnabled(nextSfx);
                if (nextSfx) this._sound.playClick();
                this._syncHomeHubUI();
            },
            onToggleStartBigger: () => {
                if (!this._ready) return;
                this._sound.unlock();
                this._sound.playClick();
                if (this._startBiggerArmed) {
                    this._startBiggerArmed = false;
                } else if (this._store.points >= START_BIGGER_POINT_COST) {
                    this._startBiggerArmed = true;
                }
                this._syncHomeHubUI();
            },
        }, this._store);
        this._menus.hideAll();

        this._settingsModal = new SettingsModalView(canvasNode, this._store, {
            onTutorial: () => this._menus.navigate('guide'),
            onSettingsChanged: (settings) => {
                this._sound.unlock();
                this._sound.playClick();
                this._applySettings(settings);
            },
            onResetProgress: () => {
                this._sound.playClick();
                this._store.resetProgress();
                this._startBiggerArmed = false;
                this._selectedFruitId = this._store.selectedFruitId;
                this._syncAvailableFruitsToMenu();
                this._settingsModal.close();
                this._applyConfigToWorld(this._buildCurrentConfig(false));
                this._enterMenuAttract();
            },
            onClose: () => {
                this._sound.playClick();
                this._settingsModal.close();
                this._syncPreviewStageState();
            },
        });

        this._pauseModal = new PauseModalView(canvasNode, {
            onResume: () => {
                this._sound.unlock();
                this._sound.playClick();
                this._resumeMatch();
            },
            onRestart: () => {
                this._sound.unlock();
                this._sound.playClick();
                this._isPaused = false;
                this._pauseModal.close();
                this._startPlayableMatch();
            },
            onHome: () => {
                this._sound.unlock();
                this._sound.playClick();
                this._isPaused = false;
                this._pauseModal.close();
                this._enterMenuAttract();
            },
            onToggleSfx: () => {
                this._sound.unlock();
                const next = !this._store.settings.sfx;
                this._store.updateSettings({ sfx: next });
                this._sound.setSfxEnabled(next);
                if (next) this._sound.playClick();
                this._syncHomeHubUI();
                return next;
            },
            onToggleBgm: () => {
                this._sound.unlock();
                const next = !this._store.settings.bgm;
                this._store.updateSettings({ bgm: next });
                this._sound.setBgmEnabled(next);
                this._sound.playClick();
                return next;
            },
        });

        this._reviveModal = new ReviveModalView(canvasNode, {
            onConfirmRevive: () => {
                this._handleConfirmRevive();
            },
            onDecline: () => {
                this._sound.unlock();
                this._sound.playClick();
                this._handleDeclineRevive();
            },
        });

        this._unlockModal = new UnlockShowcaseModal(canvasNode);

        // Flush partial settlement safely if browser tab closes mid-match (idempotent!)
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            this._boundBeforeUnload = () => this._flushMidMatchBeforeUnload();
            window.addEventListener('beforeunload', this._boundBeforeUnload);
        }

        // 4. Show Fruitopia Splash Screen with live progress bar immediately on frame 0
        this._splash = new SplashScreenView(canvasNode);
        this._splash.setProgress(0.08, 'Đang tải Fruitopia...');
        this._loadSplashArtwork();

        // 5. Load all GLB fruit prefabs from assets/resources/models/
        this._loadFruitModels(mainCam, canvasNode);
    }

    private _onHeroPurchased(fruitId: string, label: string): void {
        this._selectedFruitId = fruitId;
        this._syncAvailableFruitsToMenu();
        this._syncHomeHubUI();
        this._pendingUnlocks.push({ fruitId, questLabel: label, isPurchase: true });
        this._showNextUnlockShowcase();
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
                this._splash.setProgress(0.14, 'Đang tải trái cây...');
                return;
            }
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
                    this._splash.setProgress(0.14, 'Đang tải trái cây...');
                }
            });
        });
    }

    private _loadFruitModels(mainCam: Camera, canvasNode: Node): void {
        const loader = new FruitAssetLoader();
        this._assetLoader = loader;

        const priorityIds: string[] = [];
        if (this._selectedFruitId && this._selectedFruitId !== RANDOM_FRUIT_ID) {
            priorityIds.push(this._selectedFruitId);
        }
        const unlockedStarters = this._store.getUnlockedFruitIds(['orange', 'strawberry', 'apple', 'lemon']);
        for (const id of unlockedStarters) {
            if (priorityIds.length < 4 && !priorityIds.includes(id)) {
                priorityIds.push(id);
            }
        }

        loader.startProgressiveLoad(priorityIds, {
            onProgress: (finished, total) => {
                if (!this.isValid || !this._splash) return;
                const frac = total > 0 ? Math.min(1, finished / total) : 0.5;
                this._splash.setProgress(0.14 + frac * 0.72, 'Đang tải trái cây...');
            },
            onModelLoaded: (id, prefab) => {
                if (!this.isValid || !this._characterView) return;
                this._characterView.addPrefab(id, prefab);
                this._portraitAtlas?.invalidate();
                if (this._previewStage) {
                    this._previewStage.invalidateFruitCache(id);
                }
                this._publishQA(true);
            },
            onPriorityReady: (discoveredIds, loadedPrefabs) => {
                if (!this.isValid || !this._worldRoot || !this._worldRoot.isValid) return;

                if (this._splash) {
                    this._splash.setProgress(0.9, 'Đang chuẩn bị hòn đảo...');
                }

                // Build 3D World, Renderers & Paper.io 2 HUD
                const cfg = this._activeConfig;
                this._cameraCtrl = new CameraFollowController(mainCam.node, mainCam, cfg);
                this._arenaEnv = new ArenaEnvironment(this._worldRoot, cfg);
                this._territoryRenderer = new TerritoryRenderer(this._worldRoot, cfg);
                this._trailRenderer = new TrailRenderer(this._worldRoot, cfg);
                this._orbRenderer = new OrbRenderer(this._worldRoot);
                this._characterView = new FruitCharacterView(this._worldRoot);
                this._vfx = new VfxManager(this._worldRoot);
                this._vfx.setQuality(this._store.settings.quality);

                this._hud = new HudView(canvasNode, cfg, this._territoryRenderer.minimapTexture, {
                    onActivateOrb: () => this._triggerPlayerOrb(),
                    onPause: () => {
                        this._sound.unlock();
                        this._sound.playClick();
                        this._pauseMatch();
                    },
                });

                this._enforceUILayerOrder();

                this._catalog = buildFruitCatalog(discoveredIds.length > 0 ? discoveredIds : Array.from(loadedPrefabs.keys()));
                this._characterView.setPrefabMap(loadedPrefabs);
                this._previewStage = new FruitPreviewStage(this._worldRoot, this._characterView);
                this._previewStage.setQuality(this._store.settings.quality);
                this._previewStage.setCatalog(this._catalog);
                this._previewStage.setWorld(this._store.selectedWorldId);
                this._previewStage.setSelectedFruit(this._selectedFruitId);
                this._menus.setPreviewStage(this._previewStage);
                this._unlockModal.setPreviewStage(this._previewStage);

                this._sim.setAvailableThemes(this._catalog);
                this._menus.setCatalog(this._catalog);
                this._portraitAtlas = new FruitPortraitAtlas(this._worldRoot, this._characterView);
                this._portraitAtlas.setCatalog(this._catalog);
                this._menus.setAtlas(this._portraitAtlas);
                this._trainView = new FruitTrainView(this._worldRoot, this._characterView);
                this._syncAvailableFruitsToMenu();
                this._applyResponsiveResolution();
                this._finishStartup();
            },
            onAllComplete: () => {
                if (this.isValid) {
                    this._publishQA(true);
                }
            },
        });
    }

    private _enforceUILayerOrder(): void {
        if (!this._canvasNode || !this._canvasNode.isValid) return;
        const ordered: (Node | null | undefined)[] = [
            this._inputCtrl?.touchLayer,
            this._hud?.root,
            this._menus?.startRoot,
            this._menus?.endRoot,
            this._settingsModal?.root,
            this._pauseModal?.root,
            this._reviveModal?.root,
            this._unlockModal?.root,
            this._splash?.root,
        ];
        let idx = 0;
        for (const n of ordered) {
            if (n && n.isValid && n.parent === this._canvasNode) {
                n.setSiblingIndex(idx++);
            }
        }
    }

    private async _finishStartup(): Promise<void> {
        await this._fontsReady;
        if (!this.isValid) return;
        this._worldBuilt = true;
        this._enterMenuAttract();
        this._pendingUnlocks.push(...this._store.consumePendingUnlocks());
        this._showNextUnlockShowcase();
        if (this._splash && !this._splash.isFinished) {
            this._splash.setProgress(0.96, 'Sẵn sàng chơi!');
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

    private async _loadUIFonts(): Promise<void> {
        await Promise.all(['Baloo2', 'Nunito', 'Sono'].map((name) => new Promise<void>((resolve) => {
            resources.load(`fonts/${name}`, Font, (error, font) => {
                if (!error && font) {
                    if (name === 'Baloo2') UIBuilder.displayFont = font;
                    else if (name === 'Nunito') UIBuilder.bodyFont = font;
                    else UIBuilder.monoFont = font;
                }
                resolve();
            });
        })));
        for (const label of this._canvasNode?.getComponentsInChildren(Label) ?? []) {
            const transform = label.node.getComponent(UITransform)!;
            const width = transform.width, height = transform.height;
            const font = /percent|timer|points|count/i.test(label.node.name) ? UIBuilder.monoFont : label.fontSize >= 18 ? UIBuilder.displayFont : UIBuilder.bodyFont;
            if (font) { label.font = font; label.useSystemFont = false; transform.setContentSize(width, height); }
        }
        this._menus?.refreshLayout();
    }

    private _buildCurrentConfig(startBigger: boolean): IGameConfig {
        return buildModeConfig(this._store.selectedModeId, this._store.selectedIslandId, {
            startBigger,
            textureRes: getQualityTextureRes(this._store.settings.quality),
            baseConfig: GameConfig,
        });
    }

    private _applyConfigToWorld(cfg: IGameConfig): void {
        this._activeConfig = cfg;
        this._sim.configure(cfg);
        if (this._worldBuilt) {
            this._arenaEnv.rebuildForConfig(cfg);
            this._territoryRenderer.applyConfig(cfg);
            this._trailRenderer.applyConfig(cfg);
            this._cameraCtrl.applyConfig(cfg);
            this._hud.applyConfig(cfg);
        }
    }

    private _applySettings(settings: Readonly<PlayerSettings>): void {
        this._sound.setSfxEnabled(settings.sfx);
        this._sound.setBgmEnabled(settings.bgm);
        this._inputCtrl.setControlStyle(settings.controlStyle);
        this._inputCtrl.setHapticsEnabled(settings.haptics);
        if (this._vfx) {
            this._vfx.setQuality(settings.quality);
        }
        if (this._previewStage) {
            this._previewStage.setQuality(settings.quality);
        }
        const newTexRes = getQualityTextureRes(settings.quality);
        if (this._worldBuilt && newTexRes !== this._activeConfig.TEXTURE_RES) {
            const nextCfg = this._buildCurrentConfig(false);
            this._activeConfig = nextCfg;
            this._territoryRenderer.applyConfig(nextCfg);
            this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        }
        this._syncHomeHubUI();
    }

    private _selectHeroFruit(fruitId: string): void {
        this._selectedFruitId = fruitId;
        this._store.setSelection(fruitId);
        this._menus.highlightSelectedFruit(fruitId);
        if (this._previewStage) {
            this._previewStage.setSelectedFruit(fruitId, true);
        }
        this._syncHomeHubUI();
        this._syncPreviewStageState();
        this._publishQA();
    }

    /**
     * Rebuilds the background attract arena WITHOUT closing ModesMapsModalView!
     */
    private _selectModeAndIsland(modeId: GameModeId, islandId?: ArenaShapeId): void {
        this._store.setSelection(undefined, modeId, islandId);
        if (this._worldBuilt && this._sim.phase === 'MENU_ATTRACT') {
            this._rebuildAttractWorldOnly();
        } else {
            this._syncHomeHubUI();
        }
        this._publishQA(true);
    }

    private _rebuildAttractWorldOnly(): void {
        this._resetVisualPools();
        this._simAccumulator = 0;
        const cfg = this._buildCurrentConfig(false);
        this._applyConfigToWorld(cfg);
        this._sim.startAttractMode(this._selectedFruitId);
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._syncHomeHubUI();
        this._cameraCtrl.snapTo(0, 0);
        this._vfx.setCameraFocus(0, 0);
    }

    private _syncAvailableFruitsToMenu(): void {
        const unlockedThemes = this._catalog.filter((t) => this._store.isFruitUnlocked(t.id));
        const list = unlockedThemes.length > 0 ? unlockedThemes : this._catalog;
        if (this._selectedFruitId !== RANDOM_FRUIT_ID && !this._store.isFruitUnlocked(this._selectedFruitId)) {
            this._selectedFruitId = RANDOM_FRUIT_ID;
        }
        this._menus.setAvailableFruits(list, this._selectedFruitId);
        if (this._previewStage) {
            this._previewStage.setUnlockedCatalog(list);
        }
    }

    private _syncHomeHubUI(): void {
        const best = this._store.getBestPercent(this._store.selectedModeId, this._store.selectedIslandId);
        if (this._startBiggerArmed && this._store.points < START_BIGGER_POINT_COST) {
            this._startBiggerArmed = false;
        }
        const unlockedCount = this._catalog.filter((f) => this._store.isFruitUnlocked(f.id)).length;
        this._menus.updateHomeState({
            modeId: this._store.selectedModeId,
            islandId: this._store.selectedIslandId,
            coins: this._store.points,
            gems: this._store.points,
            bestPercent: best,
            startBigger: this._startBiggerArmed,
            unlockedCount,
            totalFruits: Math.max(unlockedCount, this._catalog.length),
            sfxEnabled: this._store.settings.sfx,
        });
    }

    private _syncPreviewStageState(): void {
        if (!this._previewStage) return;
        if (this._unlockModal.isOpen) {
            this._previewStage.setStageMode('unlock_spotlight');
            this._previewStage.setLockedVisual(false);
            this._previewStage.setActive(true);
            return;
        }
        const menuActive = this._menus.startRoot.active && !this._settingsModal.isOpen;
        if (menuActive && this._menus.page === 'home') {
            this._previewStage.setStageMode('home_island');
            this._previewStage.setWorld(this._store.selectedWorldId);
            this._previewStage.setSelectedFruit(this._selectedFruitId);
            this._previewStage.setLockedVisual(false);
            this._previewStage.setActive(true);
            return;
        }
        if (menuActive && this._menus.page === 'fruits') {
            const inspected = this._menus.inspectedFruitId;
            this._previewStage.setStageMode('pedestal');
            this._previewStage.setSelectedFruit(inspected);
            this._previewStage.setLockedVisual(!this._store.isFruitUnlocked(inspected));
            this._previewStage.setActive(true);
            return;
        }
        this._previewStage.setActive(false);
    }

    private _closeAllModals(): void {
        this._settingsModal.close();
        this._pauseModal.close();
        this._reviveModal.close();
    }

    private _hasAnyModalOpen(): boolean {
        return (
            this._settingsModal.isOpen ||
            this._pauseModal.isOpen ||
            this._reviveModal.isOpen ||
            this._unlockModal.isOpen
        );
    }

    private _handlePauseShortcut(): void {
        if (!this._ready) return;
        if (this._menus.isEditingName) return;
        if (this._sim.phase === 'PLAYING') {
            if (this._isPaused) {
                this._resumeMatch();
            } else {
                this._pauseMatch();
            }
            return;
        }
        if (this._settingsModal.isOpen) this._settingsModal.close();
        else this._menus.back();
        this._syncPreviewStageState();
    }

    private _pauseMatch(): void {
        if (this._sim.phase !== 'PLAYING' || this._isPaused) return;
        this._isPaused = true;
        this._simAccumulator = 0;
        this._inputCtrl.setGameplayEnabled(false);
        this._inputCtrl.clearTransientInput();

        const modeId = this._store.selectedModeId;
        const islandId = this._store.selectedIslandId;
        const p = this._sim.player;
        this._pauseModal.open({
            modeLabel: getGameModeById(modeId).name,
            islandLabel: getWorld(this._store.selectedWorldId).name,
            territoryPercent: p ? p.territoryPercent : 0,
            kills: p ? p.kills : 0,
            sfxEnabled: this._store.settings.sfx,
            bgmEnabled: this._store.settings.bgm,
        });
        this._publishQA();
    }

    private _resumeMatch(): void {
        if (!this._isPaused) return;
        this._isPaused = false;
        this._pauseModal.close();
        this._simAccumulator = 0;
        if (this._sim.phase === 'PLAYING') {
            this._inputCtrl.clearTransientInput();
            this._inputCtrl.setGameplayEnabled(true);
        }
        this._publishQA();
    }

    private _onAppHide(): void {
        if (this._sim && this._sim.phase === 'PLAYING' && !this._isPaused) {
            // Auto-pause on background/tab hide; NEVER auto-resume on EVENT_SHOW!
            this._pauseMatch();
        }
    }

    private _handleConfirmRevive(): void {
        if (this._reviveInFlight || this._sim.phase !== 'REVIVE_OFFER') return;
        this._reviveInFlight = true;
        this._sound.unlock();

        if (this._store.points < REVIVE_POINT_COST || !this._sim.canRevivePlayer()) {
            this._sound.playOrbEmpty();
            this._reviveInFlight = false;
            this._reviveModal.unlockInteraction();
            return;
        }

        // Atomic transaction: execute simulation revive FIRST; only deduct Points if revive succeeds!
        const revived = this._sim.revivePlayer();
        if (!revived) {
            this._sound.playOrbEmpty();
            this._reviveInFlight = false;
            this._reviveModal.unlockInteraction();
            return;
        }

        this._store.spendPoints(REVIVE_POINT_COST);
        this._reviveModal.close();
        this._reviveInFlight = false;

        this._syncHomeHubUI();
        this._simAccumulator = 0;
        this._inputCtrl.clearTransientInput();
        this._inputCtrl.setGameplayEnabled(true);

        if (this._sim.player) {
            this._cameraCtrl.snapTo(this._sim.player.x, this._sim.player.z);
            this._vfx.setCameraFocus(this._sim.player.x, this._sim.player.z);
        }
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._processSimEvents();
        this._publishQA(true);
    }

    private _handleDeclineRevive(): void {
        if (this._reviveInFlight) return;
        this._reviveModal.close();
        if (this._sim.phase === 'REVIVE_OFFER') {
            this._sim.declineRevive();
            this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
            this._processSimEvents();
            this._publishQA(true);
        }
    }

    private _flushMidMatchBeforeUnload(): void {
        if (!this._worldBuilt || this._matchSettled || !this._matchToken) return;
        if (this._sim.phase !== 'PLAYING' && this._sim.phase !== 'REVIVE_OFFER') return;
        const p = this._sim.player;
        if (!p || p.peakPercent <= 0) return;

        this._matchSettled = true;
        this._store.settleMatchIdempotent(this._matchToken, {
            modeId: this._store.selectedModeId,
            islandId: this._store.selectedIslandId,
            peakPercent: p.peakPercent,
            kills: p.kills,
            orbsUsed: p.orbsUsed,
            isVictory: false,
            abandoned: true,
            startingPercent: this._sim.startingPercent,
            survivedSec: this._sim.elapsedPlaySec,
            chestsEarned: this._sim.matchChests,
            bonusCoins: this._sim.matchBonusCoins,
            bonusGems: this._sim.matchBonusGems,
            comboPoints: this._sim.matchComboPoints,
            maxComboStreak: this._sim.playerMaxComboStreak,
        });
    }

    private _enterMenuAttract(): void {
        this._flushMidMatchBeforeUnload();
        this._isPaused = false;
        this._reviveInFlight = false;
        this._closeAllModals();
        this._resetVisualPools();
        this._simAccumulator = 0;
        const cfg = this._buildCurrentConfig(false);
        this._applyConfigToWorld(cfg);
        this._sim.startAttractMode(this._selectedFruitId);
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._inputCtrl.setGameplayEnabled(false);
        this._hud.setVisible(false);
        this._syncAvailableFruitsToMenu();
        this._syncHomeHubUI();
        const best = this._store.getBestPercent(this._store.selectedModeId, this._store.selectedIslandId);
        this._menus.showStart(best);
        if (this._previewStage) {
            this._previewStage.setSelectedFruit(this._selectedFruitId);
        }
        this._syncPreviewStageState();
        this._cameraCtrl.snapTo(0, 0);
        this._vfx.setCameraFocus(0, 0);
        this._publishQA(true);
    }

    private _startPlayableMatch(): void {
        this._flushMidMatchBeforeUnload();
        this._isPaused = false;
        this._reviveInFlight = false;
        this._matchSettled = false;
        this._matchToken = `match_${Date.now()}_${++this._matchSeq}`;

        this._closeAllModals();
        this._resetVisualPools();
        this._simAccumulator = 0;
        this._wallSparkTimer = 0;

        let useBigger = false;
        if (this._startBiggerArmed && this._store.spendPoints(START_BIGGER_POINT_COST)) {
            useBigger = true;
        }
        this._startBiggerArmed = false;

        const cfg = this._buildCurrentConfig(useBigger);
        this._applyConfigToWorld(cfg);

        this._menus.hideAll();
        this._syncPreviewStageState();

        // Resolve RANDOM strictly across unlocked player heroes
        let spawnFruitId = this._selectedFruitId;
        if (spawnFruitId === RANDOM_FRUIT_ID && this._catalog.length > 0) {
            const unlockedIds = this._store.getUnlockedFruitIds(this._catalog.map((c) => c.id));
            spawnFruitId = unlockedIds[Math.floor(Math.random() * unlockedIds.length)] ?? RANDOM_FRUIT_ID;
        }

        this._sim.startMatch(spawnFruitId, this._store.playerName, undefined, {
            allowReviveOffer: true,
            upgrades: { ...this._store.profile.upgrades },
            startBigger: useBigger,
        });
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants);
        this._inputCtrl.resetMatchInput();
        this._inputCtrl.setGameplayEnabled(true);
        this._hud.setBestPercent(
            this._store.getBestPercent(this._store.selectedModeId, this._store.selectedIslandId)
        );
        this._hud.setVisible(true);

        if (useBigger) {
            this._hud.showToast('Khởi đầu x3 lớn hơn!', new Color(46, 198, 96, 240));
        }

        if (this._sim.player) {
            this._cameraCtrl.snapTo(this._sim.player.x, this._sim.player.z);
            this._vfx.setCameraFocus(this._sim.player.x, this._sim.player.z);
        }
        this._publishQA(true);
    }

    private _triggerPlayerOrb(): boolean {
        if (this._sim.phase !== 'PLAYING' || this._isPaused) return false;
        this._sound.unlock();
        return this._sim.activatePlayerOrb();
    }

    private _showNextUnlockShowcase(): void {
        const next = this._pendingUnlocks.shift();
        if (!next) {
            if (this._previewStage) {
                this._previewStage.setSelectedFruit(this._selectedFruitId);
            }
            this._syncPreviewStageState();
            return;
        }
        const theme = this._catalog.find((t) => t.id === next.fruitId) ?? this._catalog[0];
        if (!theme) return;

        this._sound.playUnlockFanfare();
        this._inputCtrl.vibrate(25);
        if (this._previewStage) {
            this._previewStage.setSelectedFruit(theme.id);
        }
        this._unlockModal.show(
            theme,
            next.questLabel,
            () => {
                this._sound.playClick();
                this._showNextUnlockShowcase();
            },
            Boolean(next.isPurchase)
        );
        this._syncPreviewStageState();
    }

    private _resetVisualPools(): void {
        this._trailRenderer.reset();
        this._orbRenderer.reset();
        this._characterView.reset();
        this._vfx.clear();
        this._hud.clearNameTags();
        this._trainView?.reset();
    }

    protected update(dt: number): void {
        if (this._splash && !this._splash.isFinished) {
            this._splash.update(dt);
        }
        if (!this._worldBuilt) return;

        const frameDt = Math.min(0.05, Math.max(0, dt));
        if (dt > 0.0001) {
            this._fpsSmooth += (Math.min(120, 1 / dt) - this._fpsSmooth) * 0.1;
        }

        // Opaque menu pages do not need the hidden arena or bot simulation running behind them.
        const showArena = this._sim.phase === 'PLAYING' || this._sim.phase === 'REVIVE_OFFER';
        this._cameraCtrl.camera.enabled = showArena;
        if (!showArena) {
            // A terminal event may be emitted by a lifecycle/QA action between frames.
            // Settle it before skipping arena work, otherwise the HUD can remain over a cleared camera.
            if (this._sim.phase === 'GAME_OVER' || this._sim.phase === 'VICTORY') this._processSimEvents();
            this._portraitAtlas?.update();
            this._previewStage?.update(frameDt);
            this._menus.update(frameDt);
            this._syncPreviewStageState();
            this._publishQA();
            return;
        }

        // Strict Pause freeze: simulation, gameplay timers & gameplay input do NOT advance while paused!
        if (this._isPaused && this._sim.phase === 'PLAYING') {
            this._publishQA();
            return;
        }

        // 1. Sample steering input BEFORE fixed simulation sub-steps for crisp turn responsiveness
        if (this._sim.phase === 'PLAYING') {
            const desiredAngle = this._inputCtrl.sampleTargetAngle();
            if (desiredAngle !== null) {
                this._sim.setPlayerTargetAngle(desiredAngle);
            }
        }

        // 2. Fixed-timestep 60Hz simulation loop with VSync snap tolerance (eliminates 0/2-step jitter on 60Hz monitors!)
        this._simAccumulator += frameDt;
        if (Math.abs(this._simAccumulator - FIXED_SIM_DT) < 0.0014) {
            this._simAccumulator = FIXED_SIM_DT;
        }
        let subSteps = 0;
        while (this._simAccumulator >= FIXED_SIM_DT && subSteps < MAX_FIXED_SUBSTEPS) {
            this._sim.step(FIXED_SIM_DT);
            this._simAccumulator -= FIXED_SIM_DT;
            subSteps++;
        }
        if (subSteps >= MAX_FIXED_SUBSTEPS && this._simAccumulator > FIXED_SIM_DT) {
            this._simAccumulator = FIXED_SIM_DT * 0.5;
        }
        const renderAlpha = this._simAccumulator / FIXED_SIM_DT;

        // 3. Camera focus update (interpolated!) so culling uses exact current view coordinates
        this._cameraCtrl.update(this._sim, frameDt, renderAlpha);
        const camX = this._cameraCtrl.targetX;
        const camZ = this._cameraCtrl.targetZ;
        const cull = this._cameraCtrl.cullBounds;
        this._vfx.setCameraFocus(camX, camZ, cull);

        // 4. Emit rhythmic Wall-Boost turbo sparks when player is surfing along the arena rim
        const player = this._sim.player;
        if (this._sim.phase === 'PLAYING' && player && player.alive && player.wallBoosting) {
            this._wallSparkTimer += frameDt;
            if (this._wallSparkTimer >= 0.09) {
                this._wallSparkTimer = 0;
                this._vfx.spawnWallSpark(player.x, player.z, player.angle);
            }
        } else {
            this._wallSparkTimer = 0;
        }

        // 5. Handle emitted gameplay events (VFX, Audio, Haptics, Revive Offer, Progression, Unlocks)
        this._processSimEvents();

        // 6. Sync all 3D visual renderers with renderAlpha interpolation & dynamic frustum culling
        const streakGlow = this._sim.playerComboStreak >= 4 || this._sim.playerSkillGauge >= 100;
        this._territoryRenderer.rebuildIfDirty(this._sim.grid, this._sim.contestants, frameDt, this._sim.orbs);
        this._trailRenderer.sync(this._sim.contestants, camX, camZ, renderAlpha, cull, streakGlow);
        this._orbRenderer.sync(this._sim.orbs, frameDt, camX, camZ, cull);
        this._characterView.sync(this._sim.contestants, this._sim.getLeaderId(), frameDt, camX, camZ, renderAlpha, cull, streakGlow);
        this._vfx.update(frameDt);
        this._trainView?.sync(this._sim, frameDt, renderAlpha);
        this._portraitAtlas?.update();

        // 7. Update Paper.io 2 HUD
        this._hud.update(
            this._sim,
            this._cameraCtrl,
            this._inputCtrl.joystick,
            this._inputCtrl.hasReceivedGameplayInput,
            frameDt,
            renderAlpha
        );

        this._hud.setProgression(this._store, this._sim, this._portraitAtlas);
        this._publishQA();
    }

    private _processSimEvents(): void {
        const events = this._sim.consumeEvents();
        for (let i = 0; i < events.length; i++) {
            const e = events[i];
            if (e.type === 'SPAWN') {
                this._vfx.spawnGlowRing(e.x, e.z, e.theme.territoryColor, 3.2);
            } else if (e.type === 'CAPTURE') {
                this._vfx.spawnCaptureSplash(e.x, e.z, e.theme.territoryColor, e.deltaPercent);
                this._characterView.triggerCaptureBounce(e.contestantId);
                if (e.isPlayer) {
                    this._sound.playCapture(e.deltaPercent);
                    if (e.deltaPercent >= 3.0) {
                        this._cameraCtrl.triggerImpactPulse(0.65);
                    }
                    if (e.deltaPercent >= 0.8) {
                        this._inputCtrl.vibrate(10);
                    }
                    if (e.deltaPercent >= 0.4) {
                        const c = e.theme.territoryColor;
                        this._hud.showToast(`+${e.deltaPercent.toFixed(1)}% lãnh thổ!`, new Color(c.r, c.g, c.b, 235), 'star');
                    }
                }
            } else if (e.type === 'STREAK_UP') {
                this._vfx.spawnGlowRing(e.x, e.z, { r: 255, g: 217, b: 46 }, 3.4);
                this._sound.playMilestone();
                this._hud.showToast(`${e.label}! +${e.bonusPoints} Điểm combo`, new Color(255, 149, 28, 245), 'flame');
            } else if (e.type === 'SKILL_READY') {
                this._vfx.spawnOrbBurst(e.x, e.z, { r: 255, g: 217, b: 46 });
                this._sound.playOrbPickup();
                this._hud.showToast('Bùng nổ sẵn sàng! Chạm nút Kỹ năng', new Color(255, 217, 46, 245), 'bolt');
            } else if (e.type === 'SURGE_ACTIVATE') {
                this._vfx.spawnOrbBurst(e.x, e.z, { r: 255, g: 168, b: 22 });
                this._cameraCtrl.triggerImpactPulse(1.0);
                this._sound.playOrbActivate();
                this._inputCtrl.vibrate(24);
                this._hud.showToast(`Bùng nổ Nước Ép! +${e.bonusPoints} Điểm`, new Color(255, 149, 28, 245), 'flame');
            } else if (e.type === 'ELIMINATED') {
                this._vfx.spawnEliminationBurst(e.x, e.z, e.victimTheme.territoryColor);
                if (e.stolenPercent > 0 && e.killerTheme) {
                    this._vfx.spawnCaptureSplash(
                        e.stolenCentroidX,
                        e.stolenCentroidZ,
                        e.killerTheme.territoryColor,
                        e.stolenPercent
                    );
                }
                if (e.killerIsPlayer) {
                    this._sound.playKill();
                    this._cameraCtrl.triggerImpactPulse(0.95);
                    this._inputCtrl.vibrate(24);
                    this._hud.showToast(this._sim.trainFruitIds.length < 6 ? `+1 Hạ gục! Đã nối ${e.victimName} vào đoàn tàu` : '+1 Hạ gục! Đoàn tàu tối đa 6 toa', new Color(242, 68, 108, 240), 'train');
                }
            } else if (e.type === 'WALL_BOOST_ENTER') {
                if (e.isPlayer) {
                    this._sound.playWallBoost();
                    this._inputCtrl.vibrate(12);
                }
            } else if (e.type === 'ORB_PICKUP') {
                if (e.orbType === 'coin') {
                    this._vfx.spawnOrbBurst(e.x, e.z, ORB_VFX_RGB.coin);
                    if (e.isPlayer) {
                        this._sound.playOrbPickup();
                        this._inputCtrl.vibrate(14);
                        this._hud.showToast(`+${e.coins} Điểm thưởng!`, new Color(242, 186, 18, 240), 'star');
                    }
                }
            } else if (e.type === 'ORB_NO_TARGET') {
                if (e.isPlayer) {
                    this._sound.playOrbEmpty();
                    this._hud.showToast('Không có đối thủ trong tầm!', new Color(96, 118, 168, 240));
                }
            } else if (e.type === 'ORB_ACTIVATE') {
                this._vfx.spawnOrbBurst(e.x, e.z, ORB_VFX_RGB[e.orbType]);
                if (e.isPlayer) {
                    this._sound.playOrbActivate();
                    this._inputCtrl.vibrate(20);
                    const icon = e.orbType === 'speed' ? 'bolt' : e.orbType === 'shield' ? 'shield' : 'star';
                    const msg =
                        e.orbType === 'speed'
                            ? 'Tăng tốc ngay lập tức!'
                            : e.orbType === 'shield'
                              ? 'Khiên bảo vệ đã bật!'
                              : e.affectedCount && e.affectedCount > 1
                                ? `Đóng băng ${e.affectedCount} đối thủ!`
                                : 'Đã đóng băng đối thủ!';
                    this._hud.showToast(msg, new Color(138, 86, 246, 240), icon);
                }
            } else if (e.type === 'SHIELD_BLOCK') {
                this._vfx.spawnOrbBurst(e.x, e.z, ORB_VFX_RGB.shield);
                if (e.isPlayer) {
                    this._sound.playShieldBlock();
                    this._inputCtrl.vibrate(32);
                    this._hud.showToast(`Khiên đã chặn ${e.attackerName}!`, new Color(28, 196, 248, 245));
                }
            } else if (e.type === 'MILESTONE') {
                this._sound.playMilestone();
                this._inputCtrl.vibrate(18);
                const m = e.milestone;
                this._hud.showToast(m.rewardType === 'chest' ? '75% đảo! Nhận rương +100 Điểm' : `${m.threshold}% đảo! +${m.coins} Điểm`, new Color(246, 174, 24, 245));
            } else if (e.type === 'REVIVE_OFFER') {
                if (this._store.points < REVIVE_POINT_COST) {
                    // Player cannot afford revive right now — transition cleanly to GAME_OVER without nagging
                    this._sim.declineRevive();
                    this._processSimEvents();
                    continue;
                }
                this._inputCtrl.setGameplayEnabled(false);
                this._inputCtrl.clearTransientInput();
                this._sound.playGameOver();
                this._inputCtrl.vibrate(22);
                this._reviveModal.open({
                    territoryPercent: e.territoryPercent,
                    kills: e.kills,
                    gems: this._store.points,
                    gemCost: REVIVE_POINT_COST,
                });
            } else if (e.type === 'REVIVED') {
                this._vfx.spawnOrbBurst(e.x, e.z, ORB_VFX_RGB.shield);
                this._sound.playShieldBlock();
                this._inputCtrl.vibrate(20);
                this._hud.showToast('Đã hồi sinh! Khiên bảo vệ 2,5 giây', new Color(34, 186, 248, 245));
            } else if (e.type === 'GAME_OVER' || e.type === 'VICTORY') {
                const isVictory = e.type === 'VICTORY';
                if (isVictory) {
                    this._sound.playVictory();
                    this._inputCtrl.vibrate(35);
                } else if (!this._reviveModal.isOpen) {
                    this._sound.playGameOver();
                    this._inputCtrl.vibrate(25);
                }

                this._isPaused = false;
                this._pauseModal.close();
                this._reviveModal.close();

                const modeId = this._store.selectedModeId;
                const islandId = this._store.selectedIslandId;
                this._matchSettled = true;
                const summary = this._store.settleMatchIdempotent(this._matchToken, {
                    modeId,
                    islandId,
                    peakPercent: e.peakPercent,
                    kills: e.kills,
                    orbsUsed: e.orbsUsed,
                    isVictory,
                    startingPercent: this._sim.startingPercent,
                    survivedSec: e.survivedSec,
                    chestsEarned: this._sim.matchChests,
                    bonusCoins: e.bonusCoins,
                    bonusGems: e.bonusGems,
                    comboPoints: this._sim.matchComboPoints,
                    maxComboStreak: this._sim.playerMaxComboStreak,
                });

                this._syncAvailableFruitsToMenu();
                this._syncHomeHubUI();
                this._inputCtrl.setGameplayEnabled(false);
                this._hud.setVisible(false);

                const modeLabel =
                    modeId === 'islands' ? getArenaShapeMeta(islandId).name : getGameModeById(modeId).name;

                this._menus.showEndScreen({
                    isVictory,
                    reason: e.reason,
                    peakPercent: e.peakPercent,
                    kills: e.kills,
                    survivedSec: e.survivedSec,
                    bestPercent: summary.bestPercentForMode,
                    coinsEarned: summary.coinsEarned,
                    gemsEarned: summary.gemsEarned,
                    isNewBest: summary.isNewBest,
                    modeLabel,
                    summary,
                    trainRecruited: this._sim.trainRecruited,
                    rank: isVictory ? 1 : this._sim.finalRank,
                });
                this._syncPreviewStageState();

                if (summary.newlyUnlocked.length > 0) {
                    for (let k = 0; k < summary.newlyUnlocked.length; k++) {
                        this._pendingUnlocks.push(summary.newlyUnlocked[k]);
                    }
                    this._showNextUnlockShowcase();
                }
            }
        }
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
        uiCam.visibility = Layers.Enum.UI_2D;
        uiCam.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        uiCam.priority = 10;
        return canvasNode;
    }

    private _publishQA(forceRefreshCollections: boolean = false): void {
        if (!QA_TELEMETRY_ENABLED || typeof window === 'undefined') return;

        if (!this._qaTelemetry) {
            this._qaTelemetry = {
                ready: false,
                paused: false,
                modelsLoaded: 0,
                loadedModelIds: [],
                phase: this._sim.phase,
                selectedFruit: this._selectedFruitId,
                activePlayerFruit: null,
                activeBotFruits: [],
                mode: this._store.selectedModeId,
                island: this._store.selectedIslandId,
                points: this._store.points,
                coins: this._store.points,
                gems: this._store.points,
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
                    selectMode: (modeId: GameModeId, islandId?: ArenaShapeId) => {
                        this._selectModeAndIsland(modeId, islandId);
                    },
                    activateOrb: () => this._triggerPlayerOrb(),
                    togglePause: () => this._handlePauseShortcut(),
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
        t.paused = this._isPaused;
        t.phase = this._sim.phase;
        t.selectedFruit = this._selectedFruitId;
        t.mode = this._store.selectedModeId;
        t.island = this._store.selectedIslandId;
        t.points = this._store.points;
        t.coins = this._store.points;
        t.gems = this._store.points;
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
            ps.wallBoosting = p.wallBoosting;
            ps.storedOrb = p.storedOrb;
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
            view.setDesignResolutionSize(390, 844, ResolutionPolicy.FIXED_WIDTH);
        } else {
            view.setDesignResolutionSize(960, 640, ResolutionPolicy.FIXED_HEIGHT);
        }

        const canvasTransform = this._canvasNode?.isValid ? this._canvasNode.getComponent(UITransform) : null;
        const metrics = ResponsiveLayout.getMetrics(canvasTransform);

        if (this._splash && !this._splash.isFinished) this._splash.refreshLayout();
        if (this._inputCtrl) this._inputCtrl.refreshLayout(metrics.hud.fixedJoystickY);
        if (this._hud) this._hud.refreshLayout();
        if (this._menus) this._menus.refreshLayout();
        if (this._settingsModal) this._settingsModal.refreshLayout();
        if (this._pauseModal) this._pauseModal.refreshLayout();
        if (this._reviveModal) this._reviveModal.refreshLayout();
        if (this._unlockModal) this._unlockModal.refreshLayout();
    }

    protected onDestroy(): void {
        screen.off('window-resize', this._applyResponsiveResolution, this);
        game.off(Game.EVENT_HIDE, this._onAppHide, this);
        if (this._boundBeforeUnload && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('beforeunload', this._boundBeforeUnload);
            this._boundBeforeUnload = null;
        }
        if (this._sound) this._sound.destroy();
        if (this._inputCtrl) this._inputCtrl.destroy();
        if (this._splash) {
            this._splash.destroy();
            this._splash = null;
        }
        if (this._unlockModal) this._unlockModal.destroy();
        if (this._reviveModal) this._reviveModal.destroy();
        if (this._pauseModal) this._pauseModal.destroy();
        if (this._settingsModal) this._settingsModal.destroy();
        if (this._hud) this._hud.destroy();
        if (this._menus) this._menus.destroy();
        if (this._vfx) this._vfx.destroy();
        if (this._assetLoader) {
            this._assetLoader.destroy();
            this._assetLoader = null;
        }
        if (this._previewStage) this._previewStage.destroy();
        this._trainView?.destroy();
        this._portraitAtlas?.destroy();
        if (this._characterView) this._characterView.destroy();
        if (this._orbRenderer) this._orbRenderer.destroy();
        if (this._trailRenderer) this._trailRenderer.destroy();
        if (this._territoryRenderer) this._territoryRenderer.destroy();
        if (this._arenaEnv) this._arenaEnv.destroy();
        if (this._worldRoot && this._worldRoot.isValid) this._worldRoot.destroy();
    }
}
