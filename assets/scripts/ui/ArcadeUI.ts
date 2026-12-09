import {
    Button,
    Color,
    EventTouch,
    Graphics,
    Label,
    Mask,
    Node,
    ScrollView,
    Tween,
    UIOpacity,
    UITransform,
    Vec3,
    tween,
} from 'cc';
import { sampleArenaBoundaryPoints } from '../config/ArenaShapes';
import { getWorld, WorldId } from '../config/ProgressionConfig';
import { FruitPreviewStage } from '../rendering/FruitPreviewStage';
import { UIBuilder } from './UIBuilder';
import { UIIcons } from './UIIcons';

export const C = {
    sky: '#5BC0F8',
    blue: '#2B95FF',
    deep: '#1D6FE8',
    purple: '#5B21B6',
    purpleDark: '#3B1D7A',
    navy: '#002979',
    navyDark: '#00174C',
    cream: '#FFF7E6',
    creamHigh: '#EDE2CA',
    white: '#FFFFFF',
    cocoa: '#7C4D30',
    cocoaSoft: '#4B3B2F',
    ink: '#191B24',
    yellow: '#FFD92E',
    green: '#2D6300',
    lime: '#7AD826',
    pink: '#FF3B5C',
    crimson: '#D91E43',
    orange: '#FF951C',
    muted: '#E3D6BC',
    mutedStroke: '#D4C2A8',
};

export const col = (hex: string): Color => new Color().fromHEX(hex);

/**
 * Native Cocos Creator 3.8.8 component vocabulary matching `stitch_fruitopia/fruitopia_design_system.md`:
 * - Glossy arcade cards, dashed mystery cards, rounded pills, squircle buttons, circle badges & leaf sprouts
 * - Zero horizontal highlight artifacts on circles (fixes circular Joystick / Halo line bug)
 * - Smooth spring press & 220ms surface-enter transitions + 360° interactive 3D preview drag binder
 */
export class ArcadeUI {
    public static card(
        parent: Node,
        name: string,
        x: number,
        y: number,
        w: number,
        h: number,
        fill = C.white,
        border = C.purple,
        radius = 22,
        lip = C.navy,
        lipOffset = -5,
        strokeWidth = 2
    ): Node {
        const node = UIBuilder.createUINode(name, parent, w, h);
        node.setPosition(x, y);
        const g = UIBuilder.drawRoundedPanel(node, {
            width: w,
            height: h,
            radius,
            fillColor: col(fill),
            strokeColor: col(border),
            strokeWidth,
            shadowColor: lip ? col(lip) : undefined,
            shadowOffsetY: lipOffset,
        });
        // Glossy top-edge highlight strictly on non-circular panels (never cuts across circular joysticks or badges!)
        const isCircle = Math.abs(w - h) <= 4 && radius >= Math.min(w, h) * 0.44;
        if (!isCircle && h >= 28 && w > 52) {
            const inset = Math.min(radius + 4, w * 0.25);
            g.strokeColor = new Color(255, 255, 255, 92);
            g.lineWidth = 2;
            g.lineCap = Graphics.LineCap.ROUND;
            g.moveTo(-w / 2 + inset, h / 2 - 3);
            g.lineTo(w / 2 - inset, h / 2 - 3);
            g.stroke();
        }
        return node;
    }

    /** Stitch locked mystery card with genuine warm dashed border & solid cocoa bottom lip. */
    public static dashedCard(
        parent: Node,
        name: string,
        x: number,
        y: number,
        w: number,
        h: number,
        fill = C.cream,
        border = C.cocoa,
        radius = 20,
        lip = C.cocoa
    ): Node {
        const node = UIBuilder.createUINode(name, parent, w, h);
        node.setPosition(x, y);
        const g = UIBuilder.drawRoundedPanel(node, {
            width: w,
            height: h,
            radius,
            fillColor: col(fill),
            shadowColor: col(lip),
            shadowOffsetY: -4,
        });
        this._drawDashedRoundedRect(g, -w / 2, -h / 2, w, h, Math.min(radius, Math.min(w, h) * 0.45), col(border), 2);
        return node;
    }

