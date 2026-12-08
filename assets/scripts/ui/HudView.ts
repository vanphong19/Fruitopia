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
}

/**
 * In-game HUD designed with safe-area anchors that stay clean and overlap-free
 * across both Desktop (1280x720) and Mobile Portrait (390x844):
 * - Top-left: Territory %, animated juice progress bar, Kills, Mute toggle
 * - Top-right: Top 5 Leaderboard (excluding eliminated fruits!)
 * - Bottom-right: Circular live minimap + player dot
 * - Dynamic: Floating virtual joystick, onboarding steer hint, capture/kill toast, floating 3D fruit nameplates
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
    private readonly _joystickGraphics: Graphics;
    private readonly _toastNode: Node;
    private readonly _toastBg: Graphics;
    private readonly _toastLabel: Label;
    private readonly _hintNode: Node;
    private readonly _nameTagRoot: Node;
    private readonly _nameTags: Map<number, Label> = new Map();

    private _toastTimer: number = 0;
    private _hintTimer: number = 4.2;
    private _lastBarWidth: number = -1;
    private _lastBarThemeId: string = '';
    private readonly _tmpScreenPos = new Vec3();
    private readonly _tmpWorldPos = new Vec3();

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

        // Layer 1: Floating virtual joystick
        const joyNode = UIBuilder.createUINode('VirtualJoystick', this.root);
        UIBuilder.stretchFull(joyNode);
        this._joystickGraphics = joyNode.addComponent(Graphics);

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

            this._lbRows.push({ root: rowNode, bg, dot, nameLabel, pctLabel });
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
        this._toastBg = this._toastNode.addComponent(Graphics);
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

        // 1. Update personal territory % and progress bar
        const player = sim.player;
        if (player) {
            const pct = player.territoryPercent;
            this._percentLabel.string = `${pct.toFixed(1)}%`;
            this._killsLabel.string = `SLICED: ${player.kills}`;

            const targetBarW = Math.max(8, Math.min(162, (pct / 100) * 162));
            if (Math.abs(targetBarW - this._lastBarWidth) > 0.5 || this._lastBarThemeId !== player.theme.id) {
                this._lastBarWidth = targetBarW;
                this._lastBarThemeId = player.theme.id;
                this._progressFill.clear();
                const tc = player.theme.territoryColor;
                this._progressFill.fillColor = new Color(tc.r, tc.g, tc.b, 255);
                this._progressFill.roundRect(0, -5.5, targetBarW, 11, 5);
                this._progressFill.fill();
            }

            // Update minimap player dot (note UI +Y is Up while world +Z is South/Down)
            if (player.alive) {
                this._minimapDot.active = true;
                const halfWorld = this._config.WORLD_SIZE * 0.5;
                const nx = player.x / halfWorld;
                const nz = player.z / halfWorld;
                const r = this._minimapSize * 0.5;
                this._minimapDot.setPosition(nx * r, -nz * r, 0);
            } else {
                this._minimapDot.active = false;
            }
        }

        // 2. Update Leaderboard (strictly active living fruits only!)
        const entries = sim.getLeaderboard(5);
        this._updateLeaderboard(entries);

        // 3. Draw Floating Virtual Joystick
        this._drawJoystick(joystick);

        // 4. Update Toast & Onboarding Hint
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

        // 5. Update 3D->2D floating character name tags
        this._updateNameTags(sim.contestants, sim.getLeaderId(), cameraCtrl);
    }

    private _updateLeaderboard(entries: readonly LeaderboardEntry[]): void {
        for (let i = 0; i < this._lbRows.length; i++) {
            const row = this._lbRows[i];
            if (i >= entries.length) {
                row.root.active = false;
                continue;
            }
            const e = entries[i];
            row.root.active = true;

            row.bg.clear();
            if (e.isPlayer) {
                row.bg.fillColor = new Color(255, 255, 255, 45);
                row.bg.roundRect(-86, -10, 172, 20, 7);
                row.bg.fill();
            }

            row.dot.clear();
            const c = new Color();
            c.fromHEX(e.hexCss);
            row.dot.fillColor = c;
            row.dot.circle(0, 0, 5);
            row.dot.fill();

            const prefix = i === 0 ? '* ' : `${i + 1}. `;
            row.nameLabel.string = `${prefix}${e.name}`;
            row.nameLabel.color = e.isPlayer
                ? new Color(255, 238, 125, 255)
                : new Color(235, 244, 255, 255);
            row.pctLabel.string = `${e.percent.toFixed(1)}%`;
        }
    }

    private _drawJoystick(j: JoystickVisualState): void {
        this._joystickGraphics.clear();
        if (!j.active) return;

        // Outer translucent ring
        this._joystickGraphics.fillColor = new Color(18, 30, 50, 55);
        this._joystickGraphics.strokeColor = new Color(255, 255, 255, 150);
        this._joystickGraphics.lineWidth = 3;
        this._joystickGraphics.circle(j.originX, j.originY, 54);
        this._joystickGraphics.fill();
        this._joystickGraphics.stroke();

        // Inner thumb knob
        this._joystickGraphics.fillColor = new Color(255, 255, 255, 215);
        this._joystickGraphics.circle(j.knobX, j.knobY, 20);
        this._joystickGraphics.fill();
    }

    private _updateNameTags(
        contestants: readonly ContestantState[],
        leaderId: number | null,
        cameraCtrl: CameraFollowController
    ): void {
        const seen = new Set<number>();
        const w = this._canvasTransform.width;
        const h = this._canvasTransform.height;

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            seen.add(c.id);

            let lbl = this._nameTags.get(c.id);
            if (!lbl) {
                lbl = UIBuilder.createLabel(`Tag_${c.id}`, this._nameTagRoot, c.name, 14, new Color(255, 255, 255, 255), {
                    bold: true,
                    outlineColor: new Color(20, 28, 44, 220),
                    outlineWidth: 2.5,
                    width: 130,
                });
                this._nameTags.set(c.id, lbl);
            }

            if (!c.alive) {
                lbl.node.active = false;
                continue;
            }

            this._tmpWorldPos.set(c.x, 2.58, c.z);
            cameraCtrl.camera.convertToUINode(this._tmpWorldPos, this._nameTagRoot, this._tmpScreenPos);

            const onScreen =
                Math.abs(this._tmpScreenPos.x) < w * 0.52 &&
                Math.abs(this._tmpScreenPos.y) < h * 0.52 &&
                this._tmpScreenPos.z >= 0;

            lbl.node.active = onScreen;
            if (onScreen) {
                lbl.node.setPosition(this._tmpScreenPos.x, this._tmpScreenPos.y, 0);
                lbl.string = leaderId === c.id ? `[#1] ${c.name}` : c.name;
                lbl.color = !c.isBot
                    ? new Color(255, 244, 130, 255)
                    : new Color(255, 255, 255, 255);
            }
        }

        this._nameTags.forEach((lbl, id) => {
            if (!seen.has(id)) {
                lbl.node.active = false;
            }
        });
    }

    public clearNameTags(): void {
        this._nameTags.forEach((lbl) => {
            if (lbl.node.isValid) lbl.node.destroy();
        });
        this._nameTags.clear();
    }

    public destroy(): void {
        this.clearNameTags();
        if (this.root.isValid) this.root.destroy();
    }
}
