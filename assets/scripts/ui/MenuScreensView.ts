import {
    BlockInputEvents,
    Button,
    Label,
    Node,
    RenderTexture,
    ScrollView,
    Sprite,
    SpriteFrame,
    UITransform,
    Vec2,
    tween,
    Vec3,
} from 'cc';
import { ArenaShapeId } from '../config/ArenaShapes';
import { FRUIT_THEMES, FruitTheme, RANDOM_FRUIT_ID, getFruitThemeById } from '../config/FruitCatalog';
import { GameModeId } from '../config/GameModes';
import { START_BIGGER_POINT_COST, getWorld } from '../config/ProgressionConfig';
import { MatchRewardSummary, PlayerProgressStore, UnlockedFruitNotice } from '../data/PlayerProgressStore';
import { FruitPortraitAtlas } from '../rendering/FruitPortraitAtlas';
import { FruitPreviewStage } from '../rendering/FruitPreviewStage';
import { ArcadeUI as A, C } from './ArcadeUI';
import { CollectionPageContext, MenuCollectionPages } from './MenuCollectionPages';
import { ResponsiveLayout, ResponsiveMetrics } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';

export interface EndScreenStats {
    isVictory: boolean;
    reason: string;
    peakPercent: number;
    kills: number;
    survivedSec: number;
    bestPercent: number;
    coinsEarned?: number;
    gemsEarned?: number;
    isNewBest?: boolean;
    modeLabel?: string;
    rank?: number;
    trainRecruited?: number;
    summary?: MatchRewardSummary;
}

export interface HomeHubState {
    modeId: GameModeId;
    islandId: ArenaShapeId;
    coins: number;
    gems: number;
    bestPercent: number;
    startBigger: boolean;
    unlockedCount: number;
    totalFruits: number;
    sfxEnabled?: boolean;
}

export interface MenuCallbacks {
    onSelectFruit: (id: string) => void;
    onPlay: () => void;
    onRestart: () => void;
    onBackToMenu: () => void;
    onOpenModes?: () => void;
    onOpenHeroes?: () => void;
    onOpenSettings?: () => void;
    onToggleMute?: () => void;
    onToggleStartBigger?: () => void;
    onSelectMode?: (id: GameModeId, shape?: ArenaShapeId) => void;
    onProgressChanged?: (notices?: UnlockedFruitNotice[]) => void;
    onPageChanged?: (page: MenuPageId, inspectedFruitId: string) => void;
}

export type MenuPageId = 'home' | 'maps' | 'fruits' | 'streak' | 'upgrades' | 'profile' | 'modes' | 'guide';

const L = Label.HorizontalAlign.LEFT;
const R = Label.HorizontalAlign.RIGHT;

/**
 * Native Cocos 3.8.8 Stitch menu shell:
 * - Pixel-accurate Stitch Home (3D interactive mini-island + fruit preview), Dock, and Match Results
 * - Scroll-position preservation on same-page reactive refreshes & 220ms surface-enter transitions on page switch
 * - Animated Result stars pop-in & smooth score count-up
 */
export class MenuScreensView {
    public readonly startRoot: Node;
    public readonly endRoot: Node;
    public playButtonNode!: Node;
    public restartButtonNode!: Node;
    public prevFruitButtonNode!: Node;
    public nextFruitButtonNode!: Node;

    private _page: MenuPageId = 'home';
    private _catalog: readonly FruitTheme[] = FRUIT_THEMES;
    private _atlas: FruitPortraitAtlas | null = null;
    private _previewStage: FruitPreviewStage | null = null;
    private _selectedId: string;
    private _inspectedFruitId: string;
    private _state: HomeHubState;
    private _end: EndScreenStats | null = null;
    private _previewFrame: SpriteFrame | null = null;
    private _guideStep = 0;
    private _editingName = false;
    private _lastDay = 0;
    private _timer = 0;

    private _activeScrollView: ScrollView | null = null;
    private readonly _scrollOffsets = new Map<MenuPageId, number>();

    // Animated Result count-up state
    private _endCountElapsed = 0;
    private _endPercentLabel: Label | null = null;
    private _endPercentTarget = 0;
    private _endTotalLabel: Label | null = null;
    private _endTotalTarget = 0;

    constructor(
        private readonly _canvas: Node,
        id: string,
        best: number,
        private readonly _callbacks: MenuCallbacks,
        private readonly _store: PlayerProgressStore
    ) {
        this._selectedId = id;
        this._inspectedFruitId = id === RANDOM_FRUIT_ID ? 'strawberry' : id;
        this._state = {
            modeId: _store.selectedModeId,
            islandId: _store.selectedIslandId,
            coins: _store.points,
            gems: 0,
            bestPercent: best,
            startBigger: false,
            unlockedCount: 2,
            totalFruits: 10,
        };
        this.startRoot = UIBuilder.createUINode('StartScreenRoot', _canvas);
        UIBuilder.stretchFull(this.startRoot);
        this.startRoot.addComponent(BlockInputEvents);
        this.endRoot = UIBuilder.createUINode('EndScreenRoot', _canvas);
        UIBuilder.stretchFull(this.endRoot);
        this.endRoot.addComponent(BlockInputEvents);
        this.endRoot.active = false;
        this._render(false);
    }

