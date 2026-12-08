import {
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
import { ContestantState, GameSimulation, LeaderboardEntry } from '../core/GameSimulation';
import { JoystickVisualState } from '../input/InputController';
import { CameraFollowController } from '../rendering/CameraFollowController';
import { UIBuilder } from './UIBuilder';

interface LeaderboardRow {
    root: Node;
    bg: Graphics;
    dot: Graphics;
    nameLabel: Label;
    pctLabel: Label;
    lastActive: boolean;
    lastIsPlayer: boolean | null;
    lastHexCss: string;
    lastNameText: string;
    lastPctText: string;
}

interface NameTagEntry {
    label: Label;
    lastText: string;
    lastIsPlayer: boolean | null;
}

const LB_PLAYER_COLOR = new Color(255, 238, 125, 255);
const LB_BOT_COLOR = new Color(235, 244, 255, 255);
const LB_PLAYER_BG_COLOR = new Color(255, 255, 255, 45);
const TAG_PLAYER_COLOR = new Color(255, 244, 130, 255);
const TAG_BOT_COLOR = new Color(255, 255, 255, 255);
const TAG_CULL_HALF_X = 28;
const TAG_CULL_NORTH_Z = -26;
const TAG_CULL_SOUTH_Z = 16;

/**
 * In-game HUD designed with safe-area anchors that stay clean and overlap-free
 * across both Desktop (1280x720) and Mobile Portrait (390x844):
 * - Top-left: Territory %, animated juice progress bar, Kills, Mute toggle
 * - Top-right: Top 5 Leaderboard (dirty-checked against simulation stateVersion)
 * - Bottom-right: Circular live minimap + player dot
 * - Dynamic: Pre-drawn movable virtual joystick (zero per-frame Graphics tessellation),
 *   onboarding steer hint, capture/kill toast, and dirty-checked 3D fruit nameplates
 */
export class HudView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _config: IGameConfig;
    private readonly _percentLabel: Label;
    private readonly _killsLabel: Label;
    private readonly _progressFill: Graphics;
    private readonly _muteLabel: Label;
    private readonly _lbRows: LeaderboardRow[] = [];
    private readonly _minimapDot: Node;
    private readonly _minimapSize: number = 104;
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
    private _lastJoyOriginX: number = Number.NaN;
    private _lastJoyOriginY: number = Number.NaN;
    private _lastJoyKnobX: number = Number.NaN;
    private _lastJoyKnobY: number = Number.NaN;

    private readonly _tmpScreenPos = new Vec3();
    private readonly _tmpWorldPos = new Vec3();
    private readonly _tmpDotColor = new Color();

    constructor(
        canvasNode: Node,
        config: IGameConfig,
        minimapTexture: Texture2D,
        onToggleMute: () => boolean
    ) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._config = config;

        this.root = UIBuilder.createUINode('HudRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        // Layer 0 inside HUD: Floating world-projected character name tags (kept behind cards)
        this._nameTagRoot = UIBuilder.createUINode('NameTagsLayer', this.root);
        UIBuilder.stretchFull(this._nameTagRoot);

        // Layer 1: Pre-drawn movable floating virtual joystick (ZERO Graphics.clear() per frame!)
        this._joystickRoot = UIBuilder.createUINode('VirtualJoystick', this.root);
        UIBuilder.stretchFull(this._joystickRoot);

        this._joystickBase = UIBuilder.createUINode('JoystickBase', this._joystickRoot, 116, 116);
        const baseG = this._joystickBase.addComponent(Graphics);
        baseG.fillColor = new Color(18, 30, 50, 55);
        baseG.strokeColor = new Color(255, 255, 255, 150);
        baseG.lineWidth = 3;
        baseG.circle(0, 0, 54);
        baseG.fill();
        baseG.stroke();

        this._joystickKnob = UIBuilder.createUINode('JoystickKnob', this._joystickRoot, 44, 44);
        const knobG = this._joystickKnob.addComponent(Graphics);
        knobG.fillColor = new Color(255, 255, 255, 215);
        knobG.circle(0, 0, 20);
        knobG.fill();

        this._joystickRoot.active = false;

        // Top-Left Stats Panel
        const statsW = 192;
        const statsH = 92;
        const statsCard = UIBuilder.createUINode('StatsCard', this.root, statsW, statsH);
        UIBuilder.drawRoundedPanel(statsCard, {
            width: statsW,
            height: statsH,
            radius: 18,
            fillColor: new Color(20, 32, 52, 198),
            strokeColor: new Color(255, 255, 255, 70),
            strokeWidth: 2,
        });
        UIBuilder.alignWidget(statsCard, { top: 16, left: 16 });

        const headerLbl = UIBuilder.createLabel(
            'TitleLabel',
            statsCard,
            'TERRITORY',
            12,
            new Color(188, 212, 236, 255),
            { bold: true, horizontalAlign: Label.HorizontalAlign.LEFT, width: 90 }
        );
        headerLbl.node.setPosition(-38, 26, 0);

        this._percentLabel = UIBuilder.createLabel(
            'PercentLabel',
            statsCard,
            '0.0%',
            22,
            new Color(255, 236, 110, 255),
            { bold: true, horizontalAlign: Label.HorizontalAlign.RIGHT, width: 92 }
        );
        this._percentLabel.node.setPosition(36, 26, 0);

        // Progress bar track & fill
        const barBg = UIBuilder.createUINode('ProgressTrack', statsCard, 162, 11);
        barBg.setPosition(0, 4, 0);
        UIBuilder.drawRoundedPanel(barBg, {
            width: 162,
            height: 11,
            radius: 5,
            fillColor: new Color(52, 68, 94, 230),
        });

        const fillNode = UIBuilder.createUINode('ProgressFill', statsCard, 162, 11);
        fillNode.setPosition(-81, 4, 0);
        this._progressFill = fillNode.addComponent(Graphics);

        this._killsLabel = UIBuilder.createLabel(
            'KillsLabel',
            statsCard,
            'SLICED: 0',
            14,
            new Color(255, 162, 178, 255),
            { bold: true, horizontalAlign: Label.HorizontalAlign.LEFT, width: 110 }
        );
        this._killsLabel.node.setPosition(-26, -24, 0);

        // Compact Mute Toggle button inside stats card
        const muteBtn = UIBuilder.createPillButton(statsCard, {
            name: 'MuteButton',
            label: 'SFX ON',
            width: 60,
            height: 24,
            radius: 10,
            fillColor: new Color(56, 84, 122, 230),
            bottomLipColor: new Color(28, 46, 72, 230),
            fontSize: 10,
            onClick: () => {
                const on = onToggleMute();
                this._muteLabel.string = on ? 'SFX ON' : 'MUTED';
            },
        });
        muteBtn.node.setPosition(52, -22, 0);
        this._muteLabel = muteBtn.label;

        // Top-Right Top 5 Leaderboard Card
        const lbW = 190;
        const lbH = 156;
        const lbCard = UIBuilder.createUINode('LeaderboardCard', this.root, lbW, lbH);
        UIBuilder.drawRoundedPanel(lbCard, {
            width: lbW,
            height: lbH,
            radius: 18,
            fillColor: new Color(20, 32, 52, 198),
            strokeColor: new Color(255, 255, 255, 70),
            strokeWidth: 2,
        });
        UIBuilder.alignWidget(lbCard, { top: 16, right: 16 });

        const lbTitle = UIBuilder.createLabel(
            'LbTitle',
            lbCard,
            'LEADERBOARD',
            12,
            new Color(255, 224, 118, 255),
            { bold: true, horizontalAlign: Label.HorizontalAlign.LEFT, width: lbW - 24 }
        );
        lbTitle.node.setPosition(0, 60, 0);

        for (let i = 0; i < 5; i++) {
            const rowNode = UIBuilder.createUINode(`LbRow_${i}`, lbCard, lbW - 18, 22);
            rowNode.setPosition(0, 34 - i * 24, 0);
            const bg = rowNode.addComponent(Graphics);

            const dotNode = UIBuilder.createUINode('Dot', rowNode, 10, 10);
            dotNode.setPosition(-76, 0, 0);
            const dot = dotNode.addComponent(Graphics);

            const nameLabel = UIBuilder.createLabel('Name', rowNode, '', 13, new Color(240, 246, 255, 255), {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.LEFT,
                width: 100,
                overflow: Label.Overflow.CLAMP,
            });
            nameLabel.node.setPosition(-18, 0, 0);

            const pctLabel = UIBuilder.createLabel('Pct', rowNode, '', 13, new Color(255, 255, 255, 255), {
                bold: true,
                horizontalAlign: Label.HorizontalAlign.RIGHT,
                width: 52,
            });
            pctLabel.node.setPosition(56, 0, 0);

            this._lbRows.push({
                root: rowNode,
                bg,
                dot,
                nameLabel,
                pctLabel,
                lastActive: true,
                lastIsPlayer: null,
                lastHexCss: '',
                lastNameText: '',
                lastPctText: '',
            });
        }

        // Bottom-Right Circular Minimap
        const mapFrame = UIBuilder.createUINode(
            'MinimapFrame',
            this.root,
            this._minimapSize + 12,
            this._minimapSize + 12
        );
        const frameG = mapFrame.addComponent(Graphics);
        frameG.fillColor = new Color(20, 34, 54, 210);
        frameG.circle(0, 0, this._minimapSize * 0.5 + 6);
        frameG.fill();
        frameG.strokeColor = new Color(255, 255, 255, 190);
        frameG.lineWidth = 3;
        frameG.circle(0, 0, this._minimapSize * 0.5 + 5);
        frameG.stroke();
        UIBuilder.alignWidget(mapFrame, { bottom: 18, right: 18 });

        const mapSpriteNode = UIBuilder.createUINode(
            'MinimapSprite',
            mapFrame,
            this._minimapSize,
            this._minimapSize
        );
        const sprite = mapSpriteNode.addComponent(Sprite);
        const sf = new SpriteFrame();
        sf.texture = minimapTexture;
        sprite.spriteFrame = sf;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;

        this._minimapDot = UIBuilder.createUINode('PlayerDot', mapFrame, 10, 10);
        const dotG = this._minimapDot.addComponent(Graphics);
        dotG.fillColor = new Color(255, 255, 255, 255);
        dotG.strokeColor = new Color(18, 28, 42, 255);
        dotG.lineWidth = 2;
        dotG.circle(0, 0, 4.5);
        dotG.fill();
        dotG.stroke();

        // Center-Top Transient Toast (+% / SLICED!)
        this._toastNode = UIBuilder.createUINode('EventToast', this.root, 240, 38);
        this._toastNode.addComponent(Graphics);
        UIBuilder.alignWidget(this._toastNode, { top: 18, horizontalCenter: 0 });
        this._toastLabel = UIBuilder.createLabel('ToastLabel', this._toastNode, '', 16, new Color(255, 255, 255, 255), {
            bold: true,
            outlineColor: new Color(16, 24, 38, 210),
            outlineWidth: 2,
            width: 224,
        });
        this._toastNode.active = false;

        // Bottom-Center Dismissible Onboarding Hint
        this._hintNode = UIBuilder.createUINode('ControlHint', this.root, 270, 34);
        UIBuilder.drawRoundedPanel(this._hintNode, {
            width: 270,
            height: 34,
            radius: 17,
            fillColor: new Color(20, 32, 52, 185),
            strokeColor: new Color(255, 255, 255, 85),
            strokeWidth: 1.5,
        });
        UIBuilder.createLabel(
            'HintText',
            this._hintNode,
            'WASD / Arrows or Drag to Steer',
            13,
            new Color(240, 248, 255, 255),
            { bold: true, width: 254 }
        );
        UIBuilder.alignWidget(this._hintNode, { bottom: 24, horizontalCenter: 0 });

        this.root.active = false;
    }

    public setVisible(visible: boolean): void {
        this.root.active = visible;
        if (visible) {
            this._hintTimer = 4.2;
            this._hintNode.active = true;
            this._toastTimer = 0;
            this._toastNode.active = false;
            this._lastBarWidth = -1;
            this._lastBarThemeId = '';
            this._lastStateVersion = -1;
            this._lastPercentText = '';
            this._lastKills = -1;
            this._joystickRoot.active = false;
        }
    }

    public showToast(text: string, accentColor: Color): void {
        this._toastTimer = 2.0;
        this._toastNode.active = true;
        this._toastLabel.string = text;
        UIBuilder.drawRoundedPanel(this._toastNode, {
            width: 244,
            height: 38,
            radius: 19,
            fillColor: accentColor,
            strokeColor: new Color(255, 255, 255, 230),
            strokeWidth: 2.5,
        });
    }

    public update(
        sim: GameSimulation,
        cameraCtrl: CameraFollowController,
        joystick: JoystickVisualState,
        hasMoved: boolean,
        dt: number
    ): void {
        if (!this.root.active) return;

        const player = sim.player;
        const stateChanged = sim.stateVersion !== this._lastStateVersion;

        // 1. Update personal territory %, kills, and leaderboard ONLY when simulation state changed
        if (stateChanged) {
            this._lastStateVersion = sim.stateVersion;
            if (player) {
                const pct = player.territoryPercent;
                const pctText = `${pct.toFixed(1)}%`;
                if (pctText !== this._lastPercentText) {
                    this._lastPercentText = pctText;
                    this._percentLabel.string = pctText;
                }
                if (player.kills !== this._lastKills) {
                    this._lastKills = player.kills;
                    this._killsLabel.string = `SLICED: ${player.kills}`;
                }

                const targetBarW = Math.max(8, Math.min(162, (pct / 100) * 162));
                if (Math.abs(targetBarW - this._lastBarWidth) > 0.5 || this._lastBarThemeId !== player.theme.id) {
                    this._lastBarWidth = targetBarW;
                    this._lastBarThemeId = player.theme.id;
                    this._progressFill.clear();
                    const tc = player.theme.territoryColor;
                    this._tmpDotColor.set(tc.r, tc.g, tc.b, 255);
                    this._progressFill.fillColor = this._tmpDotColor;
                    this._progressFill.roundRect(0, -5.5, targetBarW, 11, 5);
                    this._progressFill.fill();
                }
            }

            const entries = sim.getLeaderboard(5);
            this._updateLeaderboard(entries);
        }

        // Update minimap player dot smoothly (UI +Y is Up while world +Z is South/Down)
        if (player) {
            if (player.alive) {
                if (!this._minimapDot.active) this._minimapDot.active = true;
                const invHalfWorld = 2 / this._config.WORLD_SIZE;
                const r = this._minimapSize * 0.5;
                this._minimapDot.setPosition(player.x * invHalfWorld * r, -player.z * invHalfWorld * r, 0);
            } else if (this._minimapDot.active) {
                this._minimapDot.active = false;
            }
        }

        // 2. Position pre-drawn Floating Virtual Joystick (zero Graphics rebuilds!)
        this._updateJoystick(joystick);

        // 3. Update Toast & Onboarding Hint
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

        // 4. Update 3D->2D floating character name tags (dirty-checked + offscreen culled)
        this._updateNameTags(sim.contestants, sim.getLeaderId(), cameraCtrl);
    }

    private _updateLeaderboard(entries: readonly LeaderboardEntry[]): void {
        for (let i = 0; i < this._lbRows.length; i++) {
            const row = this._lbRows[i];
            if (i >= entries.length) {
                if (row.lastActive) {
                    row.root.active = false;
                    row.lastActive = false;
                }
                continue;
            }
            const e = entries[i];
            if (!row.lastActive) {
                row.root.active = true;
                row.lastActive = true;
            }

            if (row.lastIsPlayer !== e.isPlayer) {
                row.lastIsPlayer = e.isPlayer;
                row.bg.clear();
                if (e.isPlayer) {
                    row.bg.fillColor = LB_PLAYER_BG_COLOR;
                    row.bg.roundRect(-86, -10, 172, 20, 7);
                    row.bg.fill();
                }
                row.nameLabel.color = e.isPlayer ? LB_PLAYER_COLOR : LB_BOT_COLOR;
            }

            if (row.lastHexCss !== e.hexCss) {
                row.lastHexCss = e.hexCss;
                row.dot.clear();
                this._tmpDotColor.fromHEX(e.hexCss);
                row.dot.fillColor = this._tmpDotColor;
                row.dot.circle(0, 0, 5);
                row.dot.fill();
            }

            const nameText = i === 0 ? `* ${e.name}` : `${i + 1}. ${e.name}`;
            if (row.lastNameText !== nameText) {
                row.lastNameText = nameText;
                row.nameLabel.string = nameText;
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
        cameraCtrl: CameraFollowController
    ): void {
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
                const lbl = UIBuilder.createLabel(`Tag_${c.id}`, this._nameTagRoot, c.name, 14, TAG_BOT_COLOR, {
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

            // Cheap XZ offscreen rejection before 3D->2D projection
            if (c.isBot) {
                const dx = c.x - camX;
                const dz = c.z - camZ;
                if (Math.abs(dx) > TAG_CULL_HALF_X || dz < TAG_CULL_NORTH_Z || dz > TAG_CULL_SOUTH_Z) {
                    if (entry.label.node.active) entry.label.node.active = false;
                    continue;
                }
            }

            // Match compact in-arena character height (~2.06 world units above ground)
            this._tmpWorldPos.set(c.x, 2.06, c.z);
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
