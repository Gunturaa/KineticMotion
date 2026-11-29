import { AudioMetrics, BeatMode } from '../types';

const SPEC_BINS = 32;
const WAVE_POINTS = 64;

function buildSyntheticSpectrum(time: number, pulse: number): { spectrum: number[]; waveform: number[] } {
  const spectrum: number[] = [];
  for (let i = 0; i < SPEC_BINS; i++) {
    const f = i / SPEC_BINS;
    const val =
      (0.18 + pulse * 0.72 * (1 - f * 0.6)) *
      (0.55 + 0.45 * Math.sin(time * (4.5 + i * 0.7) + i * 1.3));
    spectrum.push(Math.max(0.05, Math.min(1, val)));
  }
  const waveform: number[] = [];
  for (let i = 0; i < WAVE_POINTS; i++) {
    const x = (i / WAVE_POINTS) * Math.PI * 4;
    const amp = 0.14 + pulse * 0.55;
    waveform.push(Math.sin(x + time * 8) * amp * Math.cos(x * 0.35 - time * 3));
  }
  return { spectrum, waveform };
}

export interface DeterministicAudioTimeline {
  sampleAtFrame: (frameIndex: number, time: number) => AudioMetrics;
}

export async function createDeterministicAudioTimeline(
  audioUrl: string | null,
  clipStart: number,
  clipEnd: number,
  fps: number,
  bpm: number,
  beatMode: BeatMode
): Promise<DeterministicAudioTimeline> {
  let pcm: Float32Array | null = null;
  let sampleRate = 44100;

  if (audioUrl) {
    try {
      const res = await fetch(audioUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        try {
          const audioBuffer = await ctx.decodeAudioData(buf);
          sampleRate = audioBuffer.sampleRate;
          const chCount = audioBuffer.numberOfChannels;
          const len = audioBuffer.length;
          const mono = new Float32Array(len);
          for (let c = 0; c < chCount; c++) {
            const ch = audioBuffer.getChannelData(c);
            for (let i = 0; i < len; i++) {
              mono[i] += ch[i] / chCount;
            }
          }
          pcm = mono;
        } finally {
          await ctx.close().catch(() => {});
        }
      }
    } catch {
      pcm = null;
    }
  }

  const totalFrames = Math.max(1, Math.round(Math.max(0.5, clipEnd - clipStart) * fps));
  const precomputedAudioMetrics: AudioMetrics[] = [];

  if (pcm) {
    const N = 128;
    const hann = new Float32Array(N);
    for (let n = 0; n < N; n++) {
      hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (N - 1)));
    }

    const bassHistory: number[] = [];
    let lastBass = 0;
    let lastOnsetMs = -9999;
    let audioBeatHit = 0;
    let audioBeatCount = 0;
    const decayPerFrame = Math.pow(0.84, 60 / fps);

    for (let f = 0; f < totalFrames; f++) {
      const t = clipStart + f / fps;
      const centerSample = Math.floor(t * sampleRate);

      // 64-point waveform
      const waveform: number[] = new Array(WAVE_POINTS).fill(0);
      const waveHalf = WAVE_POINTS * 4;
      for (let w = 0; w < WAVE_POINTS; w++) {
        const idx = centerSample - waveHalf + w * 8;
        waveform[w] = idx >= 0 && idx < pcm.length ? Math.max(-1, Math.min(1, pcm[idx])) : 0;
      }

      // 32-bin DFT spectrum over 128-sample window (subsampled step for bass->treble spread)
      const spectrum: number[] = new Array(SPEC_BINS).fill(0);
      const step = Math.max(1, Math.floor(sampleRate / 11025));
      for (let k = 0; k < SPEC_BINS; k++) {
        const binFreq = k + 1;
        let re = 0;
        let im = 0;
        for (let n = 0; n < N; n++) {
          const sIdx = centerSample - Math.floor((N * step) / 2) + n * step;
          const sample = sIdx >= 0 && sIdx < pcm.length ? pcm[sIdx] * hann[n] : 0;
          const angle = (2 * Math.PI * binFreq * n) / N;
          re += sample * Math.cos(angle);
          im -= sample * Math.sin(angle);
        }
        const mag = Math.sqrt(re * re + im * im) / (N * 0.22);
        spectrum[k] = Math.max(0, Math.min(1, mag));
      }

      const bassEnd = 4;
      const midEnd = 15;
      let bassSum = 0;
      for (let i = 0; i < bassEnd; i++) bassSum += spectrum[i];
      const liveBass = bassSum / bassEnd;

      let midSum = 0;
      for (let i = bassEnd; i < midEnd; i++) midSum += spectrum[i];
      const liveMid = midSum / (midEnd - bassEnd);

      let totalSum = 0;
      for (let i = 0; i < SPEC_BINS; i++) totalSum += spectrum[i];
      const liveEnergy = totalSum / SPEC_BINS;

      bassHistory.push(liveBass);
      if (bassHistory.length > Math.round(36 * (fps / 60))) {
        bassHistory.shift();
      }
      const avgBass = bassHistory.reduce((acc, v) => acc + v, 0) / Math.max(1, bassHistory.length);
      const flux = Math.max(0, liveBass - lastBass);
      const nowMs = t * 1000;
      const isPeak = liveBass > avgBass * 1.18 + 0.045 && flux > 0.025;

      if (isPeak && nowMs - lastOnsetMs > 150) {
        lastOnsetMs = nowMs;
        audioBeatCount += 1;
        const strength = Math.min(1, 0.55 + flux * 4.2 + (liveBass - avgBass) * 2.2);
        audioBeatHit = Math.max(audioBeatHit, strength);
      } else {
        audioBeatHit *= decayPerFrame;
      }
      lastBass = liveBass;

      precomputedAudioMetrics.push({
        bass: liveBass,
        mid: liveMid,
        energy: liveEnergy,
        beatHit: audioBeatHit > 0.01 ? audioBeatHit : 0,
        beatPhase: 0,
        beatCount: audioBeatCount,
        beatSigned: audioBeatCount % 2 === 0 ? 1 : -1,
        spectrum,
        waveform,
      });
    }
  }

  return {
    sampleAtFrame(frameIndex: number, currentTime: number): AudioMetrics {
      const pcmFrame = precomputedAudioMetrics[Math.min(precomputedAudioMetrics.length - 1, Math.max(0, frameIndex))];

      if (beatMode === 'none') {
        return {
          bass: 0,
          mid: 0,
          energy: 0,
          beatHit: 0,
          beatPhase: 0,
          beatCount: 0,
          beatSigned: 1,
          spectrum: pcmFrame ? pcmFrame.spectrum : new Array(SPEC_BINS).fill(0.08),
          waveform: pcmFrame ? pcmFrame.waveform : new Array(WAVE_POINTS).fill(0),
        };
      }

      if (beatMode === 'bpm') {
        const safeBpm = Math.max(40, Math.min(220, bpm || 124));
        const beatsPerSec = safeBpm / 60;
        const totalBeats = Math.max(0, currentTime * beatsPerSec);
        const beatCount = Math.floor(totalBeats);
        const beatPhase = totalBeats - beatCount;
        const beatSigned = beatCount % 2 === 0 ? 1 : -1;
        const bpmPulse = Math.pow(Math.max(0, 1 - beatPhase * 1.45), 2.6);
        const vis = pcmFrame
          ? { spectrum: pcmFrame.spectrum, waveform: pcmFrame.waveform }
          : buildSyntheticSpectrum(currentTime, bpmPulse);

        return {
          bass: bpmPulse * 0.78,
          mid: Math.pow(Math.max(0, 1 - ((beatPhase + 0.5) % 1) * 1.8), 2) * 0.5,
          energy: bpmPulse * 0.7,
          beatHit: bpmPulse,
          beatPhase,
          beatCount,
          beatSigned,
          spectrum: vis.spectrum,
          waveform: vis.waveform,
        };
      }

      if (pcmFrame) return pcmFrame;

      return {
        bass: 0,
        mid: 0,
        energy: 0,
        beatHit: 0,
        beatPhase: 0,
        beatCount: 0,
        beatSigned: 1,
        spectrum: new Array(SPEC_BINS).fill(0.06),
        waveform: new Array(WAVE_POINTS).fill(0),
      };
    },
  };
}
