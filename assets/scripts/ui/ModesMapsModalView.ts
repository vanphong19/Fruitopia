import { Button, Color, Graphics, Label, Node } from 'cc';
import { ARENA_SHAPES, ArenaShapeId, sampleArenaBoundaryPoints } from '../config/ArenaShapes';
import { GAME_MODES, GameModeId } from '../config/GameModes';
import { PlayerProgressStore } from '../data/PlayerProgressStore';
import { UIBuilder } from './UIBuilder';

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
 * - 5 Game Modes: Classic, Small Map, Fast Speed, Teams (2 Squads), and Fruit Islands
 * - 4 Shaped Islands with crisp procedural silhouette icons & per-island % conquered progress
 */
export class ModesMapsModalView {
    public readonly root: Node;

    private readonly _store: PlayerProgressStore;
    private readonly _callbacks: ModesMapsCallbacks;
    private readonly _modeCards: ModeCardRef[] = [];
    private readonly _islandCards: IslandCardRef[] = [];

    constructor(canvasNode: Node, store: PlayerProgressStore, callbacks: ModesMapsCallbacks) {
        this._store = store;
        this._callbacks = callbacks;

        this.root = UIBuilder.createUINode('ModesMapsModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        // Backdrop veil
        const veil = UIBuilder.createUINode('ModesVeil', this.root, 2400, 2400);
        const vg = veil.addComponent(Graphics);
        vg.fillColor = new Color(12, 26, 52, 165);
        vg.rect(-1200, -1200, 2400, 2400);
        vg.fill();
        veil.addComponent(Button);
        veil.on(Button.EventType.CLICK, callbacks.onClose);

        const cardW = 396;
        const cardH = 548;
        const card = UIBuilder.createUINode('ModesCard', this.root, cardW, cardH);
        UIBuilder.drawRoundedPanel(card, {
            width: cardW,
            height: cardH,
            radius: 28,
            fillColor: new Color(246, 250, 255, 252),
            strokeColor: new Color(42, 146, 252, 255),
            strokeWidth: 5,
            shadowColor: new Color(10, 24, 52, 115),
            shadowOffsetY: -10,
        });
        card.addComponent(Button);

        // Header strip
        const header = UIBuilder.createUINode('ModesHeader', card, cardW - 14, 54);
        header.setPosition(0, cardH * 0.5 - 34, 0);
        UIBuilder.drawRoundedPanel(header, {
            width: cardW - 14,
            height: 54,
            radius: 22,
            fillColor: new Color(36, 138, 248, 255),
        });

        UIBuilder.createLabel('ModesTitle', header, 'MODES & ISLANDS', 21, WHITE, {
            bold: true,
            outlineColor: new Color(18, 62, 136, 230),
            outlineWidth: 2.5,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 250,
        }).node.setPosition(-42, 0, 0);

        const closeBtn = UIBuilder.createPillButton(header, {
            name: 'CloseModesBtn',
            label: 'X',
            width: 36,
            height: 36,
            radius: 18,
            fillColor: new Color(242, 72, 98, 255),
            bottomLipColor: new Color(176, 32, 58, 255),
            fontSize: 16,
            onClick: callbacks.onClose,
        });
        closeBtn.node.setPosition(154, 1, 0);

        // Section 1: 5 Game Modes
        UIBuilder.createLabel('ModesSecLbl', card, 'GAME MODES', 11, MUTED, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 356,
        }).node.setPosition(0, 200, 0);

        const modeLayout: { x: number; y: number; w: number; h: number }[] = [
            { x: -91, y: 152, w: 174, h: 68 },
            { x: 91, y: 152, w: 174, h: 68 },
            { x: -91, y: 76, w: 174, h: 68 },
            { x: 91, y: 76, w: 174, h: 68 },
            { x: 0, y: 2, w: 356, h: 60 },
        ];

        for (let i = 0; i < GAME_MODES.length; i++) {
            const def = GAME_MODES[i];
            const lay = modeLayout[i];
            const accent = new Color();
            accent.fromHEX(def.accentHex);

            const mNode = UIBuilder.createUINode(`ModeCard_${def.id}`, card, lay.w, lay.h);
            mNode.setPosition(lay.x, lay.y, 0);
            const bg = mNode.addComponent(Graphics);

            // Badge pill
            const badgeW = 64;
            const badgeNode = UIBuilder.createUINode('Badge', mNode, badgeW, 18);
            badgeNode.setPosition(-lay.w * 0.5 + 42, lay.h * 0.5 - 16, 0);
            const bG = badgeNode.addComponent(Graphics);
            bG.fillColor = accent;
            bG.roundRect(-badgeW * 0.5, -9, badgeW, 18, 9);
            bG.fill();
            UIBuilder.createLabel('BadgeLbl', badgeNode, def.badge, 9, WHITE, { bold: true, width: badgeW - 6 });

            const nameLbl = UIBuilder.createLabel('Name', mNode, def.shortName, 14, DARK_NAVY, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: lay.w - 22,
            });
            nameLbl.node.setPosition(0, -1, 0);

            const bestLabel = UIBuilder.createLabel('Best', mNode, 'BEST 0.0%', 10, MUTED, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.RIGHT,
                width: 82,
            });
            bestLabel.node.setPosition(lay.w * 0.5 - 50, lay.h * 0.5 - 16, 0);

