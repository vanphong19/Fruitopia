import {
    Button,
    Color,
    Graphics,
    Label,
    Node,
    Sprite,
    SpriteFrame,
    Texture2D,
    UITransform,
    Vec3,
    Widget,
} from 'cc';
import { IGameConfig } from '../config/GameConfig';
import {
    ActiveSkillOrb,
    ContestantState,
    GameSimulation,
    LeaderboardEntry,
    MATCH_MILESTONES,
} from '../core/GameSimulation';
import { JoystickVisualState } from '../input/InputController';
import { CameraFollowController } from '../rendering/CameraFollowController';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

interface LeaderboardRow {
    root: Node;
    bg: Graphics;
    rankLabel: Label;
    nameLabel: Label;
    pctLabel: Label;
    lastActive: boolean;
    lastHexCss: string;
    lastIsPlayer: boolean | null;
    lastRankText: string;
    lastNameText: string;
    lastPctText: string;
}

interface NameTagEntry {
    label: Label;
    lastText: string;
    lastIsPlayer: boolean | null;
}

interface MilestoneNodeRef {
    node: Node;
    bg: Graphics;
    iconG: Graphics;
    reached: boolean;
}

const TAG_PLAYER_COLOR = new Color(255, 244, 130, 255);
const TAG_BOT_COLOR = new Color(255, 255, 255, 255);
const WHITE_COLOR = new Color(255, 255, 255, 255);
const GOLD_COLOR = new Color(255, 232, 92, 255);
const BAR_TRACK_H = 20;

/**
 * Paper.io 2-inspired In-Game HUD (ResponsiveLayout-driven, zero overlaps):
 * - Top: Pause button, Kill counter pill, Victory-scaled Milestone Progress Bar with vector reward icons, Leaderboard
 * - Dynamic Status Pill (Shield / Turbo / Wall Boost +X% / Slowed) — properly cleared on match start
 * - Bottom-Left: Shaped Island Minimap + live player dot
 * - Bottom-Right: Circular Power-Up Orb Skill Button with crisp vector symbols
 */
