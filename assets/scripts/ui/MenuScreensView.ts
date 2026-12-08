import {
    BlockInputEvents,
    Button,
    Color,
    Graphics,
    Label,
    Node,
    RenderTexture,
    Sprite,
    SpriteFrame,
    UITransform,
    Widget,
} from 'cc';
import { ArenaShapeId, getArenaShapeMeta } from '../config/ArenaShapes';
import { FRUIT_THEMES, FruitTheme, RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { GameModeId, getGameModeById } from '../config/GameModes';
import { START_BIGGER_COIN_COST } from '../data/PlayerProgressStore';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export interface EndScreenStats {
    isVictory: boolean;
    reason: string;
    peakPercent: number;
    kills: number;
    survivedSec: number;
    bestPercent: number;
    coinsEarned?: number;
    gemsEarned?: number;
    isNewBest?: boolean;
    modeLabel?: string;
}

export interface HomeHubState {
    modeId: GameModeId;
    islandId: ArenaShapeId;
    coins: number;
    gems: number;
    bestPercent: number;
    startBigger: boolean;
    unlockedCount: number;
    totalFruits: number;
    sfxEnabled?: boolean;
}

export interface MenuCallbacks {
    onSelectFruit: (fruitId: string) => void;
    onPlay: () => void;
    onRestart: () => void;
    onBackToMenu: () => void;
    onOpenModes?: () => void;
    onOpenHeroes?: () => void;
    onOpenSettings?: () => void;
    onToggleMute?: () => void;
    onToggleStartBigger?: () => void;
}

interface CarouselChoice {
    readonly id: string;
    readonly label: string;
    readonly fillColor: Color;
    readonly bevelColor: Color;
    readonly isRandom: boolean;
}

const WHITE = new Color(255, 255, 255, 255);
const DARK_NAVY = new Color(26, 44, 82, 255);

const RANDOM_CHOICE: CarouselChoice = {
    id: RANDOM_FRUIT_ID,
    label: 'RANDOM',
    fillColor: new Color(108, 92, 231, 255),
    bevelColor: new Color(70, 54, 178, 255),
    isRandom: true,
};

/**
 * Paper.io 2-inspired Fruitopia 2.0 Home Hub & Match Result Screen:
 * - Top bar: Vector Coins & Gems pills + Quick Mute/Unmute speaker button (no duplicate Settings button)
 * - Center stage over live 3D attract arena: Mode/Island banner, clickable 3D Hero Medallion,
 *   Fruit Carousel, Coin "Start x2 Bigger" boost toggle, and chunky yellow PLAY button
 * - Bottom navigation dock: MODES, HEROES, SETTINGS
 * - Responsive scaling across all viewports & safe areas via ResponsiveLayout
 */
export class MenuScreensView {
    public readonly startRoot: Node;
    public readonly endRoot: Node;
    public readonly playButtonNode: Node;
    public readonly restartButtonNode: Node;
    public readonly prevFruitButtonNode: Node;
    public readonly nextFruitButtonNode: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _callbacks: MenuCallbacks;

    // Home Hub layout refs
    private readonly _topBarWidget: Widget;
    private readonly _audioBtnWidget: Widget;
    private readonly _audioIconG: Graphics;
    private readonly _audioBtnNode: Node;
    private readonly _centerStage: Node;
    private readonly _dockNode: Node;
    private readonly _dockWidget: Widget;

    private readonly _coinsLabel: Label;
    private readonly _gemsLabel: Label;
    private readonly _modeBannerNode: Node;
    private readonly _modeBannerLabel: Label;
    private readonly _modePctLabel: Label;
    private readonly _previewRingBg: Graphics;
    private readonly _previewSprite: Sprite;
    private readonly _carouselPillNode: Node;
    private readonly _carouselPillLabel: Label;
    private readonly _carouselMetaLabel: Label;
    private readonly _boostPillNode: Node;
    private readonly _boostPillLabel: Label;
    private readonly _dockModeSub: Label;
    private readonly _dockHeroesSub: Label;
    private _previewSpriteFrame: SpriteFrame | null = null;

    private _choices: CarouselChoice[] = [RANDOM_CHOICE];
    private _selectedIndex: number = 0;
    private _unlockedCount: number = 3;
    private _totalFruits: number = 10;
    private _sfxEnabled: boolean = true;

    // End screen nodes
    private readonly _endCard: Node;
    private readonly _endBadgeBg: Graphics;
    private readonly _endBadgeLabel: Label;
    private readonly _endNewBestNode: Node;
    private readonly _endTitleLabel: Label;
    private readonly _endReasonLabel: Label;
    private readonly _statAreaLabel: Label;
    private readonly _statKillsLabel: Label;
    private readonly _statTimeLabel: Label;
    private readonly _statBestLabel: Label;
    private readonly _rewardStripLabel: Label;

    constructor(canvasNode: Node, initialFruitId: string, bestPercent: number, callbacks: MenuCallbacks) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._callbacks = callbacks;

        // ============================================================
        // 1. PAPER.IO 2-STYLE HOME HUB
        // ============================================================
        this.startRoot = UIBuilder.createUINode('StartScreenRoot', canvasNode);
        UIBuilder.stretchFull(this.startRoot);

        const startVeil = UIBuilder.createUINode('StartVeil', this.startRoot, 2800, 2800);
        const svG = startVeil.addComponent(Graphics);
        svG.fillColor = new Color(14, 42, 74, 58);
        svG.rect(-1400, -1400, 2800, 2800);
        svG.fill();

        // --- TOP CURRENCY & QUICK AUDIO BAR ---
        const topLeftBar = UIBuilder.createUINode('TopCurrencyBar', this.startRoot, 214, 38);
        this._topBarWidget = UIBuilder.alignWidget(topLeftBar, { top: 14, left: 14 });

        const coinPill = UIBuilder.createUINode('CoinsPill', topLeftBar, 110, 34);
        coinPill.setPosition(-52, 0, 0);
        UIBuilder.drawRoundedPanel(coinPill, {
            width: 110,
            height: 34,
            radius: 17,
            fillColor: new Color(255, 250, 232, 244),
            strokeColor: new Color(255, 198, 36, 255),
            strokeWidth: 2.5,
            shadowColor: new Color(18, 42, 78, 65),
            shadowOffsetY: -4,
        });
        const coinDot = UIBuilder.createUINode('CoinIcon', coinPill, 22, 22);
        coinDot.setPosition(-37, 0, 0);
        UIIcons.drawCoin(coinDot.addComponent(Graphics), 0, 0, 9.5);
        this._coinsLabel = UIBuilder.createLabel('CoinsValue', coinPill, '100', 14, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 64,
            height: 24,
        });
        this._coinsLabel.node.setPosition(14, 0, 0);

        const gemPill = UIBuilder.createUINode('GemsPill', topLeftBar, 92, 34);
        gemPill.setPosition(56, 0, 0);
        UIBuilder.drawRoundedPanel(gemPill, {
            width: 92,
            height: 34,
            radius: 17,
            fillColor: new Color(238, 250, 255, 244),
            strokeColor: new Color(46, 186, 248, 255),
            strokeWidth: 2.5,
            shadowColor: new Color(18, 42, 78, 65),
            shadowOffsetY: -4,
        });
        const gemDot = UIBuilder.createUINode('GemIcon', gemPill, 22, 22);
        gemDot.setPosition(-27, 0, 0);
        UIIcons.drawGem(gemDot.addComponent(Graphics), 0, 0, 9);
        this._gemsLabel = UIBuilder.createLabel('GemsValue', gemPill, '5', 14, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 48,
            height: 24,
        });
        this._gemsLabel.node.setPosition(15, 0, 0);

        // Quick Mute / Unmute circular button (44x44 touch target, replaces duplicate SET button)
        const audioBtn = UIBuilder.createUINode('TopAudioButton', this.startRoot, 44, 44);
        this._audioBtnWidget = UIBuilder.alignWidget(audioBtn, { top: 12, right: 14 });
        this._audioBtnNode = audioBtn;
        const audioIconNode = UIBuilder.createUINode('AudioIcon', audioBtn, 26, 26);
        this._audioIconG = audioIconNode.addComponent(Graphics);
        const aBtnComp = audioBtn.addComponent(Button);
        aBtnComp.transition = Button.Transition.SCALE;
        aBtnComp.zoomScale = 0.92;
        aBtnComp.duration = 0.08;
        audioBtn.on(Button.EventType.CLICK, () => callbacks.onToggleMute?.());
        this._redrawAudioButton(true);

        // --- CENTER HUB STAGE ---
        this._centerStage = UIBuilder.createUINode('HomeCenterStage', this.startRoot, 360, 444);
        this._centerStage.setPosition(0, 8, 0);

        const hubCard = UIBuilder.createUINode('HubGlassCard', this._centerStage, 344, 428);
        UIBuilder.drawRoundedPanel(hubCard, {
            width: 344,
            height: 428,
            radius: 30,
            fillColor: new Color(255, 253, 248, 228),
            strokeColor: WHITE,
            strokeWidth: 4,
            shadowColor: new Color(16, 44, 78, 72),
            shadowOffsetY: -10,
        });

        const titleLbl = UIBuilder.createLabel('GameTitle', hubCard, 'FRUITOPIA', 38, new Color(255, 68, 108, 255), {
            bold: true,
            outlineColor: new Color(255, 198, 42, 255),
            outlineWidth: 4,
            width: 316,
            height: 50,
        });
        titleLbl.node.setPosition(0, 178, 0);

        // Interactive Mode & Island Pill
        const modeBanner = UIBuilder.createUINode('ModeBannerPill', hubCard, 286, 36);
        modeBanner.setPosition(0, 134, 0);
        UIBuilder.drawRoundedPanel(modeBanner, {
            width: 286,
            height: 36,
            radius: 17,
            fillColor: new Color(36, 138, 248, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
            shadowColor: new Color(20, 88, 178, 180),
            shadowOffsetY: -4,
        });
        this._modeBannerLabel = UIBuilder.createLabel('ModeBannerTxt', modeBanner, 'CLASSIC ARENA', 12, WHITE, {
            bold: true,
            outlineColor: new Color(14, 28, 56, 170),
            outlineWidth: 1.5,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 174,
            height: 24,
            overflow: Label.Overflow.SHRINK,
        });
        this._modeBannerLabel.node.setPosition(-40, 0, 0);

        const pctPill = UIBuilder.createUINode('ModePctBadge', modeBanner, 78, 24);
        pctPill.setPosition(96, 0, 0);
        UIBuilder.drawRoundedPanel(pctPill, {
            width: 78,
            height: 24,
            radius: 11,
            fillColor: WHITE,
        });
        this._modePctLabel = UIBuilder.createLabel('ModePctTxt', pctPill, `${bestPercent.toFixed(0)}% BEST`, 11, DARK_NAVY, {
            bold: true,
            width: 70,
            height: 20,
            overflow: Label.Overflow.SHRINK,
        });

        const modeBannerBtn = modeBanner.addComponent(Button);
        modeBannerBtn.transition = Button.Transition.SCALE;
        modeBannerBtn.zoomScale = 0.96;
        modeBannerBtn.duration = 0.07;
        modeBanner.on(Button.EventType.CLICK, () => callbacks.onOpenModes?.());
        this._modeBannerNode = modeBanner;

        // Live 3D Fruit Showcase Medallion (tap to open Heroes Gallery!)
        const previewFrame = UIBuilder.createUINode('FruitPreviewMedallion', hubCard, 124, 124);
        previewFrame.setPosition(0, 50, 0);
        this._previewRingBg = previewFrame.addComponent(Graphics);

        const previewSpriteNode = UIBuilder.createUINode('FruitPreviewSprite', previewFrame, 118, 118);
        const previewSprite = previewSpriteNode.addComponent(Sprite);
        previewSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this._previewSprite = previewSprite;

        const medBtn = previewFrame.addComponent(Button);
        medBtn.transition = Button.Transition.SCALE;
        medBtn.zoomScale = 0.95;
        medBtn.duration = 0.08;
        previewFrame.on(Button.EventType.CLICK, () => callbacks.onOpenHeroes?.());

        // Carousel Row: [ < ] [ FRUIT / RANDOM ] [ > ]
        const prevBtn = UIBuilder.createPillButton(hubCard, {
            name: 'FruitPrevButton',
            label: '<',
            width: 44,
            height: 44,
            radius: 14,
            fillColor: new Color(72, 102, 146, 255),
            bottomLipColor: new Color(42, 64, 98, 255),
            fontSize: 20,
            onClick: () => this.cycleFruit(-1),
        });
        prevBtn.node.setPosition(-112, -36, 0);
        this.prevFruitButtonNode = prevBtn.node;

        const centerPill = UIBuilder.createPillButton(hubCard, {
            name: 'FruitChoicePill',
            label: 'RANDOM',
            width: 164,
            height: 44,
            radius: 15,
            fillColor: RANDOM_CHOICE.fillColor,
            bottomLipColor: RANDOM_CHOICE.bevelColor,
            fontSize: 15,
            onClick: () => {
                if (this._selectedIndex === 0 && this._choices.length > 1) {
                    this.cycleFruit(1);
                } else {
                    this._selectByIndex(0, true);
                }
            },
        });
        centerPill.node.setPosition(0, -36, 0);
        this._carouselPillNode = centerPill.node;
        this._carouselPillLabel = centerPill.label;

        const nextBtn = UIBuilder.createPillButton(hubCard, {
            name: 'FruitNextButton',
            label: '>',
            width: 44,
            height: 44,
            radius: 14,
            fillColor: new Color(72, 102, 146, 255),
            bottomLipColor: new Color(42, 64, 98, 255),
            fontSize: 20,
            onClick: () => this.cycleFruit(1),
        });
        nextBtn.node.setPosition(112, -36, 0);
        this.nextFruitButtonNode = nextBtn.node;

        this._carouselMetaLabel = UIBuilder.createLabel(
            'CarouselMeta',
            hubCard,
            'AUTO RANDOM  •  3/10 HEROES',
            10,
            new Color(102, 118, 144, 255),
            { bold: true, width: 292, height: 18, overflow: Label.Overflow.SHRINK }
        );
        this._carouselMetaLabel.node.setPosition(0, -72, 0);

        // Coin-powered Start x2 Bigger Boost Pill
        const boostBtn = UIBuilder.createPillButton(hubCard, {
            name: 'StartBiggerToggle',
            label: `START x2 BIGGER  (${START_BIGGER_COIN_COST} C)`,
            width: 248,
            height: 34,
            radius: 14,
            fillColor: new Color(236, 244, 255, 255),
            bottomLipColor: new Color(188, 206, 232, 255),
            textColor: DARK_NAVY,
            outlineColor: null,
            fontSize: 11,
            onClick: () => callbacks.onToggleStartBigger?.(),
        });
        boostBtn.node.setPosition(0, -104, 0);
        this._boostPillNode = boostBtn.node;
        this._boostPillLabel = boostBtn.label;

        // Big Iconic Paper.io 2 Golden-Yellow PLAY Button
        const playBtn = UIBuilder.createPillButton(hubCard, {
            name: 'PlayButton',
            label: 'PLAY',
            width: 256,
            height: 58,
            radius: 26,
            fillColor: new Color(255, 206, 36, 255),
            bottomLipColor: new Color(206, 138, 6, 255),
            textColor: WHITE,
            outlineColor: new Color(128, 74, 0, 235),
            fontSize: 28,
            onClick: callbacks.onPlay,
        });
        playBtn.node.setPosition(0, -162, 0);
        this.playButtonNode = playBtn.node;

        // --- BOTTOM NAVIGATION DOCK ---
        this._dockNode = UIBuilder.createUINode('BottomNavDock', this.startRoot, 356, 56);
        this._dockWidget = UIBuilder.alignWidget(this._dockNode, { bottom: 14, horizontalCenter: 0 });
        UIBuilder.drawRoundedPanel(this._dockNode, {
            width: 356,
            height: 56,
            radius: 22,
            fillColor: new Color(248, 252, 255, 244),
            strokeColor: new Color(255, 255, 255, 255),
            strokeWidth: 3,
            shadowColor: new Color(14, 38, 72, 85),
            shadowOffsetY: -6,
        });

        const dockModes = this._createDockTab(this._dockNode, -112, 'MODES', 'CLASSIC', new Color(46, 148, 252, 255), () =>
            callbacks.onOpenModes?.()
        );
        this._dockModeSub = dockModes.sub;

        const dockHeroes = this._createDockTab(this._dockNode, 0, 'HEROES', '3 / 10', new Color(244, 78, 128, 255), () =>
            callbacks.onOpenHeroes?.()
        );
        this._dockHeroesSub = dockHeroes.sub;

        this._createDockTab(this._dockNode, 112, 'SETTINGS', 'AUDIO & GFX', new Color(108, 92, 232, 255), () =>
            callbacks.onOpenSettings?.()
        );

        this.setAvailableFruits(FRUIT_THEMES, initialFruitId);

        // ============================================================
        // 2. UPGRADED GAME OVER / VICTORY SCREEN
        // ============================================================
        this.endRoot = UIBuilder.createUINode('GameOverScreenRoot', canvasNode);
        UIBuilder.stretchFull(this.endRoot);
        this.endRoot.addComponent(BlockInputEvents);

        const endVeil = UIBuilder.createUINode('EndVeil', this.endRoot, 2800, 2800);
        const evG = endVeil.addComponent(Graphics);
        evG.fillColor = new Color(14, 24, 42, 162);
        evG.rect(-1400, -1400, 2800, 2800);
        evG.fill();

        const endW = 356;
        const endH = 456;
        this._endCard = UIBuilder.createUINode('EndCard', this.endRoot, endW, endH);
        UIBuilder.drawRoundedPanel(this._endCard, {
            width: endW,
            height: endH,
            radius: 30,
            fillColor: new Color(255, 252, 246, 250),
            strokeColor: WHITE,
            strokeWidth: 4,
            shadowColor: new Color(10, 20, 38, 110),
            shadowOffsetY: -10,
        });

        const badgeNode = UIBuilder.createUINode('EndBadge', this._endCard, 174, 28);
        badgeNode.setPosition(0, 190, 0);
        this._endBadgeBg = badgeNode.addComponent(Graphics);
        this._endBadgeLabel = UIBuilder.createLabel('EndBadgeLbl', badgeNode, 'GAME OVER', 12, WHITE, {
            bold: true,
            width: 164,
            height: 22,
        });

        // Cleanly separated NEW BEST! pill above card rim (zero overlap with GAME OVER badge)
        this._endNewBestNode = UIBuilder.createUINode('NewBestPill', this._endCard, 102, 24);
        this._endNewBestNode.setPosition(0, 224, 0);
        UIBuilder.drawRoundedPanel(this._endNewBestNode, {
            width: 102,
            height: 24,
            radius: 11,
            fillColor: new Color(255, 196, 28, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
            shadowColor: new Color(168, 102, 6, 180),
            shadowOffsetY: -3,
        });
        UIBuilder.createLabel('NewBestTxt', this._endNewBestNode, 'NEW BEST!', 10, new Color(112, 50, 0, 255), {
            bold: true,
            width: 92,
            height: 18,
        });
        this._endNewBestNode.active = false;

        this._endTitleLabel = UIBuilder.createLabel('EndTitle', this._endCard, 'JUICE SLICED!', 30, DARK_NAVY, {
            bold: true,
            width: 320,
            height: 40,
            overflow: Label.Overflow.SHRINK,
        });
        this._endTitleLabel.node.setPosition(0, 148, 0);

        this._endReasonLabel = UIBuilder.createLabel('EndReason', this._endCard, '', 12, new Color(96, 112, 136, 255), {
            bold: true,
            width: 316,
            height: 22,
            overflow: Label.Overflow.SHRINK,
        });
        this._endReasonLabel.node.setPosition(0, 114, 0);

        // 2x2 Stats Grid
        this._statAreaLabel = this._createStatBox(this._endCard, -78, 52, 'PEAK TERRITORY', new Color(40, 168, 92, 255));
        this._statKillsLabel = this._createStatBox(this._endCard, 78, 52, 'FRUITS SLICED', new Color(238, 66, 102, 255));
        this._statTimeLabel = this._createStatBox(this._endCard, -78, -22, 'TIME SURVIVED', new Color(76, 116, 236, 255));
        this._statBestLabel = this._createStatBox(this._endCard, 78, -22, 'MODE RECORD', new Color(234, 152, 12, 255));

        // Rewards Strip (+Coins / +Gems)
        const rewardStrip = UIBuilder.createUINode('RewardStrip', this._endCard, 296, 36);
        rewardStrip.setPosition(0, -86, 0);
        UIBuilder.drawRoundedPanel(rewardStrip, {
            width: 296,
            height: 36,
            radius: 15,
            fillColor: new Color(255, 242, 198, 255),
            strokeColor: new Color(255, 198, 52, 255),
            strokeWidth: 2,
        });
        this._rewardStripLabel = UIBuilder.createLabel(
            'RewardLbl',
            rewardStrip,
            '+25 COINS EARNED!',
            13,
            new Color(138, 72, 0, 255),
            { bold: true, width: 280, height: 24, overflow: Label.Overflow.SHRINK }
        );

        // Action Buttons (Home + Play Again)
        const menuBtn = UIBuilder.createPillButton(this._endCard, {
            name: 'MenuButton',
            label: 'HOME',
            width: 102,
            height: 52,
            radius: 18,
            fillColor: new Color(216, 224, 236, 255),
            bottomLipColor: new Color(164, 176, 196, 255),
            textColor: DARK_NAVY,
            outlineColor: null,
            fontSize: 16,
            onClick: callbacks.onBackToMenu,
        });
        menuBtn.node.setPosition(-97, -158, 0);

        const restartBtn = UIBuilder.createPillButton(this._endCard, {
            name: 'RestartButton',
            label: 'PLAY AGAIN',
            width: 188,
            height: 52,
            radius: 18,
            fillColor: new Color(255, 198, 34, 255),
            bottomLipColor: new Color(204, 134, 6, 255),
            textColor: WHITE,
            outlineColor: new Color(128, 72, 0, 230),
            fontSize: 20,
            onClick: callbacks.onRestart,
        });
        restartBtn.node.setPosition(56, -158, 0);
        this.restartButtonNode = restartBtn.node;

        this.refreshLayout();
        this.endRoot.active = false;
    }

    private _redrawAudioButton(sfxOn: boolean): void {
        this._sfxEnabled = sfxOn;
        UIBuilder.drawRoundedPanel(this._audioBtnNode, {
            width: 40,
            height: 40,
            radius: 20,
            fillColor: sfxOn ? new Color(46, 152, 252, 245) : new Color(112, 126, 152, 245),
            strokeColor: new Color(255, 255, 255, 225),
            strokeWidth: 2.5,
            shadowColor: sfxOn ? new Color(20, 94, 186, 255) : new Color(68, 80, 104, 255),
            shadowOffsetY: -4,
        });
        this._audioIconG.clear();
        UIIcons.drawSpeaker(this._audioIconG, 0, 0, 10, !sfxOn);
    }

    public refreshLayout(): void {
        const m = ResponsiveLayout.getMetrics(this._canvasTransform);
        this._topBarWidget.top = m.safeTop + 12;
        this._topBarWidget.left = m.safeLeft + 14;
        this._audioBtnWidget.top = m.safeTop + 10;
        this._audioBtnWidget.right = m.safeRight + 14;
        this._dockWidget.bottom = m.safeBottom + 12;

        // Fit center hub cleanly between top currency bar and bottom dock on short viewports
        const availH = Math.max(300, m.height - m.safeTop - m.safeBottom - 146);
        const availW = Math.max(280, m.width - m.safeLeft - m.safeRight - 24);
        const hubScale = Math.max(0.64, Math.min(1.0, Math.min(availW / 360, availH / 444)));
        this._centerStage.setScale(hubScale, hubScale, 1);
        this._centerStage.setPosition(0, (m.safeBottom - m.safeTop) * 0.25 + 6, 0);

        const dockScale = Math.max(0.74, Math.min(1.0, (m.width - m.safeLeft - m.safeRight - 20) / 360));
        this._dockNode.setScale(dockScale, dockScale, 1);

        const endScale = ResponsiveLayout.getModalScale(m, 356, 476, 18, 26);
        this._endCard.setScale(endScale, endScale, 1);
    }

    private _createDockTab(
        parent: Node,
        x: number,
        title: string,
        subText: string,
        accent: Color,
        onClick: () => void
    ): { node: Node; sub: Label } {
        const tab = UIBuilder.createUINode(`Dock_${title}`, parent, 104, 44);
        tab.setPosition(x, 0, 0);
        UIBuilder.drawRoundedPanel(tab, {
            width: 104,
            height: 44,
            radius: 14,
            fillColor: accent,
            strokeColor: new Color(255, 255, 255, 210),
            strokeWidth: 2,
        });

        UIBuilder.createLabel('TabTitle', tab, title, 12, WHITE, {
            bold: true,
            outlineColor: new Color(16, 28, 56, 190),
            outlineWidth: 2,
            width: 96,
            height: 18,
        }).node.setPosition(0, 7, 0);

        const sub = UIBuilder.createLabel('TabSub', tab, subText, 9, new Color(238, 246, 255, 245), {
            bold: true,
            width: 96,
            height: 14,
            overflow: Label.Overflow.SHRINK,
        });
        sub.node.setPosition(0, -10, 0);

        const btn = tab.addComponent(Button);
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.94;
        btn.duration = 0.08;
        tab.on(Button.EventType.CLICK, onClick);
        return { node: tab, sub };
    }

    public setPreviewTexture(renderTexture: RenderTexture): void {
        if (this._previewSpriteFrame) {
            this._previewSpriteFrame.destroy();
        }
        const sf = new SpriteFrame();
        sf.packable = false;
        sf.texture = renderTexture;
        sf.flipUVY = false;
        this._previewSpriteFrame = sf;
        this._previewSprite.spriteFrame = sf;
    }

    public setAvailableFruits(themes: readonly FruitTheme[], selectedId?: string): void {
        const currentId = selectedId ?? this._choices[this._selectedIndex]?.id ?? RANDOM_FRUIT_ID;
        this._choices = [
            RANDOM_CHOICE,
            ...themes.map((t) => ({
                id: t.id,
                label: t.displayName.toUpperCase(),
                fillColor: new Color(t.territoryColor.r, t.territoryColor.g, t.territoryColor.b, 255),
                bevelColor: new Color(t.bevelColor.r, t.bevelColor.g, t.bevelColor.b, 255),
                isRandom: false,
            })),
        ];
        this.highlightSelectedFruit(currentId);
    }

    public updateHomeState(state: HomeHubState): void {
        this._coinsLabel.string = `${state.coins}`;
        this._gemsLabel.string = `${state.gems}`;
        this._unlockedCount = state.unlockedCount;
        this._totalFruits = state.totalFruits;
        if (state.sfxEnabled !== undefined && state.sfxEnabled !== this._sfxEnabled) {
            this._redrawAudioButton(state.sfxEnabled);
        }

        const modeDef = getGameModeById(state.modeId);
        const islandMeta = getArenaShapeMeta(state.islandId);
        const bannerText =
            state.modeId === 'islands' ? islandMeta.name.toUpperCase() : modeDef.name.toUpperCase();
        this._modeBannerLabel.string = bannerText;
        this._modePctLabel.string = `${state.bestPercent.toFixed(0)}% BEST`;

        const accent = new Color();
        // Ensure high-contrast warm amber for FAST SPEED banner behind white label
        const hex =
            state.modeId === 'fast'
                ? '#D97706'
                : state.modeId === 'islands'
                  ? islandMeta.accentHex
                  : modeDef.accentHex;
        accent.fromHEX(hex);
        UIBuilder.drawRoundedPanel(this._modeBannerNode, {
            width: 286,
            height: 36,
            radius: 17,
            fillColor: accent,
            strokeColor: WHITE,
            strokeWidth: 2,
            shadowColor: new Color(18, 42, 78, 95),
            shadowOffsetY: -4,
        });

        this._dockModeSub.string = state.modeId === 'islands' ? islandMeta.name.toUpperCase() : modeDef.shortName;
        this._dockHeroesSub.string = `${state.unlockedCount} / ${state.totalFruits}`;

        const canAfford = state.coins >= START_BIGGER_COIN_COST;
        if (state.startBigger) {
            this._boostPillLabel.string = `x2 BIGGER ARMED! (-${START_BIGGER_COIN_COST} C)`;
            this._boostPillLabel.color = WHITE;
            UIBuilder.drawRoundedPanel(this._boostPillNode, {
                width: 248,
                height: 34,
                radius: 14,
                fillColor: new Color(46, 198, 96, 255),
                strokeColor: new Color(255, 240, 128, 255),
                strokeWidth: 2.5,
                shadowColor: new Color(22, 132, 58, 255),
                shadowOffsetY: -4,
            });
        } else {
            this._boostPillLabel.string = canAfford
                ? `START x2 BIGGER  (${START_BIGGER_COIN_COST} C)`
                : `NEED ${START_BIGGER_COIN_COST} C FOR x2 START`;
            this._boostPillLabel.color = canAfford ? DARK_NAVY : new Color(128, 140, 162, 255);
            UIBuilder.drawRoundedPanel(this._boostPillNode, {
                width: 248,
                height: 34,
                radius: 14,
                fillColor: canAfford ? new Color(238, 246, 255, 255) : new Color(230, 234, 242, 255),
                strokeColor: canAfford ? new Color(142, 194, 252, 255) : new Color(198, 206, 220, 255),
                strokeWidth: 2,
                shadowColor: new Color(176, 194, 222, 255),
                shadowOffsetY: -4,
            });
        }

        this._refreshCarouselMeta();
    }

    public cycleFruit(delta: number): string {
        const count = this._choices.length;
        if (count === 0) return RANDOM_FRUIT_ID;
        const nextIdx = (((this._selectedIndex + delta) % count) + count) % count;
        return this._selectByIndex(nextIdx, true);
    }

    public highlightSelectedFruit(selectedId: string): void {
        let idx = this._choices.findIndex((c) => c.id === selectedId);
        if (idx < 0) idx = 0;
        this._selectByIndex(idx, false);
    }

    private _selectByIndex(index: number, notify: boolean): string {
        const clamped = Math.max(0, Math.min(this._choices.length - 1, index));
        this._selectedIndex = clamped;
        const choice = this._choices[clamped] ?? RANDOM_CHOICE;

        UIBuilder.drawRoundedPanel(this._carouselPillNode, {
            width: 164,
            height: 44,
            radius: 15,
            fillColor: choice.fillColor,
            strokeColor: new Color(255, 255, 255, 230),
            strokeWidth: 3,
            shadowColor: choice.bevelColor,
            shadowOffsetY: -5,
        });
        this._carouselPillLabel.string = choice.label;
        this._drawPreviewMedallion(choice);
        this._refreshCarouselMeta();

        if (notify) {
            this._callbacks.onSelectFruit(choice.id);
        }
        return choice.id;
    }

    private _refreshCarouselMeta(): void {
        const choice = this._choices[this._selectedIndex] ?? RANDOM_CHOICE;
        const unlockedPool = Math.max(0, this._choices.length - 1);
        if (choice.isRandom) {
            this._carouselMetaLabel.string = `AUTO RANDOM  •  ${this._unlockedCount}/${this._totalFruits} HEROES UNLOCKED`;
        } else {
            this._carouselMetaLabel.string = `${this._selectedIndex} / ${unlockedPool} READY  •  TAP FRUIT FOR HEROES`;
        }
    }

    private _drawPreviewMedallion(choice: CarouselChoice): void {
        const g = this._previewRingBg;
        g.clear();

        g.fillColor = new Color(24, 42, 68, 34);
        g.circle(0, -4, 60);
        g.fill();

        const fc = choice.fillColor;
        const pastelR = Math.round(fc.r * 0.22 + 255 * 0.78);
        const pastelG = Math.round(fc.g * 0.22 + 255 * 0.78);
        const pastelB = Math.round(fc.b * 0.22 + 255 * 0.78);
        g.fillColor = new Color(pastelR, pastelG, pastelB, 255);
        g.circle(0, 0, 58);
        g.fill();

        g.strokeColor = new Color(fc.r, fc.g, fc.b, 215);
        g.lineWidth = 4;
        g.circle(0, 0, 57);
        g.stroke();

        g.strokeColor = new Color(255, 255, 255, 195);
        g.lineWidth = 2;
        g.circle(0, 0, 53);
        g.stroke();
    }

    public showStart(bestPercent: number): void {
        this._modePctLabel.string = `${bestPercent.toFixed(0)}% BEST`;
        this.refreshLayout();
        this.startRoot.active = true;
        this.endRoot.active = false;
    }

    public hideAll(): void {
        this.startRoot.active = false;
        this.endRoot.active = false;
    }

    public showEndScreen(stats: EndScreenStats): void {
        this.startRoot.active = false;
        this.endRoot.active = true;
        this.refreshLayout();

        const badgeColor = stats.isVictory ? new Color(36, 184, 96, 255) : new Color(238, 66, 102, 255);
        this._endBadgeBg.clear();
        this._endBadgeBg.fillColor = badgeColor;
        UIBuilder.drawSafeRoundedPath(this._endBadgeBg, -87, -14, 174, 28, 13);
        this._endBadgeBg.fill();

        this._endBadgeLabel.string = stats.isVictory ? 'VICTORY!' : 'GAME OVER';
        this._endNewBestNode.active = Boolean(stats.isNewBest);
        this._endTitleLabel.string = stats.isVictory ? 'FRUIT CHAMPION!' : 'JUICE SLICED!';
        this._endReasonLabel.string = stats.modeLabel ? `${stats.modeLabel}  •  ${stats.reason}` : stats.reason;

        this._statAreaLabel.string = `${stats.peakPercent.toFixed(1)}%`;
        this._statKillsLabel.string = `${stats.kills}`;
        this._statTimeLabel.string = this._formatTime(stats.survivedSec);
        this._statBestLabel.string = `${stats.bestPercent.toFixed(1)}%`;

        const coins = stats.coinsEarned ?? 0;
        const gems = stats.gemsEarned ?? 0;
        if (gems > 0) {
            this._rewardStripLabel.string = `+${coins} COINS   •   +${gems} GEMS EARNED!`;
        } else {
            this._rewardStripLabel.string = `+${coins} COINS EARNED!`;
        }
    }

    private _createStatBox(parent: Node, x: number, y: number, title: string, valueColor: Color): Label {
        const box = UIBuilder.createUINode(`Stat_${title}`, parent, 142, 62);
        box.setPosition(x, y, 0);
        UIBuilder.drawRoundedPanel(box, {
            width: 142,
            height: 62,
            radius: 16,
            fillColor: new Color(242, 246, 252, 255),
            strokeColor: new Color(220, 228, 240, 255),
            strokeWidth: 2,
        });

        const tLbl = UIBuilder.createLabel('Title', box, title, 10, new Color(118, 132, 154, 255), {
            bold: true,
            width: 132,
            height: 16,
        });
        tLbl.node.setPosition(0, 15, 0);

        const vLbl = UIBuilder.createLabel('Value', box, '0', 22, valueColor, {
            bold: true,
            width: 132,
            height: 28,
            overflow: Label.Overflow.SHRINK,
        });
        vLbl.node.setPosition(0, -10, 0);
        return vLbl;
    }

    private _formatTime(sec: number): string {
        const total = Math.max(0, Math.floor(sec));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    public destroy(): void {
        if (this._previewSpriteFrame) {
            this._previewSpriteFrame.destroy();
            this._previewSpriteFrame = null;
        }
        if (this.startRoot.isValid) this.startRoot.destroy();
        if (this.endRoot.isValid) this.endRoot.destroy();
    }
}
