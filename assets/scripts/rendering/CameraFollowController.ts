import { Camera, Node, Vec3 } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, GameSimulation } from '../core/GameSimulation';

/**
 * Tilted 3D perspective camera (54° pitch, fixed North-up yaw) matching Color Path.io's
 * clean tabletop framing, upgraded with smooth exponential follow damping and subtle zoom-out
 * as the player's territory grows.
 */
export class CameraFollowController {
    public readonly cameraNode: Node;
    public readonly camera: Camera;

    private readonly _config: IGameConfig;
    private _targetX: number = 0;
    private _targetZ: number = 0;
    private _currentDist: number;
    private _initialized: boolean = false;
    private _pitchRad: number;

    constructor(cameraNode: Node, camera: Camera, config: IGameConfig) {
        this.cameraNode = cameraNode;
        this.camera = camera;
        this._config = config;
        this._currentDist = config.CAMERA_BASE_DIST;
        this._pitchRad = (config.CAMERA_PITCH_DEG * Math.PI) / 180;

        camera.projection = Camera.ProjectionType.PERSPECTIVE;
        camera.fov = config.CAMERA_FOV;
        camera.near = 0.5;
        camera.far = 360;
        this.cameraNode.setRotationFromEuler(-config.CAMERA_PITCH_DEG, 0, 0);
    }

    public get targetX(): number {
        return this._targetX;
    }

    public get targetZ(): number {
        return this._targetZ;
    }

    public snapTo(x: number, z: number): void {
        this._targetX = x;
        this._targetZ = z;
        this._currentDist = this._config.CAMERA_BASE_DIST;
        this._initialized = true;
        this._applyTransform();
    }

    public update(sim: GameSimulation, dt: number): void {
        const focus = this._pickFocusTarget(sim);
        const desiredX = focus ? focus.x : 0;
        const desiredZ = focus ? focus.z : 0;

        // Mild zoom-out as player grows (0%..40% -> +0..MAX_ZOOM_BONUS)
        const pct = sim.player && sim.player.alive ? sim.player.territoryPercent : 0;
        const zoomFactor = Math.min(1, pct / 40);
        const desiredDist = this._config.CAMERA_BASE_DIST + zoomFactor * this._config.CAMERA_MAX_ZOOM_BONUS;

        if (!this._initialized) {
            this._targetX = desiredX;
            this._targetZ = desiredZ;
            this._currentDist = desiredDist;
            this._initialized = true;
        } else {
            const alpha = 1 - Math.exp(-this._config.CAMERA_FOLLOW_DAMPING * dt);
            this._targetX += (desiredX - this._targetX) * alpha;
            this._targetZ += (desiredZ - this._targetZ) * alpha;
            this._currentDist += (desiredDist - this._currentDist) * (1 - Math.exp(-3.0 * dt));
        }

        this._applyTransform();
    }

    public worldToScreen(worldPos: Vec3, out: Vec3): Vec3 {
        return this.camera.worldToScreen(worldPos, out);
    }

    private _pickFocusTarget(sim: GameSimulation): ContestantState | null {
        if (sim.player && sim.player.alive) return sim.player;
        for (let i = 0; i < sim.contestants.length; i++) {
            if (sim.contestants[i].alive) return sim.contestants[i];
        }
        return null;
    }

    private _applyTransform(): void {
        const camY = Math.sin(this._pitchRad) * this._currentDist;
        const camZOff = Math.cos(this._pitchRad) * this._currentDist;
        this.cameraNode.setPosition(this._targetX, camY, this._targetZ + camZOff);
    }
}
