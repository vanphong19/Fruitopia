import { Color, Material, Mesh, MeshRenderer, Node, Texture2D, gfx, utils } from 'cc';
import { FruitTheme, RGB, TerritoryPatternType } from '../config/FruitCatalog';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState } from '../core/GameSimulation';
import { CELL_EMPTY, CELL_OUTSIDE, TerritoryGrid } from '../core/TerritoryGrid';

const PATTERN_TILE = 24;

/**
 * Renders the entire circular arena floor + all players' territories in ONE single draw call
 * using a dynamically-updated 512x512 Texture2D with:
 * - Smooth organic corner-rounded boundaries (eliminates blocky staircase edges)
 * - Crisp 3D southern bevel skirts (gives raised 3D slab depth with zero z-fighting)
 * - Procedural Fruit.io Moodboard patterns (strawberry seeds, orange slices, melon seeds, grape dots, lemon wedges)
 * - Also maintains a lightweight 128x128 minimap Texture2D snapshot.
 */
export class TerritoryRenderer {
    public readonly node: Node;
    public readonly texture: Texture2D;
    public readonly minimapTexture: Texture2D;

    private readonly _config: IGameConfig;
    private readonly _texSize: number;
    private readonly _miniSize: number;
    private readonly _rgba: Uint8Array;
    private readonly _miniRgba: Uint8Array;
    private readonly _ownerSample: Uint8Array;
    private readonly _mesh: Mesh;
    private readonly _material: Material;
    private readonly _themeById: Map<number, FruitTheme> = new Map();
    private readonly _patternMasks: Record<TerritoryPatternType, Uint8Array>;

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
        this._texSize = config.TEXTURE_RES;
        this._miniSize = config.MINIMAP_RES;
        this._rgba = new Uint8Array(this._texSize * this._texSize * 4);
        this._miniRgba = new Uint8Array(this._miniSize * this._miniSize * 4);
        this._ownerSample = new Uint8Array(this._texSize * this._texSize);
        this._patternMasks = this._buildPatternMasks();

        // Main arena texture
        this.texture = new Texture2D();
        this.texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.texture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
        this.texture.reset({
            width: this._texSize,
            height: this._texSize,
            format: Texture2D.PixelFormat.RGBA8888,
        });

        // Minimap texture
        this.minimapTexture = new Texture2D();
        this.minimapTexture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.minimapTexture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
        this.minimapTexture.reset({
            width: this._miniSize,
            height: this._miniSize,
            format: Texture2D.PixelFormat.RGBA8888,
        });

        // Build crisp circular 3D disk mesh so arena perimeter is geometrically smooth
        this._mesh = this._createCircularArenaMesh(config.ARENA_RADIUS_WORLD, config.WORLD_SIZE, 96);

        this._material = new Material();
        this._material.initialize({
            effectName: 'builtin-unlit',
            defines: { USE_TEXTURE: true },
        });
        this._material.setProperty('mainTexture', this.texture);
        this._material.setProperty('mainColor', new Color(255, 255, 255, 255));

