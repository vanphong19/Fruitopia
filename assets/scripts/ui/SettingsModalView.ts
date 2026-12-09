import { Label, Node } from 'cc';
import { PlayerProgressStore, PlayerSettings } from '../data/PlayerProgressStore';
import { ArcadeModal } from './ArcadeModal';
import { ArcadeUI as A, C } from './ArcadeUI';

export interface SettingsModalCallbacks {
    onSettingsChanged: (settings: Readonly<PlayerSettings>) => void;
    onResetProgress: () => void;
    onClose: () => void;
    onTutorial?: () => void;
}

/**
 * Stitch-styled Settings Modal matching `fruitopia_trang_ch`:
 * - Vivid blue header bar `CÀI ĐẶT` with purple border
 * - Clean 2-column grid of tactile toggle tiles + Tutorial button + Reset confirmation
 * - Centered circular blue `X` close button at bottom
 */
export class SettingsModalView extends ArcadeModal {
    private _confirm = false;

    constructor(
        canvas: Node,
        private readonly _store: PlayerProgressStore,
        private readonly _callbacks: SettingsModalCallbacks
    ) {
        super(canvas, 'SettingsModalRoot', 352, 470, _callbacks.onClose);
    }

    public open(): void {
        this._confirm = false;
        this.root.active = true;
        this.refresh();
        this.popIn();
    }

    public refresh(): void {
        this.clear();
        const s = this._store.settings;
        const change = (patch: Partial<PlayerSettings>) => {
            this._store.updateSettings(patch);
            this._callbacks.onSettingsChanged(this._store.settings);
            this.refresh();
        };

        // Top blue Stitch header banner
        const header = A.card(this.card, 'SettingsHeader', 0, 204, 348, 56, C.deep, C.purple, 22, '', 0, 2);
        A.text(header, 'SettingsTitle', 'CÀI ĐẶT', 0, 0, 24, C.white, 260);

        // Row 1: Âm thanh + Nhạc nền (2-column Stitch white toggle cards)
        const sfxBtn = A.button(
            this.card,
            'SfxToggle',
            '',
            -80,
            122,
            150,
            52,
            () => change({ sfx: !s.sfx }),
            C.white,
            C.ink,
            true,
            { border: C.purple, lip: C.navy, radius: 16 }
        );
        A.icon(sfxBtn, s.sfx ? 'volume' : 'volumeOff', -50, 0, 22, s.sfx ? C.deep : C.cocoaSoft);
        A.text(sfxBtn, 'SfxLabel', `Âm thanh: ${s.sfx ? 'Bật' : 'Tắt'}`, 14, 0, 12, s.sfx ? C.green : C.cocoaSoft, 102, Label.HorizontalAlign.LEFT);

        const bgmBtn = A.button(
            this.card,
            'BgmToggle',
            '',
            80,
            122,
            150,
            52,
            () => change({ bgm: !s.bgm }),
            C.white,
            C.ink,
            true,
            { border: C.purple, lip: C.navy, radius: 16 }
        );
        A.icon(bgmBtn, 'music', -50, 0, 22, C.crimson);
        A.text(bgmBtn, 'BgmLabel', `Nhạc: ${s.bgm ? 'Bật' : 'Tắt'}`, 14, 0, 12, s.bgm ? C.green : C.cocoaSoft, 102, Label.HorizontalAlign.LEFT);

        // Row 2: Rung + Hướng dẫn (Stitch primary blue action tiles)
        A.button(
            this.card,
            'HapticsToggle',
            `Rung: ${s.haptics ? 'Bật' : 'Tắt'}`,
            -80,
            54,
            150,
            46,
            () => change({ haptics: !s.haptics }),
            C.deep,
            C.white,
            true,
            { border: C.purple, lip: C.navy, radius: 16, fontSize: 13 }
        );
        A.button(
            this.card,
            'OpenTutorial',
            'Hướng dẫn',
            80,
            54,
            150,
            46,
            () => {
                this.close();
                this._callbacks.onTutorial?.();
            },
            C.deep,
            C.white,
            true,
            { border: C.purple, lip: C.navy, radius: 16, fontSize: 13 }
        );

        // Row 3: Điều khiển + Đồ họa
        A.button(
            this.card,
            'ControlsToggle',
            `Lái: ${s.controlStyle === 'floating' ? 'Linh hoạt' : 'Cố định'}`,
            -80,
            -12,
            150,
            46,
            () => change({ controlStyle: s.controlStyle === 'floating' ? 'fixed' : 'floating' }),
            C.white,
            C.purple,
            true,
            { border: C.purple, lip: C.navy, radius: 16, fontSize: 13 }
        );
        A.button(
            this.card,
            'QualityToggle',
            `Đồ họa: ${s.quality === 'high' ? 'Cao' : s.quality === 'balanced' ? 'Vừa' : 'Nhẹ'}`,
            80,
            -12,
            150,
            46,
            () => change({ quality: s.quality === 'high' ? 'balanced' : s.quality === 'balanced' ? 'lite' : 'high' }),
            C.white,
            C.purple,
            true,
            { border: C.purple, lip: C.navy, radius: 16, fontSize: 13 }
        );

        // Row 4: Reset progress (2-step safety confirmation)
        A.button(
            this.card,
            'ResetProgressBtn',
            this._confirm ? 'Chạm lần nữa để xóa tiến trình' : 'Đặt lại tiến trình',
            0,
            -82,
            310,
            42,
            () => {
                if (this._confirm) this._callbacks.onResetProgress();
                else {
                    this._confirm = true;
                    this.refresh();
                }
            },
            this._confirm ? C.pink : C.white,
            this._confirm ? C.white : C.cocoa,
            true,
            { border: C.cocoa, lip: C.cocoa, radius: 16, fontSize: 13 }
        );

        // Centered bottom blue circular close button (exact Stitch!)
        A.iconButton(
            this.card,
            'CloseSettingsBtn',
            'close',
            0,
            -164,
            () => this._callbacks.onClose(),
            C.deep,
            C.white,
            50,
            C.purple,
            C.navy
        );
        A.text(this.card, 'SettingsFooter', 'Fruitopia · Chơi vui mỗi ngày', 0, -210, 11, C.cocoaSoft, 280);
    }
}
