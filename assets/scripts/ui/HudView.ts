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
import { UIBuilder } from './UIBuilder';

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
    bg: Graphics;
    lbl: Label;
    reached: boolean;
}

const TAG_PLAYER_COLOR = new Color(255, 244, 130, 255);
const TAG_BOT_COLOR = new Color(255, 255, 255, 255);
const WHITE_COLOR = new Color(255, 255, 255, 255);
const GOLD_COLOR = new Color(255, 232, 92, 255);
const TAG_CULL_HALF_X = 28;
const TAG_CULL_NORTH_Z = -26;
const TAG_CULL_SOUTH_Z = 16;

const BAR_TRACK_W = 286;
const BAR_TRACK_H = 18;

/**
 * Paper.io 2-inspired In-Game HUD (zero per-frame Graphics tessellation!):
 * - Top-Center: Wide Territory Milestone Progress Bar with live %, BEST marker & 15%/35%/60%/Crown rewards
 * - Top-Left: Compact Kill counter pill + dynamic Wall-Boost / Active-Orb status badge
 * - Top-Right: Top-3 color-coded rank pills + auto-pinned 4th Player Rank pill when outside Top 3
 * - Bottom-Left: Shaped Island Minimap matching the exact arena silhouette + live player dot
 * - Bottom-Right: Circular Power-Up Orb Skill Trigger button
 */
