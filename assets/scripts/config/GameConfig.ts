import { ArenaShapeId } from './ArenaShapes';

export interface IGameConfig {
    readonly GRID_SIZE: number;
    readonly ARENA_RADIUS_CELLS: number;
    readonly CELL_WORLD_SIZE: number;
    readonly WORLD_SIZE: number;
    readonly ARENA_RADIUS_WORLD: number;
    readonly ARENA_SHAPE: ArenaShapeId;

    readonly MOVE_SPEED: number;
    readonly TURN_RATE_RAD: number;
    readonly CHARACTER_RADIUS: number;
    readonly TRAIL_HALF_WIDTH: number;
    readonly TRAIL_POINT_STEP: number;

    readonly START_BASE_RADIUS_CELLS: number;
    readonly SELF_TRAIL_GRACE_CELLS: number;
    readonly LETHAL_SELF_TRAIL: boolean;
    readonly BOT_COUNT: number;
    readonly BOT_RESPAWN_DELAY: number;
    readonly VICTORY_PERCENT: number;
    readonly LETHAL_BOUNDARY: boolean;

    // Fruitopia 2.0: Wall-Edge Speed Boost ("Wall Surfing")
    readonly WALL_BOOST_CELLS: number;
    readonly WALL_BOOST_MULTIPLIER: number;
    readonly WALL_BOOST_RAMP_UP: number;
    readonly WALL_BOOST_RAMP_DOWN: number;

    // Fruitopia 2.0: Teams & Power-Up Orbs
    readonly TEAM_COUNT: number;
    readonly ORBS_ENABLED: boolean;
    readonly ORB_MAX_COUNT: number;
    readonly ORB_SPAWN_INTERVAL: number;
    readonly ORB_PICKUP_RADIUS: number;

    readonly CAMERA_FOV: number;
    readonly CAMERA_PITCH_DEG: number;
    readonly CAMERA_BASE_DIST: number;
    readonly CAMERA_MAX_ZOOM_BONUS: number;
    readonly CAMERA_FOLLOW_DAMPING: number;

    readonly TEXTURE_RES: number;
    readonly MINIMAP_RES: number;
}

const GRID_SIZE = 320;
const ARENA_RADIUS_CELLS = 150;
const CELL_WORLD_SIZE = 0.35;

export const GameConfig: IGameConfig = {
    GRID_SIZE,
    ARENA_RADIUS_CELLS,
    CELL_WORLD_SIZE,
    WORLD_SIZE: GRID_SIZE * CELL_WORLD_SIZE,
    ARENA_RADIUS_WORLD: ARENA_RADIUS_CELLS * CELL_WORLD_SIZE,
    ARENA_SHAPE: 'circle',

    MOVE_SPEED: 7.4,
    TURN_RATE_RAD: 5.6,
    CHARACTER_RADIUS: 0.56,
    TRAIL_HALF_WIDTH: 0.35,
    TRAIL_POINT_STEP: 0.24,

    START_BASE_RADIUS_CELLS: 12,
    SELF_TRAIL_GRACE_CELLS: 12,
    LETHAL_SELF_TRAIL: false,
    BOT_COUNT: 8,
    BOT_RESPAWN_DELAY: 3.5,
    VICTORY_PERCENT: 95.0,
    LETHAL_BOUNDARY: false,

    WALL_BOOST_CELLS: 8,
    WALL_BOOST_MULTIPLIER: 1.32,
    WALL_BOOST_RAMP_UP: 6.5,
    WALL_BOOST_RAMP_DOWN: 4.0,

    TEAM_COUNT: 0,
    ORBS_ENABLED: true,
    ORB_MAX_COUNT: 5,
    ORB_SPAWN_INTERVAL: 5.0,
    ORB_PICKUP_RADIUS: 1.05,

    CAMERA_FOV: 46,
    CAMERA_PITCH_DEG: 54,
    CAMERA_BASE_DIST: 21.5,
    CAMERA_MAX_ZOOM_BONUS: 5.5,
    CAMERA_FOLLOW_DAMPING: 12.0,

    TEXTURE_RES: 1024,
    MINIMAP_RES: 128,
};
