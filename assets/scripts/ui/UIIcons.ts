import { Color, Graphics } from 'cc';
import { OrbType } from '../core/GameSimulation';

/**
 * Resolution-independent procedural vector icons drawn with Cocos Graphics.
 * Replaces raw ASCII glyphs (`C`, `G`, `X`, `K`, `>`, `V`) with crisp Fruitopia iconography.
 */
export class UIIcons {
    public static drawCoin(g: Graphics, cx: number, cy: number, r: number): void {
        // Outer golden rim
        g.fillColor = new Color(228, 150, 8, 255);
        g.circle(cx, cy, r);
        g.fill();

        // Bright gold body
        g.fillColor = new Color(255, 212, 42, 255);
        g.circle(cx, cy, r * 0.82);
        g.fill();

        // Inner embossed ring
        g.strokeColor = new Color(214, 134, 8, 220);
        g.lineWidth = Math.max(1.2, r * 0.14);
        g.circle(cx, cy, r * 0.58);
        g.stroke();

        // Crisp shine specular
        g.fillColor = new Color(255, 250, 198, 230);
        g.circle(cx - r * 0.28, cy + r * 0.28, r * 0.18);
        g.fill();
    }

    public static drawGem(g: Graphics, cx: number, cy: number, r: number): void {
        // Faceted cyan diamond
        g.fillColor = new Color(24, 178, 244, 255);
        g.moveTo(cx - r * 0.55, cy + r * 0.72);
        g.lineTo(cx + r * 0.55, cy + r * 0.72);
        g.lineTo(cx + r * 0.96, cy + r * 0.14);
        g.lineTo(cx, cy - r * 0.95);
        g.lineTo(cx - r * 0.96, cy + r * 0.14);
        g.close();
        g.fill();

        // Bright top table facet
        g.fillColor = new Color(164, 238, 255, 235);
        g.moveTo(cx - r * 0.48, cy + r * 0.66);
        g.lineTo(cx + r * 0.48, cy + r * 0.66);
        g.lineTo(cx + r * 0.34, cy + r * 0.16);
        g.lineTo(cx - r * 0.34, cy + r * 0.16);
        g.close();
        g.fill();

        // Subtle dark outline
        g.strokeColor = new Color(12, 96, 168, 230);
        g.lineWidth = Math.max(1.2, r * 0.12);
        g.moveTo(cx - r * 0.55, cy + r * 0.72);
        g.lineTo(cx + r * 0.55, cy + r * 0.72);
        g.lineTo(cx + r * 0.96, cy + r * 0.14);
        g.lineTo(cx, cy - r * 0.95);
        g.lineTo(cx - r * 0.96, cy + r * 0.14);
        g.close();
        g.stroke();
    }

    public static drawSpeaker(g: Graphics, cx: number, cy: number, r: number, muted: boolean): void {
        g.fillColor = new Color(255, 255, 255, 255);
        // Speaker body + flared cone
        g.moveTo(cx - r * 0.78, cy - r * 0.32);
        g.lineTo(cx - r * 0.36, cy - r * 0.32);
        g.lineTo(cx + r * 0.18, cy - r * 0.78);
        g.lineTo(cx + r * 0.18, cy + r * 0.78);
        g.lineTo(cx - r * 0.36, cy + r * 0.32);
        g.lineTo(cx - r * 0.78, cy + r * 0.32);
        g.close();
        g.fill();

        if (!muted) {
            g.strokeColor = new Color(255, 255, 255, 240);
            g.lineWidth = Math.max(1.8, r * 0.18);
            g.lineCap = Graphics.LineCap.ROUND;
            // Draw crisp right-facing sound waves using polyline points (avoids arc winding variance)
            for (const waveR of [r * 0.44, r * 0.78]) {
                const steps = 8;
                for (let s = 0; s <= steps; s++) {
                    const ang = -0.78 + (1.56 * s) / steps;
                    const px = cx + r * 0.14 + Math.cos(ang) * waveR;
                    const py = cy + Math.sin(ang) * waveR;
                    if (s === 0) g.moveTo(px, py);
                    else g.lineTo(px, py);
                }
                g.stroke();
            }
        } else {
            g.strokeColor = new Color(255, 114, 118, 255);
            g.lineWidth = Math.max(2.4, r * 0.24);
            g.lineCap = Graphics.LineCap.ROUND;
            g.moveTo(cx - r * 0.75, cy + r * 0.75);
            g.lineTo(cx + r * 0.82, cy - r * 0.75);
            g.stroke();
        }
    }

    public static drawPause(g: Graphics, cx: number, cy: number, r: number): void {
        const barW = r * 0.42;
        const barH = r * 1.28;
        const gap = r * 0.36;
        g.fillColor = new Color(255, 255, 255, 255);
        g.roundRect(cx - gap - barW * 0.5, cy - barH * 0.5, barW, barH, Math.min(2.5, barW * 0.35));
        g.roundRect(cx + gap - barW * 0.5, cy - barH * 0.5, barW, barH, Math.min(2.5, barW * 0.35));
        g.fill();
    }

