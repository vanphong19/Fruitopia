import {
    Color,
    DirectionalLight,
    EffectAsset,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    gfx,
    primitives,
    utils,
} from 'cc';
import { ArenaShapeId, getArenaShapeMeta, sampleArenaBoundaryPoints } from '../config/ArenaShapes';
import { IGameConfig } from '../config/GameConfig';

/**
 * Paper.io 2-inspired bright tropical ocean 3D environment:
 * - Warm sunlit DirectionalLight + soft fill
 * - Vibrant ocean-blue backdrop plane
 * - Dynamically rebuilt shaped 3D island pedestal, water foam halo, and glowing double coastline border
 *   supporting Circle, Starfruit Atoll, Citrus Crescent, and Twin Lagoon arenas!
 */
export class ArenaEnvironment {
    public readonly root: Node;
    private readonly _staticMeshes: Mesh[] = [];
    private readonly _dynamicMeshes: Mesh[] = [];
    private readonly _materials: Material[] = [];
    private readonly _islandRoot: Node;

    private readonly _foamMat: Material;
    private readonly _pedestalMat: Material;
    private readonly _rimMat: Material;
    private readonly _trimMat: Material;

    private _currentShape: ArenaShapeId | null = null;
    private _currentRadius: number = -1;

    constructor(parent: Node, config: IGameConfig) {
        this.root = new Node('ArenaEnvironment');
        parent.addChild(this.root);

        this._setupLighting();
        this._createOceanBackdrop(config);

        this._foamMat = this._createUnlitColorMaterial(new Color(142, 232, 255, 255));
        this._pedestalMat = this._createLitColorMaterial(new Color(72, 168, 238, 255), 0.62);
        this._rimMat = this._createLitColorMaterial(
            config.LETHAL_BOUNDARY ? new Color(242, 82, 94, 255) : new Color(92, 206, 255, 255),
            0.38
        );
        this._trimMat = this._createUnlitColorMaterial(new Color(240, 252, 255, 255));

        this._islandRoot = new Node('ShapedIslandRoot');
        this.root.addChild(this._islandRoot);
        this.rebuildForConfig(config);
    }

    public rebuildForConfig(config: IGameConfig): void {
        const shape = config.ARENA_SHAPE || 'circle';
        if (this._currentShape === shape && Math.abs(this._currentRadius - config.ARENA_RADIUS_WORLD) < 1e-3) {
            return;
        }
        this._currentShape = shape;
        this._currentRadius = config.ARENA_RADIUS_WORLD;

        // Clean up previous shape meshes & child nodes
        for (const m of this._dynamicMeshes) m.destroy();
        this._dynamicMeshes.length = 0;
        const oldChildren = this._islandRoot.children.slice();
        for (let i = 0; i < oldChildren.length; i++) {
            if (oldChildren[i].isValid) oldChildren[i].destroy();
        }

        const r = config.ARENA_RADIUS_WORLD;
        const boundary = sampleArenaBoundaryPoints(shape, r, 96);
        const meta = getArenaShapeMeta(shape);
        const cx = meta.starCenterX * r;
        const cz = meta.starCenterZ * r;

        // 1. Soft ocean foam halo slightly wider than island coastline
        const foamMesh = this._createPolygonRibbon(boundary, cx, cz, 0.7, 3.4, -1.52);
        this._dynamicMeshes.push(foamMesh);
        const foamNode = new Node('WaterFoamHalo');
        const foamMr = foamNode.addComponent(MeshRenderer);
        foamMr.mesh = foamMesh;
        foamMr.setMaterial(this._foamMat, 0);
        this._islandRoot.addChild(foamNode);

        // 2. Extruded 3D island cliff skirt underneath the playable landmass
        const skirtMesh = this._createPolygonSkirt(boundary, cx, cz, 0.35, 1.05, -0.02, -1.58);
        this._dynamicMeshes.push(skirtMesh);
        const skirtNode = new Node('ArenaIslandSkirt');
        const skirtMr = skirtNode.addComponent(MeshRenderer);
        skirtMr.mesh = skirtMesh;
        skirtMr.setMaterial(this._pedestalMat, 0);
        this._islandRoot.addChild(skirtNode);

        // 3. Raised luminous ocean border rim hugging the coastline (visual cue for Wall-Boost rim!)
        const rimMesh = this._createPolygonRibbon(boundary, cx, cz, -0.06, 0.78, 0.06);
        this._dynamicMeshes.push(rimMesh);
        const rimNode = new Node('ArenaCoastRim');
        const rimMr = rimNode.addComponent(MeshRenderer);
        rimMr.mesh = rimMesh;
        rimMr.setMaterial(this._rimMat, 0);
        this._islandRoot.addChild(rimNode);

        // 4. Crisp glossy white inner trim line right along the playable wall edge
        const trimMesh = this._createPolygonRibbon(boundary, cx, cz, -0.18, 0.14, 0.03);
        this._dynamicMeshes.push(trimMesh);
        const trimNode = new Node('ArenaInnerTrim');
        const trimMr = trimNode.addComponent(MeshRenderer);
        trimMr.mesh = trimMesh;
        trimMr.setMaterial(this._trimMat, 0);
        this._islandRoot.addChild(trimNode);
    }

