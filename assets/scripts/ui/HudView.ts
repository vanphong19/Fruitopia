import { Button, Color, Graphics, Label, Node, Sprite, SpriteFrame, Texture2D, UITransform, Vec3 } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import {
    IN_MATCH_STREAK_WINDOW_SEC,
    SKILL_GAUGE_MAX,
    getInMatchStreakTier,
    getWorld,
} from '../config/ProgressionConfig';
import { GameSimulation } from '../core/GameSimulation';
import { PlayerProgressStore } from '../data/PlayerProgressStore';
import { JoystickVisualState } from '../input/InputController';
import { CameraFollowController } from '../rendering/CameraFollowController';
import { FruitPortraitAtlas } from '../rendering/FruitPortraitAtlas';
import { ArcadeUI as A, C, col } from './ArcadeUI';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';

interface LeaderboardRowSlot {
    node: Node;
    name: Label;
    percent: Label;
    portrait: Node;
    crown: Node;
    key: string;
    lastName: string;
    lastPct: string;
}

/**
 * Stitch-accurate zero-GC Gameplay HUD (`fruitopia_ch_i_game` + `fruitopia_ch_i_game_o_n_t_u_tr_i_c_y`):
 * - Smoothly lerped Territory Progress Bar with 50% diamond, 75% chest, 100% crown & KỶ LỤC pointer
 * - Skull Kill Counter, Live Points pill, Dynamic Combo Streak pill (with live countdown bar) & Pause button
 * - Live Top-4 Leaderboard with #1 floating crown & framed fruit avatars
 * - Minimap with overlapping purple world pill + Fruit Train Dock with chain link icons
 * - Active Skill / Fruit Surge circular button with smooth radial progress ring + clean vector Joystick
 */
export class HudView {
    public readonly root: Node;
    private readonly _content: Node;
    private readonly _tags: Node;
    private readonly _mapFrame: SpriteFrame;

    private _bar!: Graphics;
    private _percent!: Label;
    private _kills!: Label;
    private _points!: Label;
    private _best!: Node;
    private _bestLabel!: Label;
    private _mapDot!: Node;
    private _mapLabel!: Label;

    private _comboPill!: Node;
    private _comboLabel!: Label;
    private _comboBar!: Graphics;

    private _orb!: Node;
    private _orbRing!: Graphics;
    private _orbIcon!: Node;
    private _orbCaption!: Node;
    private _orbLabel!: Label;
    private _orbPulseTime = 0;

    private _train!: Node;
    private _trainLeftLabel!: Label;
    private _trainRightLabel!: Label;
    private _trainPortraits!: Node;

    private _status!: Label;
    private _toast!: Node;
    private _toastIcon!: Node;
    private _toastLabel!: Label;
    private _joyBase!: Node;
    private _joyKnob!: Node;
    private _hint!: Node;

    private readonly _rows: LeaderboardRowSlot[] = [];
    private readonly _nameTags = new Map<number, { label: Label; lastText: string }>();

    private _bestPercent = 0;
    private _barW = 0;
    private _mapSize = 88;
    private _orbBottom = 0;
    private _viewHalfW = 195;
    private _viewHalfH = 422;

    // Smooth display & dirty-check caches (zero per-frame GC churn!)
    private _displayPct = 0;
    private _lastDrawnPct = -1;
    private _lastPctText = '';
    private _lastKills = -1;
    private _lastPoints = -1;
    private _lastWorldLabel = '';
    private _lastStatus = '';
    private _lastOrbState = '__reset__';
    private _lastTrainKey = '';
    private _lastTrainCount = -1;
    private _lastStateVersion = -1;
    private _displayGauge = 0;
    private _lastDrawnGauge = -1;
    private _lastComboTier = -1;
    private _lastComboCount = -1;
    private _lastComboRatio = -1;
    private _timer = 0;
    private _hintTime = 0;

    private readonly _worldPos = new Vec3();
    private readonly _screenPos = new Vec3();

