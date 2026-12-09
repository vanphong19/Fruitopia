import { Button, Node } from 'cc';
import { ArcadeModal } from './ArcadeModal';
import { ArcadeUI as A, C } from './ArcadeUI';
export interface ReviveOfferInfo { territoryPercent: number; kills: number; gems: number; gemCost: number; }
export interface ReviveModalCallbacks { onConfirmRevive: () => void; onDecline: () => void; }
export class ReviveModalView extends ArcadeModal {
    private _confirm: Node | null = null;
    constructor(canvas: Node, private readonly _callbacks: ReviveModalCallbacks) { super(canvas, 'ReviveModalRoot', 346, 386); }
    public open(info: ReviveOfferInfo): void {
        this.clear(); this.root.active = true;
        A.icon(this.card, 'shield', 0, 125, 56, C.purple);
        A.text(this.card, 'ReviveTitle', 'Thêm một cơ hội!', 0, 68, 29, C.purple);
        A.text(this.card, 'ReviveSummary', `${info.territoryPercent.toFixed(1)}% đất · ${info.kills} hạ gục`, 0, 29, 15, C.cocoa);
        A.text(this.card, 'ReviveHint', 'Giữ lãnh thổ, đoàn tàu và trở lại với khiên 2,5 giây.', 0, -20, 14, C.cocoa, 306, undefined, 62);
        this._confirm = A.button(this.card, 'ConfirmReviveBtn', `Hồi sinh · ${info.gemCost} Điểm`, 0, -88, 304, 48, () => {
            if (this._confirm) this._confirm.getComponent(Button)!.interactable = false; this._callbacks.onConfirmRevive();
        }, C.yellow, C.cocoa, info.gems >= info.gemCost);
        A.button(this.card, 'DeclineReviveBtn', 'Xem kết quả', 0, -149, 304, 40, this._callbacks.onDecline, C.white);
        this.popIn();
    }
    public unlockInteraction(): void { if (this._confirm?.isValid) this._confirm.getComponent(Button)!.interactable = true; }
}
