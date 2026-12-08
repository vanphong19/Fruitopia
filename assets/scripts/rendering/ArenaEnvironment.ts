import {
    Color,
    DirectionalLight,
    EffectAsset,
    Material,
    Mesh,
    MeshRenderer,
    Node,
    Quat,
    Vec3,
    gfx,
    primitives,
    utils,
} from 'cc';
import { IGameConfig } from '../config/GameConfig';

/**
 * Programmatically builds the bright casual 3D tabletop environment:
 * - Warm sunlit DirectionalLight
 * - Pastel sky/water backdrop plane far below arena (zero fruit color clash)
 * - Raised circular 3D warm-wood arena island rim & outer bevel collar
 */
export class ArenaEnvironment {
    public readonly root: Node;
    private readonly _meshes: Mesh[] = [];
    private readonly _materials: Material[] = [];

    constructor(parent: Node, config: IGameConfig) {
        this.root = new Node('ArenaEnvironment');
        parent.addChild(this.root);

        this._setupLighting();
        this._createBackdrop(config);
        this._createArenaBaseAndRim(config);
    }

    private _setupLighting(): void {
        const keyLightNode = new Node('SunDirectionalLight');
        keyLightNode.setRotationFromEuler(-54, 28, 0);
        const keyLight = keyLightNode.addComponent(DirectionalLight);
        keyLight.color = new Color(255, 250, 240, 255);
        // Scene uses LDR lighting (_useHDR = false) so illuminance operates in 0..3 range
        keyLight.illuminance = 1.55;
        this.root.addChild(keyLightNode);

        // Soft cool fill light from opposite angle so fruit faces stay bright & adorable
        const fillLightNode = new Node('FillDirectionalLight');
        fillLightNode.setRotationFromEuler(-36, -145, 0);
        const fillLight = fillLightNode.addComponent(DirectionalLight);
        fillLight.color = new Color(224, 242, 255, 255);
        fillLight.illuminance = 0.58;
        this.root.addChild(fillLightNode);
    }

    private _createBackdrop(config: IGameConfig): void {
        const span = config.WORLD_SIZE * 4.5;
        const planeGeo = primitives.plane({ width: span, length: span, widthSegments: 1, lengthSegments: 1 });
        const mesh = utils.MeshUtils.createMesh(planeGeo);
        this._meshes.push(mesh);

        const mat = this._createUnlitColorMaterial(new Color(102, 206, 240, 255));
        const node = new Node('BackdropWater');
        node.setPosition(0, -1.65, 0);
        const mr = node.addComponent(MeshRenderer);
        mr.mesh = mesh;
        mr.setMaterial(mat, 0);
        this.root.addChild(node);

        // Decorative pastel outer halo ring around the island in the water
        const haloMesh = this._createRingMesh(
            config.ARENA_RADIUS_WORLD + 0.9,
            config.ARENA_RADIUS_WORLD + 3.2,
            96,
            0
        );
        this._meshes.push(haloMesh);
        const haloMat = this._createUnlitColorMaterial(new Color(148, 224, 248, 255));
        const haloNode = new Node('WaterFoamRing');
        haloNode.setPosition(0, -1.58, 0);
        const haloMr = haloNode.addComponent(MeshRenderer);
        haloMr.mesh = haloMesh;
        haloMr.setMaterial(haloMat, 0);
        this.root.addChild(haloNode);
    }

    private _createArenaBaseAndRim(config: IGameConfig): void {
        const r = config.ARENA_RADIUS_WORLD;

        // 1. Thick extruded circular island pedestal underneath arena (warm biscuit/wood tone)
        const baseGeo = primitives.cylinder(r + 0.65, r + 1.05, 1.55, {
            radialSegments: 96,
            heightSegments: 1,
            capped: true,
        });
        const baseMesh = utils.MeshUtils.createMesh(baseGeo);
        this._meshes.push(baseMesh);

        const baseMat = this._createLitColorMaterial(new Color(214, 152, 92, 255), 0.78);
        const baseNode = new Node('ArenaIslandBase');
        baseNode.setPosition(0, -0.82, 0);
        const baseMr = baseNode.addComponent(MeshRenderer);
        baseMr.mesh = baseMesh;
        baseMr.setMaterial(baseMat, 0);
        this.root.addChild(baseNode);

        // 2. Raised rounded border rim around the circular arena boundary
        const rimColor = config.LETHAL_BOUNDARY
            ? new Color(242, 82, 94, 255)
            : new Color(244, 192, 122, 255);
        const rimGeo = primitives.torus(r + 0.36, 0.38, {
            radialSegments: 12,
            tubularSegments: 96,
        });
        const rimMesh = utils.MeshUtils.createMesh(rimGeo);
        this._meshes.push(rimMesh);

        const rimMat = this._createLitColorMaterial(rimColor, 0.52);
        const rimNode = new Node('ArenaBorderRim');
        rimNode.setPosition(0, 0.05, 0);
        // primitives.torus already lies horizontally on the XZ plane in Cocos Creator 3.8.8
        const rimMr = rimNode.addComponent(MeshRenderer);
        rimMr.mesh = rimMesh;
        rimMr.setMaterial(rimMat, 0);
        this.root.addChild(rimNode);

        // 3. Crisp inner cream-white trim line right inside the rim for boundary readability
        const trimMesh = this._createRingMesh(r - 0.16, r + 0.12, 72, 0.015);
        this._meshes.push(trimMesh);
        const trimMat = this._createUnlitColorMaterial(new Color(255, 250, 238, 255));
        const trimNode = new Node('ArenaInnerTrim');
        const trimMr = trimNode.addComponent(MeshRenderer);
        trimMr.mesh = trimMesh;
        trimMr.setMaterial(trimMat, 0);
        this.root.addChild(trimNode);
    }

    private _createRingMesh(innerR: number, outerR: number, segments: number, y: number): Mesh {
        const positions: number[] = [];
        const normals: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i <= segments; i++) {
            const t = (i / segments) * Math.PI * 2;
            const cs = Math.cos(t);
            const sn = Math.sin(t);
            positions.push(cs * innerR, y, sn * innerR);
            normals.push(0, 1, 0);
            uvs.push(i / segments, 0);

            positions.push(cs * outerR, y, sn * outerR);
            normals.push(0, 1, 0);
            uvs.push(i / segments, 1);
        }

        for (let i = 0; i < segments; i++) {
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
            mat.setProperty('metallic', 0.05);
            mat.setProperty('roughness', roughness);
        } else {
            mat.initialize({ effectName: 'builtin-unlit' });
            mat.setProperty('mainColor', color);
        }
        this._materials.push(mat);
        return mat;
    }

    public destroy(): void {
        for (const m of this._meshes) m.destroy();
        for (const mat of this._materials) mat.destroy();
        this._meshes.length = 0;
        this._materials.length = 0;
        if (this.root.isValid) this.root.destroy();
    }
}
