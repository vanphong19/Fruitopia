import { ArenaShapeId } from './ArenaShapes';
export type WorldId = 'strawberry' | 'orange' | 'watermelon' | 'grape';
export type UpgradeId = 'speed' | 'territory' | 'shield';
export type MissionId = 'territory' | 'kills' | 'matches';
export interface WorldDef { id: WorldId; name: string; shape: ArenaShapeId; color: string; prerequisite?: WorldId; target: number; price: number; }
export const WORLDS: readonly WorldDef[] = [
    { id: 'strawberry', name: 'Đảo Dâu Tây', shape: 'circle', color: '#FF3B5C', target: 0, price: 0 },
    { id: 'orange', name: 'Thung Lũng Cam', shape: 'starfruit', color: '#FF951C', prerequisite: 'strawberry', target: 25, price: 0 },
    { id: 'watermelon', name: 'Rừng Dưa Hấu', shape: 'crescent', color: '#7AD826', prerequisite: 'strawberry', target: 50, price: 500 },
    { id: 'grape', name: 'Vườn Nho Tím', shape: 'twin_lagoon', color: '#8B42F6', prerequisite: 'watermelon', target: 50, price: 0 },
];
export const UPGRADES: readonly { id: UpgradeId; name: string; icon: string; color: string }[] = [
    { id: 'speed', name: 'Tốc độ lướt', icon: 'speed', color: '#FFD92E' },
    { id: 'territory', name: 'Vùng đất khởi đầu', icon: 'expand', color: '#FF3B5C' },
    { id: 'shield', name: 'Khiên nước ép', icon: 'shield', color: '#5B21B6' },
];
export const UPGRADE_COSTS = [150, 200, 250, 300, 350] as const;
export const DAILY_REWARDS = [50, 75, 100, 150, 200, 250, 400] as const;
export const STREAK_MULTIPLIERS = [1, 1.1, 1.2, 1.3, 1.5, 1.75, 2] as const;
export const DAILY_MISSIONS: readonly { id: MissionId; label: string; target: number; points: number }[] = [
    { id: 'territory', label: 'Chiếm 30% bản đồ trong 1 trận', target: 30, points: 150 },
    { id: 'kills', label: 'Hạ gục 10 trái cây đối thủ', target: 10, points: 200 },
    { id: 'matches', label: 'Chơi 3 trận không bị loại sớm', target: 3, points: 150 },
];
export const START_BIGGER_POINT_COST = 150;
export const REVIVE_POINT_COST = 150;
export const CHEST_POINTS = 100;
export const MAX_TRAIN_CARS = 6;
export const TRAIN_SPEED_PER_CAR = 0.05;
export const IN_MATCH_STREAK_WINDOW_SEC = 7.5;
export const SKILL_GAUGE_MAX = 100;

export interface InMatchStreakTier {
    readonly tier: number;
    readonly minStreak: number;
    readonly multiplier: number;
    readonly label: string;
    readonly color: string;
}

export const IN_MATCH_STREAK_TIERS: readonly InMatchStreakTier[] = [
    { tier: 0, minStreak: 0, multiplier: 1.0, label: '', color: '#FFD92E' },
    { tier: 1, minStreak: 2, multiplier: 1.25, label: 'Chuỗi x1.25', color: '#FF951C' },
    { tier: 2, minStreak: 4, multiplier: 1.5, label: 'Chuỗi x1.5', color: '#FF6B2B' },
    { tier: 3, minStreak: 6, multiplier: 2.0, label: 'Chuỗi x2.0', color: '#FF3B5C' },
    { tier: 4, minStreak: 9, multiplier: 3.0, label: 'SIÊU CHUỖI x3.0', color: '#FFD92E' },
];

export function getInMatchStreakTier(streakCount: number): InMatchStreakTier {
    const s = Math.max(0, Math.floor(streakCount));
    for (let i = IN_MATCH_STREAK_TIERS.length - 1; i >= 0; i--) {
        if (s >= IN_MATCH_STREAK_TIERS[i].minStreak) return IN_MATCH_STREAK_TIERS[i];
    }
    return IN_MATCH_STREAK_TIERS[0];
}

export interface FruitSurgeStats {
    readonly speedDurationSec: number;
    readonly shieldDurationSec: number;
    readonly bonusPoints: number;
}

export function getSurgeStats(upgrades: Readonly<Record<UpgradeId, number>>): FruitSurgeStats {
    const speedLv = Math.max(0, Math.min(5, Math.floor(upgrades.speed || 0)));
    const territoryLv = Math.max(0, Math.min(5, Math.floor(upgrades.territory || 0)));
    const shieldLv = Math.max(0, Math.min(5, Math.floor(upgrades.shield || 0)));
    return {
        speedDurationSec: +(3.2 + speedLv * 0.4).toFixed(2),
        shieldDurationSec: +(2.5 + shieldLv * 0.5).toFixed(2),
        bonusPoints: 15 + territoryLv * 5,
    };
}

export function getUpgradeSummary(id: UpgradeId, level: number): string {
    const lv = Math.max(0, Math.min(5, Math.floor(level)));
    if (id === 'speed') {
        return lv > 0
            ? `Tăng +${lv * 4}% tốc độ vẽ đường & +${(lv * 0.4).toFixed(1)}s Bùng nổ.`
            : 'Tăng +4% tốc độ vẽ đường nước ép & kéo dài Bùng nổ mỗi cấp.';
    }
    if (id === 'territory') {
        return lv > 0
            ? `Lãnh thổ đầu ván lớn hơn +${lv * 10}% & +${15 + lv * 5} Điểm mỗi lần Bùng nổ.`
            : 'Mở rộng +10% lãnh thổ khởi đầu & tăng Điểm thưởng Bùng nổ.';
    }
    return lv > 0
        ? `Chống 1 va chạm trong ${lv + 2}s đầu ván & +${(lv * 0.5).toFixed(1)}s Khiên Bùng nổ.`
        : 'Mở khiên chặn 1 va chạm 3s đầu ván & kéo dài Khiên Bùng nổ.';
}

export function getWorld(id: string): WorldDef { return WORLDS.find(w => w.id === id) ?? WORLDS[0]; }
export function worldForShape(shape: ArenaShapeId): WorldDef { return WORLDS.find(w => w.shape === shape) ?? WORLDS[0]; }
/** Day ordinal of the device local calendar date, independent of DST. */
export function localDay(now: Date): number { return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000); }
export interface ScoreInput { peakPercent: number; startingPercent?: number; kills: number; isVictory: boolean; survivedSec?: number; abandoned?: boolean; bonusPoints?: number; comboPoints?: number; }
export function isQualifiedMatch(input: ScoreInput): boolean { return !input.abandoned && (input.isVictory || (input.survivedSec ?? 0) >= 30); }
export function matchBasePoints(input: ScoreInput): number {
    const gained = Math.max(0, Math.min(100, input.peakPercent) - Math.max(0, input.startingPercent ?? 0));
    return (isQualifiedMatch(input) ? 15 : 0) + Math.round(gained * 2.5) + Math.max(0, Math.floor(input.kills)) * 12
        + (input.isVictory ? 120 : 0) + Math.max(0, Math.floor(input.bonusPoints ?? 0));
}
