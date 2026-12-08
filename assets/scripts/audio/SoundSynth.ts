import { AudioClip, AudioSource, Game, Node, game, resources, sys } from 'cc';

type ClipKey =
    | 'click'
    | 'capture'
    | 'kill'
    | 'wall_boost'
    | 'orb_pickup'
    | 'orb_activate'
    | 'orb_empty'
    | 'shield_block'
    | 'milestone'
    | 'unlock'
    | 'game_over'
    | 'victory'
    | 'bgm_tropical';

/**
 * Cross-platform Audio manager for Fruitopia 2.0:
 * - Primary: Cocos AudioSource + preloaded procedural WAV clips from `resources/audio/*`
 *   (works on both Web Mobile/Desktop and Android Native JSB).
 * - Fallback: Lightweight Web Audio API synthesizer on Web if clips are still loading or unavailable.
 * - Handles Web autoplay unlock on first user gesture, mute state, and App Hide/Show lifecycle.
 */
export class SoundSynth {
    private _enabled: boolean = true;
    private _bgmEnabled: boolean = false;
    private _userUnlocked: boolean = !sys.isBrowser;
    private _isHidden: boolean = false;
    private _destroyed: boolean = false;

    private _audioNode: Node | null = null;
    private _sfxSource: AudioSource | null = null;
    private _bgmSource: AudioSource | null = null;
    private readonly _clips: Map<string, AudioClip> = new Map();
    private _clipsLoading: boolean = false;
    private _clipsLoaded: boolean = false;

    private _ctx: AudioContext | null = null;
    private _bgmInterval: ReturnType<typeof setInterval> | null = null;
    private _bgmStep: number = 0;
    private readonly _pendingTimeouts: Set<ReturnType<typeof setTimeout>> = new Set();

    private static readonly BGM_VOLUME = 0.28;

    constructor(hostNode?: Node) {
        if (hostNode && hostNode.isValid) {
            this._audioNode = new Node('FruitIOAudioNode');
            hostNode.addChild(this._audioNode);

            this._sfxSource = this._audioNode.addComponent(AudioSource);
            this._sfxSource.playOnAwake = false;
            this._sfxSource.loop = false;
            this._sfxSource.volume = 1.0;

            this._bgmSource = this._audioNode.addComponent(AudioSource);
            this._bgmSource.playOnAwake = false;
            this._bgmSource.loop = true;
            this._bgmSource.volume = SoundSynth.BGM_VOLUME;

            // Defer audio clip preloading slightly so frame-0 scene & priority GLB loading never contend with WAV decoding
            this._schedule(() => this._preloadClips(), 450);
        }

        game.on(Game.EVENT_HIDE, this._onAppHide, this);
        game.on(Game.EVENT_SHOW, this._onAppShow, this);
    }

    public get enabled(): boolean {
        return this._enabled;
    }

    public get bgmEnabled(): boolean {
        return this._bgmEnabled;
    }

    public get loadedClipCount(): number {
        return this._clips.size;
    }

    public get isUsingAudioSource(): boolean {
        return Boolean(this._sfxSource && this._sfxSource.isValid && this._clips.size > 0);
    }

    private _preloadClips(): void {
        if (this._clipsLoading || this._clipsLoaded || this._destroyed) return;
        this._clipsLoading = true;
        resources.loadDir('audio', AudioClip, (err, clips) => {
            this._clipsLoading = false;
            if (this._destroyed) return;
            if (err || !clips) {
                return;
            }
            for (const clip of clips) {
                if (clip && clip.name) {
                    this._clips.set(clip.name, clip);
                }
            }
            this._clipsLoaded = this._clips.size > 0;
            if (this._bgmEnabled && this._userUnlocked && !this._isHidden) {
                this._syncBgmPlayback();
            }
        });
    }

    public unlock(): void {
        if (this._destroyed) return;
        this._userUnlocked = true;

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

        if (this._bgmEnabled && !this._isHidden) {
            this._syncBgmPlayback();
        }
    }

    public setSfxEnabled(on: boolean): void {
        this._enabled = on;
    }