            const descLbl = UIBuilder.createLabel('Desc', mNode, def.description, 9, MUTED, {
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: lay.w - 20,
                overflow: Label.Overflow.CLAMP,
            });
            descLbl.node.setPosition(0, -19, 0);

            const btn = mNode.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.96;
            btn.duration = 0.07;
            const modeId = def.id;
            mNode.on(Button.EventType.CLICK, () => {
                this._callbacks.onSelectMode(modeId);
                this.refresh();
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

        // Section 2: 4 Shaped Fruit Islands (World Map Pins)
        UIBuilder.createLabel('IslandsSecLbl', card, 'FRUIT ISLANDS  (SELECT MAP TO FILL)', 11, MUTED, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 356,
        }).node.setPosition(0, -44, 0);

        const islandPositions = [
            { x: -91, y: -92 },
            { x: 91, y: -92 },
            { x: -91, y: -164 },
            { x: 91, y: -164 },
        ];

        for (let i = 0; i < ARENA_SHAPES.length; i++) {
            const shape = ARENA_SHAPES[i];
            const pos = islandPositions[i];
            const accent = new Color();
            accent.fromHEX(shape.accentHex);

            const iNode = UIBuilder.createUINode(`IslandCard_${shape.id}`, card, 174, 64);
            iNode.setPosition(pos.x, pos.y, 0);
            const bg = iNode.addComponent(Graphics);

            // Mini vector island silhouette matching the exact arena shape!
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
                width: 112,
                overflow: Label.Overflow.SHRINK,
            }).node.setPosition(22, 12, 0);

            const bestLbl = UIBuilder.createLabel('IslBest', iNode, '0.0% FILLED', 10, accent, {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 112,
            });
            bestLbl.node.setPosition(22, -10, 0);

            const btn = iNode.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.96;
            btn.duration = 0.07;
            const islandId = shape.id;
            iNode.on(Button.EventType.CLICK, () => {
                this._callbacks.onSelectMode('islands', islandId);
                this.refresh();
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
        const playBtn = UIBuilder.createPillButton(card, {
            name: 'ModesPlayBtn',
            label: 'PLAY SELECTED MODE',
            width: 268,
            height: 46,
            radius: 20,
            fillColor: new Color(255, 206, 36, 255),
            bottomLipColor: new Color(208, 138, 8, 255),
            textColor: new Color(46, 36, 12, 255),
            outlineColor: WHITE,
            fontSize: 16,
            onClick: callbacks.onPlayNow,
        });
        playBtn.node.setPosition(0, -234, 0);

        this.root.active = false;
    }

    public open(): void {
        this.root.active = true;
        this.refresh();
    }

    public close(): void {
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public refresh(): void {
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
            c.bg.roundRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h, 16);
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
            ic.bg.roundRect(-87, -32, 174, 64, 16);
            ic.bg.fill();
            ic.bg.stroke();
        }
    }

    public destroy(): void {
        if (this.root.isValid) this.root.destroy();
    }
}
