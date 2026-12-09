import { Camera, Color, Material, Node, Rect, RenderTexture, Sprite, SpriteFrame } from 'cc';
import { FruitTheme } from '../config/FruitCatalog';
import { FruitCharacterView } from './FruitCharacterView';
import { UIBuilder } from '../ui/UIBuilder';

const PORTRAIT_LAYER = 1 << 2;
/** One cached atlas camera for all collection cards, avatars and train thumbnails. */
export class FruitPortraitAtlas {
    public readonly root: Node;
    public readonly texture: RenderTexture;
    private readonly _camera: Camera;
    private readonly _frames = new Map<string, SpriteFrame>();
    private readonly _models: { node: Node; materials: Material[] }[] = [];
    private _dirtyFrames = 3;
    private _catalog: readonly FruitTheme[] = [];
    constructor(parent: Node, private readonly _characters: FruitCharacterView) {
        this.root = new Node('FruitPortraitAtlas'); this.root.layer = PORTRAIT_LAYER; this.root.setPosition(0, -300, 0); parent.addChild(this.root);
        this.texture = new RenderTexture(); this.texture.reset({ width: 1024, height: 768 });
        const camNode = new Node('PortraitCamera'); this.root.addChild(camNode); camNode.setPosition(0, 0, 20);
        this._camera = camNode.addComponent(Camera); this._camera.projection = Camera.ProjectionType.ORTHO;
        this._camera.orthoHeight = 6; this._camera.near = 0.1; this._camera.far = 40;
        this._camera.visibility = PORTRAIT_LAYER; this._camera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        this._camera.clearColor = new Color(0, 0, 0, 0); this._camera.priority = -8; this._camera.targetTexture = this.texture;
    }
    public setCatalog(catalog: readonly FruitTheme[]): void { this._catalog = catalog; this.invalidate(); }
    public invalidate(): void {
        for (const model of this._models) { for (const m of model.materials) m.destroy(); model.node.destroy(); } this._models.length = 0;
        this._catalog.forEach((theme, i) => {
            const { node, ownedMaterials } = this._characters.createFittedFruitNode(theme, 1.55);
            const holder = new Node('Portrait_' + theme.id); this.root.addChild(holder);
            holder.setPosition(-6 + (i % 4) * 4, 4 - Math.floor(i / 4) * 4 - 1.3, 0); holder.addChild(node);
            holder.setRotationFromEuler(-8, 15, 0);
            const setLayer = (n: Node) => { n.layer = PORTRAIT_LAYER; for (const child of n.children) setLayer(child); }; setLayer(holder);
            this._models.push({ node: holder, materials: ownedMaterials });
            if (!this._frames.has(theme.id)) {
                const frame = new SpriteFrame(); frame.texture = this.texture;
                frame.rect = new Rect((i % 4) * 256, Math.floor(i / 4) * 256, 256, 256);
                frame.flipUVY = false; frame.packable = false; this._frames.set(theme.id, frame);
            }
        });
        this._dirtyFrames = 3; this._camera.enabled = true;
    }
    public addPortrait(parent: Node, id: string, x: number, y: number, size: number): Node {
        const node = UIBuilder.createUINode('Portrait_' + id, parent, size, size); node.setPosition(x, y);
        const sprite = node.addComponent(Sprite); sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.spriteFrame = this._frames.get(id) ?? null;
        return node;
    }
    public update(): void { if (this._dirtyFrames > 0 && --this._dirtyFrames === 0) this._camera.enabled = false; }
    public destroy(): void {
        for (const entry of this._models) for (const m of entry.materials) m.destroy();
        for (const frame of this._frames.values()) frame.destroy(); this._frames.clear();
        this.root.destroy(); this.texture.destroy();
    }
}
