import {
    BlockInputEvents,
    Font,
    Button,
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Layers,
    Node,
    Overflow,
    UITransform,
    VerticalTextAlignment,
    Widget,
} from 'cc';

export interface PanelStyle {
    width: number;
    height: number;
    radius: number;
    fillColor: Color;
    strokeColor?: Color;
    strokeWidth?: number;
    shadowColor?: Color;
    shadowOffsetY?: number;
}

export interface ButtonStyle {
    name: string;
    label: string;
    width: number;
    height: number;
    radius: number;
    fillColor: Color;
    bottomLipColor: Color;
    textColor?: Color;
    outlineColor?: Color | null;
    fontSize?: number;
    onClick: () => void;
}

/**
 * Programmatic UI factory for crisp, cute, fruit-themed Cocos 2D UI nodes.
 * Includes global safeguards against Cocos Graphics.roundRect spike artifacts
 * and Label Overflow.NONE left/right alignment drift.
 */
export class UIBuilder {
    public static readonly MIN_TOUCH_TARGET = 44;
    public static displayFont: Font | null = null;
    public static bodyFont: Font | null = null;
    public static monoFont: Font | null = null;

    public static createUINode(name: string, parent: Node, width: number = 0, height: number = 0): Node {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const ui = node.addComponent(UITransform);
        ui.setContentSize(width, height);
        parent.addChild(node);
        return node;
    }

    /**
     * Draws a rounded rectangle or true circle without Cocos `roundRect` diamond/ear spikes
     * (which occur when `radius === min(w, h) * 0.5`).
     */
    public static drawSafeRoundedPath(
        g: Graphics,
        x: number,
        y: number,
        width: number,
        height: number,
        radius: number
    ): void {
        const minDim = Math.min(width, height);
        if (minDim <= 0) return;

        if (Math.abs(width - height) <= 1.25 && radius >= minDim * 0.46) {
            g.circle(x + width * 0.5, y + height * 0.5, minDim * 0.5);
            return;
        }

        const safeR = Math.max(0, Math.min(radius, minDim * 0.5 - 1.25));
        if (safeR < 0.5) {
            g.rect(x, y, width, height);
        } else {
            g.roundRect(x, y, width, height, safeR);
        }
    }

    public static drawRoundedPanel(node: Node, style: PanelStyle): Graphics {
        const g = node.getComponent(Graphics) || node.addComponent(Graphics);
        g.clear();
        const x = -style.width * 0.5;
        const y = -style.height * 0.5;

        if (style.shadowColor) {
            const dy = style.shadowOffsetY ?? -6;
            g.fillColor = style.shadowColor;
            UIBuilder.drawSafeRoundedPath(g, x, y + dy, style.width, style.height, style.radius);
            g.fill();
        }

        g.fillColor = style.fillColor;
        UIBuilder.drawSafeRoundedPath(g, x, y, style.width, style.height, style.radius);
        g.fill();

        if (style.strokeColor && (style.strokeWidth ?? 0) > 0) {
            g.strokeColor = style.strokeColor;
            g.lineWidth = style.strokeWidth!;
            UIBuilder.drawSafeRoundedPath(g, x, y, style.width, style.height, style.radius);
            g.stroke();
        }
        return g;
    }

    public static createLabel(
        name: string,
        parent: Node,
        text: string,
        fontSize: number,
        color: Color,
        options?: {
            bold?: boolean;
            outlineColor?: Color;
            outlineWidth?: number;
            horizontalAlign?: HorizontalTextAlignment;
            verticalAlign?: VerticalTextAlignment;
            width?: number;
            height?: number;
            lineHeight?: number;
            overflow?: Overflow;
        }
    ): Label {
        const width = options?.width ?? 200;
        const height = options?.height ?? Math.max(fontSize + 10, Math.round(fontSize * 1.4));
        const node = UIBuilder.createUINode(name, parent, width, height);
        const label = node.addComponent(Label);
        const font = /percent|timer|points|count/i.test(name) ? UIBuilder.monoFont : fontSize >= 18 ? UIBuilder.displayFont : UIBuilder.bodyFont;
        if (font) { label.font = font; label.useSystemFont = false; }
        const hAlign = options?.horizontalAlign ?? Label.HorizontalAlign.CENTER;

        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = options?.lineHeight ?? Math.round(fontSize * 1.24);
        label.color = color;
        label.isBold = options?.bold ?? false;
        label.horizontalAlign = hAlign;
        label.verticalAlign = options?.verticalAlign ?? Label.VerticalAlign.CENTER;

        // Cocos Label with Overflow.NONE ignores UITransform.width and centers text even when
        // horizontalAlign is LEFT or RIGHT. Default non-centered labels to SHRINK so alignment is exact.
        if (options?.overflow !== undefined) {
            label.overflow = options.overflow;
        } else if (hAlign !== Label.HorizontalAlign.CENTER) {
            label.overflow = Label.Overflow.SHRINK;
        } else {
            label.overflow = Label.Overflow.NONE;
        }

        if (options?.outlineColor && (options.outlineWidth ?? 0) > 0) {
            label.enableOutline = true;
            label.outlineColor = options.outlineColor;
            label.outlineWidth = options.outlineWidth!;
        }
        // Adding Label runs its default auto-size before overflow is configured.
        // Restore the requested bounds AFTER all setters so SHRINK does not inherit "Label" dimensions.
        node.getComponent(UITransform)!.setContentSize(width, height);
        return label;
    }

