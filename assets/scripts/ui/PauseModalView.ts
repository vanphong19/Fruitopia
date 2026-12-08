import { Button, Color, Graphics, Label, Node, UITransform } from 'cc';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export interface PauseSummaryInfo {
    modeLabel: string;
    islandLabel: string;
    territoryPercent: number;
    kills: number;
    sfxEnabled: boolean;
    bgmEnabled: boolean;
}

export interface PauseModalCallbacks {
    onResume: () => void;
    onRestart: () => void;
    onHome: () => void;
    onToggleSfx: () => boolean;
    onToggleBgm: () => boolean;
}

/**
 * In-match Pause Modal for Fruitopia 2.0:
 * - Freezes simulation, timers, and gameplay input cleanly
 * - Inline SFX/BGM toggles + Resume, Restart, and Home actions
 * - Full-screen BlockInputEvents scrim & ResponsiveLayout scaling
 */
export class PauseModalView {
    public readonly root: Node;
    private readonly _canvasTransform: UITransform;
    private readonly _card: Node;
    private readonly _subtitleLabel: Label;
    private readonly _statsLabel: Label;
    private readonly _sfxBtnNode: Node;
    private readonly _sfxBtnLabel: Label;
    private readonly _bgmBtnNode: Node;
    private readonly _bgmBtnLabel: Label;

    private static readonly CARD_W = 356;
    private static readonly CARD_H = 420;

    constructor(canvasNode: Node, callbacks: PauseModalCallbacks) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;

