export function normalizeAngle(a: number): number {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
}

export function shortestAngleDelta(from: number, to: number): number {
    return normalizeAngle(to - from);
}

export function moveTowardAngle(current: number, target: number, maxStep: number): { angle: number; delta: number } {
    const diff = shortestAngleDelta(current, target);
    if (Math.abs(diff) <= maxStep) {
        return { angle: normalizeAngle(target), delta: diff };
    }
    const step = Math.sign(diff) * maxStep;
    return { angle: normalizeAngle(current + step), delta: step };
}

export function clamp(value: number, min: number, max: number): number {
    return value < min ? min : value > max ? max : value;
}

export function distSq(ax: number, az: number, bx: number, bz: number): number {
    const dx = ax - bx;
    const dz = az - bz;
    return dx * dx + dz * dz;
}

export interface RandomSource {
    next(): number;
}

export class SeededRandom implements RandomSource {
    private _state: number;

    constructor(seed: number = 1337) {
        this._state = seed >>> 0;
        if (this._state === 0) this._state = 0x6d2b79f5;
    }

    next(): number {
        let t = (this._state += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
}

export class DefaultRandom implements RandomSource {
    next(): number {
        return Math.random();
    }
}