    constructor(
        private readonly _canvas: Node,
        private _config: IGameConfig,
        minimap: Texture2D,
        private readonly _callbacks: { onActivateOrb: () => void; onPause: () => void }
    ) {
        this.root = UIBuilder.createUINode('HudRoot', _canvas);
        UIBuilder.stretchFull(this.root);
        this._tags = UIBuilder.createUINode('NameTags', this.root);
        this._content = UIBuilder.createUINode('HudContent', this.root);
        this._mapFrame = new SpriteFrame();
        this._mapFrame.texture = minimap;
        this._mapFrame.flipUVY = true;
        this.refreshLayout();
        this.setVisible(false);
    }

    public applyConfig(config: IGameConfig): void {
        this._config = config;
    }

    public setBestPercent(best: number): void {
        this._bestPercent = best;
        this._placeBest();
    }

    public setVisible(visible: boolean): void {
        this.root.active = visible;
        if (visible) {
            this._displayPct = 0;
            this._lastDrawnPct = -1;
            this._lastPctText = '';
            this._lastKills = -1;
            this._lastPoints = -1;
            this._lastStatus = '';
            this._lastTrainKey = '';
            this._lastTrainCount = -1;
            this._lastOrbState = '__reset__';
            this._lastStateVersion = -1;
            this._displayGauge = 0;
            this._lastDrawnGauge = -1;
            this._lastComboTier = -1;
            this._lastComboCount = -1;
            this._lastComboRatio = -1;
            this._hintTime = 4.2;
            this._timer = 0;
        }
    }

    private _placeBest(): void {
        if (!this._best) return;
        const x = Math.max(-this._barW / 2 + 56, Math.min(this._barW / 2 - 56, -this._barW / 2 + (this._barW * this._bestPercent) / 100));
        this._best.setPosition(x, -30);
        this._bestLabel.string = `KỶ LỤC ${this._bestPercent.toFixed(0)}%`;
    }

