import { Button, Color, Graphics, Label, Node } from 'cc';
import { FruitTheme, RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { PlayerProgressStore } from '../data/PlayerProgressStore';
import { UIBuilder } from './UIBuilder';

export interface HeroesModalCallbacks {
    onSelectFruit: (fruitId: string) => void;
    onUnlockFruit: (fruitId: string) => boolean;
    onClose: () => void;
}

interface HeroTileSlot {
    root: Node;
    bg: Graphics;
    swatch: Graphics;
    nameLabel: Label;
    badgeBg: Graphics;
    badgeLabel: Label;
    fruitId: string;
}

const WHITE = new Color(255, 255, 255, 255);
const DARK_NAVY = new Color(26, 42, 78, 255);
const MUTED_SLATE = new Color(116, 130, 156, 255);
const TILES_PER_PAGE = 12; // 4 columns x 3 rows

/**
 * Paper.io 2-inspired Fruit Heroes / Skins Gallery modal:
 * - Shows RANDOM + all discovered 3D fruit heroes in a clean responsive 4x3 grid (paged if >11 fruits)
 * - Unlocked fruits show a green checkmark & equip in 1 tap
 * - Locked fruits display their unlock quest progress + instant Coin unlock button
 * - Zero per-frame redraws; all Graphics redraw only on open or interaction
 */
export class HeroesModalView {
    public readonly root: Node;

    private readonly _store: PlayerProgressStore;
    private readonly _callbacks: HeroesModalCallbacks;
    private readonly _subtitleLabel: Label;
    private readonly _coinsLabel: Label;
    private readonly _detailSwatch: Graphics;
    private readonly _detailTitle: Label;
    private readonly _detailSub: Label;
    private readonly _actionBtnNode: Node;
    private readonly _actionBtnLabel: Label;
    private readonly _pageLabel: Label;
    private readonly _prevPageNode: Node;
    private readonly _nextPageNode: Node;
    private readonly _tiles: HeroTileSlot[] = [];

    private _catalog: FruitTheme[] = [];
    private _focusedId: string = RANDOM_FRUIT_ID;
    private _pageIndex: number = 0;

    constructor(canvasNode: Node, store: PlayerProgressStore, callbacks: HeroesModalCallbacks) {
        this._store = store;
        this._callbacks = callbacks;

        this.root = UIBuilder.createUINode('HeroesModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        // Backdrop veil (tap outside card to close)
        const veil = UIBuilder.createUINode('HeroesVeil', this.root, 2400, 2400);
        const vg = veil.addComponent(Graphics);
        vg.fillColor = new Color(12, 26, 52, 165);
        vg.rect(-1200, -1200, 2400, 2400);
        vg.fill();
        veil.addComponent(Button);
        veil.on(Button.EventType.CLICK, callbacks.onClose);

        // Main blue-framed Paper.io 2 card (fits comfortably on 440x920 and 960x640)
        const cardW = 392;
        const cardH = 532;
        const card = UIBuilder.createUINode('HeroesCard', this.root, cardW, cardH);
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
        card.addComponent(Button); // Swallow taps inside card

        // Header Banner
        const header = UIBuilder.createUINode('HeaderBar', card, cardW - 14, 56);
        header.setPosition(0, cardH * 0.5 - 35, 0);
        UIBuilder.drawRoundedPanel(header, {
            width: cardW - 14,
            height: 56,
            radius: 22,
            fillColor: new Color(36, 138, 248, 255),
        });

        const titleLbl = UIBuilder.createLabel('Title', header, 'FRUIT HEROES', 22, WHITE, {
            bold: true,
            outlineColor: new Color(18, 62, 136, 230),
            outlineWidth: 2.5,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 190,
        });
        titleLbl.node.setPosition(-72, 7, 0);

        this._subtitleLabel = UIBuilder.createLabel('Sub', header, '3 / 10 UNLOCKED', 11, new Color(216, 240, 255, 255), {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 190,
        });
        this._subtitleLabel.node.setPosition(-72, -13, 0);

        // Coins pill inside header
        const coinsPill = UIBuilder.createUINode('HeaderCoins', header, 82, 28);
        coinsPill.setPosition(82, 0, 0);
        UIBuilder.drawRoundedPanel(coinsPill, {
            width: 82,
            height: 28,
            radius: 14,
            fillColor: new Color(255, 206, 42, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
        });
        this._coinsLabel = UIBuilder.createLabel('CoinsVal', coinsPill, '100 C', 12, new Color(104, 54, 0, 255), {
            bold: true,
            width: 74,
        });

        const closeBtn = UIBuilder.createPillButton(header, {
            name: 'CloseHeroesBtn',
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

        // Selected Hero Detail Banner
        const detailBox = UIBuilder.createUINode('HeroDetailBox', card, 360, 76);
        detailBox.setPosition(0, 152, 0);
        UIBuilder.drawRoundedPanel(detailBox, {
            width: 360,
            height: 76,
            radius: 18,
            fillColor: new Color(232, 242, 255, 255),
            strokeColor: new Color(188, 212, 242, 255),
            strokeWidth: 2,
        });

        const swatchNode = UIBuilder.createUINode('DetailSwatch', detailBox, 48, 48);
        swatchNode.setPosition(-144, 0, 0);
        this._detailSwatch = swatchNode.addComponent(Graphics);

        this._detailTitle = UIBuilder.createLabel('DetailTitle', detailBox, 'RANDOM HERO', 16, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 170,
        });
        this._detailTitle.node.setPosition(-24, 14, 0);

        this._detailSub = UIBuilder.createLabel('DetailSub', detailBox, 'Picks an unlocked fruit!', 11, MUTED_SLATE, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 178,
            overflow: Label.Overflow.SHRINK,
        });
        this._detailSub.node.setPosition(-20, -11, 0);

        const actionBtn = UIBuilder.createPillButton(detailBox, {
            name: 'HeroActionBtn',
            label: 'EQUIPPED',
            width: 102,
            height: 40,
            radius: 14,
            fillColor: new Color(46, 198, 96, 255),
            bottomLipColor: new Color(24, 138, 60, 255),
            fontSize: 12,
            onClick: () => this._handleActionClick(),
        });
        actionBtn.node.setPosition(118, 2, 0);
        actionBtn.label.overflow = Label.Overflow.SHRINK;
        this._actionBtnNode = actionBtn.node;
        this._actionBtnLabel = actionBtn.label;

        // 4 x 3 Hero Grid
        const cols = 4;
        const tileW = 84;
        const tileH = 88;
        const gapX = 8;
        const gapY = 10;
        const startX = -((cols - 1) * (tileW + gapX)) * 0.5;
        const startY = 54;

        for (let i = 0; i < TILES_PER_PAGE; i++) {
            const col = i % cols;
            const row = Math.floor(i / cols);
            const tx = startX + col * (tileW + gapX);
            const ty = startY - row * (tileH + gapY);

            const tileNode = UIBuilder.createUINode(`HeroTile_${i}`, card, tileW, tileH);
            tileNode.setPosition(tx, ty, 0);
            const bg = tileNode.addComponent(Graphics);

            const swNode = UIBuilder.createUINode('Swatch', tileNode, 38, 38);
            swNode.setPosition(0, 12, 0);
            const swatch = swNode.addComponent(Graphics);

            const nameLabel = UIBuilder.createLabel('Name', tileNode, '', 10, DARK_NAVY, {
                bold: true,
                width: tileW - 8,
                overflow: Label.Overflow.SHRINK,
            });
            nameLabel.node.setPosition(0, -24, 0);

            const badgeNode = UIBuilder.createUINode('Badge', tileNode, 34, 18);
            badgeNode.setPosition(22, 31, 0);
            const badgeBg = badgeNode.addComponent(Graphics);
            const badgeLabel = UIBuilder.createLabel('BadgeTxt', badgeNode, '', 9, WHITE, {
                bold: true,
                width: 32,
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
                badgeLabel,
                fruitId: '',
            });
        }

        // Bottom pagination / tip strip
        const prevPage = UIBuilder.createPillButton(card, {
            name: 'PrevHeroPage',
            label: '<',
            width: 44,
            height: 34,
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
        prevPage.node.setPosition(-136, -228, 0);
        this._prevPageNode = prevPage.node;

        this._pageLabel = UIBuilder.createLabel(
            'HeroPageLbl',
            card,
            'TAP TO EQUIP OR UNLOCK',
            11,
            MUTED_SLATE,
            { bold: true, width: 220 }
        );
        this._pageLabel.node.setPosition(0, -228, 0);

        const nextPage = UIBuilder.createPillButton(card, {
            name: 'NextHeroPage',
            label: '>',
            width: 44,
            height: 34,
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
        nextPage.node.setPosition(136, -228, 0);
        this._nextPageNode = nextPage.node;

        this.root.active = false;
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
        const total = this._catalog.length;
        const unlockedCount = this._catalog.filter((f) => this._store.isFruitUnlocked(f.id)).length;
        this._subtitleLabel.string = `${unlockedCount} / ${total} UNLOCKED`;
        this._coinsLabel.string = `${this._store.coins} C`;

        const entries: { id: string; label: string; color: Color; bevel: Color; isRandom: boolean }[] = [
            {
                id: RANDOM_FRUIT_ID,
                label: 'RANDOM',
                color: new Color(108, 92, 231, 255),
                bevel: new Color(70, 54, 178, 255),
                isRandom: true,
            },
            ...this._catalog.map((t) => ({
                id: t.id,
                label: t.displayName.toUpperCase(),
                color: new Color(t.territoryColor.r, t.territoryColor.g, t.territoryColor.b, 255),
                bevel: new Color(t.bevelColor.r, t.bevelColor.g, t.bevelColor.b, 255),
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
            slot.bg.roundRect(-42, -44, 84, 88, 16);
            slot.bg.fill();
            slot.bg.stroke();

            slot.swatch.clear();
            slot.swatch.fillColor = unlocked ? item.color : new Color(152, 164, 184, 255);
            slot.swatch.strokeColor = WHITE;
            slot.swatch.lineWidth = 2.5;
            slot.swatch.circle(0, 0, 17);
            slot.swatch.fill();
            slot.swatch.stroke();

            // Inner glossy highlight dot
            slot.swatch.fillColor = new Color(255, 255, 255, 115);
            slot.swatch.circle(-5, 5, 5);
            slot.swatch.fill();

            slot.nameLabel.string = item.label;
            slot.nameLabel.color = unlocked ? DARK_NAVY : MUTED_SLATE;

            slot.badgeBg.clear();
            if (equipped) {
                slot.badgeBg.fillColor = new Color(40, 198, 92, 255);
                slot.badgeBg.roundRect(-14, -9, 28, 18, 9);
                slot.badgeBg.fill();
                slot.badgeLabel.string = 'OK';
            } else if (unlocked) {
                slot.badgeBg.fillColor = new Color(56, 152, 248, 220);
                slot.badgeBg.circle(0, 0, 7);
                slot.badgeBg.fill();
                slot.badgeLabel.string = '';
            } else {
                const price = rule ? rule.coinPrice : 150;
                slot.badgeBg.fillColor = new Color(246, 168, 24, 255);
                slot.badgeBg.roundRect(-18, -9, 36, 18, 9);
                slot.badgeBg.fill();
                slot.badgeLabel.string = `${price}C`;
            }
        }

        const showPaging = totalPages > 1;
        this._prevPageNode.active = showPaging;
        this._nextPageNode.active = showPaging;
        this._pageLabel.string = showPaging
            ? `PAGE ${this._pageIndex + 1} / ${totalPages}`
            : 'COMPLETE QUESTS OR USE COINS TO UNLOCK!';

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

        this._detailSwatch.clear();
        this._detailSwatch.fillColor = unlocked ? col : new Color(152, 164, 184, 255);
        this._detailSwatch.strokeColor = WHITE;
        this._detailSwatch.lineWidth = 3;
        this._detailSwatch.circle(0, 0, 21);
        this._detailSwatch.fill();
        this._detailSwatch.stroke();

        this._detailTitle.string = isRandom ? 'RANDOM HERO' : (theme?.displayName.toUpperCase() ?? this._focusedId.toUpperCase());

        if (isRandom) {
            this._detailSub.string = 'Picks a random unlocked fruit!';
        } else if (unlocked) {
            this._detailSub.string = equipped ? 'Currently active in arena!' : 'Unlocked • Ready to play!';
        } else if (rule) {
            const prog = this._store.getQuestProgress(rule);
            this._detailSub.string = `${rule.questLabel} (${prog.current}/${prog.target})`;
        } else {
            this._detailSub.string = 'Locked Hero';
        }

        if (equipped) {
            this._styleActionBtn('EQUIPPED', new Color(46, 198, 96, 255), new Color(24, 138, 60, 255));
        } else if (unlocked) {
            this._styleActionBtn('EQUIP', new Color(42, 146, 252, 255), new Color(22, 92, 188, 255));
        } else {
            const price = rule ? rule.coinPrice : 150;
            const canAfford = this._store.coins >= price;
            this._styleActionBtn(
                `BUY ${price}C`,
                canAfford ? new Color(255, 194, 34, 255) : new Color(156, 168, 186, 255),
                canAfford ? new Color(196, 126, 10, 255) : new Color(112, 124, 142, 255)
            );
        }
    }

    private _styleActionBtn(text: string, fill: Color, lip: Color): void {
        this._actionBtnLabel.string = text;
        UIBuilder.drawRoundedPanel(this._actionBtnNode, {
            width: 102,
            height: 40,
            radius: 14,
            fillColor: fill,
            strokeColor: new Color(255, 255, 255, 220),
            strokeWidth: 2.5,
            shadowColor: lip,
            shadowOffsetY: -5,
        });
    }

    private _onTileClicked(slotIndex: number): void {
        const slot = this._tiles[slotIndex];
        if (!slot || !slot.fruitId) return;
        this._focusedId = slot.fruitId;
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

    public destroy(): void {
        if (this.root.isValid) this.root.destroy();
    }
}
