import { UITransform, sys, view } from 'cc';

export interface HudLayoutMetrics {
    topMargin: number;
    bottomMargin: number;
    leftMargin: number;
    rightMargin: number;
    pauseLeft: number;
    pauseTop: number;
    killLeft: number;
    killTop: number;
    killRight: number;
    killAnchorRight: boolean;
    progressW: number;
    progressTop: number;
    leaderboardW: number;
    leaderboardTop: number;
    leaderboardRight: number;
    statusPillTop: number;
    statusPillLeft: number;
    statusPillCentered: boolean;
    toastTop: number;
    minimapSize: number;
    minimapLeft: number;
    minimapBottom: number;
    orbSize: number;
    orbRight: number;
    orbBottom: number;
    fixedJoystickY: number;
    hintBottom: number;
    hintW: number;
}

export interface ResponsiveMetrics {
    width: number;
    height: number;
    aspect: number;
    isPortrait: boolean;
    isCompact: boolean;
    safeTop: number;
    safeBottom: number;
    safeLeft: number;
    safeRight: number;
    hud: HudLayoutMetrics;
}

/**
 * Shared responsive layout calculator for Fruitopia 2.0.
 * Single source of truth across HUD, Home Hub, Splash, Modals, and InputController.
 */
export class ResponsiveLayout {
    public static getMetrics(canvasTransform?: UITransform | null): ResponsiveMetrics {
        const vis = view.getVisibleSize();
        const width = Math.max(320, vis?.width || canvasTransform?.width || 440);
        const height = Math.max(320, vis?.height || canvasTransform?.height || 920);
        const aspect = width / height;
        const isPortrait = width <= height;
        const isCompact = isPortrait ? height < 760 || width < 390 : height < 560 || width < 760;

        let safeTop = 0;
        let safeBottom = 0;
        let safeLeft = 0;
        let safeRight = 0;

        try {
            const safeRect = sys.getSafeAreaRect();
            if (safeRect && safeRect.width > 0 && safeRect.height > 0) {
                safeLeft = Math.max(0, Math.min(48, safeRect.x));
                safeBottom = Math.max(0, Math.min(44, safeRect.y));
                safeRight = Math.max(0, Math.min(48, width - (safeRect.x + safeRect.width)));
                safeTop = Math.max(0, Math.min(54, height - (safeRect.y + safeRect.height)));
            }
        } catch {
            // Safe fallback on environments without safe area rect
        }

        const topMargin = safeTop + (isPortrait ? 12 : 12);
        const bottomMargin = safeBottom + (isPortrait ? 16 : 16);
        const leftMargin = safeLeft + (isPortrait ? 12 : 16);
        const rightMargin = safeRight + (isPortrait ? 12 : 16);

        let hud: HudLayoutMetrics;
        if (isPortrait) {
            // Portrait: Row 1 = Pause (left) + ProgressBar (center) + KillPill (right)
            // Row 2 = StatusPill (left) + Leaderboard (right); Toast sits safely below both.
            const progressW = Math.max(180, Math.min(248, width - leftMargin - rightMargin - 134));
            const fixedBottomOffset = bottomMargin + 192;
            hud = {
                topMargin,
                bottomMargin,
                leftMargin,
                rightMargin,
                pauseLeft: leftMargin,
                pauseTop: topMargin,
                killLeft: leftMargin + 52,
                killTop: topMargin + 5,
                killRight: rightMargin,
                killAnchorRight: true,
                progressW,
                progressTop: topMargin + 7,
                leaderboardW: Math.min(156, Math.round(width * 0.36)),
                leaderboardTop: topMargin + 56,
                leaderboardRight: rightMargin,
                statusPillTop: topMargin + 60,
                statusPillLeft: leftMargin,
                statusPillCentered: false,
                toastTop: topMargin + 188,
                minimapSize: isCompact ? 88 : 96,
                minimapLeft: leftMargin,
                minimapBottom: bottomMargin,
                orbSize: 66,
                orbRight: rightMargin + 2,
                orbBottom: bottomMargin + 10,
                fixedJoystickY: -height * 0.5 + fixedBottomOffset,
                hintBottom: bottomMargin + 178,
                hintW: Math.min(316, width - 36),
            };
        } else {
            // Landscape: wide horizontal space allows clean 3-column top layout
            const progressW = Math.min(256, Math.max(196, width * 0.25));
            const fixedBottomOffset = bottomMargin + 176;
            hud = {
                topMargin,
                bottomMargin,
                leftMargin,
                rightMargin,
                pauseLeft: leftMargin,
                pauseTop: topMargin,
                killLeft: leftMargin + 54,
                killTop: topMargin + 4,
                killRight: rightMargin,
                killAnchorRight: false,
                progressW,
                progressTop: topMargin + 6,
                leaderboardW: 168,
                leaderboardTop: topMargin,
                leaderboardRight: rightMargin,
                statusPillTop: topMargin + 54,
                statusPillLeft: 0,
                statusPillCentered: true,
                toastTop: topMargin + 96,
                minimapSize: isCompact ? 92 : 104,
                minimapLeft: leftMargin,
                minimapBottom: bottomMargin,
                orbSize: 70,
                orbRight: rightMargin + 6,
                orbBottom: bottomMargin + 8,
                fixedJoystickY: -height * 0.5 + fixedBottomOffset,
                hintBottom: bottomMargin + 18,
                hintW: Math.min(360, width - 280),
            };
        }

        return {
            width,
            height,
            aspect,
            isPortrait,
            isCompact,
            safeTop,
            safeBottom,
            safeLeft,
            safeRight,
            hud,
        };
    }

    /**
     * Computes uniform scale for a centered modal card so it always fits within safe screen bounds.
     */
    public static getModalScale(
        metrics: ResponsiveMetrics,
        cardWidth: number,
        cardHeight: number,
        padX: number = 22,
        padY: number = 32
    ): number {
        const availW = Math.max(240, metrics.width - metrics.safeLeft - metrics.safeRight - padX * 2);
        const availH = Math.max(280, metrics.height - metrics.safeTop - metrics.safeBottom - padY * 2);
        const sx = availW / Math.max(1, cardWidth);
        const sy = availH / Math.max(1, cardHeight);
        return Math.max(0.58, Math.min(1.0, Math.min(sx, sy)));
    }
}
