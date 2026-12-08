import { BlockInputEvents, Color, Graphics, Label, Node, RenderTexture, Sprite, SpriteFrame, UITransform } from 'cc';
import { FruitTheme } from '../config/FruitCatalog';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

const WHITE = new Color(255, 255, 255, 255);

/**
 * Paper.io 2-inspired Hero Unlock Celebration Overlay:
 * - Fully opaque vibrant sky-blue celebration backdrop with sunburst rays (zero background bleed-through!)
 * - Live spinning 3D Fruit preview via shared FruitPreviewStage RenderTexture
 * - Vector checkmark icon & distinct QUEST COMPLETED vs HERO PURCHASED header
 */
export class UnlockShowcaseModal {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _stage: Node;
    private readonly _nameLabel: Label;
    private readonly _compTitleLabel: Label;
    private readonly _questLabel: Label;
    private readonly _previewSprite: Sprite;
    private readonly _spotlightG: Graphics;
    private _spriteFrame: SpriteFrame | null = null;
    private _onAcknowledge: (() => void) | null = null;

    constructor(canvasNode: Node) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;

        this.root = UIBuilder.createUINode('UnlockShowcaseRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        this.root.addComponent(BlockInputEvents);

        // Fully opaque (alpha = 255) vibrant sky-blue celebration backdrop with sunburst rays
        const bg = UIBuilder.createUINode('UnlockBackdrop', this.root, 2800, 2800);
        const bgG = bg.addComponent(Graphics);
        bgG.fillColor = new Color(24, 146, 244, 255);
        bgG.rect(-1400, -1400, 2800, 2800);
        bgG.fill();

        // Celebratory radial rays
        bgG.fillColor = new Color(72, 184, 255, 90);
        const rayCount = 12;
        for (let i = 0; i < rayCount; i++) {
            const a0 = (i / rayCount) * Math.PI * 2;
            const a1 = a0 + Math.PI / rayCount;
            bgG.moveTo(0, 14);
            bgG.lineTo(Math.cos(a0) * 1400, 14 + Math.sin(a0) * 1400);
            bgG.lineTo(Math.cos(a1) * 1400, 14 + Math.sin(a1) * 1400);
            bgG.close();
            bgG.fill();
        }

        // Center celebratory cluster
        this._stage = UIBuilder.createUINode('UnlockStage', this.root, 360, 520);

        UIBuilder.createLabel('TagTop', this._stage, 'HERO UNLOCKED!', 16, new Color(224, 246, 255, 255), {
            bold: true,
            outlineColor: new Color(16, 68, 148, 220),
            outlineWidth: 2.5,
            width: 260,
            height: 24,
        }).node.setPosition(0, 206, 0);

        // Name Banner Pill + pink NEW badge
        const banner = UIBuilder.createUINode('NameBanner', this._stage, 248, 48);
        banner.setPosition(0, 156, 0);
        UIBuilder.drawRoundedPanel(banner, {
            width: 248,
            height: 48,
            radius: 22,
            fillColor: new Color(238, 250, 255, 255),
            strokeColor: new Color(24, 72, 148, 255),
            strokeWidth: 3.5,
            shadowColor: new Color(14, 72, 156, 120),
            shadowOffsetY: -6,
        });
        this._nameLabel = UIBuilder.createLabel('HeroName', banner, 'PINEAPPLE', 24, new Color(22, 64, 138, 255), {
            bold: true,
            width: 212,
            height: 32,
            overflow: Label.Overflow.SHRINK,
        });

        const newPill = UIBuilder.createUINode('NewRibbon', banner, 58, 22);
        newPill.setPosition(104, 24, 0);
        UIBuilder.drawRoundedPanel(newPill, {
            width: 58,
            height: 22,
            radius: 10,
            fillColor: new Color(246, 72, 138, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
        });
        UIBuilder.createLabel('NewTxt', newPill, 'NEW', 11, WHITE, { bold: true, width: 48, height: 18 });

        // Glowing spotlight pedestal + 3D Fruit preview sprite
        const spotlight = UIBuilder.createUINode('SpotlightPedestal', this._stage, 220, 220);
        spotlight.setPosition(0, 14, 0);
        this._spotlightG = spotlight.addComponent(Graphics);
        this._drawSpotlight(new Color(255, 212, 64, 255));

        const spriteNode = UIBuilder.createUINode('UnlockPreviewSprite', spotlight, 184, 184);
        spriteNode.setPosition(0, 8, 0);
        const sp = spriteNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._previewSprite = sp;

        // Completed quest / purchase pill
        const questCard = UIBuilder.createUINode('QuestCompletedCard', this._stage, 286, 58);
        questCard.setPosition(0, -118, 0);
        UIBuilder.drawRoundedPanel(questCard, {
            width: 286,
            height: 58,
            radius: 18,
            fillColor: new Color(16, 98, 192, 235),
            strokeColor: new Color(172, 230, 255, 220),
            strokeWidth: 2,
        });

        const checkDot = UIBuilder.createUINode('CheckCircle', questCard, 32, 32);
        checkDot.setPosition(-108, 0, 0);
        const cg = checkDot.addComponent(Graphics);
        cg.fillColor = new Color(68, 222, 104, 255);
        cg.strokeColor = WHITE;
        cg.lineWidth = 2.5;
        cg.circle(0, 0, 14.5);
        cg.fill();
        cg.stroke();
        UIIcons.drawCheck(cg, 0, 0, 7.5, WHITE);

        this._compTitleLabel = UIBuilder.createLabel('CompTitle', questCard, 'QUEST COMPLETED', 10, new Color(182, 232, 255, 255), {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 196,
            height: 16,
        });
        this._compTitleLabel.node.setPosition(18, 12, 0);

        this._questLabel = UIBuilder.createLabel('QuestTxt', questCard, 'Play 2 games', 14, WHITE, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 204,
            height: 22,
            overflow: Label.Overflow.SHRINK,
        });
        this._questLabel.node.setPosition(22, -9, 0);

        // Big bright green "GREAT!" CTA button
        const greatBtn = UIBuilder.createPillButton(this._stage, {
            name: 'GreatUnlockButton',
            label: 'GREAT!',
            width: 220,
            height: 56,
            radius: 22,
            fillColor: new Color(92, 224, 58, 255),
            bottomLipColor: new Color(42, 156, 24, 255),
            fontSize: 24,
            onClick: () => {
                const cb = this._onAcknowledge;
                this.close();
                if (cb) cb();
            },
        });
        greatBtn.node.setPosition(0, -198, 0);

        this.refreshLayout();
        this.root.active = false;
    }