export class HudView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private _config: IGameConfig;
    private _barTrackW: number = 236;
    private _lbRowW: number = 156;
    private _minimapSize: number = 96;

    // Top milestone bar
    private readonly _topBarHolder: Node;
    private readonly _topBarWidget: Widget;
    private readonly _trackNode: Node;
    private readonly _fillNode: Node;
    private readonly _topBarFill: Graphics;
    private readonly _topPercentLabel: Label;
    private readonly _bestMarkerNode: Node;
    private readonly _goalNode: Node;
    private readonly _milestoneNodes: MilestoneNodeRef[] = [];

    // Pause, Kills & Status Pill
    private readonly _pauseBtnNode: Node;
    private readonly _pauseBtnWidget: Widget;
    private readonly _killPillNode: Node;
    private readonly _killPillWidget: Widget;
    private readonly _killsLabel: Label;
    private readonly _statusPillNode: Node;
    private readonly _statusPillWidget: Widget;
    private readonly _statusPillBg: Graphics;
    private readonly _statusPillLabel: Label;

    // Leaderboard
    private readonly _lbHolder: Node;
    private readonly _lbWidget: Widget;
    private readonly _lbRows: LeaderboardRow[] = [];

    // Minimap
    private readonly _mapFrame: Node;
    private readonly _mapWidget: Widget;
    private readonly _mapSpriteNode: Node;
    private readonly _minimapDot: Node;

    // Orb skill button
    private readonly _orbBtnNode: Node;
    private readonly _orbWidget: Widget;
    private readonly _orbBtnBg: Graphics;
    private readonly _orbIconG: Graphics;
    private readonly _orbSubLabel: Label;

    // Dynamic overlays
    private readonly _joystickRoot: Node;
    private readonly _joystickBase: Node;
    private readonly _joystickKnob: Node;
    private readonly _toastNode: Node;
    private readonly _toastWidget: Widget;
    private readonly _toastLabel: Label;
    private readonly _hintNode: Node;
    private readonly _hintWidget: Widget;
    private readonly _hintLabel: Label;
    private readonly _nameTagRoot: Node;
    private readonly _nameTags: Map<number, NameTagEntry> = new Map();
    private readonly _seenTagIds: Set<number> = new Set();

    private _toastTimer: number = 0;
    private _hintTimer: number = 4.2;
    private _lastBarWidth: number = -1;
    private _lastBarThemeId: string = '';
    private _lastStateVersion: number = -1;
    private _lastPercentText: string = '';
    private _lastKills: number = -1;
    private _lastStatusKey: string = '';
    private _lastOrbKey: string = '';
    private _lastMilestoneMask: number = -1;
    private _bestPercentRef: number = 0;
    private _lastJoyOriginX: number = Number.NaN;
    private _lastJoyOriginY: number = Number.NaN;
    private _lastJoyKnobX: number = Number.NaN;
    private _lastJoyKnobY: number = Number.NaN;

    private readonly _tmpScreenPos = new Vec3();
    private readonly _tmpWorldPos = new Vec3();
    private readonly _tmpColor = new Color();

    constructor(
        canvasNode: Node,
        config: IGameConfig,
        minimapTexture: Texture2D,
        callbacks: {
            onActivateOrb: () => void;
            onPause?: () => void;
        }
    ) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._config = config;

        this.root = UIBuilder.createUINode('HudRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        // Layer 0: Floating world-projected character name tags
        this._nameTagRoot = UIBuilder.createUINode('NameTagsLayer', this.root);
        UIBuilder.stretchFull(this._nameTagRoot);

        // Layer 1: Pre-drawn movable Virtual Joystick
        this._joystickRoot = UIBuilder.createUINode('VirtualJoystick', this.root);
        UIBuilder.stretchFull(this._joystickRoot);

        this._joystickBase = UIBuilder.createUINode('JoystickBase', this._joystickRoot, 116, 116);
        const baseG = this._joystickBase.addComponent(Graphics);
        baseG.fillColor = new Color(18, 34, 62, 55);
        baseG.strokeColor = new Color(255, 255, 255, 165);
        baseG.lineWidth = 3;
        baseG.circle(0, 0, 54);
        baseG.fill();
        baseG.stroke();

        this._joystickKnob = UIBuilder.createUINode('JoystickKnob', this._joystickRoot, 44, 44);
        const knobG = this._joystickKnob.addComponent(Graphics);
        knobG.fillColor = new Color(255, 255, 255, 220);
        knobG.circle(0, 0, 20);
        knobG.fill();
        this._joystickRoot.active = false;

        // ============================================================
        // PAUSE BUTTON (44x44 safe touch target, top-left)
        // ============================================================
        this._pauseBtnNode = UIBuilder.createUINode('PauseButton', this.root, 44, 44);
        this._pauseBtnWidget = UIBuilder.alignWidget(this._pauseBtnNode, { top: 12, left: 12 });
        UIBuilder.drawRoundedPanel(this._pauseBtnNode, {
            width: 40,
            height: 40,
            radius: 20,
            fillColor: new Color(28, 52, 98, 228),
            strokeColor: new Color(255, 255, 255, 220),
            strokeWidth: 2.5,
            shadowColor: new Color(12, 24, 52, 130),
            shadowOffsetY: -3,
        });
        const pauseIconG = UIBuilder.createUINode('PauseIcon', this._pauseBtnNode, 24, 24).addComponent(Graphics);
        UIIcons.drawPause(pauseIconG, 0, 0, 8.5);
        const pauseBtnComp = this._pauseBtnNode.addComponent(Button);
        pauseBtnComp.transition = Button.Transition.SCALE;
        pauseBtnComp.zoomScale = 0.92;
        pauseBtnComp.duration = 0.08;
        this._pauseBtnNode.on(Button.EventType.CLICK, () => callbacks.onPause?.());

        // ============================================================
        // TOP-CENTER: Victory-Scaled Milestone Progress Bar
        // ============================================================
        this._topBarHolder = UIBuilder.createUINode('TopProgressHolder', this.root, this._barTrackW + 24, 52);
        this._topBarWidget = UIBuilder.alignWidget(this._topBarHolder, { top: 16, horizontalCenter: 0 });

        this._trackNode = UIBuilder.createUINode('TopBarTrack', this._topBarHolder, this._barTrackW, BAR_TRACK_H);
        this._trackNode.setPosition(0, 2, 0);

        this._fillNode = UIBuilder.createUINode('TopBarFill', this._topBarHolder, this._barTrackW, BAR_TRACK_H);
        this._fillNode.setPosition(-this._barTrackW * 0.5, 2, 0);
        this._topBarFill = this._fillNode.addComponent(Graphics);

        this._topPercentLabel = UIBuilder.createLabel('TopPctLbl', this._topBarHolder, '0.0%', 12, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 26, 58, 235),
            outlineWidth: 2,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 58,
            height: 20,
        });

        // BEST yellow dot & label underneath track
        this._bestMarkerNode = UIBuilder.createUINode('BestMarker', this._topBarHolder, 44, 18);
        const bmG = this._bestMarkerNode.addComponent(Graphics);
        bmG.fillColor = new Color(255, 224, 52, 255);
        bmG.circle(0, 6, 3.5);
        bmG.fill();
        UIBuilder.createLabel('BestLbl', this._bestMarkerNode, 'BEST', 9, GOLD_COLOR, {
            bold: true,
            outlineColor: new Color(18, 28, 56, 230),
            outlineWidth: 2,
            width: 40,
            height: 14,
        }).node.setPosition(0, -3, 0);
        this._bestMarkerNode.active = false;

        // 3 Milestone reward pins along top bar (positioned cleanly ABOVE the track so never overlapping % text)
        for (let i = 0; i < MATCH_MILESTONES.length; i++) {
            const pinNode = UIBuilder.createUINode(`Milestone_${i}`, this._topBarHolder, 22, 22);
            const bg = pinNode.addComponent(Graphics);
            const iconG = UIBuilder.createUINode('MsIcon', pinNode, 18, 18).addComponent(Graphics);
            this._milestoneNodes.push({ node: pinNode, bg, iconG, reached: false });
        }

        // Right-end Crown Goal marker
        this._goalNode = UIBuilder.createUINode('GoalCrownPin', this._topBarHolder, 24, 24);
        const goalG = this._goalNode.addComponent(Graphics);
        goalG.fillColor = new Color(255, 206, 42, 255);
        goalG.strokeColor = WHITE_COLOR;
        goalG.lineWidth = 2;
        goalG.circle(0, 0, 11.5);
        goalG.fill();
        goalG.stroke();
        const crownIcon = UIBuilder.createUINode('GoalCrownIcon', this._goalNode, 18, 18).addComponent(Graphics);
        UIIcons.drawCrown(crownIcon, 0, -0.5, 6.5, new Color(148, 72, 4, 255));

        // ============================================================
        // KILL COUNTER PILL (with vector crossed-blades icon)
        // ============================================================
        this._killPillNode = UIBuilder.createUINode('KillPill', this.root, 72, 32);
        UIBuilder.drawRoundedPanel(this._killPillNode, {
            width: 72,
            height: 32,
            radius: 15,
            fillColor: new Color(255, 255, 255, 236),
            strokeColor: new Color(36, 72, 148, 225),
            strokeWidth: 2,
        });
        this._killPillWidget = UIBuilder.alignWidget(this._killPillNode, { top: 16, left: 66 });

        const killIconBadge = UIBuilder.createUINode('KillIconBadge', this._killPillNode, 22, 22);
        killIconBadge.setPosition(-20, 0, 0);
        const kbG = killIconBadge.addComponent(Graphics);
        kbG.fillColor = new Color(242, 62, 102, 255);
        kbG.circle(0, 0, 10);
        kbG.fill();
        UIIcons.drawSlashKill(kbG, 0, 0, 5.2);

        this._killsLabel = UIBuilder.createLabel('KillsVal', this._killPillNode, '0', 16, new Color(28, 46, 92, 255), {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.CENTER,
            width: 36,
            height: 24,
        });
        this._killsLabel.node.setPosition(12, 0, 0);

        // ============================================================
        // DYNAMIC WALL-BOOST / ACTIVE ORB STATUS PILL
        // ============================================================
        this._statusPillNode = UIBuilder.createUINode('StatusPill', this.root, 146, 26);
        this._statusPillBg = this._statusPillNode.addComponent(Graphics);
        this._statusPillWidget = UIBuilder.alignWidget(this._statusPillNode, { top: 64, left: 12 });
        this._statusPillLabel = UIBuilder.createLabel('StatusTxt', this._statusPillNode, '', 11, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 28, 56, 225),
            outlineWidth: 2,
            width: 136,
            height: 20,
            overflow: Label.Overflow.SHRINK,
        });
        this._statusPillNode.active = false;

        // ============================================================
        // LEADERBOARD (Top 3 + Auto-Pinned Player Rank Row)
        // ============================================================
        this._lbHolder = UIBuilder.createUINode('LeaderboardHolder', this.root, this._lbRowW, 118);
        this._lbWidget = UIBuilder.alignWidget(this._lbHolder, { top: 14, right: 14 });

        for (let i = 0; i < 4; i++) {
            const rowNode = UIBuilder.createUINode(`LbRow_${i}`, this._lbHolder, this._lbRowW, 25);
            const yPos = i < 3 ? 42 - i * 27 : -44;
            rowNode.setPosition(0, yPos, 0);
            const bg = rowNode.addComponent(Graphics);

            const rankLabel = UIBuilder.createLabel('Rank', rowNode, `${i + 1}`, 11, GOLD_COLOR, {
                bold: true,
                outlineColor: new Color(16, 28, 56, 240),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.CENTER,
                width: 24,
                height: 20,
            });

            const nameLabel = UIBuilder.createLabel('Name', rowNode, '', 11, WHITE_COLOR, {
                bold: true,
                outlineColor: new Color(16, 28, 56, 210),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 72,
                height: 20,
                overflow: Label.Overflow.SHRINK,
            });

            const pctLabel = UIBuilder.createLabel('Pct', rowNode, '', 11, WHITE_COLOR, {
                bold: true,
                outlineColor: new Color(16, 28, 56, 220),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.RIGHT,
                width: 44,
                height: 20,
                overflow: Label.Overflow.SHRINK,
            });

            rowNode.active = false;
            this._lbRows.push({
                root: rowNode,
                bg,
                rankLabel,
                nameLabel,
                pctLabel,
                lastActive: false,
                lastHexCss: '',
                lastIsPlayer: null,
                lastRankText: '',
                lastNameText: '',
                lastPctText: '',
            });
        }

        // ============================================================
        // BOTTOM-LEFT: Shaped Arena Minimap
        // ============================================================
        this._mapFrame = UIBuilder.createUINode(
            'MinimapFrame',
            this.root,
            this._minimapSize + 10,
            this._minimapSize + 10
        );
        this._mapWidget = UIBuilder.alignWidget(this._mapFrame, { bottom: 16, left: 14 });

        this._mapSpriteNode = UIBuilder.createUINode(
            'MinimapSprite',
            this._mapFrame,
            this._minimapSize,
            this._minimapSize
        );
        const sprite = this._mapSpriteNode.addComponent(Sprite);
        const sf = new SpriteFrame();
        sf.packable = false;
        sf.texture = minimapTexture;
        sprite.spriteFrame = sf;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;

        this._minimapDot = UIBuilder.createUINode('PlayerDot', this._mapFrame, 10, 10);
        const dotG = this._minimapDot.addComponent(Graphics);
        dotG.fillColor = WHITE_COLOR;
        dotG.strokeColor = new Color(18, 32, 64, 255);
        dotG.lineWidth = 2;
        dotG.circle(0, 0, 4.5);
        dotG.fill();
        dotG.stroke();

        // ============================================================
        // BOTTOM-RIGHT: Active Power-Up Orb Skill Button (vector icon)
        // ============================================================
        this._orbBtnNode = UIBuilder.createUINode('OrbSkillButton', this.root, 68, 68);
        this._orbBtnBg = this._orbBtnNode.addComponent(Graphics);
        this._orbWidget = UIBuilder.alignWidget(this._orbBtnNode, { bottom: 22, right: 16 });

        const orbIconNode = UIBuilder.createUINode('OrbVectorIcon', this._orbBtnNode, 34, 34);
        orbIconNode.setPosition(0, 7, 0);
        this._orbIconG = orbIconNode.addComponent(Graphics);

        this._orbSubLabel = UIBuilder.createLabel('OrbHint', this._orbBtnNode, 'EMPTY', 9, new Color(230, 242, 255, 235), {
            bold: true,
            outlineColor: new Color(14, 24, 52, 220),
            outlineWidth: 1.5,
            width: 58,
            height: 16,
            overflow: Label.Overflow.SHRINK,
        });
        this._orbSubLabel.node.setPosition(0, -16, 0);

        const orbBtn = this._orbBtnNode.addComponent(Button);
        orbBtn.transition = Button.Transition.SCALE;
        orbBtn.zoomScale = 0.92;
        orbBtn.duration = 0.08;
        this._orbBtnNode.on(Button.EventType.CLICK, callbacks.onActivateOrb);
        this._redrawOrbButton(null);

        // Center-Top Transient Toast
        this._toastNode = UIBuilder.createUINode('EventToast', this.root, 260, 36);
        this._toastNode.addComponent(Graphics);
        this._toastWidget = UIBuilder.alignWidget(this._toastNode, { top: 100, horizontalCenter: 0 });
        this._toastLabel = UIBuilder.createLabel('ToastLabel', this._toastNode, '', 13, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 24, 38, 225),
            outlineWidth: 2,
            width: 242,
            height: 24,
            overflow: Label.Overflow.SHRINK,
        });
        this._toastNode.active = false;

        // Bottom-Center Dismissible Onboarding Hint
        this._hintNode = UIBuilder.createUINode('ControlHint', this.root, 290, 32);
        this._hintWidget = UIBuilder.alignWidget(this._hintNode, { bottom: 22, horizontalCenter: 0 });
        this._hintLabel = UIBuilder.createLabel(
            'HintText',
            this._hintNode,
            'Drag or WASD • Hug Wall for Turbo Boost!',
            11,
            new Color(240, 248, 255, 255),
            { bold: true, width: 274, height: 22, overflow: Label.Overflow.SHRINK }
        );

        this.refreshLayout();
        this.root.active = false;
    }

    public applyConfig(config: IGameConfig): void {
        this._config = config;
        this._relayoutProgressBar();
    }

    public refreshLayout(): void {
        const m = ResponsiveLayout.getMetrics(this._canvasTransform);
        const h = m.hud;

        // Pause button
        this._pauseBtnWidget.top = h.pauseTop;
        this._pauseBtnWidget.left = h.pauseLeft;

        // Kill pill (right on Portrait Row 1, next to Pause on Landscape)
        if (h.killAnchorRight) {
            this._killPillWidget.isAlignLeft = false;
            this._killPillWidget.isAlignRight = true;
            this._killPillWidget.right = h.killRight;
        } else {
            this._killPillWidget.isAlignRight = false;
            this._killPillWidget.isAlignLeft = true;
            this._killPillWidget.left = h.killLeft;
        }
        this._killPillWidget.top = h.killTop;

        // Progress bar
        this._barTrackW = Math.round(h.progressW);
        this._topBarWidget.top = h.progressTop;
        this._topBarWidget.horizontalCenter = h.killAnchorRight ? -10 : 0;
        this._relayoutProgressBar();

        // Status pill (left on Portrait Row 2, centered under bar on Landscape)
        this._statusPillWidget.top = h.statusPillTop;
        if (h.statusPillCentered) {
            this._statusPillWidget.isAlignLeft = false;
            this._statusPillWidget.isAlignHorizontalCenter = true;
            this._statusPillWidget.horizontalCenter = 0;
        } else {
            this._statusPillWidget.isAlignHorizontalCenter = false;
            this._statusPillWidget.isAlignLeft = true;
            this._statusPillWidget.left = h.statusPillLeft;
        }

        // Leaderboard
        this._lbRowW = Math.round(h.leaderboardW);
        this._lbHolder.getComponent(UITransform)!.setContentSize(this._lbRowW, 118);
        this._lbWidget.top = h.leaderboardTop;
        this._lbWidget.right = h.leaderboardRight;
        const halfLb = this._lbRowW * 0.5;
        const nameW = Math.max(54, this._lbRowW - 76);
        for (let i = 0; i < this._lbRows.length; i++) {
            const row = this._lbRows[i];
            row.root.getComponent(UITransform)!.setContentSize(this._lbRowW, 25);
            row.rankLabel.node.setPosition(-halfLb + 14, 0, 0);
            row.nameLabel.node.getComponent(UITransform)!.setContentSize(nameW, 20);
            row.nameLabel.node.setPosition(-halfLb + 28 + nameW * 0.5, 0, 0);
            row.pctLabel.node.setPosition(halfLb - 24, 0, 0);
            row.lastHexCss = ''; // Force redraw with new width
        }

        // Toast
        this._toastWidget.top = h.toastTop;

        // Minimap
        this._minimapSize = h.minimapSize;
        this._mapFrame.getComponent(UITransform)!.setContentSize(this._minimapSize + 10, this._minimapSize + 10);
        this._mapSpriteNode.getComponent(UITransform)!.setContentSize(this._minimapSize, this._minimapSize);
        this._mapWidget.left = h.minimapLeft;
        this._mapWidget.bottom = h.minimapBottom;

        // Orb button
        this._orbWidget.right = h.orbRight;
        this._orbWidget.bottom = h.orbBottom;

        // Control Hint
        const hintW = Math.round(h.hintW);
        this._hintNode.getComponent(UITransform)!.setContentSize(hintW, 32);
        this._hintLabel.node.getComponent(UITransform)!.setContentSize(hintW - 18, 22);
        this._hintWidget.bottom = h.hintBottom;
        UIBuilder.drawRoundedPanel(this._hintNode, {
            width: hintW,
            height: 32,
            radius: 15,
            fillColor: new Color(20, 36, 68, 200),
            strokeColor: new Color(255, 255, 255, 115),
            strokeWidth: 1.5,
        });
    }

    private _relayoutProgressBar(): void {
        const w = this._barTrackW;
        const victoryPct = Math.max(1, this._config.VICTORY_PERCENT || 100);
        this._topBarHolder.getComponent(UITransform)!.setContentSize(w + 26, 52);
        this._trackNode.getComponent(UITransform)!.setContentSize(w, BAR_TRACK_H);
        UIBuilder.drawRoundedPanel(this._trackNode, {
            width: w,
            height: BAR_TRACK_H,
            radius: 10,
            fillColor: new Color(36, 52, 118, 228),
            strokeColor: new Color(255, 255, 255, 215),
            strokeWidth: 2,
        });

        this._fillNode.getComponent(UITransform)!.setContentSize(w, BAR_TRACK_H);
        this._fillNode.setPosition(-w * 0.5, 2, 0);

        // Place % text cleanly inside left edge of bar (never overlapping milestone pins which sit at y=18)
        this._topPercentLabel.node.setPosition(-w * 0.5 + 36, 2, 0);

        for (let i = 0; i < this._milestoneNodes.length; i++) {
            const m = MATCH_MILESTONES[i];
            const frac = Math.max(0.14, Math.min(0.92, m.threshold / victoryPct));
            const mx = -w * 0.5 + frac * w;
            this._milestoneNodes[i].node.setPosition(mx, 18, 0);
        }

        this._goalNode.setPosition(w * 0.5 + 4, 2, 0);
        this._lastBarWidth = -1;
        this.setBestPercent(this._bestPercentRef);
    }

    public setBestPercent(bestPct: number): void {
        this._bestPercentRef = Math.max(0, Math.min(100, bestPct));
        const victoryPct = Math.max(1, this._config.VICTORY_PERCENT || 100);
        if (this._bestPercentRef > 0.5) {
            this._bestMarkerNode.active = true;
            const frac = Math.min(1, this._bestPercentRef / victoryPct);
            const bx = -this._barTrackW * 0.5 + frac * this._barTrackW;
            this._bestMarkerNode.setPosition(bx, -15, 0);
        } else {
            this._bestMarkerNode.active = false;
        }
    }

    public setVisible(visible: boolean): void {
        this.root.active = visible;
        if (visible) {
            this.refreshLayout();
            this._hintTimer = 4.6;
            this._hintNode.active = true;
            this._toastTimer = 0;
            this._toastNode.active = false;
            // CRITICAL FIX: Explicitly hide StatusPill so previous match's WALL BOOST pill never stays stuck!
            this._statusPillNode.active = false;
            this._lastStatusKey = '';
            this._lastBarWidth = -1;
            this._lastBarThemeId = '';
            this._lastStateVersion = -1;
            this._lastPercentText = '';
            this._lastKills = -1;
            this._lastOrbKey = '';
            this._lastMilestoneMask = -1;
            this._joystickRoot.active = false;
            this._redrawOrbButton(null);
            this._updateMilestones(0);
        }
    }

    public showToast(text: string, accentColor: Color): void {
        this._toastTimer = 2.0;
        this._toastNode.active = true;
        this._toastLabel.string = text;
        UIBuilder.drawRoundedPanel(this._toastNode, {
            width: 260,
            height: 36,
            radius: 17,
            fillColor: accentColor,
            strokeColor: new Color(255, 255, 255, 235),
            strokeWidth: 2.5,
        });
    }

    public update(
        sim: GameSimulation,
        cameraCtrl: CameraFollowController,
        joystick: JoystickVisualState,
        hasMoved: boolean,
        dt: number,
        renderAlpha: number = 1.0
    ): void {
        if (!this.root.active) return;

        const player = sim.player;
        const stateChanged = sim.stateVersion !== this._lastStateVersion;
        const victoryPct = Math.max(1, this._config.VICTORY_PERCENT || 100);

        if (stateChanged) {
            this._lastStateVersion = sim.stateVersion;
            if (player) {
                const pct = player.territoryPercent;
                const pctText = `${pct.toFixed(1)}%`;
                if (pctText !== this._lastPercentText) {
                    this._lastPercentText = pctText;
                    this._topPercentLabel.string = pctText;
                }
                if (player.kills !== this._lastKills) {
                    this._lastKills = player.kills;
                    this._killsLabel.string = `${player.kills}`;
                }

                const fillFrac = Math.min(1, pct / victoryPct);
                const targetBarW = Math.max(12, Math.min(this._barTrackW, fillFrac * this._barTrackW));
                const themeId = player.territoryTheme.id;
                if (Math.abs(targetBarW - this._lastBarWidth) > 0.5 || this._lastBarThemeId !== themeId) {
                    this._lastBarWidth = targetBarW;
                    this._lastBarThemeId = themeId;
                    this._topBarFill.clear();
                    const tc = player.territoryTheme.territoryColor;
                    this._tmpColor.set(tc.r, tc.g, tc.b, 255);
                    this._topBarFill.fillColor = this._tmpColor;
                    const fw = Math.max(8, targetBarW - 4);
                    UIBuilder.drawSafeRoundedPath(this._topBarFill, 2, -7.5, fw, 15, 7);
                    this._topBarFill.fill();
                }

                this._redrawOrbButton(player.storedOrb);
            }

            if (sim.reachedMilestoneMask !== this._lastMilestoneMask) {
                this._updateMilestones(sim.reachedMilestoneMask);
            }

            const top3 = sim.getLeaderboard(3);
            const playerRank = sim.getPlayerRankEntry();
            this._updateLeaderboard(top3, playerRank);
        }

        if (player) {
            this._updateStatusPill(player);
            if (player.alive) {
                if (!this._minimapDot.active) this._minimapDot.active = true;
                const invHalfWorld = 2 / this._config.WORLD_SIZE;
                const r = this._minimapSize * 0.5;
                this._minimapDot.setPosition(player.x * invHalfWorld * r, -player.z * invHalfWorld * r, 0);
            } else if (this._minimapDot.active) {
                this._minimapDot.active = false;
            }
        }

        this._updateJoystick(joystick);

        if (this._toastTimer > 0) {
            this._toastTimer -= dt;
            if (this._toastTimer <= 0) {
                this._toastNode.active = false;
            }
        }
        if (this._hintNode.active) {
            this._hintTimer -= dt;
            if (hasMoved || this._hintTimer <= 0) {
                this._hintNode.active = false;
            }
        }

        this._updateNameTags(sim.contestants, sim.getLeaderId(), cameraCtrl, renderAlpha);
    }

    private _updateMilestones(mask: number): void {
        this._lastMilestoneMask = mask;
        for (let i = 0; i < this._milestoneNodes.length; i++) {
            const nodeRef = this._milestoneNodes[i];
            const reached = (mask & (1 << i)) !== 0;
            nodeRef.reached = reached;
            const g = nodeRef.bg;
            g.clear();
            g.fillColor = reached
                ? new Color(54, 212, 108, 255)
                : i === 0
                  ? new Color(255, 198, 36, 255)
                  : i === 1
                    ? new Color(36, 178, 246, 255)
                    : new Color(255, 138, 38, 255);
            g.strokeColor = WHITE_COLOR;
            g.lineWidth = 1.8;
            g.circle(0, 0, 9.5);
            g.fill();
            g.stroke();

            const ig = nodeRef.iconG;
            ig.clear();
            if (reached) {
                UIIcons.drawCheck(ig, 0, 0, 5.2, WHITE_COLOR);
            } else if (i === 0) {
                UIIcons.drawCoin(ig, 0, 0, 5.2);
            } else if (i === 1) {
                UIIcons.drawGem(ig, 0, 0, 5.0);
            } else {
                UIIcons.drawChest(ig, 0, 0, 4.8);
            }
        }
    }

    private _updateStatusPill(p: ContestantState): void {
        let key = '';
        let text = '';
        let r = 36;
        let g = 188;
        let b = 250;

        if (p.shieldTimer > 0) {
            key = `shield_${Math.ceil(p.shieldTimer)}`;
            text = `SHIELD ${Math.ceil(p.shieldTimer)}s`;
            r = 28;
            g = 196;
            b = 248;
        } else if (p.speedOrbTimer > 0) {
            key = `speed_${Math.ceil(p.speedOrbTimer)}`;
            text = `TURBO ${Math.ceil(p.speedOrbTimer)}s`;
            r = 255;
            g = 148;
            b = 18;
        } else if (p.wallBoosting) {
            const boostPct = Math.max(1, Math.round((this._config.WALL_BOOST_MULTIPLIER - 1) * 100));
            key = `wall_${boostPct}`;
            text = `WALL BOOST +${boostPct}%`;
            r = 22;
            g = 186;
            b = 236;
        } else if (p.freezeTimer > 0) {
            key = `freeze_${Math.ceil(p.freezeTimer)}`;
            text = `SLOWED ${Math.ceil(p.freezeTimer)}s`;
            r = 136;
            g = 92;
            b = 246;
        }

        if (key === this._lastStatusKey) return;
        this._lastStatusKey = key;

        if (!key) {
            this._statusPillNode.active = false;
            return;
        }
        this._statusPillNode.active = true;
        this._statusPillLabel.string = text;
        this._statusPillBg.clear();
        this._tmpColor.set(r, g, b, 238);
        this._statusPillBg.fillColor = this._tmpColor;
        this._statusPillBg.strokeColor = WHITE_COLOR;
        this._statusPillBg.lineWidth = 2;
        UIBuilder.drawSafeRoundedPath(this._statusPillBg, -73, -13, 146, 26, 12);
        this._statusPillBg.fill();
        this._statusPillBg.stroke();
    }

    private _redrawOrbButton(orb: ActiveSkillOrb | null): void {
        const key = orb ?? 'none';
        if (key === this._lastOrbKey) return;
        this._lastOrbKey = key;

        const g = this._orbBtnBg;
        g.clear();
        this._orbIconG.clear();

        if (!orb) {
            g.fillColor = new Color(36, 52, 92, 138);
            g.strokeColor = new Color(255, 255, 255, 105);
            g.lineWidth = 2.5;
            g.circle(0, 0, 31);
            g.fill();
            g.stroke();

            // Subtle hollow orb ring glyph
            this._orbIconG.strokeColor = new Color(220, 236, 255, 140);
            this._orbIconG.lineWidth = 2.2;
            this._orbIconG.circle(0, 0, 9);
            this._orbIconG.stroke();

            this._orbSubLabel.string = 'NO ORB';
            return;
        }

        const fill =
            orb === 'speed'
                ? new Color(255, 162, 16, 245)
                : orb === 'shield'
                  ? new Color(32, 206, 252, 245)
                  : new Color(152, 88, 252, 245);
        g.fillColor = new Color(14, 24, 52, 110);
        g.circle(0, -4, 33);
        g.fill();
        g.fillColor = fill;
        g.strokeColor = WHITE_COLOR;
        g.lineWidth = 3.5;
        g.circle(0, 0, 32);
        g.fill();
        g.stroke();

        UIIcons.drawOrbSymbol(this._orbIconG, 0, 0, 12.5, orb);
        this._orbSubLabel.string = orb === 'speed' ? 'TURBO' : orb === 'shield' ? 'SHIELD' : 'FREEZE';
    }

    private _updateLeaderboard(top3: readonly LeaderboardEntry[], playerRank: LeaderboardEntry | null): void {
        const rowsToShow: (LeaderboardEntry | null)[] = [
            top3[0] ?? null,
            top3[1] ?? null,
            top3[2] ?? null,
            playerRank && playerRank.rank > 3 ? playerRank : null,
        ];

        const halfW = this._lbRowW * 0.5;
        for (let i = 0; i < 4; i++) {
            const row = this._lbRows[i];
            const e = rowsToShow[i];
            if (!e) {
                if (row.lastActive) {
                    row.root.active = false;
                    row.lastActive = false;
                }
                continue;
            }
            if (!row.lastActive) {
                row.root.active = true;
                row.lastActive = true;
            }

            if (row.lastHexCss !== e.hexCss || row.lastIsPlayer !== e.isPlayer) {
                row.lastHexCss = e.hexCss;
                row.lastIsPlayer = e.isPlayer;
                row.bg.clear();
                this._tmpColor.fromHEX(e.hexCss);
                row.bg.fillColor = this._tmpColor;
                row.bg.strokeColor = e.isPlayer ? GOLD_COLOR : WHITE_COLOR;
                row.bg.lineWidth = e.isPlayer ? 2.5 : 1.5;
                UIBuilder.drawSafeRoundedPath(row.bg, -halfW, -12, this._lbRowW, 24, 10.5);
                row.bg.fill();
                row.bg.stroke();
            }

            const rankText = e.rank === 1 ? '#1' : `${e.rank}`;
            if (row.lastRankText !== rankText) {
                row.lastRankText = rankText;
                row.rankLabel.string = rankText;
            }

            if (row.lastNameText !== e.name) {
                row.lastNameText = e.name;
                row.nameLabel.string = e.name;
            }

            const pctText = `${e.percent.toFixed(1)}%`;
            if (row.lastPctText !== pctText) {
                row.lastPctText = pctText;
                row.pctLabel.string = pctText;
            }
        }
    }

    private _updateJoystick(j: JoystickVisualState): void {
        if (!j.active) {
            if (this._joystickRoot.active) {
                this._joystickRoot.active = false;
            }
            return;
        }
        if (!this._joystickRoot.active) {
            this._joystickRoot.active = true;
            this._lastJoyOriginX = Number.NaN;
            this._lastJoyKnobX = Number.NaN;
        }
        if (j.originX !== this._lastJoyOriginX || j.originY !== this._lastJoyOriginY) {
            this._lastJoyOriginX = j.originX;
            this._lastJoyOriginY = j.originY;
            this._joystickBase.setPosition(j.originX, j.originY, 0);
        }
        if (j.knobX !== this._lastJoyKnobX || j.knobY !== this._lastJoyKnobY) {
            this._lastJoyKnobX = j.knobX;
            this._lastJoyKnobY = j.knobY;
            this._joystickKnob.setPosition(j.knobX, j.knobY, 0);
        }
    }

    private _updateNameTags(
        contestants: readonly ContestantState[],
        leaderId: number | null,
        cameraCtrl: CameraFollowController,
        renderAlpha: number
    ): void {
        const a = renderAlpha < 0 ? 0 : renderAlpha > 1 ? 1 : renderAlpha;
        const seen = this._seenTagIds;
        seen.clear();
        const halfW = this._canvasTransform.width * 0.5;
        const halfH = this._canvasTransform.height * 0.5;
        const clampX = Math.max(40, halfW - 52);
        const clampY = Math.max(40, halfH - 36);
        const camX = cameraCtrl.targetX;
        const camZ = cameraCtrl.targetZ;

        // Support dynamic cull bounds once Phase 5 adds them on CameraFollowController
        const dynBounds = (cameraCtrl as unknown as { cullBounds?: { halfX: number; northZ: number; southZ: number } })
            .cullBounds;
        const cullHalfX = dynBounds ? dynBounds.halfX : 34;
        const cullNorthZ = dynBounds ? dynBounds.northZ : -30;
        const cullSouthZ = dynBounds ? dynBounds.southZ : 18;

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            seen.add(c.id);

            let entry = this._nameTags.get(c.id);
            if (!entry) {
                const lbl = UIBuilder.createLabel(`Tag_${c.id}`, this._nameTagRoot, c.name, 13, TAG_BOT_COLOR, {
                    bold: true,
                    outlineColor: new Color(20, 28, 44, 225),
                    outlineWidth: 2.5,
                    width: 120,
                    height: 22,
                    overflow: Label.Overflow.SHRINK,
                });
                entry = { label: lbl, lastText: c.name, lastIsPlayer: null };
                this._nameTags.set(c.id, entry);
            }

            if (!c.alive) {
                if (entry.label.node.active) entry.label.node.active = false;
                continue;
            }

            const rx = c.prevX + (c.x - c.prevX) * a;
            const rz = c.prevZ + (c.z - c.prevZ) * a;

            if (c.isBot) {
                const dx = rx - camX;
                const dz = rz - camZ;
                if (Math.abs(dx) > cullHalfX || dz < cullNorthZ || dz > cullSouthZ) {
                    if (entry.label.node.active) entry.label.node.active = false;
                    continue;
                }
            }

            this._tmpWorldPos.set(rx, 2.3, rz);
            cameraCtrl.camera.convertToUINode(this._tmpWorldPos, this._nameTagRoot, this._tmpScreenPos);
            const inView =
                this._tmpScreenPos.z <= 1 &&
                Math.abs(this._tmpScreenPos.x) <= halfW + 16 &&
                Math.abs(this._tmpScreenPos.y) <= halfH + 16;

            if (!inView) {
                if (entry.label.node.active) entry.label.node.active = false;
                continue;
            }

            if (!entry.label.node.active) entry.label.node.active = true;
            const text = c.id === leaderId ? `#1 ${c.name}` : c.name;
            if (entry.lastText !== text) {
                entry.lastText = text;
                entry.label.string = text;
            }
            if (entry.lastIsPlayer !== c.isPlayer) {
                entry.lastIsPlayer = c.isPlayer;
                entry.label.color = c.isPlayer ? TAG_PLAYER_COLOR : TAG_BOT_COLOR;
            }

            const tx = Math.max(-clampX, Math.min(clampX, this._tmpScreenPos.x));
            const ty = Math.max(-clampY, Math.min(clampY, this._tmpScreenPos.y));
            entry.label.node.setPosition(tx, ty, 0);
        }

        for (const [id, entry] of this._nameTags) {
            if (!seen.has(id)) {
                if (entry.label.node.isValid) entry.label.node.destroy();
                this._nameTags.delete(id);
            }
        }
    }

    public clearNameTags(): void {
        for (const entry of this._nameTags.values()) {
            if (entry.label.node.isValid) entry.label.node.destroy();
        }
        this._nameTags.clear();
    }

    public destroy(): void {
        this.clearNameTags();
        if (this.root.isValid) this.root.destroy();
    }
}
