import { Color, Graphics, Label, Node, RenderTexture, Sprite, SpriteFrame } from 'cc';
import { FRUIT_THEMES, FruitTheme, RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { UIBuilder } from './UIBuilder';

export interface EndScreenStats {
    isVictory: boolean;
    reason: string;
    peakPercent: number;
    kills: number;
    survivedSec: number;
    bestPercent: number;
}

export interface MenuCallbacks {
    onSelectFruit: (fruitId: string) => void;
    onPlay: () => void;
    onRestart: () => void;
    onBackToMenu: () => void;
}

interface CarouselChoice {
    readonly id: string;
    readonly label: string;
    readonly fillColor: Color;
    readonly bevelColor: Color;
    readonly isRandom: boolean;
}

const RANDOM_CHOICE: CarouselChoice = {
    id: RANDOM_FRUIT_ID,
    label: 'RANDOM',
    fillColor: new Color(108, 92, 231, 255),
    bevelColor: new Color(70, 54, 178, 255),
    isRandom: true,
};

/**
 * Fruit-themed Start Menu (scalable Carousel + Random selector) and Game Over / Victory screens.
 * Crisp translucent cards floating over the live 3D bot arena.
 */
export class MenuScreensView {
    public readonly startRoot: Node;
    public readonly endRoot: Node;
    public readonly playButtonNode: Node;
    public readonly restartButtonNode: Node;
    public readonly prevFruitButtonNode: Node;
    public readonly nextFruitButtonNode: Node;

    private readonly _callbacks: MenuCallbacks;
    private readonly _startBestLabel: Label;
    private readonly _previewRingBg: Graphics;
    private readonly _previewSprite: Sprite;
    private readonly _carouselPillNode: Node;
    private readonly _carouselPillLabel: Label;
    private readonly _carouselMetaLabel: Label;
    private _previewSpriteFrame: SpriteFrame | null = null;

    private _choices: CarouselChoice[] = [RANDOM_CHOICE];
    private _selectedIndex: number = 0;

    private readonly _endBadgeBg: Graphics;
    private readonly _endBadgeLabel: Label;
    private readonly _endTitleLabel: Label;
    private readonly _endReasonLabel: Label;
    private readonly _statAreaLabel: Label;
    private readonly _statKillsLabel: Label;
    private readonly _statTimeLabel: Label;
    private readonly _statBestLabel: Label;

    constructor(canvasNode: Node, initialFruitId: string, bestPercent: number, callbacks: MenuCallbacks) {
        this._callbacks = callbacks;

        // ============================================================
        // 1. START SCREEN
        // ============================================================
        this.startRoot = UIBuilder.createUINode('StartScreenRoot', canvasNode);
        UIBuilder.stretchFull(this.startRoot);

        // Soft tinted veil
        const startVeil = UIBuilder.createUINode('StartVeil', this.startRoot, 2400, 2400);
        const svG = startVeil.addComponent(Graphics);
        svG.fillColor = new Color(16, 36, 56, 78);
        svG.rect(-1200, -1200, 2400, 2400);
        svG.fill();

        const cardW = 344;
        const cardH = 480;
        const startCard = UIBuilder.createUINode('StartCard', this.startRoot, cardW, cardH);
        UIBuilder.drawRoundedPanel(startCard, {
            width: cardW,
            height: cardH,
            radius: 30,
            fillColor: new Color(255, 252, 244, 244),
            strokeColor: new Color(255, 255, 255, 255),
            strokeWidth: 4,
            shadowColor: new Color(20, 42, 68, 70),
            shadowOffsetY: -10,
        });

        // Playful Fruit.io badge pill
        const tagNode = UIBuilder.createUINode('TagPill', startCard, 194, 26);
        tagNode.setPosition(0, 206, 0);
        UIBuilder.drawRoundedPanel(tagNode, {
            width: 194,
            height: 26,
            radius: 13,
            fillColor: new Color(255, 232, 168, 255),
        });
        UIBuilder.createLabel('TagLbl', tagNode, 'JUICY TERRITORY ARENA', 11, new Color(178, 92, 0, 255), {
            bold: true,
            width: 184,
        });

        // Bold FRUITOPIA title
        const titleLbl = UIBuilder.createLabel('GameTitle', startCard, 'FRUITOPIA', 42, new Color(255, 68, 108, 255), {
            bold: true,
            outlineColor: new Color(255, 198, 42, 255),
            outlineWidth: 4,
            width: 320,
            height: 58,
        });
        titleLbl.node.setPosition(0, 164, 0);

        const subLbl = UIBuilder.createLabel(
            'Subtitle',
            startCard,
            'Expand your turf & slice rival fruit trails!',
            13,
            new Color(92, 106, 128, 255),
            { width: 300 }
        );
        subLbl.node.setPosition(0, 126, 0);

        // Live 3D Fruit Preview Showcase Medallion
        const previewFrame = UIBuilder.createUINode('FruitPreviewMedallion', startCard, 124, 124);
        previewFrame.setPosition(0, 52, 0);
        this._previewRingBg = previewFrame.addComponent(Graphics);

        const previewSpriteNode = UIBuilder.createUINode('FruitPreviewSprite', previewFrame, 118, 118);
        const previewSprite = previewSpriteNode.addComponent(Sprite);
        previewSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this._previewSprite = previewSprite;

        // Scalable Carousel Row: [ < ]  [ FRUIT / RANDOM ]  [ > ]
        const prevBtn = UIBuilder.createPillButton(startCard, {
            name: 'FruitPrevButton',
            label: '<',
            width: 46,
            height: 46,
            radius: 15,
            fillColor: new Color(78, 98, 132, 255),
            bottomLipColor: new Color(46, 62, 92, 255),
            fontSize: 22,
            onClick: () => {
                this.cycleFruit(-1);
            },
        });
        prevBtn.node.setPosition(-114, -42, 0);
        this.prevFruitButtonNode = prevBtn.node;

        const centerPill = UIBuilder.createPillButton(startCard, {
            name: 'FruitChoicePill',
            label: 'RANDOM',
            width: 166,
            height: 46,
            radius: 16,
            fillColor: RANDOM_CHOICE.fillColor,
            bottomLipColor: RANDOM_CHOICE.bevelColor,
            fontSize: 16,
            onClick: () => {
                // Quick-toggle back to RANDOM, or step into the first fruit when already on RANDOM
                if (this._selectedIndex === 0 && this._choices.length > 1) {
                    this.cycleFruit(1);
                } else {
                    this._selectByIndex(0, true);
                }
            },
        });
        centerPill.node.setPosition(0, -42, 0);
        centerPill.label.overflow = Label.Overflow.SHRINK;
        this._carouselPillNode = centerPill.node;
        this._carouselPillLabel = centerPill.label;

        const nextBtn = UIBuilder.createPillButton(startCard, {
            name: 'FruitNextButton',
            label: '>',
            width: 46,
            height: 46,
            radius: 15,
            fillColor: new Color(78, 98, 132, 255),
            bottomLipColor: new Color(46, 62, 92, 255),
            fontSize: 22,
            onClick: () => {
                this.cycleFruit(1);
            },
        });
        nextBtn.node.setPosition(114, -42, 0);
        this.nextFruitButtonNode = nextBtn.node;

        this._carouselMetaLabel = UIBuilder.createLabel(
            'CarouselMeta',
            startCard,
            'AUTO RANDOM  •  10 FRUITS',
            11,
            new Color(108, 122, 146, 255),
            { bold: true, width: 280 }
        );
        this._carouselMetaLabel.node.setPosition(0, -82, 0);

        this.setAvailableFruits(FRUIT_THEMES, initialFruitId);

        // Chunky PLAY Button
        const playBtn = UIBuilder.createPillButton(startCard, {
            name: 'PlayButton',
            label: 'PLAY NOW',
            width: 264,
            height: 54,
            radius: 22,
            fillColor: new Color(56, 198, 92, 255),
            bottomLipColor: new Color(28, 138, 56, 255),
            fontSize: 24,
            onClick: callbacks.onPlay,
        });
        playBtn.node.setPosition(0, -130, 0);
        this.playButtonNode = playBtn.node;

        // Best score & controls footer bar
        const footerNode = UIBuilder.createUINode('FooterStrip', startCard, 286, 34);
        footerNode.setPosition(0, -192, 0);
        UIBuilder.drawRoundedPanel(footerNode, {
            width: 286,
            height: 34,
            radius: 14,
            fillColor: new Color(238, 243, 250, 255),
        });
        this._startBestLabel = UIBuilder.createLabel(
            'BestScoreLabel',
            footerNode,
            `BEST: ${bestPercent.toFixed(1)}%   |   WASD / DRAG`,
            12,
            new Color(72, 88, 114, 255),
            { bold: true, width: 274 }
        );

        // ============================================================
        // 2. GAME OVER / VICTORY SCREEN
        // ============================================================
        this.endRoot = UIBuilder.createUINode('GameOverScreenRoot', canvasNode);
        UIBuilder.stretchFull(this.endRoot);

        const endVeil = UIBuilder.createUINode('EndVeil', this.endRoot, 2400, 2400);
        const evG = endVeil.addComponent(Graphics);
        evG.fillColor = new Color(14, 24, 42, 145);
        evG.rect(-1200, -1200, 2400, 2400);
        evG.fill();

        const endW = 344;
        const endH = 396;
        const endCard = UIBuilder.createUINode('EndCard', this.endRoot, endW, endH);
        UIBuilder.drawRoundedPanel(endCard, {
            width: endW,
            height: endH,
            radius: 30,
            fillColor: new Color(255, 252, 244, 248),
            strokeColor: new Color(255, 255, 255, 255),
            strokeWidth: 4,
            shadowColor: new Color(10, 20, 38, 100),
            shadowOffsetY: -10,
        });

        const badgeNode = UIBuilder.createUINode('EndBadge', endCard, 170, 28);
        badgeNode.setPosition(0, 158, 0);
        this._endBadgeBg = badgeNode.addComponent(Graphics);
        this._endBadgeLabel = UIBuilder.createLabel('EndBadgeLbl', badgeNode, 'GAME OVER', 12, new Color(255, 255, 255, 255), {
            bold: true,
            width: 160,
        });

        this._endTitleLabel = UIBuilder.createLabel('EndTitle', endCard, 'SLICED!', 34, new Color(34, 48, 72, 255), {
            bold: true,
            width: 310,
            height: 44,
        });
        this._endTitleLabel.node.setPosition(0, 118, 0);

        this._endReasonLabel = UIBuilder.createLabel('EndReason', endCard, '', 13, new Color(96, 112, 136, 255), {
            width: 304,
            height: 24,
        });
        this._endReasonLabel.node.setPosition(0, 82, 0);

        // 2x2 Stats Grid
        this._statAreaLabel = this._createStatBox(endCard, -74, 24, 'PEAK TERRITORY', new Color(40, 168, 92, 255));
        this._statKillsLabel = this._createStatBox(endCard, 74, 24, 'FRUITS SLICED', new Color(238, 66, 102, 255));
        this._statTimeLabel = this._createStatBox(endCard, -74, -52, 'TIME SURVIVED', new Color(76, 116, 236, 255));
        this._statBestLabel = this._createStatBox(endCard, 74, -52, 'BEST RECORD', new Color(234, 152, 12, 255));

        // Action Buttons (Menu + Play Again)
        const menuBtn = UIBuilder.createPillButton(endCard, {
            name: 'MenuButton',
            label: 'MENU',
            width: 96,
            height: 52,
            radius: 18,
            fillColor: new Color(216, 224, 236, 255),
            bottomLipColor: new Color(164, 176, 196, 255),
            textColor: new Color(36, 50, 72, 255),
            outlineColor: null,
            fontSize: 16,
            onClick: callbacks.onBackToMenu,
        });
        menuBtn.node.setPosition(-96, -138, 0);

        const restartBtn = UIBuilder.createPillButton(endCard, {
            name: 'RestartButton',
            label: 'PLAY AGAIN',
            width: 184,
            height: 52,
            radius: 18,
            fillColor: new Color(255, 118, 44, 255),
            bottomLipColor: new Color(198, 76, 14, 255),
            fontSize: 20,
            onClick: callbacks.onRestart,
        });
        restartBtn.node.setPosition(56, -138, 0);
        this.restartButtonNode = restartBtn.node;

        this.endRoot.active = false;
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
        const totalFruits = Math.max(0, this._choices.length - 1);

        UIBuilder.drawRoundedPanel(this._carouselPillNode, {
            width: 166,
            height: 46,
            radius: 16,
            fillColor: choice.fillColor,
            strokeColor: new Color(255, 255, 255, 230),
            strokeWidth: 3,
            shadowColor: choice.bevelColor,
            shadowOffsetY: -6,
        });
        this._carouselPillLabel.string = choice.label;
        this._drawPreviewMedallion(choice);

        if (choice.isRandom) {
            this._carouselMetaLabel.string = `AUTO RANDOM  •  ${totalFruits} FRUITS`;
        } else {
            this._carouselMetaLabel.string = `${clamped} / ${totalFruits}  •  TAP NAME FOR RANDOM`;
        }

        if (notify) {
            this._callbacks.onSelectFruit(choice.id);
        }
        return choice.id;
    }

    private _drawPreviewMedallion(choice: CarouselChoice): void {
        const g = this._previewRingBg;
        g.clear();

        // Soft drop shadow
        g.fillColor = new Color(24, 42, 68, 34);
        g.circle(0, -4, 60);
        g.fill();

        // Soft pastel disc tinted gently by the selected fruit so its 3D silhouette pops cleanly
        const fc = choice.fillColor;
        const pastelR = Math.round(fc.r * 0.22 + 255 * 0.78);
        const pastelG = Math.round(fc.g * 0.22 + 255 * 0.78);
        const pastelB = Math.round(fc.b * 0.22 + 255 * 0.78);
        g.fillColor = new Color(pastelR, pastelG, pastelB, 255);
        g.circle(0, 0, 58);
        g.fill();

        // Crisp accent outer ring matching the selected fruit pill
        g.strokeColor = new Color(fc.r, fc.g, fc.b, 210);
        g.lineWidth = 4;
        g.circle(0, 0, 57);
        g.stroke();

        // Subtle inner glossy highlight ring
        g.strokeColor = new Color(255, 255, 255, 195);
        g.lineWidth = 2;
        g.circle(0, 0, 53);
        g.stroke();
    }

    public showStart(bestPercent: number): void {
        this._startBestLabel.string = `BEST: ${bestPercent.toFixed(1)}%   |   WASD / DRAG`;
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

        const badgeColor = stats.isVictory
            ? new Color(36, 184, 96, 255)
            : new Color(238, 66, 102, 255);
        this._endBadgeBg.clear();
        this._endBadgeBg.fillColor = badgeColor;
        this._endBadgeBg.roundRect(-85, -14, 170, 28, 14);
        this._endBadgeBg.fill();

        this._endBadgeLabel.string = stats.isVictory ? 'VICTORY!' : 'GAME OVER';
        this._endTitleLabel.string = stats.isVictory ? 'FRUIT CHAMPION!' : 'JUICE SLICED!';
        this._endReasonLabel.string = stats.reason;

        this._statAreaLabel.string = `${stats.peakPercent.toFixed(1)}%`;
        this._statKillsLabel.string = `${stats.kills}`;
        this._statTimeLabel.string = this._formatTime(stats.survivedSec);
        this._statBestLabel.string = `${stats.bestPercent.toFixed(1)}%`;
    }

    private _createStatBox(parent: Node, x: number, y: number, title: string, valueColor: Color): Label {
        const box = UIBuilder.createUINode(`Stat_${title}`, parent, 138, 64);
        box.setPosition(x, y, 0);
        UIBuilder.drawRoundedPanel(box, {
            width: 138,
            height: 64,
            radius: 16,
            fillColor: new Color(242, 246, 252, 255),
            strokeColor: new Color(220, 228, 240, 255),
            strokeWidth: 2,
        });

        const tLbl = UIBuilder.createLabel('Title', box, title, 10, new Color(118, 132, 154, 255), {
            bold: true,
            width: 128,
        });
        tLbl.node.setPosition(0, 16, 0);

        const vLbl = UIBuilder.createLabel('Value', box, '0', 22, valueColor, {
            bold: true,
            width: 128,
        });
        vLbl.node.setPosition(0, -10, 0);
        return vLbl;
    }

    private _formatTime(sec: number): string {
        const total = Math.max(0, Math.floor(sec));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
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