    public refreshLayout(): void {
        for (const n of this._content.children.slice()) {
            n.removeFromParent();
            n.destroy();
        }
        this._rows.length = 0;

        const m = ResponsiveLayout.getMetrics(this._canvas.getComponent(UITransform));
        this._viewHalfW = m.width * 0.5;
        this._viewHalfH = m.height * 0.5;
        const left = -m.width / 2 + m.safeLeft + 14;
        const right = m.width / 2 - m.safeRight - 14;
        const top = m.height / 2 - m.safeTop - 24;
        const bottom = -m.height / 2 + m.safeBottom + 16;

        // 1. Top Territory Progress Bar with Milestones & KỶ LỤC pointer
        this._barW = Math.min(540, right - left - 10);
        const bar = A.card(this._content, 'TerritoryBar', 0, top, this._barW, 28, C.purple, C.white, 14, C.navyDark, -3);
        this._bar = UIBuilder.createUINode('TerritoryFill', bar).addComponent(Graphics);
        this._percent = A.text(bar, 'TerritoryPercent', '0%', -this._barW / 2 + 44, 0, 14, C.white, 76);

        // 50% Diamond & 75% Chest Milestone Pins
        const pin50 = A.card(bar, 'Milestone_50', 0, 11, 24, 24, C.white, C.purple, 12, C.navy, -2);
        A.icon(pin50, 'diamond', 0, 0, 14, C.pink);
        const pin75 = A.card(bar, 'Milestone_75', this._barW * 0.25, 11, 24, 24, C.yellow, C.purple, 12, C.navy, -2);
        A.icon(pin75, 'chest', 0, 0, 14, C.purple);

        const crown = A.card(bar, 'GoalCrown', this._barW / 2 - 2, 2, 34, 34, C.yellow, C.purple, 17, C.navy, -2);
        A.icon(crown, 'crown', 0, 0, 20, C.purple);

        this._best = A.card(bar, 'BestMarker', 0, -30, 108, 22, C.yellow, C.purple, 8, C.navy, -2);
        A.icon(this._best, 'triangleUp', -42, 13, 10, C.yellow);
        this._bestLabel = A.text(this._best, 'BestLabel', '', 0, 0, 10, C.purple, 102);
        this._placeBest();

        // 2. Left HUD Stack: Skull Kills, Live Points, Pause, Dynamic Combo Streak Pill
        const kill = A.card(this._content, 'KillCounter', left + 42, top - 70, 84, 36, C.white, C.purple, 18, C.navy, -3);
        A.icon(kill, 'skull', -22, 0, 20, C.purple);
        this._kills = A.text(kill, 'KillCount', '0', 12, 0, 21, C.purple, 42);

        const points = A.card(this._content, 'LivePoints', left + 60, top - 114, 120, 30, C.yellow, C.purple, 15, C.navy, -3);
        A.icon(points, 'star', -44, 0, 16, C.ink);
        this._points = A.text(points, 'LivePointsCount', '+0 Điểm', 10, 0, 12, C.ink, 90);

        A.iconButton(this._content, 'PauseBtn', 'pause', left + 21, top - 156, this._callbacks.onPause, C.white, C.purple, 40);

        // Dynamic Combo Streak Pill (appears smoothly when combo >= 2)
        this._comboPill = A.card(this._content, 'ComboStreakPill', left + 68, top - 202, 136, 36, C.orange, C.purple, 18, C.navy, -3);
        A.icon(this._comboPill, 'flame', -50, 2, 18, C.ink);
        this._comboLabel = A.text(this._comboPill, 'ComboStreakLabel', 'Chuỗi x1.5', 10, 4, 12, C.ink, 100);
        this._comboBar = UIBuilder.createUINode('ComboTimerBar', this._comboPill).addComponent(Graphics);
        this._comboPill.active = false;

        this._status = A.text(this._content, 'PlayerStatus', '', left + 82, top - 236, 12, C.purple, 164, Label.HorizontalAlign.LEFT);

        // 3. Right HUD: Live Top-4 Leaderboard with #1 Crown
        const lbw = m.isPortrait ? Math.min(168, m.width * 0.43) : 188;
        for (let i = 0; i < 4; i++) {
            const n = A.card(this._content, 'LeaderboardRow_' + i, right - lbw / 2, top - 70 - i * 33, lbw, 27, C.purple, C.white, 13.5, C.navy, -2);
            const portrait = UIBuilder.createUINode('LeaderboardPortrait', n);
            portrait.setPosition(-lbw / 2 + 15, 0);
            const crownBadge = A.icon(n, 'crown', -lbw / 2 + 14, 15, 16, C.yellow);
            crownBadge.active = i === 0;
            const name = A.text(n, 'LeaderboardName', '', -4, 0, 11, C.white, lbw - 76, Label.HorizontalAlign.LEFT);
            const percent = A.text(n, 'LeaderboardPercent', '', lbw / 2 - 28, 0, 11, C.white, 50, Label.HorizontalAlign.RIGHT);
            this._rows.push({ node: n, name, percent, portrait, crown: crownBadge, key: '', lastName: '', lastPct: '' });
        }

        // 4. Bottom Left: Minimap with overlapping purple World pill badge
        this._mapSize = m.isCompact ? 78 : 88;
        const map = A.card(
            this._content,
            'MinimapFrame',
            left + this._mapSize / 2 + 5,
            bottom + this._mapSize / 2 + 10,
            this._mapSize + 10,
            this._mapSize + 10,
            C.cream,
            C.purple,
            18,
            C.navy,
            -4
        );
        const mapNode = UIBuilder.createUINode('Minimap', map, this._mapSize, this._mapSize);
        const sprite = mapNode.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this._mapFrame;
        this._mapDot = A.card(mapNode, 'PlayerMapDot', 0, 0, 10, 10, C.white, C.pink, 5, '', 0, 2);
        const mapPill = A.card(map, 'MinimapWorldPill', 0, -this._mapSize / 2 - 4, this._mapSize + 2, 20, C.purple, C.white, 10, '', 0, 1.5);
        this._mapLabel = A.text(mapPill, 'MinimapLabel', 'Đảo Dâu', 0, 0, 10, C.white, this._mapSize - 4);

        // 5. Bottom Right: Stitch Fruit Train Dock (split header + framed avatars + link icons)
        const trainW = Math.min(340, right - left - this._mapSize - 24);
        this._train = A.card(this._content, 'FruitTrainDock', right - trainW / 2, bottom + 40, trainW, 76, C.white, C.purple, 18, C.navy, -4);
        const leftLabelW = trainW * 0.54;
        const rightLabelW = trainW * 0.42;
        this._trainLeftLabel = A.text(this._train, 'TrainTitle', 'Đoàn tàu', -trainW / 2 + 14 + leftLabelW / 2, 21, 11, C.purple, leftLabelW, Label.HorizontalAlign.LEFT);
        this._trainRightLabel = A.text(this._train, 'TrainSpeedBonus', '+5% Tốc độ', trainW / 2 - 14 - rightLabelW / 2, 21, 11, C.green, rightLabelW, Label.HorizontalAlign.RIGHT);
        this._trainPortraits = UIBuilder.createUINode('TrainPortraits', this._train);

        // 6. Active Skill / Fruit Surge Button with smooth radial progress ring & crisp caption pill
        this._orbBottom = bottom;
        this._orb = A.iconButton(this._content, 'ActivateOrbBtn', 'shield', right - 34, bottom + 132, this._callbacks.onActivateOrb, C.white, C.purple, 60);
        this._orbRing = UIBuilder.createUINode('SkillGaugeRing', this._orb, 68, 68).addComponent(Graphics);
        this._orbIcon = this._orb.getChildByName('Icon_shield')!;
        this._orbCaption = A.card(this._orb, 'OrbCaptionPill', 0, -40, 82, 20, C.white, C.purple, 10, '', 0, 1.5);
        this._orbLabel = A.text(this._orbCaption, 'OrbLabel', '0% Kỹ năng', 0, 0, 10, C.purple, 76);

        // 7. Control Hint + Clean Vector Joystick (NO card highlight bar!)
        this._hint = A.card(this._content, 'ControlHint', 0, bottom + 206, Math.min(312, m.width - 36), 38, C.cream, C.purple, 19, C.navy, -3);
        A.text(this._hint, 'ControlHintLabel', 'Kéo để lướt · Quay về vùng đất của bạn!', 0, 0, 12, C.purple, Math.min(292, m.width - 52));

        this._joyBase = this._createCleanJoystickCircle('JoystickBase', 108, new Color(255, 255, 255, 92), new Color(91, 33, 182, 130), 2.5);
        this._joyKnob = this._createCleanJoystickCircle('JoystickKnob', 48, new Color(255, 255, 255, 232), col(C.purple), 2.5);
        this._joyBase.active = this._joyKnob.active = false;

        // 8. Center Kill / Streak Toast (positioned cleanly below Combo Pill & Buff Status)
        const toastW = Math.min(342, m.width - 28);
        this._toast = A.card(this._content, 'GameToast', 0, top - 274, toastW, 38, C.purple, C.yellow, 19, C.navy, -3);
        this._toastIcon = A.icon(this._toast, 'train', -toastW / 2 + 22, 0, 18, C.lime);
        this._toastLabel = A.text(this._toast, 'ToastLabel', '', 10, 0, 12, C.white, toastW - 48, Label.HorizontalAlign.CENTER, 32);
        this._toast.active = false;

        this._lastDrawnPct = -1;
        this._lastTrainKey = '';
        this._lastOrbState = '__reset__';
        this._lastStateVersion = -1;
        this._lastDrawnGauge = -1;
    }

