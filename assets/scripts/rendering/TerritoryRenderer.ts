import { Color, Material, Mesh, MeshRenderer, Node, Texture2D, director, gfx, utils } from 'cc';
import { ArenaShapeId, getArenaShapeMeta, sampleArenaBoundaryPoints } from '../config/ArenaShapes';
import { TerritoryPatternType } from '../config/FruitCatalog';
import { IGameConfig } from '../config/GameConfig';
import { ArenaOrb, ContestantState } from '../core/GameSimulation';
import { CELL_EMPTY, CELL_OUTSIDE, TerritoryGrid } from '../core/TerritoryGrid';

const PATTERN_TILE = 24;
const BEVEL_PX = 4;
const MINIMAP_UPDATE_INTERVAL_SEC = 0.22;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

function packRGBA32(r: number, g: number, b: number, a: number = 255): number {
    if (IS_LITTLE_ENDIAN) {
        return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}

function blendRGBA32(dst32: number, src32: number, alpha255: number): number {
    if (alpha255 >= 255) return src32;
    if (alpha255 <= 0) return dst32;
    const inv = 255 - alpha255;
    if (IS_LITTLE_ENDIAN) {
        const dr = dst32 & 255;
        const dg = (dst32 >>> 8) & 255;
        const db = (dst32 >>> 16) & 255;
        const sr = src32 & 255;
        const sg = (src32 >>> 8) & 255;
        const sb = (src32 >>> 16) & 255;
        const r = (dr * inv + sr * alpha255 + 127) >> 8;
        const g = (dg * inv + sg * alpha255 + 127) >> 8;
        const b = (db * inv + sb * alpha255 + 127) >> 8;
        return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    const dr = (dst32 >>> 24) & 255;
    const dg = (dst32 >>> 16) & 255;
    const db = (dst32 >>> 8) & 255;
    const sr = (src32 >>> 24) & 255;
    const sg = (src32 >>> 16) & 255;
    const sb = (src32 >>> 8) & 255;
    const r = (dr * inv + sr * alpha255 + 127) >> 8;
    const g = (dg * inv + sg * alpha255 + 127) >> 8;
    const b = (db * inv + sb * alpha255 + 127) >> 8;
    return ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
}

const FALLBACK_TERRITORY_32 = packRGBA32(255, 200, 100, 255);
const GRID_LINE_32 = packRGBA32(226, 244, 240, 255);
const FLOOR_FILL_32 = packRGBA32(244, 253, 250, 255);
const BOOST_LINE_32 = packRGBA32(198, 238, 248, 255);
const BOOST_FILL_32 = packRGBA32(220, 248, 255, 255);
const MINI_OUTSIDE_32 = packRGBA32(20, 35, 55, 0);
const MINI_EMPTY_32 = packRGBA32(242, 252, 250, 232);
const MINI_BORDER_32 = packRGBA32(58, 128, 224, 240);
const MINI_FALLBACK_32 = packRGBA32(255, 255, 255, 255);
const MINI_ORB_SPEED_32 = packRGBA32(255, 158, 18, 255);
const MINI_ORB_SHIELD_32 = packRGBA32(36, 212, 255, 255);
const MINI_ORB_FREEZE_32 = packRGBA32(158, 92, 255, 255);
const MINI_ORB_COIN_32 = packRGBA32(255, 214, 32, 255);

/**
 * Paper.io 2-grade Territory Renderer:
 * - Bilinear iso-contour sampling + 1.5px anti-aliased boundary blending eliminates blocky grid jaggies
 * - Subtle coastal Wall-Boost zone highlight along arena rim shows players the fast-surf strip visually
 * - Supports arbitrary shaped islands (Circle, Starfruit, Crescent, Twin Lagoon) & Teams mode
 * - Dirty-rect partial CPU rasterization + partial GPU sub-texture uploads (copyBuffersToTexture)
 * - Dynamic Graphics Quality resolution switching (1024 High / 768 Balanced / 512 Lite)
 */
export class TerritoryRenderer {
    public readonly node: Node;
    public readonly texture: Texture2D;
    public readonly minimapTexture: Texture2D;

    private _config: IGameConfig;
    private _texSize: number;
    private readonly _miniSize: number;
    private _rgba!: Uint8Array;
    private _rgba32!: Uint32Array;
    private readonly _miniRgba: Uint8Array;
    private readonly _miniRgba32: Uint32Array;
    private _ownerSample!: Uint8Array;
    private _edgeCov!: Uint8Array;
    private _colBevelOwner!: Uint8Array;
    private _colBevelRem!: Uint8Array;

    // Precomputed bilinear pixel-to-grid sampling tables
    private _pxG0!: Uint16Array;
    private _pxG1!: Uint16Array;
    private _pxT!: Float32Array;
    private _pxMod!: Uint8Array;
    private readonly _miniToGx: Uint16Array;

    // Flat per-owner palette LUTs indexed by territoryOwnerId (0..255)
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
    private _lastOrbMiniSig: number = -1;

    private _mesh: Mesh;
    private readonly _mr: MeshRenderer;
    private readonly _material: Material;
    private readonly _patternMasks: Record<TerritoryPatternType, Uint8Array>;
    private _currentShape: ArenaShapeId;
    private _currentRadiusWorld: number;

    constructor(parent: Node, config: IGameConfig) {
        this._config = config;
        this._texSize = config.TEXTURE_RES;
        this._miniSize = config.MINIMAP_RES;
        this._currentShape = config.ARENA_SHAPE || 'circle';
        this._currentRadiusWorld = config.ARENA_RADIUS_WORLD;

        const M = this._miniSize;
        const G = config.GRID_SIZE;
        this._miniRgba = new Uint8Array(M * M * 4);
        this._miniRgba32 = new Uint32Array(this._miniRgba.buffer);
        this._patternMasks = this._buildPatternMasks();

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

        this.texture = new Texture2D();
        this.texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.texture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);

        this.minimapTexture = new Texture2D();
        this.minimapTexture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.minimapTexture.setWrapMode(Texture2D.WrapMode.CLAMP_TO_EDGE, Texture2D.WrapMode.CLAMP_TO_EDGE);
        this.minimapTexture.reset({
            width: M,
            height: M,
            format: Texture2D.PixelFormat.RGBA8888,
        });

        this._allocateTextureBuffers(this._texSize);

        this._mesh = this._createShapedArenaMesh(
            this._currentShape,
            config.ARENA_RADIUS_WORLD,
            config.WORLD_SIZE,
            96
        );

        this._material = new Material();
        this._material.initialize({
            effectName: 'builtin-unlit',
            defines: { USE_TEXTURE: true },
        });
        this._material.setProperty('mainTexture', this.texture);
        this._material.setProperty('mainColor', new Color(255, 255, 255, 255));

        this.node = new Node('TerritoryArenaDisk');
        this.node.setPosition(0, 0.0, 0);
        this._mr = this.node.addComponent(MeshRenderer);
        this._mr.mesh = this._mesh;
        this._mr.setMaterial(this._material, 0);
        parent.addChild(this.node);
    }

    public applyConfig(config: IGameConfig): void {
        this._config = config;
        const shape = config.ARENA_SHAPE || 'circle';
        if (config.TEXTURE_RES !== this._texSize) {
            this._texSize = config.TEXTURE_RES;
            this._allocateTextureBuffers(this._texSize);
            this._material.setProperty('mainTexture', this.texture);
        }
        if (shape !== this._currentShape || Math.abs(config.ARENA_RADIUS_WORLD - this._currentRadiusWorld) > 1e-3) {
            this._currentShape = shape;
            this._currentRadiusWorld = config.ARENA_RADIUS_WORLD;
            const prevMesh = this._mesh;
            this._mesh = this._createShapedArenaMesh(shape, config.ARENA_RADIUS_WORLD, config.WORLD_SIZE, 96);
            this._mr.mesh = this._mesh;
            prevMesh.destroy();
        }
        this._hasFullUploaded = false;
        this._minimapDirty = true;
        this._minimapCooldown = 0;
    }

    private _allocateTextureBuffers(T: number): void {
        const G = this._config.GRID_SIZE;
        this._rgba = new Uint8Array(T * T * 4);
        this._rgba32 = new Uint32Array(this._rgba.buffer);
        this._ownerSample = new Uint8Array(T * T);
        this._edgeCov = new Uint8Array(T * T);
        this._colBevelOwner = new Uint8Array(T);
        this._colBevelRem = new Uint8Array(T);
        this._hasFullUploaded = false;

        // Precompute bilinear pixel-to-grid coordinates
        this._pxG0 = new Uint16Array(T);
        this._pxG1 = new Uint16Array(T);
        this._pxT = new Float32Array(T);
        this._pxMod = new Uint8Array(T);
        const scale = G / T;
        for (let p = 0; p < T; p++) {
            const fc = (p + 0.5) * scale - 0.5;
            const g0 = fc < 0 ? 0 : fc >= G - 1 ? G - 1 : fc | 0;
            const g1 = g0 + 1 < G ? g0 + 1 : G - 1;
            const t = fc < 0 ? 0 : fc >= G - 1 ? 0 : fc - g0;
            this._pxG0[p] = g0;
            this._pxG1[p] = g1;
            this._pxT[p] = t;
            this._pxMod[p] = p % PATTERN_TILE;
        }

        this.texture.reset({
            width: T,
            height: T,
            format: Texture2D.PixelFormat.RGBA8888,
        });
    }

    public syncThemes(contestants: readonly ContestantState[], grid?: TerritoryGrid): boolean {
        let paletteChangedWithCells = false;
        for (let i = 0; i < contestants.length; i++) {
            const c = contestants[i];
            const id = c.territoryOwnerId;
            if (id <= 0 || id >= 255) continue;
            const theme = c.territoryTheme;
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
                Math.min(255, tc.r + 24),
                Math.min(255, tc.g + 24),
                Math.min(255, tc.b + 24),
                255
            );
            this._colPat1_32[id] = blendRGBA32(this._colBase32[id], packRGBA32(pc.r, pc.g, pc.b, 255), 118);
            this._colPat2_32[id] = blendRGBA32(this._colBase32[id], packRGBA32(pa.r, pa.g, pa.b, 255), 108);
            this._patMaskById[id] = this._patternMasks[theme.patternType] || this._patternMasks.dots;
        }
        return paletteChangedWithCells;
    }

    public rebuildIfDirty(
        grid: TerritoryGrid,
        contestants: readonly ContestantState[],
        dt: number = 1.0,
        orbs?: readonly ArenaOrb[]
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
                if (count === 1) {
                    const r = rects[0];
                    this._rasterizeRegion(grid, r.minX, r.maxX, r.minZ, r.maxZ, false);
                } else {
                    let uMinX = grid.size - 1, uMaxX = 0, uMinZ = grid.size - 1, uMaxZ = 0;
                    let sumArea = 0;
                    for (let i = 0; i < count; i++) {
                        const r = rects[i];
                        if (r.minX < uMinX) uMinX = r.minX;
                        if (r.maxX > uMaxX) uMaxX = r.maxX;
                        if (r.minZ < uMinZ) uMinZ = r.minZ;
                        if (r.maxZ > uMaxZ) uMaxZ = r.maxZ;
                        sumArea += (r.maxX - r.minX + 1) * (r.maxZ - r.minZ + 1);
                    }
                    const unionArea = (uMaxX - uMinX + 1) * (uMaxZ - uMinZ + 1);
                    if (unionArea <= sumArea * 1.45) {
                        this._rasterizeRegion(grid, uMinX, uMaxX, uMinZ, uMaxZ, false);
                    } else {
                        for (let i = 0; i < count; i++) {
                            const r = rects[i];
                            this._rasterizeRegion(grid, r.minX, r.maxX, r.minZ, r.maxZ, false);
                        }
                    }
                }
            }

            grid.clearDirty();
            this._minimapDirty = true;
        }

        if (this._minimapCooldown <= 0) {
            let orbSig = 0;
            if (orbs) {
                for (let i = 0; i < orbs.length; i++) {
                    const o = orbs[i];
                    if (o.active) orbSig = (orbSig * 31 + o.id * 17 + o.gx * 7 + o.gz) | 0;
                }
            }
            if (this._minimapDirty || orbSig !== this._lastOrbMiniSig) {
                this._rasterizeMinimap(grid, orbs);
                this._minimapDirty = false;
                this._lastOrbMiniSig = orbSig;
                this._minimapCooldown = MINIMAP_UPDATE_INTERVAL_SEC;
            }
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
        const wallDist = grid.wallDistGrid;
        const wallBoostCells = grid.config.WALL_BOOST_CELLS;
        const sample = this._ownerSample;
        const edgeCov = this._edgeCov;
        const rgba32 = this._rgba32;
        const pxG0 = this._pxG0;
        const pxG1 = this._pxG1;
        const pxT = this._pxT;
        const pxMod = this._pxMod;
        const scale = G / T;

        const pMinX = forceFullUpload ? 0 : Math.max(0, Math.floor((gMinX - 2) / scale));
        const pMaxX = forceFullUpload ? T - 1 : Math.min(T - 1, Math.ceil((gMaxX + 3) / scale));
        const pMinY = forceFullUpload ? 0 : Math.max(0, Math.floor((gMinZ - 2) / scale));
        const pMaxY = forceFullUpload ? T - 1 : Math.min(T - 1, Math.ceil((gMaxZ + 3) / scale));

        // Pass 1: Smooth bilinear iso-contour sampling + sub-pixel anti-aliasing coverage
        const sMinX = forceFullUpload ? 0 : Math.max(0, pMinX - 4);
        const sMaxX = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxX + 4);
        const sMinY = forceFullUpload ? 0 : Math.max(0, pMinY - 4);
        const sMaxY = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxY + BEVEL_PX + 4);

        for (let py = sMinY; py <= sMaxY; py++) {
            const gz0 = pxG0[py];
            const gz1 = pxG1[py];
            const ty = pxT[py];
            const ity = 1 - ty;
            const row0 = gz0 * G;
            const row1 = gz1 * G;
            const rowOut = py * T;

            for (let px = sMinX; px <= sMaxX; px++) {
                const gx0 = pxG0[px];
                const gx1 = pxG1[px];
                const a = owner[row0 + gx0];
                const b = owner[row0 + gx1];
                const c = owner[row1 + gx0];
                const d = owner[row1 + gx1];
                const outIdx = rowOut + px;

                // Fast path: because the 2x2 center block holds 0.5625 weight (0.75 * 0.75) in our separable
                // C1 bilinear-Gaussian kernel, uniform 2x2 blocks are mathematically guaranteed to have
                // coverage = 255 (if owned) or 0 (if empty) under the [0.44 .. 0.56] contour ramp!
                if (a === b && a === c && a === d) {
                    sample[outIdx] = a;
                    edgeCov[outIdx] = a > 0 && a !== CELL_OUTSIDE ? 255 : 0;
                    continue;
                }

                // Boundary pixel: exact C1-continuous 4x4 separable bilinear-Gaussian iso-contour
                // Eliminates grid stair-stepping completely with zero seams across cell edges
                const tx = pxT[px];
                const wx0 = 0.25 * (1 - tx);
                const wx1 = 0.25 * (2 - tx);
                const wx2 = 0.25 * (1 + tx);
                const wx3 = 0.25 * tx;

                const wz0 = 0.25 * ity;
                const wz1 = 0.25 * (2 - ty);
                const wz2 = 0.25 * (1 + ty);
                const wz3 = 0.25 * ty;

                const xm = gx0 > 0 ? gx0 - 1 : 0;
                const xp = gx1 + 1 < G ? gx1 + 1 : G - 1;
                const rPrev = (gz0 > 0 ? gz0 - 1 : 0) * G;
                const rNext = (gz1 + 1 < G ? gz1 + 1 : G - 1) * G;

                const ca = a === CELL_OUTSIDE ? 0 : a;
                const cb = b === CELL_OUTSIDE ? 0 : b;
                const cc = c === CELL_OUTSIDE ? 0 : c;
                const cd = d === CELL_OUTSIDE ? 0 : d;

                const s00 = owner[rPrev + xm], s01 = owner[rPrev + gx0], s02 = owner[rPrev + gx1], s03 = owner[rPrev + xp];
                const s10 = owner[row0 + xm],  s13 = owner[row0 + xp];
                const s20 = owner[row1 + xm],  s23 = owner[row1 + xp];
                const s30 = owner[rNext + xm], s31 = owner[rNext + gx0], s32 = owner[rNext + gx1], s33 = owner[rNext + xp];

                // Zero-allocation inline candidate evaluation (no inner closure allocations per pixel!)
                let bestId = 0;
                let bestW = 0;
                for (let ci = 0; ci < 4; ci++) {
                    const cand = ci === 0 ? ca : ci === 1 ? cb : ci === 2 ? cc : cd;
                    if (cand === 0) continue;
                    if (ci === 1 && cand === ca) continue;
                    if (ci === 2 && (cand === ca || cand === cb)) continue;
                    if (ci === 3 && (cand === ca || cand === cb || cand === cc)) continue;

                    let w = 0;
                    let rw = 0;
                    if (s00 === cand) rw += wx0;
                    if (s01 === cand) rw += wx1;
                    if (s02 === cand) rw += wx2;
                    if (s03 === cand) rw += wx3;
                    w += rw * wz0;

                    rw = 0;
                    if (s10 === cand) rw += wx0;
                    if (ca === cand) rw += wx1;
                    if (cb === cand) rw += wx2;
                    if (s13 === cand) rw += wx3;
                    w += rw * wz1;

                    rw = 0;
                    if (s20 === cand) rw += wx0;
                    if (cc === cand) rw += wx1;
                    if (cd === cand) rw += wx2;
                    if (s23 === cand) rw += wx3;
                    w += rw * wz2;

                    rw = 0;
                    if (s30 === cand) rw += wx0;
                    if (s31 === cand) rw += wx1;
                    if (s32 === cand) rw += wx2;
                    if (s33 === cand) rw += wx3;
                    w += rw * wz3;

                    if (w > bestW) {
                        bestW = w;
                        bestId = cand;
                    }
                }

                // Crisp organic anti-aliased edge ramp across the 0.50 iso-contour ([0.44 .. 0.56])
                if (bestId > 0 && bestW > 0.44) {
                    sample[outIdx] = bestId;
                    const cov = bestW >= 0.56 ? 255 : ((bestW - 0.44) * (255 / 0.12)) | 0;
                    edgeCov[outIdx] = cov > 255 ? 255 : cov < 0 ? 0 : cov;
                } else {
                    sample[outIdx] = CELL_EMPTY;
                    edgeCov[outIdx] = 0;
                }
            }
        }

        // Pass 2: Paint Paper.io 2 floor + Wall-Boost lane + soft southern bevel + anti-aliased territory
        const rMinX = forceFullUpload ? 0 : Math.max(0, pMinX - 2);
        const rMaxX = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxX + 2);
        const rMinY = forceFullUpload ? 0 : Math.max(0, pMinY - 2);
        const rMaxY = forceFullUpload ? T - 1 : Math.min(T - 1, pMaxY + BEVEL_PX + 2);

        const colBevelOwner = this._colBevelOwner;
        const colBevelRem = this._colBevelRem;
        const hasTheme = this._hasTheme;
        const colBase32 = this._colBase32;
        const colBevel32 = this._colBevel32;
        const colRim32 = this._colRim32;
        const colPat1_32 = this._colPat1_32;
        const colPat2_32 = this._colPat2_32;
        const patMaskById = this._patMaskById;

        for (let px = rMinX; px <= rMaxX; px++) {
            let bo = 0;
            let rem = 0;
            for (let dy = 1; dy <= BEVEL_PX; dy++) {
                const sy = rMinY - dy;
                if (sy < 0) break;
                const sIdx = sy * T + px;
                const above = sample[sIdx];
                if (above > 0 && above !== CELL_OUTSIDE && edgeCov[sIdx] >= 128) {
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
            const isGridY = (py & 15) === 0;
            const tileRow = pxMod[py] * PATTERN_TILE;
            const gridRow = pxG0[py] * G;
            const southRow = py + 2 < T ? (py + 2) * T : -1;
            const northRow = py - 2 >= 0 ? (py - 2) * T : -1;

            for (let px = rMinX; px <= rMaxX; px++) {
                const idx = row + px;
                const id = sample[idx];
                const cov = edgeCov[idx];

                const wDist = wallDist[gridRow + pxG0[px]];
                const isGrid = isGridY || (px & 15) === 0;
                const floorCol =
                    wDist > 0 && wDist <= wallBoostCells
                        ? isGrid
                            ? BOOST_LINE_32
                            : BOOST_FILL_32
                        : isGrid
                          ? GRID_LINE_32
                          : FLOOR_FILL_32;

                const prevRem = colBevelRem[px];
                const prevBo = colBevelOwner[px];

                if (id === CELL_EMPTY || id === CELL_OUTSIDE || cov === 0) {
                    if (prevRem > 0) {
                        colBevelRem[px] = prevRem - 1;
                        if (hasTheme[prevBo] === 1) {
                            // Soft graduated 4px southern bevel ramp for silky 3D slab depth
                            const bevelAlpha = prevRem === 1 ? 92 : prevRem === 2 ? 158 : prevRem === 3 ? 212 : 242;
                            rgba32[idx] = blendRGBA32(floorCol, colBevel32[prevBo], bevelAlpha);
                        } else {
                            rgba32[idx] = floorCol;
                        }
                    } else {
                        rgba32[idx] = floorCol;
                    }
                    continue;
                }

                let terrCol: number;
                if (hasTheme[id] !== 1) {
                    terrCol = FALLBACK_TERRITORY_32;
                } else {
                    const southId = southRow >= 0 ? sample[southRow + px] : CELL_EMPTY;
                    if (southId !== id && southId !== CELL_OUTSIDE && southId > 0) {
                        terrCol = colBevel32[id];
                    } else {
                        const northId = northRow >= 0 ? sample[northRow + px] : CELL_EMPTY;
                        const westId = px >= 2 ? sample[idx - 2] : CELL_EMPTY;
                        const eastId = px + 2 < T ? sample[idx + 2] : CELL_EMPTY;
                        if (northId !== id || westId !== id || eastId !== id) {
                            terrCol = colRim32[id];
                        } else {
                            const mask = patMaskById[id];
                            const pat = mask ? mask[tileRow + pxMod[px]] : 0;
                            terrCol = pat === 0 ? colBase32[id] : pat === 1 ? colPat1_32[id] : colPat2_32[id];
                        }
                    }
                }

                if (cov < 255) {
                    let underCol = floorCol;
                    if (prevRem > 0 && hasTheme[prevBo] === 1) {
                        const bevelAlpha = prevRem === 1 ? 92 : prevRem === 2 ? 158 : prevRem === 3 ? 212 : 242;
                        underCol = blendRGBA32(floorCol, colBevel32[prevBo], bevelAlpha);
                    }
                    rgba32[idx] = blendRGBA32(underCol, terrCol, cov);
                } else {
                    rgba32[idx] = terrCol;
                }

                // Update bevel state strictly for rows below `py` (matches column preload 100%)
                if (cov >= 128) {
                    colBevelOwner[px] = id;
                    colBevelRem[px] = BEVEL_PX;
                } else if (prevRem > 0) {
                    colBevelRem[px] = prevRem - 1;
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
                    const dstStart = row * w;
                    for (let col = 0; col < w; col++) {
                        dst32[dstStart + col] = src32[srcStart + col];
                    }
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

    private _rasterizeMinimap(grid: TerritoryGrid, orbs?: readonly ArenaOrb[]): void {
        const M = this._miniSize;
        const G = grid.size;
        const owner = grid.ownerGrid;
        const wallDist = grid.wallDistGrid;
        const rgba32 = this._miniRgba32;
        const miniToGx = this._miniToGx;
        const hasTheme = this._hasTheme;
        const colBase32 = this._colBase32;

        for (let py = 0; py < M; py++) {
            const rowG = miniToGx[py] * G;
            const rowM = py * M;
            for (let px = 0; px < M; px++) {
                const gIdx = rowG + miniToGx[px];
                const id = owner[gIdx];
                if (id === CELL_OUTSIDE) {
                    rgba32[rowM + px] = MINI_OUTSIDE_32;
                } else if (wallDist[gIdx] <= 2) {
                    rgba32[rowM + px] = MINI_BORDER_32;
                } else if (id === CELL_EMPTY) {
                    rgba32[rowM + px] = MINI_EMPTY_32;
                } else {
                    rgba32[rowM + px] = hasTheme[id] === 1 ? colBase32[id] : MINI_FALLBACK_32;
                }
            }
        }

        // Draw active Power-Up Orbs as crisp 3x3 indicator pips on the minimap
        if (orbs && orbs.length > 0) {
            const scaleToMini = M / G;
            for (let i = 0; i < orbs.length; i++) {
                const o = orbs[i];
                if (!o.active) continue;
                const mx = Math.floor(o.gx * scaleToMini);
                const my = Math.floor(o.gz * scaleToMini);
                const col =
                    o.type === 'speed'
                        ? MINI_ORB_SPEED_32
                        : o.type === 'shield'
                          ? MINI_ORB_SHIELD_32
                          : o.type === 'freeze'
                            ? MINI_ORB_FREEZE_32
                            : MINI_ORB_COIN_32;
                for (let dy = -1; dy <= 1; dy++) {
                    const y = my + dy;
                    if (y < 0 || y >= M) continue;
                    const rowM = y * M;
                    for (let dx = -1; dx <= 1; dx++) {
                        const x = mx + dx;
                        if (x < 0 || x >= M) continue;
                        rgba32[rowM + x] = col;
                    }
                }
            }
        }

        this.minimapTexture.uploadData(this._miniRgba);
    }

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
                const dx = (x - cx) / 1.45;
                const dy = (y - cy) / 2.2;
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

    /**
     * Builds a crisp star-triangulated XZ mesh matching any ArenaShapeId perimeter seamlessly!
     */
    private _createShapedArenaMesh(
        shape: ArenaShapeId,
        radius: number,
        worldSize: number,
        segments: number
    ): Mesh {
        const meta = getArenaShapeMeta(shape);
        const cx = meta.starCenterX * radius;
        const cz = meta.starCenterZ * radius;
        const invW = 1 / worldSize;

        const positions: number[] = [cx, 0, cz];
        const normals: number[] = [0, 1, 0];
        const uvs: number[] = [cx * invW + 0.5, cz * invW + 0.5];
        const indices: number[] = [];

        const boundary = sampleArenaBoundaryPoints(shape, radius, segments);
        for (let i = 0; i <= segments; i++) {
            const pt = boundary[i % segments];
            positions.push(pt.x, 0, pt.z);
            normals.push(0, 1, 0);
            uvs.push(pt.x * invW + 0.5, pt.z * invW + 0.5);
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
