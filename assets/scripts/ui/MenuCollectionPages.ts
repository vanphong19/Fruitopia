import { Button, EditBox, Label, Node, Sprite, SpriteFrame, UIOpacity } from 'cc';
import { ArenaShapeId } from '../config/ArenaShapes';
import { FruitTheme, RANDOM_FRUIT_ID, getFruitThemeById } from '../config/FruitCatalog';
import { GAME_MODES, GameModeId } from '../config/GameModes';
import {
    DAILY_MISSIONS,
    DAILY_REWARDS,
    UPGRADES,
    UPGRADE_COSTS,
    WORLDS,
    getUpgradeSummary,
    getWorld,
} from '../config/ProgressionConfig';
import { FruitUnlockRule, PlayerProgressStore, UnlockedFruitNotice } from '../data/PlayerProgressStore';
import { FruitPortraitAtlas } from '../rendering/FruitPortraitAtlas';
import { FruitPreviewStage } from '../rendering/FruitPreviewStage';
import { ArcadeUI as A, C } from './ArcadeUI';
import { UIBuilder } from './UIBuilder';

export type SubPageId = 'maps' | 'fruits' | 'streak' | 'upgrades' | 'profile' | 'modes' | 'guide';

const L = Label.HorizontalAlign.LEFT;
const R = Label.HorizontalAlign.RIGHT;

export const MODE_NAMES: Record<GameModeId, string> = {
    classic: 'Đấu trường',
    small_map: 'Đảo nhỏ',
    fast_speed: 'Siêu tốc',
    teams: 'Đấu đội',
    islands: 'Quần đảo',
};

const MODE_COPY: Record<GameModeId, string> = {
    classic: 'Chiếm đất, cắt đường nước ép và dẫn đầu!',
    small_map: 'Bản đồ nhỏ, những cuộc rượt đuổi sát nút.',
    fast_speed: 'Di chuyển nhanh hơn, thử tài phản xạ.',
    teams: 'Cùng đồng đội chia sẻ và bảo vệ lãnh thổ.',
    islands: 'Khám phá bờ đảo và tăng tốc ven biển.',
};

export interface CollectionPageContext {
    store: PlayerProgressStore;
    catalog: readonly FruitTheme[];
    selectedFruitId: string;
    inspectedFruitId: string;
    atlas: FruitPortraitAtlas | null;
    previewFrame: SpriteFrame | null;
    previewStage: FruitPreviewStage | null;
    guideStep: number;
    addPortrait: (parent: Node, id: string, x: number, y: number, size: number) => Node;
    onSelectFruit: (id: string) => void;
    onInspectFruit: (id: string) => void;
    onSelectMode: (modeId: GameModeId, shape?: ArenaShapeId) => void;
    onPlay: () => void;
    onNavigate: (page: 'home' | SubPageId) => void;
    onChanged: (notices?: UnlockedFruitNotice[], popNode?: Node) => void;
    onEditingNameChange: (editing: boolean) => void;
    onAdvanceGuide: () => void;
}

function questVisualMeta(rule: FruitUnlockRule): { icon: string; color: string; shortLabel: string } {
    switch (rule.metric) {
        case 'gamesPlayed': return { icon: 'gamepad', color: C.deep, shortLabel: `${rule.target} trận` };
        case 'totalKills': return { icon: 'bolt', color: C.orange, shortLabel: `Hạ ${rule.target}` };
        case 'chestsOpened': return { icon: 'chest', color: C.pink, shortLabel: `${rule.target} rương` };
        case 'maxPercent': return { icon: 'pie', color: C.green, shortLabel: `${rule.target}% đảo` };
        case 'worldsCompleted': return { icon: 'globe', color: C.purple, shortLabel: `${rule.target} đảo` };
        case 'bestStreak': return { icon: 'flame', color: C.orange, shortLabel: `Chuỗi ${rule.target}N` };
        case 'orbsUsed': return { icon: 'shield', color: C.deep, shortLabel: `${rule.target} kỹ năng` };
        case 'modesPlayed': return { icon: 'map', color: C.purple, shortLabel: `${rule.target} chế độ` };
        default: return { icon: 'star', color: C.yellow, shortLabel: rule.questLabel };
    }
}

/**
 * Stitch-accurate renderers for all collection/progression sub-pages:
 * Maps (+ compact 5-mode strip), Fruits (3D rotatable inspection stage + 3-col grid),
 * Daily Streak & Missions, Power Upgrades, Player Profile & Achievements, Modes, and Guide.
 */
