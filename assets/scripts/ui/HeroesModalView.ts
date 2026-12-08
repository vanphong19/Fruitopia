import { Button, Color, Graphics, Label, Node, RenderTexture, Sprite, SpriteFrame, UITransform } from 'cc';
import { FruitTheme, RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { PlayerProgressStore } from '../data/PlayerProgressStore';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export interface HeroesModalCallbacks {
    onSelectFruit: (fruitId: string) => void;
    onFocusFruit?: (fruitId: string) => void;
    onUnlockFruit: (fruitId: string) => boolean;
    onUnlockFruitWithGems?: (fruitId: string) => boolean;
    onClose: () => void;
}

interface HeroTileSlot {
    root: Node;
    bg: Graphics;
    swatch: Graphics;
    nameLabel: Label;
    badgeBg: Graphics;
    badgeIconG: Graphics;
    badgeLabel: Label;
    fruitId: string;
}

const WHITE = new Color(255, 255, 255, 255);
const DARK_NAVY = new Color(26, 42, 78, 255);
const MUTED_SLATE = new Color(108, 124, 152, 255);
const TILES_PER_PAGE = 12; // 4 columns x 3 rows

/**
 * Paper.io 2-inspired Fruit Heroes / Skins Gallery modal:
 * - Live 3D preview medallion in HeroDetailBox showing the focused fruit
 * - Stylized vector fruit badges + crisp lock/check badges + dark-navy text on gold Coin tags
 * - Supports both Coin unlock and Gem quick-unlock for locked heroes
 * - Responsive scaling + full BlockInputEvents scrim
 */
export class HeroesModalView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _card: Node;
    private readonly _store: PlayerProgressStore;
    private readonly _callbacks: HeroesModalCallbacks;
    private readonly _subtitleLabel: Label;
    private readonly _coinsLabel: Label;
    private readonly _detailMedallionBg: Graphics;
    private readonly _detailPreviewSprite: Sprite;
    private _previewSpriteFrame: SpriteFrame | null = null;
    private readonly _detailTitle: Label;
    private readonly _detailSub: Label;
    private readonly _actionBtnNode: Node;
    private readonly _actionBtnLabel: Label;
    private readonly _gemUnlockBtnNode: Node;
    private readonly _gemUnlockBtnLabel: Label;
    private readonly _pageLabel: Label;
    private readonly _prevPageNode: Node;
    private readonly _nextPageNode: Node;
    private readonly _tiles: HeroTileSlot[] = [];

    private _catalog: FruitTheme[] = [];
    private _focusedId: string = RANDOM_FRUIT_ID;
    private _pageIndex: number = 0;

    private static readonly CARD_W = 396;
    private static readonly CARD_H = 548;

    constructor(canvasNode: Node, store: PlayerProgressStore, callbacks: HeroesModalCallbacks) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._store = store;
        this._callbacks = callbacks;

        this.root = UIBuilder.createUINode('HeroesModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        UIBuilder.attachModalBlocker(this.root, new Color(12, 26, 52, 174), callbacks.onClose);

        const cardW = HeroesModalView.CARD_W;
        const cardH = HeroesModalView.CARD_H;
        this._card = UIBuilder.createUINode('HeroesCard', this.root, cardW, cardH);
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

        // Header Banner
        const header = UIBuilder.createUINode('HeaderBar', this._card, cardW - 14, 56);
        header.setPosition(0, cardH * 0.5 - 35, 0);
        UIBuilder.drawRoundedPanel(header, {
            width: cardW - 14,
            height: 56,
            radius: 22,
            fillColor: new Color(36, 138, 248, 255),
        });

        const titleLbl = UIBuilder.createLabel('Title', header, 'FRUIT HEROES', 20, WHITE, {
            bold: true,
            outlineColor: new Color(18, 62, 136, 230),
            outlineWidth: 2.5,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 186,
            height: 26,
        });
        titleLbl.node.setPosition(-78, 8, 0);

        this._subtitleLabel = UIBuilder.createLabel('Sub', header, '3 / 10 UNLOCKED', 11, new Color(216, 240, 255, 255), {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 186,
            height: 18,
        });
        this._subtitleLabel.node.setPosition(-78, -13, 0);

        // Coins pill inside header
        const coinsPill = UIBuilder.createUINode('HeaderCoins', header, 88, 30);
        coinsPill.setPosition(76, 0, 0);
        UIBuilder.drawRoundedPanel(coinsPill, {
            width: 88,
            height: 30,
            radius: 14,
            fillColor: new Color(255, 206, 42, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
        });
        const hdrCoinIcon = UIBuilder.createUINode('HdrCoinIcon', coinsPill, 18, 18).addComponent(Graphics);
        hdrCoinIcon.node.setPosition(-28, 0, 0);
        UIIcons.drawCoin(hdrCoinIcon, 0, 0, 7.5);
        this._coinsLabel = UIBuilder.createLabel('CoinsVal', coinsPill, '100', 12, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 52,
            height: 20,
        });
        this._coinsLabel.node.setPosition(10, 0, 0);

        // Crisp circular vector close button (44x44 touch target)
        const closeBtn = UIBuilder.createUINode('CloseHeroesBtn', header, 44, 44);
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

        // Selected Hero Detail Banner with Live 3D Fruit Medallion
        const detailBox = UIBuilder.createUINode('HeroDetailBox', this._card, 364, 92);
        detailBox.setPosition(0, 152, 0);
        UIBuilder.drawRoundedPanel(detailBox, {
            width: 364,
            height: 92,
            radius: 18,
            fillColor: new Color(232, 242, 255, 255),
            strokeColor: new Color(184, 210, 242, 255),
            strokeWidth: 2,
        });

        const medallionNode = UIBuilder.createUINode('DetailMedallion', detailBox, 72, 72);
        medallionNode.setPosition(-138, 0, 0);
        this._detailMedallionBg = medallionNode.addComponent(Graphics);

        const previewSpNode = UIBuilder.createUINode('DetailPreviewSprite', medallionNode, 66, 66);
        const sp = previewSpNode.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        this._detailPreviewSprite = sp;

        this._detailTitle = UIBuilder.createLabel('DetailTitle', detailBox, 'RANDOM HERO', 15, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 158,
            height: 22,
        });
        this._detailTitle.node.setPosition(-14, 18, 0);

        this._detailSub = UIBuilder.createLabel('DetailSub', detailBox, 'Picks an unlocked fruit!', 10.5, MUTED_SLATE, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 162,
            height: 36,
            lineHeight: 15,
            overflow: Label.Overflow.SHRINK,
        });
        this._detailSub.node.setPosition(-12, -14, 0);

        // Primary action button (ACTIVE / BUY Coins)
        const actionBtn = UIBuilder.createPillButton(detailBox, {
            name: 'HeroActionBtn',
            label: 'ACTIVE',
            width: 98,
            height: 36,
            radius: 13,
            fillColor: new Color(46, 198, 96, 255),
            bottomLipColor: new Color(24, 138, 60, 255),
            fontSize: 12,
            onClick: () => this._handleActionClick(),
        });
        actionBtn.node.setPosition(122, 16, 0);
        this._actionBtnNode = actionBtn.node;
        this._actionBtnLabel = actionBtn.label;

        // Secondary Gem Quick-Unlock button (shown only for locked heroes)
        const gemBtn = UIBuilder.createPillButton(detailBox, {
            name: 'HeroGemUnlockBtn',
            label: '  3 GEMS',
            width: 98,
            height: 32,
            radius: 12,
            fillColor: new Color(34, 182, 248, 255),
            bottomLipColor: new Color(16, 118, 192, 255),
            fontSize: 11,
            onClick: () => this._handleGemUnlockClick(),
        });
        gemBtn.node.setPosition(122, -22, 0);
        const gemBtnIcon = UIBuilder.createUINode('GemBtnIcon', gemBtn.node, 16, 16).addComponent(Graphics);
        gemBtnIcon.node.setPosition(-33, 0, 0);
        UIIcons.drawGem(gemBtnIcon, 0, 0, 6.2);
        this._gemUnlockBtnNode = gemBtn.node;
        this._gemUnlockBtnLabel = gemBtn.label;
        this._gemUnlockBtnNode.active = false;

        // 4 x 3 Hero Grid
        const cols = 4;
        const tileW = 84;
        const tileH = 88;
        const gapX = 8;
        const gapY = 10;
        const startX = -((cols - 1) * (tileW + gapX)) * 0.5;
        const startY = 48;

        for (let i = 0; i < TILES_PER_PAGE; i++) {
            const col = i % cols;
            const row = Math.floor(i / cols);
            const tx = startX + col * (tileW + gapX);
            const ty = startY - row * (tileH + gapY);

            const tileNode = UIBuilder.createUINode(`HeroTile_${i}`, this._card, tileW, tileH);
            tileNode.setPosition(tx, ty, 0);
            const bg = tileNode.addComponent(Graphics);

            const swNode = UIBuilder.createUINode('Swatch', tileNode, 44, 44);
            swNode.setPosition(0, 12, 0);
            const swatch = swNode.addComponent(Graphics);

            const nameLabel = UIBuilder.createLabel('Name', tileNode, '', 10, DARK_NAVY, {
                bold: true,
                width: tileW - 8,
                height: 18,
                overflow: Label.Overflow.SHRINK,
            });
            nameLabel.node.setPosition(0, -25, 0);

            const badgeNode = UIBuilder.createUINode('Badge', tileNode, 42, 18);
            badgeNode.setPosition(20, 32, 0);
            const badgeBg = badgeNode.addComponent(Graphics);
            const badgeIconG = UIBuilder.createUINode('BadgeIcon', badgeNode, 16, 16).addComponent(Graphics);
            const badgeLabel = UIBuilder.createLabel('BadgeTxt', badgeNode, '', 9, DARK_NAVY, {
                bold: true,
                width: 38,
                height: 16,
                overflow: Label.Overflow.SHRINK,
            });

            const btn = tileNode.addComponent(Button);
            btn.transition = Button.Transition.SCALE;
            btn.zoomScale = 0.94;
            btn.duration = 0.08;
            const slotIndex = i;
            tileNode.on(Button.EventType.CLICK, () => this._onTileClicked(slotIndex));

            this._tiles.push({
                root: tileNode,
                bg,
                swatch,
                nameLabel,
                badgeBg,
                badgeIconG,
                badgeLabel,
                fruitId: '',
            });
        }

        // Bottom pagination / tip strip
        const prevPage = UIBuilder.createPillButton(this._card, {
            name: 'PrevHeroPage',
            label: '<',
            width: 44,
            height: 36,
            radius: 12,
            fillColor: new Color(72, 108, 168, 255),
            bottomLipColor: new Color(42, 68, 118, 255),
            fontSize: 16,
            onClick: () => {
                if (this._pageIndex > 0) {
                    this._pageIndex--;
                    this.refresh();
                }
            },
        });
        prevPage.node.setPosition(-136, -236, 0);
        this._prevPageNode = prevPage.node;

        this._pageLabel = UIBuilder.createLabel(
            'HeroPageLbl',
            this._card,
            'COMPLETE QUESTS OR BUY WITH COINS / GEMS',
            10.5,
            MUTED_SLATE,
            { bold: true, width: 280, height: 18, overflow: Label.Overflow.SHRINK }
        );
        this._pageLabel.node.setPosition(0, -236, 0);

        const nextPage = UIBuilder.createPillButton(this._card, {
            name: 'NextHeroPage',
            label: '>',
            width: 44,
            height: 36,
            radius: 12,
            fillColor: new Color(72, 108, 168, 255),
            bottomLipColor: new Color(42, 68, 118, 255),
            fontSize: 16,
            onClick: () => {
                const totalPages = Math.max(1, Math.ceil((this._catalog.length + 1) / TILES_PER_PAGE));
                if (this._pageIndex + 1 < totalPages) {
                    this._pageIndex++;
                    this.refresh();
                }
            },
        });
        nextPage.node.setPosition(136, -236, 0);
        this._nextPageNode = nextPage.node;

        this.refreshLayout();
        this.root.active = false;
    }

    public setPreviewTexture(renderTexture: RenderTexture): void {
        if (this._previewSpriteFrame) {
            this._previewSpriteFrame.destroy();
        }
        const sf = new SpriteFrame();
        sf.packable = false;
        sf.texture = renderTexture;
        sf.flipUVY = false;
        this._previewSpriteFrame = sf;
        this._detailPreviewSprite.spriteFrame = sf;
    }

    public setCatalog(catalog: readonly FruitTheme[]): void {
        this._catalog = catalog.slice();
        if (this.root.active) {
            this.refresh();
        }
    }

    public open(): void {
        this._focusedId = this._store.selectedFruitId;
        this._pageIndex = 0;
        this.refreshLayout();
        this.root.active = true;
        this._callbacks.onFocusFruit?.(this._focusedId);
        this.refresh();
    }

    public close(): void {
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public refreshLayout(): void {
        const m = ResponsiveLayout.getMetrics(this._canvasTransform);
        const s = ResponsiveLayout.getModalScale(m, HeroesModalView.CARD_W, HeroesModalView.CARD_H);
        this._card.setScale(s, s, 1);
    }

    public refresh(): void {
        const total = this._catalog.length;
        const unlockedCount = this._catalog.filter((f) => this._store.isFruitUnlocked(f.id)).length;
        this._subtitleLabel.string = `${unlockedCount} / ${total} UNLOCKED`;
        this._coinsLabel.string = `${this._store.coins}`;

        const entries: { id: string; label: string; color: Color; accent: Color; isRandom: boolean }[] = [
            {
                id: RANDOM_FRUIT_ID,
                label: 'RANDOM',
                color: new Color(108, 92, 231, 255),
                accent: new Color(168, 148, 255, 255),
                isRandom: true,
            },
            ...this._catalog.map((t) => ({
                id: t.id,
                label: t.displayName.toUpperCase(),
                color: new Color(t.territoryColor.r, t.territoryColor.g, t.territoryColor.b, 255),
                accent: new Color(t.trailColor.r, t.trailColor.g, t.trailColor.b, 255),
                isRandom: false,
            })),
        ];

        const totalPages = Math.max(1, Math.ceil(entries.length / TILES_PER_PAGE));
        this._pageIndex = Math.max(0, Math.min(totalPages - 1, this._pageIndex));
        const offset = this._pageIndex * TILES_PER_PAGE;
        const selectedId = this._store.selectedFruitId;

        for (let i = 0; i < TILES_PER_PAGE; i++) {
            const slot = this._tiles[i];
            const item = entries[offset + i];
            if (!item) {
                slot.root.active = false;
                slot.fruitId = '';
                continue;
            }
            slot.root.active = true;
            slot.fruitId = item.id;

            const unlocked = item.isRandom || this._store.isFruitUnlocked(item.id);
            const equipped = selectedId === item.id;
            const focused = this._focusedId === item.id;
            const rule = this._store.getUnlockRule(item.id);

            slot.bg.clear();
            const bgFill = unlocked
                ? new Color(
                      Math.round(item.color.r * 0.16 + 255 * 0.84),
                      Math.round(item.color.g * 0.16 + 255 * 0.84),
                      Math.round(item.color.b * 0.16 + 255 * 0.84),
                      255
                  )
                : new Color(224, 230, 240, 255);
            slot.bg.fillColor = bgFill;
            slot.bg.strokeColor = equipped
                ? new Color(40, 198, 92, 255)
                : focused
                  ? new Color(36, 138, 248, 255)
                  : new Color(202, 214, 232, 255);
            slot.bg.lineWidth = equipped || focused ? 3.5 : 2;
            UIBuilder.drawSafeRoundedPath(slot.bg, -42, -44, 84, 88, 16);
            slot.bg.fill();
            slot.bg.stroke();

            slot.swatch.clear();
            if (item.isRandom) {
                slot.swatch.fillColor = item.color;
                slot.swatch.strokeColor = WHITE;
                slot.swatch.lineWidth = 2.5;
                slot.swatch.circle(0, 0, 17);
                slot.swatch.fill();
                slot.swatch.stroke();
                UIIcons.drawStar(slot.swatch, 0, 0, 9.5, new Color(255, 224, 62, 255));
            } else {
                UIIcons.drawFruitBadge(slot.swatch, 0, 0, 17.5, item.color, item.accent, !unlocked);
                if (!unlocked) {
                    UIIcons.drawLock(slot.swatch, 0, -1, 6.5, WHITE);
                }
            }

            slot.nameLabel.string = item.label;
            slot.nameLabel.color = unlocked ? DARK_NAVY : MUTED_SLATE;

            slot.badgeBg.clear();
            slot.badgeIconG.clear();
            if (equipped) {
                slot.badgeBg.fillColor = new Color(40, 198, 92, 255);
                slot.badgeBg.strokeColor = WHITE;
                slot.badgeBg.lineWidth = 1.5;
                slot.badgeBg.circle(6, 0, 9.5);
                slot.badgeBg.fill();
                slot.badgeBg.stroke();
                UIIcons.drawCheck(slot.badgeIconG, 6, 0, 5.2, WHITE);
                slot.badgeLabel.string = '';
            } else if (unlocked) {
                slot.badgeLabel.string = '';
            } else {
                const price = rule ? rule.coinPrice : 150;
                slot.badgeBg.fillColor = new Color(255, 206, 42, 255);
                slot.badgeBg.strokeColor = WHITE;
                slot.badgeBg.lineWidth = 1.4;
                UIBuilder.drawSafeRoundedPath(slot.badgeBg, -18, -9, 38, 18, 7.5);
                slot.badgeBg.fill();
                slot.badgeBg.stroke();
                slot.badgeLabel.color = DARK_NAVY;
                slot.badgeLabel.string = `${price}C`;
            }
        }

        const showPaging = totalPages > 1;
        this._prevPageNode.active = showPaging;
        this._nextPageNode.active = showPaging;
        this._pageLabel.string = showPaging
            ? `PAGE ${this._pageIndex + 1} / ${totalPages}`
            : 'COMPLETE QUESTS OR BUY WITH COINS / GEMS!';

        this._refreshDetailBanner();
    }

    private _refreshDetailBanner(): void {
        const isRandom = this._focusedId === RANDOM_FRUIT_ID;
        const theme = this._catalog.find((t) => t.id === this._focusedId);
        const unlocked = isRandom || this._store.isFruitUnlocked(this._focusedId);
        const equipped = this._store.selectedFruitId === this._focusedId;
        const rule = this._store.getUnlockRule(this._focusedId);

        const col = isRandom
            ? new Color(108, 92, 231, 255)
            : theme
              ? new Color(theme.territoryColor.r, theme.territoryColor.g, theme.territoryColor.b, 255)
              : new Color(72, 162, 248, 255);

        const g = this._detailMedallionBg;
        g.clear();
        g.fillColor = unlocked
            ? new Color(
                  Math.round(col.r * 0.22 + 255 * 0.78),
                  Math.round(col.g * 0.22 + 255 * 0.78),
                  Math.round(col.b * 0.22 + 255 * 0.78),
                  255
              )
            : new Color(204, 214, 230, 255);
        g.strokeColor = unlocked ? col : new Color(148, 162, 184, 255);
        g.lineWidth = 3;
        g.circle(0, 0, 34);
        g.fill();
        g.stroke();

        this._detailTitle.string = isRandom
            ? 'RANDOM HERO'
            : (theme?.displayName.toUpperCase() ?? this._focusedId.toUpperCase());

        if (isRandom) {
            this._detailSub.string = 'Picks a random unlocked fruit each match!';
        } else if (unlocked) {
            this._detailSub.string = equipped ? 'Currently active in the arena!' : 'Unlocked  •  Tap tile to equip!';
        } else if (rule) {
            const prog = this._store.getQuestProgress(rule);
            this._detailSub.string = `${rule.questLabel} (${prog.current}/${prog.target})`;
        } else {
            this._detailSub.string = 'Locked Hero';
        }

        if (equipped || unlocked) {
            this._gemUnlockBtnNode.active = false;
            this._actionBtnNode.setPosition(122, 0, 0);
            this._styleActionBtn(
                equipped ? 'ACTIVE' : 'EQUIP',
                equipped ? new Color(46, 198, 96, 255) : new Color(42, 146, 252, 255),
                equipped ? new Color(24, 138, 60, 255) : new Color(22, 92, 188, 255),
                WHITE
            );
        } else {
            const coinPrice = rule ? rule.coinPrice : 150;
            const gemPrice = this._store.getHeroGemPrice(this._focusedId);
            const canCoins = this._store.coins >= coinPrice;
            const canGems = this._store.gems >= gemPrice;

            this._actionBtnNode.setPosition(122, 18, 0);
            this._styleActionBtn(
                `BUY ${coinPrice}C`,
                canCoins ? new Color(255, 198, 36, 255) : new Color(156, 168, 186, 255),
                canCoins ? new Color(196, 126, 10, 255) : new Color(112, 124, 142, 255),
                canCoins ? DARK_NAVY : WHITE
            );

            this._gemUnlockBtnNode.active = true;
            this._gemUnlockBtnLabel.string = `   ${gemPrice} GEMS`;
            UIBuilder.drawRoundedPanel(this._gemUnlockBtnNode, {
                width: 98,
                height: 32,
                radius: 12,
                fillColor: canGems ? new Color(34, 182, 248, 255) : new Color(142, 156, 178, 255),
                strokeColor: new Color(255, 255, 255, 220),
                strokeWidth: 2,
                shadowColor: canGems ? new Color(16, 118, 192, 255) : new Color(102, 114, 134, 255),
                shadowOffsetY: -4,
            });
        }
    }

    private _styleActionBtn(text: string, fill: Color, lip: Color, textColor: Color): void {
        this._actionBtnLabel.string = text;
        this._actionBtnLabel.color = textColor;
        this._actionBtnLabel.enableOutline = textColor === WHITE;
        UIBuilder.drawRoundedPanel(this._actionBtnNode, {
            width: 98,
            height: 36,
            radius: 13,
            fillColor: fill,
            strokeColor: new Color(255, 255, 255, 220),
            strokeWidth: 2.5,
            shadowColor: lip,
            shadowOffsetY: -4,
        });
    }

    private _onTileClicked(slotIndex: number): void {
        const slot = this._tiles[slotIndex];
        if (!slot || !slot.fruitId) return;
        this._focusedId = slot.fruitId;
        this._callbacks.onFocusFruit?.(slot.fruitId);
        if (slot.fruitId === RANDOM_FRUIT_ID || this._store.isFruitUnlocked(slot.fruitId)) {
            this._callbacks.onSelectFruit(slot.fruitId);
        }
        this.refresh();
    }

    private _handleActionClick(): void {
        const id = this._focusedId;
        if (id === RANDOM_FRUIT_ID || this._store.isFruitUnlocked(id)) {
            if (this._store.selectedFruitId !== id) {
                this._callbacks.onSelectFruit(id);
                this.refresh();
            }
            return;
        }
        if (this._callbacks.onUnlockFruit(id)) {
            this.refresh();
        }
    }

    private _handleGemUnlockClick(): void {
        const id = this._focusedId;
        if (id === RANDOM_FRUIT_ID || this._store.isFruitUnlocked(id)) return;
        if (this._callbacks.onUnlockFruitWithGems?.(id)) {
            this.refresh();
        }
    }

    public destroy(): void {
        if (this._previewSpriteFrame) {
            this._previewSpriteFrame.destroy();
            this._previewSpriteFrame = null;
        }
        if (this.root.isValid) this.root.destroy();
    }
}
