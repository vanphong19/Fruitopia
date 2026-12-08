import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'assets', 'resources', 'audio');
const SR = 16000;

fs.mkdirSync(OUT_DIR, { recursive: true });

function writeWav(filename, samples) {
    const numSamples = samples.length;
    const dataBytes = numSamples * 2;
    const buf = Buffer.alloc(44 + dataBytes);

    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + dataBytes, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); // PCM chunk size
    buf.writeUInt16LE(1, 20); // PCM format
    buf.writeUInt16LE(1, 22); // mono
    buf.writeUInt32LE(SR, 24);
    buf.writeUInt32LE(SR * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataBytes, 40);

    for (let i = 0; i < numSamples; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
    }

    const fullPath = path.join(OUT_DIR, filename);
    fs.writeFileSync(fullPath, buf);
    return buf.length;
}

function createBuffer(durationSec) {
    return new Float32Array(Math.max(1, Math.round(durationSec * SR)));
}

function addTone(buf, startSec, durSec, freqStart, freqEnd, gain, wave = 'sine', attackSec = 0.008) {
    const startIdx = Math.max(0, Math.floor(startSec * SR));
    const count = Math.floor(durSec * SR);
    const endIdx = Math.min(buf.length, startIdx + count);
    let phase = 0;

    for (let i = startIdx; i < endIdx; i++) {
        const local = i - startIdx;
        const t = local / Math.max(1, count - 1);
        const f = freqStart * Math.pow(Math.max(40, freqEnd) / Math.max(40, freqStart), t);
        phase += (2 * Math.PI * f) / SR;

        let v = 0;
        if (wave === 'sine') {
            v = Math.sin(phase);
        } else if (wave === 'triangle') {
            v = (2 / Math.PI) * Math.asin(Math.sin(phase));
        } else if (wave === 'soft_saw') {
            v = Math.sin(phase) * 0.72 + Math.sin(phase * 2) * 0.28 + Math.sin(phase * 3) * 0.12;
        } else if (wave === 'marimba') {
            v = Math.sin(phase) * 0.78 + Math.sin(phase * 4) * 0.16 * Math.exp(-t * 8);
        }

        const localSec = local / SR;
        const envIn = Math.min(1, localSec / Math.max(0.002, attackSec));
        const envOut = Math.pow(1 - t, 1.6);
        buf[i] += v * gain * envIn * envOut;
    }
}

function normalizeAndDeclick(buf, maxPeak = 0.86) {
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
    }
    if (peak > maxPeak && peak > 1e-6) {
        const scale = maxPeak / peak;
        for (let i = 0; i < buf.length; i++) buf[i] *= scale;
    }
    // 4ms de-click ramp on edges
    const fade = Math.min(Math.floor(SR * 0.004), Math.floor(buf.length / 4));
    for (let i = 0; i < fade; i++) {
        const f = i / fade;
        buf[i] *= f;
        buf[buf.length - 1 - i] *= f;
    }
    return buf;
}

const stats = [];

// 1. UI Click
{
    const b = createBuffer(0.075);
    addTone(b, 0, 0.065, 560, 780, 0.45, 'sine', 0.004);
    stats.push(['click.wav', writeWav('click.wav', normalizeAndDeclick(b, 0.7))]);
}

// 2. Territory Capture (juicy bubbly pop)
{
    const b = createBuffer(0.22);
    addTone(b, 0, 0.15, 380, 620, 0.48, 'sine', 0.006);
    addTone(b, 0.045, 0.16, 560, 920, 0.36, 'triangle', 0.008);
    stats.push(['capture.wav', writeWav('capture.wav', normalizeAndDeclick(b))]);
}

// 3. Kill / Slice Rival
{
    const b = createBuffer(0.28);
    addTone(b, 0, 0.13, 460, 960, 0.52, 'triangle', 0.005);
    addTone(b, 0.07, 0.19, 720, 1280, 0.46, 'sine', 0.008);
    stats.push(['kill.wav', writeWav('kill.wav', normalizeAndDeclick(b))]);
}

// 4. Wall Boost Whoosh Chime
{
    const b = createBuffer(0.18);
    addTone(b, 0, 0.16, 440, 820, 0.42, 'triangle', 0.01);
    addTone(b, 0.03, 0.14, 660, 1080, 0.25, 'sine', 0.01);
    stats.push(['wall_boost.wav', writeWav('wall_boost.wav', normalizeAndDeclick(b, 0.78))]);
}

// 5. Orb Pickup
{
    const b = createBuffer(0.22);
    addTone(b, 0, 0.1, 587.33, 880, 0.46, 'sine', 0.006);
    addTone(b, 0.06, 0.15, 880, 1174.66, 0.42, 'marimba', 0.006);
    stats.push(['orb_pickup.wav', writeWav('orb_pickup.wav', normalizeAndDeclick(b))]);
}