    public static createPillButton(parent: Node, style: ButtonStyle): { node: Node; label: Label; graphics: Graphics } {
        const hitW = Math.max(UIBuilder.MIN_TOUCH_TARGET, style.width);
        const hitH = Math.max(UIBuilder.MIN_TOUCH_TARGET, style.height);
        const node = UIBuilder.createUINode(style.name, parent, hitW, hitH);
        const g = UIBuilder.drawRoundedPanel(node, {
            width: style.width,
            height: style.height,
            radius: style.radius,
            fillColor: style.fillColor,
            strokeColor: new Color(255, 255, 255, 210),
            strokeWidth: 3,
            shadowColor: style.bottomLipColor,
            shadowOffsetY: -5,
        });

        const hasOutline = style.outlineColor !== null;
        const label = UIBuilder.createLabel(
            'Label',
            node,
            style.label,
            style.fontSize ?? 24,
            style.textColor ?? new Color(255, 255, 255, 255),
            {
                bold: true,
                outlineColor: hasOutline ? (style.outlineColor ?? new Color(18, 28, 42, 180)) : undefined,
                outlineWidth: hasOutline ? 2 : 0,
                width: Math.max(24, style.width - 18),
                height: style.height,
                overflow: Label.Overflow.SHRINK,
            }
        );

        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.94;
        btn.duration = 0.08;
        node.on(Button.EventType.CLICK, style.onClick);
        return { node, label, graphics: g };
    }

    /**
     * Attaches a full-screen input blocker + dark translucent scrim to any modal root
     * so background HUD, Home Hub, or gameplay touches cannot bleed through.
     */
    public static attachModalBlocker(
        root: Node,
        scrimColor: Color = new Color(8, 18, 36, 178),
        onBackdropTap?: () => void
    ): Node {
        if (!root.getComponent(BlockInputEvents)) {
            root.addComponent(BlockInputEvents);
        }
        const scrim = UIBuilder.createUINode('ModalBackdrop', root, 2800, 2800);
        const g = scrim.addComponent(Graphics);
        g.fillColor = scrimColor;
        g.rect(-1400, -1400, 2800, 2800);
        g.fill();
        scrim.setSiblingIndex(0);
        if (onBackdropTap) {
            scrim.on(Node.EventType.TOUCH_END, () => onBackdropTap());
        }
        return scrim;
    }

    public static alignWidget(
        node: Node,
        cfg: {
            top?: number;
            bottom?: number;
            left?: number;
            right?: number;
            horizontalCenter?: number;
            verticalCenter?: number;
        }
    ): Widget {
        const w = node.getComponent(Widget) || node.addComponent(Widget);
        if (cfg.top !== undefined) {
            w.isAlignTop = true;
            w.top = cfg.top;
        }
        if (cfg.bottom !== undefined) {
            w.isAlignBottom = true;
            w.bottom = cfg.bottom;
        }
        if (cfg.left !== undefined) {
            w.isAlignLeft = true;
            w.left = cfg.left;
        }
        if (cfg.right !== undefined) {
            w.isAlignRight = true;
            w.right = cfg.right;
        }
        if (cfg.horizontalCenter !== undefined) {
            w.isAlignHorizontalCenter = true;
            w.horizontalCenter = cfg.horizontalCenter;
        }
        if (cfg.verticalCenter !== undefined) {
            w.isAlignVerticalCenter = true;
            w.verticalCenter = cfg.verticalCenter;
        }
        w.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        return w;
    }

    public static stretchFull(node: Node): Widget {
        return UIBuilder.alignWidget(node, { top: 0, bottom: 0, left: 0, right: 0 });
    }
}
