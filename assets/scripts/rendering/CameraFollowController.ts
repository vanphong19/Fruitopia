import { Camera, Node, Vec3, screen, view } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, GameSimulation } from '../core/GameSimulation';

export interface CameraCullBounds {
    halfX: number;
    northZ: number;
    southZ: number;
}

/**
 * Tilted 3D perspective camera (54° pitch, fixed North-up yaw) upgraded for Fruitopia 2.0:
 * - Portrait-aware distance scaling gives mobile portrait players fair horizontal tactical visibility
 * - Dynamic frustum-derived `cullBounds` prevents clipping bots/orbs/trails on wide desktop screens
 * - Tracks fixed-timestep interpolated player pose (`renderAlpha`) for zero micro-stutter
 * - Dynamic speed-boost FOV & distance kick when Wall Surfing or using Speed Orb
 */
export class CameraFollowController {
    public readonly cameraNode: Node;
    public readonly camera: Camera;
    public readonly cullBounds: CameraCullBounds = {
        halfX: 34,
        northZ: -32,
        southZ: 20,
    };

    private _config: IGameConfig;
    private _targetX: number = 0;
    private _targetZ: number = 0;
    private _currentDist: number;
    private _currentFov: number;
    private _initialized: boolean = false;
    private _pitchRad: number;

    constructor(cameraNode: Node, camera: Camera, config: IGameConfig) {
        this.cameraNode = cameraNode;
        this.camera = camera;
        this._config = config;
        this._currentDist = config.CAMERA_BASE_DIST;
        this._currentFov = config.CAMERA_FOV;
        this._pitchRad = (config.CAMERA_PITCH_DEG * Math.PI) / 180;

        camera.projection = Camera.ProjectionType.PERSPECTIVE;
        camera.fov = config.CAMERA_FOV;
        camera.near = 0.5;
        camera.far = 360;
        this.cameraNode.setRotationFromEuler(-config.CAMERA_PITCH_DEG, 0, 0);
        this._updateCullBounds();
    }

    public applyConfig(config: IGameConfig): void {
        this._config = config;
        this._pitchRad = (config.CAMERA_PITCH_DEG * Math.PI) / 180;
        this._updateCullBounds();
    }

    public get targetX(): number {
        return this._targetX;
    }

    public get targetZ(): number {
        return this._targetZ;
    }

    private _getViewportAspect(): number {
        const ws = screen.windowSize;
        if (ws && ws.width > 0 && ws.height > 0) {
            return ws.width / ws.height;
        }
        const vis = view.getVisibleSize();
        if (vis && vis.width > 0 && vis.height > 0) {
            return vis.width / vis.height;
        }
        return 16 / 9;
    }

    private _getPortraitDistMultiplier(): number {
        const aspect = this._getViewportAspect();
        if (aspect >= 1.0) return 1.0;
        // Portrait phones (e.g. 390x844 => aspect ~0.46) zoom out smoothly ~1.31x for fair horizontal visibility
        return Math.max(1.0, Math.min(1.34, 1 / Math.pow(Math.max(0.38, aspect), 0.35)));
    }

    private _updateCullBounds(): void {
        const aspect = Math.max(0.4, Math.min(2.6, this._getViewportAspect()));
        const halfVFov = ((this._currentFov * Math.PI) / 180) * 0.5;
        const tanV = Math.tan(halfVFov);
        const camY = Math.sin(this._pitchRad) * this._currentDist;
        const camZOff = Math.cos(this._pitchRad) * this._currentDist;

        // Ground intersection distance at top (north) and bottom (south) of frustum
        const topAngle = Math.max(0.14, this._pitchRad - halfVFov);
        const botAngle = Math.min(Math.PI * 0.48, this._pitchRad + halfVFov);
        const farGroundZ = camY / Math.tan(topAngle);
        const nearGroundZ = camY / Math.tan(botAngle);
        const farDist = Math.hypot(camY, farGroundZ);
        const farHalfX = farDist * tanV * aspect;

        this.cullBounds.halfX = Math.max(24, farHalfX + 9);
        this.cullBounds.northZ = -Math.max(24, farGroundZ - camZOff + 10);
        this.cullBounds.southZ = Math.max(15, camZOff - nearGroundZ + 9);
    }

    public snapTo(x: number, z: number): void {
        this._targetX = x;
        this._targetZ = z;
        this._currentDist = this._config.CAMERA_BASE_DIST * this._getPortraitDistMultiplier();
        this._currentFov = this._config.CAMERA_FOV;
        this.camera.fov = this._currentFov;
        this._initialized = true;
        this._applyTransform();
        this._updateCullBounds();
    }

    public update(sim: GameSimulation, dt: number, renderAlpha: number = 1.0): void {
        const a = renderAlpha < 0 ? 0 : renderAlpha > 1 ? 1 : renderAlpha;
        const focus = this._pickFocusTarget(sim);
        const desiredX = focus ? focus.prevX + (focus.x - focus.prevX) * a : 0;
        const desiredZ = focus ? focus.prevZ + (focus.z - focus.prevZ) * a : 0;

        const pct = sim.player && sim.player.alive ? sim.player.territoryPercent : 0;
        const zoomFactor = Math.min(1, pct / 40);
        const isBoosted = Boolean(
            sim.player && sim.player.alive && (sim.player.wallBoosting || sim.player.speedOrbTimer > 0)
        );
        const boostDistBonus = isBoosted ? 1.35 : 0;
        const baseDesired =
            this._config.CAMERA_BASE_DIST + zoomFactor * this._config.CAMERA_MAX_ZOOM_BONUS + boostDistBonus;
        const desiredDist = baseDesired * this._getPortraitDistMultiplier();
        const desiredFov = this._config.CAMERA_FOV + (isBoosted ? 3.2 : 0);

        if (!this._initialized) {
            this._targetX = desiredX;
            this._targetZ = desiredZ;
            this._currentDist = desiredDist;
            this._currentFov = desiredFov;
            this._initialized = true;
        } else {
            const alpha = 1 - Math.exp(-this._config.CAMERA_FOLLOW_DAMPING * dt);
            this._targetX += (desiredX - this._targetX) * alpha;
            this._targetZ += (desiredZ - this._targetZ) * alpha;
            const zoomAlpha = 1 - Math.exp(-4.5 * dt);
            this._currentDist += (desiredDist - this._currentDist) * zoomAlpha;
            this._currentFov += (desiredFov - this._currentFov) * zoomAlpha;
        }

        if (Math.abs(this.camera.fov - this._currentFov) > 0.02) {
            this.camera.fov = this._currentFov;
        }
        this._applyTransform();
        this._updateCullBounds();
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