    public setBgmEnabled(on: boolean): void {
        this._bgmEnabled = on;
        if (on) {
            if (this._userUnlocked && !this._isHidden) {
                this._syncBgmPlayback();
            }
        } else {
            this._stopBgm();
        }
    }

    public toggleMute(): boolean {
        this._enabled = !this._enabled;
        return this._enabled;
    }

    public playClick(): void {
        if (this._playClip('click', 0.65)) return;
        this._tone(520, 'sine', 0.06, 0.08, 680);
    }

    public playWallBoost(): void {
        if (this._playClip('wall_boost', 0.72)) return;
        this._tone(420, 'triangle', 0.12, 0.09, 760);
    }

    public playOrbPickup(): void {
        if (this._playClip('orb_pickup', 0.78)) return;
        this._tone(587.33, 'sine', 0.09, 0.1, 880);
        this._schedule(() => this._tone(880, 'triangle', 0.11, 0.08, 1174.66), 55);
    }

    public playOrbActivate(): void {
        if (this._playClip('orb_activate', 0.85)) return;
        this._tone(360, 'sawtooth', 0.14, 0.07, 840);
        this._schedule(() => this._tone(740, 'sine', 0.15, 0.09, 1046.5), 60);
    }

    public playOrbEmpty(): void {
        if (this._playClip('orb_empty', 0.7)) return;
        this._tone(210, 'triangle', 0.07, 0.08, 155);
        this._schedule(() => this._tone(165, 'triangle', 0.09, 0.07, 125), 65);
    }

    public playShieldBlock(): void {
        if (this._playClip('shield_block', 0.88)) return;
        this._tone(720, 'triangle', 0.12, 0.12, 340);
        this._schedule(() => this._tone(540, 'sine', 0.16, 0.1, 880), 65);
    }

    public playMilestone(): void {
        if (this._playClip('milestone', 0.82)) return;
        const notes = [587.33, 739.99, 880, 1174.66];
        notes.forEach((n, i) => this._schedule(() => this._tone(n, 'sine', 0.14, 0.1), i * 65));
    }

