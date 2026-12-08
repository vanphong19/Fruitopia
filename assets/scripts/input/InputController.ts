import {
    EventKeyboard,
    EventTouch,
    Game,
    Input,
    KeyCode,
    Layers,
    Node,
    UITransform,
    Vec2,
    Vec3,
    Widget,
    game,
    input,
    view,
} from 'cc';
import { ControlStyle } from '../data/PlayerProgressStore';

export interface JoystickVisualState {
    active: boolean;
    originX: number;
    originY: number;
    knobX: number;
    knobY: number;
}

/**
 * Unified Desktop + Mobile input controller for Fruitopia 2.0:
 * - Desktop: WASD / Arrow keys (smooth 8-way steering), Mouse drag joystick, Space/Shift Orb skill, Esc/P Pause
 * - Mobile: Floating Joystick and Fixed Joystick (configurable in Settings), safe touchId === 0 handling
 * - Automatically clears stuck keys/touches on window blur, visibilitychange, App Hide, or TOUCH_CANCEL
 * - Safe mobile haptics helper (`vibrate`) respecting Settings toggle
 */
export class InputController {
    public readonly touchLayer: Node;
    public hasReceivedGameplayInput: boolean = false;
    public readonly joystick: JoystickVisualState = {
        active: false,
        originX: 0,
        originY: 0,
        knobX: 0,
        knobY: 0,
    };

    private readonly _pressedKeys: Set<KeyCode> = new Set();
    private readonly _canvasTransform: UITransform;
    private readonly _tmpTouchPos: Vec3 = new Vec3();
    private readonly _tmpLocalOut: Vec3 = new Vec3();
    private _activeTouchId: number | null = null;
    private _dragAngle: number | null = null;
    private _enabledForGameplay: boolean = false;
    private _controlStyle: ControlStyle = 'floating';
    private _hapticsEnabled: boolean = true;
    private _customFixedY: number | null = null;
    private _onQuickStart: (() => void) | null = null;
    private _onActivateOrb: (() => void) | null = null;
    private _onTogglePause: (() => void) | null = null;

    private readonly _boundWindowBlur: (() => void) | null = null;
    private readonly _boundVisibilityChange: (() => void) | null = null;

    private static readonly DEADZONE_PX = 10;
    private static readonly KNOB_MAX_RADIUS = 54;
    private static readonly SLIDE_RADIUS = 72;

    constructor(canvasNode: Node) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;

        this.touchLayer = new Node('GameplayInputLayer');
        this.touchLayer.layer = Layers.Enum.UI_2D;
        this.touchLayer.addComponent(UITransform);
        const widget = this.touchLayer.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.top = 0;
        widget.bottom = 0;
        widget.left = 0;
        widget.right = 0;
        widget.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        canvasNode.addChild(this.touchLayer);
        this.touchLayer.setSiblingIndex(0);