    private _createCleanJoystickCircle(name: string, diameter: number, fill: Color, stroke: Color, lineWidth: number): Node {
        const n = UIBuilder.createUINode(name, this._content, diameter, diameter);
        const g = n.addComponent(Graphics);
        const r = diameter * 0.5;
        g.fillColor = fill;
        g.circle(0, 0, r);
        g.fill();
        g.strokeColor = stroke;
        g.lineWidth = lineWidth;
        g.circle(0, 0, r - lineWidth * 0.5);
        g.stroke();
        return n;
    }

    public showToast(text: string, _accentColor: Color, iconType: string = 'train'): void {
        this._toastLabel.string = text;
        if (this._toastIcon && this._toastIcon.isValid) {
            this._toastIcon.destroy();
        }
        const toastW = this._toast.getComponent(UITransform)!.width;
        this._toastIcon = A.icon(this._toast, iconType, -toastW / 2 + 22, 0, 18, iconType === 'flame' ? C.yellow : C.lime);
        this._toast.active = true;
        A.animatePop(this._toast);
        this._timer = 2.3;
    }

    /** Dirty-checked progression & leaderboard sync (zero allocations on idle frames!). */
    public setProgression(store: PlayerProgressStore, sim: GameSimulation, atlas: FruitPortraitAtlas): void {
        if (!this.root.active || !sim.player) return;
        const p = sim.player;

        const worldName = getWorld(store.selectedWorldId).name;
        if (worldName !== this._lastWorldLabel) {
            this._lastWorldLabel = worldName;
            this._mapLabel.string = worldName;
        }

        // Only recalculate points, train strip & leaderboard when authoritative sim stateVersion changed!
        if (this._lastStateVersion === sim.stateVersion) return;
        this._lastStateVersion = sim.stateVersion;

        const trainLen = sim.trainFruitIds.length;
        if (trainLen !== this._lastTrainCount) {
            this._lastTrainCount = trainLen;
            this._train.active = trainLen > 0;
            this._orb.setPosition(this._orb.position.x, this._orbBottom + (trainLen > 0 ? 132 : 52));
            if (trainLen > 0) {
                this._trainLeftLabel.string = `Đoàn tàu (${trainLen} toa)`;
                this._trainRightLabel.string = `+${trainLen * 5}% Tốc độ`;
            }
        }

        const points = store.estimateMatchPoints({
            modeId: store.selectedModeId,
            islandId: store.selectedIslandId,
            peakPercent: p.peakPercent,
            startingPercent: sim.startingPercent,
            kills: p.kills,
            isVictory: sim.phase === 'VICTORY',
            orbsUsed: p.orbsUsed,
            survivedSec: sim.elapsedPlaySec,
            bonusPoints: sim.matchBonusCoins,
            comboPoints: sim.matchComboPoints,
            chestsEarned: sim.matchChests,
        });
        if (points !== this._lastPoints) {
            this._lastPoints = points;
            this._points.string = `+${points} Điểm`;
        }

        const trainKey = trainLen > 0 ? `${p.theme.id}:${sim.trainFruitIds.join(',')}` : '';
        if (trainKey !== this._lastTrainKey) {
            this._lastTrainKey = trainKey;
            for (const n of this._trainPortraits.children.slice()) {
                n.removeFromParent();
                n.destroy();
            }
            if (trainLen > 0) {
                const ids = [p.theme.id, ...sim.trainFruitIds];
                const dockW = this._train.getComponent(UITransform)!.width - 24;
                const count = ids.length;
                const itemSz = count > 5 ? 25 : 30;
                const step = count > 1 ? Math.min(44, (dockW - itemSz) / (count - 1)) : 0;
                const startX = -((count - 1) * step) / 2;

                for (let i = 0; i < count; i++) {
                    const ix = startX + i * step;
                    const borderCol = i === 0 ? C.pink : i === count - 1 ? C.yellow : C.purple;
                    const frame = A.card(this._trainPortraits, `TrainAvatar_${i}`, ix, -12, itemSz, itemSz, C.cream, borderCol, itemSz / 2, '', 0, 2);
                    atlas?.addPortrait(frame, ids[i], 0, 1, itemSz - 4);
                    if (i < count - 1 && step >= itemSz + 4) {
                        A.icon(this._trainPortraits, 'link', ix + step / 2, -12, 10, C.purple);
                    }
                }
            }
        }

        const lb = sim.getLeaderboard(4);
        const playerRank = sim.getPlayerRankEntry();
        const showPlayerInLast = Boolean(playerRank && !lb.some((r) => r.isPlayer) && lb.length === 4);

        for (let i = 0; i < this._rows.length; i++) {
            const row = this._rows[i];
            const data = showPlayerInLast && i === 3 ? playerRank! : lb[i];
            if (!data) {
                if (row.node.active) row.node.active = false;
                continue;
            }
            if (!row.node.active) row.node.active = true;
            row.crown.active = data.rank === 1;

            const nameStr = `${data.rank}. ${data.isPlayer ? 'Bạn' : data.name}`;
            if (row.lastName !== nameStr) {
                row.lastName = nameStr;
                row.name.string = nameStr;
            }
            const pctStr = `${data.percent.toFixed(1)}%`;
            if (row.lastPct !== pctStr) {
                row.lastPct = pctStr;
                row.percent.string = pctStr;
            }

            let themeId = '';
            for (let k = 0; k < sim.contestants.length; k++) {
                if (sim.contestants[k].id === data.id) {
                    themeId = sim.contestants[k].theme.id;
                    break;
                }
            }
            const styleKey = `${data.id}:${themeId}:${data.hexCss}:${data.isPlayer ? 1 : 0}`;
            if (row.key !== styleKey) {
                row.key = styleKey;
                UIBuilder.drawRoundedPanel(row.node, {
                    width: row.node.getComponent(UITransform)!.width,
                    height: 27,
                    radius: 13.5,
                    fillColor: col(data.hexCss),
                    strokeColor: col(data.isPlayer ? C.yellow : C.purple),
                    strokeWidth: 2,
                    shadowColor: col(C.navy),
                    shadowOffsetY: -2,
                });
                for (const n of row.portrait.children.slice()) {
                    n.removeFromParent();
                    n.destroy();
                }
                if (themeId) {
                    const ring = A.card(row.portrait, 'LbAvatarRing', 0, 0, 22, 22, C.white, data.isPlayer ? C.white : C.purple, 11, '', 0, 1.5);
                    atlas?.addPortrait(ring, themeId, 0, 1, 20);
                }
            }
        }
    }

