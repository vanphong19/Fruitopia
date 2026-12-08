import { Button, Color, Graphics, Label, Node, UITransform } from 'cc';
import { ARENA_SHAPES, ArenaShapeId, sampleArenaBoundaryPoints } from '../config/ArenaShapes';
import { GAME_MODES, GameModeId } from '../config/GameModes';
import { PlayerProgressStore } from '../data/PlayerProgressStore';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export interface ModesMapsCallbacks {
    onSelectMode: (modeId: GameModeId, islandId?: ArenaShapeId) => void;
    onPlayNow: () => void;
    onClose: () => void;
}

interface ModeCardRef {
    id: GameModeId;
    node: Node;
    bg: Graphics;
    bestLabel: Label;
    accentColor: Color;
    w: number;
    h: number;
}

interface IslandCardRef {
    id: ArenaShapeId;
    node: Node;
    bg: Graphics;
    bestLabel: Label;
    accentColor: Color;
}

const WHITE = new Color(255, 255, 255, 255);
const DARK_NAVY = new Color(26, 44, 82, 255);
const MUTED = new Color(96, 114, 144, 255);

/**
 * Paper.io 2-inspired Modes & Shaped Fruit Islands Selector Modal:
 * - 5 Game Modes + 4 Shaped Islands with silhouette icons & % conquered
 * - Stays open while switching modes/islands; full BlockInputEvents scrim & ResponsiveLayout scaling
 */
