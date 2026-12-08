import {
    Button,
    Color,
    Graphics,
    HorizontalTextAlignment,
    Label,
    Layers,
    Node,
    Overflow,
    UITransform,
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
 */
export class UIBuilder {
    public static createUINode(name: string, parent: Node, width: number = 0, height: number = 0): Node {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        const ui = node.addComponent(UITransform);
        ui.setContentSize(width, height);
        parent.addChild(node);
        return node;
    }

    public static drawRoundedPanel(node: Node, style: PanelStyle): Graphics {
        const g = node.getComponent(Graphics) || node.addComponent(Graphics);
        g.clear();
        const x = -style.width * 0.5;
        const y = -style.height * 0.5;

        if (style.shadowColor) {
            const dy = style.shadowOffsetY ?? -6;
            g.fillColor = style.shadowColor;
            g.roundRect(x, y + dy, style.width, style.height, style.radius);
            g.fill();
        }

        g.fillColor = style.fillColor;
        g.roundRect(x, y, style.width, style.height, style.radius);
        g.fill();

        if (style.strokeColor && (style.strokeWidth ?? 0) > 0) {
            g.strokeColor = style.strokeColor;
            g.lineWidth = style.strokeWidth!;
            g.roundRect(x, y, style.width, style.height, style.radius);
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
            width?: number;
            height?: number;
            overflow?: Overflow;
        }
    ): Label {
        const node = UIBuilder.createUINode(name, parent, options?.width ?? 200, options?.height ?? fontSize + 10);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = Math.round(fontSize * 1.2);
        label.color = color;
        label.isBold = options?.bold ?? false;
        label.horizontalAlign = options?.horizontalAlign ?? Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = options?.overflow ?? Label.Overflow.NONE;

        if (options?.outlineColor && (options.outlineWidth ?? 0) > 0) {
            label.enableOutline = true;
            label.outlineColor = options.outlineColor;
            label.outlineWidth = options.outlineWidth!;
        }
        return label;
    }

    public static createPillButton(parent: Node, style: ButtonStyle): { node: Node; label: Label; graphics: Graphics } {
        const node = UIBuilder.createUINode(style.name, parent, style.width, style.height);
        const g = UIBuilder.drawRoundedPanel(node, {
            width: style.width,
            height: style.height,
            radius: style.radius,
            fillColor: style.fillColor,
            strokeColor: new Color(255, 255, 255, 210),
            strokeWidth: 3,
            shadowColor: style.bottomLipColor,
            shadowOffsetY: -6,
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
                width: style.width - 16,
                height: style.height,
            }
        );

        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.94;
        btn.duration = 0.08;
        node.on(Button.EventType.CLICK, style.onClick);
        return { node, label, graphics: g };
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