export class MenuCollectionPages {
    /** Renders Maps page (`fruitopia_m_kh_a_b_n`) with compact 5-mode pill selector on top. */
    public static renderMaps(parent: Node, w: number, ctx: CollectionPageContext): void {
        // Compact 5-mode pill selector strip (keeps Home 100% pure Stitch while preserving all 5 modes)
        const modeGap = 6;
        const modeW = (w - modeGap * 4) / 5;
        GAME_MODES.forEach((mode, i) => {
            const active = ctx.store.selectedModeId === mode.id;
            const mx = -w / 2 + modeW / 2 + i * (modeW + modeGap);
            A.button(
                parent,
                'Mode_' + mode.id,
                MODE_NAMES[mode.id],
                mx,
                -22,
                modeW,
                32,
                () => {
                    ctx.onSelectMode(mode.id, ctx.store.selectedIslandId);
                    ctx.onChanged();
                },
                active ? C.yellow : C.white,
                active ? C.ink : C.cocoa,
                true,
                { border: active ? C.cocoa : C.purple, lip: active ? C.cocoa : C.navy, radius: 14, fontSize: 11 }
            );
        });

        WORLDS.forEach((world, index) => {
            const unlocked = ctx.store.isWorldUnlocked(world.id);
            const selected = world.id === ctx.store.selectedWorldId;
            const completed = ctx.store.profile.completedWorldIds.includes(world.id);
            const best = ctx.store.getWorldBest(world.id);
            const cy = -112 - index * 134;

            const card = unlocked
                ? A.card(
                      parent,
                      'Map_' + world.id,
                      0,
                      cy,
                      w,
                      120,
                      C.white,
                      completed ? C.green : C.cocoa,
                      22,
                      completed ? C.green : C.cocoa,
                      -4
                  )
                : A.dashedCard(parent, 'Map_' + world.id, 0, cy, w, 120, C.cream, C.cocoa, 22, C.cocoa);

            // Left 80x80 visual island + fruit thumbnail
            const thumbX = -w / 2 + 52;
            const thumb = A.island(card, world.id, thumbX, 0, 80, 80);
            if (!unlocked) {
                const op = thumb.addComponent(UIOpacity);
                op.opacity = 165;
            }
            ctx.addPortrait(thumb, world.id, 0, 6, 48);

            if (completed) {
                A.circleBadge(card, 'MapDoneBadge', 'check', thumbX - 28, 28, 24, C.green, C.white, C.white, C.green);
            } else if (selected && unlocked) {
                A.circleBadge(card, 'MapActiveBadge', 'play', thumbX - 28, 28, 24, C.yellow, C.cocoa, C.cocoa, C.cocoa);
            } else if (!unlocked) {
                A.circleBadge(card, 'MapLockBadge', 'lock', thumbX + 34, 34, 26, C.yellow, C.cocoa, C.cocoa, C.cocoa);
            }

            const rightLeft = -w / 2 + 104;
            const rightW = w - 118;
            const rightCenter = rightLeft + rightW / 2;

            // Title row
            const nameW = completed || selected ? rightW - 84 : rightW;
            A.text(card, 'MapName', world.name, rightLeft + nameW / 2, 34, 18, unlocked ? C.ink : C.cocoa, nameW, L, 26);

            if (unlocked) {
                if (completed) {
                    A.pill(card, 'MapDonePill', '100%', w / 2 - 42, 34, 58, 22, C.green, C.white, C.green, '', undefined, undefined, 11);
                    A.text(card, 'MapStatus', 'Đã chinh phục hoàn toàn!', rightCenter - 38, 2, 13, C.cocoaSoft, rightW - 76, L, 24);
                    A.button(
                        card,
                        'PlayMap_' + world.id,
                        'Chơi lại',
                        w / 2 - 56,
                        -28,
                        88,
                        32,
                        () => {
                            ctx.store.selectWorld(world.id);
                            ctx.onSelectMode(ctx.store.selectedModeId, world.shape);
                            ctx.onPlay();
                        },
                        C.deep,
                        C.white,
                        true,
                        { border: C.cocoa, lip: C.cocoa, radius: 14, fontSize: 12 }
                    );
                } else {
                    if (selected) {
                        A.pill(card, 'MapPlayingPill', 'Đang chơi', w / 2 - 48, 34, 74, 22, C.yellow, C.ink, C.cocoa, '', undefined, undefined, 11);
                    }
                    A.progress(card, 'MapProgress', rightCenter, 6, rightW, best / 100, world.color, 12, C.creamHigh, C.cocoa);
                    A.text(card, 'MapStatus', `Tiến độ: ${best.toFixed(0)}%`, rightLeft + (rightW - 102) / 2, -26, 12, C.cocoaSoft, rightW - 102, L, 22);
                    A.button(
                        card,
                        'PlayMap_' + world.id,
                        best > 0 ? 'Chơi tiếp' : 'Chơi',
                        w / 2 - 56,
                        -26,
                        92,
                        32,
                        () => {
                            ctx.store.selectWorld(world.id);
                            ctx.onSelectMode(ctx.store.selectedModeId, world.shape);
                            ctx.onPlay();
                        },
                        C.deep,
                        C.white,
                        true,
                        { border: C.cocoa, lip: C.cocoa, radius: 14, fontSize: 12 }
                    );
                }
            } else {
                const prerequisite = getWorld(world.prerequisite!);
                const reqIcon = world.price > 0 ? 'flag' : 'park';
                const reqColor = world.price > 0 ? C.pink : C.green;
                const reqText = world.price > 0 ? `Đạt ${world.target}% ${prerequisite.name}` : `Mở sau ${prerequisite.name}`;
                A.icon(card, reqIcon, rightLeft + 9, 4, 16, reqColor);
                A.text(card, 'MapRequirement', reqText, rightLeft + 22 + (rightW - 22) / 2, 4, 12, C.cocoaSoft, rightW - 22, L, 22);
                if (world.price > 0) {
                    const btnW = Math.min(rightW, 184);
                    A.button(
                        card,
                        'UnlockMap_' + world.id,
                        `Mở nhanh • ${world.price} Điểm`,
                        rightLeft + btnW / 2,
                        -29,
                        btnW,
                        32,
                        () => {
                            if (ctx.store.unlockWorldWithPoints(world.id)) ctx.onChanged();
                        },
                        C.yellow,
                        C.ink,
                        ctx.store.points >= world.price,
                        { border: C.cocoa, lip: C.cocoa, radius: 14, fontSize: 12 }
                    );
                }
            }
        });
    }