export class ModesMapsModalView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _card: Node;
    private readonly _store: PlayerProgressStore;
    private readonly _callbacks: ModesMapsCallbacks;
    private readonly _modeCards: ModeCardRef[] = [];
    private readonly _islandCards: IslandCardRef[] = [];
    private readonly _playBtnLabel: Label;
    private _startBiggerArmed: boolean = false;

    private static readonly CARD_W = 396;
    private static readonly CARD_H = 556;

    constructor(canvasNode: Node, store: PlayerProgressStore, callbacks: ModesMapsCallbacks) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._store = store;
        this._callbacks = callbacks;

        this.root = UIBuilder.createUINode('ModesMapsModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        UIBuilder.attachModalBlocker(this.root, new Color(12, 26, 52, 174), callbacks.onClose);

        const cardW = ModesMapsModalView.CARD_W;
        const cardH = ModesMapsModalView.CARD_H;
        this._card = UIBuilder.createUINode('ModesCard', this.root, cardW, cardH);
        UIBuilder.drawRoundedPanel(this._card, {
            width: cardW,
            height: cardH,
            radius: 28,
            fillColor: new Color(246, 250, 255, 252),
            strokeColor: new Color(42, 146, 252, 255),
            strokeWidth: 5,
            shadowColor: new Color(10, 24, 52, 115),
            shadowOffsetY: -10,
        });
        this._card.addComponent(Button);

        // Header strip
        const header = UIBuilder.createUINode('ModesHeader', this._card, cardW - 14, 54);
        header.setPosition(0, cardH * 0.5 - 34, 0);
        UIBuilder.drawRoundedPanel(header, {
            width: cardW - 14,
            height: 54,
            radius: 22,
            fillColor: new Color(36, 138, 248, 255),
        });

        UIBuilder.createLabel('ModesTitle', header, 'MODES & ISLANDS', 20, WHITE, {
            bold: true,
            outlineColor: new Color(18, 62, 136, 230),
            outlineWidth: 2.5,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 248,
            height: 28,
        }).node.setPosition(-46, 0, 0);

        // Crisp circular vector close button (44x44 touch target)
        const closeBtn = UIBuilder.createUINode('CloseModesBtn', header, 44, 44);
        closeBtn.setPosition(156, 0, 0);
        UIBuilder.drawRoundedPanel(closeBtn, {
            width: 38,
            height: 38,
            radius: 19,
            fillColor: new Color(242, 72, 98, 255),
            strokeColor: WHITE,
            strokeWidth: 2.5,
            shadowColor: new Color(176, 32, 58, 255),
            shadowOffsetY: -3,
        });
        UIIcons.drawCloseX(UIBuilder.createUINode('CloseX', closeBtn, 22, 22).addComponent(Graphics), 0, 0, 8.5);
        const closeComp = closeBtn.addComponent(Button);
        closeComp.transition = Button.Transition.SCALE;
        closeComp.zoomScale = 0.92;
        closeBtn.on(Button.EventType.CLICK, callbacks.onClose);

        // Section 1: 5 Game Modes
        UIBuilder.createLabel('ModesSecLbl', this._card, 'GAME MODES', 11, MUTED, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 356,
            height: 18,
        }).node.setPosition(0, 204, 0);

        const modeLayout: { x: number; y: number; w: number; h: number }[] = [
            { x: -91, y: 154, w: 174, h: 72 },
            { x: 91, y: 154, w: 174, h: 72 },
            { x: -91, y: 76, w: 174, h: 72 },
            { x: 91, y: 76, w: 174, h: 72 },
            { x: 0, y: -1, w: 356, h: 64 },
        ];

        for (let i = 0; i < GAME_MODES.length; i++) {
            const def = GAME_MODES[i];
            const lay = modeLayout[i];
            const accent = new Color();
            accent.fromHEX(def.id === 'fast' ? '#D97706' : def.accentHex);

            const mNode = UIBuilder.createUINode(`ModeCard_${def.id}`, this._card, lay.w, lay.h);
            mNode.setPosition(lay.x, lay.y, 0);
            const bg = mNode.addComponent(Graphics);

            const badgeW = 64;
            const badgeNode = UIBuilder.createUINode('Badge', mNode, badgeW, 18);
            badgeNode.setPosition(-lay.w * 0.5 + 42, lay.h * 0.5 - 16, 0);
            const bG = badgeNode.addComponent(Graphics);
            bG.fillColor = accent;
            UIBuilder.drawSafeRoundedPath(bG, -badgeW * 0.5, -9, badgeW, 18, 7.5);
            bG.fill();
            UIBuilder.createLabel('BadgeLbl', badgeNode, def.badge, 9, WHITE, { bold: true, width: badgeW - 6, height: 15 });

            const nameLbl = UIBuilder.createLabel('Name', mNode, def.shortName, 14, DARK_NAVY, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: lay.w - 22,
                height: 20,
            });
            nameLbl.node.setPosition(0, 0, 0);

            const bestLabel = UIBuilder.createLabel('Best', mNode, 'BEST 0%', 10, MUTED, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.RIGHT,
                width: 82,
                height: 16,
            });
            bestLabel.node.setPosition(lay.w * 0.5 - 50, lay.h * 0.5 - 16, 0);

            // Height 26 + lineHeight 13 guarantees descenders (g, y, p) are never clipped
            const descLbl = UIBuilder.createLabel('Desc', mNode, def.description, 10, MUTED, {
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: lay.w - 22,
                height: 26,
                lineHeight: 13,
                overflow: Label.Overflow.SHRINK,
            });
            descLbl.node.setPosition(0, -20, 0);

            const btn = mNode.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.96;
            btn.duration = 0.07;
            const modeId = def.id;
            mNode.on(Button.EventType.CLICK, () => {
                this._callbacks.onSelectMode(modeId);
                this.refresh(this._startBiggerArmed);
            });

            this._modeCards.push({
                id: def.id,
                node: mNode,
                bg,
                bestLabel,
                accentColor: accent,
                w: lay.w,
                h: lay.h,
            });
        }

        // Section 2: 4 Shaped Fruit Islands
        UIBuilder.createLabel('IslandsSecLbl', this._card, 'FRUIT ISLANDS  (SELECT MAP TO FILL)', 11, MUTED, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 356,
            height: 18,
        }).node.setPosition(0, -48, 0);

        const islandPositions = [
            { x: -91, y: -96 },
            { x: 91, y: -96 },
            { x: -91, y: -168 },
            { x: 91, y: -168 },
        ];

        for (let i = 0; i < ARENA_SHAPES.length; i++) {
            const shape = ARENA_SHAPES[i];
            const pos = islandPositions[i];
            const accent = new Color();
            accent.fromHEX(shape.accentHex);

            const iNode = UIBuilder.createUINode(`IslandCard_${shape.id}`, this._card, 174, 64);
            iNode.setPosition(pos.x, pos.y, 0);
            const bg = iNode.addComponent(Graphics);

            const iconNode = UIBuilder.createUINode('Silhouette', iNode, 42, 42);
            iconNode.setPosition(-58, 0, 0);
            const ig = iconNode.addComponent(Graphics);
            const pts = sampleArenaBoundaryPoints(shape.id, 17, 28);
            if (pts.length >= 3) {
                ig.fillColor = accent;
                ig.strokeColor = new Color(24, 58, 122, 230);
                ig.lineWidth = 2;
                ig.moveTo(pts[0].x, -pts[0].z);
                for (let k = 1; k < pts.length; k++) {
                    ig.lineTo(pts[k].x, -pts[k].z);
                }
                ig.close();
                ig.fill();
                ig.stroke();
            }

            UIBuilder.createLabel('IslName', iNode, shape.name, 11, DARK_NAVY, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 110,
                height: 20,
                overflow: Label.Overflow.SHRINK,
            }).node.setPosition(22, 12, 0);

            const bestLbl = UIBuilder.createLabel('IslBest', iNode, '0% FILLED', 10, accent, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 110,
                height: 18,
            });
            bestLbl.node.setPosition(22, -10, 0);

            const btn = iNode.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.96;
            btn.duration = 0.07;
            const islandId = shape.id;
            iNode.on(Button.EventType.CLICK, () => {
                this._callbacks.onSelectMode('islands', islandId);
                this.refresh(this._startBiggerArmed);
            });

            this._islandCards.push({
                id: shape.id,
                node: iNode,
                bg,
                bestLabel: bestLbl,
                accentColor: accent,
            });
        }

        // Bottom Quick-Play CTA
        const playBtn = UIBuilder.createPillButton(this._card, {
            name: 'ModesPlayBtn',
            label: 'PLAY SELECTED MODE',
            width: 280,
            height: 46,
            radius: 20,
            fillColor: new Color(255, 206, 36, 255),
            bottomLipColor: new Color(208, 138, 8, 255),
            textColor: new Color(46, 36, 12, 255),
            outlineColor: WHITE,
            fontSize: 16,
            onClick: callbacks.onPlayNow,
        });
        playBtn.node.setPosition(0, -238, 0);
        this._playBtnLabel = playBtn.label;

        this.refreshLayout();
        this.root.active = false;
    }

    public open(startBiggerArmed: boolean = false): void {
        this._startBiggerArmed = startBiggerArmed;
        this.refreshLayout();
        this.root.active = true;
        this.refresh(startBiggerArmed);
    }

    public close(): void {
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public refreshLayout(): void {
        const m = ResponsiveLayout.getMetrics(this._canvasTransform);
        const s = ResponsiveLayout.getModalScale(m, ModesMapsModalView.CARD_W, ModesMapsModalView.CARD_H);
        this._card.setScale(s, s, 1);
    }

    public refresh(startBiggerArmed?: boolean): void {
        if (startBiggerArmed !== undefined) {
            this._startBiggerArmed = startBiggerArmed;
        }
        this._playBtnLabel.string = this._startBiggerArmed ? 'PLAY SELECTED MODE (x2)' : 'PLAY SELECTED MODE';

        const activeMode = this._store.selectedModeId;
        const activeIsland = this._store.selectedIslandId;

        for (let i = 0; i < this._modeCards.length; i++) {
            const c = this._modeCards[i];
            const selected = c.id === activeMode;
            const best = this._store.getBestPercent(c.id, activeIsland);
            c.bestLabel.string = `BEST ${best.toFixed(0)}%`;

            c.bg.clear();
            c.bg.fillColor = selected ? new Color(224, 242, 255, 255) : WHITE;
            c.bg.strokeColor = selected ? c.accentColor : new Color(204, 216, 234, 255);
            c.bg.lineWidth = selected ? 3.5 : 2;
            UIBuilder.drawSafeRoundedPath(c.bg, -c.w * 0.5, -c.h * 0.5, c.w, c.h, 16);
            c.bg.fill();
            c.bg.stroke();
        }

        for (let i = 0; i < this._islandCards.length; i++) {
            const ic = this._islandCards[i];
            const selected = activeMode === 'islands' && activeIsland === ic.id;
            const best = this._store.getBestPercent('islands', ic.id);
            ic.bestLabel.string = `${best.toFixed(0)}% FILLED`;

            ic.bg.clear();
            ic.bg.fillColor = selected ? new Color(226, 248, 234, 255) : WHITE;
            ic.bg.strokeColor = selected ? new Color(34, 197, 94, 255) : new Color(204, 216, 234, 255);
            ic.bg.lineWidth = selected ? 3.5 : 2;
            UIBuilder.drawSafeRoundedPath(ic.bg, -87, -32, 174, 64, 16);
            ic.bg.fill();
            ic.bg.stroke();
        }
    }

    public destroy(): void {
        if (this.root.isValid) this.root.destroy();
    }
}