// 6. Orb Activate
{
    const b = createBuffer(0.26);
    addTone(b, 0, 0.15, 360, 840, 0.42, 'soft_saw', 0.008);
    addTone(b, 0.065, 0.18, 740, 1120, 0.42, 'sine', 0.008);
    stats.push(['orb_activate.wav', writeWav('orb_activate.wav', normalizeAndDeclick(b))]);
}

// 7. Orb Empty / No Target (gentle dull thud)
{
    const b = createBuffer(0.12);
    addTone(b, 0, 0.11, 290, 210, 0.38, 'triangle', 0.006);
    stats.push(['orb_empty.wav', writeWav('orb_empty.wav', normalizeAndDeclick(b, 0.65))]);
}

// 8. Shield Block
{
    const b = createBuffer(0.26);
    addTone(b, 0, 0.14, 740, 360, 0.5, 'triangle', 0.005);
    addTone(b, 0.07, 0.18, 540, 920, 0.44, 'sine', 0.006);
    stats.push(['shield_block.wav', writeWav('shield_block.wav', normalizeAndDeclick(b))]);
}

// 9. Milestone Reached
{
    const b = createBuffer(0.42);
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((f, idx) => addTone(b, idx * 0.065, 0.19, f, f * 1.01, 0.42, 'marimba', 0.006));
    stats.push(['milestone.wav', writeWav('milestone.wav', normalizeAndDeclick(b))]);
}

// 10. Hero Unlock Fanfare
{
    const b = createBuffer(0.58);
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => addTone(b, idx * 0.078, 0.24, f, f, 0.42, 'marimba', 0.007));
    stats.push(['unlock.wav', writeWav('unlock.wav', normalizeAndDeclick(b))]);
}

// 11. Game Over
{
    const b = createBuffer(0.5);
    addTone(b, 0, 0.24, 330, 165, 0.44, 'soft_saw', 0.01);
    addTone(b, 0.16, 0.32, 200, 92, 0.46, 'soft_saw', 0.01);
    stats.push(['game_over.wav', writeWav('game_over.wav', normalizeAndDeclick(b, 0.8))]);
}

// 12. Victory Fanfare
{
    const b = createBuffer(0.66);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => addTone(b, idx * 0.105, 0.28, f, f, 0.45, 'marimba', 0.007));
    addTone(b, 0.315, 0.32, 523.25, 523.25, 0.28, 'sine', 0.01);
    stats.push(['victory.wav', writeWav('victory.wav', normalizeAndDeclick(b))]);
}

// 13. Seamless Tropical Marimba BGM Loop (125 BPM, 8 beats = 3.84s = 61,440 samples exact!)
{
    const beatSec = 0.24; // 16th/8th groove pulse (16 steps = 3.84s)
    const steps = 16;
    const loopSec = beatSec * steps; // 3.84s exact
    const b = createBuffer(loopSec);
    const melody = [
        523.25, 659.25, 783.99, 659.25,
        880.0, 783.99, 659.25, 587.33,
        523.25, 659.25, 783.99, 1046.5,
        880.0, 783.99, 659.25, 587.33,
    ];
    const bass = [
        130.81, 0, 196.0, 0,
        174.61, 0, 220.0, 0,
        130.81, 0, 196.0, 0,
        146.83, 0, 196.0, 0,
    ];
    for (let s = 0; s < steps; s++) {
        const t0 = s * beatSec;
        addTone(b, t0, beatSec * 1.15, melody[s], melody[s], 0.22, 'marimba', 0.008);
        if (bass[s] > 0) {
            addTone(b, t0, beatSec * 1.85, bass[s], bass[s], 0.18, 'sine', 0.015);
        }
    }
    // Seamless wrap crossfade (last 20ms blends smoothly into start so loop has 0 click)
    const xf = Math.floor(SR * 0.02);
    for (let i = 0; i < xf; i++) {
        const alpha = i / xf;
        const tailIdx = b.length - xf + i;
        b[i] = b[i] * alpha + b[tailIdx] * (1 - alpha);
        b[tailIdx] *= 1 - alpha;
    }
    stats.push(['bgm_tropical.wav', writeWav('bgm_tropical.wav', normalizeAndDeclick(b, 0.52))]);
}

let totalBytes = 0;
for (const [name, bytes] of stats) {
    totalBytes += bytes;
    console.log(`  ${name.padEnd(20)} ${(bytes / 1024).toFixed(1)} KB`);
}
console.log(`TOTAL AUDIO ASSETS: ${stats.length} files, ${(totalBytes / 1024).toFixed(1)} KB`);