    /**
     * Pinned 3D interactive inspection stage above the 3-column Fruit grid so players can spin
     * ANY fruit (unlocked OR locked) 360° with inertia & tap animations without fighting ScrollView.
     */
    public static renderFruitInspectStage(
        parent: Node,
        w: number,
        y: number,
        h: number,
        ctx: CollectionPageContext
    ): Node {
        const fruit = getFruitThemeById(
            ctx.inspectedFruitId === RANDOM_FRUIT_ID ? ctx.catalog[0]?.id ?? 'strawberry' : ctx.inspectedFruitId,
            ctx.catalog
        );
        const unlocked = ctx.store.isFruitUnlocked(fruit.id);
        const equipped = ctx.selectedFruitId === fruit.id;
        const rule = ctx.store.getUnlockRule(fruit.id);
        const progress = rule ? ctx.store.getQuestProgress(rule) : { current: 1, target: 1 };

        const stageCard = A.card(parent, 'FruitInspectCard', 0, y, w, h, C.white, C.purple, 22, C.navy, -4);

        // Left interactive 3D turntable viewport
        const stageSize = Math.min(h - 16, 134);
        const stageX = -w / 2 + stageSize / 2 + 12;
        const viewport = A.card(stageCard, 'Fruit3DPreviewPad', stageX, 0, stageSize, stageSize, C.sky, C.purple, 18, C.deep, -3);
        if (ctx.previewFrame) {
            const sprNode = UIBuilder.createUINode('Fruit3DPreviewSprite', viewport, stageSize - 6, stageSize - 6);
            const spr = sprNode.addComponent(Sprite);
            spr.sizeMode = Sprite.SizeMode.CUSTOM;
            spr.spriteFrame = ctx.previewFrame;
        }
        // Subtle 360° drag cue badge
        const hintBadge = A.card(viewport, 'RotateHint3D', 0, -stageSize / 2 + 13, 66, 18, C.purple, C.white, 9, '', 0, 1);
        A.icon(hintBadge, 'rotate3d', -21, 0, 12, C.yellow);
        A.text(hintBadge, 'RotateHintLabel', 'Xoay 3D', 8, 0, 9, C.white, 44);
        A.bindPreviewDrag(viewport, ctx.previewStage);

        // Right info & status column
        const rx = -w / 2 + stageSize + 24;
        const rw = w - stageSize - 36;
        const rcx = rx + rw / 2;
        A.text(stageCard, 'InspectFruitName', fruit.displayName, rcx, h * 0.28, 21, C.purple, rw, L, 28);

        if (unlocked) {
            const pillText = equipped ? 'Đang sử dụng' : 'Đã mở khóa';
            A.pill(
                stageCard,
                'InspectStatusPill',
                pillText,
                rx + 56,
                h * 0.02,
                112,
                22,
                equipped ? C.green : C.deep,
                C.white,
                equipped ? C.green : C.deep,
                '',
                equipped ? 'check' : 'star',
                C.yellow,
                11
            );
            A.text(
                stageCard,
                'InspectHint',
                'Kéo để xoay 360° · Chạm để bật nhảy!',
                rcx,
                -h * 0.25,
                11,
                C.cocoaSoft,
                rw,
                L,
                28
            );
        } else {
            A.pill(stageCard, 'InspectLockedPill', 'Chưa mở khóa', rx + 54, h * 0.04, 108, 22, C.orange, C.ink, C.cocoa, '', 'lock', C.cocoa, 11);
            const qLabel = rule ? rule.questLabel : 'Hoàn thành nhiệm vụ';
            A.text(stageCard, 'InspectQuestText', qLabel, rcx, -h * 0.16, 12, C.cocoa, rw, L, 20);
            const barW = Math.max(60, rw - 44);
            A.progress(stageCard, 'InspectQuestBar', rx + barW / 2, -h * 0.34, barW, progress.target > 0 ? progress.current / progress.target : 0, C.lime, 10, C.creamHigh, C.cocoa);
            A.text(stageCard, 'InspectQuestCount', `${Math.floor(progress.current)}/${progress.target}`, rx + rw - 18, -h * 0.34, 11, C.cocoa, 36, R, 16);
        }
        return stageCard;
    }