    public get page(): MenuPageId {
        return this._page;
    }
    public get isHome(): boolean {
        return this._page === 'home';
    }
    public get isEditingName(): boolean {
        return this._editingName;
    }
    public get inspectedFruitId(): string {
        return this._inspectedFruitId;
    }

    public navigate(page: MenuPageId): void {
        const changed = page !== this._page;
        this._saveCurrentScroll();
        this._editingName = false;
        this._page = page;
        if (page === 'fruits') {
            this._store.markFruitsSeen();
            if (this._selectedId !== RANDOM_FRUIT_ID) {
                this._inspectedFruitId = this._selectedId;
            }
        }
        this.startRoot.active = true;
        this.endRoot.active = false;
        this._render(changed);
        this._callbacks.onPageChanged?.(page, this._inspectedFruitId);
    }

    public back(): boolean {
        if (this.startRoot.active && this._page !== 'home') {
            this.navigate('home');
            return true;
        }
        return false;
    }

    public setCatalog(themes: readonly FruitTheme[]): void {
        const order = ['strawberry', 'orange', 'watermelon', 'grape', 'pineapple', 'apple', 'lemon', 'blueberry', 'peach', 'pear'];
        this._catalog = themes.slice().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        if (this.startRoot.active) this._render(false);
    }

    public setAtlas(atlas: FruitPortraitAtlas): void {
        this._atlas = atlas;
        this.refreshLayout();
    }

    public setPreviewStage(stage: FruitPreviewStage): void {
        this._previewStage = stage;
        this.setPreviewTexture(stage.renderTexture);
        if (this.startRoot.active) this._render(false);
    }

    public setPreviewTexture(texture: RenderTexture): void {
        this._previewFrame?.destroy();
        this._previewFrame = new SpriteFrame();
        this._previewFrame.texture = texture;
        this._previewFrame.flipUVY = false;
    }

    public setAvailableFruits(_themes: readonly FruitTheme[], selectedId?: string): void {
        if (selectedId) {
            this._selectedId = selectedId;
            if (selectedId !== RANDOM_FRUIT_ID) this._inspectedFruitId = selectedId;
        }
    }

    public updateHomeState(state: HomeHubState): void {
        this._state = state;
        if (this.startRoot.active) this._render(false);
    }

    public highlightSelectedFruit(id: string): void {
        this._selectedId = id;
        if (id !== RANDOM_FRUIT_ID) this._inspectedFruitId = id;
        if (this.startRoot.active) this._render(false);
    }

    public cycleFruit(delta: number): string {
        const choices = this._catalog.filter((f) => this._store.isFruitUnlocked(f.id)).map((f) => f.id);
        if (choices.length === 0) return this._selectedId;
        const index = Math.max(0, choices.indexOf(this._selectedId));
        this._selectedId = choices[(index + (delta % choices.length) + choices.length) % choices.length];
        this._inspectedFruitId = this._selectedId;
        this._callbacks.onSelectFruit(this._selectedId);
        return this._selectedId;
    }

    public showStart(_best: number): void {
        this._end = null;
        this.navigate('home');
    }

    public hideAll(): void {
        this.startRoot.active = this.endRoot.active = false;
    }

    public showEndScreen(stats: EndScreenStats): void {
        this._end = stats;
        this.startRoot.active = false;
        this.endRoot.active = true;
        this._renderEnd();
    }

    public refreshLayout(): void {
        if (this.startRoot.active) this._render(false);
        if (this.endRoot.active && this._end) this._renderEnd();
    }

    public update(dt: number): void {
        if (this.endRoot.active && this._end && this._endCountElapsed < 0.72) {
            this._endCountElapsed = Math.min(0.72, this._endCountElapsed + dt);
            const t = 1 - Math.pow(1 - this._endCountElapsed / 0.72, 3);
            if (this._endPercentLabel && this._endPercentLabel.isValid) {
                this._endPercentLabel.string = `${Math.round(this._endPercentTarget * t)}%`;
            }
            if (this._endTotalLabel && this._endTotalLabel.isValid) {
                this._endTotalLabel.string = `+${Math.round(this._endTotalTarget * t)}`;
            }
        }
        this._timer += dt;
        if (this._timer < 1 || !this.startRoot.active) return;
        this._timer = 0;
        if (this._store.refreshDay() || this._lastDay !== this._store.daily.day) this._render(false);
    }

    private _saveCurrentScroll(): void {
        if (this._activeScrollView && this._activeScrollView.isValid) {
            const off = this._activeScrollView.getScrollOffset();
            if (off && Number.isFinite(off.y)) {
                this._scrollOffsets.set(this._page, Math.max(0, off.y));
            }
        }
    }

