import { Button, Color, Graphics, Label, Node, RenderTexture, Sprite, SpriteFrame } from 'cc';
import { FruitTheme } from '../config/FruitCatalog';
import { UIBuilder } from './UIBuilder';

const WHITE = new Color(255, 255, 255, 255);

/**
 * Paper.io 2-inspired Hero Unlock Celebration Overlay (Images 3 & 4):
 * - Vibrant sky-blue celebratory stage with glowing circular spotlight pedestal
 * - Live spinning 3D Fruit preview via shared FruitPreviewStage RenderTexture
 * - Displays "NEW" ribbon, fruit title, completed quest badge, and big green "GREAT!" CTA
 */
export class UnlockShowcaseModal {
    public readonly root: Node;

    private readonly _nameLabel: Label;
    private readonly _questLabel: Label;
    private readonly _previewSprite: Sprite;
    private readonly _spotlightG: Graphics;
    private _spriteFrame: SpriteFrame | null = null;
    private _onAcknowledge: (() => void) | null = null;

    constructor(canvasNode: Node) {
        this.root = UIBuilder.createUINode('UnlockShowcaseRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        // Full-screen celebratory sky-blue backdrop
        const bg = UIBuilder.createUINode('UnlockBackdrop', this.root, 2400, 2400);
        const bgG = bg.addComponent(Graphics);
        bgG.fillColor = new Color(22, 152, 248, 245);
        bgG.rect(-1200, -1200, 2400, 2400);
        bgG.fill();
        bg.addComponent(Button); // Block taps from reaching behind overlay

        // Center celebratory cluster
        const stage = UIBuilder.createUINode('UnlockStage', this.root, 360, 520);

        UIBuilder.createLabel('TagTop', stage, 'HERO UNLOCKED!', 16, new Color(216, 244, 255, 255), {
            bold: true,
            outlineColor: new Color(16, 68, 148, 220),
            outlineWidth: 2.5,
            width: 260,
        }).node.setPosition(0, 206, 0);

        // Name Banner Pill + pink NEW badge
        const banner = UIBuilder.createUINode('NameBanner', stage, 244, 48);
        banner.setPosition(0, 156, 0);
        UIBuilder.drawRoundedPanel(banner, {
            width: 244,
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
            width: 210,
            overflow: Label.Overflow.SHRINK,
        });

        const newPill = UIBuilder.createUINode('NewRibbon', banner, 56, 22);
        newPill.setPosition(104, 22, 0);
        UIBuilder.drawRoundedPanel(newPill, {
            width: 56,
            height: 22,
            radius: 11,
            fillColor: new Color(246, 72, 138, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
        });
        UIBuilder.createLabel('NewTxt', newPill, 'NEW', 11, WHITE, { bold: true, width: 48 });

        // Glowing spotlight pedestal + 3D Fruit preview sprite
        const spotlight = UIBuilder.createUINode('SpotlightPedestal', stage, 220, 220);
        spotlight.setPosition(0, 14, 0);
        this._spotlightG = spotlight.addComponent(Graphics);
        this._drawSpotlight(new Color(255, 212, 64, 255));

        const spriteNode = UIBuilder.createUINode('UnlockPreviewSprite', spotlight, 184, 184);
        spriteNode.setPosition(0, 8, 0);
        const sp = spriteNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._previewSprite = sp;

        // Completed quest pill
        const questCard = UIBuilder.createUINode('QuestCompletedCard', stage, 276, 56);
        questCard.setPosition(0, -118, 0);
        UIBuilder.drawRoundedPanel(questCard, {
            width: 276,
            height: 56,
            radius: 18,
            fillColor: new Color(18, 108, 206, 210),
            strokeColor: new Color(172, 230, 255, 200),
            strokeWidth: 2,
        });

        const checkDot = UIBuilder.createUINode('CheckCircle', questCard, 30, 30);
        checkDot.setPosition(-106, 0, 0);
        const cg = checkDot.addComponent(Graphics);
        cg.fillColor = new Color(68, 222, 104, 255);
        cg.strokeColor = WHITE;
        cg.lineWidth = 2.5;
        cg.circle(0, 0, 14);
        cg.fill();
        cg.stroke();
        UIBuilder.createLabel('Chk', checkDot, 'OK', 10, WHITE, { bold: true, width: 24 });

        UIBuilder.createLabel('CompTitle', questCard, 'COMPLETED', 10, new Color(182, 232, 255, 255), {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 190,
        }).node.setPosition(16, 11, 0);

        this._questLabel = UIBuilder.createLabel('QuestTxt', questCard, 'Play 2 games', 14, WHITE, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 196,
            overflow: Label.Overflow.SHRINK,
        });
        this._questLabel.node.setPosition(19, -9, 0);

        // Big Paper.io 2 bright green "Great!" CTA button
        const greatBtn = UIBuilder.createPillButton(stage, {
            name: 'GreatUnlockButton',
            label: 'GREAT!',
            width: 212,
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

    public show(theme: FruitTheme, questText: string, onAcknowledge: () => void): void {
        this._onAcknowledge = onAcknowledge;
        this._nameLabel.string = theme.displayName.toUpperCase();
        this._questLabel.string = questText;
        this._drawSpotlight(
            new Color(theme.territoryColor.r, theme.territoryColor.g, theme.territoryColor.b, 255)
        );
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

        // Outer luminous glow rings
        g.fillColor = new Color(188, 244, 255, 70);
        g.circle(0, 4, 102);
        g.fill();

        g.fillColor = new Color(255, 255, 255, 105);
        g.circle(0, 4, 82);
        g.fill();

        // Pedestal disc underneath the fruit
        g.fillColor = new Color(16, 102, 198, 120);
        g.ellipse(0, -56, 86, 24);
        g.fill();

        g.fillColor = new Color(235, 252, 255, 240);
        g.strokeColor = WHITE;
        g.lineWidth = 4;
        g.ellipse(0, -50, 82, 22);
        g.fill();
        g.stroke();

        // Subtle fruit accent rim
        g.strokeColor = new Color(accent.r, accent.g, accent.b, 220);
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
