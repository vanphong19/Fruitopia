import {
    EventKeyboard,
    EventTouch,
    Input,
    KeyCode,
    Layers,
    Node,
    UITransform,
    Vec2,
    Vec3,
    Widget,
    input,
} from 'cc';

export interface JoystickVisualState {
    active: boolean;
    originX: number;
    originY: number;
    knobX: number;
    knobY: number;
}

/**
 * Unified Desktop + Mobile input controller:
 * - Desktop: WASD / Arrow keys (smooth 8-way steering) + Mouse click-and-drag floating joystick
 * - Mobile: Touch floating joystick with 10px deadzone and 58px sliding anchor radius
 * - Also forwards Enter/Space quick-start callbacks when menus are active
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
    private _onQuickStart: (() => void) | null = null;

    private static readonly DEADZONE_PX = 10;
    private static readonly KNOB_MAX_RADIUS = 54;
    private static readonly SLIDE_RADIUS = 72;

    constructor(canvasNode: Node) {
        this._canvasTransform = canvasNode.getComponent(UITransform)!;

        // Full-screen touch catcher placed at bottom of Canvas sibling order so HUD/Menu buttons consume clicks first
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
        this.touchLayer.on(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);

        input.on(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.on(Input.EventType.KEY_UP, this._onKeyUp, this);
    }

    public setQuickStartHandler(cb: () => void): void {
        this._onQuickStart = cb;
    }

    public setGameplayEnabled(enabled: boolean): void {
        this._enabledForGameplay = enabled;
        if (!enabled) {
            this._activeTouchId = null;
            this._dragAngle = null;
            this.joystick.active = false;
        }
    }

    public resetMatchInput(): void {
        this.hasReceivedGameplayInput = false;
        this._activeTouchId = null;
        this._dragAngle = null;
        this.joystick.active = false;
    }

    /**
     * Returns desired world XZ heading angle (radians) if active keyboard or pointer input exists, else null.
     */
    public sampleTargetAngle(): number | null {
        if (!this._enabledForGameplay) return null;

        // Priority 1: Held keyboard keys (WASD / Arrows -> smooth 8-way heading on XZ plane)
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

        // Priority 2: Active mouse drag / mobile touch floating joystick
        if (this._dragAngle !== null) {
            return this._dragAngle;
        }

        return null;
    }

    private _onKeyDown(evt: EventKeyboard): void {
        this._pressedKeys.add(evt.keyCode);
        if (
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
        this.joystick.active = true;
        this.joystick.originX = local.x;
        this.joystick.originY = local.y;
        this.joystick.knobX = local.x;
        this.joystick.knobY = local.y;
    }

    private _onTouchMove(evt: EventTouch): void {
        if (!this._enabledForGameplay) return;
        if (this._activeTouchId !== evt.getID()) return;

        const local = this._toCanvasLocal(evt.getUILocation());
        let dx = local.x - this.joystick.originX;
        let dyUp = local.y - this.joystick.originY;
        const dist = Math.hypot(dx, dyUp);

        if (dist > InputController.SLIDE_RADIUS) {
            const pull = dist - InputController.SLIDE_RADIUS;
            const nx = dx / dist;
            const ny = dyUp / dist;
            this.joystick.originX += nx * pull;
            this.joystick.originY += ny * pull;
            dx = local.x - this.joystick.originX;
            dyUp = local.y - this.joystick.originY;
        }

        const clampedDist = Math.min(InputController.KNOB_MAX_RADIUS, Math.hypot(dx, dyUp));
        if (dist > 1e-4) {
            this.joystick.knobX = this.joystick.originX + (dx / Math.hypot(dx, dyUp)) * clampedDist;
            this.joystick.knobY = this.joystick.originY + (dyUp / Math.hypot(dx, dyUp)) * clampedDist;
        }

        if (dist >= InputController.DEADZONE_PX) {
            // UI +Y is Up (North = -Z in 3D world)
            this._dragAngle = Math.atan2(-dyUp, dx);
            this.hasReceivedGameplayInput = true;
        }
    }

    private _onTouchEnd(evt: EventTouch): void {
        if (this._activeTouchId !== evt.getID()) return;
        this._activeTouchId = null;
        this._dragAngle = null;
        this.joystick.active = false;
    }

    public destroy(): void {
        input.off(Input.EventType.KEY_DOWN, this._onKeyDown, this);
        input.off(Input.EventType.KEY_UP, this._onKeyUp, this);
        if (this.touchLayer.isValid) {
            this.touchLayer.off(Node.EventType.TOUCH_START, this._onTouchStart, this);
            this.touchLayer.off(Node.EventType.TOUCH_MOVE, this._onTouchMove, this);
            this.touchLayer.off(Node.EventType.TOUCH_END, this._onTouchEnd, this);
            this.touchLayer.off(Node.EventType.TOUCH_CANCEL, this._onTouchEnd, this);
            this.touchLayer.destroy();
        }
    }
}