    private static _drawDashedRoundedRect(
        g: Graphics,
        x: number,
        y: number,
        w: number,
        h: number,
        r: number,
        color: Color,
        lineWidth: number
    ): void {
        const pts: { x: number; y: number }[] = [];
        const arcSegs = 6;
        const addArc = (cx: number, cy: number, a0: number, a1: number) => {
            for (let i = 0; i <= arcSegs; i++) {
                const a = a0 + ((a1 - a0) * i) / arcSegs;
                pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
            }
        };
        addArc(x + w - r, y + h - r, 0, Math.PI * 0.5);
        addArc(x + r, y + h - r, Math.PI * 0.5, Math.PI);
        addArc(x + r, y + r, Math.PI, Math.PI * 1.5);
        addArc(x + w - r, y + r, Math.PI * 1.5, Math.PI * 2);
        pts.push(pts[0]);

        g.strokeColor = color;
        g.lineWidth = lineWidth;
        g.lineCap = Graphics.LineCap.ROUND;
        const dashLen = 7;
        const gapLen = 5;
        let drawing = true;
        let rem = dashLen;

        for (let i = 0; i < pts.length - 1; i++) {
            let x0 = pts[i].x, y0 = pts[i].y;
            const x1 = pts[i + 1].x, y1 = pts[i + 1].y;
            let segLen = Math.hypot(x1 - x0, y1 - y0);
            if (segLen < 1e-4) continue;
            const dx = (x1 - x0) / segLen;
            const dy = (y1 - y0) / segLen;
            while (segLen > 1e-4) {
                const step = Math.min(segLen, rem);
                const nx = x0 + dx * step;
                const ny = y0 + dy * step;
                if (drawing) {
                    g.moveTo(x0, y0);
                    g.lineTo(nx, ny);
                }
                x0 = nx;
                y0 = ny;
                segLen -= step;
                rem -= step;
                if (rem <= 1e-4) {
                    drawing = !drawing;
                    rem = drawing ? dashLen : gapLen;
                }
            }
        }
        g.stroke();
    }

    public static text(
        parent: Node,
        name: string,
        value: string,
        x: number,
        y: number,
        size = 16,
        color = C.ink,
        w = 300,
        align = Label.HorizontalAlign.CENTER,
        h = size * 1.6
    ): Label {
        const label = UIBuilder.createLabel(name, parent, value, size, col(color), {
            bold: true,
            width: w,
            height: h,
            horizontalAlign: align,
            overflow: Label.Overflow.SHRINK,
            lineHeight: Math.round(size * 1.3),
        });
        label.enableWrapText = value.includes('\n') || h > size * 2;
        label.node.setPosition(x, y);
        return label;
    }

    /** Crisp Stitch full-radius pill badge with optional leading icon. */
    public static pill(
        parent: Node,
        name: string,
        value: string,
        x: number,
        y: number,
        w: number,
        h: number,
        fill = C.purple,
        textColor = C.white,
        border = C.white,
        lip = C.navy,
        iconType?: string,
        iconColor?: string,
        fontSize?: number
    ): Node {
        const node = this.card(parent, name, x, y, w, h, fill, border, h / 2, lip, lip ? -3 : 0, 2);
        const fs = fontSize ?? Math.max(11, Math.min(18, Math.round(h * 0.46)));
        if (iconType) {
            const iconSz = Math.round(h * 0.56);
            this.icon(node, iconType, -w / 2 + iconSz * 0.8 + 6, 0, iconSz, iconColor ?? textColor);
            this.text(node, `${name}Label`, value, iconSz * 0.45, 0, fs, textColor, w - iconSz - 16);
        } else {
            this.text(node, `${name}Label`, value, 0, 0, fs, textColor, w - 16);
        }
        return node;
    }