        this.touchLayer.on(Node.EventType.TOUCH_START, this._onTouchStart, this);
        this.touchLayer.on(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
        this.touchLayer.on(Node.EventType.TOUCH_END, this._onTouchEnd, this);
        this.touchLayer.on(Node.EventType.TOUCH_CANCEL, this._onTouchCancel, this);

        input.on(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this._onKeyUp, this);
        game.on(Game.EVENT_HIDE, this.clearTransientInput, this);

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            this._boundWindowBlur = () => this.clearTransientInput();
            window.addEventListener('blur', this._boundWindowBlur);
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
            this._boundVisibilityChange = () => {
                if (document.hidden) {
                    this.clearTransientInput();
                }
            };
            document.addEventListener('visibilitychange', this._boundVisibilityChange);
        }
    }

    public setQuickStartHandler(cb: () => void): void {
        this._onQuickStart = cb;
    }

    public setOrbActivateHandler(cb: () => void): void {
        this._onActivateOrb = cb;
    }

    public setPauseToggleHandler(cb: () => void): void {
        this._onTogglePause = cb;
    }

    public setControlStyle(style: ControlStyle): void {
        this._controlStyle = style;
        if (this._enabledForGameplay && style === 'fixed') {
            this._positionFixedJoystick();
        } else if (this._activeTouchId === null) {
            this.joystick.active = false;
        }
    }

    public setHapticsEnabled(enabled: boolean): void {
        this._hapticsEnabled = enabled;
    }

    public vibrate(ms: number = 14): void {
        if (!this._hapticsEnabled) return;
        try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate(ms);
            }
        } catch {
            // Ignore unsupported platforms
        }
    }

    public setGameplayEnabled(enabled: boolean): void {
        this._enabledForGameplay = enabled;
        if (!enabled) {
            this._pressedKeys.clear();
            this._activeTouchId = null;
            this._dragAngle = null;
            this.joystick.active = false;
        } else if (this._controlStyle === 'fixed') {
            this._positionFixedJoystick();
        }
    }

    public resetMatchInput(): void {
        this.hasReceivedGameplayInput = false;
        this.clearTransientInput();
    }

    /**
     * Clears any stuck keyboard keys or active touch drag (used on blur, app hide, pause, touch cancel).
     */
    public clearTransientInput(): void {
        this._pressedKeys.clear();
        this._activeTouchId = null;
        this._dragAngle = null;
        if (this._controlStyle === 'fixed' && this._enabledForGameplay) {
            this._positionFixedJoystick();
        } else {
            this.joystick.active = false;
        }
    }

    /**
     * Re-anchors Fixed Joystick cleanly after screen resize or orientation change.
     */
    public refreshLayout(fixedJoystickY?: number): void {
        if (typeof fixedJoystickY === 'number' && Number.isFinite(fixedJoystickY)) {
            this._customFixedY = fixedJoystickY;
        }
        if (this._controlStyle === 'fixed' && this._enabledForGameplay && this._activeTouchId === null) {
            this._positionFixedJoystick();
        }
    }

    public sampleTargetAngle(): number | null {
        if (!this._enabledForGameplay) return null;

        let vx = 0;
        let vz = 0;
        if (this._pressedKeys.has(KeyCode.KEY_W) || this._pressedKeys.has(KeyCode.ARROW_UP)) vz -= 1;
        if (this._pressedKeys.has(KeyCode.KEY_S) || this._pressedKeys.has(KeyCode.ARROW_DOWN)) vz += 1;
        if (this._pressedKeys.has(KeyCode.KEY_A) || this._pressedKeys.has(KeyCode.ARROW_LEFT)) vx -= 1;
        if (this._pressedKeys.has(KeyCode.KEY_D) || this._pressedKeys.has(KeyCode.ARROW_RIGHT)) vx += 1;

        if (vx !== 0 || vz !== 0) {
            this.hasReceivedGameplayInput = true;
            return Math.atan2(vz, vx);
        }

        if (this._dragAngle !== null) {
            return this._dragAngle;
        }

        return null;
    }

    private _positionFixedJoystick(): void {
        const vis = view.getVisibleSize();
        const ch = vis?.height || this._canvasTransform.height || 640;
        const targetY = this._customFixedY !== null ? this._customFixedY : -ch * 0.3;
        this.joystick.active = true;
        this.joystick.originX = 0;
        this.joystick.originY = targetY;
        this.joystick.knobX = 0;
        this.joystick.knobY = targetY;
    }

    private _onKeyDown(evt: EventKeyboard): void {
        const wasDown = this._pressedKeys.has(evt.keyCode);
        this._pressedKeys.add(evt.keyCode);

        if (!wasDown && (evt.keyCode === KeyCode.ESCAPE || evt.keyCode === KeyCode.KEY_P)) {
            if (this._onTogglePause) {
                this._onTogglePause();
            }
            return;
        }

        if (
            !wasDown &&
            this._enabledForGameplay &&
            (evt.keyCode === KeyCode.SPACE || evt.keyCode === KeyCode.SHIFT_LEFT || evt.keyCode === KeyCode.SHIFT_RIGHT)
        ) {
            if (this._onActivateOrb) this._onActivateOrb();
            return;
        }
        if (
            !wasDown &&
            !this._enabledForGameplay &&
            (evt.keyCode === KeyCode.ENTER || evt.keyCode === KeyCode.SPACE) &&
            this._onQuickStart
        ) {
            this._onQuickStart();
        }
    }

    private _onKeyUp(evt: EventKeyboard): void {
        this._pressedKeys.delete(evt.keyCode);
    }

    private _toCanvasLocal(uiPos: Vec2): Vec3 {
        this._tmpTouchPos.set(uiPos.x, uiPos.y, 0);
        return this._canvasTransform.convertToNodeSpaceAR(this._tmpTouchPos, this._tmpLocalOut);
    }

    private _onTouchStart(evt: EventTouch): void {
        if (!this._enabledForGameplay) return;
        if (this._activeTouchId !== null) return;
        this._activeTouchId = evt.getID();
        const local = this._toCanvasLocal(evt.getUILocation());

        if (this._controlStyle === 'fixed') {
            this._positionFixedJoystick();
            this._updateDragFromLocal(local.x, local.y, false);
        } else {
            this.joystick.active = true;
            this.joystick.originX = local.x;
            this.joystick.originY = local.y;
            this.joystick.knobX = local.x;
            this.joystick.knobY = local.y;
        }
    }

    private _onTouchMove(evt: EventTouch): void {
        if (!this._enabledForGameplay) return;
        if (this._activeTouchId !== evt.getID()) return;
        const local = this._toCanvasLocal(evt.getUILocation());
        this._updateDragFromLocal(local.x, local.y, this._controlStyle === 'floating');
    }

    private _updateDragFromLocal(lx: number, ly: number, allowSlide: boolean): void {
        let dx = lx - this.joystick.originX;
        let dyUp = ly - this.joystick.originY;
        const dist = Math.hypot(dx, dyUp);

        if (allowSlide && dist > InputController.SLIDE_RADIUS) {
            const pull = dist - InputController.SLIDE_RADIUS;
            const nx = dx / dist;
            const ny = dyUp / dist;
            this.joystick.originX += nx * pull;
            this.joystick.originY += ny * pull;
            dx = lx - this.joystick.originX;
            dyUp = ly - this.joystick.originY;
        }

        const newDist = Math.hypot(dx, dyUp);
        const clampedDist = Math.min(InputController.KNOB_MAX_RADIUS, newDist);
        if (newDist > 1e-4) {
            this.joystick.knobX = this.joystick.originX + (dx / newDist) * clampedDist;
            this.joystick.knobY = this.joystick.originY + (dyUp / newDist) * clampedDist;
        }

        if (newDist >= InputController.DEADZONE_PX) {
            this._dragAngle = Math.atan2(-dyUp, dx);
            this.hasReceivedGameplayInput = true;
        }
    }

    private _onTouchEnd(evt: EventTouch): void {
        if (this._activeTouchId !== evt.getID()) return;
        this._releaseActiveTouch();
    }

    private _onTouchCancel(evt: EventTouch): void {
        if (this._activeTouchId === null || this._activeTouchId === evt.getID()) {
            this._releaseActiveTouch();
        }
    }

    private _releaseActiveTouch(): void {
        this._activeTouchId = null;
        this._dragAngle = null;
        if (this._controlStyle === 'fixed' && this._enabledForGameplay) {
            this._positionFixedJoystick();
        } else {
            this.joystick.active = false;
        }
    }

    public destroy(): void {
        input.off(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this._onKeyUp, this);
        game.off(Game.EVENT_HIDE, this.clearTransientInput, this);

        if (this._boundWindowBlur && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('blur', this._boundWindowBlur);
        }
        if (
            this._boundVisibilityChange &&
            typeof document !== 'undefined' &&
            typeof document.removeEventListener === 'function'
        ) {
            document.removeEventListener('visibilitychange', this._boundVisibilityChange);
        }

        if (this.touchLayer.isValid) {
            this.touchLayer.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
            this.touchLayer.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
            this.touchLayer.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
            this.touchLayer.off(Node.EventType.TOUCH_CANCEL, this._onTouchCancel, this);
            this.touchLayer.destroy();
        }
    }
}
