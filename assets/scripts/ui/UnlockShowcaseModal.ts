import { BlockInputEvents, Color, Graphics, Label, Node, RenderTexture, Sprite, SpriteFrame, Tween, UITransform, Vec3, tween } from 'cc';
import { FruitTheme } from '../config/FruitCatalog';
import { FruitPreviewStage } from '../rendering/FruitPreviewStage';
import { ArcadeUI as A, C } from './ArcadeUI';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';

/**
 * Full-screen Stitch Unlock Celebration (`fruitopia_m_kh_a_tr_i_c_y_m_i`):
 * - Sky-blue gradient stage with radiant white halo & floating pedestal disc
 * - Interactive 360° rotatable 3D fruit (`FruitPreviewStage` in `'unlock_spotlight'` mode) + bounce animation
 * - Yellow `Mở khóa thành công!` pill, white fruit name pill with red `MỚI!` badge, mission card & green CTA
 */
export class UnlockShowcaseModal {
    public readonly root: Node;
    private readonly _content: Node;
    private _frame: SpriteFrame | null = null;
    private _stage: FruitPreviewStage | null = null;
    private _lastArgs: { theme: FruitTheme; quest: string; ack: () => void } | null = null;

    constructor(private readonly _canvas: Node) {
        this.root = UIBuilder.createUINode('UnlockShowcaseModal', _canvas);
        UIBuilder.stretchFull(this.root);
        this.root.addComponent(BlockInputEvents);
        this._content = UIBuilder.createUINode('UnlockContent', this.root);
        UIBuilder.stretchFull(this._content);
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public close(): void {
        this.root.active = false;
        this._lastArgs = null;
    }

    public setPreviewStage(stage: FruitPreviewStage): void {
        this._stage = stage;
        this.setPreviewTexture(stage.renderTexture);
    }

    public setPreviewTexture(texture: RenderTexture): void {
        this._frame?.destroy();
        this._frame = new SpriteFrame();
        this._frame.texture = texture;
        this._frame.flipUVY = false;
    }

    public refreshLayout(): void {
        if (this.root.active && this._lastArgs) {
            this._render(this._lastArgs.theme, this._lastArgs.quest, this._lastArgs.ack, false);
        }
    }

    public show(theme: FruitTheme, quest: string, acknowledged: () => void, _purchase = false): void {
        this._lastArgs = { theme, quest, ack: acknowledged };
        this.root.active = true;
        this._render(theme, quest, acknowledged, true);
    }

    private _render(theme: FruitTheme, quest: string, acknowledged: () => void, animate: boolean): void {
        for (const n of this._content.children.slice()) {
            n.active = false;
            n.removeFromParent();
            n.destroy();
        }
        const m = ResponsiveLayout.getMetrics(this._canvas.getComponent(UITransform));
        const w = Math.min(410, m.width - m.safeLeft - m.safeRight - 32);
        const top = m.height / 2 - m.safeTop;
        const bottom = -m.height / 2 + m.safeBottom;

        // 1. Full-screen sky-blue celebration gradient
        A.background(this._content, m.width + 4, m.height + 4);

        // 2. Top Banner: Yellow pill + White Name Pill + Red `MỚI!` badge
        A.pill(this._content, 'UnlockBanner', 'Mở khóa thành công!', 0, top - 44, 198, 30, C.yellow, C.ink, C.cocoa, C.cocoa, undefined, undefined, 13);
        const namePill = A.pill(this._content, 'UnlockFruitName', theme.displayName, 0, top - 94, Math.min(w - 28, 240), 50, C.white, C.cocoa, C.cocoa, C.cocoa, undefined, undefined, 28);
        A.pill(namePill, 'UnlockNewTag', 'MỚI!', Math.min(w - 28, 240) / 2 - 14, 24, 54, 22, C.crimson, C.white, C.white, '', undefined, undefined, 11);

        // 3. Center Glowing Spotlight + Interactive 360° 3D Fruit + White Pedestal Disc
        const centerY = (top - 120 + bottom + 170) / 2 + 12;
        const haloSize = m.isCompact ? 196 : 228;

        // Soft outer radial glow
        const glowNode = UIBuilder.createUINode('SpotlightOuterGlow', this._content, haloSize + 64, haloSize + 64);
        glowNode.setPosition(0, centerY);
        const gg = glowNode.addComponent(Graphics);
        gg.fillColor = new Color(255, 255, 255, 48);
        gg.circle(0, 0, haloSize * 0.64);
        gg.fill();
        gg.fillColor = new Color(255, 255, 255, 76);
        gg.circle(0, 0, haloSize * 0.5);
        gg.fill();
        gg.strokeColor = new Color(255, 255, 255, 210);
        gg.lineWidth = 4;
        gg.circle(0, 0, haloSize * 0.5);
        gg.stroke();

        // Interactive 3D fruit + circular 3D pedestal stage (drag to rotate 360° + tap to bounce!)
        const previewHit = UIBuilder.createUINode('UnlockedFruitPreview', this._content, haloSize + 24, haloSize + 24);
        previewHit.setPosition(0, centerY - 2);
        if (this._frame) {
            const s = previewHit.addComponent(Sprite);
            s.sizeMode = Sprite.SizeMode.CUSTOM;
            s.spriteFrame = this._frame;
        }
        A.bindPreviewDrag(previewHit, this._stage);

        // Subtle 360° hint neatly seated on lower spotlight rim
        const cue = A.card(this._content, 'UnlockRotateCue', 0, centerY - haloSize * 0.5 - 6, 92, 22, C.purple, C.white, 11, '', 0, 1.5);
        A.icon(cue, 'rotate3d', -30, 0, 12, C.yellow);
        A.text(cue, 'UnlockRotateLabel', 'Kéo xoay 3D', 10, 0, 10, C.white, 66);

        // Playful tilted Sparkle & Celebration badges
        const sp1 = A.circleBadge(this._content, 'SparkleBadgeL', 'sparkle', -haloSize * 0.52, centerY + haloSize * 0.36, 40, C.yellow, C.cocoa, C.cocoa, C.cocoa, 20, 12);
        const sp2 = A.circleBadge(this._content, 'CelebrationBadgeR', 'celebration', haloSize * 0.52, centerY + haloSize * 0.14, 38, C.green, C.white, C.cocoa, C.cocoa, 19, -12);

        // 4. Completed Mission Callout Card
        const missionY = Math.max(bottom + 114, centerY - haloSize * 0.5 - 66);
        const missionW = Math.min(w - 24, 300);
        const mission = A.card(this._content, 'UnlockMissionCard', 0, missionY, missionW, 66, C.white, C.cocoa, 20, C.cocoa, -4);
        A.circleBadge(mission, 'UnlockCheckCircle', 'check', -missionW / 2 + 34, 0, 40, C.green, C.white, C.cocoa, '');
        A.text(mission, 'UnlockCompleted', 'HOÀN THÀNH!', 20, 12, 11, C.green, missionW - 84, Label.HorizontalAlign.LEFT, 16);
        A.text(mission, 'UnlockQuest', quest, 20, -10, 16, C.cocoa, missionW - 84, Label.HorizontalAlign.LEFT, 24);

        // 5. Full-width glossy green CTA
        A.button(
            this._content,
            'UnlockAcknowledgeBtn',
            'Tuyệt vời!',
            0,
            bottom + 46,
            w,
            56,
            () => {
                this.close();
                acknowledged();
            },
            C.green,
            C.white,
            true,
            { border: C.cocoa, lip: C.cocoa, radius: 20, fontSize: 21 }
        );

        if (animate) {
            A.animateSurfaceEnter(this._content);
            this._stage?.triggerCelebration('unlock');
            Tween.stopAllByTarget(sp1);
            sp1.setScale(0.2, 0.2, 1);
            tween(sp1).delay(0.12).to(0.26, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
            Tween.stopAllByTarget(sp2);
            sp2.setScale(0.2, 0.2, 1);
            tween(sp2).delay(0.2).to(0.26, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
        }
    }

    public destroy(): void {
        this._frame?.destroy();
        this.root.destroy();
    }
}