    public static button(
        parent: Node,
        name: string,
        value: string,
        x: number,
        y: number,
        w: number,
        h: number,
        onClick: () => void,
        fill = C.yellow,
        color = C.cocoa,
        enabled = true,
        options?: { border?: string; lip?: string; radius?: number; icon?: string; iconColor?: string; fontSize?: number }
    ): Node {
        const border = options?.border ?? C.cocoa;
        const lip = options?.lip ?? border;
        const radius = options?.radius ?? Math.min(18, h / 2);
        const node = this.card(
            parent,
            name,
            x,
            y,
            w,
            h,
            enabled ? fill : C.muted,
            enabled ? border : C.cocoa,
            radius,
            enabled ? lip : C.cocoa,
            -4
        );
        if (value) {
            const fs = options?.fontSize ?? (h > 52 ? 20 : h >= 40 ? 15 : 13);
            if (options?.icon) {
                const iconSz = Math.min(22, Math.round(h * 0.48));
                const textW = Math.max(36, w - iconSz - 28);
                const approxTextW = Math.min(textW, value.length * fs * 0.54);
                const iconX = -approxTextW / 2 - iconSz * 0.45;
                this.icon(node, options.icon, Math.max(-w / 2 + iconSz * 0.8 + 6, iconX), 0, iconSz, enabled ? (options.iconColor ?? color) : C.cocoa);
                this.text(node, `${name}Label`, value, iconSz * 0.45, 0, fs, enabled ? color : C.cocoa, textW, Label.HorizontalAlign.CENTER, h - 8);
            } else {
                this.text(node, `${name}Label`, value, 0, 0, fs, enabled ? color : C.cocoa, w - 18, Label.HorizontalAlign.CENTER, h - 8);
            }
        }
        const btn = node.addComponent(Button);
        btn.interactable = enabled;
        btn.transition = Button.Transition.NONE;
        this.press(node, btn);
        node.on(Button.EventType.CLICK, onClick);
        return node;
    }

    public static iconButton(
        parent: Node,
        name: string,
        icon: string,
        x: number,
        y: number,
        click: () => void,
        fill = C.white,
        color = C.purple,
        size = 44,
        border = C.purple,
        lip = C.navy
    ): Node {
        const node = this.card(parent, name, x, y, size, size, fill, border, size / 2, lip, -3, 2);
        this.icon(node, icon, 0, 0, size * 0.5, color);
        const btn = node.addComponent(Button);
        btn.transition = Button.Transition.SCALE;
        btn.zoomScale = 0.93;
        btn.duration = 0.08;
        node.on(Button.EventType.CLICK, click);
        return node;
    }

    /** Circular or tilted badge medallion used for crowns, locks, checks, sparkles, and stars. */
    public static circleBadge(
        parent: Node,
        name: string,
        icon: string,
        x: number,
        y: number,
        size: number,
        fill: string,
        iconColor: string,
        border = C.white,
        lip = C.cocoa,
        radius = size / 2,
        rotateDeg = 0
    ): Node {
        const node = this.card(parent, name, x, y, size, size, fill, border, radius, lip, -2.5, 2);
        this.icon(node, icon, 0, 0, size * 0.56, iconColor);
        if (rotateDeg !== 0) node.setRotationFromEuler(0, 0, rotateDeg);
        return node;
    }

    /** Signature Fruitopia green circular eco-leaf badge perched on Play / Home / Replay buttons. */
    public static leafSproutBadge(parent: Node, x: number, y: number, size = 26): Node {
        return this.circleBadge(parent, 'LeafSproutBadge', 'eco', x, y, size, C.green, C.white, C.cocoa, C.cocoa);
    }

    /** Stitch red notification dot with crisp white border on dock tabs. */
    public static badgeDot(parent: Node, x: number, y: number, size = 12): Node {
        const dot = UIBuilder.createUINode('NotificationDot', parent, size, size);
        dot.setPosition(x, y);
        UIBuilder.drawRoundedPanel(dot, {
            width: size,
            height: size,
            radius: size / 2,
            fillColor: col(C.crimson),
            strokeColor: col(C.white),
            strokeWidth: 2,
        });
        return dot;
    }

    public static divider(parent: Node, x: number, y: number, w: number, colorHex = C.mutedStroke): Node {
        const node = UIBuilder.createUINode('Divider', parent, w, 2);
        node.setPosition(x, y);
        const g = node.addComponent(Graphics);
        g.fillColor = col(colorHex);
        g.rect(-w / 2, -0.75, w, 1.5);
        g.fill();
        return node;
    }

    private static press(node: Node, button: Button): void {
        const origin = node.position.clone();
        const move = (down: boolean) => {
            if (!node.isValid || !button.interactable) return;
            Tween.stopAllByTarget(node);
            tween(node)
                .to(0.08, { position: new Vec3(origin.x, origin.y - (down ? 2.5 : 0), origin.z) })
                .start();
        };
        node.on(Node.EventType.TOUCH_START, () => move(true));
        node.on(Node.EventType.TOUCH_END, () => move(false));
        node.on(Node.EventType.TOUCH_CANCEL, () => move(false));
    }

