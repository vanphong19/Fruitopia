import { Button, Color, Graphics, Label, Node } from 'cc';
import {
    ControlStyle,
    GraphicsQuality,
    PlayerProgressStore,
    PlayerSettings,
} from '../data/PlayerProgressStore';
import { UIBuilder } from './UIBuilder';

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
const AMBER_FILL = new Color(246, 166, 28, 255);
const AMBER_LIP = new Color(188, 114, 10, 255);

/**
 * Paper.io 2-inspired bright blue/white Settings Modal:
 * - Sound FX toggle
 * - Tropical BGM toggle
 * - Joystick Style toggle (Floating / Fixed)
 * - Haptics toggle
 * - Graphics Quality cycle (High 1024 / Balanced 768 / Lite 512)
 * - Safe 2-tap Reset Progress button
 */
export class SettingsModalView {
    public readonly root: Node;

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

    constructor(canvasNode: Node, store: PlayerProgressStore, callbacks: SettingsModalCallbacks) {
        this._store = store;
        this._callbacks = callbacks;

        this.root = UIBuilder.createUINode('SettingsModalRoot', canvasNode);
        UIBuilder.stretchFull(this.root);

        const veil = UIBuilder.createUINode('SettingsVeil', this.root, 2400, 2400);
        const vg = veil.addComponent(Graphics);
        vg.fillColor = new Color(12, 26, 52, 165);
        vg.rect(-1200, -1200, 2400, 2400);
        vg.fill();
        veil.addComponent(Button);
        veil.on(Button.EventType.CLICK, callbacks.onClose);

        const cardW = 366;
        const cardH = 492;
        const card = UIBuilder.createUINode('SettingsCard', this.root, cardW, cardH);
        UIBuilder.drawRoundedPanel(card, {
            width: cardW,
            height: cardH,
            radius: 28,
            fillColor: new Color(248, 251, 255, 252),
            strokeColor: new Color(42, 146, 252, 255),
            strokeWidth: 5,
            shadowColor: new Color(10, 24, 52, 115),
            shadowOffsetY: -10,
        });
        card.addComponent(Button);

        // Header
        const header = UIBuilder.createUINode('SettingsHeader', card, cardW - 14, 54);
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
            width: 220,
        }).node.setPosition(-12, 0, 0);

        const closeBtn = UIBuilder.createPillButton(header, {
            name: 'CloseSettingsBtn',
            label: 'X',
            width: 36,
            height: 36,
            radius: 18,
            fillColor: new Color(242, 72, 98, 255),
            bottomLipColor: new Color(176, 32, 58, 255),
            fontSize: 16,
            onClick: callbacks.onClose,
        });
        closeBtn.node.setPosition(142, 1, 0);

        // 5 Toggle Rows
        this._sfxRow = this._createRow(card, 148, 'SOUND FX', 'Juicy arena audio effects', () => {
            this._store.updateSettings({ sfx: !this._store.settings.sfx });
            this._emitAndRefresh();
        });
        this._bgmRow = this._createRow(card, 90, 'TROPICAL BGM', 'Soft background synth loop', () => {
            this._store.updateSettings({ bgm: !this._store.settings.bgm });
            this._emitAndRefresh();
        });
        this._ctrlRow = this._createRow(card, 32, 'JOYSTICK', 'Touch steering anchor mode', () => {
            const next: ControlStyle = this._store.settings.controlStyle === 'floating' ? 'fixed' : 'floating';
            this._store.updateSettings({ controlStyle: next });
            this._emitAndRefresh();
        });
        this._hapticsRow = this._createRow(card, -26, 'HAPTICS', 'Mobile vibration feedback', () => {
            this._store.updateSettings({ haptics: !this._store.settings.haptics });
            this._emitAndRefresh();
        });
        this._qualityRow = this._createRow(card, -84, 'GRAPHICS', 'Texture crispness & VFX', () => {
            const cur = this._store.settings.quality;
            const next: GraphicsQuality = cur === 'high' ? 'balanced' : cur === 'balanced' ? 'lite' : 'high';
            this._store.updateSettings({ quality: next });
            this._emitAndRefresh();
        });

        // Reset Progress Button (2-tap safe confirm)
        const resetBtn = UIBuilder.createPillButton(card, {
            name: 'ResetProgressBtn',
            label: 'RESET PROGRESS',
            width: 220,
            height: 40,
            radius: 14,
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
        resetBtn.node.setPosition(0, -156, 0);
        this._resetBtnNode = resetBtn.node;
        this._resetBtnLabel = resetBtn.label;

        UIBuilder.createLabel('VersionFooter', card, 'Fruitopia v2.0  •  60Hz Smooth Engine', 11, new Color(122, 138, 166, 255), {
            bold: true,
            width: 310,
        }).node.setPosition(0, -214, 0);

        this.root.active = false;
    }

    public open(): void {
        this._confirmResetArmed = false;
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
        const row = UIBuilder.createUINode(`SettingRow_${title}`, parent, 326, 48);
        row.setPosition(0, y, 0);
        UIBuilder.drawRoundedPanel(row, {
            width: 326,
            height: 48,
            radius: 14,
            fillColor: WHITE,
            strokeColor: new Color(212, 224, 240, 255),
            strokeWidth: 2,
        });

        UIBuilder.createLabel('RowTitle', row, title, 13, DARK_NAVY, {
            bold: true,
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 184,
        }).node.setPosition(-58, 8, 0);

        UIBuilder.createLabel('RowDesc', row, desc, 9, new Color(116, 132, 158, 255), {
            horizontalAlign: Label.HorizontalAlign.LEFT,
            width: 190,
        }).node.setPosition(-55, -10, 0);

        const btn = UIBuilder.createPillButton(row, {
            name: `Toggle_${title}`,
            label: 'ON',
            width: 98,
            height: 34,
            radius: 12,
            fillColor: GREEN_ON,
            bottomLipColor: GREEN_LIP,
            fontSize: 12,
            onClick,
        });
        btn.node.setPosition(102, 2, 0);
        btn.label.overflow = Label.Overflow.SHRINK;
        return { btnNode: btn.node, btnLabel: btn.label };
    }

    private _styleToggle(row: ToggleRowRef, text: string, fill: Color, lip: Color): void {
        row.btnLabel.string = text;
        UIBuilder.drawRoundedPanel(row.btnNode, {
            width: 98,
            height: 34,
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
            width: 220,
            height: 40,
            radius: 14,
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
