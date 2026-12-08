import { Color, Material, Mesh, MeshRenderer, Node, gfx, utils } from 'cc';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState, Vec2XZ } from '../core/GameSimulation';

interface TrailSlot {
    themeId: string;
    outerNode: Node;
    outerMr: MeshRenderer;
    outerMat: Material;
    outerMesh: Mesh | null;
    glossNode: Node;
    glossMr: MeshRenderer;
    glossMat: Material;
    glossMesh: Mesh | null;
    lastPointCount: number;
    lastHeadX: number;
    lastHeadZ: number;
}

/**
 * Renders smooth glossy 3D fruit-juice trail ribbons strictly ABOVE territory tops (y = 0.08),
 * guaranteeing trails remain clearly readable even while raiding across enemy turf.
 * Uses 1 pooled ribbon + 1 white glossy center streak per contestant (zero per-cell nodes!).
 */
export class TrailRenderer {
    public readonly root: Node;
    private readonly _config: IGameConfig;
    private readonly _slots: Map<number, TrailSlot> = new Map();

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
        this.root = new Node('JuiceTrailsRoot');
        parent.addChild(this.root);
    }

    public sync(contestants: readonly ContestantState[]): void {
        const aliveIds = new Set<number>();

        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            aliveIds.add(c.id);

            let slot = this._slots.get(c.id);
            if (!slot) {
                slot = this._createSlot(c);
                this._slots.set(c.id, slot);
            } else if (slot.themeId !== c.theme.id) {
                slot.themeId = c.theme.id;
                const tc = c.theme.trailColor;
                slot.outerMat.setProperty('mainColor', new Color(tc.r, tc.g, tc.b, 215));
                slot.lastPointCount = 0;
            }

            if (!c.alive || !c.outside || c.trailPoints.length < 1) {
                slot.outerNode.active = false;
                slot.glossNode.active = false;
                slot.lastPointCount = 0;
                continue;
            }

            // Update ribbon only when trail grew or head moved meaningfully
            const movedSq = (c.x - slot.lastHeadX) ** 2 + (c.z - slot.lastHeadZ) ** 2;
            if (slot.lastPointCount !== c.trailPoints.length || movedSq > 0.008) {
                this._rebuildSlotMeshes(slot, c);
                slot.lastPointCount = c.trailPoints.length;
                slot.lastHeadX = c.x;
                slot.lastHeadZ = c.z;
            }

            slot.outerNode.active = true;
            slot.glossNode.active = true;
        }

        // Hide slots belonging to contestants removed after a match reset
        this._slots.forEach((slot, id) => {
            if (!aliveIds.has(id)) {
                slot.outerNode.active = false;
                slot.glossNode.active = false;
                slot.lastPointCount = 0;
            }
        });
    }

    public reset(): void {
        this._slots.forEach((slot) => {
            if (slot.outerMesh) slot.outerMesh.destroy();
            if (slot.glossMesh) slot.glossMesh.destroy();
            slot.outerMat.destroy();
            slot.glossMat.destroy();
            if (slot.outerNode.isValid) slot.outerNode.destroy();
            if (slot.glossNode.isValid) slot.glossNode.destroy();
        });
        this._slots.clear();
    }

    private _createSlot(c: ContestantState): TrailSlot {
        const outerNode = new Node(`TrailOuter_${c.id}`);
        const outerMr = outerNode.addComponent(MeshRenderer);
        const outerMat = new Material();
        outerMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1, // transparent
        });
        const tc = c.theme.trailColor;
        outerMat.setProperty('mainColor', new Color(tc.r, tc.g, tc.b, 215));
        outerMr.setMaterial(outerMat, 0);
        outerNode.active = false;
        this.root.addChild(outerNode);

        // Crisp glossy white juice sheen down center of ribbon (Moodboard "vệt nước ép")
        const glossNode = new Node(`TrailGloss_${c.id}`);
        const glossMr = glossNode.addComponent(MeshRenderer);
        const glossMat = new Material();
        glossMat.initialize({
            effectName: 'builtin-unlit',
            technique: 1, // transparent
        });
        glossMat.setProperty('mainColor', new Color(255, 255, 255, 130));
        glossMr.setMaterial(glossMat, 0);
        glossNode.active = false;
        this.root.addChild(glossNode);

        return {
            themeId: c.theme.id,
            outerNode,
            outerMr,
            outerMat,
            outerMesh: null,
            glossNode,
            glossMr,
            glossMat,
            glossMesh: null,
            lastPointCount: 0,
            lastHeadX: 0,
            lastHeadZ: 0,
        };
    }

    private _rebuildSlotMeshes(slot: TrailSlot, c: ContestantState): void {
        const pts: Vec2XZ[] = c.trailPoints.slice();
        const last = pts[pts.length - 1];
        if (!last || (c.x - last.x) ** 2 + (c.z - last.z) ** 2 > 0.002) {
            pts.push({ x: c.x, z: c.z });
        }
        if (pts.length < 2) return;

        const newOuter = this._buildRibbonMesh(pts, this._config.TRAIL_HALF_WIDTH, 0.075);
        const newGloss = this._buildRibbonMesh(pts, this._config.TRAIL_HALF_WIDTH * 0.34, 0.092);

        const prevOuter = slot.outerMesh;
        const prevGloss = slot.glossMesh;
        slot.outerMesh = newOuter;
        slot.glossMesh = newGloss;
        slot.outerMr.mesh = newOuter;
        slot.glossMr.mesh = newGloss;
        if (prevOuter) prevOuter.destroy();
        if (prevGloss) prevGloss.destroy();
    }

    private _buildRibbonMesh(pts: readonly Vec2XZ[], halfWidth: number, y: number): Mesh {
        const n = pts.length;
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i < n; i++) {
            const prev = pts[Math.max(0, i - 1)];
            const next = pts[Math.min(n - 1, i + 1)];
            let dx = next.x - prev.x;
            let dz = next.z - prev.z;
            const len = Math.hypot(dx, dz);
            if (len > 1e-5) {
                dx /= len;
                dz /= len;
            } else {
                dx = 1;
                dz = 0;
            }

            // Perpendicular vector on XZ plane (left / right of travel)
            const px = -dz * halfWidth;
            const pz = dx * halfWidth;
            const vCoord = i / (n - 1);

            positions.push(pts[i].x + px, y, pts[i].z + pz);
            normals.push(0, 1, 0);
            uvs.push(0, vCoord);

            positions.push(pts[i].x - px, y, pts[i].z - pz);
            normals.push(0, 1, 0);
            uvs.push(1, vCoord);
        }

        for (let i = 0; i < n - 1; i++) {
            const a = i * 2;
            const b = a + 1;
            const c = a + 2;
            const d = a + 3;
            // Double-sided or +Y upward winding
            indices.push(a, c, b);
            indices.push(b, c, d);
            indices.push(a, b, c);
            indices.push(b, d, c);
        }

        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    public destroy(): void {
        this.reset();
        if (this.root.isValid) this.root.destroy();
    }
}