    public static animateSurfaceEnter(node: Node): void {
        if (!node || !node.isValid) return;
        const opacity = node.getComponent(UIOpacity) || node.addComponent(UIOpacity);
        const targetPos = node.position.clone();
        Tween.stopAllByTarget(node);
        Tween.stopAllByTarget(opacity);
        opacity.opacity = 110;
        node.setPosition(targetPos.x, targetPos.y - 14, targetPos.z);
        tween(opacity).to(0.22, { opacity: 255 }, { easing: 'cubicOut' }).start();
        tween(node).to(0.22, { position: targetPos }, { easing: 'cubicOut' }).start();
    }

    public static animatePop(node: Node): void {
        if (!node || !node.isValid) return;
        const base = node.scale.clone();
        Tween.stopAllByTarget(node);
        node.setScale(base.x * 0.88, base.y * 0.88, base.z);
        tween(node).to(0.24, { scale: base }, { easing: 'backOut' }).start();
    }

    public static progress(
        parent: Node,
        name: string,
        x: number,
        y: number,
        w: number,
        value: number,
        fill = C.pink,
        h = 12,
        trackFill?: string,
        trackBorder?: string
    ): Node {
        const n = UIBuilder.createUINode(name, parent, w, h);
        n.setPosition(x, y);
        const isLarge = h >= 22;
        UIBuilder.drawRoundedPanel(n, {
            width: w,
            height: h,
            radius: h / 2,
            fillColor: col(trackFill ?? (isLarge ? C.purple : C.creamHigh)),
            strokeColor: col(trackBorder ?? (isLarge ? C.white : C.cocoa)),
            strokeWidth: isLarge ? 2 : 1.5,
        });
        const clamped = Math.max(0, Math.min(1, value));
        const fw = (w - 4) * clamped;
        if (fw > 1.5) {
            const f = UIBuilder.createUINode('Fill', n);
            f.setPosition(-w / 2 + fw / 2 + 2, 0);
            UIBuilder.drawRoundedPanel(f, {
                width: Math.max(h - 4, fw),
                height: h - 4,
                radius: (h - 4) / 2,
                fillColor: col(fill),
            });
        }
        return n;
    }

    /** Stitch Home map progress bar: outer white pill + inner purple track + fill + floating flag badge. */
    public static framedProgress(
        parent: Node,
        name: string,
        x: number,
        y: number,
        w: number,
        value: number,
        fillColor: string,
        labelText: string,
        flagColor = C.pink
    ): Node {
        const outer = this.card(parent, name, x, y, w, 34, C.white, C.purple, 17, C.navy, -4, 2);
        const innerW = w - 10;
        const innerH = 26;
        this.progress(outer, 'InnerBar', 0, 0, innerW, value, fillColor, innerH, C.purple, C.purple);
        this.text(outer, 'HomePercent', labelText, 0, 0, 15, C.white, 96);
        this.circleBadge(outer, 'WorldFlagBadge', 'flag', w / 2 - 4, 8, 30, C.white, flagColor, C.purple, C.navy);
        return outer;
    }

    public static background(parent: Node, width: number, height: number): void {
        const bg = UIBuilder.createUINode('SkyBackground', parent, width, height);
        const g = bg.addComponent(Graphics);
        const bands = 32;
        for (let i = 0; i < bands; i++) {
            const t = i / (bands - 1);
            // Smooth Stitch sky-blue gradient: #5BC0F8 -> #2B95FF -> #1D6FE8
            let r: number, gr: number, b: number;
            if (t < 0.5) {
                const k = t / 0.5;
                r = Math.round(91 + (43 - 91) * k);
                gr = Math.round(192 + (149 - 192) * k);
                b = Math.round(248 + (255 - 248) * k);
            } else {
                const k = (t - 0.5) / 0.5;
                r = Math.round(43 + (29 - 43) * k);
                gr = Math.round(149 + (111 - 149) * k);
                b = Math.round(255 + (232 - 255) * k);
            }
            g.fillColor = new Color(r, gr, b, 255);
            g.rect(-width / 2 - 2, height / 2 - ((i + 1) * height) / bands, width + 4, height / bands + 1.5);
            g.fill();
        }
        // Soft sunlit top horizon glow matching Stitch mockups
        g.fillColor = new Color(255, 255, 255, 36);
        g.ellipse(0, height * 0.42, width * 0.65, height * 0.18);
        g.fill();
    }

