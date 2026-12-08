import { ArenaShapeId } from '../config/ArenaShapes';
import { RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { GameModeId, getProgressKey } from '../config/GameModes';

export type ControlStyle = 'floating' | 'fixed';
export type GraphicsQuality = 'high' | 'balanced' | 'lite';

export interface PlayerSettings {
    sfx: boolean;
    bgm: boolean;
    controlStyle: ControlStyle;
    haptics: boolean;
    quality: GraphicsQuality;
}

export interface PlayerStats {
    gamesPlayed: number;
    totalKills: number;
    orbsUsed: number;
    maxPercent: number;
    victories: number;
    modesPlayed: string[];
}

export interface FruitUnlockRule {
    readonly fruitId: string;
    readonly coinPrice: number;
    readonly questLabel: string;
    readonly target: number;
    readonly metric: 'starter' | 'gamesPlayed' | 'totalKills' | 'orbsUsed' | 'maxPercent' | 'modesPlayed';
}

export interface UnlockedFruitNotice {
    readonly fruitId: string;
    readonly questLabel: string;
}

export interface MatchRewardSummary {
    readonly coinsEarned: number;
    readonly gemsEarned: number;
    readonly newlyUnlocked: UnlockedFruitNotice[];
    readonly isNewBest: boolean;
    readonly bestPercentForMode: number;
}

export interface PersistedProfile {
    version: number;
    coins: number;
    gems: number;
    selectedFruitId: string;
    selectedModeId: GameModeId;
    selectedIslandId: ArenaShapeId;
    unlockedFruitIds: string[];
    bestPercentByKey: Record<string, number>;
    stats: PlayerStats;
    settings: PlayerSettings;
}

export const START_BIGGER_COIN_COST = 50;

export const FRUIT_UNLOCK_RULES: readonly FruitUnlockRule[] = [
    { fruitId: 'strawberry', coinPrice: 0, questLabel: 'Starter Hero', target: 0, metric: 'starter' },
    { fruitId: 'orange', coinPrice: 0, questLabel: 'Starter Hero', target: 0, metric: 'starter' },
    { fruitId: 'apple', coinPrice: 0, questLabel: 'Starter Hero', target: 0, metric: 'starter' },
    { fruitId: 'lemon', coinPrice: 120, questLabel: 'Play 2 games', target: 2, metric: 'gamesPlayed' },
    { fruitId: 'watermelon', coinPrice: 180, questLabel: 'Reach 10% territory', target: 10, metric: 'maxPercent' },
    { fruitId: 'grape', coinPrice: 220, questLabel: 'Slice 3 opponents', target: 3, metric: 'totalKills' },
    { fruitId: 'peach', coinPrice: 260, questLabel: 'Use 3 power orbs', target: 3, metric: 'orbsUsed' },
    { fruitId: 'pear', coinPrice: 320, questLabel: 'Try 2 game modes', target: 2, metric: 'modesPlayed' },
    { fruitId: 'blueberry', coinPrice: 420, questLabel: 'Slice 8 opponents', target: 8, metric: 'totalKills' },
    { fruitId: 'pineapple', coinPrice: 550, questLabel: 'Reach 25% territory', target: 25, metric: 'maxPercent' },
];

const STORAGE_KEY = 'fruitopia_profile_v2';
const LEGACY_BEST_KEY = 'fruit_io_best_percent_v1';

export interface StorageBackend {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageBackend | null {
    try {
        if (typeof localStorage !== 'undefined') {
            return localStorage;
        }
    } catch {
        // Headless or restricted privacy mode
    }
    return null;
}

export function getQualityTextureRes(quality: GraphicsQuality): number {
    if (quality === 'lite') return 512;
    if (quality === 'balanced') return 768;
    return 1024;
}

/**
 * Persistent player profile for Fruitopia 2.0:
 * Manages Coins, Gems, Mode/Island records, Skin unlock quests, and Settings.
 * Pure TypeScript so it runs identically in Cocos Creator, Web, Android, and Node unit tests.
 */
export class PlayerProgressStore {
    private readonly _storage: StorageBackend | null;
    private _profile: PersistedProfile;

    constructor(storage?: StorageBackend | null) {
        this._storage = storage !== undefined ? storage : getDefaultStorage();
        this._profile = this._load();
    }

    public get profile(): Readonly<PersistedProfile> {
        return this._profile;
    }

    public get coins(): number {
        return this._profile.coins;
    }

    public get gems(): number {
        return this._profile.gems;
    }

    public get settings(): Readonly<PlayerSettings> {
        return this._profile.settings;
    }

    public get stats(): Readonly<PlayerStats> {
        return this._profile.stats;
    }

    public get selectedFruitId(): string {
        return this._profile.selectedFruitId;
    }

    public get selectedModeId(): GameModeId {
        return this._profile.selectedModeId;
    }

    public get selectedIslandId(): ArenaShapeId {
        return this._profile.selectedIslandId;
    }

    public setSelection(fruitId?: string, modeId?: GameModeId, islandId?: ArenaShapeId): void {
        if (fruitId !== undefined && (fruitId === RANDOM_FRUIT_ID || this.isFruitUnlocked(fruitId))) {
            this._profile.selectedFruitId = fruitId;
        }
        if (modeId !== undefined) {
            this._profile.selectedModeId = modeId;
        }
        if (islandId !== undefined) {
            this._profile.selectedIslandId = islandId;
        }
        this._save();
    }

    public updateSettings(patch: Partial<PlayerSettings>): void {
        this._profile.settings = { ...this._profile.settings, ...patch };
        this._save();
    }

    public getBestPercent(modeId: GameModeId, islandId: ArenaShapeId): number {
        const key = getProgressKey(modeId, islandId);
        return this._profile.bestPercentByKey[key] ?? 0;
    }

    public getOverallBestPercent(): number {
        let best = this._profile.stats.maxPercent;
        const vals = Object.values(this._profile.bestPercentByKey);
        for (let i = 0; i < vals.length; i++) {
            if (vals[i] > best) best = vals[i];
        }
        return best;
    }

    public getUnlockRule(fruitId: string): FruitUnlockRule | null {
        for (let i = 0; i < FRUIT_UNLOCK_RULES.length; i++) {
            if (FRUIT_UNLOCK_RULES[i].fruitId === fruitId) {
                return FRUIT_UNLOCK_RULES[i];
            }
        }
        return null;
    }

    public isFruitUnlocked(fruitId: string): boolean {
        if (!fruitId || fruitId === RANDOM_FRUIT_ID) return true;
        // Any brand-new dynamically added GLB without a lock rule is unlocked immediately
        const rule = this.getUnlockRule(fruitId);
        if (!rule || rule.metric === 'starter') return true;
        return this._profile.unlockedFruitIds.includes(fruitId);
    }

    public getUnlockedFruitIds(availableIds: readonly string[]): string[] {
        const out: string[] = [];
        for (let i = 0; i < availableIds.length; i++) {
            if (this.isFruitUnlocked(availableIds[i])) {
                out.push(availableIds[i]);
            }
        }
        return out.length > 0 ? out : availableIds.slice(0, 1);
    }

    public getQuestProgress(rule: FruitUnlockRule): { current: number; target: number } {
        const st = this._profile.stats;
        let current = 0;
        if (rule.metric === 'gamesPlayed') current = st.gamesPlayed;
        else if (rule.metric === 'totalKills') current = st.totalKills;
        else if (rule.metric === 'orbsUsed') current = st.orbsUsed;
        else if (rule.metric === 'maxPercent') current = Math.floor(st.maxPercent);
        else if (rule.metric === 'modesPlayed') current = st.modesPlayed.length;
        else current = rule.target;
        return {
            current: Math.min(rule.target, current),
            target: rule.target,
        };
    }

    public unlockFruitWithCoins(fruitId: string): boolean {
        if (this.isFruitUnlocked(fruitId)) return true;
        const rule = this.getUnlockRule(fruitId);
        if (!rule) return true;
        if (this._profile.coins < rule.coinPrice) return false;
        this._profile.coins -= rule.coinPrice;
        this._profile.unlockedFruitIds.push(fruitId);
        this._profile.selectedFruitId = fruitId;
        this._save();
        return true;
    }

    public spendCoins(amount: number): boolean {
        if (amount <= 0) return true;
        if (this._profile.coins < amount) return false;
        this._profile.coins -= amount;
        this._save();
        return true;
    }

    public addCurrency(coins: number, gems: number = 0): void {
        if (coins > 0) this._profile.coins += Math.round(coins);
        if (gems > 0) this._profile.gems += Math.round(gems);
        this._save();
    }

    public recordMatchResult(input: {
        modeId: GameModeId;
        islandId: ArenaShapeId;
        peakPercent: number;
        kills: number;
        orbsUsed: number;
        isVictory: boolean;
        bonusCoins?: number;
        bonusGems?: number;
    }): MatchRewardSummary {
        const st = this._profile.stats;
        st.gamesPlayed += 1;
        st.totalKills += Math.max(0, input.kills);
        st.orbsUsed += Math.max(0, input.orbsUsed);
        if (input.peakPercent > st.maxPercent) {
            st.maxPercent = Number(input.peakPercent.toFixed(1));
        }
        if (input.isVictory) {
            st.victories += 1;
        }
        if (!st.modesPlayed.includes(input.modeId)) {
            st.modesPlayed.push(input.modeId);
        }

        const key = getProgressKey(input.modeId, input.islandId);
        const prevBest = this._profile.bestPercentByKey[key] ?? 0;
        const isNewBest = input.peakPercent > prevBest;
        if (isNewBest) {
            this._profile.bestPercentByKey[key] = Number(input.peakPercent.toFixed(1));
        }

        const coinsEarned =
            15 +
            Math.round(input.peakPercent * 2.5) +
            input.kills * 12 +
            (input.isVictory ? 120 : 0) +
            Math.max(0, input.bonusCoins ?? 0);
        const gemsEarned = (input.isVictory ? 5 : 0) + Math.max(0, input.bonusGems ?? 0);

        this._profile.coins += coinsEarned;
        this._profile.gems += gemsEarned;

        // Evaluate all locked fruit unlock quests
        const newlyUnlocked: UnlockedFruitNotice[] = [];
        for (let i = 0; i < FRUIT_UNLOCK_RULES.length; i++) {
            const rule = FRUIT_UNLOCK_RULES[i];
            if (rule.metric === 'starter' || this._profile.unlockedFruitIds.includes(rule.fruitId)) {
                continue;
            }
            const prog = this.getQuestProgress(rule);
            if (prog.current >= prog.target) {
                this._profile.unlockedFruitIds.push(rule.fruitId);
                newlyUnlocked.push({
                    fruitId: rule.fruitId,
                    questLabel: rule.questLabel,
                });
            }
        }

        this._save();
        return {
            coinsEarned,
            gemsEarned,
            newlyUnlocked,
            isNewBest,
            bestPercentForMode: this._profile.bestPercentByKey[key] ?? input.peakPercent,
        };
    }

    public resetProgress(): void {
        const keepSettings = { ...this._profile.settings };
        this._profile = this._createDefaultProfile();
        this._profile.settings = keepSettings;
        this._save();
    }

    private _createDefaultProfile(): PersistedProfile {
        let legacyBest = 0;
        try {
            const raw = this._storage?.getItem(LEGACY_BEST_KEY);
            const parsed = raw ? parseFloat(raw) : 0;
            if (Number.isFinite(parsed) && parsed > 0) legacyBest = parsed;
        } catch {
            // ignore
        }

        return {
            version: 2,
            coins: 100,
            gems: 5,
            selectedFruitId: RANDOM_FRUIT_ID,
            selectedModeId: 'classic',
            selectedIslandId: 'starfruit',
            unlockedFruitIds: ['strawberry', 'orange', 'apple'],
            bestPercentByKey: legacyBest > 0 ? { classic: legacyBest } : {},
            stats: {
                gamesPlayed: 0,
                totalKills: 0,
                orbsUsed: 0,
                maxPercent: legacyBest,
                victories: 0,
                modesPlayed: [],
            },
            settings: {
                sfx: true,
                bgm: false,
                controlStyle: 'floating',
                haptics: true,
                quality: 'high',
            },
        };
    }

    private _load(): PersistedProfile {
        const fallback = this._createDefaultProfile();
        try {
            const raw = this._storage?.getItem(STORAGE_KEY);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw) as Partial<PersistedProfile>;
            return {
                ...fallback,
                ...parsed,
                unlockedFruitIds: Array.isArray(parsed.unlockedFruitIds)
                    ? Array.from(new Set(['strawberry', 'orange', 'apple', ...parsed.unlockedFruitIds]))
                    : fallback.unlockedFruitIds,
                bestPercentByKey: { ...fallback.bestPercentByKey, ...(parsed.bestPercentByKey ?? {}) },
                stats: {
                    ...fallback.stats,
                    ...(parsed.stats ?? {}),
                    modesPlayed: Array.isArray(parsed.stats?.modesPlayed) ? parsed.stats.modesPlayed : [],
                },
                settings: {
                    ...fallback.settings,
                    ...(parsed.settings ?? {}),
                },
            };
        } catch {
            return fallback;
        }
    }

    private _save(): void {
        try {
            this._storage?.setItem(STORAGE_KEY, JSON.stringify(this._profile));
        } catch {
            // Ignore quota / restricted storage failures
        }
    }
}