    /** Renders the 3-column Stitch Fruit grid (`fruitopia_m_kh_a_tr_i_c_y`). */
    public static renderFruitsGrid(parent: Node, w: number, ctx: CollectionPageContext): void {
        const gap = 10;
        const cw = (w - gap * 2) / 3;
        const ch = 136;

        ctx.catalog.forEach((fruit, i) => {
            const unlocked = ctx.store.isFruitUnlocked(fruit.id);
            const selected = ctx.selectedFruitId === fruit.id;
            const inspected = ctx.inspectedFruitId === fruit.id;
            const colIdx = i % 3;
            const rowIdx = Math.floor(i / 3);
            const x = (colIdx - 1) * (cw + gap);
            const y = -ch / 2 - 8 - rowIdx * (ch + 12);

            const card = unlocked
                ? A.card(
                      parent,
                      'Fruit_' + fruit.id,
                      x,
                      y,
                      cw,
                      ch,
                      C.white,
                      selected ? C.green : inspected ? C.purple : C.cocoa,
                      20,
                      selected ? C.green : inspected ? C.navy : C.cocoa,
                      -4
                  )
                : A.dashedCard(
                      parent,
                      'Fruit_' + fruit.id,
                      x,
                      y,
                      cw,
                      ch,
                      C.cream,
                      inspected ? C.purple : C.cocoa,
                      20,
                      inspected ? C.navy : C.cocoa
                  );

            if (unlocked) {
                ctx.addPortrait(card, fruit.id, 0, 14, Math.min(82, cw - 16));
                A.text(card, 'FruitName', fruit.shortLabel, 0, -42, 14, C.ink, cw - 12);
                if (selected) {
                    A.circleBadge(card, 'SelectedCheck', 'check', cw / 2 - 10, -ch / 2 + 10, 26, C.green, C.white, C.white, C.cocoa);
                }
            } else {
                const rule = ctx.store.getUnlockRule(fruit.id);
                const progress = rule ? ctx.store.getQuestProgress(rule) : { current: 0, target: 1 };
                const meta = rule ? questVisualMeta(rule) : { icon: 'star', color: C.orange, shortLabel: 'Nhiệm vụ' };

                // Top quest icon + concise label
                A.icon(card, meta.icon, -cw * 0.28, 49, 14, meta.color);
                A.text(card, 'FruitQuest', meta.shortLabel, 9, 49, 11, C.cocoa, cw - 28, Label.HorizontalAlign.CENTER, 18);

                // Middle: dimmed fruit + bottom-right lock (near unlock) OR warm Stitch `?` mystery box
                const isMystery = progress.current === 0 && i >= 6;
                if (isMystery) {
                    const box = A.card(card, 'MysteryBox', 0, 4, 52, 52, '#FFE985', C.cocoa, 14, '', 0, 2);
                    A.icon(box, 'question', 0, 0, 26, C.cocoa);
                } else {
                    const portrait = ctx.addPortrait(card, fruit.id, 0, 4, Math.min(64, cw - 28));
                    const op = portrait.addComponent(UIOpacity);
                    op.opacity = 150;
                    A.circleBadge(card, 'LockBadge', 'lock', 23, -17, 22, C.yellow, C.cocoa, C.cocoa, C.cocoa);
                }

                // Bottom: STRICTLY non-overlapping progress bar + right count
                const countW = 34;
                const barW = Math.max(36, cw - countW - 18);
                const barX = -cw / 2 + 8 + barW / 2;
                A.progress(
                    card,
                    'FruitQuestProgress',
                    barX,
                    -48,
                    barW,
                    progress.target > 0 ? progress.current / progress.target : 0,
                    C.lime,
                    11,
                    C.white,
                    C.cocoa
                );
                A.text(
                    card,
                    'FruitQuestCount',
                    `${Math.floor(progress.current)}/${progress.target}`,
                    cw / 2 - countW / 2 - 6,
                    -48,
                    10,
                    C.cocoa,
                    countW,
                    R,
                    16
                );
            }

            const button = card.addComponent(Button);
            button.transition = Button.Transition.SCALE;
            button.zoomScale = 0.96;
            button.duration = 0.08;
            card.on(Button.EventType.CLICK, () => {
                if (unlocked) {
                    ctx.onSelectFruit(fruit.id);
                } else {
                    ctx.onInspectFruit(fruit.id);
                }
            });
        });
    }