    private _clear(root: Node): void {
        for (const child of root.children.slice()) {
            child.active = false;
            child.removeFromParent();
            child.destroy();
        }
    }

    private _metrics(): ResponsiveMetrics {
        return ResponsiveLayout.getMetrics(this._canvas.getComponent(UITransform));
    }

    private _portrait(parent: Node, id: string, x: number, y: number, size: number): Node {
        if (this._atlas && id !== RANDOM_FRUIT_ID) {
            return this._atlas.addPortrait(parent, id, x, y, size);
        }
        if (this._previewFrame) {
            const n = UIBuilder.createUINode('HeroPreview', parent, size, size);
            n.setPosition(x, y);
            const s = n.addComponent(Sprite);
            s.sizeMode = Sprite.SizeMode.CUSTOM;
            s.spriteFrame = this._previewFrame;
            return n;
        }
        return A.icon(parent, 'fruit', x, y, size * 0.7, getFruitThemeById(id).hexCss);
    }

    private _changed(notices: UnlockedFruitNotice[] = []): void {
        this._saveCurrentScroll();
        this._render(false);
        this._callbacks.onProgressChanged?.(notices);
    }

    private _render(animateEnter: boolean): void {
        this._saveCurrentScroll();
        this._activeScrollView = null;
        this._clear(this.startRoot);
        this._store.refreshDay();
        this._lastDay = this._store.daily.day;

        const m = this._metrics();
        // Centered Stitch column (max 440px on wide desktop so proportions stay balanced & arcade-crisp)
        const w = Math.min(440, m.width - m.safeLeft - m.safeRight - 28);
        A.background(this.startRoot, m.width + 4, m.height + 4);
        this._header(this.startRoot, m, w);

        const bodyHolder = UIBuilder.createUINode('PageSurfaceHolder', this.startRoot, m.width, m.height);

        if (this._page === 'home') {
            this._home(bodyHolder, m, w);
        } else {
            const ctx = this._buildCollectionContext();
            const topY = m.height / 2 - m.safeTop;
            const bottomClearance = this._page === 'profile' ? m.safeBottom + 86 : m.safeBottom + 98;
            let contentTop = topY - 70;

            // Banner pills matching Stitch exactly (Streak & Profile skip redundant banners!)
            if (this._page === 'maps') {
                const b = A.card(bodyHolder, 'PageTitle', 0, topY - 90, w, 40, C.purple, C.white, 20, C.purpleDark, -4);
                A.text(b, 'Title', 'Chọn vùng đất trái cây để chinh phục!', 0, 0, 16, C.white, w - 24);
                contentTop = topY - 120;
            } else if (this._page === 'fruits') {
                const owned = this._catalog.filter((f) => this._store.isFruitUnlocked(f.id)).length;
                const b = A.card(bodyHolder, 'PageTitle', 0, topY - 88, w, 40, C.purple, C.white, 20, C.purpleDark, -4);
                A.icon(b, 'eco', -w / 2 + 24, 0, 20, C.lime);
                A.text(b, 'Title', 'Trái cây nhiệt đới', -14, 0, 17, C.white, w - 120, L);
                A.text(b, 'CollectionCount', `${owned}/${this._catalog.length}`, w / 2 - 36, 0, 17, C.yellow, 60, R);
                const inspectH = m.isCompact ? 122 : 148;
                MenuCollectionPages.renderFruitInspectStage(bodyHolder, w, topY - 118 - inspectH / 2, inspectH, ctx);
                contentTop = topY - 128 - inspectH;
            } else if (this._page === 'upgrades') {
                const b = A.card(bodyHolder, 'PageTitle', 0, topY - 90, w, 40, C.purple, C.white, 20, C.purpleDark, -4);
                A.icon(b, 'eco', -w / 2 + 24, 0, 20, C.lime);
                A.text(b, 'Title', 'Dùng Điểm nâng cấp', -18, 0, 17, C.white, w - 130, L);
                A.text(b, 'FreeTag', 'Miễn phí', w / 2 - 44, 0, 13, C.yellow, 72, R);
                contentTop = topY - 120;
            } else if (this._page === 'modes') {
                const b = A.card(bodyHolder, 'PageTitle', 0, topY - 90, w, 40, C.purple, C.white, 20, C.purpleDark, -4);
                A.text(b, 'Title', 'Chọn chế độ chơi', 0, 0, 18, C.white, w - 24);
                contentTop = topY - 120;
            } else if (this._page === 'guide') {
                const b = A.card(bodyHolder, 'PageTitle', 0, topY - 90, w, 40, C.purple, C.white, 20, C.purpleDark, -4);
                A.text(b, 'Title', 'Cùng khám phá Fruitopia!', 0, 0, 18, C.white, w - 24);
                contentTop = topY - 120;
            }

            const viewportBottom = -m.height / 2 + bottomClearance;
            const viewportH = Math.max(170, contentTop - viewportBottom);
            const fruitRows = Math.ceil(this._catalog.length / 3);
            const contentH =
                this._page === 'maps'
                    ? 612
                    : this._page === 'fruits'
                      ? fruitRows * 148 + 20
                      : this._page === 'streak'
                        ? 580
                        : this._page === 'upgrades'
                          ? 590
                          : this._page === 'profile'
                            ? 752
                            : this._page === 'modes'
                              ? 590
                              : 420;

            const { scrollView, content } = A.createScrollView(
                bodyHolder,
                w + 10,
                viewportH,
                viewportBottom + viewportH / 2,
                contentH
            );
            this._activeScrollView = scrollView;

            if (this._page === 'maps') MenuCollectionPages.renderMaps(content, w, ctx);
            else if (this._page === 'fruits') MenuCollectionPages.renderFruitsGrid(content, w, ctx);
            else if (this._page === 'streak') MenuCollectionPages.renderStreak(content, w, ctx);
            else if (this._page === 'upgrades') MenuCollectionPages.renderUpgrades(content, w, ctx);
            else if (this._page === 'profile') MenuCollectionPages.renderProfile(content, w, ctx);
            else if (this._page === 'modes') MenuCollectionPages.renderModes(content, w, ctx);
            else if (this._page === 'guide') MenuCollectionPages.renderGuide(content, w, ctx);

            // Preserve scroll offset smoothly when updating the same page
            if (!animateEnter) {
                const savedY = this._scrollOffsets.get(this._page) ?? 0;
                if (savedY > 0) {
                    scrollView.scrollToOffset(new Vec2(0, savedY), 0);
                }
            } else {
                this._scrollOffsets.set(this._page, 0);
            }
        }

        if (animateEnter) {
            A.animateSurfaceEnter(bodyHolder);
        }

        if (this._page === 'profile') {
            A.button(
                this.startRoot,
                'ProfileBackHome',
                'Về sảnh chính',
                0,
                -m.height / 2 + m.safeBottom + 42,
                w,
                52,
                () => this.navigate('home'),
                C.yellow,
                C.ink,
                true,
                { border: C.cocoa, lip: C.cocoa, radius: 18, icon: 'home', iconColor: C.cocoa, fontSize: 18 }
            );
        } else {
            this._dock(m, w);
        }
    }

