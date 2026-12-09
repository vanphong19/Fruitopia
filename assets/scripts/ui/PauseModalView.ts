import { Node } from 'cc';
import { ArcadeModal } from './ArcadeModal';
import { ArcadeUI as A, C } from './ArcadeUI';
export interface PauseSummaryInfo { modeLabel: string; islandLabel: string; territoryPercent: number; kills: number; sfxEnabled: boolean; bgmEnabled: boolean; }
export interface PauseModalCallbacks { onResume: () => void; onRestart: () => void; onHome: () => void; onToggleSfx: () => boolean; onToggleBgm: () => boolean; }
export class PauseModalView extends ArcadeModal {
    private _info!: PauseSummaryInfo;
    constructor(canvas: Node, private readonly _callbacks: PauseModalCallbacks) { super(canvas, 'PauseModalRoot', 346, 422); }
    public open(info: PauseSummaryInfo): void { this._info = info; this.root.active = true; this._render(); this.popIn(); }
    private _render(): void {
        this.clear(); const i = this._info;
        A.text(this.card, 'PauseTitle', 'Nghỉ một chút!', 0, 169, 30, C.purple);
        A.text(this.card, 'PauseMap', i.islandLabel, 0, 126, 17, C.cocoa);
        A.text(this.card, 'PauseSummary', `${i.territoryPercent.toFixed(1)}% lãnh thổ · ${i.kills} hạ gục`, 0, 96, 14, C.cocoa);
        A.button(this.card, 'ResumeBtn', 'Chơi tiếp', 0, 33, 302, 52, this._callbacks.onResume);
        A.button(this.card, 'PauseRestartBtn', 'Chơi lại', -78, -36, 146, 44, this._callbacks.onRestart, C.white);
        A.button(this.card, 'PauseHomeBtn', 'Về sảnh', 78, -36, 146, 44, this._callbacks.onHome, C.white);
        A.button(this.card, 'PauseSfxToggle', `Âm thanh: ${i.sfxEnabled ? 'Bật' : 'Tắt'}`, -78, -105, 146, 40,
            () => { i.sfxEnabled = this._callbacks.onToggleSfx(); this._render(); }, C.deep, C.white);
        A.button(this.card, 'PauseBgmToggle', `Nhạc: ${i.bgmEnabled ? 'Bật' : 'Tắt'}`, 78, -105, 146, 40,
            () => { i.bgmEnabled = this._callbacks.onToggleBgm(); this._render(); }, C.deep, C.white);
        A.text(this.card, 'PauseHint', 'Trận đấu đang tạm dừng', 0, -169, 13, C.purple);
    }
}