    /** Renders Daily Streak & Missions page (`fruitopia_chu_i_ng_y_nhi_m_v`). */
    public static renderStreak(parent: Node, w: number, ctx: CollectionPageContext): void {
        const day = ctx.store.daily;
        const days = ctx.store.streakDays;
        const todayPlayed = ctx.store.profile.streak.lastPlayedDay === day.day;
        const index = todayPlayed ? ctx.store.streakCycleDay : days % 7;

        const hero = A.card(parent, 'StreakHero', 0, -114, w, 216, C.white, C.purple, 22, C.navy, -5);
        A.circleBadge(hero, 'StreakFlameBadge', 'flame', -w / 2 + 38, 70, 44, C.orange, C.ink, C.purple, C.navy);
        const titleLeft = -w / 2 + 68;
        const titleW = Math.max(100, w - 166);
        A.text(hero, 'StreakTitle', `Chuỗi ${days} ngày`, titleLeft + titleW / 2, 79, 22, C.purple, titleW, L, 28);
        A.text(hero, 'StreakSubtitle', 'Chơi mỗi ngày để giữ chuỗi!', titleLeft + titleW / 2, 55, 11, C.cocoaSoft, titleW, L, 18);
        A.pill(
            hero,
            'StreakMultiplier',
            `x${ctx.store.streakMultiplier} Điểm`,
            w / 2 - 54,
            72,
            84,
            28,
            C.yellow,
            C.ink,
            C.purple,
            C.navy,
            undefined,
            undefined,
            12
        );

        // 7-day cells N1..N7
        const cellGap = 5;
        const cellW = (w - 28 - cellGap * 6) / 7;
        for (let i = 0; i < 7; i++) {
            const done = i < index || (todayPlayed && i === index && day.streakClaimed);
            const active = i === index;
            const isGrand = i === 6;
            const cx = -w / 2 + 14 + cellW / 2 + i * (cellW + cellGap);
            const fill = done ? C.green : active ? C.yellow : isGrand ? C.purple : C.creamHigh;
            const border = active ? C.purple : isGrand ? C.yellow : done ? C.purple : C.mutedStroke;
            const textCol = done || isGrand ? C.white : active ? C.ink : C.cocoaSoft;
            const iconCol = done ? C.white : isGrand ? C.yellow : active ? C.ink : C.cocoaSoft;
            const cell = A.card(hero, 'StreakDay_' + i, cx, -2, cellW, 56, fill, border, 12, '', 0, active ? 2 : 1.5);
            A.text(cell, 'Day', 'N' + (i + 1), 0, 17, 11, textCol, cellW - 4);
            A.icon(cell, done ? 'check' : isGrand ? 'chest' : active ? 'flame' : 'star', 0, -2, 16, iconCol);
            A.text(cell, 'RewardPoints', '+' + DAILY_REWARDS[i], 0, -20, 9, textCol, cellW - 2, Label.HorizontalAlign.CENTER, 12);
        }

        const claimable = todayPlayed && !day.streakClaimed;
        const ctaText = day.streakClaimed
            ? `Đã nhận · x${ctx.store.streakMultiplier} Điểm`
            : claimable
              ? `Nhận thưởng Ngày ${index + 1} (+${DAILY_REWARDS[index]} Điểm)`
              : 'Chơi 1 trận để nhận thưởng';
        A.button(
            hero,
            'ClaimStreak',
            ctaText,
            0,
            -75,
            w - 28,
            42,
            () => {
                const res = ctx.store.claimStreakReward(day.day);
                if (res) ctx.onChanged(res.newlyUnlocked);
                else ctx.onChanged();
            },
            C.green,
            C.white,
            claimable,
            { border: C.cocoa, lip: C.cocoa, radius: 16, fontSize: 15 }
        );

        // Left-aligned purple pill header matching Stitch
        A.pill(parent, 'DailyMissionsTitle', 'Nhiệm vụ hàng ngày', -w / 2 + 94, -248, 188, 30, C.purple, C.white, C.white, C.navy, undefined, undefined, 15);

        // 3 Daily Mission cards with strict 2-column non-overlapping layout
        const missionColors = [C.green, C.orange, C.pink];
        DAILY_MISSIONS.forEach((mission, i) => {
            const card = A.card(parent, 'Mission_' + mission.id, 0, -318 - i * 98, w, 84, C.white, C.purple, 20, C.navy, -4);
            const current = Math.min(mission.target, day[mission.id]);
            const claimed = day.claimedMissions.includes(mission.id);
            const complete = current >= mission.target;

            const rightColW = complete ? 104 : 62;
            const leftW = w - rightColW - 38;
            const leftCenter = -w / 2 + 16 + leftW / 2;

            A.text(card, 'MissionTitle', mission.label, leftCenter, 16, 13, C.ink, leftW, L, 26);
            A.progress(card, 'MissionProgress', leftCenter, -16, leftW, current / mission.target, missionColors[i % 3], 12, C.creamHigh, C.purple);

            if (complete) {
                A.button(
                    card,
                    'ClaimMission_' + mission.id,
                    claimed ? 'Đã nhận' : `Nhận +${mission.points}`,
                    w / 2 - 14 - rightColW / 2,
                    0,
                    rightColW,
                    38,
                    () => {
                        ctx.store.claimMissionReward(mission.id, day.day);
                        ctx.onChanged();
                    },
                    C.yellow,
                    C.ink,
                    !claimed,
                    { border: C.cocoa, lip: C.cocoa, radius: 14, fontSize: 13 }
                );
            } else {
                A.text(card, 'MissionCount', `${Math.floor(current)}/${mission.target}`, w / 2 - 14 - rightColW / 2, 0, 15, C.deep, rightColW, R);
            }
        });
    }

