import { Color, Graphics, Label, Node } from 'cc';
import { getFruitThemeById, PLAYABLE_FRUIT_IDS } from '../config/FruitCatalog';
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

/**
 * Fruit-themed Start Menu and Game Over / Victory screens.
 * Crisp translucent cards floating over the live 3D bot arena.
 */
export class MenuScreensView {
    public readonly startRoot: Node;
    public readonly endRoot: Node;
    public readonly playButtonNode: Node;
    public readonly restartButtonNode: Node;

    private readonly _startBestLabel: Label;
    private readonly _fruitBtnGraphics: Map<string, { node: Node; g: Graphics }> = new Map();

    private readonly _endBadgeBg: Graphics;
    private readonly _endBadgeLabel: Label;
    private readonly _endTitleLabel: Label;
    private readonly _endReasonLabel: Label;
    private readonly _statAreaLabel: Label;
    private readonly _statKillsLabel: Label;
    private readonly _statTimeLabel: Label;
    private readonly _statBestLabel: Label;

    constructor(canvasNode: Node, initialFruitId: string, bestPercent: number, callbacks: MenuCallbacks) {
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

        const cardW = 340;
        const cardH = 382;
        const startCard = UIBuilder.createUINode('StartCard', this.startRoot, cardW, cardH);
        UIBuilder.drawRoundedPanel(startCard, {
            width: cardW,
            height: cardH,
            radius: 30,
            fillColor: new Color(255, 252, 244, 242),
            strokeColor: new Color(255, 255, 255, 255),
            strokeWidth: 4,
            shadowColor: new Color(20, 42, 68, 70),
            shadowOffsetY: -10,
        });

        // Playful Fruit.io badge pill
        const tagNode = UIBuilder.createUINode('TagPill', startCard, 194, 26);
        tagNode.setPosition(0, 152, 0);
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

        // Bold FRUIT.IO title
        const titleLbl = UIBuilder.createLabel('GameTitle', startCard, 'FRUIT.IO', 52, new Color(255, 68, 108, 255), {
            bold: true,
            outlineColor: new Color(255, 198, 42, 255),
            outlineWidth: 4,
            width: 310,
            height: 64,
        });
        titleLbl.node.setPosition(0, 104, 0);

        const subLbl = UIBuilder.createLabel(
            'Subtitle',
            startCard,
            'Expand your turf & slice rival fruit trails!',
            13,
            new Color(92, 106, 128, 255),
            { width: 300 }
        );
        subLbl.node.setPosition(0, 62, 0);

        // Character Selector header
        const pickLbl = UIBuilder.createLabel(
            'PickLabel',
            startCard,
            'CHOOSE YOUR FRUIT',
            12,
            new Color(122, 134, 156, 255),
            { bold: true, width: 220 }
        );
        pickLbl.node.setPosition(0, 26, 0);

        // Two fruit character buttons (Strawberry & Orange)
        PLAYABLE_FRUIT_IDS.forEach((fid, idx) => {
            const theme = getFruitThemeById(fid);
            const btnX = idx === 0 ? -74 : 74;
            const btnObj = UIBuilder.createPillButton(startCard, {
                name: `FruitChoice_${fid}`,
                label: theme.displayName.toUpperCase(),
                width: 132,
                height: 44,
                radius: 16,
                fillColor: new Color(theme.territoryColor.r, theme.territoryColor.g, theme.territoryColor.b, 255),
                bottomLipColor: new Color(theme.bevelColor.r, theme.bevelColor.g, theme.bevelColor.b, 255),
                fontSize: 15,
                onClick: () => {
                    this.highlightSelectedFruit(fid);
                    callbacks.onSelectFruit(fid);
                },
            });
            btnObj.node.setPosition(btnX, -14, 0);
            this._fruitBtnGraphics.set(fid, { node: btnObj.node, g: btnObj.graphics });
        });
        this.highlightSelectedFruit(initialFruitId);

        // Chunky PLAY Button
        const playBtn = UIBuilder.createPillButton(startCard, {
            name: 'PlayButton',
            label: 'PLAY NOW',
            width: 264,
            height: 58,
            radius: 22,
            fillColor: new Color(56, 198, 92, 255),
            bottomLipColor: new Color(28, 138, 56, 255),
            fontSize: 24,
            onClick: callbacks.onPlay,
        });
        playBtn.node.setPosition(0, -88, 0);
        this.playButtonNode = playBtn.node;

        // Best score & controls footer bar
        const footerNode = UIBuilder.createUINode('FooterStrip', startCard, 286, 36);
        footerNode.setPosition(0, -150, 0);
        UIBuilder.drawRoundedPanel(footerNode, {
            width: 286,
            height: 36,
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

    public highlightSelectedFruit(selectedId: string): void {
        PLAYABLE_FRUIT_IDS.forEach((fid) => {
            const entry = this._fruitBtnGraphics.get(fid);
            if (!entry) return;
            const theme = getFruitThemeById(fid);
            const selected = fid === selectedId;
            UIBuilder.drawRoundedPanel(entry.node, {
                width: 132,
                height: 44,
                radius: 16,
                fillColor: new Color(theme.territoryColor.r, theme.territoryColor.g, theme.territoryColor.b, 255),
                strokeColor: selected ? new Color(30, 46, 72, 255) : new Color(255, 255, 255, 170),
                strokeWidth: selected ? 4.5 : 2,
                shadowColor: new Color(theme.bevelColor.r, theme.bevelColor.g, theme.bevelColor.b, 255),
                shadowOffsetY: -6,
            });
            entry.node.setScale(selected ? 1.06 : 0.96, selected ? 1.06 : 0.96, 1);
        });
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
        if (this.startRoot.isValid) this.startRoot.destroy();
        if (this.endRoot.isValid) this.endRoot.destroy();
    }
}
