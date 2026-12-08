/**
 * Zero-asset Web Audio API synthesizer for juicy casual SFX.
 * Safely degrades to silent no-op if Web Audio is unavailable or blocked.
 */
export class SoundSynth {
    private _enabled: boolean = true;
    private _ctx: AudioContext | null = null;

    public get enabled(): boolean {
        return this._enabled;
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
        } catch {
            // Ignore restricted audio environments
        }
    }

    public toggleMute(): boolean {
        this._enabled = !this._enabled;
        return this._enabled;
    }

    public playClick(): void {
        this._tone(520, 'sine', 0.06, 0.09, 680);
    }

    public playCapture(deltaPercent: number): void {
        const base = Math.min(720, 340 + deltaPercent * 42);
        this._tone(base, 'sine', 0.14, 0.12, base * 1.42);
        setTimeout(() => this._tone(base * 1.25, 'triangle', 0.12, 0.08, base * 1.65), 45);
    }

    public playKill(): void {
        this._tone(460, 'triangle', 0.11, 0.14, 920);
        setTimeout(() => this._tone(690, 'sine', 0.16, 0.12, 1180), 70);
    }

    public playGameOver(): void {
        this._tone(310, 'sawtooth', 0.22, 0.1, 145);
        setTimeout(() => this._tone(180, 'sawtooth', 0.3, 0.1, 82), 160);
    }

    public playVictory(): void {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, idx) => {
            setTimeout(() => this._tone(n, 'triangle', 0.22, 0.13), idx * 105);
        });
    }

    private _tone(
        freq: number,
        type: OscillatorType,
        duration: number,
        volume: number,
        slideTo?: number
    ): void {
        if (!this._enabled || !this._ctx) return;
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
}
