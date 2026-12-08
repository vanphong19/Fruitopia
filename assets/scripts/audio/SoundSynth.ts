/**
 * Zero-asset Web Audio API synthesizer for Fruitopia 2.0:
 * - Juicy casual SFX (click, capture, kill, wall-boost chime, orb pickup/activate, shield block, milestone, unlock fanfare)
 * - Optional lightweight procedural tropical BGM pulse controllable from Settings
 */
export class SoundSynth {
    private _enabled: boolean = true;
    private _bgmEnabled: boolean = false;
    private _ctx: AudioContext | null = null;
    private _bgmInterval: ReturnType<typeof setInterval> | null = null;
    private _bgmStep: number = 0;

    public get enabled(): boolean {
        return this._enabled;
    }

    public get bgmEnabled(): boolean {
        return this._bgmEnabled;
    }

    public unlock(): void {
        try {
            if (!this._ctx && typeof window !== 'undefined') {
                const Ctor =
                    window.AudioContext ||
                    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
                if (Ctor) {
                    this._ctx = new Ctor();
                }
            }
            if (this._ctx && this._ctx.state === 'suspended') {
                this._ctx.resume().catch(() => {});
            }
            if (this._bgmEnabled && !this._bgmInterval) {
                this._startBgmLoop();
            }
        } catch {
            // Ignore restricted audio environments
        }
    }

    public setSfxEnabled(on: boolean): void {
        this._enabled = on;
    }

    public setBgmEnabled(on: boolean): void {
        this._bgmEnabled = on;
        if (on) {
            this.unlock();
            this._startBgmLoop();
        } else {
            this._stopBgmLoop();
        }
    }

    public toggleMute(): boolean {
        this._enabled = !this._enabled;
        return this._enabled;
    }

    public playClick(): void {
        this._tone(520, 'sine', 0.06, 0.08, 680);
    }

    public playWallBoost(): void {
        this._tone(420, 'triangle', 0.12, 0.09, 760);
    }

    public playOrbPickup(): void {
        this._tone(587.33, 'sine', 0.09, 0.1, 880);
        setTimeout(() => this._tone(880, 'triangle', 0.11, 0.08, 1174.66), 55);
    }

    public playOrbActivate(): void {
        this._tone(360, 'sawtooth', 0.14, 0.07, 840);
        setTimeout(() => this._tone(740, 'sine', 0.15, 0.09, 1046.5), 60);
    }

    public playShieldBlock(): void {
        this._tone(720, 'triangle', 0.12, 0.12, 340);
        setTimeout(() => this._tone(540, 'sine', 0.16, 0.1, 880), 65);
    }

    public playMilestone(): void {
        const notes = [587.33, 739.99, 880, 1174.66];
        notes.forEach((n, i) => setTimeout(() => this._tone(n, 'sine', 0.14, 0.1), i * 65));
    }

    public playUnlockFanfare(): void {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, i) => setTimeout(() => this._tone(n, 'triangle', 0.2, 0.11), i * 80));
    }

    public playCapture(deltaPercent: number): void {
        const base = Math.min(720, 340 + deltaPercent * 42);
        this._tone(base, 'sine', 0.14, 0.11, base * 1.42);
        setTimeout(() => this._tone(base * 1.25, 'triangle', 0.12, 0.07, base * 1.65), 45);
    }

    public playKill(): void {
        this._tone(460, 'triangle', 0.11, 0.13, 920);
        setTimeout(() => this._tone(690, 'sine', 0.16, 0.11, 1180), 70);
    }

    public playGameOver(): void {
        this._tone(310, 'sawtooth', 0.22, 0.09, 145);
        setTimeout(() => this._tone(180, 'sawtooth', 0.3, 0.09, 82), 160);
    }

    public playVictory(): void {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, idx) => {
            setTimeout(() => this._tone(n, 'triangle', 0.22, 0.12), idx * 105);
        });
    }

    private _startBgmLoop(): void {
        if (this._bgmInterval || !this._bgmEnabled || typeof setInterval === 'undefined') return;
        const scale = [261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 392.0];
        this._bgmInterval = setInterval(() => {
            if (!this._bgmEnabled || !this._ctx || this._ctx.state !== 'running') return;
            const note = scale[this._bgmStep % scale.length];
            this._bgmStep++;
            this._toneRaw(note, 'sine', 0.26, 0.024);
        }, 420);
    }

    private _stopBgmLoop(): void {
        if (this._bgmInterval) {
            clearInterval(this._bgmInterval);
            this._bgmInterval = null;
        }
    }

    private _tone(freq: number, type: OscillatorType, duration: number, volume: number, slideTo?: number): void {
        if (!this._enabled) return;
        this._toneRaw(freq, type, duration, volume, slideTo);
    }

    private _toneRaw(freq: number, type: OscillatorType, duration: number, volume: number, slideTo?: number): void {
        if (!this._ctx) return;
        try {
            const now = this._ctx.currentTime;
            const osc = this._ctx.createOscillator();
            const gain = this._ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, now);
            if (slideTo) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
            }
            gain.gain.setValueAtTime(volume, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
            osc.connect(gain);
            gain.connect(this._ctx.destination);
            osc.start(now);
            osc.stop(now + duration);
        } catch {
            // Safe ignore
        }
    }

    public destroy(): void {
        this._stopBgmLoop();
    }
}