    public static createScrollView(
        parent: Node,
        w: number,
        h: number,
        y: number,
        contentHeight: number
    ): { scrollView: ScrollView; content: Node } {
        const root = UIBuilder.createUINode('PageScroll', parent, w, h);
        root.setPosition(0, y);
        const viewport = UIBuilder.createUINode('Viewport', root, w, h);
        viewport.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
        const content = UIBuilder.createUINode('Content', viewport, w, Math.max(h, contentHeight));
        content.getComponent(UITransform)!.setAnchorPoint(0.5, 1);
        content.setPosition(0, h / 2);
        const scroll = root.addComponent(ScrollView);
        scroll.content = content;
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.cancelInnerEvents = true;
        scroll.elastic = true;
        scroll.brake = 0.78;
        return { scrollView: scroll, content };
    }

    public static scroll(parent: Node, w: number, h: number, y: number, contentHeight: number): Node {
        return this.createScrollView(parent, w, h, y, contentHeight).content;
    }

    /** Wires 360° interactive drag-to-rotate + tap-to-jump directly onto any 3D preview container node. */
    public static bindPreviewDrag(targetNode: Node, stage: FruitPreviewStage | null): void {
        if (!stage) return;
        let dragging = false;
        let totalMove = 0;

        targetNode.on(Node.EventType.TOUCH_START, (evt: EventTouch) => {
            dragging = true;
            totalMove = 0;
            stage.beginDrag();
            evt.propagationStopped = true;
        });
        targetNode.on(Node.EventType.TOUCH_MOVE, (evt: EventTouch) => {
            if (!dragging) return;
            const d = evt.getUIDelta();
            totalMove += Math.hypot(d.x, d.y);
            stage.dragBy(d.x, d.y);
            evt.propagationStopped = true;
        });
        const finish = (evt: EventTouch, cancelled: boolean) => {
            if (!dragging) return;
            dragging = false;
            stage.endDrag(!cancelled && totalMove < 9);
            evt.propagationStopped = true;
        };
        targetNode.on(Node.EventType.TOUCH_END, (evt: EventTouch) => finish(evt, false));
        targetNode.on(Node.EventType.TOUCH_CANCEL, (evt: EventTouch) => finish(evt, true));
    }

    /** Rich miniature ocean + shaped island thumbnail for Maps and Match Result cards. */
    public static island(parent: Node, worldId: WorldId, x: number, y: number, w: number, h: number): Node {
        const world = getWorld(worldId);
        const root = UIBuilder.createUINode('IslandArt_' + worldId, parent, w, h);
        root.setPosition(x, y);
        const g = root.addComponent(Graphics);
        const pts = sampleArenaBoundaryPoints(world.shape, 1, 56);

        // Ocean backdrop tile
        g.fillColor = col('#5BC0F8');
        UIBuilder.drawSafeRoundedPath(g, -w / 2, -h / 2, w, h, 14);
        g.fill();
        g.fillColor = new Color(255, 255, 255, 45);
        g.ellipse(0, h * 0.24, w * 0.42, h * 0.16);
        g.fill();

        const shape = (offset: number, scale: number, color: string) => {
            g.fillColor = col(color);
            for (let i = 0; i < pts.length; i++) {
                const p = pts[i];
                const px = p.x * w * 0.38 * scale;
                const py = p.z * h * 0.34 * scale + offset;
                if (i === 0) g.moveTo(px, py);
                else g.lineTo(px, py);
            }
            g.close();
            g.fill();
        };
        g.fillColor = new Color(255, 255, 255, 92);
        g.ellipse(0, -h * 0.1, w * 0.41, h * 0.28);
        g.fill();
        shape(-10, 1, C.cocoa);
        shape(-4, 1, world.color);
        shape(1, 1, C.cream);
        shape(1, 0.76, world.color);
        g.fillColor = new Color(255, 255, 255, 95);
        g.ellipse(-w * 0.1, h * 0.08, w * 0.12, h * 0.07);
        g.fill();
        // Crisp rounded border frame
        g.strokeColor = col(C.cocoa);
        g.lineWidth = 2;
        UIBuilder.drawSafeRoundedPath(g, -w / 2, -h / 2, w, h, 14);
        g.stroke();
        return root;
    }