    public setPreviewTexture(renderTexture: RenderTexture): void {
        if (this._spriteFrame) {
            this._spriteFrame.destroy();
        }
        const sf = new SpriteFrame();
        sf.packable = false;
        sf.texture = renderTexture;
        sf.flipUVY = false;
        this._spriteFrame = sf;
        this._previewSprite.spriteFrame = sf;
    }

    public refreshLayout(): void {
        const m = ResponsiveLayout.getMetrics(this._canvasTransform);
        const s = ResponsiveLayout.getModalScale(m, 360, 520, 16, 22);
        this._stage.setScale(s, s, 1);
    }

    public show(theme: FruitTheme, questText: string, onAcknowledge: () => void, isPurchase: boolean = false): void {
        this._onAcknowledge = onAcknowledge;
        this._nameLabel.string = theme.displayName.toUpperCase();
        this._compTitleLabel.string = isPurchase ? 'HERO PURCHASED' : 'QUEST COMPLETED';
        this._questLabel.string = questText;
        this._drawSpotlight(
            new Color(theme.territoryColor.r, theme.territoryColor.g, theme.territoryColor.b, 255)
        );
        this.refreshLayout();
        this.root.active = true;
    }

    public close(): void {
        this.root.active = false;
        this._onAcknowledge = null;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    private _drawSpotlight(accent: Color): void {
        const g = this._spotlightG;
        g.clear();

        g.fillColor = new Color(188, 244, 255, 76);
        g.circle(0, 4, 102);
        g.fill();

        g.fillColor = new Color(255, 255, 255, 118);
        g.circle(0, 4, 82);
        g.fill();

        g.fillColor = new Color(16, 102, 198, 128);
        g.ellipse(0, -56, 86, 24);
        g.fill();

        g.fillColor = new Color(235, 252, 255, 245);
        g.strokeColor = WHITE;
        g.lineWidth = 4;
        g.ellipse(0, -50, 82, 22);
        g.fill();
        g.stroke();

        g.strokeColor = new Color(accent.r, accent.g, accent.b, 225);
        g.lineWidth = 3;
        g.circle(0, 4, 80);
        g.stroke();
    }

    public destroy(): void {
        if (this._spriteFrame) {
            this._spriteFrame.destroy();
            this._spriteFrame = null;
        }
        if (this.root.isValid) this.root.destroy();
    }
}