    private _buildCollectionContext(): CollectionPageContext {
        return {
            store: this._store,
            catalog: this._catalog,
            selectedFruitId: this._selectedId,
            inspectedFruitId: this._inspectedFruitId,
            atlas: this._atlas,
            previewFrame: this._previewFrame,
            previewStage: this._previewStage,
            guideStep: this._guideStep,
            addPortrait: (parent, id, x, y, size) => this._portrait(parent, id, x, y, size),
            onSelectFruit: (id) => {
                this._selectedId = id;
                this._inspectedFruitId = id;
                this._callbacks.onSelectFruit(id);
                this._callbacks.onPageChanged?.(this._page, id);
                this._changed();
            },
            onInspectFruit: (id) => {
                this._inspectedFruitId = id;
                this._callbacks.onPageChanged?.(this._page, id);
                this._render(false);
            },
            onSelectMode: (modeId, shape) => this._callbacks.onSelectMode?.(modeId, shape),
            onPlay: () => this._callbacks.onPlay(),
            onNavigate: (page) => this.navigate(page),
            onChanged: (notices) => this._changed(notices),
            onEditingNameChange: (editing) => {
                this._editingName = editing;
            },
            onAdvanceGuide: () => {
                if (this._guideStep === 2) {
                    this._guideStep = 0;
                    this.navigate('home');
                } else {
                    this._guideStep++;
                    this._render(false);
                }
            },
        };
    }

    private _header(parent: Node, m: ResponsiveMetrics, w: number): void {
        const y = m.height / 2 - m.safeTop - 36;
        A.iconButton(
            parent,
            this._page === 'home' ? 'OpenProfile' : 'BackHome',
            this._page === 'home' ? 'face' : 'back',
            -w / 2 + 22,
            y,
            () => this.navigate(this._page === 'home' ? 'profile' : 'home')
        );

        if (this._page === 'profile') {
            // Exact Stitch Profile header: centered purple pill title, no points bar
            A.pill(parent, 'ProfileHeaderTitle', 'Hồ sơ người chơi', 0, y, 210, 38, C.purple, C.white, C.white, C.navy, undefined, undefined, 18);
            return;
        }

        const points = A.card(parent, 'PointsBalance', 0, y, 148, 36, C.purple, C.white, 18, C.navyDark, -3);
        const starDisk = A.card(points, 'PointsStarDisk', -53, 0, 24, 24, C.yellow, C.purple, 12, '', 0, 1.5);
        A.icon(starDisk, 'star', 0, 0, 14, C.ink);
        A.text(points, 'PointsCount', `${this._store.points.toLocaleString('vi-VN')} Điểm`, 13, 0, 14, C.white, 108);

        if (this._page === 'home') {
            A.iconButton(parent, 'OpenSettings', 'settings', w / 2 - 22, y, () => this._callbacks.onOpenSettings?.());
        }
    }

