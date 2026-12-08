import { Button, Color, Graphics, Label, Node, UITransform } from 'cc';
import {
    ControlStyle,
    GraphicsQuality,
    PlayerProgressStore,
    PlayerSettings,
} from '../data/PlayerProgressStore';
import { ResponsiveLayout } from './ResponsiveLayout';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export interface SettingsModalCallbacks {
    onSettingsChanged: (settings: Readonly<PlayerSettings>) => void;
    onResetProgress: () => void;
    onClose: () => void;
}

interface ToggleRowRef {
    btnNode: Node;
    btnLabel: Label;
}

const WHITE = new Color(255, 255, 255, 255);
const DARK_NAVY = new Color(26, 44, 82, 255);
const GREEN_ON = new Color(44, 202, 98, 255);
const GREEN_LIP = new Color(22, 142, 62, 255);
const SLATE_OFF = new Color(156, 168, 188, 255);
const SLATE_LIP = new Color(110, 122, 142, 255);
const BLUE_FILL = new Color(42, 146, 252, 255);
const BLUE_LIP = new Color(22, 94, 186, 255);
const AMBER_FILL = new Color(230, 142, 14, 255);
const AMBER_LIP = new Color(172, 98, 6, 255);

/**
 * Paper.io 2-inspired bright blue/white Settings Modal:
 * - Cleanly left-aligned rows, circular vector Close button, BlockInputEvents scrim & ResponsiveLayout scaling
 */
export class SettingsModalView {
    public readonly root: Node;

    private readonly _canvasTransform: UITransform;
    private readonly _card: Node;
    private readonly _store: PlayerProgressStore;
    private readonly _callbacks: SettingsModalCallbacks;
    private readonly _sfxRow: ToggleRowRef;
    private readonly _bgmRow: ToggleRowRef;
    private readonly _ctrlRow: ToggleRowRef;
    private readonly _hapticsRow: ToggleRowRef;
    private readonly _qualityRow: ToggleRowRef;
    private readonly _resetBtnNode: Node;
    private readonly _resetBtnLabel: Label;

    private _confirmResetArmed: boolean = false;

    private static readonly CARD_W = 368;
    private static readonly CARD_H = 496;

    constructor(canvasNode: Node, store: PlayerProgressStore, callbacks: SettingsModalCallbacks) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;
        this._store = store;
        this._callbacks = callbacks;

        this.root = UIBuilder.createUINode('SettingsModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);
        UIBuilder.attachModalBlocker(this.root, new Color(12, 26, 52, 174), callbacks.onClose);

        const cardW = SettingsModalView.CARD_W;
        const cardH = SettingsModalView.CARD_H;
        this._card = UIBuilder.createUINode('SettingsCard', this.root, cardW, cardH);
        UIBuilder.drawRoundedPanel(this._card, {
            width: cardW,
            height: cardH,
            radius: 28,
            fillColor: new Color(248, 251, 255, 252),
            strokeColor: new Color(42, 146, 252, 255),
            strokeWidth: 5,
            shadowColor: new Color(10, 24, 52, 115),
            shadowOffsetY: -10,
        });
        this._card.addComponent(Button);

        // Header
        const header = UIBuilder.createUINode('SettingsHeader', this._card, cardW - 14, 54);
        header.setPosition(0, cardH * 0.5 - 34, 0);
        UIBuilder.drawRoundedPanel(header, {
            width: cardW - 14,
            height: 54,
            radius: 22,
            fillColor: BLUE_FILL,
        });
        UIBuilder.createLabel('SettingsTitle', header, 'SETTINGS', 22, WHITE, {
            bold: true,
            outlineColor: new Color(18, 62, 136, 230),
            outlineWidth: 2.5,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 220,
            height: 28,
        }).node.setPosition(-48, 0, 0);

        const closeBtn = UIBuilder.createUINode('CloseSettingsBtn', header, 44, 44);
        closeBtn.setPosition(142, 0, 0);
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

        // 5 Cleanly Left-Aligned Toggle Rows
        this._sfxRow = this._createRow(this._card, 148, 'SOUND FX', 'Juicy arena audio effects', () => {
            this._store.updateSettings({ sfx: !this._store.settings.sfx });
            this._emitAndRefresh();
        });
        this._bgmRow = this._createRow(this._card, 90, 'TROPICAL BGM', 'Soft looping tropical music', () => {
            this._store.updateSettings({ bgm: !this._store.settings.bgm });
            this._emitAndRefresh();
        });
        this._ctrlRow = this._createRow(this._card, 32, 'JOYSTICK', 'Touch steering anchor mode', () => {
            const next: ControlStyle = this._store.settings.controlStyle === 'floating' ? 'fixed' : 'floating';
            this._store.updateSettings({ controlStyle: next });
            this._emitAndRefresh();
        });
        this._hapticsRow = this._createRow(this._card, -26, 'HAPTICS', 'Mobile vibration feedback', () => {
            this._store.updateSettings({ haptics: !this._store.settings.haptics });
            this._emitAndRefresh();
        });
        this._qualityRow = this._createRow(this._card, -84, 'GRAPHICS', 'Texture crispness & VFX', () => {
            const cur = this._store.settings.quality;
            const next: GraphicsQuality = cur === 'high' ? 'balanced' : cur === 'balanced' ? 'lite' : 'high';
            this._store.updateSettings({ quality: next });
            this._emitAndRefresh();
        });

        // Reset Progress Button (2-tap safe confirm)
        const resetBtn = UIBuilder.createPillButton(this._card, {
            name: 'ResetProgressBtn',
            label: 'RESET PROGRESS',
            width: 236,
            height: 44,
            radius: 15,
            fillColor: new Color(236, 84, 102, 255),
            bottomLipColor: new Color(172, 36, 56, 255),
            fontSize: 13,
            onClick: () => {
                if (!this._confirmResetArmed) {
                    this._confirmResetArmed = true;
                    this._refreshResetButton();
                    return;
                }
                this._confirmResetArmed = false;
                this._callbacks.onResetProgress();
                this.refresh();
            },
        });
        resetBtn.node.setPosition(0, -158, 0);
        this._resetBtnNode = resetBtn.node;
        this._resetBtnLabel = resetBtn.label;

        UIBuilder.createLabel('VersionFooter', this._card, 'Fruitopia v2.0  •  60Hz Smooth Engine', 11, new Color(122, 138, 166, 255), {
            bold: true,
            width: 310,
            height: 18,
        }).node.setPosition(0, -216, 0);

        this.refreshLayout();
        this.root.active = false;
    }