    public update(
        sim: GameSimulation,
        camera: CameraFollowController,
        joystick: JoystickVisualState,
        moved: boolean,
        dt: number,
        alpha = 1
    ): void {
        if (!this.root.active) return;
        const p = sim.player;
        if (p) {
            // Smoothly lerp visual territory bar fill
            this._displayPct += (p.territoryPercent - this._displayPct) * (1 - Math.exp(-12 * dt));
            if (Math.abs(this._lastDrawnPct - this._displayPct) > 0.03) {
                this._lastDrawnPct = this._displayPct;
                this._bar.clear();
                this._bar.fillColor = col(p.territoryTheme.hexCss);
                const fill = Math.max(12, (this._barW - 4) * Math.min(1, this._displayPct / 100));
                UIBuilder.drawSafeRoundedPath(this._bar, -this._barW / 2 + 2, -11, fill, 22, 11);
                this._bar.fill();
            }
            const pctText = `${p.territoryPercent.toFixed(1)}%`;
            if (pctText !== this._lastPctText) {
                this._lastPctText = pctText;
                this._percent.string = pctText;
            }
            if (p.kills !== this._lastKills) {
                this._lastKills = p.kills;
                this._kills.string = String(p.kills);
            }

            this._mapDot.setPosition((p.x / this._config.WORLD_SIZE) * this._mapSize, (-p.z / this._config.WORLD_SIZE) * this._mapSize);

            // Combo Streak Pill with decaying countdown bar
            const tier = getInMatchStreakTier(sim.playerComboStreak);
            const showCombo = sim.phase === 'PLAYING' && tier.tier > 0 && sim.playerComboTimer > 0;
            if (this._comboPill.active !== showCombo) {
                this._comboPill.active = showCombo;
                if (showCombo) A.animatePop(this._comboPill);
            }
            if (showCombo) {
                if (tier.tier !== this._lastComboTier || sim.playerComboStreak !== this._lastComboCount) {
                    this._lastComboTier = tier.tier;
                    this._lastComboCount = sim.playerComboStreak;
                    this._comboLabel.string = tier.label;
                    UIBuilder.drawRoundedPanel(this._comboPill, {
                        width: 136,
                        height: 36,
                        radius: 18,
                        fillColor: col(tier.color),
                        strokeColor: col(C.purple),
                        strokeWidth: 2,
                        shadowColor: col(C.navy),
                        shadowOffsetY: -3,
                    });
                    this._comboLabel.color = col(tier.tier === 3 ? C.white : C.ink);
                }
                const ratio = Math.max(0, Math.min(1, sim.playerComboTimer / IN_MATCH_STREAK_WINDOW_SEC));
                if (Math.abs(ratio - this._lastComboRatio) > 0.015) {
                    this._lastComboRatio = ratio;
                    this._comboBar.clear();
                    const bw = 96;
                    this._comboBar.fillColor = new Color(25, 27, 36, 70);
                    UIBuilder.drawSafeRoundedPath(this._comboBar, -bw / 2 + 8, -12, bw, 5, 2.5);
                    this._comboBar.fill();
                    if (ratio > 0.02) {
                        this._comboBar.fillColor = col(C.white);
                        UIBuilder.drawSafeRoundedPath(this._comboBar, -bw / 2 + 8, -12, Math.max(4, bw * ratio), 5, 2.5);
                        this._comboBar.fill();
                    }
                }
            }

            // Skill Surge Radial Gauge + Stored Orb Button
            const surgeReady = sim.playerSkillGauge >= SKILL_GAUGE_MAX;
            const orb = p.storedOrb ?? '';
            const skillKey = orb ? `orb:${orb}` : surgeReady ? 'surge:ready' : `gauge:${Math.floor(sim.playerSkillGauge)}`;
            const canActivate = Boolean(orb) || surgeReady;

            this._displayGauge += (sim.playerSkillGauge - this._displayGauge) * (1 - Math.exp(-10 * dt));
            if (Math.abs(this._displayGauge - this._lastDrawnGauge) > 0.4 || skillKey !== this._lastOrbState) {
                this._lastDrawnGauge = this._displayGauge;
                this._drawSkillGaugeRing(this._displayGauge / SKILL_GAUGE_MAX, canActivate, Boolean(orb));
            }

            if (skillKey !== this._lastOrbState) {
                this._lastOrbState = skillKey;
                if (this._orbIcon && this._orbIcon.isValid) this._orbIcon.destroy();
                const iconName = orb === 'speed' ? 'bolt' : orb === 'freeze' ? 'star' : orb === 'shield' ? 'shield' : surgeReady ? 'flame' : 'bolt';
                const iconColor = orb ? C.purple : surgeReady ? C.orange : C.mutedStroke;
                this._orbIcon = A.icon(this._orb, iconName, 0, 0, 28, iconColor);
                this._orbLabel.string =
                    orb === 'speed'
                        ? 'Tăng tốc'
                        : orb === 'shield'
                          ? 'Khiên'
                          : orb === 'freeze'
                            ? 'Đóng băng'
                            : surgeReady
                              ? 'Bùng nổ!'
                              : `${Math.floor(sim.playerSkillGauge)}% Kỹ năng`;
                UIBuilder.drawRoundedPanel(this._orbCaption, {
                    width: 82,
                    height: 20,
                    radius: 10,
                    fillColor: col(canActivate ? C.yellow : C.white),
                    strokeColor: col(C.purple),
                    strokeWidth: 1.5,
                });
                this._orbLabel.color = col(canActivate ? C.ink : C.purple);
                this._orb.getComponent(Button)!.interactable = canActivate;
            }
            if (canActivate) {
                this._orbPulseTime += dt * 5.2;
                const s = 1.0 + Math.sin(this._orbPulseTime) * 0.05;
                this._orb.setScale(s, s, 1);
            } else if (this._orb.scale.x !== 1) {
                this._orb.setScale(1, 1, 1);
            }

            const fmtSec = (sec: number) => (Math.ceil(sec * 2) * 0.5).toFixed(1);
            const statusStr =
                p.freezeTimer > 0
                    ? 'Đang bị làm chậm'
                    : p.shieldTimer > 0
                      ? `Khiên ${fmtSec(p.shieldTimer)}s`
                      : p.speedOrbTimer > 0
                        ? `Tăng tốc ${fmtSec(p.speedOrbTimer)}s`
                        : p.wallBoosting
                          ? 'Lướt ven biển!'
                          : '';
            if (statusStr !== this._lastStatus) {
                this._lastStatus = statusStr;
                this._status.string = statusStr;
            }
        }

        this._joyBase.active = this._joyKnob.active = joystick.active;
        if (joystick.active) {
            this._joyBase.setPosition(joystick.originX, joystick.originY);
            this._joyKnob.setPosition(joystick.knobX, joystick.knobY);
        }

        if (this._timer > 0) {
            this._timer -= dt;
            if (this._timer <= 0 && this._toast.active) this._toast.active = false;
        }
        this._hintTime -= dt;
        const showHint = !moved && this._hintTime > 0;
        if (this._hint.active !== showHint) this._hint.active = showHint;

        const halfW = this._viewHalfW;
        const halfH = this._viewHalfH - 20;
        const camX = camera.targetX;
        const camZ = camera.targetZ;
        const cull = camera.cullBounds;
        const leaderId = sim.getLeaderId();
        for (let i = 0; i < sim.contestants.length; i++) {
            const actor = sim.contestants[i];
            let entry = this._nameTags.get(actor.id);
            if (!entry) {
                const label = A.text(this._tags, 'NameTag_' + actor.id, actor.name, 0, 0, 12, actor.isBot ? C.white : C.yellow, 118);
                label.enableOutline = true;
                label.outlineColor = col(C.navy);
                label.outlineWidth = 2;
                entry = { label, lastText: actor.name };
                this._nameTags.set(actor.id, entry);
            }
            if (!actor.alive) {
                if (entry.label.node.active) entry.label.node.active = false;
                continue;
            }
            const ax = actor.prevX + (actor.x - actor.prevX) * alpha;
            const az = actor.prevZ + (actor.z - actor.prevZ) * alpha;
            if (actor.isBot) {
                const dx = ax - camX;
                const dz = az - camZ;
                if (Math.abs(dx) > cull.halfX || dz < cull.northZ || dz > cull.southZ) {
                    if (entry.label.node.active) entry.label.node.active = false;
                    continue;
                }
            }
            this._worldPos.set(ax, 2.4, az);
            camera.camera.convertToUINode(this._worldPos, this._tags, this._screenPos);
            const visible =
                Math.abs(this._screenPos.x) < halfW &&
                Math.abs(this._screenPos.y) < halfH &&
                this._screenPos.z <= 1;
            if (entry.label.node.active !== visible) entry.label.node.active = visible;
            if (visible) {
                const tagStr = `${actor.id === leaderId ? '#1 ' : ''}${actor.isBot ? actor.theme.shortLabel : actor.name}`;
                if (entry.lastText !== tagStr) {
                    entry.lastText = tagStr;
                    entry.label.string = tagStr;
                }
                entry.label.node.setPosition(this._screenPos.x, this._screenPos.y);
            }
        }
    }

    private _drawSkillGaugeRing(ratio: number, ready: boolean, hasOrb: boolean): void {
        const g = this._orbRing;
        g.clear();
        const r = 32;
        const clamped = Math.max(0, Math.min(1, ratio));
        if (clamped <= 0.01 && !hasOrb) return;

        const sweep = hasOrb ? Math.PI * 2 : clamped * Math.PI * 2;
        const segs = Math.max(6, Math.ceil((sweep / (Math.PI * 2)) * 28));
        g.strokeColor = col(hasOrb ? C.sky : ready ? C.yellow : C.lime);
        g.lineWidth = 4.5;
        g.lineCap = Graphics.LineCap.ROUND;
        for (let i = 0; i <= segs; i++) {
            const a = Math.PI * 0.5 - (i / segs) * sweep;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
        }
        g.stroke();
    }

    public clearNameTags(): void {
        for (const entry of this._nameTags.values()) entry.label.node.destroy();
        this._nameTags.clear();
    }

    public destroy(): void {
        this.clearNameTags();
        this._mapFrame.destroy();
        this.root.destroy();
    }
}