    /** Exact Stitch Home screen (`fruitopia_trang_ch`) with interactive 3D mini-island + animated fruit! */
    private _home(parent: Node, m: ResponsiveMetrics, width: number): void {
        const subY = m.height / 2 - m.safeTop - 84;
        // Brand pill (left) + Active Streak pill with flame icon (right)
        const brand = A.card(parent, 'FruitopiaBrand', -width / 2 + 66, subY, 132, 34, C.white, C.purple, 17, C.navy, -3);
        A.icon(brand, 'crown', -44, 0, 19, C.yellow);
        A.text(brand, 'Brand', 'Fruitopia', 13, 0, 18, C.purple, 88);

        A.button(
            parent,
            'OpenStreak',
            `Chuỗi ${this._store.streakDays} ngày • x${this._store.streakMultiplier}`,
            width / 2 - 86,
            subY,
            172,
            34,
            () => this.navigate('streak'),
            C.orange,
            C.ink,
            true,
            { border: C.purple, lip: C.navy, radius: 17, icon: 'flame', iconColor: C.ink, fontSize: 12 }
        );

        const top = m.height / 2 - m.safeTop - 110;
        const bottom = -m.height / 2 + m.safeBottom + 106;
        const availH = Math.max(300, top - bottom);
        const cy = (top + bottom) / 2;
        const w = Math.min(358, width);
        const scale = availH < 430 ? Math.max(0.76, availH / 435) : 1;

        const stage = UIBuilder.createUINode('HomeStage', parent, w, 424);
        stage.setPosition(0, cy);
        stage.setScale(scale, scale, 1);

        const world = getWorld(this._store.selectedWorldId);
        const best = this._store.getWorldBest(world.id);

        // 1. World Name Pill + Stitch Framed Progress Bar with Flag Badge
        A.pill(stage, 'WorldName', world.name, 0, 188, Math.min(w - 60, 210), 34, C.purple, C.white, C.white, C.navyDark, undefined, undefined, 19);
        A.framedProgress(stage, 'HomeWorldProgress', 0, 144, w - 18, best / 100, world.color, `${best.toFixed(0)}%`, C.pink);

        // 2. Live 3D Interactive Mini-Island + Animated Fruit Showcase (1:1 square Sprite = zero stretch distortion!)
        const showcaseW = w - 16;
        const showcaseH = 212;
        const preview = A.card(stage, 'IslandShowcase', 0, 8, showcaseW, showcaseH, C.sky, C.white, 24, C.navy, -6, 2.5);
        if (this._previewFrame) {
            const squareSize = Math.min(showcaseW - 12, showcaseH + 10);
            const sprNode = UIBuilder.createUINode('Home3DPreview', preview, squareSize, squareSize);
            sprNode.setPosition(0, 8);
            const spr = sprNode.addComponent(Sprite);
            spr.sizeMode = Sprite.SizeMode.CUSTOM;
            spr.spriteFrame = this._previewFrame;
        } else {
            A.island(preview, world.id, 0, -24, showcaseW - 40, 144);
            this._portrait(preview, this._selectedId, 0, 26, 128);
        }
        A.bindPreviewDrag(preview, this._previewStage);

        // Subtle 360° badge top-right + compact left/right fruit switch chevrons
        const cue = A.card(preview, 'RotateCue3D', showcaseW / 2 - 42, showcaseH / 2 - 20, 68, 22, C.purple, C.white, 11, '', 0, 1.5);
        A.icon(cue, 'rotate3d', -21, 0, 13, C.yellow);
        A.text(cue, 'RotateCueLabel', 'Xoay 3D', 9, 0, 10, C.white, 46);

        this.prevFruitButtonNode = A.iconButton(
            preview,
            'PrevFruitBtn',
            'chevronLeft',
            -showcaseW / 2 + 24,
            6,
            () => this.cycleFruit(-1),
            C.white,
            C.purple,
            34
        );
        this.nextFruitButtonNode = A.iconButton(
            preview,
            'NextFruitBtn',
            'chevronRight',
            showcaseW / 2 - 24,
            6,
            () => this.cycleFruit(1),
            C.white,
            C.purple,
            34
        );

        // 3. Overlapping Active Fruit Chip with circular avatar portrait (exact Stitch!)
        const fruit =
            this._selectedId === RANDOM_FRUIT_ID
                ? 'Ngẫu nhiên'
                : getFruitThemeById(this._selectedId, this._catalog).shortLabel;
        const chipW = Math.min(w - 28, 276);
        const chip = A.button(
            stage,
            'ChooseFruit',
            '',
            0,
            -98,
            chipW,
            40,
            () => this.navigate('fruits'),
            C.white,
            C.ink,
            true,
            { border: C.purple, lip: C.navy, radius: 20 }
        );
        const chipAvatar = A.card(chip, 'ChipAvatarRing', -chipW / 2 + 22, 0, 30, 30, C.cream, C.purple, 15, '', 0, 1.5);
        this._portrait(chipAvatar, this._selectedId, 0, 1, 26);
        A.text(chip, 'ChooseFruitText', `${fruit} • Tốc độ Cấp ${this._store.profile.upgrades.speed}`, 16, 0, 13, C.ink, chipW - 54);

        // 4. Points Boost Squircle Button with leading star icon & 2-line hierarchy
        const boostW = Math.min(w - 58, 252);
        const canBoost = this._store.points >= START_BIGGER_POINT_COST;
        const armed = this._state.startBigger;
        const boostBtn = A.button(
            stage,
            'StartBiggerBtn',
            '',
            0,
            -164,
            boostW,
            56,
            () => this._callbacks.onToggleStartBigger?.(),
            armed ? C.lime : C.green,
            armed ? C.ink : C.white,
            canBoost,
            { border: C.cocoa, lip: C.cocoa, radius: 20 }
        );
        A.icon(boostBtn, 'star', -boostW / 2 + 30, 0, 24, armed ? C.ink : C.yellow);
        A.text(
            boostBtn,
            'BoostCaption',
            armed ? 'Đã bật Khởi đầu x3!' : 'Khởi đầu x3 Lớn hơn',
            14,
            11,
            11,
            armed ? C.ink : C.white,
            boostW - 64,
            L,
            16
        );
        A.text(
            boostBtn,
            'BoostCost',
            armed ? 'Chạm để hủy · 150 Điểm' : 'Dùng 150 Điểm',
            14,
            -10,
            18,
            armed ? C.ink : C.white,
            boostW - 64,
            L,
            24
        );
    }

