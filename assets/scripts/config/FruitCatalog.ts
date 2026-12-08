export type FruitModelType = 'strawberry' | 'orange';
export type TerritoryPatternType = 'seeds' | 'citrus' | 'melon' | 'dots' | 'lemon' | 'berry';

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
    /** Subtle albedo multiplier tint applied to the GLB material */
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

export const FRUIT_THEMES: readonly FruitTheme[] = [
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
        id: 'watermelon',
        displayName: 'Melon',
        shortLabel: 'Dưa Hấu',
        modelType: 'orange',
        modelTint: { r: 120, g: 245, b: 118 },
        territoryColor: { r: 82, g: 214, b: 67 },
        bevelColor: { r: 42, g: 150, b: 34 },
        patternColor: { r: 145, g: 242, b: 118 },
        patternAccent: { r: 44, g: 82, b: 38 },
        trailColor: { r: 132, g: 238, b: 112 },
        patternType: 'melon',
        hexCss: '#52D643',
    },
    {
        id: 'grape',
        displayName: 'Grape',
        shortLabel: 'Nho',
        modelType: 'strawberry',
        modelTint: { r: 186, g: 132, b: 255 },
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
        modelType: 'orange',
        modelTint: { r: 255, g: 245, b: 110 },
        territoryColor: { r: 255, g: 216, b: 46 },
        bevelColor: { r: 198, g: 152, b: 0 },
        patternColor: { r: 255, g: 242, b: 150 },
        patternAccent: { r: 242, g: 192, b: 18 },
        trailColor: { r: 255, g: 232, b: 112 },
        patternType: 'lemon',
        hexCss: '#FFD82E',
    },
    {
        id: 'blueberry',
        displayName: 'Berry',
        shortLabel: 'Việt Quất',
        modelType: 'strawberry',
        modelTint: { r: 112, g: 174, b: 255 },
        territoryColor: { r: 59, g: 130, b: 246 },
        bevelColor: { r: 29, g: 78, b: 216 },
        patternColor: { r: 132, g: 186, b: 255 },
        patternAccent: { r: 38, g: 98, b: 224 },
        trailColor: { r: 115, g: 175, b: 255 },
        patternType: 'berry',
        hexCss: '#3B82F6',
    },
];

export const PLAYABLE_FRUIT_IDS: readonly string[] = ['strawberry', 'orange'];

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
];

export function getFruitThemeById(id: string): FruitTheme {
    for (let i = 0; i < FRUIT_THEMES.length; i++) {
        if (FRUIT_THEMES[i].id === id) {
            return FRUIT_THEMES[i];
        }
    }
    return FRUIT_THEMES[0];
}