    public playUnlockFanfare(): void {
        if (this._playClip('unlock', 0.88)) return;
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, i) => this._schedule(() => this._tone(n, 'triangle', 0.2, 0.11), i * 80));
    }

    public playCapture(deltaPercent: number): void {
        const vol = Math.min(0.95, 0.62 + Math.max(0, deltaPercent) * 0.04);
        if (this._playClip('capture', vol)) return;
        const base = Math.min(720, 340 + deltaPercent * 42);
        this._tone(base, 'sine', 0.14, 0.11, base * 1.42);
        this._schedule(() => this._tone(base * 1.25, 'triangle', 0.12, 0.07, base * 1.65), 45);
    }

    public playKill(): void {
        if (this._playClip('kill', 0.9)) return;
        this._tone(460, 'triangle', 0.11, 0.13, 920);
        this._schedule(() => this._tone(690, 'sine', 0.16, 0.11, 1180), 70);
    }

    public playGameOver(): void {
        if (this._playClip('game_over', 0.85)) return;
        this._tone(310, 'sawtooth', 0.22, 0.09, 145);
        this._schedule(() => this._tone(180, 'sawtooth', 0.3, 0.09, 82), 160);
    }

    public playVictory(): void {
        if (this._playClip('victory', 0.92)) return;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((n, idx) => {
            this._schedule(() => this._tone(n, 'triangle', 0.22, 0.12), idx * 105);
        });
    }

    private _playClip(name: ClipKey, volume: number): boolean {
        if (!this._enabled || this._isHidden || this._destroyed) return true;
        if (sys.isBrowser && !this._userUnlocked) return true;
        const clip = this._clips.get(name);
        if (!clip || !this._sfxSource || !this._sfxSource.isValid) {
            return false;
        }
        try {
            this._sfxSource.playOneShot(clip, Math.max(0, Math.min(1, volume)));
            return true;
        } catch {
            return false;
        }
    }

    private _syncBgmPlayback(): void {
        if (this._destroyed || !this._bgmEnabled || this._isHidden) {
            this._stopBgm();
            return;
        }
        if (sys.isBrowser && !this._userUnlocked) {
            return;
        }

        const bgmClip = this._clips.get('bgm_tropical');
        if (bgmClip && this._bgmSource && this._bgmSource.isValid) {
            this._stopFallbackBgmLoop();
            try {
                if (this._bgmSource.clip !== bgmClip) {
                    this._bgmSource.clip = bgmClip;
                }
                this._bgmSource.loop = true;
                this._bgmSource.volume = SoundSynth.BGM_VOLUME;
                if (!this._bgmSource.playing) {
                    this._bgmSource.play();
                }
                return;
            } catch {
                // Fall through to Web Audio fallback if browser blocked AudioSource
            }
        }

        this._startFallbackBgmLoop();
    }

    private _stopBgm(): void {
        if (this._bgmSource && this._bgmSource.isValid) {
            try {
                if (this._bgmSource.playing) {
                    this._bgmSource.stop();
                }
            } catch {
                // Safe ignore
            }
        }
        this._stopFallbackBgmLoop();
    }

    private _onAppHide(): void {
        this._isHidden = true;
        if (this._bgmSource && this._bgmSource.isValid) {
            try {
                if (this._bgmSource.playing) {
                    this._bgmSource.pause();
                }
            } catch {
                // Safe ignore
            }
        }
        this._stopFallbackBgmLoop();
        if (this._ctx && this._ctx.state === 'running') {
            this._ctx.suspend().catch(() => {});
        }
    }

    private _onAppShow(): void {
        this._isHidden = false;
        if (this._destroyed) return;
        if (this._ctx && this._userUnlocked && this._ctx.state === 'suspended') {
            this._ctx.resume().catch(() => {});
        }
        if (this._bgmEnabled && this._userUnlocked) {
            this._syncBgmPlayback();
        }
    }

    private _startFallbackBgmLoop(): void {
        if (this._bgmInterval || !this._bgmEnabled || this._isHidden || typeof setInterval === 'undefined') return;
        const scale = [261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 392.0];
        this._bgmInterval = setInterval(() => {
            if (!this._bgmEnabled || this._isHidden || !this._ctx || this._ctx.state !== 'running') return;
            const note = scale[this._bgmStep % scale.length];
            this._bgmStep++;
            this._toneRaw(note, 'sine', 0.26, 0.024);
        }, 420);
    }

    private _stopFallbackBgmLoop(): void {
        if (this._bgmInterval) {
            clearInterval(this._bgmInterval);
            this._bgmInterval = null;
        }
    }

    private _schedule(fn: () => void, delayMs: number): void {
        if (this._destroyed || typeof setTimeout === 'undefined') return;
        const handle = setTimeout(() => {
            this._pendingTimeouts.delete(handle);
            if (!this._destroyed) fn();
        }, delayMs);
        this._pendingTimeouts.add(handle);
    }

    private _tone(freq: number, type: OscillatorType, duration: number, volume: number, slideTo?: number): void {
        if (!this._enabled || this._isHidden || this._destroyed) return;
        this._toneRaw(freq, type, duration, volume, slideTo);
    }

    private _toneRaw(freq: number, type: OscillatorType, duration: number, volume: number, slideTo?: number): void {
        if (!this._ctx || this._ctx.state !== 'running') return;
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
        this._destroyed = true;
        game.off(Game.EVENT_HIDE, this._onAppHide, this);
        game.off(Game.EVENT_SHOW, this._onAppShow, this);
        this._stopBgm();
        for (const handle of this._pendingTimeouts) {
            clearTimeout(handle);
        }
        this._pendingTimeouts.clear();
        if (this._ctx) {
            try {
                this._ctx.close().catch(() => {});
            } catch {
                // Safe ignore
            }
            this._ctx = null;
        }
        if (this._audioNode && this._audioNode.isValid) {
            this._audioNode.destroy();
        }
        this._audioNode = null;
        this._sfxSource = null;
        this._bgmSource = null;
        this._clips.clear();
    }
}
