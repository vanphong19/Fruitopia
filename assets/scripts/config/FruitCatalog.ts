export type FruitModelType = string;
export type TerritoryPatternType = 'seeds' | 'citrus' | 'melon' | 'dots' | 'lemon' | 'berry' | 'diamond';

export const RANDOM_FRUIT_ID = 'random';

export interface RGB {
    readonly r: number;
    readonly g: number;
    readonly b: number;
}

export interface FruitTheme {
    readonly id: string;
    readonly displayName: string;
    readonly shortLabel: string;
    readonly modelType: FruitModelType;
    /** Neutral multiplier for dedicated GLBs; fallback tint when reusing another mesh */
    readonly modelTint: RGB;
    /** Main top fill of owned territory */
    readonly territoryColor: RGB;
    /** Darker southern 3D extrusion bevel */
    readonly bevelColor: RGB;
    /** Lighter inner border / pattern highlight */
    readonly patternColor: RGB;
    /** Secondary contrast accent (e.g., dark watermelon seeds) */
    readonly patternAccent: RGB;
    /** Glossy active juice trail color */
    readonly trailColor: RGB;
    readonly patternType: TerritoryPatternType;
    readonly hexCss: string;
}

const AUTO_PATTERNS: readonly TerritoryPatternType[] = ['seeds', 'citrus', 'melon', 'dots', 'diamond'];

const CURATED_THEME_LIST: readonly FruitTheme[] = [
    {
        id: 'apple',
        displayName: 'Apple',
        shortLabel: 'Táo',
        modelType: 'apple',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 230, g: 57, b: 70 },
        bevelColor: { r: 162, g: 24, b: 38 },
        patternColor: { r: 255, g: 204, b: 196 },
        patternAccent: { r: 186, g: 36, b: 50 },
        trailColor: { r: 246, g: 92, b: 102 },
        patternType: 'seeds',
        hexCss: '#E63946',
    },
    {
        id: 'blueberry',
        displayName: 'Blueberry',
        shortLabel: 'Việt Quất',
        modelType: 'blueberry',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 59, g: 130, b: 246 },
        bevelColor: { r: 29, g: 78, b: 216 },
        patternColor: { r: 132, g: 186, b: 255 },
        patternAccent: { r: 38, g: 98, b: 224 },
        trailColor: { r: 115, g: 175, b: 255 },
        patternType: 'berry',
        hexCss: '#3B82F6',
    },
    {
        id: 'grape',
        displayName: 'Grape',
        shortLabel: 'Nho',
        modelType: 'grape',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 155, g: 84, b: 255 },
        bevelColor: { r: 100, g: 36, b: 204 },
        patternColor: { r: 196, g: 148, b: 255 },
        patternAccent: { r: 124, g: 56, b: 224 },
        trailColor: { r: 188, g: 136, b: 255 },
        patternType: 'dots',
        hexCss: '#9B54FF',
    },
    {
        id: 'lemon',
        displayName: 'Lemon',
        shortLabel: 'Chanh',
        modelType: 'lemon',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 255, g: 216, b: 46 },
        bevelColor: { r: 198, g: 152, b: 0 },
        patternColor: { r: 255, g: 242, b: 150 },
        patternAccent: { r: 242, g: 192, b: 18 },
        trailColor: { r: 255, g: 232, b: 112 },
        patternType: 'lemon',
        hexCss: '#FFD82E',
    },
    {
        id: 'orange',
        displayName: 'Orange',
        shortLabel: 'Cam',
        modelType: 'orange',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 255, g: 159, b: 28 },
        bevelColor: { r: 201, g: 108, b: 0 },
        patternColor: { r: 255, g: 210, b: 115 },
        patternAccent: { r: 255, g: 185, b: 68 },
        trailColor: { r: 255, g: 190, b: 84 },
        patternType: 'citrus',
        hexCss: '#FF9F1C',
    },
    {
        id: 'peach',
        displayName: 'Peach',
        shortLabel: 'Đào',
        modelType: 'peach',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 255, g: 140, b: 112 },
        bevelColor: { r: 206, g: 86, b: 62 },
        patternColor: { r: 255, g: 206, b: 186 },
        patternAccent: { r: 240, g: 108, b: 86 },
        trailColor: { r: 255, g: 172, b: 146 },
        patternType: 'dots',
        hexCss: '#FF8C70',
    },
    {
        id: 'pear',
        displayName: 'Pear',
        shortLabel: 'Lê',
        modelType: 'pear',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 170, g: 204, b: 42 },
        bevelColor: { r: 112, g: 144, b: 14 },
        patternColor: { r: 218, g: 240, b: 126 },
        patternAccent: { r: 136, g: 170, b: 24 },
        trailColor: { r: 196, g: 226, b: 84 },
        patternType: 'dots',
        hexCss: '#AACC2A',
    },
    {
        id: 'pineapple',
        displayName: 'Pineapple',
        shortLabel: 'Dứa',
        modelType: 'pineapple',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 244, g: 169, b: 0 },
        bevelColor: { r: 178, g: 112, b: 0 },
        patternColor: { r: 255, g: 216, b: 96 },
        patternAccent: { r: 204, g: 132, b: 0 },
        trailColor: { r: 255, g: 196, b: 56 },
        patternType: 'diamond',
        hexCss: '#F4A900',
    },
    {
        id: 'strawberry',
        displayName: 'Strawberry',
        shortLabel: 'Dâu Tây',
        modelType: 'strawberry',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 255, g: 68, b: 108 },
        bevelColor: { r: 196, g: 30, b: 73 },
        patternColor: { r: 255, g: 218, b: 102 },
        patternAccent: { r: 255, g: 128, b: 156 },
        trailColor: { r: 255, g: 118, b: 152 },
        patternType: 'seeds',
        hexCss: '#FF446C',
    },
    {
        id: 'watermelon',
        displayName: 'Watermelon',
        shortLabel: 'Dưa Hấu',
        modelType: 'watermelon',
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor: { r: 82, g: 214, b: 67 },
        bevelColor: { r: 42, g: 150, b: 34 },
        patternColor: { r: 145, g: 242, b: 118 },
        patternAccent: { r: 44, g: 82, b: 38 },
        trailColor: { r: 132, g: 238, b: 112 },
        patternType: 'melon',
        hexCss: '#52D643',
    },
];

