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
import { UIBuilder } from './UIBuilder';

const MIN_SPLASH_SEC = 1.05;
const HOLD_AT_100_SEC = 0.16;
const FADE_OUT_SEC = 0.28;

const BAR_FILL_COLOR = new Color(255, 168, 12, 255);
const BAR_SHINE_COLOR = new Color(255, 244, 152, 185);
const VEIL_PORTRAIT_COLOR = new Color(36, 134, 238, 118);
const VEIL_LANDSCAPE_COLOR = new Color(16, 52, 118, 148);

/**
 * Full-screen Fruitopia Splash Screen optimized for mobile & web:
 * - SpriteFrame-first loading (preserves Inspector Texture Compression ASTC/ETC2 & filter settings),
 *   with automatic ImageAsset fallback if Inspector Type has not yet been switched to sprite-frame
 * - Responsive two-layer artwork framing across Portrait & Landscape with zero logo clipping
 * - Real-time smooth loading progress bar with zero per-frame Color allocations
 * - Automatically releases splash VRAM (`decRef()`) and destroys its UI hierarchy upon fade-out
 */
export class SplashScreenView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _opacity: UIOpacity;
    private readonly _solidBg: Graphics;
    private readonly _bgCoverNode: Node;
    private readonly _bgCoverTransform: UITransform;
    private readonly _bgCoverSprite: Sprite;
    private readonly _bgVeil: Graphics;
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
    private _statusText: string = 'LOADING FRUITOPIA...';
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

        // Layer 0: Vibrant sky-blue instant backdrop so frame 0 has zero black flash
        const solidBgNode = UIBuilder.createUINode('SplashSolidBg', this.root, 2400, 2400);
        this._solidBg = solidBgNode.addComponent(Graphics);
        this._solidBg.fillColor = new Color(40, 148, 248, 255);
        this._solidBg.rect(-1200, -1200, 2400, 2400);
        this._solidBg.fill();

        // Layer 1: Full-bleed cover artwork bleed behind the hero frame (eliminates letterbox bars)
        this._bgCoverNode = UIBuilder.createUINode('SplashBgCover', this.root, 960, 1280);
        this._bgCoverTransform = this._bgCoverNode.getComponent(UITransform)!;
        this._bgCoverSprite = this._bgCoverNode.addComponent(Sprite);
        this._bgCoverSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this._bgCoverNode.active = false;

        // Layer 2: Soft translucent sky veil over the bleed layer so the crisp hero artwork pops cleanly
        const veilNode = UIBuilder.createUINode('SplashBgVeil', this.root, 2400, 2400);
        this._bgVeil = veilNode.addComponent(Graphics);

        // Layer 3: Crisp unclipped Hero Fruitopia splash poster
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

        // Layer 4: Juicy Loading Progress Bar Card anchored cleanly near bottom center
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
                width: 210,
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
                width: 72,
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

    /**
     * Preferred Cocos 3.8 path: binds an imported SpriteFrame directly (supports ASTC/ETC2
     * compressed textures and clean ref-counted VRAM release after splash closes).
     */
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

    /**
     * Fallback path used only if splash_bg.jpg has not yet been switched to Type = sprite-frame in Inspector.
     */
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
        this._bgCoverSprite.spriteFrame = sf;
        this._heroSprite.spriteFrame = sf;
        this._bgCoverNode.active = true;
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

    public refreshLayout(): void {
        if (this._destroyed || !this.root || !this.root.isValid) return;
        const vis = view.getVisibleSize();
        const cw = Math.max(320, vis?.width || this._canvasTransform.width || 440);
        const ch = Math.max(320, vis?.height || this._canvasTransform.height || 920);
        this._lastLayoutW = cw;
        this._lastLayoutH = ch;
        const isPortrait = cw <= ch;
        const aspect = this._imgAspect;

        // 1. Full-bleed cover layer
        const coverScale = Math.max(cw / aspect, ch);
        this._bgCoverTransform.setContentSize(coverScale * aspect, coverScale);
        this._bgCoverNode.setPosition(0, 0, 0);

        // 2. Soft veil over bleed layer
        this._bgVeil.clear();
        this._bgVeil.fillColor = isPortrait ? VEIL_PORTRAIT_COLOR : VEIL_LANDSCAPE_COLOR;
        this._bgVeil.rect(-cw, -ch, cw * 2, ch * 2);
        this._bgVeil.fill();

        // 3. Unclipped Hero Fruitopia Artwork
        if (isPortrait) {
            const heroW = Math.min(cw * 1.04, ch * aspect);
            const heroH = heroW / aspect;
            this._heroTransform.setContentSize(heroW, heroH);
            const yShift = Math.min(48, Math.max(0, (ch - heroH) * 0.28));
            this._heroNode.setPosition(0, yShift, 0);
        } else {
            const heroH = ch;
            const heroW = heroH * aspect;
            this._heroTransform.setContentSize(heroW, heroH);
            this._heroNode.setPosition(0, 0, 0);
        }

        // 4. Responsive Progress Card
        const cardW = isPortrait ? Math.min(340, cw - 48) : 368;
        const cardH = 74;
        this._barInnerW = cardW - 40;
        this._barCardTransform.setContentSize(cardW, cardH);
        this._barCardWidget.bottom = isPortrait ? 46 : 24;

        UIBuilder.drawRoundedPanel(this._barCard, {
            width: cardW,
            height: cardH,
            radius: 22,
            fillColor: new Color(18, 34, 68, 218),
            strokeColor: new Color(255, 255, 255, 225),
            strokeWidth: 3,
            shadowColor: new Color(10, 20, 46, 125),
            shadowOffsetY: -6,
        });

        const halfInner = this._barInnerW * 0.5;
        this._statusLabel.node.setPosition(-halfInner + 105, 16, 0);
        this._percentLabel.node.setPosition(halfInner - 36, 16, 0);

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
            : Math.min(maxDisplayBeforeReady, Math.max(this._targetProgress, this._elapsedSec * 0.22));

        const speed = this._assetsReady ? 3.8 : 2.4;
        if (this._displayProgress < effectiveTarget) {
            this._displayProgress = Math.min(effectiveTarget, this._displayProgress + safeDt * speed);
        }

        if (this._assetsReady && this._displayProgress >= 0.995 && this._elapsedSec >= MIN_SPLASH_SEC) {
            this._displayProgress = 1.0;
            if (this._statusText !== 'READY TO PLAY!') {
                this._statusText = 'READY TO PLAY!';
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
                // Immediately release splash VRAM & destroy splash UI hierarchy after fade-out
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
        const r = Math.min(7, barW * 0.5);

        g.fillColor = BAR_FILL_COLOR;
        g.roundRect(2, -h * 0.5, barW, h, r);
        g.fill();

        const shineW = barW - 8;
        if (shineW >= 6) {
            const shineH = 5;
            g.fillColor = BAR_SHINE_COLOR;
            g.roundRect(6, 1.5, shineW, shineH, Math.min(2.5, shineW * 0.5));
            g.fill();
        }
    }

    private _releaseArtworkRefs(): void {
        if (this._bgCoverSprite && this._bgCoverSprite.isValid) {
            this._bgCoverSprite.spriteFrame = null;
        }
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
