import { Color, Graphics, Label, Node, UITransform } from 'cc';
import { REVIVE_GEM_COST } from '../data/PlayerProgressStore';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export interface ReviveOfferInfo {
    territoryPercent: number;
    kills: number;
    gems: number;
    gemCost?: number;
}

export interface ReviveModalCallbacks {
    onConfirmRevive: () => void;
    onDecline: () => void;
}

/**
 * Atomic 1x-per-match Second Chance Revive modal for Fruitopia 2.0.
 * Built-in anti-double-click lock so Gems can never be deducted twice.
 */
export class ReviveModalView {
    public readonly root: Node;
    private readonly _canvasTransform: UITransform;
    private readonly _card: Node;
    private readonly _statsLabel: Label;
    private readonly _gemBalanceLabel: Label;
    private readonly _reviveBtnNode: Node;
    private readonly _reviveBtnLabel: Label;
    private readonly _reviveBtnGemIcon: Graphics;

    private _actionLocked: boolean = false;
    private _canAfford: boolean = false;

    private static readonly CARD_W = 356;
    private static readonly CARD_H = 382;

    constructor(canvasNode: Node, callbacks: ReviveModalCallbacks) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;

        this.root = UIBuilder.createUINode('ReviveModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        UIBuilder.attachModalBlocker(this.root, new Color(8, 16, 34, 198));

        this._card = UIBuilder.createUINode('ReviveCard', this.root, ReviveModalView.CARD_W, ReviveModalView.CARD_H);
        UIBuilder.drawRoundedPanel(this._card, {
            width: ReviveModalView.CARD_W,
            height: ReviveModalView.CARD_H,
            radius: 26,
            fillColor: new Color(22, 38, 76, 250),
            strokeColor: new Color(96, 214, 255, 240),
            strokeWidth: 4,
            shadowColor: new Color(8, 16, 36, 175),
            shadowOffsetY: -8,
        });

        // Shield + Gem hero emblem
        const emblem = UIBuilder.createUINode('ReviveEmblem', this._card, 64, 64);
        emblem.setPosition(0, 152, 0);
        UIBuilder.drawRoundedPanel(emblem, {
            width: 64,
            height: 64,
            radius: 32,
            fillColor: new Color(34, 174, 246, 255),
            strokeColor: new Color(255, 255, 255, 240),
            strokeWidth: 3.5,
            shadowColor: new Color(16, 102, 178, 255),
            shadowOffsetY: -4,
        });
        const emblemG = UIBuilder.createUINode('EmblemIcon', emblem, 40, 40).addComponent(Graphics);
        UIIcons.drawOrbSymbol(emblemG, 0, 0, 17, 'shield');

        const title = UIBuilder.createLabel('Title', this._card, 'SECOND CHANCE!', 28, new Color(255, 224, 62, 255), {
            bold: true,
            outlineColor: new Color(18, 28, 52, 240),
            outlineWidth: 3,
            width: 300,
            height: 36,
        });
        title.node.setPosition(0, 96, 0);

        const desc = UIBuilder.createLabel(
            'Desc',
            this._card,
            'Keep your territory & respawn\nwith a 2.5s Shield!',
            15,
            new Color(222, 238, 255, 255),
            {
                bold: true,
                width: 304,
                height: 44,
                overflow: Label.Overflow.SHRINK,
            }
        );
        desc.node.setPosition(0, 50, 0);

        // Kept progress box
        const statBox = UIBuilder.createUINode('ReviveStatsBox', this._card, 306, 48);
        statBox.setPosition(0, -4, 0);
        UIBuilder.drawRoundedPanel(statBox, {
            width: 306,
            height: 48,
            radius: 14,
            fillColor: new Color(32, 56, 104, 235),
            strokeColor: new Color(108, 172, 255, 130),
            strokeWidth: 2,
        });
        this._statsLabel = UIBuilder.createLabel(
            'Stats',
            statBox,
            'KEPT: 0.0% TERRITORY  •  0 KILLS',
            14,
            new Color(255, 255, 255, 255),
            { bold: true, width: 286, height: 24, overflow: Label.Overflow.SHRINK }
        );

        // Gem balance pill
        const gemPill = UIBuilder.createUINode('ReviveGemBalance', this._card, 148, 30);
        gemPill.setPosition(0, -52, 0);
        UIBuilder.drawRoundedPanel(gemPill, {
            width: 148,
            height: 30,
            radius: 14,
            fillColor: new Color(16, 30, 58, 225),
            strokeColor: new Color(82, 204, 255, 180),
            strokeWidth: 1.5,
        });
        const balGemG = UIBuilder.createUINode('BalGemIcon', gemPill, 22, 22).addComponent(Graphics);
        balGemG.node.setPosition(-46, 0, 0);
        UIIcons.drawGem(balGemG, 0, 0, 8);
        this._gemBalanceLabel = UIBuilder.createLabel(
            'GemBalText',
            gemPill,
            'YOUR GEMS: 0',
            12,
            new Color(172, 236, 255, 255),
            {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 102,
                height: 22,
            }
        );
        this._gemBalanceLabel.node.setPosition(16, 0, 0);

        // Confirm Revive button (anti-double-click)
        const reviveBtn = UIBuilder.createPillButton(this._card, {
            name: 'ReviveConfirmBtn',
            label: `   REVIVE (${REVIVE_GEM_COST})`,
            width: 286,
            height: 54,
            radius: 26,
            fillColor: new Color(34, 186, 248, 255),
            bottomLipColor: new Color(16, 118, 192, 255),
            fontSize: 21,
            onClick: () => {
                if (this._actionLocked || !this._canAfford) return;
                this._actionLocked = true;
                callbacks.onConfirmRevive();
            },
        });
        reviveBtn.node.setPosition(0, -104, 0);
        this._reviveBtnNode = reviveBtn.node;
        this._reviveBtnLabel = reviveBtn.label;

        const btnGemNode = UIBuilder.createUINode('BtnGemIcon', reviveBtn.node, 24, 24);
        btnGemNode.setPosition(-74, 1, 0);
        this._reviveBtnGemIcon = btnGemNode.addComponent(Graphics);
        UIIcons.drawGem(this._reviveBtnGemIcon, 0, 0, 9.5);

        // Decline button
        const declineBtn = UIBuilder.createPillButton(this._card, {
            name: 'ReviveDeclineBtn',
            label: 'NO THANKS',
            width: 220,
            height: 44,
            radius: 20,
            fillColor: new Color(78, 96, 134, 255),
            bottomLipColor: new Color(48, 62, 92, 255),
            fontSize: 16,
            onClick: () => {
                if (this._actionLocked) return;
                this._actionLocked = true;
                callbacks.onDecline();
            },
        });
        declineBtn.node.setPosition(0, -158, 0);

        this.refreshLayout();
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public open(info: ReviveOfferInfo): void {
        const cost = info.gemCost ?? REVIVE_GEM_COST;
        this._actionLocked = false;
        this._canAfford = info.gems >= cost;

        this._statsLabel.string = `KEPT: ${info.territoryPercent.toFixed(1)}% TERRITORY  •  ${info.kills} KILLS`;
        this._gemBalanceLabel.string = `YOUR GEMS: ${info.gems}`;

        if (this._canAfford) {
            this._reviveBtnLabel.string = `   REVIVE (${cost})`;
            this._reviveBtnGemIcon.node.active = true;
            UIBuilder.drawRoundedPanel(this._reviveBtnNode, {
                width: 286,
                height: 54,
                radius: 26,
                fillColor: new Color(34, 186, 248, 255),
                strokeColor: new Color(255, 255, 255, 225),
                strokeWidth: 3,
                shadowColor: new Color(16, 118, 192, 255),
                shadowOffsetY: -5,
            });
        } else {
            this._reviveBtnLabel.string = `NEED ${cost} GEMS`;
            this._reviveBtnGemIcon.node.active = false;
            UIBuilder.drawRoundedPanel(this._reviveBtnNode, {
                width: 286,
                height: 54,
                radius: 26,
                fillColor: new Color(86, 100, 128, 255),
                strokeColor: new Color(190, 206, 232, 160),
                strokeWidth: 2,
                shadowColor: new Color(56, 68, 92, 255),
                shadowOffsetY: -4,
            });
        }

        this.refreshLayout();
        this.root.active = true;
    }

    public unlockInteraction(): void {
        this._actionLocked = false;
    }

    public close(): void {
        this._actionLocked = false;
        this.root.active = false;
    }

    public refreshLayout(): void {
        const metrics = ResponsiveLayout.getMetrics(this._canvasTransform);
        const s = ResponsiveLayout.getModalScale(metrics, ReviveModalView.CARD_W, ReviveModalView.CARD_H);
        this._card.setScale(s, s, 1);
    }

    public destroy(): void {
        if (this.root.isValid) this.root.destroy();
    }
}