    /** Bottom Cream Navigation Dock matching Stitch rounded-square icons + overlapping center Play squircle! */
    private _dock(m: ResponsiveMetrics, contentW: number): void {
        const h = 86 + m.safeBottom;
        const y = -m.height / 2 + h / 2;
        const dock = A.card(this.startRoot, 'NavigationDock', 0, y, m.width + 4, h, C.cream, C.cocoa, 0, '', 0, 2);
        const w = Math.min(contentW + 20, m.width - m.safeLeft - m.safeRight - 12);
        const spacing = w / 5;

        const tabs: { page: MenuPageId; label: string; icon: string; color: string; dot?: boolean }[] = [
            { page: 'maps', label: 'Bản đồ', icon: 'map', color: C.deep },
            { page: 'fruits', label: 'Trái cây', icon: 'fruit', color: C.pink, dot: this._store.hasUnseenFruitUnlock },
            { page: 'home', label: 'Chơi ngay', icon: this._page === 'home' ? 'play' : 'home', color: C.cocoa },
            { page: 'streak', label: 'Chuỗi', icon: 'flame', color: C.orange, dot: this._store.hasClaimableStreakOrMission() },
            { page: 'upgrades', label: 'Nâng cấp', icon: 'bolt', color: C.green, dot: this._store.canAffordAnyUpgrade() },
        ];

        tabs.forEach((tab, i) => {
            const x = (i - 2) * spacing;
            const active = this._page === tab.page;
            if (i === 2) {
                const play = A.button(
                    dock,
                    this._page === 'home' ? 'PlayNowBtn' : 'DockHome',
                    '',
                    x,
                    18 + m.safeBottom / 2,
                    78,
                    78,
                    () => (this._page === 'home' ? this._callbacks.onPlay() : this.navigate('home')),
                    C.yellow,
                    C.cocoa,
                    true,
                    { border: C.cocoa, lip: C.cocoa, radius: 22 }
                );
                A.icon(play, tab.icon, this._page === 'home' ? 2 : 0, 0, 38, C.cocoa);
                A.leafSproutBadge(play, 30, 34, 26);
                this.playButtonNode = play;
            } else {
                const b = A.button(
                    dock,
                    'Tab_' + tab.page,
                    '',
                    x,
                    8 + m.safeBottom / 2,
                    44,
                    44,
                    () => this.navigate(tab.page),
                    active ? C.yellow : C.white,
                    C.cocoa,
                    true,
                    { border: C.cocoa, lip: C.cocoa, radius: 13 }
                );
                A.icon(b, tab.icon, 0, 0, 24, tab.color);
                if (tab.dot && !active) {
                    A.badgeDot(b, 18, 18, 12);
                }
                A.text(
                    dock,
                    'TabLabel_' + tab.page,
                    tab.label,
                    x,
                    -26 + m.safeBottom / 2,
                    11,
                    active ? C.purple : C.cocoa,
                    spacing - 2,
                    Label.HorizontalAlign.CENTER,
                    18
                );
            }
        });
    }

