import {
    BlockInputEvents,
    Color,
    Graphics,
    ImageAsset,
    Label,
    Node,
    Sprite,
    SpriteFrame,
    Texture2D,
    UIOpacity,
    UITransform,
    Widget,
    view,
} from 'cc';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';

const MIN_SPLASH_SEC = 0.95;
const HOLD_AT_100_SEC = 0.14;
const FADE_OUT_SEC = 0.26;

const BAR_FILL_COLOR = new Color(255, 217, 46, 255);
const BAR_SHINE_COLOR = new Color(255, 244, 152, 190);

/**
 * Full-screen Fruitopia Splash Screen optimized for mobile & web:
 * - Clean tropical sky-to-ocean gradient backdrop (eliminates duplicate blurred-bleed double-crown artifacts)
 * - Unclipped Hero Fruitopia splash poster framed crisply across Portrait & Landscape
 * - Properly aligned LoadingStatus (left) & LoadingPercent (right) via ResponsiveLayout
 * - Automatically releases splash VRAM (`decRef()`) and destroys its UI hierarchy upon fade-out
 */
export class SplashScreenView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _opacity: UIOpacity;
    private readonly _bgGradient: Graphics;
    private readonly _heroFrame: Node;
    private readonly _heroFrameGraphics: Graphics;
    private readonly _heroNode: Node;
    private readonly _heroTransform: UITransform;
    private readonly _heroSprite: Sprite;
    private readonly _fallbackTitle: Label;

    private readonly _barCard: Node;
    private readonly _barCardTransform: UITransform;
    private readonly _barCardWidget: Widget;
    private readonly _statusLabel: Label;
    private readonly _percentLabel: Label;
    private readonly _trackNode: Node;
    private readonly _fillNode: Node;
    private readonly _fillGraphics: Graphics;

    // Managed asset references for deterministic VRAM cleanup after splash closes
    private _managedSpriteFrame: SpriteFrame | null = null;
    private _fallbackImageAsset: ImageAsset | null = null;
    private _fallbackTexture: Texture2D | null = null;
    private _fallbackSpriteFrame: SpriteFrame | null = null;
    private _imgAspect: number = 768 / 1024;

    private _targetProgress: number = 0.08;
    private _displayProgress: number = 0.0;
    private _lastDrawnBarW: number = -1;
    private _lastPercentInt: number = -1;
    private _statusText: string = 'Đang tải Fruitopia...';
    private _assetsReady: boolean = false;
    private _elapsedSec: number = 0;
    private _holdTimer: number = 0;
    private _fadeTimer: number = 0;
    private _fadingOut: boolean = false;
    private _finished: boolean = false;
    private _destroyed: boolean = false;
    private _barInnerW: number = 286;
    private _lastLayoutW: number = 0;
    private _lastLayoutH: number = 0;
    private _onFinished: (() => void) | null = null;

    constructor(canvasNode: Node) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;

        this.root = UIBuilder.createUINode('SplashScreenRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        this.root.addComponent(BlockInputEvents);
        this._opacity = this.root.addComponent(UIOpacity);
        this._opacity.opacity = 255;

        // Layer 0: Smooth tropical sky-to-ocean multi-band gradient (no double-crown bleed seam!)
        const bgNode = UIBuilder.createUINode('SplashGradientBg', this.root, 2600, 2600);
        this._bgGradient = bgNode.addComponent(Graphics);

        // Layer 1: Subtle poster backing frame (only visible on wide landscape viewports)
        this._heroFrame = UIBuilder.createUINode('SplashHeroFrame', this.root, 500, 620);
        this._heroFrameGraphics = this._heroFrame.addComponent(Graphics);
        this._heroFrame.active = false;

        // Layer 2: Crisp unclipped Hero Fruitopia splash poster
        this._heroNode = UIBuilder.createUINode('SplashHeroArt', this.root, 768, 1024);
        this._heroTransform = this._heroNode.getComponent(UITransform)!;
        this._heroSprite = this._heroNode.addComponent(Sprite);
        this._heroSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this._heroNode.active = false;

        // Instant fallback title shown only for the few ms before splash_bg.jpg loads
        this._fallbackTitle = UIBuilder.createLabel(
            'SplashFallbackTitle',
            this.root,
            'FRUITOPIA',
            52,
            new Color(255, 224, 62, 255),
            {
                bold: true,
                outlineColor: new Color(68, 28, 118, 255),
                outlineWidth: 5,
                width: 380,
                height: 70,
            }
        );
        this._fallbackTitle.node.setPosition(0, 72, 0);

        // Layer 3: Juicy Loading Progress Bar Card anchored cleanly near bottom center
        const cardW = 328;
        const cardH = 74;
        this._barCard = UIBuilder.createUINode('SplashProgressCard', this.root, cardW, cardH);
        this._barCardTransform = this._barCard.getComponent(UITransform)!;
        this._barCardWidget = UIBuilder.alignWidget(this._barCard, { bottom: 48, horizontalCenter: 0 });

        this._statusLabel = UIBuilder.createLabel(
            'LoadingStatus',
            this._barCard,
            this._statusText,
            13,
            new Color(242, 248, 255, 255),
            {
                bold: true,
                outlineColor: new Color(14, 26, 52, 220),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 214,
                height: 22,
            }
        );

        this._percentLabel = UIBuilder.createLabel(
            'LoadingPercent',
            this._barCard,
            '0%',
            15,
            new Color(255, 226, 86, 255),
            {
                bold: true,
                outlineColor: new Color(14, 26, 52, 220),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.RIGHT,
                width: 68,
                height: 22,
            }
        );

        this._trackNode = UIBuilder.createUINode('ProgressTrack', this._barCard, this._barInnerW, 18);
        this._fillNode = UIBuilder.createUINode('ProgressFill', this._barCard, this._barInnerW, 18);
        this._fillGraphics = this._fillNode.addComponent(Graphics);

        this.refreshLayout();
        this._redrawProgressBar(0);
    }

    public get isFinished(): boolean {
        return this._finished;
    }

    public setSplashSpriteFrame(sf: SpriteFrame): void {
        if (this._destroyed || !this.root || !this.root.isValid) return;

        this._releaseArtworkRefs();
        sf.addRef();
        this._managedSpriteFrame = sf;

        const orig = sf.originalSize;
        if (orig && orig.width > 0 && orig.height > 0) {
            this._imgAspect = orig.width / orig.height;
        } else if (sf.width > 0 && sf.height > 0) {
            this._imgAspect = sf.width / sf.height;
        }

        this._applySpriteFrame(sf);
    }

    public setSplashImage(imageAsset: ImageAsset): void {
        if (this._destroyed || !this.root || !this.root.isValid) return;

        this._releaseArtworkRefs();
        imageAsset.addRef();
        this._fallbackImageAsset = imageAsset;

        const tex = new Texture2D();
        tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        tex.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
        tex.image = imageAsset;

        const sf = new SpriteFrame();
        sf.packable = false;
        sf.texture = tex;

        this._fallbackTexture = tex;
        this._fallbackSpriteFrame = sf;

        if (imageAsset.width > 0 && imageAsset.height > 0) {
            this._imgAspect = imageAsset.width / imageAsset.height;
        }

        this._applySpriteFrame(sf);
    }

    private _applySpriteFrame(sf: SpriteFrame): void {
        this._heroSprite.spriteFrame = sf;
        this._heroNode.active = true;
        this._fallbackTitle.node.active = false;
        this.refreshLayout();
    }

    public setProgress(progress: number, statusText?: string): void {
        if (this._destroyed) return;
        const clamped = Math.max(0, Math.min(1, progress));
        if (clamped > this._targetProgress) {
            this._targetProgress = clamped;
        }
        if (statusText && statusText !== this._statusText) {
            this._statusText = statusText;
            this._statusLabel.string = statusText;
        }
    }

    public markAssetsReady(onFinished: () => void): void {
        if (this._destroyed) return;
        this._assetsReady = true;
        this._targetProgress = 1.0;
        this._onFinished = onFinished;
    }

    private _drawSkyGradient(cw: number, ch: number): void {
        const g = this._bgGradient;
        g.clear();

        const halfW = cw * 0.6 + 80;
        const halfH = ch * 0.6 + 80;
        const bands = 14;
        const totalH = halfH * 2;
        const bandH = totalH / bands + 1;

        // Smooth tropical sky -> sunlit cyan -> deep ocean bottom
        for (let i = 0; i < bands; i++) {
            const t = i / (bands - 1);
            let r: number;
            let gr: number;
            let b: number;
            if (t < 0.52) {
                const k = t / 0.52;
                r = Math.round(24 + (62 - 24) * k);
                gr = Math.round(124 + (192 - 124) * k);
                b = Math.round(234 + (255 - 234) * k);
            } else {
                const k = (t - 0.52) / 0.48;
                r = Math.round(62 + (20 - 62) * k);
                gr = Math.round(192 + (112 - 192) * k);
                b = Math.round(255 + (214 - 255) * k);
            }
            const yTop = halfH - (i + 1) * (totalH / bands);
            g.fillColor = new Color(r, gr, b, 255);
            g.rect(-halfW, yTop, halfW * 2, bandH);
            g.fill();
        }

        // Subtle sunlit radial glow behind the hero poster
        g.fillColor = new Color(255, 252, 210, 32);
        g.circle(0, ch * 0.06, Math.min(cw, ch) * 0.54);
        g.fill();
        g.fillColor = new Color(255, 255, 255, 24);
        g.circle(0, ch * 0.08, Math.min(cw, ch) * 0.36);
        g.fill();
    }

    public refreshLayout(): void {
        if (this._destroyed || !this.root || !this.root.isValid) return;
        const metrics = ResponsiveLayout.getMetrics(this._canvasTransform);
        const cw = metrics.width;
        const ch = metrics.height;
        this._lastLayoutW = cw;
        this._lastLayoutH = ch;
        const isPortrait = metrics.isPortrait;
        const aspect = this._imgAspect;

        // 1. Clean tropical gradient backdrop
        this._drawSkyGradient(cw, ch);

        // 2. Unclipped Hero Fruitopia Artwork
        if (isPortrait) {
            // Fill width cleanly on Portrait; cover full height on tall phones without clipping title
            const fitW = cw;
            const fitH = fitW / aspect;
            const heroH = Math.min(ch * 0.94, Math.max(fitH, ch * 0.78));
            const heroW = heroH * aspect;
            this._heroTransform.setContentSize(heroW, heroH);
            const yShift = Math.max(12, Math.min(44, (ch - heroH) * 0.25));
            this._heroNode.setPosition(0, yShift, 0);
            this._heroFrame.active = false;
        } else {
            // Landscape: crisp framed poster card floating over tropical sky gradient
            const heroH = Math.max(300, ch - 32);
            const heroW = heroH * aspect;
            this._heroTransform.setContentSize(heroW, heroH);
            this._heroNode.setPosition(0, 0, 0);

            this._heroFrame.active = this._heroNode.active;
            this._heroFrame.setPosition(0, 0, 0);
            const fg = this._heroFrameGraphics;
            fg.clear();
            const pad = 10;
            fg.fillColor = new Color(12, 34, 78, 90);
            UIBuilder.drawSafeRoundedPath(fg, -(heroW + pad * 2) * 0.5, -(heroH + pad * 2) * 0.5 - 6, heroW + pad * 2, heroH + pad * 2, 22);
            fg.fill();
            fg.fillColor = new Color(255, 255, 255, 220);
            UIBuilder.drawSafeRoundedPath(fg, -(heroW + pad) * 0.5, -(heroH + pad) * 0.5, heroW + pad, heroH + pad, 18);
            fg.fill();
        }

        // 3. Responsive Progress Card
        const cardW = isPortrait ? Math.min(346, cw - 40) : 372;
        const cardH = 74;
        this._barInnerW = cardW - 40;
        this._barCardTransform.setContentSize(cardW, cardH);
        this._barCardWidget.bottom = metrics.safeBottom + (isPortrait ? 40 : 24);

        UIBuilder.drawRoundedPanel(this._barCard, {
            width: cardW,
            height: cardH,
            radius: 22,
            fillColor: new Color(18, 34, 68, 226),
            strokeColor: new Color(255, 255, 255, 232),
            strokeWidth: 3,
            shadowColor: new Color(10, 20, 46, 130),
            shadowOffsetY: -6,
        });

        const halfInner = this._barInnerW * 0.5;
        const statusW = Math.max(120, this._barInnerW - 76);
        this._statusLabel.node.getComponent(UITransform)!.setContentSize(statusW, 22);
        this._statusLabel.node.setPosition(-halfInner + statusW * 0.5, 16, 0);

        this._percentLabel.node.getComponent(UITransform)!.setContentSize(68, 22);
        this._percentLabel.node.setPosition(halfInner - 34, 16, 0);

        this._trackNode.getComponent(UITransform)!.setContentSize(this._barInnerW, 18);
        this._trackNode.setPosition(0, -12, 0);
        UIBuilder.drawRoundedPanel(this._trackNode, {
            width: this._barInnerW,
            height: 18,
            radius: 9,
            fillColor: new Color(16, 28, 56, 240),
            strokeColor: new Color(104, 166, 248, 120),
            strokeWidth: 1.5,
        });

        this._fillNode.getComponent(UITransform)!.setContentSize(this._barInnerW, 18);
        this._fillNode.setPosition(-halfInner, -12, 0);
        this._lastDrawnBarW = -1;
        this._redrawProgressBar(this._displayProgress);
    }

    public update(dt: number): void {
        if (this._finished || this._destroyed) return;

        const vis = view.getVisibleSize();
        if (
            vis &&
            vis.width > 0 &&
            vis.height > 0 &&
            (Math.abs(vis.width - this._lastLayoutW) > 1 || Math.abs(vis.height - this._lastLayoutH) > 1)
        ) {
            this.refreshLayout();
        }

        const safeDt = Math.min(0.05, Math.max(0, dt));
        this._elapsedSec += safeDt;

        const maxDisplayBeforeReady = 0.92;
        const effectiveTarget = this._assetsReady
            ? Math.min(1.0, Math.max(this._targetProgress, this._elapsedSec / MIN_SPLASH_SEC))
            : Math.min(maxDisplayBeforeReady, Math.max(this._targetProgress, this._elapsedSec * 0.24));

        const speed = this._assetsReady ? 4.0 : 2.5;
        if (this._displayProgress < effectiveTarget) {
            this._displayProgress = Math.min(effectiveTarget, this._displayProgress + safeDt * speed);
        }

        if (this._assetsReady && this._displayProgress >= 0.995 && this._elapsedSec >= MIN_SPLASH_SEC) {
            this._displayProgress = 1.0;
            if (this._statusText !== 'Sẵn sàng chơi!') {
                this._statusText = 'Sẵn sàng chơi!';
                this._statusLabel.string = this._statusText;
            }
            if (!this._fadingOut) {
                this._holdTimer += safeDt;
                if (this._holdTimer >= HOLD_AT_100_SEC) {
                    this._fadingOut = true;
                    this._fadeTimer = 0;
                }
            }
        }

        this._redrawProgressBar(this._displayProgress);

        if (this._fadingOut) {
            this._fadeTimer += safeDt;
            const alpha = Math.max(0, 1 - this._fadeTimer / FADE_OUT_SEC);
            this._opacity.opacity = Math.round(alpha * 255);
            if (this._fadeTimer >= FADE_OUT_SEC) {
                this._finished = true;
                const cb = this._onFinished;
                this._onFinished = null;
                this.destroy();
                if (cb) cb();
            }
        }
    }

    private _redrawProgressBar(progress: number): void {
        const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
        if (pct !== this._lastPercentInt) {
            this._lastPercentInt = pct;
            this._percentLabel.string = `${pct}%`;
        }

        const fillW = Math.max(0, this._barInnerW * Math.max(0, Math.min(1, progress)));
        if (Math.abs(fillW - this._lastDrawnBarW) < 0.75) return;
        this._lastDrawnBarW = fillW;

        const g = this._fillGraphics;
        g.clear();
        const barW = fillW - 4;
        if (barW < 2) return;

        const h = 14;
        g.fillColor = BAR_FILL_COLOR;
        UIBuilder.drawSafeRoundedPath(g, 2, -h * 0.5, barW, h, 7);
        g.fill();

        const shineW = barW - 8;
        if (shineW >= 6) {
            const shineH = 5;
            g.fillColor = BAR_SHINE_COLOR;
            UIBuilder.drawSafeRoundedPath(g, 6, 1.5, shineW, shineH, 2.5);
            g.fill();
        }
    }

    private _releaseArtworkRefs(): void {
        if (this._heroSprite && this._heroSprite.isValid) {
            this._heroSprite.spriteFrame = null;
        }
        if (this._managedSpriteFrame) {
            this._managedSpriteFrame.decRef();
            this._managedSpriteFrame = null;
        }
        if (this._fallbackSpriteFrame) {
            this._fallbackSpriteFrame.destroy();
            this._fallbackSpriteFrame = null;
        }
        if (this._fallbackTexture) {
            this._fallbackTexture.destroy();
            this._fallbackTexture = null;
        }
        if (this._fallbackImageAsset) {
            this._fallbackImageAsset.decRef();
            this._fallbackImageAsset = null;
        }
    }

    public destroy(): void {
        if (this._destroyed) return;
        this._destroyed = true;
        this._releaseArtworkRefs();
        if (this.root && this.root.isValid) {
            this.root.destroy();
        }
    }
}