    public static drawCloseX(g: Graphics, cx: number, cy: number, r: number, color?: Color): void {
        const s = r * 0.62;
        g.strokeColor = color ?? new Color(255, 255, 255, 255);
        g.lineWidth = Math.max(2.6, r * 0.28);
        g.lineCap = Graphics.LineCap.ROUND;
        g.moveTo(cx - s, cy - s);
        g.lineTo(cx + s, cy + s);
        g.moveTo(cx + s, cy - s);
        g.lineTo(cx - s, cy + s);
        g.stroke();
    }

    public static drawCrown(g: Graphics, cx: number, cy: number, r: number, fillColor?: Color): void {
        g.fillColor = fillColor ?? new Color(255, 214, 40, 255);
        g.moveTo(cx - r * 0.86, cy - r * 0.52);
        g.lineTo(cx - r * 0.96, cy + r * 0.42);
        g.lineTo(cx - r * 0.38, cy + r * 0.02);
        g.lineTo(cx, cy + r * 0.72);
        g.lineTo(cx + r * 0.38, cy + r * 0.02);
        g.lineTo(cx + r * 0.96, cy + r * 0.42);
        g.lineTo(cx + r * 0.86, cy - r * 0.52);
        g.close();
        g.fill();

        g.strokeColor = new Color(148, 86, 6, 235);
        g.lineWidth = Math.max(1.2, r * 0.14);
        g.stroke();

        // Crown base jewel bar
        g.fillColor = new Color(255, 96, 86, 255);
        g.circle(cx, cy - r * 0.22, r * 0.16);
        g.fill();
    }

    public static drawStar(g: Graphics, cx: number, cy: number, r: number, fillColor?: Color): void {
        g.fillColor = fillColor ?? new Color(255, 218, 48, 255);
        const inner = r * 0.46;
        for (let i = 0; i < 10; i++) {
            const rad = i % 2 === 0 ? r : inner;
            const ang = Math.PI * 0.5 + (i * Math.PI) / 5;
            const px = cx + Math.cos(ang) * rad;
            const py = cy + Math.sin(ang) * rad;
            if (i === 0) g.moveTo(px, py);
            else g.lineTo(px, py);
        }
        g.close();
        g.fill();
    }

    public static drawChest(g: Graphics, cx: number, cy: number, r: number): void {
        const w = r * 1.65;
        const h = r * 1.25;
        g.fillColor = new Color(188, 108, 34, 255);
        g.roundRect(cx - w * 0.5, cy - h * 0.5, w, h, Math.min(3, r * 0.22));
        g.fill();

        // Gold strap & clasp
        g.fillColor = new Color(255, 214, 52, 255);
        g.rect(cx - w * 0.5, cy - h * 0.04, w, h * 0.2);
        g.fill();
        g.fillColor = new Color(255, 236, 132, 255);
        g.roundRect(cx - r * 0.22, cy - r * 0.24, r * 0.44, r * 0.42, 1.5);
        g.fill();
    }

    public static drawSlashKill(g: Graphics, cx: number, cy: number, r: number): void {
        // Crossed twin swords/slash emblem
        g.strokeColor = new Color(255, 236, 128, 255);
        g.lineWidth = Math.max(2.0, r * 0.24);
        g.lineCap = Graphics.LineCap.ROUND;
        g.moveTo(cx - r * 0.72, cy - r * 0.72);
        g.lineTo(cx + r * 0.72, cy + r * 0.72);
        g.moveTo(cx + r * 0.72, cy - r * 0.72);
        g.lineTo(cx - r * 0.72, cy + r * 0.72);
        g.stroke();

        // Center spark
        g.fillColor = new Color(255, 255, 255, 255);
        g.circle(cx, cy, r * 0.22);
        g.fill();
    }

    public static drawCheck(g: Graphics, cx: number, cy: number, r: number, color?: Color): void {
        g.strokeColor = color ?? new Color(255, 255, 255, 255);
        g.lineWidth = Math.max(2.4, r * 0.28);
        g.lineCap = Graphics.LineCap.ROUND;
        g.lineJoin = Graphics.LineJoin.ROUND;
        g.moveTo(cx - r * 0.65, cy + r * 0.02);
        g.lineTo(cx - r * 0.14, cy - r * 0.52);
        g.lineTo(cx + r * 0.72, cy + r * 0.56);
        g.stroke();
    }

