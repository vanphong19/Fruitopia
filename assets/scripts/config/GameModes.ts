import { ArenaShapeId } from './ArenaShapes';
import { GameConfig, IGameConfig } from './GameConfig';

export type GameModeId = 'classic' | 'small_map' | 'fast_speed' | 'teams' | 'islands';

export interface GameModeDef {
    readonly id: GameModeId;
    readonly name: string;
    readonly shortName: string;
    readonly badge: string;
    readonly description: string;
    readonly accentHex: string;
    readonly defaultShape: ArenaShapeId;
    readonly usesIslandSelector: boolean;
}

export const GAME_MODES: readonly GameModeDef[] = [
    {
        id: 'classic',
        name: 'Classic Arena',
        shortName: 'CLASSIC',
        badge: 'POPULAR',
        description: 'Standard juicy circular arena with 8 rivals & wall-boost surfing.',
        accentHex: '#3B82F6',
        defaultShape: 'circle',
        usesIslandSelector: false,
    },
    {
        id: 'small_map',
        name: 'Small Map Blitz',
        shortName: 'SMALL MAP',
        badge: 'ACTION',
        description: 'Compact high-intensity arena with constant close-range slicing!',
        accentHex: '#F97316',
        defaultShape: 'circle',
        usesIslandSelector: false,
    },
    {
        id: 'fast_speed',
        name: 'Fast Speed Turbo',
        shortName: 'FAST SPEED',
        badge: 'TURBO',
        description: '1.38x blazing speed & ultra-snappy turns for reflex masters!',
        accentHex: '#EAB308',
        defaultShape: 'circle',
        usesIslandSelector: false,
    },
    {
        id: 'teams',
        name: 'Team Squads',
        shortName: 'TEAMS',
        badge: '2 SQUADS',
        description: 'Berry Squad vs Ocean Squad — share territory with teammates & dominate!',
        accentHex: '#EC4899',
        defaultShape: 'circle',
        usesIslandSelector: false,
    },
    {
        id: 'islands',
        name: 'Fruit Islands',
        shortName: 'ISLANDS',
        badge: 'WORLD',
        description: 'Conquer custom shaped fruit islands with curvy coastal wall boosts!',
        accentHex: '#22C55E',
        defaultShape: 'starfruit',
        usesIslandSelector: true,
    },
];

export function getGameModeById(id: GameModeId): GameModeDef {
    for (let i = 0; i < GAME_MODES.length; i++) {
        if (GAME_MODES[i].id === id) return GAME_MODES[i];
    }
    return GAME_MODES[0];
}

export function getProgressKey(modeId: GameModeId, islandId: ArenaShapeId): string {
    return modeId === 'islands' ? `island:${islandId}` : modeId;
}

export function buildModeConfig(
    modeId: GameModeId,
    islandShape: ArenaShapeId = 'starfruit',
    options?: {
        startBigger?: boolean;
        textureRes?: number;
        baseConfig?: IGameConfig;
    }
): IGameConfig {
    const base = options?.baseConfig ?? GameConfig;
    // Player-only starting perks are applied by GameSimulation, never to bot bases.
    const startMult = 1.0;
    const textureRes = options?.textureRes ?? base.TEXTURE_RES;

    let arenaRadiusCells = base.ARENA_RADIUS_CELLS;
    let moveSpeed = base.MOVE_SPEED;
    let turnRate = base.TURN_RATE_RAD;
    let botCount = base.BOT_COUNT;
    let teamCount = 0;
    let shape: ArenaShapeId = islandShape;
    let startBaseCells = Math.round(base.START_BASE_RADIUS_CELLS * startMult);
    let wallBoostCells = base.WALL_BOOST_CELLS;

    if (modeId === 'small_map') {
        arenaRadiusCells = 96;
        moveSpeed = 7.9;
        turnRate = 6.2;
        botCount = 7;
        startBaseCells = Math.round(10 * startMult);
        wallBoostCells = 7;
    } else if (modeId === 'fast_speed') {
        moveSpeed = 10.2;
        turnRate = 7.6;
        botCount = 8;
        wallBoostCells = 9;
    } else if (modeId === 'teams') {
        teamCount = 2;
        botCount = 7; // 4 vs 4 balanced squads (player + 3 teammates vs 4 rivals)
        arenaRadiusCells = 142;
    } else if (modeId === 'islands') {
        shape = islandShape;
        arenaRadiusCells = 146;
        botCount = 7;
        wallBoostCells = 9;
    }

    return {
        ...base,
        ARENA_RADIUS_CELLS: arenaRadiusCells,
        ARENA_RADIUS_WORLD: arenaRadiusCells * base.CELL_WORLD_SIZE,
        ARENA_SHAPE: shape,
        MOVE_SPEED: moveSpeed,
        TURN_RATE_RAD: turnRate,
        BOT_COUNT: botCount,
        TEAM_COUNT: teamCount,
        START_BASE_RADIUS_CELLS: startBaseCells,
        WALL_BOOST_CELLS: wallBoostCells,
        TEXTURE_RES: textureRes,
    };
}