export class HudView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private _config: IGameConfig;

    // Top milestone bar
    private readonly _topBarFill: Graphics;
    private readonly _topPercentLabel: Label;
    private readonly _bestMarkerNode: Node;
    private readonly _milestoneNodes: MilestoneNodeRef[] = [];

    // Top-left kills & active boost/orb pill
    private readonly _killsLabel: Label;
    private readonly _statusPillNode: Node;
    private readonly _statusPillBg: Graphics;
    private readonly _statusPillLabel: Label;

    // Top-right leaderboard (Top 3 + pinned player rank row)
    private readonly _lbRows: LeaderboardRow[] = [];

    // Bottom-left shaped minimap
    private readonly _minimapDot: Node;
    private readonly _minimapSize: number = 96;

    // Bottom-right Orb skill trigger button
    private readonly _orbBtnNode: Node;
    private readonly _orbBtnBg: Graphics;
    private readonly _orbBtnLabel: Label;
    private readonly _orbSubLabel: Label;

    // Dynamic overlays
    private readonly _joystickRoot: Node;
    private readonly _joystickBase: Node;
    private readonly _joystickKnob: Node;
    private readonly _toastNode: Node;
    private readonly _toastLabel: Label;
    private readonly _hintNode: Node;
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
            onOpenSettings?: () => void;
        }
    ) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._config = config;

        this.root = UIBuilder.createUINode('HudRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        // Layer 0: Floating world-projected character name tags
        this._nameTagRoot = UIBuilder.createUINode('NameTagsLayer', this.root);
        UIBuilder.stretchFull(this._nameTagRoot);

        // Layer 1: Pre-drawn movable Virtual Joystick (ZERO per-frame Graphics.clear!)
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
        // TOP-CENTER: Paper.io 2 Milestone Progress Bar + BEST Marker
        // ============================================================
        const topBarHolder = UIBuilder.createUINode('TopProgressHolder', this.root, BAR_TRACK_W + 24, 52);
        UIBuilder.alignWidget(topBarHolder, { top: 14, horizontalCenter: 0 });

        const trackNode = UIBuilder.createUINode('TopBarTrack', topBarHolder, BAR_TRACK_W, BAR_TRACK_H);
        trackNode.setPosition(0, 2, 0);
        UIBuilder.drawRoundedPanel(trackNode, {
            width: BAR_TRACK_W,
            height: BAR_TRACK_H,
            radius: 9,
            fillColor: new Color(36, 52, 118, 225),
            strokeColor: new Color(255, 255, 255, 210),
            strokeWidth: 2,
        });

        const fillNode = UIBuilder.createUINode('TopBarFill', topBarHolder, BAR_TRACK_W, BAR_TRACK_H);
        fillNode.setPosition(-BAR_TRACK_W * 0.5, 2, 0);
        this._topBarFill = fillNode.addComponent(Graphics);

        this._topPercentLabel = UIBuilder.createLabel('TopPctLbl', topBarHolder, '0.0%', 12, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 26, 58, 230),
            outlineWidth: 2,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 66,
        });
        this._topPercentLabel.node.setPosition(-BAR_TRACK_W * 0.5 + 40, 2, 0);

        // BEST yellow triangle indicator underneath track
        this._bestMarkerNode = UIBuilder.createUINode('BestMarker', topBarHolder, 44, 18);
        this._bestMarkerNode.setPosition(-BAR_TRACK_W * 0.5, -14, 0);
        const bmG = this._bestMarkerNode.addComponent(Graphics);
        bmG.fillColor = new Color(255, 224, 52, 255);
        bmG.circle(0, 6, 3.5);
        bmG.fill();
        UIBuilder.createLabel('BestLbl', this._bestMarkerNode, 'BEST', 9, GOLD_COLOR, {
            bold: true,
            outlineColor: new Color(18, 28, 56, 230),
            outlineWidth: 2,
            width: 40,
        }).node.setPosition(0, -3, 0);
        this._bestMarkerNode.active = false;

        // 3 Milestone reward pins along the top bar (15%, 35%, 60%)
        const msIcons = ['+', 'G', 'B'];
        for (let i = 0; i < MATCH_MILESTONES.length; i++) {
            const m = MATCH_MILESTONES[i];
            const mx = -BAR_TRACK_W * 0.5 + (m.threshold / 100) * BAR_TRACK_W;
            const pinNode = UIBuilder.createUINode(`Milestone_${i}`, topBarHolder, 22, 22);
            pinNode.setPosition(mx, 16, 0);
            const bg = pinNode.addComponent(Graphics);
            const lbl = UIBuilder.createLabel('Icon', pinNode, msIcons[i], 10, WHITE_COLOR, {
                bold: true,
                width: 20,
            });
            this._milestoneNodes.push({ bg, lbl, reached: false });
        }

        // Right-end Crown Star Goal marker (100%)
        const goalNode = UIBuilder.createUINode('GoalCrownPin', topBarHolder, 24, 24);
        goalNode.setPosition(BAR_TRACK_W * 0.5 + 4, 2, 0);
        const goalG = goalNode.addComponent(Graphics);
        goalG.fillColor = new Color(255, 206, 42, 255);
        goalG.strokeColor = WHITE_COLOR;
        goalG.lineWidth = 2;
        goalG.circle(0, 0, 11);
        goalG.fill();
        goalG.stroke();
        UIBuilder.createLabel('GoalStar', goalNode, 'W', 11, new Color(128, 56, 0, 255), {
            bold: true,
            width: 20,
        });

        // ============================================================
        // TOP-LEFT: Compact Kill Counter Pill + Wall-Boost / Orb Badge
        // ============================================================
        const killPill = UIBuilder.createUINode('KillPill', this.root, 88, 30);
        UIBuilder.drawRoundedPanel(killPill, {
            width: 88,
            height: 30,
            radius: 15,
            fillColor: new Color(255, 255, 255, 232),
            strokeColor: new Color(36, 72, 148, 220),
            strokeWidth: 2,
        });
        UIBuilder.alignWidget(killPill, { top: 68, left: 14 });

        const skullDot = UIBuilder.createUINode('SkullBadge', killPill, 20, 20);
        skullDot.setPosition(-27, 0, 0);
        const skG = skullDot.addComponent(Graphics);
        skG.fillColor = new Color(242, 62, 102, 255);
        skG.circle(0, 0, 9);
        skG.fill();
        UIBuilder.createLabel('X', skullDot, 'X', 11, WHITE_COLOR, { bold: true, width: 16 });

        this._killsLabel = UIBuilder.createLabel('KillsVal', killPill, '0', 16, new Color(28, 46, 92, 255), {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.CENTER,
            width: 48,
        });
        this._killsLabel.node.setPosition(11, 0, 0);

        // Dynamic Wall-Boost / Active Orb Pill
        this._statusPillNode = UIBuilder.createUINode('StatusPill', this.root, 126, 26);
        this._statusPillBg = this._statusPillNode.addComponent(Graphics);
        UIBuilder.alignWidget(this._statusPillNode, { top: 104, left: 14 });
        this._statusPillLabel = UIBuilder.createLabel('StatusTxt', this._statusPillNode, '', 11, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 28, 56, 220),
            outlineWidth: 2,
            width: 118,
        });
        this._statusPillNode.active = false;

        // ============================================================
        // TOP-RIGHT: Paper.io 2 Top-3 + Auto-Pinned Player Rank Row
        // ============================================================
        const lbHolder = UIBuilder.createUINode('LeaderboardHolder', this.root, 148, 124);
        UIBuilder.alignWidget(lbHolder, { top: 66, right: 10 });

        for (let i = 0; i < 4; i++) {
            const rowNode = UIBuilder.createUINode(`LbRow_${i}`, lbHolder, 144, 26);
            const yPos = i < 3 ? 44 - i * 28 : -46;
            rowNode.setPosition(0, yPos, 0);
            const bg = rowNode.addComponent(Graphics);

            const rankLabel = UIBuilder.createLabel('Rank', rowNode, `${i + 1}`, 12, GOLD_COLOR, {
                bold: true,
                outlineColor: new Color(16, 28, 56, 240),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.CENTER,
                width: 24,
            });
            rankLabel.node.setPosition(-56, 0, 0);

            const nameLabel = UIBuilder.createLabel('Name', rowNode, '', 11, WHITE_COLOR, {
                bold: true,
                outlineColor: new Color(16, 28, 56, 210),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 64,
                overflow: Label.Overflow.CLAMP,
            });
            nameLabel.node.setPosition(-10, 0, 0);

            const pctLabel = UIBuilder.createLabel('Pct', rowNode, '', 12, WHITE_COLOR, {
                bold: true,
                outlineColor: new Color(16, 28, 56, 220),
                outlineWidth: 2,
                horizontalAlign: Label.HorizontalAlign.RIGHT,
                width: 48,
            });
            pctLabel.node.setPosition(44, 0, 0);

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
        // BOTTOM-LEFT: Shaped Arena Minimap (matching Paper.io 2!)
        // ============================================================
        const mapFrame = UIBuilder.createUINode(
            'MinimapFrame',
            this.root,
            this._minimapSize + 10,
            this._minimapSize + 10
        );
        UIBuilder.alignWidget(mapFrame, { bottom: 20, left: 16 });

        const mapSpriteNode = UIBuilder.createUINode(
            'MinimapSprite',
            mapFrame,
            this._minimapSize,
            this._minimapSize
        );
        const sprite = mapSpriteNode.addComponent(Sprite);
        const sf = new SpriteFrame();
        sf.packable = false;
        sf.texture = minimapTexture;
        sprite.spriteFrame = sf;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;

        this._minimapDot = UIBuilder.createUINode('PlayerDot', mapFrame, 10, 10);
        const dotG = this._minimapDot.addComponent(Graphics);
        dotG.fillColor = WHITE_COLOR;
        dotG.strokeColor = new Color(18, 32, 64, 255);
        dotG.lineWidth = 2;
        dotG.circle(0, 0, 4.5);
        dotG.fill();
        dotG.stroke();

        // ============================================================
        // BOTTOM-RIGHT: Paper.io 2 Active Power-Up Orb Skill Button
        // ============================================================
        this._orbBtnNode = UIBuilder.createUINode('OrbSkillButton', this.root, 68, 68);
        this._orbBtnBg = this._orbBtnNode.addComponent(Graphics);
        UIBuilder.alignWidget(this._orbBtnNode, { bottom: 24, right: 18 });

        this._orbBtnLabel = UIBuilder.createLabel('OrbIcon', this._orbBtnNode, 'ORB', 14, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 28, 56, 220),
            outlineWidth: 2,
            width: 60,
        });
        this._orbBtnLabel.node.setPosition(0, 5, 0);

        this._orbSubLabel = UIBuilder.createLabel('OrbHint', this._orbBtnNode, 'EMPTY', 9, new Color(220, 236, 255, 220), {
            bold: true,
            width: 58,
        });
        this._orbSubLabel.node.setPosition(0, -13, 0);

        const orbBtn = this._orbBtnNode.addComponent(Button);
        orbBtn.transition = Button.Transition.SCALE;
        orbBtn.zoomScale = 0.92;
        orbBtn.duration = 0.08;
        this._orbBtnNode.on(Button.EventType.CLICK, callbacks.onActivateOrb);
        this._redrawOrbButton(null);

        // Center-Top Transient Toast
        this._toastNode = UIBuilder.createUINode('EventToast', this.root, 246, 36);
        this._toastNode.addComponent(Graphics);
        UIBuilder.alignWidget(this._toastNode, { top: 68, horizontalCenter: 0 });
        this._toastLabel = UIBuilder.createLabel('ToastLabel', this._toastNode, '', 14, WHITE_COLOR, {
            bold: true,
            outlineColor: new Color(16, 24, 38, 220),
            outlineWidth: 2,
            width: 230,
        });
        this._toastNode.active = false;

        // Bottom-Center Dismissible Onboarding Hint
        this._hintNode = UIBuilder.createUINode('ControlHint', this.root, 278, 32);
        UIBuilder.drawRoundedPanel(this._hintNode, {
            width: 278,
            height: 32,
            radius: 16,
            fillColor: new Color(20, 36, 68, 195),
            strokeColor: new Color(255, 255, 255, 110),
            strokeWidth: 1.5,
        });
        UIBuilder.createLabel(
            'HintText',
            this._hintNode,
            'Drag or WASD • Hug Wall for Turbo Boost!',
            11,
            new Color(240, 248, 255, 255),
            { bold: true, width: 264 }
        );
        UIBuilder.alignWidget(this._hintNode, { bottom: 22, horizontalCenter: 0 });

        this.root.active = false;
    }

    public applyConfig(config: IGameConfig): void {
        this._config = config;
    }

    public setBestPercent(bestPct: number): void {
        this._bestPercentRef = Math.max(0, Math.min(100, bestPct));
        if (this._bestPercentRef > 0.5) {
            this._bestMarkerNode.active = true;
            const bx = -BAR_TRACK_W * 0.5 + (this._bestPercentRef / 100) * BAR_TRACK_W;
            this._bestMarkerNode.setPosition(bx, -14, 0);
        } else {
            this._bestMarkerNode.active = false;
        }
    }

    public setVisible(visible: boolean): void {
        this.root.active = visible;
        if (visible) {
            this._hintTimer = 4.6;
            this._hintNode.active = true;
            this._toastTimer = 0;
            this._toastNode.active = false;
            this._lastBarWidth = -1;
            this._lastBarThemeId = '';
            this._lastStateVersion = -1;
            this._lastPercentText = '';
            this._lastKills = -1;
            this._lastStatusKey = '';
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
            width: 248,
            height: 36,
            radius: 18,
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

                const targetBarW = Math.max(12, Math.min(BAR_TRACK_W, (pct / 100) * BAR_TRACK_W));
                const themeId = player.territoryTheme.id;
                if (Math.abs(targetBarW - this._lastBarWidth) > 0.5 || this._lastBarThemeId !== themeId) {
                    this._lastBarWidth = targetBarW;
                    this._lastBarThemeId = themeId;
                    this._topBarFill.clear();
                    const tc = player.territoryTheme.territoryColor;
                    this._tmpColor.set(tc.r, tc.g, tc.b, 255);
                    this._topBarFill.fillColor = this._tmpColor;
                    const fw = Math.max(8, targetBarW - 4);
                    this._topBarFill.roundRect(2, -7, fw, 14, Math.min(7, fw * 0.5));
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

        // Update Wall Boost / Active Orb status pill & minimap dot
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
                    ? new Color(224, 68, 236, 255)
                    : new Color(255, 138, 38, 255);
            g.strokeColor = WHITE_COLOR;
            g.lineWidth = 1.8;
            g.circle(0, 0, 9.5);
            g.fill();
            g.stroke();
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
            r = 28; g = 196; b = 248;
        } else if (p.speedOrbTimer > 0) {
            key = `speed_${Math.ceil(p.speedOrbTimer)}`;
            text = `TURBO ${Math.ceil(p.speedOrbTimer)}s`;
            r = 255; g = 148; b = 18;
        } else if (p.wallBoosting) {
            key = 'wall';
            text = 'WALL BOOST +32%';
            r = 22; g = 192; b = 236;
        } else if (p.freezeTimer > 0) {
            key = `freeze_${Math.ceil(p.freezeTimer)}`;
            text = `SLOWED ${Math.ceil(p.freezeTimer)}s`;
            r = 136; g = 92; b = 246;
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
        this._tmpColor.set(r, g, b, 235);
        this._statusPillBg.fillColor = this._tmpColor;
        this._statusPillBg.strokeColor = WHITE_COLOR;
        this._statusPillBg.lineWidth = 2;
        this._statusPillBg.roundRect(-63, -13, 126, 26, 13);
        this._statusPillBg.fill();
        this._statusPillBg.stroke();
    }

    private _redrawOrbButton(orb: ActiveSkillOrb | null): void {
        const key = orb ?? 'none';
        if (key === this._lastOrbKey) return;
        this._lastOrbKey = key;

        const g = this._orbBtnBg;
        g.clear();
        if (!orb) {
            g.fillColor = new Color(36, 52, 92, 130);
            g.strokeColor = new Color(255, 255, 255, 95);
            g.lineWidth = 2.5;
            g.circle(0, 0, 31);
            g.fill();
            g.stroke();
            this._orbBtnLabel.string = 'ORB';
            this._orbSubLabel.string = 'EMPTY';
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

        this._orbBtnLabel.string = orb === 'speed' ? 'TURBO' : orb === 'shield' ? 'SHIELD' : 'FREEZE';
        this._orbSubLabel.string = 'TAP!';
    }

    private _updateLeaderboard(top3: readonly LeaderboardEntry[], playerRank: LeaderboardEntry | null): void {
        const rowsToShow: (LeaderboardEntry | null)[] = [
            top3[0] ?? null,
            top3[1] ?? null,
            top3[2] ?? null,
            playerRank && playerRank.rank > 3 ? playerRank : null,
        ];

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
                row.bg.roundRect(-72, -12, 144, 24, 11);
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
        const halfW = this._canvasTransform.width * 0.52;
        const halfH = this._canvasTransform.height * 0.52;
        const camX = cameraCtrl.targetX;
        const camZ = cameraCtrl.targetZ;

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            seen.add(c.id);

            let entry = this._nameTags.get(c.id);
            if (!entry) {
                const lbl = UIBuilder.createLabel(`Tag_${c.id}`, this._nameTagRoot, c.name, 13, TAG_BOT_COLOR, {
                    bold: true,
                    outlineColor: new Color(20, 28, 44, 220),
                    outlineWidth: 2.5,
                    width: 130,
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
                if (Math.abs(dx) > TAG_CULL_HALF_X || dz < TAG_CULL_NORTH_Z || dz > TAG_CULL_SOUTH_Z) {
                    if (entry.label.node.active) entry.label.node.active = false;
                    continue;
                }
            }

            this._tmpWorldPos.set(rx, 2.06, rz);
            cameraCtrl.camera.convertToUINode(this._tmpWorldPos, this._nameTagRoot, this._tmpScreenPos);

            const onScreen =
                Math.abs(this._tmpScreenPos.x) < halfW &&
                Math.abs(this._tmpScreenPos.y) < halfH &&
                this._tmpScreenPos.z >= 0;

            if (entry.label.node.active !== onScreen) {
                entry.label.node.active = onScreen;
            }
            if (onScreen) {
                entry.label.node.setPosition(this._tmpScreenPos.x, this._tmpScreenPos.y, 0);
                const text = leaderId === c.id ? `[#1] ${c.name}` : c.name;
                if (entry.lastText !== text) {
                    entry.lastText = text;
                    entry.label.string = text;
                }
                const isPlayer = !c.isBot;
                if (entry.lastIsPlayer !== isPlayer) {
                    entry.lastIsPlayer = isPlayer;
                    entry.label.color = isPlayer ? TAG_PLAYER_COLOR : TAG_BOT_COLOR;
                }
            }
        }

        this._nameTags.forEach((entry, id) => {
            if (!seen.has(id) && entry.label.node.active) {
                entry.label.node.active = false;
            }
        });
    }

    public clearNameTags(): void {
        this._nameTags.forEach((entry) => {
            if (entry.label.node.isValid) entry.label.node.destroy();
        });
        this._nameTags.clear();
    }

    public destroy(): void {
        this.clearNameTags();
        if (this.root.isValid) this.root.destroy();
    }
}