    public static drawLock(g: Graphics, cx: number, cy: number, r: number, color?: Color): void {
        const c = color ?? new Color(236, 244, 255, 255);
        // Shackle
        g.strokeColor = c;
        g.lineWidth = Math.max(2.0, r * 0.22);
        g.arc(cx, cy + r * 0.16, r * 0.44, 0, Math.PI, false);
        g.stroke();

        // Body
        g.fillColor = c;
        g.roundRect(cx - r * 0.66, cy - r * 0.76, r * 1.32, r * 0.96, Math.min(3, r * 0.22));
        g.fill();

        // Keyhole
        g.fillColor = new Color(26, 40, 74, 255);
        g.circle(cx, cy - r * 0.28, r * 0.18);
        g.fill();
    }

    public static drawOrbSymbol(g: Graphics, cx: number, cy: number, r: number, type: OrbType): void {
        if (type === 'speed') {
            // Lightning bolt
            g.fillColor = new Color(255, 255, 255, 255);
            g.moveTo(cx + r * 0.18, cy + r * 0.92);
            g.lineTo(cx - r * 0.62, cy - r * 0.04);
            g.lineTo(cx - r * 0.04, cy - r * 0.04);
            g.lineTo(cx - r * 0.24, cy - r * 0.92);
            g.lineTo(cx + r * 0.62, cy + r * 0.08);
            g.lineTo(cx + r * 0.04, cy + r * 0.08);
            g.close();
            g.fill();
            return;
        }
        if (type === 'shield') {
            // Heraldic shield
            g.fillColor = new Color(255, 255, 255, 255);
            g.moveTo(cx, cy + r * 0.9);
            g.lineTo(cx + r * 0.78, cy + r * 0.56);
            g.lineTo(cx + r * 0.68, cy - r * 0.2);
            g.lineTo(cx, cy - r * 0.92);
            g.lineTo(cx - r * 0.68, cy - r * 0.2);
            g.lineTo(cx - r * 0.78, cy + r * 0.56);
            g.close();
            g.fill();

            g.fillColor = new Color(36, 178, 246, 255);
            g.moveTo(cx, cy + r * 0.62);
            g.lineTo(cx + r * 0.48, cy + r * 0.38);
            g.lineTo(cx + r * 0.42, cy - r * 0.14);
            g.lineTo(cx, cy - r * 0.62);
            g.close();
            g.fill();
            return;
        }
        if (type === 'freeze') {
            // 6-point snowflake
            g.strokeColor = new Color(255, 255, 255, 255);
            g.lineWidth = Math.max(2.2, r * 0.2);
            g.lineCap = Graphics.LineCap.ROUND;
            for (let i = 0; i < 3; i++) {
                const ang = (i * Math.PI) / 3;
                const dx = Math.cos(ang) * r * 0.86;
                const dy = Math.sin(ang) * r * 0.86;
                g.moveTo(cx - dx, cy - dy);
                g.lineTo(cx + dx, cy + dy);
            }
            g.stroke();
            g.fillColor = new Color(216, 242, 255, 255);
            g.circle(cx, cy, r * 0.24);
            g.fill();
            return;
        }
        UIIcons.drawCoin(g, cx, cy, r * 0.85);
    }

    /**
     * Draws a crisp cute stylized fruit emblem (body + leaf + highlight) for Hero cards.
     */
    public static drawFruitBadge(
        g: Graphics,
        cx: number,
        cy: number,
        r: number,
        bodyColor: Color,
        accentColor: Color,
        locked: boolean
    ): void {
        const body = locked
            ? new Color(
                  Math.round(bodyColor.r * 0.52 + 34),
                  Math.round(bodyColor.g * 0.52 + 40),
                  Math.round(bodyColor.b * 0.52 + 54),
                  255
              )
            : bodyColor;

        // Soft drop shadow
        g.fillColor = new Color(10, 20, 42, 70);
        g.circle(cx, cy - r * 0.16, r * 0.94);
        g.fill();

        // Fruit body
        g.fillColor = body;
        g.circle(cx, cy - r * 0.04, r * 0.9);
        g.fill();

        // Accent inner slice crescent
        g.fillColor = locked ? new Color(110, 126, 152, 140) : new Color(accentColor.r, accentColor.g, accentColor.b, 200);
        g.circle(cx + r * 0.14, cy - r * 0.14, r * 0.52);
        g.fill();

        // Crisp white ring border
        g.strokeColor = new Color(255, 255, 255, locked ? 110 : 230);
        g.lineWidth = 2.2;
        g.circle(cx, cy - r * 0.04, r * 0.9);
        g.stroke();

        // Top leaf sprig
        g.fillColor = locked ? new Color(84, 134, 96, 220) : new Color(68, 214, 88, 255);
        g.moveTo(cx, cy + r * 0.72);
        g.lineTo(cx + r * 0.56, cy + r * 1.12);
        g.lineTo(cx + r * 0.32, cy + r * 0.62);
        g.close();
        g.fill();

        // Specular gloss dot
        g.fillColor = new Color(255, 255, 255, locked ? 90 : 215);
        g.circle(cx - r * 0.34, cy + r * 0.24, r * 0.2);
        g.fill();
    }
}
