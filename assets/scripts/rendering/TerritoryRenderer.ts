import { Color, Material, Mesh, MeshRenderer, Node, Texture2D, director, gfx, utils } from 'cc';
import { FruitTheme, TerritoryPatternType } from '../config/FruitCatalog';
import { IGameConfig } from '../config/GameConfig';
import { ContestantState } from '../core/GameSimulation';
import { CELL_EMPTY, CELL_OUTSIDE, TerritoryGrid } from '../core/TerritoryGrid';

const PATTERN_TILE = 24;
const BEVEL_PX = 4;
const MINIMAP_UPDATE_INTERVAL_SEC = 0.12;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

function packRGBA32(r: number, g: number, b: number, a: number = 255): number {
    if (IS_LITTLE_ENDIAN) {
        return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}

const FALLBACK_TERRITORY_32 = packRGBA32(255, 200, 100, 255);
const MINI_OUTSIDE_32 = packRGBA32(20, 35, 55, 0);
const MINI_EMPTY_32 = packRGBA32(248, 242, 226, 225);
const MINI_FALLBACK_32 = packRGBA32(255, 255, 255, 255);

/**
 * Renders the entire circular arena floor + all players' territories in ONE single draw call
 * using a dynamically-updated Texture2D with:
 * - Dirty-rect partial CPU rasterization & partial GPU sub-texture uploads (avoids 4MB full uploads!)
 * - Flat Uint32Array color LUTs & O(1) column bevel sweep (zero GC, zero Map.get inside pixel loops)
 * - Smooth organic corner-rounded boundaries, 3D southern bevel skirts & procedural fruit patterns
 * - Throttled 128x128 minimap Texture2D snapshot.
 */
export class TerritoryRenderer {
    public readonly node: Node;
    public readonly texture: Texture2D;
    public readonly minimapTexture: Texture2D;

    private readonly _config: IGameConfig;
    private readonly _texSize: number;
    private readonly _miniSize: number;
    private readonly _rgba: Uint8Array;
    private readonly _rgba32: Uint32Array;
    private readonly _baseFloor32: Uint32Array;
    private readonly _miniRgba: Uint8Array;
    private readonly _miniRgba32: Uint32Array;
    private readonly _ownerSample: Uint8Array;
    private readonly _colBevelOwner: Uint8Array;
    private readonly _colBevelRem: Uint8Array;

    // Precomputed pixel-to-grid lookup tables (eliminates per-pixel divisions & modulos)
    private readonly _pxToGx: Uint16Array;
    private readonly _pxDx: Int8Array;
    private readonly _pxCx: Float32Array;
    private readonly _pxMod: Uint8Array;
    private readonly _miniToGx: Uint16Array;

    // Flat per-owner palette LUTs indexed by contestant id (0..255)
    private readonly _hasTheme: Uint8Array = new Uint8Array(256);
    private readonly _colBase32: Uint32Array = new Uint32Array(256);
    private readonly _colBevel32: Uint32Array = new Uint32Array(256);
    private readonly _colRim32: Uint32Array = new Uint32Array(256);
    private readonly _colPat1_32: Uint32Array = new Uint32Array(256);
    private readonly _colPat2_32: Uint32Array = new Uint32Array(256);
    private readonly _patMaskById: (Uint8Array | null)[] = new Array(256).fill(null);
    private readonly _themeIdByOwner: string[] = new Array(256).fill('');

    // Reusable partial sub-texture upload staging buffer & GFX copy descriptor
    private _subUploadBuf: Uint8Array = new Uint8Array(0);
    private _subUpload32: Uint32Array = new Uint32Array(0);
    private readonly _copyRegion: gfx.BufferTextureCopy;
    private _hasFullUploaded: boolean = false;
    private _minimapDirty: boolean = true;
    private _minimapCooldown: number = 0;

    private readonly _mesh: Mesh;
    private readonly _material: Material;
    private readonly _patternMasks: Record<TerritoryPatternType, Uint8Array>;

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
        this._texSize = config.TEXTURE_RES;
        this._miniSize = config.MINIMAP_RES;
        const T = this._texSize;
        const M = this._miniSize;
        const G = config.GRID_SIZE;

        this._rgba = new Uint8Array(T * T * 4);
        this._rgba32 = new Uint32Array(this._rgba.buffer);
        this._baseFloor32 = new Uint32Array(T * T);
        this._miniRgba = new Uint8Array(M * M * 4);
        this._miniRgba32 = new Uint32Array(this._miniRgba.buffer);
        this._ownerSample = new Uint8Array(T * T);
        this._colBevelOwner = new Uint8Array(T);
        this._colBevelRem = new Uint8Array(T);
        this._patternMasks = this._buildPatternMasks();

        // Pre-bake warm creamy cutting-board arena floor with subtle soft grid lines
        const gridLine32 = packRGBA32(240, 228, 204, 255);
        const floorFill32 = packRGBA32(255, 249, 236, 255);
        for (let py = 0; py < T; py++) {
            const isGridY = (py & 15) === 0;
            const row = py * T;
            for (let px = 0; px < T; px++) {
                this._baseFloor32[row + px] = isGridY || (px & 15) === 0 ? gridLine32 : floorFill32;
            }
        }

        // Precompute pixel-to-grid sampling tables for corner rounding & pattern tiling
        this._pxToGx = new Uint16Array(T);
        this._pxDx = new Int8Array(T);
        this._pxCx = new Float32Array(T);
        this._pxMod = new Uint8Array(T);
        const scale = G / T;
        for (let p = 0; p < T; p++) {
            const f = (p + 0.5) * scale;
            const g = Math.min(G - 1, f | 0);
            const l = f - g;
            this._pxToGx[p] = g;
            const d = l < 0.42 ? -1 : l > 0.58 ? 1 : 0;
            this._pxDx[p] = d;
            this._pxCx[p] = d < 0 ? l : d > 0 ? 1 - l : 10;
            this._pxMod[p] = p % PATTERN_TILE;
        }

        this._miniToGx = new Uint16Array(M);
        const miniScale = G / M;
        for (let p = 0; p < M; p++) {
            this._miniToGx[p] = Math.min(G - 1, ((p + 0.5) * miniScale) | 0);
        }

        this._copyRegion = new gfx.BufferTextureCopy();
        this._copyRegion.buffOffset = 0;
        this._copyRegion.buffStride = 0;
        this._copyRegion.buffTexHeight = 0;
        this._copyRegion.texSubres.mipLevel = 0;
        this._copyRegion.texSubres.baseArrayLayer = 0;
        this._copyRegion.texSubres.layerCount = 1;
        this._copyRegion.texOffset.z = 0;
        this._copyRegion.texExtent.depth = 1;

        // Main arena texture
        this.texture = new Texture2D();
        this.texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.texture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
        this.texture.reset({
            width: T,
            height: T,
            format: Texture2D.PixelFormat.RGBA8888,
        });

        // Minimap texture
        this.minimapTexture = new Texture2D();
        this.minimapTexture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.minimapTexture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
        this.minimapTexture.reset({
            width: M,
            height: M,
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

    public syncThemes(contestants: readonly ContestantState[], grid?: TerritoryGrid): boolean {
        let paletteChangedWithCells = false;
        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            const id = c.id;
            if (id <= 0 || id >= 255) continue;
            const theme = c.theme;
            if (this._hasTheme[id] === 1 && this._themeIdByOwner[id] === theme.id) {
                continue;
            }
            if (grid && this._hasTheme[id] === 1 && grid.getOwnerCellCount(id) > 0) {
                paletteChangedWithCells = true;
            }
            this._hasTheme[id] = 1;
            this._themeIdByOwner[id] = theme.id;
            const tc = theme.territoryColor;
            const bc = theme.bevelColor;
            const pc = theme.patternColor;
            const pa = theme.patternAccent;
            this._colBase32[id] = packRGBA32(tc.r, tc.g, tc.b, 255);
            this._colBevel32[id] = packRGBA32(bc.r, bc.g, bc.b, 255);
            this._colRim32[id] = packRGBA32(
                Math.min(255, tc.r + 28),
                Math.min(255, tc.g + 28),
                Math.min(255, tc.b + 28),
                255
            );
            this._colPat1_32[id] = packRGBA32(pc.r, pc.g, pc.b, 255);
            this._colPat2_32[id] = packRGBA32(pa.r, pa.g, pa.b, 255);
            this._patMaskById[id] = this._patternMasks[theme.patternType] || this._patternMasks.dots;
        }
        return paletteChangedWithCells;
    }

    public rebuildIfDirty(
        grid: TerritoryGrid,
        contestants: readonly ContestantState[],
        dt: number = 1.0
    ): void {
        if (this._minimapCooldown > 0) {
            this._minimapCooldown -= dt;
        }

        if (grid.dirty) {
            const paletteChanged = this.syncThemes(contestants, grid);
            const needFull = !this._hasFullUploaded || grid.fullDirty || paletteChanged || grid.dirtyRectCount === 0;

            if (needFull) {
                this._rasterizeRegion(grid, 0, grid.size - 1, 0, grid.size - 1, true);
                this._hasFullUploaded = true;
            } else {
                const rects = grid.dirtyRects;
                const count = grid.dirtyRectCount;
                for (let i = 0; i < count; i++) {
                    const r = rects[i];
                    this._rasterizeRegion(grid, r.minX, r.maxX, r.minZ, r.maxZ, false);
                }
            }

            grid.clearDirty();
            this._minimapDirty = true;
        }

        if (this._minimapDirty && this._minimapCooldown <= 0) {
            this._rasterizeMinimap(grid);
            this._minimapDirty = false;
            this._minimapCooldown = MINIMAP_UPDATE_INTERVAL_SEC;
        }
    }

    private _rasterizeRegion(
        grid: TerritoryGrid,
        gMinX: number,
        gMaxX: number,
        gMinZ: number,
        gMaxZ: number,
        forceFullUpload: boolean
    ): void {
        const T = this._texSize;
        const G = grid.size;
        const owner = grid.ownerGrid;
        const sample = this._ownerSample;
        const rgba32 = this._rgba32;
        const baseFloor32 = this._baseFloor32;
        const pxToGx = this._pxToGx;
        const pxDx = this._pxDx;
        const pxCx = this._pxCx;
        const pxMod = this._pxMod;
        const scale = G / T;

        const pMinX = forceFullUpload ? 0 : Math.max(0, Math.floor((gMinX - 1) / scale));
        const pMaxX = forceFullUpload ? T - 1 : Math.min(T - 1, Math.ceil((gMaxX + 2) / scale));
        const pMinY = forceFullUpload ? 0 : Math.max(0, Math.floor((gMinZ - 1) / scale));
        const pMaxY = forceFullUpload ? T - 1 : Math.min(T - 1, Math.ceil((gMaxZ + 2) / scale));

        // Pass 1: Sample logical grid into texture resolution with smooth organic corner rounding
        const sMinX = forceFullUpload ? 0 : Math.max(0, pMinX - 4);
        const sMaxX = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxX + 4);
        const sMinY = forceFullUpload ? 0 : Math.max(0, pMinY - 4);
        const sMaxY = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxY + 4);

        for (let py = sMinY; py <= sMaxY; py++) {
            const gz = pxToGx[py];
            const dz = pxDx[py];
            const cz = pxCx[py];
            const rowOut = py * T;
            const rowGrid = gz * G;
            const nz = gz + dz;
            const rowNGrid = dz !== 0 && nz >= 0 && nz < G ? nz * G : -1;

            for (let px = sMinX; px <= sMaxX; px++) {
                const gx = pxToGx[px];
                let id = owner[rowGrid + gx];

                // Organic corner smoothing: round convex/concave 90° grid corners
                if (id !== CELL_OUTSIDE && rowNGrid >= 0) {
                    const dx = pxDx[px];
                    if (dx !== 0 && pxCx[px] + cz < 0.46) {
                        const nx = gx + dx;
                        if (nx >= 0 && nx < G) {
                            const hId = owner[rowGrid + nx];
                            if (hId !== id && hId !== CELL_OUTSIDE && hId === owner[rowNGrid + gx]) {
                                id = hId;
                            }
                        }
                    }
                }
                sample[rowOut + px] = id;
            }
        }

        // Pass 2: Paint pre-baked floor + O(1) column southern bevel + rim highlights + fruit patterns
        const rMinX = forceFullUpload ? 0 : Math.max(0, pMinX - 2);
        const rMaxX = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxX + 2);
        const rMinY = forceFullUpload ? 0 : Math.max(0, pMinY - 2);
        const rMaxY = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxY + BEVEL_PX);

        const colBevelOwner = this._colBevelOwner;
        const colBevelRem = this._colBevelRem;
        const hasTheme = this._hasTheme;
        const colBase32 = this._colBase32;
        const colBevel32 = this._colBevel32;
        const colRim32 = this._colRim32;
        const colPat1_32 = this._colPat1_32;
        const colPat2_32 = this._colPat2_32;
        const patMaskById = this._patMaskById;

        // Seed column bevel state from up to BEVEL_PX rows immediately above rMinY
        for (let px = rMinX; px <= rMaxX; px++) {
            let bo = 0;
            let rem = 0;
            for (let dy = 1; dy <= BEVEL_PX; dy++) {
                const sy = rMinY - dy;
                if (sy < 0) break;
                const above = sample[sy * T + px];
                if (above > 0 && above !== CELL_OUTSIDE) {
                    bo = above;
                    rem = BEVEL_PX - dy + 1;
                    break;
                }
            }
            colBevelOwner[px] = bo;
            colBevelRem[px] = rem;
        }

        for (let py = rMinY; py <= rMaxY; py++) {
            const row = py * T;
            const tileRow = pxMod[py] * PATTERN_TILE;
            const southRow = py + 2 < T ? (py + 2) * T : -1;
            const northRow = py - 2 >= 0 ? (py - 2) * T : -1;

            for (let px = rMinX; px <= rMaxX; px++) {
                const idx = row + px;
                const id = sample[idx];

                if (id === CELL_EMPTY || id === CELL_OUTSIDE) {
                    const rem = colBevelRem[px];
                    if (rem > 0) {
                        colBevelRem[px] = rem - 1;
                        const bo = colBevelOwner[px];
                        rgba32[idx] = hasTheme[bo] === 1 ? colBevel32[bo] : baseFloor32[idx];
                    } else {
                        rgba32[idx] = baseFloor32[idx];
                    }
                    continue;
                }

                colBevelOwner[px] = id;
                colBevelRem[px] = BEVEL_PX;

                if (hasTheme[id] !== 1) {
                    rgba32[idx] = FALLBACK_TERRITORY_32;
                    continue;
                }

                const southId = southRow >= 0 ? sample[southRow + px] : CELL_EMPTY;
                if (southId !== id && southId !== CELL_OUTSIDE && southId > 0) {
                    rgba32[idx] = colBevel32[id];
                } else {
                    const northId = northRow >= 0 ? sample[northRow + px] : CELL_EMPTY;
                    const westId = px >= 2 ? sample[idx - 2] : CELL_EMPTY;
                    const eastId = px + 2 < T ? sample[idx + 2] : CELL_EMPTY;
                    if (northId !== id || westId !== id || eastId !== id) {
                        rgba32[idx] = colRim32[id];
                    } else {
                        const mask = patMaskById[id];
                        const pat = mask ? mask[tileRow + pxMod[px]] : 0;
                        rgba32[idx] = pat === 0 ? colBase32[id] : pat === 1 ? colPat1_32[id] : colPat2_32[id];
                    }
                }
            }
        }

        const w = rMaxX - rMinX + 1;
        const h = rMaxY - rMinY + 1;
        this._uploadRegion(rMinX, rMinY, w, h, forceFullUpload);
    }

    private _uploadRegion(x: number, y: number, w: number, h: number, forceFull: boolean): void {
        const T = this._texSize;
        if (!forceFull && this._hasFullUploaded && w * h < T * T * 0.65) {
            const gfxTex = this.texture.getGFXTexture();
            const device = director.root?.device;
            if (gfxTex && device && typeof device.copyBuffersToTexture === 'function') {
                const pixelCount = w * h;
                if (this._subUpload32.length < pixelCount) {
                    this._subUploadBuf = new Uint8Array(pixelCount * 4);
                    this._subUpload32 = new Uint32Array(this._subUploadBuf.buffer);
                }

                const src32 = this._rgba32;
                const dst32 = this._subUpload32;
                for (let row = 0; row < h; row++) {
                    const srcStart = (y + row) * T + x;
                    dst32.set(src32.subarray(srcStart, srcStart + w), row * w);
                }

                try {
                    const region = this._copyRegion;
                    region.texOffset.x = x;
                    region.texOffset.y = y;
                    region.texExtent.width = w;
                    region.texExtent.height = h;
                    const byteView = this._subUploadBuf.subarray(0, pixelCount * 4);
                    device.copyBuffersToTexture([byteView], gfxTex, [region]);
                    return;
                } catch {
                    // Safe fallback to full texture upload on drivers that reject partial sub-uploads
                }
            }
        }

        this.texture.uploadData(this._rgba);
    }

    private _rasterizeMinimap(grid: TerritoryGrid): void {
        const M = this._miniSize;
        const G = grid.size;
        const owner = grid.ownerGrid;
        const rgba32 = this._miniRgba32;
        const miniToGx = this._miniToGx;
        const hasTheme = this._hasTheme;
        const colBase32 = this._colBase32;

        for (let py = 0; py < M; py++) {
            const rowG = miniToGx[py] * G;
            const rowM = py * M;
            for (let px = 0; px < M; px++) {
                const id = owner[rowG + miniToGx[px]];
                if (id === CELL_OUTSIDE) {
                    rgba32[rowM + px] = MINI_OUTSIDE_32;
                } else if (id === CELL_EMPTY) {
                    rgba32[rowM + px] = MINI_EMPTY_32;
                } else {
                    rgba32[rowM + px] = hasTheme[id] === 1 ? colBase32[id] : MINI_FALLBACK_32;
                }
            }
        }
        this.minimapTexture.uploadData(this._miniRgba);
    }

    /**
     * Precomputes crisp 24x24 tileable fruit pattern masks matching the Fruit.io Moodboard:
     * - seeds (Strawberry): staggered teardrop/oval golden seeds
     * - citrus / lemon (Orange/Lemon): soft sliced citrus ring + radial spokes
     * - melon (Watermelon/Kiwi): subtle lighter stripe + dark oval seeds
     * - dots / berry (Grape/Blueberry): playful glossy round polka dots
     * - diamond (Pineapple): woven pineapple lattice + golden center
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
            const stripe = (x + y) % 12 < 3 ? 1 : 0;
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
