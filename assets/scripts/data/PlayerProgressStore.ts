import { ArenaShapeId } from '../config/ArenaShapes';
import { RANDOM_FRUIT_ID } from '../config/FruitCatalog';
import { GameModeId } from '../config/GameModes';
import { CHEST_POINTS, DAILY_MISSIONS, DAILY_REWARDS, MissionId, REVIVE_POINT_COST, ScoreInput,
    START_BIGGER_POINT_COST, STREAK_MULTIPLIERS, UPGRADE_COSTS, UpgradeId, WORLDS, WorldId,
    getWorld, isQualifiedMatch, localDay, matchBasePoints, worldForShape } from '../config/ProgressionConfig';

export type ControlStyle = 'floating' | 'fixed';
export type GraphicsQuality = 'high' | 'balanced' | 'lite';
export interface PlayerSettings { sfx: boolean; bgm: boolean; controlStyle: ControlStyle; haptics: boolean; quality: GraphicsQuality; }
export interface PlayerStats { gamesPlayed: number; totalKills: number; orbsUsed: number; maxPercent: number; victories: number; modesPlayed: string[]; chestsOpened: number; maxComboStreak: number; }
export interface FruitUnlockRule {
    readonly fruitId: string; readonly coinPrice: number; readonly questLabel: string; readonly target: number;
    readonly metric: 'starter' | 'gamesPlayed' | 'totalKills' | 'orbsUsed' | 'maxPercent' | 'modesPlayed' | 'chestsOpened' | 'bestStreak' | 'worldsCompleted';
}
export interface UnlockedFruitNotice { readonly fruitId: string; readonly questLabel: string; }
export interface MatchRewardSummary {
    readonly basePoints: number; readonly comboPoints: number; readonly streakBonus: number; readonly chestPoints: number; readonly pointsEarned: number;
    readonly multiplier: number; readonly streakDays: number; readonly chestsEarned: number; readonly maxComboStreak: number;
    readonly newlyUnlocked: UnlockedFruitNotice[]; readonly isNewBest: boolean; readonly previousBest: number;
    readonly bestPercentForMode: number; readonly coinsEarned: number; readonly gemsEarned: number;
}
export interface DailyProgress { day: number; territory: number; kills: number; matches: number; claimedMissions: MissionId[]; streakClaimed: boolean; }
export interface StreakState { days: number; best: number; lastPlayedDay: number; }
export interface MatchResultSnapshot extends ScoreInput {
    modeId: GameModeId; islandId: ArenaShapeId; worldId?: WorldId; orbsUsed: number;
    bonusCoins?: number; bonusGems?: number; chestsEarned?: number; rank?: number; trainRecruited?: number; trainPeak?: number;
    comboPoints?: number; maxComboStreak?: number;
}
export interface PersistedProfile {
    version: 3; points: number; playerName: string; selectedFruitId: string; selectedModeId: GameModeId;
    selectedIslandId: ArenaShapeId; selectedWorldId: WorldId; unlockedFruitIds: string[]; unlockedWorldIds: WorldId[];
    completedWorldIds: WorldId[]; bestPercentByKey: Record<string, number>; bestPercentByWorld: Record<string, number>;
    stats: PlayerStats; settings: PlayerSettings; upgrades: Record<UpgradeId, number>; streak: StreakState;
    daily: DailyProgress; settledMatches: { token: string; summary: MatchRewardSummary }[];
}
export const START_BIGGER_COIN_COST = START_BIGGER_POINT_COST;
export const REVIVE_GEM_COST = REVIVE_POINT_COST;
export const PROFILE_STORAGE_KEY = 'fruitopia_profile_v3';
const LEGACY_KEY = 'fruitopia_profile_v2', LEGACY_BEST_KEY = 'fruit_io_best_percent_v1';
const VALID_MODES = ['classic', 'small_map', 'fast_speed', 'teams', 'islands'];
const VALID_SHAPES = ['circle', 'starfruit', 'crescent', 'twin_lagoon'];
export const FRUIT_UNLOCK_RULES: readonly FruitUnlockRule[] = [
    { fruitId: 'strawberry', coinPrice: 0, questLabel: 'Trái cây khởi đầu', target: 0, metric: 'starter' },
    { fruitId: 'orange', coinPrice: 0, questLabel: 'Trái cây khởi đầu', target: 0, metric: 'starter' },
    { fruitId: 'watermelon', coinPrice: 0, questLabel: 'Chiếm 10% lãnh thổ', target: 10, metric: 'maxPercent' },
    { fruitId: 'grape', coinPrice: 0, questLabel: 'Hạ 3 đối thủ', target: 3, metric: 'totalKills' },
    { fruitId: 'pineapple', coinPrice: 0, questLabel: 'Chơi 3 trận đấu', target: 3, metric: 'gamesPlayed' },
    { fruitId: 'apple', coinPrice: 0, questLabel: 'Mở 2 rương thưởng', target: 2, metric: 'chestsOpened' },
    { fruitId: 'lemon', coinPrice: 0, questLabel: 'Giữ chuỗi 7 ngày', target: 7, metric: 'bestStreak' },
    { fruitId: 'blueberry', coinPrice: 0, questLabel: 'Chinh phục 1 đảo', target: 1, metric: 'worldsCompleted' },
    { fruitId: 'peach', coinPrice: 0, questLabel: 'Dùng 3 quả cầu kỹ năng', target: 3, metric: 'orbsUsed' },
    { fruitId: 'pear', coinPrice: 0, questLabel: 'Chơi 2 chế độ', target: 2, metric: 'modesPlayed' },
];
export interface StorageBackend { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem?(key: string): void; }
function getDefaultStorage(): StorageBackend | null { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } }
export function getQualityTextureRes(q: GraphicsQuality): number { return q === 'lite' ? 512 : q === 'balanced' ? 768 : 1024; }
const safeNumber = (v: unknown, fallback = 0, max = Number.MAX_SAFE_INTEGER): number => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : fallback;
const integer = (v: unknown, fallback = 0, max = Number.MAX_SAFE_INTEGER): number => Math.floor(safeNumber(v, fallback, max));