    /** Renders Power Upgrades page (`fruitopia_n_ng_c_p_s_c_m_nh`). */
    public static renderUpgrades(parent: Node, w: number, ctx: CollectionPageContext): void {
        UPGRADES.forEach((upgrade, i) => {
            const level = ctx.store.profile.upgrades[upgrade.id];
            const maxed = level >= 5;
            const cost = UPGRADE_COSTS[level];
            const card = A.card(parent, 'Upgrade_' + upgrade.id, 0, -96 - i * 192, w, 178, C.white, C.purple, 22, C.navy, -5);

            // Left 56x56 Stitch icon box
            const iconBox = A.card(card, 'UpgradeIcon', -w / 2 + 44, 34, 56, 56, upgrade.color, C.purple, 16, '', 0, 2);
            const iconCol = upgrade.id === 'speed' ? C.ink : upgrade.id === 'shield' ? C.yellow : C.white;
            A.icon(iconBox, upgrade.icon, 0, 0, 30, iconCol);

            // Right header: Title left + Blue pill `Cấp X/5` right on the SAME row
            const rx = -w / 2 + 84;
            const rw = w - 100;
            const titleW = rw - 80;
            A.text(card, 'UpgradeName', upgrade.name, rx + titleW / 2, 54, 18, C.ink, titleW, L, 26);
            A.pill(card, 'UpgradeLevel', `Cấp ${level}/5`, w / 2 - 48, 54, 72, 24, C.deep, C.white, C.deep, '', undefined, undefined, 11);

            // 5-pip level indicator bar
            const pipGap = 5;
            const pipW = (rw - pipGap * 4) / 5;
            for (let p = 0; p < 5; p++) {
                const filled = p < level;
                const px = rx + pipW / 2 + p * (pipW + pipGap);
                A.card(card, `Pip_${p}`, px, 29, pipW, 8, filled ? C.lime : C.creamHigh, filled ? C.green : C.mutedStroke, 4, '', 0, 1);
            }

            // Description (passive + Fruit Surge synergy)
            A.text(card, 'UpgradeDescription', getUpgradeSummary(upgrade.id, level), rx + rw / 2, -2, 12, C.cocoaSoft, rw, L, 40);

            // Glossy green Upgrade CTA with leading star icon
            A.button(
                card,
                'BuyUpgrade_' + upgrade.id,
                maxed ? 'Đã đạt cấp tối đa' : `Nâng lên Cấp ${level + 1} • ${cost} Điểm`,
                0,
                -57,
                w - 28,
                42,
                () => {
                    if (ctx.store.purchaseUpgrade(upgrade.id)) ctx.onChanged();
                },
                C.green,
                C.white,
                !maxed && ctx.store.points >= cost,
                { border: C.cocoa, lip: C.cocoa, radius: 16, icon: maxed ? 'check' : 'star', iconColor: C.yellow, fontSize: 14 }
            );
        });
    }