    private _setupLighting(): void {
        const keyLightNode = new Node('SunDirectionalLight');
        keyLightNode.setRotationFromEuler(-54, 28, 0);
        const keyLight = keyLightNode.addComponent(DirectionalLight);
        keyLight.color = new Color(255, 250, 240, 255);
        keyLight.illuminance = 1.55;
        this.root.addChild(keyLightNode);

        const fillLightNode = new Node('FillDirectionalLight');
        fillLightNode.setRotationFromEuler(-36, -145, 0);
        const fillLight = fillLightNode.addComponent(DirectionalLight);
        fillLight.color = new Color(224, 242, 255, 255);
        fillLight.illuminance = 0.58;
        this.root.addChild(fillLightNode);
    }

    private _createOceanBackdrop(config: IGameConfig): void {
        const span = config.WORLD_SIZE * 4.5;
        const planeGeo = primitives.plane({ width: span, length: span, widthSegments: 1, lengthSegments: 1 });
        const mesh = utils.MeshUtils.createMesh(planeGeo);
        this._staticMeshes.push(mesh);

        const mat = this._createUnlitColorMaterial(new Color(52, 184, 248, 255));
        const node = new Node('BackdropWater');
        node.setPosition(0, -1.65, 0);
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setMaterial(mat, 0);
        this.root.addChild(node);
    }

    private _computeOutwardNormal(pts: readonly { x: number; z: number }[], i: number, cx: number, cz: number): { nx: number; nz: number } {
        const n = pts.length;
        const prev = pts[(i - 1 + n) % n];
        const next = pts[(i + 1) % n];
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        // Two perpendicular candidates; pick the one pointing away from interior star-center
        let nx = tz;
        let nz = -tx;
        const len = Math.hypot(nx, nz);
        if (len > 1e-5) {
            nx /= len;
            nz /= len;
        } else {
            const rx = pts[i].x - cx;
            const rz = pts[i].z - cz;
            const rl = Math.hypot(rx, rz) || 1;
            return { nx: rx / rl, nz: rz / rl };
        }
        const toPtX = pts[i].x - cx;
        const toPtZ = pts[i].z - cz;
        if (nx * toPtX + nz * toPtZ < 0) {
            nx = -nx;
            nz = -nz;
        }
        return { nx, nz };
    }

    private _createPolygonRibbon(
        pts: readonly { x: number; z: number }[],
        cx: number,
        cz: number,
        innerOffset: number,
        outerOffset: number,
        y: number
    ): Mesh {
        const n = pts.length;
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i <= n; i++) {
            const idx = i % n;
            const pt = pts[idx];
            const out = this._computeOutwardNormal(pts, idx, cx, cz);
            positions.push(pt.x + out.nx * innerOffset, y, pt.z + out.nz * innerOffset);
            normals.push(0, 1, 0);
            uvs.push(i / n, 0);

            positions.push(pt.x + out.nx * outerOffset, y, pt.z + out.nz * outerOffset);
            normals.push(0, 1, 0);
            uvs.push(i / n, 1);
        }

        for (let i = 0; i < n; i++) {
            const a = i * 2;
            const b = a + 1;
            const c = a + 2;
            const d = a + 3;
            indices.push(a, c, b);
            indices.push(b, c, d);
        }

        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _createPolygonSkirt(
        pts: readonly { x: number; z: number }[],
        cx: number,
        cz: number,
        topOffset: number,
        botOffset: number,
        topY: number,
        botY: number
    ): Mesh {
        const n = pts.length;
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i <= n; i++) {
            const idx = i % n;
            const pt = pts[idx];
            const out = this._computeOutwardNormal(pts, idx, cx, cz);
            positions.push(pt.x + out.nx * topOffset, topY, pt.z + out.nz * topOffset);
            normals.push(out.nx, 0.25, out.nz);
            uvs.push(i / n, 0);

            positions.push(pt.x + out.nx * botOffset, botY, pt.z + out.nz * botOffset);
            normals.push(out.nx, 0.25, out.nz);
            uvs.push(i / n, 1);
        }

        for (let i = 0; i < n; i++) {
            const a = i * 2;
            const b = a + 1;
            const c = a + 2;
            const d = a + 3;
            // Outward-facing CCW winding so the extruded island cliff skirt faces camera cleanly
            indices.push(a, c, b);
            indices.push(b, c, d);
        }

        return utils.MeshUtils.createMesh({
            positions,
            normals,
            uvs,
            indices,
            primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
        });
    }

    private _createUnlitColorMaterial(color: Color): Material {
        const mat = new Material();
        mat.initialize({ effectName: 'builtin-unlit' });
        mat.setProperty('mainColor', color);
        this._materials.push(mat);
        return mat;
    }

    private _createLitColorMaterial(color: Color, roughness: number): Material {
        const mat = new Material();
        if (EffectAsset.get('builtin-standard')) {
            mat.initialize({ effectName: 'builtin-standard' });
            mat.setProperty('albedo', color);
            mat.setProperty('metallic', 0.04);
            mat.setProperty('roughness', roughness);
        } else {
            mat.initialize({ effectName: 'builtin-unlit' });
            mat.setProperty('mainColor', color);
        }
        this._materials.push(mat);
        return mat;
    }

    public destroy(): void {
        for (const m of this._staticMeshes) m.destroy();
        for (const m of this._dynamicMeshes) m.destroy();
        for (const mat of this._materials) mat.destroy();
        this._staticMeshes.length = 0;
        this._dynamicMeshes.length = 0;
        this._materials.length = 0;
        if (this.root.isValid) this.root.destroy();
    }
}