/** Pure offline progression. Commands save a single complete profile, including their replay guards. */
export class PlayerProgressStore {
    private _profile: PersistedProfile;
    private readonly _storage: StorageBackend | null;
    private readonly _pendingUnlocks: UnlockedFruitNotice[] = [];
    private _hasUnseenFruitUnlock = false;
    public constructor(storage?: StorageBackend | null, private readonly _clock: () => Date = () => new Date()) {
        this._storage = storage === undefined ? getDefaultStorage() : storage;
        this._profile = this._load(); this.refreshDay();
        this._evaluateWorldUnlocks();
        this._pendingUnlocks.push(...this._evaluateUnlocks());
        this._save();
    }
    public get profile(): Readonly<PersistedProfile> { return this._profile; }
    public get points(): number { return this._profile.points; }
    /** Legacy view adapters; all spending is now denominated in points. */
    public get coins(): number { return this.points; }
    public get gems(): number { return this.points; }
    public get settings(): Readonly<PlayerSettings> { return this._profile.settings; }
    public get stats(): Readonly<PlayerStats> { return this._profile.stats; }
    public get selectedFruitId(): string { return this._profile.selectedFruitId; }
    public get selectedModeId(): GameModeId { return this._profile.selectedModeId; }
    public get selectedIslandId(): ArenaShapeId { return this._profile.selectedIslandId; }
    public get selectedWorldId(): WorldId { return this._profile.selectedWorldId; }
    public get playerName(): string { return this._profile.playerName; }
    public get hasUnseenFruitUnlock(): boolean { return this._hasUnseenFruitUnlock; }
    public markFruitsSeen(): void { this._hasUnseenFruitUnlock = false; }
    public hasClaimableStreakOrMission(): boolean {
        const d = this.daily;
        if (this._profile.streak.lastPlayedDay === d.day && !d.streakClaimed) return true;
        return DAILY_MISSIONS.some(m => d[m.id] >= m.target && !d.claimedMissions.includes(m.id));
    }
    public canAffordAnyUpgrade(): boolean {
        for (const id of ['speed', 'territory', 'shield'] as const) {
            const lv = this._profile.upgrades[id];
            if (lv < 5 && this._profile.points >= UPGRADE_COSTS[lv]) return true;
        }
        return false;
    }
    public consumePendingUnlocks(): UnlockedFruitNotice[] { return this._pendingUnlocks.splice(0); }
    public get daily(): Readonly<DailyProgress> { this.refreshDay(); return this._profile.daily; }
    public get streakDays(): number { const s = this._profile.streak; return this._today() - s.lastPlayedDay > 1 ? 0 : s.days; }
    public get streakMultiplier(): number { return STREAK_MULTIPLIERS[Math.max(0, Math.min(6, this.streakDays - 1))]; }
    public get streakCycleDay(): number { return Math.max(0, this.streakDays - 1) % 7; }
    public renamePlayer(raw: string): boolean {
        const name = Array.from(raw.trim().replace(/[\u0000-\u001f\u007f]/g, '')).slice(0, 16).join('');
        if (!name) return false;
        this._profile.playerName = name; this._save(); return true;
    }
    public setSelection(fruitId?: string, modeId?: GameModeId, islandId?: ArenaShapeId): void {
        if (fruitId !== undefined && (fruitId === RANDOM_FRUIT_ID || this.isFruitUnlocked(fruitId))) this._profile.selectedFruitId = fruitId;
        if (modeId && VALID_MODES.includes(modeId)) this._profile.selectedModeId = modeId;
        if (islandId && VALID_SHAPES.includes(islandId)) {
            const world = worldForShape(islandId);
            if (this.isWorldUnlocked(world.id)) { this._profile.selectedIslandId = islandId; this._profile.selectedWorldId = world.id; }
        }
        this._save();
    }
    public selectWorld(id: WorldId): boolean {
        if (!this.isWorldUnlocked(id)) return false;
        this._profile.selectedWorldId = id; this._profile.selectedIslandId = getWorld(id).shape; this._save(); return true;
    }
    public updateSettings(patch: Partial<PlayerSettings>): void { this._profile.settings = { ...this._profile.settings, ...patch }; this._save(); }
    public getBestPercent(mode: GameModeId, shape: ArenaShapeId): number { return this._profile.bestPercentByKey[`${worldForShape(shape).id}:${mode}`] ?? 0; }
    public getWorldBest(id: WorldId): number { return this._profile.bestPercentByWorld[id] ?? 0; }
    public getOverallBestPercent(): number { return this.stats.maxPercent; }
    public isWorldUnlocked(id: WorldId): boolean { return this._profile.unlockedWorldIds.includes(id); }
    public unlockWorldWithPoints(id: WorldId): boolean {
        if (this.isWorldUnlocked(id)) return true;
        const w = getWorld(id);
        if (w.id !== id || w.price <= 0 || this.points < w.price) return false;
        this._profile.points -= w.price; this._profile.unlockedWorldIds.push(id); this._save(); return true;
    }
    public purchaseUpgrade(id: UpgradeId): boolean {
        if (!['speed', 'territory', 'shield'].includes(id)) return false;
        const level = this._profile.upgrades[id];
        if (level >= 5 || this.points < UPGRADE_COSTS[level]) return false;
        this._profile.points -= UPGRADE_COSTS[level]; this._profile.upgrades[id]++; this._save(); return true;
    }
    public spendPoints(amount: number): boolean {
        if (!Number.isSafeInteger(amount) || amount < 0 || this.points < amount) return false;
        this._profile.points -= amount; this._save(); return true;
    }
    public spendCoins(amount: number): boolean { return this.spendPoints(amount); }
    public spendGems(amount: number): boolean { return this.spendPoints(amount); }
    public addCurrency(points: number, legacyGems = 0): void { this._profile.points += integer(points) + integer(legacyGems) * 50; this._save(); }
    public getUnlockRule(id: string): FruitUnlockRule | null { return FRUIT_UNLOCK_RULES.find(r => r.fruitId === id) ?? null; }
    public isFruitUnlocked(id: string): boolean { return id === RANDOM_FRUIT_ID || this._profile.unlockedFruitIds.includes(id); }
    public getUnlockedFruitIds(ids: readonly string[]): string[] { return ids.filter(id => this.isFruitUnlocked(id)); }
    public getQuestProgress(rule: FruitUnlockRule): { current: number; target: number } {
        let value = rule.target;
        if (rule.metric === 'bestStreak') value = this._profile.streak.best;
        else if (rule.metric === 'worldsCompleted') value = this._profile.completedWorldIds.length;
        else if (rule.metric === 'modesPlayed') value = this.stats.modesPlayed.length;
        else if (rule.metric !== 'starter') value = this.stats[rule.metric];
        return { current: Math.min(rule.target, value), target: rule.target };
    }
    public getHeroGemPrice(_id: string): number { return 0; }
    public unlockFruitWithCoins(id: string): boolean { return this.isFruitUnlocked(id); }
    public unlockFruitWithGems(id: string): boolean { return this.isFruitUnlocked(id); }
    public refreshDay(): boolean {
        const day = this._today();
        if (day === this._profile.daily.day) return false;
        this._profile.daily = this._emptyDay(day); this._save(); return true;
    }
    public claimStreakReward(expectedDay: number): { points: number; newlyUnlocked: UnlockedFruitNotice[] } | null {
        this.refreshDay(); const d = this._profile.daily;
        if (d.day !== expectedDay || d.streakClaimed || this._profile.streak.lastPlayedDay !== d.day) return null;
        const index = this.streakCycleDay, chest = index === 6;
        d.streakClaimed = true;
        const points = DAILY_REWARDS[index] + (chest ? CHEST_POINTS : 0);
        this._profile.points += points;
        if (chest) this._profile.stats.chestsOpened++;
        const newlyUnlocked = this._evaluateUnlocks(); this._save(); return { points, newlyUnlocked };
    }
    public claimMissionReward(id: MissionId, expectedDay: number): number {
        this.refreshDay(); const d = this._profile.daily, m = DAILY_MISSIONS.find(m => m.id === id);
        if (!m || expectedDay !== d.day || d.claimedMissions.includes(id) || d[id] < m.target) return 0;
        d.claimedMissions.push(id); this._profile.points += m.points; this._save(); return m.points;
    }
    public estimateMatchPoints(input: MatchResultSnapshot): number {
        const days = isQualifiedMatch(input) ? this._nextStreakDays() : this.streakDays;
        const mult = STREAK_MULTIPLIERS[Math.max(0, Math.min(6, days - 1))];
        const base = matchBasePoints({ ...input, bonusPoints: input.bonusPoints ?? input.bonusCoins ?? 0 });
        return base + integer(input.comboPoints) + Math.floor(base * (mult - 1) + 1e-8) + integer(input.chestsEarned, 0, 1) * CHEST_POINTS;
    }
    public settleMatchIdempotent(token: string, input: MatchResultSnapshot): MatchRewardSummary {
        const found = this._profile.settledMatches.find(m => m.token === token);
        if (found) return found.summary;
        const summary = this._record(input);
        this._profile.settledMatches.push({ token, summary });
        if (this._profile.settledMatches.length > 64) this._profile.settledMatches.shift();
        this._save(); return summary;
    }
    public recordMatchResult(input: MatchResultSnapshot): MatchRewardSummary { const summary = this._record(input); this._save(); return summary; }
    private _record(input: MatchResultSnapshot): MatchRewardSummary {
        this.refreshDay(); const st = this._profile.stats, d = this._profile.daily;
        const world = input.worldId ?? worldForShape(input.islandId).id;
        const peak = safeNumber(input.isVictory ? 100 : input.peakPercent, 0, 100), kills = integer(input.kills);
        if (!input.abandoned) st.gamesPlayed++;
        st.totalKills += kills; st.orbsUsed += integer(input.orbsUsed); st.maxPercent = Math.max(st.maxPercent, peak);
        const maxComboStreak = integer(input.maxComboStreak);
        st.maxComboStreak = Math.max(st.maxComboStreak, maxComboStreak);
        if (!st.modesPlayed.includes(input.modeId)) st.modesPlayed.push(input.modeId);
        if (input.isVictory) { st.victories++; if (!this._profile.completedWorldIds.includes(world)) this._profile.completedWorldIds.push(world); }
        if (isQualifiedMatch(input)) {
            this._profile.streak.days = this._nextStreakDays();
            this._profile.streak.best = Math.max(this._profile.streak.best, this._profile.streak.days);
            this._profile.streak.lastPlayedDay = d.day; d.matches++;
        }
        d.territory = Math.max(d.territory, peak); d.kills += kills;
        const key = `${world}:${input.modeId}`, previousBest = this._profile.bestPercentByKey[key] ?? 0;
        this._profile.bestPercentByKey[key] = Math.max(previousBest, peak);
        this._profile.bestPercentByWorld[world] = Math.max(this.getWorldBest(world), peak);
        const basePoints = matchBasePoints({ ...input, peakPercent: peak, bonusPoints: input.bonusPoints ?? input.bonusCoins ?? 0 });
        const comboPoints = integer(input.comboPoints);
        const multiplier = this.streakMultiplier, streakBonus = Math.floor(basePoints * (multiplier - 1) + 1e-8);
        const chestsEarned = integer(input.chestsEarned, 0, 1), chestPoints = chestsEarned * CHEST_POINTS;
        st.chestsOpened += chestsEarned;
        const pointsEarned = basePoints + comboPoints + streakBonus + chestPoints;
        this._profile.points += pointsEarned;
        const newlyUnlocked = this._evaluateUnlocks();
        this._evaluateWorldUnlocks();
        return { basePoints, comboPoints, streakBonus, chestPoints, pointsEarned, multiplier, streakDays: this.streakDays, chestsEarned, maxComboStreak,
            newlyUnlocked, isNewBest: peak > previousBest, previousBest, bestPercentForMode: Math.max(previousBest, peak), coinsEarned: pointsEarned, gemsEarned: 0 };
    }
    private _evaluateWorldUnlocks(): void {
        for (const w of WORLDS) if (!this.isWorldUnlocked(w.id) && w.prerequisite && this.getWorldBest(w.prerequisite) >= w.target) this._profile.unlockedWorldIds.push(w.id);
    }
    private _evaluateUnlocks(): UnlockedFruitNotice[] {
        const notices: UnlockedFruitNotice[] = [];
        for (const r of FRUIT_UNLOCK_RULES) if (!this.isFruitUnlocked(r.fruitId) && this.getQuestProgress(r).current >= r.target) {
            this._profile.unlockedFruitIds.push(r.fruitId); notices.push({ fruitId: r.fruitId, questLabel: r.questLabel });
        }
        if (notices.length > 0) this._hasUnseenFruitUnlock = true;
        return notices;
    }
    private _nextStreakDays(): number {
        const s = this._profile.streak, day = this._today();
        return s.lastPlayedDay === day ? s.days : s.lastPlayedDay === day - 1 ? s.days + 1 : 1;
    }
    private _today(): number { return Math.max(localDay(this._clock()), this._profile?.daily.day ?? 0); }
    private _emptyDay(day: number): DailyProgress { return { day, territory: 0, kills: 0, matches: 0, claimedMissions: [], streakClaimed: false }; }
    private _default(): PersistedProfile {
        return { version: 3, points: 350, playerName: 'Bạn', selectedFruitId: 'strawberry', selectedModeId: 'classic', selectedIslandId: 'circle', selectedWorldId: 'strawberry',
            unlockedFruitIds: ['strawberry', 'orange'], unlockedWorldIds: ['strawberry'], completedWorldIds: [], bestPercentByKey: {}, bestPercentByWorld: {},
            stats: { gamesPlayed: 0, totalKills: 0, orbsUsed: 0, maxPercent: 0, victories: 0, modesPlayed: [], chestsOpened: 0, maxComboStreak: 0 },
            settings: { sfx: true, bgm: false, controlStyle: 'floating', haptics: true, quality: 'high' }, upgrades: { speed: 0, territory: 0, shield: 0 },
            streak: { days: 0, best: 0, lastPlayedDay: 0 }, daily: this._emptyDay(localDay(this._clock())), settledMatches: [] };
    }
    private _load(): PersistedProfile {
        const out = this._default();
        const read = (key: string): any => { try { const raw = this._storage?.getItem(key), val = raw ? JSON.parse(raw) : null; return val && typeof val === 'object' && !Array.isArray(val) ? val : null; } catch { return null; } };
        const current = read(PROFILE_STORAGE_KEY), legacy = current ? null : read(LEGACY_KEY), p = current ?? legacy;
        if (p) {
            out.points = current ? integer(p.points, 350) : integer(p.coins, 100) + integer(p.gems, 5) * 50;
            if (typeof p.playerName === 'string' && p.playerName.trim()) out.playerName = Array.from(p.playerName.trim()).slice(0, 16).join('');
            if (VALID_MODES.includes(p.selectedModeId)) out.selectedModeId = p.selectedModeId;
            const fruits = Array.isArray(p.unlockedFruitIds) ? p.unlockedFruitIds.filter((id: unknown) => typeof id === 'string' && FRUIT_UNLOCK_RULES.some(r => r.fruitId === id)) : [];
            out.unlockedFruitIds = Array.from(new Set([...out.unlockedFruitIds, ...fruits]));
            if (p.selectedFruitId === RANDOM_FRUIT_ID || out.unlockedFruitIds.includes(p.selectedFruitId)) out.selectedFruitId = p.selectedFruitId;
            const stats = p.stats ?? {};
            for (const field of ['gamesPlayed', 'totalKills', 'orbsUsed', 'victories', 'chestsOpened', 'maxComboStreak'] as const) out.stats[field] = integer(stats[field]);
            out.stats.maxPercent = safeNumber(stats.maxPercent, 0, 100);
            out.stats.modesPlayed = Array.isArray(stats.modesPlayed) ? Array.from(new Set(stats.modesPlayed.filter((m: string) => VALID_MODES.includes(m)))) : [];
            const settings = p.settings ?? {};
            for (const key of ['sfx', 'bgm', 'haptics'] as const) if (typeof settings[key] === 'boolean') out.settings[key] = settings[key];
            if (['floating', 'fixed'].includes(settings.controlStyle)) out.settings.controlStyle = settings.controlStyle;
            if (['high', 'balanced', 'lite'].includes(settings.quality)) out.settings.quality = settings.quality;
            if (current) {
                for (const id of ['speed', 'territory', 'shield'] as const) out.upgrades[id] = integer(p.upgrades?.[id], 0, 5);
                const worlds = (value: unknown): WorldId[] => Array.isArray(value) ? Array.from(new Set(value.filter((id: WorldId) => WORLDS.some(w => w.id === id)))) : [];
                out.unlockedWorldIds = Array.from(new Set(['strawberry' as WorldId, ...worlds(p.unlockedWorldIds)])); out.completedWorldIds = worlds(p.completedWorldIds);
                if (out.unlockedWorldIds.includes(p.selectedWorldId)) out.selectedWorldId = p.selectedWorldId;
                out.streak = { days: integer(p.streak?.days), best: integer(p.streak?.best), lastPlayedDay: integer(p.streak?.lastPlayedDay) };
                out.streak.best = Math.max(out.streak.best, out.streak.days);
                if (p.daily && typeof p.daily === 'object') out.daily = {
                    day: integer(p.daily.day, out.daily.day), territory: safeNumber(p.daily.territory, 0, 100), kills: integer(p.daily.kills), matches: integer(p.daily.matches),
                    claimedMissions: Array.isArray(p.daily.claimedMissions) ? p.daily.claimedMissions.filter((id: MissionId) => DAILY_MISSIONS.some(m => m.id === id)) : [], streakClaimed: p.daily.streakClaimed === true };
                for (const [key, val] of Object.entries(p.bestPercentByKey ?? {})) if (WORLDS.some(w => VALID_MODES.some(m => key === `${w.id}:${m}`))) out.bestPercentByKey[key] = safeNumber(val, 0, 100);
                for (const w of WORLDS) out.bestPercentByWorld[w.id] = safeNumber(p.bestPercentByWorld?.[w.id], 0, 100);
                out.settledMatches = Array.isArray(p.settledMatches) ? p.settledMatches.filter((m: any) => typeof m?.token === 'string' && m.summary && Number.isFinite(m.summary.pointsEarned)).slice(-64) : [];
            } else {
                for (const [key, val] of Object.entries(p.bestPercentByKey ?? {})) {
                    const shape = key.startsWith('island:') ? key.slice(7) as ArenaShapeId : 'circle';
                    if (!VALID_SHAPES.includes(shape)) continue;
                    const w = worldForShape(shape), best = safeNumber(val, 0, 100), mode = key.startsWith('island:') ? 'islands' : key;
                    if (!VALID_MODES.includes(mode)) continue;
                    out.bestPercentByKey[`${w.id}:${mode}`] = best >= 95 ? 100 : best;
                    out.bestPercentByWorld[w.id] = Math.max(out.bestPercentByWorld[w.id] ?? 0, best >= 95 ? 100 : best);
                    if (best > 0 && !out.unlockedWorldIds.includes(w.id)) out.unlockedWorldIds.push(w.id);
                    if (best >= 95 && !out.completedWorldIds.includes(w.id)) out.completedWorldIds.push(w.id);
                }
                const w = worldForShape(out.selectedModeId === 'islands' && VALID_SHAPES.includes(p.selectedIslandId) ? p.selectedIslandId : 'circle');
                out.selectedWorldId = w.id; if (!out.unlockedWorldIds.includes(w.id)) out.unlockedWorldIds.push(w.id);
            }
        }
        out.selectedIslandId = getWorld(out.selectedWorldId).shape;
        try {
            const best = Number(this._storage?.getItem(LEGACY_BEST_KEY));
            if (Number.isFinite(best) && best > 0) {
                out.stats.maxPercent = Math.max(out.stats.maxPercent, Math.min(100, best));
                out.bestPercentByWorld.strawberry = Math.max(out.bestPercentByWorld.strawberry ?? 0, Math.min(100, best));
                out.bestPercentByKey['strawberry:classic'] = Math.max(out.bestPercentByKey['strawberry:classic'] ?? 0, Math.min(100, best));
            }
        } catch { /* unavailable storage */ }
        out.stats.maxPercent = Math.max(out.stats.maxPercent, ...Object.values(out.bestPercentByWorld));
        return out;
    }
    public resetProgress(): void {
        const settings = { ...this.settings }; this._profile = this._default(); this._profile.settings = settings;
        this._pendingUnlocks.length = 0;
        try { this._storage?.removeItem?.(LEGACY_BEST_KEY); } catch { /* unavailable storage */ }
        this._save();
    }
    private _save(): void { try { this._storage?.setItem(PROFILE_STORAGE_KEY, JSON.stringify(this._profile)); } catch { /* Restricted storage keeps the session playable. */ } }
}