    public open(): void {
        this._confirmResetArmed = false;
        this.refreshLayout();
        this.root.active = true;
        this.refresh();
    }

    public close(): void {
        this._confirmResetArmed = false;
        this.root.active = false;
    }

    public get isOpen(): boolean {
        return this.root.active;
    }

    public refreshLayout(): void {
        const m = ResponsiveLayout.getMetrics(this._canvasTransform);
        const s = ResponsiveLayout.getModalScale(m, SettingsModalView.CARD_W, SettingsModalView.CARD_H);
        this._card.setScale(s, s, 1);
    }

    public refresh(): void {
        const s = this._store.settings;
        this._styleToggle(this._sfxRow, s.sfx ? 'ON' : 'OFF', s.sfx ? GREEN_ON : SLATE_OFF, s.sfx ? GREEN_LIP : SLATE_LIP);
        this._styleToggle(this._bgmRow, s.bgm ? 'ON' : 'OFF', s.bgm ? GREEN_ON : SLATE_OFF, s.bgm ? GREEN_LIP : SLATE_LIP);
        this._styleToggle(
            this._ctrlRow,
            s.controlStyle === 'floating' ? 'FLOATING' : 'FIXED',
            s.controlStyle === 'floating' ? BLUE_FILL : new Color(118, 92, 236, 255),
            s.controlStyle === 'floating' ? BLUE_LIP : new Color(76, 52, 178, 255)
        );
        this._styleToggle(
            this._hapticsRow,
            s.haptics ? 'ON' : 'OFF',
            s.haptics ? GREEN_ON : SLATE_OFF,
            s.haptics ? GREEN_LIP : SLATE_LIP
        );

        const qLabel = s.quality === 'high' ? 'HIGH' : s.quality === 'balanced' ? 'BALANCED' : 'LITE';
        const qFill = s.quality === 'high' ? GREEN_ON : s.quality === 'balanced' ? AMBER_FILL : BLUE_FILL;
        const qLip = s.quality === 'high' ? GREEN_LIP : s.quality === 'balanced' ? AMBER_LIP : BLUE_LIP;
        this._styleToggle(this._qualityRow, qLabel, qFill, qLip);
        this._refreshResetButton();
    }

    private _emitAndRefresh(): void {
        this._confirmResetArmed = false;
        this.refresh();
        this._callbacks.onSettingsChanged(this._store.settings);
    }

    private _createRow(parent: Node, y: number, title: string, desc: string, onClick: () => void): ToggleRowRef {
        const row = UIBuilder.createUINode(`SettingRow_${title}`, parent, 330, 50);
        row.setPosition(0, y, 0);
        UIBuilder.drawRoundedPanel(row, {
            width: 330,
            height: 50,
            radius: 14,
            fillColor: WHITE,
            strokeColor: new Color(212, 224, 240, 255),
            strokeWidth: 2,
        });

        UIBuilder.createLabel('RowTitle', row, title, 13, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 186,
            height: 20,
        }).node.setPosition(-58, 9, 0);

        UIBuilder.createLabel('RowDesc', row, desc, 10, new Color(116, 132, 158, 255), {
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 190,
            height: 18,
        }).node.setPosition(-56, -10, 0);

        const btn = UIBuilder.createPillButton(row, {
            name: `Toggle_${title}`,
            label: 'ON',
            width: 98,
            height: 36,
            radius: 12,
            fillColor: GREEN_ON,
            bottomLipColor: GREEN_LIP,
            fontSize: 12,
            onClick,
        });
        btn.node.setPosition(104, 1, 0);
        return { btnNode: btn.node, btnLabel: btn.label };
    }

    private _styleToggle(row: ToggleRowRef, text: string, fill: Color, lip: Color): void {
        row.btnLabel.string = text;
        UIBuilder.drawRoundedPanel(row.btnNode, {
            width: 98,
            height: 36,
            radius: 12,
            fillColor: fill,
            strokeColor: new Color(255, 255, 255, 220),
            strokeWidth: 2,
            shadowColor: lip,
            shadowOffsetY: -4,
        });
    }

    private _refreshResetButton(): void {
        this._resetBtnLabel.string = this._confirmResetArmed ? 'TAP AGAIN TO CONFIRM!' : 'RESET PROGRESS';
        UIBuilder.drawRoundedPanel(this._resetBtnNode, {
            width: 236,
            height: 44,
            radius: 15,
            fillColor: this._confirmResetArmed ? new Color(216, 36, 56, 255) : new Color(236, 84, 102, 255),
            strokeColor: WHITE,
            strokeWidth: 2,
            shadowColor: new Color(148, 22, 38, 255),
            shadowOffsetY: -5,
        });
    }

    public destroy(): void {
        if (this.root.isValid) this.root.destroy();
    }
}
