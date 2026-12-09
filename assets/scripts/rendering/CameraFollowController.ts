import { Camera, Node, Vec3, screen, view } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, GameSimulation } from '../core/GameSimulation';
import { normalizeAngle, shortestAngleDelta } from '../core/MathUtils';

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
    private _lookAheadX: number = 0;
    private _lookAheadZ: number = 0;
    private _panOffsetX: number = 0;
    private _panOffsetZ: number = 0;
    private _lastFocusId: number = -1;
    private _currentDist: number;
    private _currentFov: number;
    private _impactPulse: number = 0;
    private _lastCullDist: number = -1;
    private _lastCullFov: number = -1;
    private _lastCullAspect: number = -1;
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
        this._lookAheadX = 0;
        this._lookAheadZ = 0;
        this._panOffsetX = 0;
        this._panOffsetZ = 0;
        this._lastFocusId = -1;
        this._impactPulse = 0;
        this._currentDist = this._config.CAMERA_BASE_DIST * this._getPortraitDistMultiplier();
        this._currentFov = this._config.CAMERA_FOV;
        this.camera.fov = this._currentFov;
        this._initialized = true;
        this._applyTransform();
        this._updateCullBounds();
    }

    /** Subtle damped zoom pulse on big territory captures, eliminations, or Fruit Surge activation. */
    public triggerImpactPulse(strength: number = 1.0): void {
        this._impactPulse = Math.min(1.4, Math.max(this._impactPulse, strength));
    }

    public update(sim: GameSimulation, dt: number, renderAlpha: number = 1.0): void {
        const safeDt = Math.min(0.05, Math.max(0.001, dt));
        const a = renderAlpha < 0 ? 0 : renderAlpha > 1 ? 1 : renderAlpha;
        const focus = this._pickFocusTarget(sim);
        const focusId = focus ? focus.id : -1;
        const baseX = focus ? focus.prevX + (focus.x - focus.prevX) * a : 0;
        const baseZ = focus ? focus.prevZ + (focus.z - focus.prevZ) * a : 0;

        // Smooth velocity look-ahead using interpolated heading angle (zero discrete tick snap!)
        let wantAheadX = 0;
        let wantAheadZ = 0;
        if (focus && sim.phase === 'PLAYING') {
            const rAngle = normalizeAngle(focus.prevAngle + shortestAngleDelta(focus.prevAngle, focus.angle) * a);
            wantAheadX = Math.cos(rAngle) * 1.15;
            wantAheadZ = Math.sin(rAngle) * 1.15;
        }
        const aheadAlpha = 1 - Math.exp(-5.5 * safeDt);
        this._lookAheadX += (wantAheadX - this._lookAheadX) * aheadAlpha;
        this._lookAheadZ += (wantAheadZ - this._lookAheadZ) * aheadAlpha;
        const desiredX = baseX + this._lookAheadX;
        const desiredZ = baseZ + this._lookAheadZ;

        if (this._impactPulse > 0.005) {
            this._impactPulse *= Math.exp(-8.5 * safeDt);
        } else {
            this._impactPulse = 0;
        }

        const pct = sim.player && sim.player.alive ? sim.player.territoryPercent : 0;
        const zoomFactor = Math.min(1, pct / 40);
        const isBoosted = Boolean(
            sim.player && sim.player.alive && (sim.player.wallBoosting || sim.player.speedOrbTimer > 0)
        );
        const boostDistBonus = isBoosted ? 1.35 : 0;
        const baseDesired =
            this._config.CAMERA_BASE_DIST + zoomFactor * this._config.CAMERA_MAX_ZOOM_BONUS + boostDistBonus;
        const desiredDist = baseDesired * this._getPortraitDistMultiplier();
        const desiredFov = this._config.CAMERA_FOV + (isBoosted ? 3.0 : 0) + this._impactPulse * 1.05;

        if (!this._initialized) {
            this._targetX = desiredX;
            this._targetZ = desiredZ;
            this._panOffsetX = 0;
            this._panOffsetZ = 0;
            this._lastFocusId = focusId;
            this._currentDist = desiredDist;
            this._currentFov = desiredFov;
            this._initialized = true;
        } else {
            // Smoothly absorb focus switches (e.g., attract mode target change) while staying 100%
            // phase-locked to the interpolated player pose during gameplay (zero micro-jiggle!)
            if (focusId !== this._lastFocusId) {
                this._panOffsetX = this._targetX - desiredX;
                this._panOffsetZ = this._targetZ - desiredZ;
                this._lastFocusId = focusId;
            }
            if (Math.abs(this._panOffsetX) > 0.001 || Math.abs(this._panOffsetZ) > 0.001) {
                const panDecay = Math.exp(-14 * safeDt);
                this._panOffsetX *= panDecay;
                this._panOffsetZ *= panDecay;
            } else {
                this._panOffsetX = 0;
                this._panOffsetZ = 0;
            }
            this._targetX = desiredX + this._panOffsetX;
            this._targetZ = desiredZ + this._panOffsetZ;

            const zoomAlpha = 1 - Math.exp(-5.2 * safeDt);
            this._currentDist += (desiredDist - this._currentDist) * zoomAlpha;
            this._currentFov += (desiredFov - this._currentFov) * zoomAlpha;
        }

        if (Math.abs(this.camera.fov - this._currentFov) > 0.02) {
            this.camera.fov = this._currentFov;
        }
        this._applyTransform();
        const aspect = this._getViewportAspect();
        if (
            Math.abs(this._currentDist - this._lastCullDist) > 0.05 ||
            Math.abs(this._currentFov - this._lastCullFov) > 0.05 ||
            Math.abs(aspect - this._lastCullAspect) > 0.005
        ) {
            this._lastCullDist = this._currentDist;
            this._lastCullFov = this._currentFov;
            this._lastCullAspect = aspect;
            this._updateCullBounds();
        }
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