    /** Renders Player Profile & Achievements (`fruitopia_h_s_th_nh_t_ch`) with rock-solid aligned EditBox. */
    public static renderProfile(parent: Node, w: number, ctx: CollectionPageContext): void {
        const p = ctx.store.profile;
        const card = A.card(parent, 'PlayerIdentity', 0, -68, w, 120, C.white, C.purple, 22, C.navy, -5);

        // Left circular avatar with 4px yellow ring & purple crown badge
        const avatarX = -w / 2 + 54;
        const avatarRing = A.card(card, 'ProfileAvatarRing', avatarX, 0, 76, 76, C.sky, C.yellow, 38, C.navy, -3, 4);
        ctx.addPortrait(avatarRing, ctx.selectedFruitId === RANDOM_FRUIT_ID ? 'strawberry' : ctx.selectedFruitId, 0, 2, 66);
        A.circleBadge(card, 'ProfileCrownBadge', 'crown', avatarX + 26, -26, 26, C.purple, C.yellow, C.white, C.navy);

        // Right identity column: crisp aligned Label + click-to-edit EditBox (zero top-left drift!)
        const rx = -w / 2 + 104;
        const rw = w - 118;
        const nameW = rw - 40;
        const nameCenter = rx + nameW / 2;

        const nameDisplay = A.text(card, 'PlayerNameDisplay', p.playerName, nameCenter, 24, 21, C.purple, nameW, L, 30);

        const editNode = UIBuilder.createUINode('PlayerNameInput', card, nameW, 32);
        editNode.setPosition(nameCenter, 24);
        editNode.active = false;
        const edit = editNode.addComponent(EditBox);
        const editText = A.text(editNode, 'NameText', p.playerName, 0, 0, 20, C.purple, nameW, L, 30);
        edit.textLabel = editText;
        edit.string = p.playerName;
        edit.maxLength = 16;
        edit.inputMode = EditBox.InputMode.SINGLE_LINE;

        const finishEdit = () => {
            ctx.onEditingNameChange(false);
            if (!ctx.store.renamePlayer(edit.string)) {
                edit.string = ctx.store.playerName;
            }
            nameDisplay.string = ctx.store.playerName;
            editNode.active = false;
            nameDisplay.node.active = true;
        };
        editNode.on(EditBox.EventType.EDITING_DID_BEGAN, () => {
            ctx.onEditingNameChange(true);
        });
        editNode.on(EditBox.EventType.EDITING_DID_ENDED, finishEdit);
        editNode.on(EditBox.EventType.EDITING_RETURN, finishEdit);

        A.iconButton(
            card,
            'EditPlayerName',
            'edit',
            w / 2 - 28,
            24,
            () => {
                nameDisplay.node.active = false;
                editNode.active = true;
                edit.string = ctx.store.playerName;
                ctx.onEditingNameChange(true);
                edit.focus();
            },
            C.cream,
            C.purple,
            32,
            C.purple,
            C.navy
        );

        // Two Stitch pill badges below name
        const levelPillW = Math.min(148, rw * 0.62);
        const ptsPillW = Math.min(104, rw - levelPillW - 6);
        A.pill(
            card,
            'CareerLevel',
            `Chinh phục • Cấp ${1 + Math.floor(p.stats.gamesPlayed / 5)}`,
            rx + levelPillW / 2,
            -18,
            levelPillW,
            24,
            C.yellow,
            C.ink,
            C.purple,
            '',
            undefined,
            undefined,
            10
        );
        A.pill(
            card,
            'ProfilePointsCount',
            `${p.points.toLocaleString('vi-VN')} Điểm`,
            rx + levelPillW + 6 + ptsPillW / 2,
            -18,
            ptsPillW,
            24,
            C.purple,
            C.white,
            C.purple,
            '',
            undefined,
            undefined,
            10
        );

        // Career Stats 2x2 Grid
        A.pill(parent, 'RecordsTitle', 'Kỷ lục cá nhân', -w / 2 + 78, -152, 156, 30, C.purple, C.white, C.white, C.navy, undefined, undefined, 15);
        const stats: [string, string, string, string, string][] = [
            ['Cao nhất', `${p.stats.maxPercent.toFixed(0)}%`, 'Chiếm đảo', 'pie', C.pink],
            ['100% Đảo', `${p.stats.victories} trận`, 'Toàn thắng', 'trophy', C.green],
            ['Tổng cộng', String(p.stats.totalKills), 'Đối thủ đã hạ', 'skull', C.purple],
            ['Kỷ lục', `${p.streak.best} ngày`, 'Chuỗi liên tiếp', 'flame', C.orange],
        ];
        const cw = (w - 12) / 2;
        stats.forEach((s, i) => {
            const sx = (i % 2 ? 1 : -1) * (cw + 12) / 2;
            const sy = -230 - Math.floor(i / 2) * 122;
            const n = A.card(parent, 'CareerStat_' + i, sx, sy, cw, 110, C.white, C.purple, 20, C.navy, -4);
            A.icon(n, s[3], -cw / 2 + 24, 33, 22, s[4]);
            A.text(n, 'StatTitle', s[0], cw / 2 - 48, 33, 11, C.cocoaSoft, 76, R);
            A.text(n, 'StatValue', s[1], -cw / 2 + 16 + (cw - 32) / 2, 0, 27, C.purple, cw - 32, L, 34);
            A.text(n, 'StatDescription', s[2], -cw / 2 + 16 + (cw - 32) / 2, -33, 12, C.ink, cw - 32, L);
        });

        // Achievements / Badges
        A.pill(parent, 'BadgesTitle', 'Huy hiệu thành tích', -w / 2 + 94, -430, 188, 30, C.purple, C.white, C.white, C.navy, undefined, undefined, 15);
        const orangeDone = p.completedWorldIds.includes('orange');
        const streakDone = p.streak.best >= 7;
        const comboDone = p.stats.maxComboStreak >= 9;
        const badges: { title: string; desc: string; done: boolean; progress: string; icon: string }[] = [
            { title: 'Vua Thung Lũng Cam', desc: 'Chiếm trọn 100% Thung Lũng Cam', done: orangeDone, progress: '0/1', icon: 'medal' },
            { title: 'Bền Bỉ 7 Ngày', desc: 'Duy trì chuỗi chơi 7 ngày liên tiếp', done: streakDone, progress: `${Math.min(7, p.streak.best)}/7`, icon: 'flame' },
            { title: 'Siêu Chuỗi Combo', desc: 'Đạt Siêu Chuỗi x3 Điểm trong 1 trận', done: comboDone, progress: `${Math.min(9, p.stats.maxComboStreak)}/9`, icon: 'bolt' },
        ];
        badges.forEach((b, i) => {
            const by = -492 - i * 82;
            const n = A.card(
                parent,
                'Achievement_' + i,
                0,
                by,
                w,
                72,
                b.done ? C.white : C.purple,
                b.done ? C.green : C.blue,
                20,
                b.done ? C.green : C.navyDark,
                -4
            );
            A.circleBadge(n, 'BadgeIcon', b.icon, -w / 2 + 34, 0, 42, b.done ? C.green : C.blue, C.white, b.done ? C.green : C.blue, '');
            const bx = -w / 2 + 66;
            const bw = w - 138;
            A.text(n, 'BadgeTitle', b.title, bx + bw / 2, 13, 14, b.done ? C.ink : C.white, bw, L, 22);
            A.text(n, 'BadgeDescription', b.desc, bx + bw / 2, -13, 11, b.done ? C.cocoaSoft : C.cream, bw, L, 18);
            if (b.done) {
                A.pill(n, 'BadgeStatus', 'Đã đạt', w / 2 - 40, 0, 60, 24, C.green, C.white, C.green, '', undefined, undefined, 11);
            } else {
                A.text(n, 'BadgeStatus', b.progress, w / 2 - 34, 0, 14, C.yellow, 54, R);
            }
        });
    }