export const CURATED_FRUIT_THEMES: Readonly<Record<string, FruitTheme>> = CURATED_THEME_LIST.reduce(
    (acc, theme) => {
        acc[theme.id] = theme;
        return acc;
    },
    {} as Record<string, FruitTheme>
);

export const FRUIT_THEMES: readonly FruitTheme[] = CURATED_THEME_LIST;

export const BOT_NAME_POOL: readonly string[] = [
    'Tangy',
    'Berry',
    'Melon',
    'Grapy',
    'Zesty',
    'Juicy',
    'Kiwi',
    'Peachy',
    'Mango',
    'Plummy',
    'Sunny',
    'Crisp',
];

/**
 * Normalizes a GLB / Prefab filename into a canonical fruit identifier.
 * Examples:
 * - "Orange_opt.prefab" -> "orange"
 * - "DragonFruit.glb"   -> "dragon_fruit"
 * - "Green Apple_opt"   -> "green_apple"
 */
export function normalizeFruitId(rawName: string): string {
    return rawName
        .trim()
        .replace(/\.prefab$/i, '')
        .replace(/\.glb$/i, '')
        .replace(/[-_\s]+opt$/i, '')
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

/**
 * Resolves the canonical raw fruit name from Cocos Prefab metadata across BOTH Editor Preview
 * (where prefab.name is empty '' and the name lives on the bundle path or prefab.data.name)
 * and built Web/Mobile bundles.
 */
export function resolveFruitNameFromAsset(
    bundlePath: string | undefined,
    prefabName: string | undefined,
    rootNodeName: string | undefined
): string {
    if (bundlePath) {
        // glTF sub-assets use "models/<GlbName>/<SceneName>"; standalone prefabs use "models/<PrefabName>"
        const parts = bundlePath.replace(/^\/+|\/+$/g, '').split('/').filter((s) => s.length > 0);
        if (parts.length >= 3) {
            return parts[parts.length - 2];
        }
        if (parts.length >= 1) {
            return parts[parts.length - 1];
        }
    }
    if (prefabName && prefabName.trim().length > 0) {
        return prefabName;
    }
    if (rootNodeName && rootNodeName.trim().length > 0) {
        return rootNodeName;
    }
    return '';
}

/**
 * Formats a canonical fruit id into a clean UI display name.
 * Example: "dragon_fruit" -> "Dragon Fruit"
 */
export function formatFruitDisplayName(id: string): string {
    const clean = normalizeFruitId(id);
    if (!clean) return 'Fruit';
    return clean
        .split('_')
        .filter((part) => part.length > 0)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

function hashString(str: string): number {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function hslToRgb(hDeg: number, s: number, l: number): RGB {
    const h = (((hDeg % 360) + 360) % 360) / 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
    const m = l - c / 2;

    let r1 = 0;
    let g1 = 0;
    let b1 = 0;
    if (h < 1 / 6) {
        r1 = c;
        g1 = x;
    } else if (h < 2 / 6) {
        r1 = x;
        g1 = c;
    } else if (h < 3 / 6) {
        g1 = c;
        b1 = x;
    } else if (h < 4 / 6) {
        g1 = x;
        b1 = c;
    } else if (h < 5 / 6) {
        r1 = x;
        b1 = c;
    } else {
        r1 = c;
        b1 = x;
    }

    return {
        r: Math.round((r1 + m) * 255),
        g: Math.round((g1 + m) * 255),
        b: Math.round((b1 + m) * 255),
    };
}

function rgbToHex(rgb: RGB): string {
    const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
    return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

/**
 * Deterministically synthesizes a vibrant, harmonious FruitTheme for any newly added GLB model
 * that has not been manually configured in CURATED_FRUIT_THEMES.
 */
export function createDynamicFruitTheme(rawId: string): FruitTheme {
    const id = normalizeFruitId(rawId) || 'fruit';
    const displayName = formatFruitDisplayName(id);
    const hash = hashString(id);

    const hue = hash % 360;
    const sat = 0.76 + ((hash >>> 8) % 12) / 100; // 0.76..0.87
    const territoryColor = hslToRgb(hue, sat, 0.54);
    const bevelColor = hslToRgb(hue, Math.min(0.92, sat + 0.04), 0.35);
    const patternColor = hslToRgb(hue, Math.max(0.65, sat - 0.05), 0.74);
    const patternAccent = hslToRgb(hue + 18, sat, 0.44);
    const trailColor = hslToRgb(hue, Math.min(0.95, sat + 0.05), 0.64);
    const patternType = AUTO_PATTERNS[(hash >>> 16) % AUTO_PATTERNS.length];

    return {
        id,
        displayName,
        shortLabel: displayName,
        modelType: id,
        modelTint: { r: 255, g: 255, b: 255 },
        territoryColor,
        bevelColor,
        patternColor,
        patternAccent,
        trailColor,
        patternType,
        hexCss: rgbToHex(territoryColor),
    };
}

/**
 * Builds the runtime fruit catalog from all discovered model ids in assets/resources/models/.
 * Uses curated palettes when available and zero-code generated themes for any brand-new GLB.
 * Falls back to the 10 curated fruits when discoveredModelIds is empty.
 */
export function buildFruitCatalog(discoveredModelIds: readonly string[]): FruitTheme[] {
    const uniqueIds = new Set<string>();
    for (let i = 0; i < discoveredModelIds.length; i++) {
        const id = normalizeFruitId(discoveredModelIds[i]);
        if (id && id !== RANDOM_FRUIT_ID) {
            uniqueIds.add(id);
        }
    }

    if (uniqueIds.size === 0) {
        return FRUIT_THEMES.slice();
    }

    const themes: FruitTheme[] = [];
    uniqueIds.forEach((id) => {
        themes.push(CURATED_FRUIT_THEMES[id] ?? createDynamicFruitTheme(id));
    });

    themes.sort((a, b) => a.displayName.localeCompare(b.displayName));
    return themes;
}

export function getFruitThemeById(id: string, pool: readonly FruitTheme[] = FRUIT_THEMES): FruitTheme {
    const normalized = normalizeFruitId(id);
    for (let i = 0; i < pool.length; i++) {
        if (pool[i].id === normalized) {
            return pool[i];
        }
    }
    if (normalized && CURATED_FRUIT_THEMES[normalized]) {
        return CURATED_FRUIT_THEMES[normalized];
    }
    return pool[0] ?? FRUIT_THEMES[0];
}