        this.node = new Node('TerritoryArenaDisk');
        this.node.setPosition(0, 0.0, 0);
        const mr = this.node.addComponent(MeshRenderer);
        mr.mesh = this._mesh;
        mr.setMaterial(this._material, 0);
        parent.addChild(this.node);
    }

    public syncThemes(contestants: readonly ContestantState[]): void {
        this._themeById.clear();
        for (let i = 0; i < contestants.length; i++) {
            this._themeById.set(contestants[i].id, contestants[i].theme);
        }
    }

    public rebuildIfDirty(grid: TerritoryGrid, contestants: readonly ContestantState[]): void {
        if (!grid.dirty) return;
        this.syncThemes(contestants);
        this._rasterizeMainTexture(grid);
        this._rasterizeMinimap(grid);
        grid.dirty = false;
    }

    private _rasterizeMainTexture(grid: TerritoryGrid): void {
        const T = this._texSize;
        const G = grid.size;
        const owner = grid.ownerGrid;
        const sample = this._ownerSample;
        const rgba = this._rgba;
        const scale = G / T;

        // Pass 1: Sample logical grid into texture resolution with smooth organic corner rounding
        for (let py = 0; py < T; py++) {
            const fy = (py + 0.5) * scale;
            const gz = Math.min(G - 1, fy | 0);
            const ly = fy - gz;
            const rowOut = py * T;
            const rowGrid = gz * G;

            for (let px = 0; px < T; px++) {
                const fx = (px + 0.5) * scale;
                const gx = Math.min(G - 1, fx | 0);
                const lx = fx - gx;

                let id = owner[rowGrid + gx];

                // Organic corner smoothing: round convex/concave 90° grid corners
                if (id !== CELL_OUTSIDE) {
                    const dx = lx < 0.42 ? -1 : lx > 0.58 ? 1 : 0;
                    const dz = ly < 0.42 ? -1 : ly > 0.58 ? 1 : 0;
                    if (dx !== 0 && dz !== 0) {
                        const nx = gx + dx;
                        const nz = gz + dz;
                        if (nx >= 0 && nx < G && nz >= 0 && nz < G) {
                            const hId = owner[rowGrid + nx];
                            const vId = owner[nz * G + gx];
                            if (hId === vId && hId !== id && hId !== CELL_OUTSIDE) {
                                const cx = dx < 0 ? lx : 1 - lx;
                                const cz = dz < 0 ? ly : 1 - ly;
                                if (cx + cz < 0.46) {
                                    id = hId;
                                }
                            }
                        }
                    }
                }
                sample[rowOut + px] = id;
            }
        }

        // Pass 2: Paint warm cream arena floor + 3D southern extrusion bevel + fruit-themed patterns
        const bevelPx = 4;
        for (let py = 0; py < T; py++) {
            const row = py * T;
            const tileY = py % PATTERN_TILE;
            const tileRow = tileY * PATTERN_TILE;
            // Subtle picnic grid spacing every 16 px
            const isGridY = (py & 15) === 0;

            for (let px = 0; px < T; px++) {
                const idx = row + px;
                const off = idx * 4;
                const id = sample[idx];

                if (id === CELL_EMPTY || id === CELL_OUTSIDE) {
                    // Check if within southern 3D bevel cast below an owned territory
                    let bevelOwner = 0;
                    for (let dy = 1; dy <= bevelPx; dy++) {
                        const sy = py - dy;
                        if (sy < 0) break;
                        const above = sample[sy * T + px];
                        if (above > 0 && above !== CELL_OUTSIDE) {
                            bevelOwner = above;
                            break;
                        }
                    }

                    if (bevelOwner > 0) {
                        const theme = this._themeById.get(bevelOwner);
                        if (theme) {
                            rgba[off] = theme.bevelColor.r;
                            rgba[off + 1] = theme.bevelColor.g;
                            rgba[off + 2] = theme.bevelColor.b;
                            rgba[off + 3] = 255;
                            continue;
                        }
                    }

                    // Warm creamy cutting-board arena floor with subtle soft grid lines
                    const isGrid = isGridY || (px & 15) === 0;
                    if (isGrid) {
                        rgba[off] = 240;
                        rgba[off + 1] = 228;
                        rgba[off + 2] = 204;
                    } else {
                        rgba[off] = 255;
                        rgba[off + 1] = 249;
                        rgba[off + 2] = 236;
                    }
                    rgba[off + 3] = 255;
                    continue;
                }

                const theme = this._themeById.get(id);
                if (!theme) {
                    rgba[off] = 255;
                    rgba[off + 1] = 200;
                    rgba[off + 2] = 100;
                    rgba[off + 3] = 255;
                    continue;
                }

                // Check southern/edge bevel against neighbor territory
                const southId = py + 2 < T ? sample[(py + 2) * T + px] : CELL_EMPTY;
                const northId = py - 2 >= 0 ? sample[(py - 2) * T + px] : CELL_EMPTY;
                const westId = px - 2 >= 0 ? sample[row + px - 2] : CELL_EMPTY;
                const eastId = px + 2 < T ? sample[row + px + 2] : CELL_EMPTY;

                let col: RGB = theme.territoryColor;

                if (southId !== id && southId !== CELL_OUTSIDE && southId > 0) {
                    // Crisp bevel edge separating two neighboring territories
                    col = theme.bevelColor;
                } else if (northId !== id || westId !== id || eastId !== id) {
                    // Bright glossy top highlight rim around territory silhouette
                    col = {
                        r: Math.min(255, theme.territoryColor.r + 28),
                        g: Math.min(255, theme.territoryColor.g + 28),
                        b: Math.min(255, theme.territoryColor.b + 28),
                    };
                } else {
                    // Procedural Moodboard Fruit Pattern!
                    const mask = this._patternMasks[theme.patternType];
                    const pat = mask[tileRow + (px % PATTERN_TILE)];
                    if (pat === 1) {
                        col = theme.patternColor;
                    } else if (pat === 2) {
                        col = theme.patternAccent;
                    }
                }

                rgba[off] = col.r;
                rgba[off + 1] = col.g;
                rgba[off + 2] = col.b;
                rgba[off + 3] = 255;
            }
        }

        this.texture.uploadData(rgba);
    }

    private _rasterizeMinimap(grid: TerritoryGrid): void {
        const M = this._miniSize;
        const G = grid.size;
        const owner = grid.ownerGrid;
        const rgba = this._miniRgba;
        const scale = G / M;

        for (let py = 0; py < M; py++) {
            const gz = Math.min(G - 1, ((py + 0.5) * scale) | 0);
            const rowG = gz * G;
            const rowM = py * M;
            for (let px = 0; px < M; px++) {
                const gx = Math.min(G - 1, ((px + 0.5) * scale) | 0);
                const off = (rowM + px) * 4;
                const id = owner[rowG + gx];

                if (id === CELL_OUTSIDE) {
                    rgba[off] = 20;
                    rgba[off + 1] = 35;
                    rgba[off + 2] = 55;
                    rgba[off + 3] = 0;
                } else if (id === CELL_EMPTY) {
                    rgba[off] = 248;
                    rgba[off + 1] = 242;
                    rgba[off + 2] = 226;
                    rgba[off + 3] = 225;
                } else {
                    const theme = this._themeById.get(id);
                    if (theme) {
                        rgba[off] = theme.territoryColor.r;
                        rgba[off + 1] = theme.territoryColor.g;
                        rgba[off + 2] = theme.territoryColor.b;
                        rgba[off + 3] = 255;
                    } else {
                        rgba[off] = 255;
                        rgba[off + 1] = 255;
                        rgba[off + 2] = 255;
                        rgba[off + 3] = 255;
                    }
                }
            }
        }
        this.minimapTexture.uploadData(rgba);
    }

    /**
     * Precomputes crisp 24x24 tileable fruit pattern masks matching the Fruit.io Moodboard:
     * - seeds (Strawberry): staggered teardrop/oval golden seeds
     * - citrus / lemon (Orange/Lemon): soft sliced citrus ring + radial spokes
     * - melon (Watermelon/Kiwi): subtle lighter stripe + dark oval seeds
     * - dots / berry (Grape/Blueberry): playful glossy round polka dots
     */
    private _buildPatternMasks(): Record<TerritoryPatternType, Uint8Array> {
        const S = PATTERN_TILE;
        const make = (fn: (x: number, y: number) => number): Uint8Array => {
            const arr = new Uint8Array(S * S);
            for (let y = 0; y < S; y++) {
                for (let x = 0; x < S; x++) {
                    arr[y * S + x] = fn(x, y);
                }
            }
            return arr;
        };

        const seeds = make((x, y) => {
            const centers = [
                [6, 6],
                [18, 18],
            ];
            for (const [cx, cy] of centers) {
                const dx = (x - cx) / 1.8;
                const dy = (y - cy) / 2.9;
                if (dx * dx + dy * dy <= 1.0) return 1;
            }
            return 0;
        });

        const citrus = make((x, y) => {
            const cx = 12;
            const cy = 12;
            const dx = x - cx;
            const dy = y - cy;
            const r = Math.hypot(dx, dy);
            if (r >= 8.0 && r <= 9.6) return 1;
            if (r <= 1.8) return 1;
            if (r < 8.0) {
                const ang = Math.atan2(dy, dx);
                const spoke = Math.abs(Math.sin(ang * 3));
                if (spoke < 0.14) return 1;
                if (r > 3.2 && r < 6.8) return 2;
            }
            return 0;
        });

        const melon = make((x, y) => {
            // Subtle pale stripe wave
            const stripe = ((x + y) % 12) < 3 ? 1 : 0;
            const centers = [
                [7, 6],
                [19, 17],
            ];
            for (const [cx, cy] of centers) {
                const dx = (x - cx) / 1.5;
                const dy = (y - cy) / 2.4;
                if (dx * dx + dy * dy <= 1.0) return 2;
            }
            return stripe;
        });

        const dots = make((x, y) => {
            const centers = [
                [6, 6, 3.2, 1],
                [18, 18, 3.2, 1],
                [18, 6, 2.0, 2],
                [6, 18, 2.0, 2],
            ];
            for (const [cx, cy, r, val] of centers) {
                if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return val;
            }
            return 0;
        });

        const diamond = make((x, y) => {
            const d1 = (x + y) % 12;
            const d2 = (x - y + 24) % 12;
            if (d1 === 0 || d1 === 1 || d2 === 0 || d2 === 1) return 2;
            const cx = (x % 12) - 6;
            const cy = (y % 12) - 6;
            if (Math.abs(cx) + Math.abs(cy) <= 2) return 1;
            return 0;
        });

        return {
            seeds,
            citrus,
            lemon: citrus,
            melon,
            dots,
            berry: dots,
            diamond,
        };
    }

    private _createCircularArenaMesh(radius: number, worldSize: number, segments: number): Mesh {
        const positions: number[] = [0, 0, 0];
        const normals: number[] = [0, 1, 0];
        const uvs: number[] = [0.5, 0.5];
        const indices: number[] = [];

        const invW = 1 / worldSize;
        for (let i = 0; i <= segments; i++) {
            const theta = (i / segments) * Math.PI * 2;
            const wx = Math.cos(theta) * radius;
            const wz = Math.sin(theta) * radius;
            positions.push(wx, 0, wz);
            normals.push(0, 1, 0);
            uvs.push(wx * invW + 0.5, wz * invW + 0.5);
        }

        // Right-handed +Y upward winding: center(0) -> v(i+1) -> v(i)
        for (let i = 1; i <= segments; i++) {
            indices.push(0, i + 1, i);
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
        this._mesh.destroy();
        this._material.destroy();
        this.texture.destroy();
        this.minimapTexture.destroy();
        if (this.node.isValid) this.node.destroy();
    }
}