    public static icon(parent: Node, type: string, x: number, y: number, size = 24, color = C.purple): Node {
        const n = UIBuilder.createUINode('Icon_' + type, parent, size, size);
        n.setPosition(x, y);
        const g = n.addComponent(Graphics);
        const r = size * 0.46;
        const c = col(color);
        g.fillColor = c;
        g.strokeColor = c;
        g.lineWidth = Math.max(2, size * 0.1);
        g.lineCap = Graphics.LineCap.ROUND;
        g.lineJoin = Graphics.LineJoin.ROUND;
        const line = (...points: number[]) => {
            for (let i = 0; i < points.length; i += 2) {
                if (i) g.lineTo(points[i], points[i + 1]);
                else g.moveTo(points[i], points[i + 1]);
            }
            g.stroke();
        };

        if (type === 'star') UIIcons.drawStar(g, 0, 0, r, c);
        else if (type === 'crown') UIIcons.drawCrown(g, 0, 0, r, c);
        else if (type === 'check') UIIcons.drawCheck(g, 0, 0, r, c);
        else if (type === 'chest') UIIcons.drawChest(g, 0, 0, r);
        else if (type === 'diamond') UIIcons.drawGem(g, 0, 0, r);
        else if (type === 'close') UIIcons.drawCloseX(g, 0, 0, r, c);
        else if (type === 'skull') UIIcons.drawSkull(g, 0, 0, r, c);
        else if (type === 'train') UIIcons.drawTrain(g, 0, 0, r, c);
        else if (type === 'link') UIIcons.drawLink(g, 0, 0, r, c);
        else if (type === 'flag') UIIcons.drawFlag(g, 0, 0, r, c);
        else if (type === 'eco') UIIcons.drawEcoLeaf(g, 0, 0, r, c);
        else if (type === 'trophy') UIIcons.drawTrophy(g, 0, 0, r, c);
        else if (type === 'medal') UIIcons.drawMedal(g, 0, 0, r, c);
        else if (type === 'sparkle') UIIcons.drawSparkle(g, 0, 0, r, c);
        else if (type === 'celebration') UIIcons.drawCelebration(g, 0, 0, r, c);
        else if (type === 'replay') UIIcons.drawReplay(g, 0, 0, r, c);
        else if (type === 'rotate3d') UIIcons.drawRotate3D(g, 0, 0, r, c);
        else if (type === 'pie') UIIcons.drawPie(g, 0, 0, r, c);
        else if (type === 'gamepad') UIIcons.drawGamepad(g, 0, 0, r, c);
        else if (type === 'question') UIIcons.drawQuestion(g, 0, 0, r, c);
        else if (type === 'park') UIIcons.drawPark(g, 0, 0, r, c);
        else if (type === 'music') UIIcons.drawMusic(g, 0, 0, r, c);
        else if (type === 'volume') UIIcons.drawSpeaker(g, 0, 0, r, false, c);
        else if (type === 'volumeOff') UIIcons.drawSpeaker(g, 0, 0, r, true, c);
        else if (type === 'lock') {
            g.moveTo(-r * 0.45, 0);
            g.lineTo(-r * 0.45, r * 0.45);
            g.bezierCurveTo(-r * 0.45, r, r * 0.45, r, r * 0.45, r * 0.45);
            g.lineTo(r * 0.45, 0);
            g.stroke();
            g.roundRect(-r * 0.72, -r * 0.82, r * 1.44, r, 2);
            g.fill();
            g.fillColor = col(C.yellow);
            g.circle(0, -r * 0.3, r * 0.16);
            g.fill();
        } else if (type === 'pause') {
            g.roundRect(-r * 0.65, -r * 0.86, r * 0.44, r * 1.72, 2);
            g.roundRect(r * 0.21, -r * 0.86, r * 0.44, r * 1.72, 2);
            g.fill();
        } else if (type === 'play') {
            g.moveTo(-r * 0.56, r * 0.92);
            g.lineTo(r * 0.94, 0);
            g.lineTo(-r * 0.56, -r * 0.92);
            g.close();
            g.fill();
        } else if (type === 'back') {
            line(r * 0.68, 0, -r * 0.68, 0, 0, r * 0.68, -r * 0.68, 0, 0, -r * 0.68);
        } else if (type === 'arrowRight') {
            line(-r * 0.68, 0, r * 0.68, 0, 0, r * 0.68, r * 0.68, 0, 0, -r * 0.68);
        } else if (type === 'chevronLeft') {
            line(r * 0.36, r * 0.72, -r * 0.44, 0, r * 0.36, -r * 0.72);
        } else if (type === 'chevronRight') {
            line(-r * 0.36, r * 0.72, r * 0.44, 0, -r * 0.36, -r * 0.72);
        } else if (type === 'triangleUp') {
            g.moveTo(0, r * 0.8);
            g.lineTo(r * 0.85, -r * 0.6);
            g.lineTo(-r * 0.85, -r * 0.6);
            g.close();
            g.fill();
        } else if (type === 'home') {
            g.moveTo(-r, 0.05 * r);
            g.lineTo(0, r * 0.96);
            g.lineTo(r, 0.05 * r);
            g.lineTo(r * 0.7, 0.05 * r);
            g.lineTo(r * 0.7, -r * 0.92);
            g.lineTo(-r * 0.7, -r * 0.92);
            g.lineTo(-r * 0.7, 0.05 * r);
            g.close();
            g.fill();
        } else if (type === 'shield') {
            g.moveTo(0, r);
            g.lineTo(r * 0.85, r * 0.55);
            g.lineTo(r * 0.65, -r * 0.5);
            g.lineTo(0, -r);
            g.lineTo(-r * 0.65, -r * 0.5);
            g.lineTo(-r * 0.85, r * 0.55);
            g.close();
            g.fill();
        } else if (type === 'bolt' || type === 'speed') {
            g.moveTo(r * 0.2, r);
            g.lineTo(-r, -r * 0.2);
            g.lineTo(-r * 0.1, -r * 0.2);
            g.lineTo(-r * 0.4, -r);
            g.lineTo(r, r * 0.2);
            g.lineTo(r * 0.1, r * 0.2);
            g.close();
            g.fill();
        } else if (type === 'flame') {
            g.moveTo(0, r);
            g.bezierCurveTo(r * 0.24, 0.1 * r, r, 0, r * 0.72, -r * 0.52);
            g.bezierCurveTo(0, -r * 1.48, -r, -r * 0.58, -r * 0.68, r * 0.22);
            g.lineTo(-r * 0.2, -r * 0.18);
            g.close();
            g.fill();
        } else if (type === 'fruit') {
            g.ellipse(0, -r * 0.18, r * 0.68, r * 0.78);
            g.fill();
            g.fillColor = col(C.lime);
            g.ellipse(r * 0.34, r * 0.74, r * 0.34, r * 0.18);
            g.fill();
        } else if (type === 'map') {
            line(-r, -r * 0.8, -r, r * 0.7, -r * 0.32, r * 0.92, r * 0.32, r * 0.62, r, r * 0.88, r, -r * 0.66, r * 0.32, -r * 0.92, -r * 0.32, -r * 0.62, -r, -r * 0.8);
            line(-r * 0.32, r * 0.92, -r * 0.32, -r * 0.62);
            line(r * 0.32, r * 0.62, r * 0.32, -r * 0.92);
        } else if (type === 'face') {
            g.circle(0, 0, r * 0.92);
            g.stroke();
            g.circle(-r * 0.3, r * 0.22, r * 0.11);
            g.circle(r * 0.3, r * 0.22, r * 0.11);
            g.fill();
            line(-r * 0.32, -r * 0.22, 0, -r * 0.42, r * 0.32, -r * 0.22);
        } else if (type === 'settings') {
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                line(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96);
            }
            g.circle(0, 0, r * 0.52);
            g.stroke();
        } else if (type === 'edit') {
            line(-r * 0.66, -r * 0.66, r * 0.58, r * 0.58);
            line(-r * 0.66, -r * 0.66, -r * 0.88, -r * 0.88, -r * 0.36, -r * 0.76);
        } else if (type === 'expand') {
            line(-r * 0.86, r * 0.28, -r * 0.86, r * 0.86, -r * 0.28, r * 0.86);
            line(r * 0.86, -r * 0.28, r * 0.86, -r * 0.86, r * 0.28, -r * 0.86);
            line(-r * 0.86, r * 0.86, r * 0.86, -r * 0.86);
        } else if (type === 'globe') {
            g.circle(0, 0, r * 0.88);
            g.stroke();
            line(-r * 0.84, 0, r * 0.84, 0);
            line(0, -r * 0.84, 0, r * 0.84);
        } else {
            g.circle(0, 0, r * 0.7);
            g.stroke();
            line(-r * 0.4, 0, r * 0.4, 0);
        }
        return n;
    }
}