        this.root = UIBuilder.createUINode('PauseModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        UIBuilder.attachModalBlocker(this.root, new Color(8, 18, 36, 184));

        this._card = UIBuilder.createUINode('PauseCard', this.root, PauseModalView.CARD_W, PauseModalView.CARD_H);
        UIBuilder.drawRoundedPanel(this._card, {
            width: PauseModalView.CARD_W,
            height: PauseModalView.CARD_H,
            radius: 26,
            fillColor: new Color(20, 38, 72, 248),
            strokeColor: new Color(255, 255, 255, 225),
            strokeWidth: 4,
            shadowColor: new Color(8, 16, 36, 170),
            shadowOffsetY: -8,
        });

        // Header badge with Pause vector icon
        const iconBadge = UIBuilder.createUINode('PauseIconBadge', this._card, 52, 52);
        iconBadge.setPosition(0, 174, 0);
        UIBuilder.drawRoundedPanel(iconBadge, {
            width: 52,
            height: 52,
            radius: 26,
            fillColor: new Color(40, 152, 248, 255),
            strokeColor: new Color(255, 255, 255, 235),
            strokeWidth: 3,
            shadowColor: new Color(20, 92, 178, 255),
            shadowOffsetY: -4,
        });
        const iconG = UIBuilder.createUINode('Icon', iconBadge, 32, 32).addComponent(Graphics);
        UIIcons.drawPause(iconG, 0, 0, 10);

        const title = UIBuilder.createLabel('Title', this._card, 'GAME PAUSED', 26, new Color(255, 224, 62, 255), {
            bold: true,
            outlineColor: new Color(18, 28, 52, 235),
            outlineWidth: 3,
            width: 280,
            height: 36,
        });
        title.node.setPosition(0, 126, 0);

        // Close button (44x44 safe touch target)
        const closeBtn = UIBuilder.createUINode('CloseBtn', this._card, 44, 44);
        closeBtn.setPosition(148, 176, 0);
        UIBuilder.drawRoundedPanel(closeBtn, {
            width: 38,
            height: 38,
            radius: 19,
            fillColor: new Color(236, 74, 74, 255),
            strokeColor: new Color(255, 255, 255, 230),
            strokeWidth: 2.5,
            shadowColor: new Color(166, 36, 36, 255),
            shadowOffsetY: -3,
        });
        const closeG = UIBuilder.createUINode('XIcon', closeBtn, 24, 24).addComponent(Graphics);
        UIIcons.drawCloseX(closeG, 0, 0, 9);
        const closeComp = closeBtn.addComponent(Button);
        closeComp.transition = Button.Transition.SCALE;
        closeComp.zoomScale = 0.92;
        closeBtn.on(Button.EventType.CLICK, callbacks.onResume);

        // Match summary box
        const infoBox = UIBuilder.createUINode('InfoBox', this._card, 312, 62);
        infoBox.setPosition(0, 66, 0);
        UIBuilder.drawRoundedPanel(infoBox, {
            width: 312,
            height: 62,
            radius: 16,
            fillColor: new Color(30, 54, 98, 235),
            strokeColor: new Color(110, 168, 248, 120),
            strokeWidth: 2,
        });

        this._subtitleLabel = UIBuilder.createLabel(
            'ModeSub',
            infoBox,
            'CLASSIC  •  SUNNY CITRUS',
            13,
            new Color(168, 214, 255, 255),
            { bold: true, width: 288, height: 22, overflow: Label.Overflow.SHRINK }
        );
        this._subtitleLabel.node.setPosition(0, 13, 0);

        this._statsLabel = UIBuilder.createLabel(
            'StatsSub',
            infoBox,
            'TERRITORY 0.0%   •   KILLS 0',
            16,
            new Color(255, 255, 255, 255),
            { bold: true, width: 288, height: 24, overflow: Label.Overflow.SHRINK }
        );
        this._statsLabel.node.setPosition(0, -12, 0);

        // Inline SFX & BGM quick toggle pills
        const sfxBtn = UIBuilder.createPillButton(this._card, {
            name: 'PauseSfxBtn',
            label: 'SFX: ON',
            width: 148,
            height: 44,
            radius: 14,
            fillColor: new Color(46, 198, 102, 255),
            bottomLipColor: new Color(24, 136, 66, 255),
            fontSize: 15,
            onClick: () => {
                const on = callbacks.onToggleSfx();
                this._styleAudioToggle(this._sfxBtnNode, this._sfxBtnLabel, 'SFX', on);
            },
        });
        sfxBtn.node.setPosition(-79, 4, 0);
        this._sfxBtnNode = sfxBtn.node;
        this._sfxBtnLabel = sfxBtn.label;

        const bgmBtn = UIBuilder.createPillButton(this._card, {
            name: 'PauseBgmBtn',
            label: 'MUSIC: OFF',
            width: 148,
            height: 44,
            radius: 14,
            fillColor: new Color(78, 98, 136, 255),
            bottomLipColor: new Color(48, 62, 92, 255),
            fontSize: 15,
            onClick: () => {
                const on = callbacks.onToggleBgm();
                this._styleAudioToggle(this._bgmBtnNode, this._bgmBtnLabel, 'MUSIC', on);
            },
        });
        bgmBtn.node.setPosition(79, 4, 0);
        this._bgmBtnNode = bgmBtn.node;
        this._bgmBtnLabel = bgmBtn.label;

        // Primary actions: RESUME, RESTART, HOME
        const resumeBtn = UIBuilder.createPillButton(this._card, {
            name: 'PauseResumeBtn',
            label: 'RESUME',
            width: 280,
            height: 50,
            radius: 24,
            fillColor: new Color(46, 214, 102, 255),
            bottomLipColor: new Color(20, 146, 62, 255),
            fontSize: 21,
            onClick: callbacks.onResume,
        });
        resumeBtn.node.setPosition(0, -60, 0);

        const restartBtn = UIBuilder.createPillButton(this._card, {
            name: 'PauseRestartBtn',
            label: 'RESTART MATCH',
            width: 280,
            height: 46,
            radius: 22,
            fillColor: new Color(255, 166, 24, 255),
            bottomLipColor: new Color(196, 106, 6, 255),
            fontSize: 18,
            onClick: callbacks.onRestart,
        });
        restartBtn.node.setPosition(0, -118, 0);

        const homeBtn = UIBuilder.createPillButton(this._card, {
            name: 'PauseHomeBtn',
            label: 'BACK TO HOME',
            width: 280,
            height: 44,
            radius: 21,
            fillColor: new Color(84, 106, 148, 255),
            bottomLipColor: new Color(52, 68, 102, 255),
            fontSize: 16,
            onClick: callbacks.onHome,
        });
        homeBtn.node.setPosition(0, -172, 0);

        this.refreshLayout();
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public open(info: PauseSummaryInfo): void {
        this._subtitleLabel.string = `${info.modeLabel.toUpperCase()}  •  ${info.islandLabel.toUpperCase()}`;
        this._statsLabel.string = `TERRITORY ${info.territoryPercent.toFixed(1)}%   •   KILLS ${info.kills}`;
        this._styleAudioToggle(this._sfxBtnNode, this._sfxBtnLabel, 'SFX', info.sfxEnabled);
        this._styleAudioToggle(this._bgmBtnNode, this._bgmBtnLabel, 'MUSIC', info.bgmEnabled);
        this.refreshLayout();
        this.root.active = true;
    }

    public close(): void {
        this.root.active = false;
    }

    public refreshLayout(): void {
        const metrics = ResponsiveLayout.getMetrics(this._canvasTransform);
        const s = ResponsiveLayout.getModalScale(metrics, PauseModalView.CARD_W, PauseModalView.CARD_H);
        this._card.setScale(s, s, 1);
    }

    private _styleAudioToggle(node: Node, label: Label, prefix: string, on: boolean): void {
        label.string = `${prefix}: ${on ? 'ON' : 'OFF'}`;
        UIBuilder.drawRoundedPanel(node, {
            width: 148,
            height: 44,
            radius: 14,
            fillColor: on ? new Color(46, 198, 102, 255) : new Color(78, 98, 136, 255),
            strokeColor: new Color(255, 255, 255, 210),
            strokeWidth: 2.5,
            shadowColor: on ? new Color(24, 136, 66, 255) : new Color(48, 62, 92, 255),
            shadowOffsetY: -4,
        });
    }

    public destroy(): void {
        if (this.root.isValid) this.root.destroy();
    }
}
