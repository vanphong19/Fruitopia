import { Node, Tween, UITransform, Vec3, tween } from 'cc';
import { ArcadeUI as A, C, col } from './ArcadeUI';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
export class ArcadeModal {
    public readonly root: Node;
    public readonly card: Node;
    constructor(protected readonly canvas: Node, name: string, protected readonly width: number, protected readonly height: number, close?: () => void) {
        this.root = UIBuilder.createUINode(name, canvas); UIBuilder.stretchFull(this.root);
        UIBuilder.attachModalBlocker(this.root, col('#5B21B6B8'), close);
        this.card = A.card(this.root, name + 'Card', 0, 0, width, height, C.cream, C.purple, 26);
        this.root.active = false; this.refreshLayout();
    }
    public get isOpen(): boolean { return this.root.active; }
    public close(): void { this.root.active = false; }
    public refreshLayout(): void {
        const metrics = ResponsiveLayout.getMetrics(this.canvas.getComponent(UITransform));
        const scale = ResponsiveLayout.getModalScale(metrics, this.width, this.height, 16, 18);
        this.card.setScale(scale, scale, 1);
    }
    protected clear(): void { for (const n of this.card.children.slice()) { n.active = false; n.removeFromParent(); n.destroy(); } }
    protected popIn(): void {
        this.refreshLayout(); const scale = this.card.scale.clone(); Tween.stopAllByTarget(this.card);
        this.card.setScale(scale.x * 0.94, scale.y * 0.94, 1);
        tween(this.card).to(0.24, { scale: new Vec3(scale.x, scale.y, 1) }, { easing: 'backOut' }).start();
    }
    public destroy(): void { this.root.destroy(); }
}