    /** Exact Stitch Match Result screen (`fruitopia_k_t_qu_tr_n_u`) with animated stars & count-up! */
    private _renderEnd(): void {
        this._clear(this.endRoot);
        const e = this._end!;
        const m = this._metrics();
        const w = Math.min(430, m.width - m.safeLeft - m.safeRight - 28);
        const world = getWorld(this._store.selectedWorldId);
        A.background(this.endRoot, m.width + 4, m.height + 4);

        const top = m.height / 2 - m.safeTop;
        const stars = e.isVictory || e.peakPercent >= 50 ? 3 : e.peakPercent >= 25 ? 2 : 1;
        const starTilts = [7, 0, -7];
        for (let i = 0; i < 3; i++) {
            const sz = i === 1 ? 54 : 44;
            const sy = top - (i === 1 ? 38 : 44);
            const st = A.circleBadge(
                this.endRoot,
                'ResultStar_' + i,
                'star',
                (i - 1) * 56,
                sy,
                sz,
                i < stars ? C.yellow : C.muted,
                C.cocoa,
                C.cocoa,
                C.cocoa,
                14,
                starTilts[i]
            );
            st.setScale(0.2, 0.2, 1);
            tween(st)
                .delay(0.08 * i)
                .to(0.28, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
                .start();
        }

        // White pill title + Purple map/rank pill (exact Stitch!)
        const headline = e.isVictory ? 'Chinh phục đảo!' : e.peakPercent >= 30 ? 'Quá tuyệt vời!' : 'Thử lại nhé!';
        A.pill(this.endRoot, 'ResultTitle', headline, 0, top - 98, Math.min(w - 20, 260), 46, C.white, C.cocoa, C.cocoa, C.cocoa, undefined, undefined, 25);
        A.pill(this.endRoot, 'ResultMapRank', `${world.name} • Hạng ${e.rank ?? 1}`, 0, top - 138, Math.min(w - 50, 210), 26, C.purple, C.white, C.white, C.navy, undefined, undefined, 12);

        const unlocked = e.summary?.newlyUnlocked ?? [];
        const hasCombo = (e.summary?.comboPoints ?? 0) > 0;
        const hasChest = (e.summary?.chestPoints ?? 0) > 0;
        const rewardCardH = 128 + (hasCombo ? 24 : 0) + (hasChest ? 24 : 0);
        const bodyH = 196 + rewardCardH + (unlocked.length ? 84 : 16);

        const vh = Math.max(190, m.height - m.safeTop - m.safeBottom - 246);
        const body = A.scroll(this.endRoot, w + 10, vh, top - 164 - vh / 2, bodyH);

        // 1. Territory & Train/Streak Summary Card
        const card = A.card(body, 'ResultTerritory', 0, -96, w, 180, C.white, C.cocoa, 22, C.cocoa, -5);
        A.island(card, world.id, -w / 2 + 60, 32, 92, 76);
        const rx = -w / 2 + 118;
        const rw = w - 132;
        A.text(card, 'TerritoryCaption', 'Vùng đất đã chiếm', rx + rw / 2, 58, 12, C.cocoaSoft, rw, L);
        this._endPercentTarget = Math.round(e.peakPercent);
        this._endPercentLabel = A.text(card, 'TerritoryResultPercent', `${this._endPercentTarget}%`, rx + 42, 27, 34, C.pink, 88, L, 44);
        const delta = Math.max(0, e.peakPercent - (e.summary?.previousBest ?? e.bestPercent));
        if (delta > 0) {
            A.pill(card, 'RecordDelta', `+${delta.toFixed(0)}%`, rx + 114, 28, 56, 22, C.green, C.white, C.green, '', undefined, undefined, 11);
        } else {
            A.text(card, 'RecordDelta', 'Kỷ lục ' + Math.round(e.bestPercent) + '%', rx + 126, 28, 11, C.cocoaSoft, 84, L);
        }
        A.progress(card, 'ResultProgress', rx + rw / 2, -2, rw, e.peakPercent / 100, C.pink, 13, C.creamHigh, C.cocoa);

        A.divider(card, 0, -24, w - 28, C.mutedStroke);

        // Two cream sub-cards: Đoàn tàu & Chuỗi ngày
        const subW = (w - 36) / 2;
        const sub1 = A.card(card, 'TrainSubCard', -subW / 2 - 5, -56, subW, 48, C.cream, C.mutedStroke, 14, '', 0, 1.5);
        A.circleBadge(sub1, 'TrainIcon', 'train', -subW / 2 + 24, 0, 32, C.yellow, C.cocoa, C.cocoa, '');
        A.text(sub1, 'TrainCaption', 'Đoàn tàu', 16, 10, 10, C.cocoaSoft, subW - 50, L, 14);
        A.text(sub1, 'TrainResult', `+${e.trainRecruited ?? e.kills} bạn`, 16, -9, 15, C.ink, subW - 50, L, 20);

        const sub2 = A.card(card, 'StreakSubCard', subW / 2 + 5, -56, subW, 48, C.cream, C.mutedStroke, 14, '', 0, 1.5);
        A.circleBadge(sub2, 'StreakIcon', 'flame', -subW / 2 + 24, 0, 32, C.orange, C.ink, C.cocoa, '');
        A.text(sub2, 'StreakCaption', 'Chuỗi ngày', 16, 10, 10, C.cocoaSoft, subW - 50, L, 14);
        A.text(sub2, 'StreakResult', `x${e.summary?.multiplier ?? this._store.streakMultiplier} Điểm`, 16, -9, 15, C.ink, subW - 50, L, 20);

        // 2. Points Breakdown Card
        const rewardY = -200 - rewardCardH / 2;
        const reward = A.card(body, 'ResultRewards', 0, rewardY, w, rewardCardH, C.cream, C.cocoa, 22, C.cocoa, -5);
        const rows: { label: string; value: number; color: string }[] = [
            { label: 'Điểm trận đấu', value: e.summary?.basePoints ?? e.coinsEarned ?? 0, color: C.ink },
        ];
        if (hasCombo) {
            rows.push({ label: `Thưởng Combo (x${e.summary?.maxComboStreak ?? 0})`, value: e.summary!.comboPoints, color: C.orange });
        }
        rows.push({
            label: `Thưởng Chuỗi ${e.summary?.streakDays ?? this._store.streakDays} ngày`,
            value: e.summary?.streakBonus ?? 0,
            color: C.green,
        });
        if (hasChest) {
            rows.push({ label: 'Quà rương', value: e.summary!.chestPoints, color: C.purple });
        }
        rows.forEach((r, idx) => {
            const ry = rewardCardH / 2 - 22 - idx * 24;
            A.text(reward, 'RewardLabel_' + idx, r.label, -36, ry, 13, r.color === C.ink ? C.cocoaSoft : r.color, w - 114, L);
            A.text(reward, 'RewardValue_' + idx, `+${r.value} Điểm`, w / 2 - 58, ry, 14, r.color, 96, R);
        });

        A.divider(reward, 0, -rewardCardH / 2 + 48, w - 28, C.mutedStroke);
        A.text(reward, 'TotalLabel', 'Quà nhận được', -w / 2 + 86, -rewardCardH / 2 + 24, 17, C.cocoa, 150, L);
        const totalPill = A.card(reward, 'TotalEarnedPill', w / 2 - 64, -rewardCardH / 2 + 24, 102, 34, C.yellow, C.cocoa, 17, C.cocoa, -2);
        A.icon(totalPill, 'star', -33, 0, 17, C.ink);
        this._endTotalTarget = e.summary?.pointsEarned ?? e.coinsEarned ?? 0;
        this._endTotalLabel = A.text(totalPill, 'TotalEarned', `+${this._endTotalTarget}`, 10, 0, 17, C.ink, 68);
        this._endCountElapsed = 0;

        // 3. Unlocked Fruit Banner (when unlocked)
        if (unlocked.length) {
            const firstTheme = getFruitThemeById(unlocked[0].fruitId, this._catalog);
            const bannerY = rewardY - rewardCardH / 2 - 44;
            const banner = A.button(
                body,
                'ResultNewFruit',
                '',
                0,
                bannerY,
                w,
                64,
                () => {
                    this._callbacks.onBackToMenu();
                    this.navigate('fruits');
                },
                C.green,
                C.white,
                true,
                { border: C.cocoa, lip: C.cocoa, radius: 18 }
            );
            const pBox = A.card(banner, 'UnlockBannerThumb', -w / 2 + 34, 0, 44, 44, C.cream, C.white, 12, '', 0, 2);
            this._portrait(pBox, firstTheme.id, 0, 1, 38);
            A.text(banner, 'UnlockBannerTop', 'MỞ QUÀ MỚI!', 12, 12, 10, C.yellow, w - 120, L, 15);
            A.text(banner, 'UnlockBannerName', `Nhận ${firstTheme.displayName}`, 12, -9, 16, C.white, w - 120, L, 22);
            A.icon(banner, 'arrowRight', w / 2 - 26, 0, 20, C.white);
        }

        // Bottom 2 action buttons matching Stitch
        const fy = -m.height / 2 + m.safeBottom + 44;
        A.button(
            this.endRoot,
            'BackToMenuBtn',
            'Về sảnh',
            -w / 4 - 5,
            fy,
            w / 2 - 10,
            52,
            () => this._callbacks.onBackToMenu(),
            C.cream,
            C.cocoa,
            true,
            { border: C.cocoa, lip: C.cocoa, radius: 18, icon: 'home', iconColor: C.cocoa, fontSize: 16 }
        );
        this.restartButtonNode = A.button(
            this.endRoot,
            'RestartBtn',
            'Chơi lại',
            w / 4 + 5,
            fy,
            w / 2 - 10,
            52,
            () => this._callbacks.onRestart(),
            C.yellow,
            C.ink,
            true,
            { border: C.cocoa, lip: C.cocoa, radius: 18, icon: 'replay', iconColor: C.cocoa, fontSize: 17 }
        );
        A.leafSproutBadge(this.restartButtonNode, (w / 2 - 10) / 2 - 4, 24, 24);
    }

    public destroy(): void {
        this._previewFrame?.destroy();
        this.startRoot.destroy();
        this.endRoot.destroy();
    }
}