    public static renderModes(parent: Node, w: number, ctx: CollectionPageContext): void {
        GAME_MODES.forEach((mode, i) => {
            const selected = ctx.store.selectedModeId === mode.id;
            const card = A.button(
                parent,
                'Mode_' + mode.id,
                '',
                0,
                -62 - i * 114,
                w,
                98,
                () => {
                    ctx.onSelectMode(mode.id, ctx.store.selectedIslandId);
                    ctx.onNavigate('home');
                },
                selected ? C.yellow : C.white,
                C.ink,
                true,
                { border: selected ? C.cocoa : C.purple, lip: selected ? C.cocoa : C.navy, radius: 20 }
            );
            A.text(card, 'ModeName', MODE_NAMES[mode.id], 0, 20, 22, C.purple, w - 32, L);
            A.text(card, 'ModeDescription', MODE_COPY[mode.id], 0, -16, 13, C.cocoaSoft, w - 32, L, 36);
        });
    }

    public static renderGuide(parent: Node, w: number, ctx: CollectionPageContext): void {
        const steps: [string, string, string][] = [
            ['Lướt và chiếm đảo', 'Kéo ngón tay để đổi hướng. Rời vùng đất, vẽ một vòng rồi quay về để chiếm phần bên trong.', 'map'],
            ['Combo Streak & Kỹ năng', 'Chiếm đất hoặc hạ đối thủ liên tiếp để tăng Combo x1.25→x3 Điểm và nạp đầy thanh Bùng nổ!', 'flame'],
            ['Đoàn tàu & Nâng cấp', 'Hạ đối thủ để nối thêm toa tăng tốc. Dùng Điểm nhận được để nâng cấp sức mạnh vĩnh viễn!', 'train'],
        ];
        const s = steps[ctx.guideStep];
        const card = A.card(parent, 'GuideCard', 0, -196, w, 368, C.white, C.purple, 24, C.navy, -5);
        A.circleBadge(card, 'GuideIcon', s[2], 0, 114, 72, C.yellow, C.cocoa, C.cocoa, C.cocoa);
        A.pill(card, 'GuideStep', `Bước ${ctx.guideStep + 1}/3`, 0, 52, 92, 24, C.purple, C.white, C.purple, '', undefined, undefined, 12);
        A.text(card, 'GuideTitle', s[0], 0, 10, 23, C.purple, w - 32);
        A.text(card, 'GuideBody', s[1], 0, -56, 15, C.cocoaSoft, w - 42, Label.HorizontalAlign.CENTER, 96);
        A.button(
            card,
            'GuideNext',
            ctx.guideStep === 2 ? 'Sẵn sàng!' : 'Tiếp theo',
            0,
            -138,
            w - 36,
            46,
            () => ctx.onAdvanceGuide(),
            C.yellow,
            C.ink,
            true,
            { border: C.cocoa, lip: C.cocoa, radius: 18, fontSize: 18 }
        );
    }
}
