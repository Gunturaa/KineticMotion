import { AudioMetrics, BeatMode } from '../types';

const SPEC_BINS = 32;
const WAVE_POINTS = 64;

export async function decodeAudioWaveform(file: File, buckets = 160): Promise<number[]> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const tempCtx = new AudioCtx();
    const audioBuffer = await tempCtx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / buckets));
    const peaks: number[] = [];
    let maxPeak = 0.01;

    for (let i = 0; i < buckets; i++) {
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      let sumSq = 0;
      const step = Math.max(1, Math.floor((end - start) / 64));
      let count = 0;
      for (let j = start; j < end; j += step) {
        const v = channelData[j];
        sumSq += v * v;
        count++;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, count));
      peaks.push(rms);
      if (rms > maxPeak) maxPeak = rms;
    }

    await tempCtx.close();
    return peaks.map((p) => Math.min(1, p / maxPeak));
  } catch {
    return [];
  }
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export async function sliceAudioToWavFile(
  file: File,
  startSec: number,
  endSec: number,
  targetSampleRate = 16000
): Promise<File> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tempCtx = new AudioCtx();

  try {
    const audioBuffer = await tempCtx.decodeAudioData(arrayBuffer);
    const totalDur = audioBuffer.duration;
    const safeStart = Math.max(0, Math.min(startSec, Math.max(0, totalDur - 0.3)));
    const safeEnd = Math.max(safeStart + 0.3, Math.min(endSec, totalDur));

    const srcRate = audioBuffer.sampleRate;
    const startSample = Math.floor(safeStart * srcRate);
    const endSample = Math.min(audioBuffer.length, Math.ceil(safeEnd * srcRate));
    const srcLen = Math.max(1, endSample - startSample);
    const numChannels = audioBuffer.numberOfChannels;

    // Downmix slice to mono Float32Array
    const mono = new Float32Array(srcLen);
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < srcLen; i++) {
        mono[i] += chData[startSample + i] / numChannels;
      }
    }

    // Resample mono slice to 16kHz (Whisper's native sample rate, ~32 KB/sec)
    const outRate = Math.min(targetSampleRate, srcRate);
    const outLen = Math.max(1, Math.round((srcLen * outRate) / srcRate));
    const ratio = srcLen / outLen;

    const wavBuffer = new ArrayBuffer(44 + outLen * 2);
    const view = new DataView(wavBuffer);

    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + outLen * 2, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, outRate, true);
    view.setUint32(28, outRate * 2, true); // byte rate
    view.setUint16(32, 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    writeAscii(view, 36, 'data');
    view.setUint32(40, outLen * 2, true);

    let offset = 44;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx0 = Math.floor(pos);
      const idx1 = Math.min(srcLen - 1, idx0 + 1);
      const frac = pos - idx0;
      const sample = mono[idx0] * (1 - frac) + mono[idx1] * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'clip';
    return new File([wavBuffer], `${baseName}_clip.wav`, { type: 'audio/wav' });
  } finally {
    await tempCtx.close().catch(() => {});
  }
}

/**
 * Generates a clean 16-second 120 BPM royalty-free synth/beat WAV clip in-memory
 * so first-time users without an MP3 handy can test beat-sync and video export in 1 click.
 */
export function generateDemoBeatWavFile(durationSec = 16, bpm = 120): File {
  const sampleRate = 22050;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const samples = new Float32Array(totalSamples);
  const beatDur = 60 / bpm;

  // Warm minor-9th chord progression (Am9 -> Fmaj7 -> Dm9 -> Em7)
  const chords = [
    [220.0, 261.63, 329.63, 392.0],
    [174.61, 220.0, 261.63, 329.63],
    [146.83, 220.0, 261.63, 329.63],
    [164.81, 246.94, 293.66, 392.0],
  ];
  const bassNotes = [55.0, 43.65, 36.71, 41.2];

  let noiseSeed = 1337;
  const nextNoise = () => {
    noiseSeed = (noiseSeed * 16807) % 2147483647;
    return noiseSeed / 1073741823.5 - 1;
  };

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = t / beatDur;
    const beatIdx = Math.floor(beatPos);
    const beatPhase = beatPos - beatIdx;
    const barIdx = Math.floor(beatIdx / 4) % chords.length;
    const step16 = Math.floor(beatPos * 4) % 16;
    const stepPhase = beatPos * 4 - Math.floor(beatPos * 4);

    // 1. Punchy 4-on-the-floor kick drum for crisp beat-reactive camera zoom
    const kickEnv = Math.exp(-beatPhase * 15);
    const kickFreq = 46 + 115 * Math.exp(-beatPhase * 32);
    const kick = Math.sin(2 * Math.PI * kickFreq * (beatPhase * beatDur)) * kickEnv * 0.62;

    // 2. Snare / clap on beats 2 & 4
    let snare = 0;
    if (beatIdx % 2 === 1) {
      const snareEnv = Math.exp(-beatPhase * 20);
      snare = (nextNoise() * 0.28 + Math.sin(2 * Math.PI * 190 * t) * 0.14) * snareEnv;
    }

    // 3. Soft 16th-note hi-hat groove
    const hatAccent = step16 % 2 === 0 ? 0.09 : 0.04;
    const hat = nextNoise() * Math.exp(-stepPhase * 36) * hatAccent;

    // 4. Sidechained sub-bass + warm synth pad
    const sidechain = Math.min(1, beatPhase * 3.8);
    const bass = Math.sin(2 * Math.PI * bassNotes[barIdx] * t) * 0.22 * sidechain;

    const chord = chords[barIdx];
    let pad = 0;
    for (let c = 0; c < chord.length; c++) {
      pad += Math.sin(2 * Math.PI * chord[c] * t) * 0.055;
    }
    pad *= sidechain;

    const edgeFade = Math.min(1, t * 4, Math.max(0, (durationSec - t) * 2.5));
    const mix = (kick + snare + hat + bass + pad) * edgeFade;
    samples[i] = Math.max(-0.96, Math.min(0.96, mix));
  }

  const dataByteLen = totalSamples * 2;
  const wavBuf = new ArrayBuffer(44 + dataByteLen);
  const view = new DataView(wavBuf);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataByteLen, true);

  let pos = 44;
  for (let i = 0; i < totalSamples; i++) {
    view.setInt16(pos, Math.round(samples[i] * 32767), true);
    pos += 2;
  }

  return new File([wavBuf], 'kinetic-demo-120bpm.wav', { type: 'audio/wav' });
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private exportGain: GainNode | null = null;
  private destNode: MediaStreamAudioDestinationNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private timeData: Uint8Array<ArrayBuffer> | null = null;
  private bassHistory: number[] = [];
  private lastBass = 0;
  private audioBeatHit = 0;
  private audioBeatCount = 0;
  private lastOnsetMs = 0;
  private connectedEl: HTMLAudioElement | null = null;

  public attach(audioEl: HTMLAudioElement): void {
    if (this.connectedEl === audioEl && this.ctx) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }

    if (!this.source) {
      this.source = this.ctx.createMediaElementSource(audioEl);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.65;
      this.exportGain = this.ctx.createGain();
      this.exportGain.gain.value = 1.0;
      this.destNode = this.ctx.createMediaStreamDestination();

      // Playback + real-time analysis path
      this.source.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Direct clean export path straight from source to MediaStreamDestination
      this.source.connect(this.exportGain);
      this.exportGain.connect(this.destNode);

      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Uint8Array(this.analyser.fftSize);
      this.connectedEl = audioEl;
    }
  }

  public async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  public getStreamDestination(): MediaStream | null {
    return this.destNode ? this.destNode.stream : null;
  }

  private buildSyntheticSpectrum(time: number, pulse: number): { spectrum: number[]; waveform: number[] } {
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

  private readLiveSpectrum(): { spectrum: number[]; waveform: number[] } {
    const spectrum: number[] = new Array(SPEC_BINS).fill(0);
    const waveform: number[] = new Array(WAVE_POINTS).fill(0);
    if (!this.analyser || !this.freqData || !this.timeData) {
      return { spectrum, waveform };
    }
    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getByteTimeDomainData(this.timeData);

    const usableFreq = Math.floor(this.freqData.length * 0.72);
    for (let i = 0; i < SPEC_BINS; i++) {
      const idx = Math.floor((i / SPEC_BINS) * usableFreq);
      spectrum[i] = this.freqData[idx] / 255;
    }
    for (let i = 0; i < WAVE_POINTS; i++) {
      const idx = Math.floor((i / WAVE_POINTS) * this.timeData.length);
      waveform[i] = (this.timeData[idx] - 128) / 128;
    }
    return { spectrum, waveform };
  }

  public sampleMetrics(
    isPlaying: boolean,
    currentTime: number,
    bpm: number,
    beatMode: BeatMode
  ): AudioMetrics {
    const hasLiveAudio = Boolean(isPlaying && this.analyser && this.freqData && this.timeData);

    // Mode: No Beat (clean smooth motion without beat kicks/shakes, visualizer still reads live audio gently)
    if (beatMode === 'none') {
      this.audioBeatHit = 0;
      const vis = hasLiveAudio
        ? this.readLiveSpectrum()
        : {
            spectrum: new Array(SPEC_BINS).fill(0.08),
            waveform: new Array(WAVE_POINTS).fill(0),
          };
      return {
        bass: 0,
        mid: 0,
        energy: 0,
        beatHit: 0,
        beatPhase: 0,
        beatCount: 0,
        beatSigned: 1,
        spectrum: vis.spectrum,
        waveform: vis.waveform,
      };
    }

    // Mode: BPM Clock
    if (beatMode === 'bpm') {
      const safeBpm = Math.max(40, Math.min(220, bpm || 124));
      const beatsPerSec = safeBpm / 60;
      const totalBeats = Math.max(0, currentTime * beatsPerSec);
      const beatCount = Math.floor(totalBeats);
      const beatPhase = totalBeats - beatCount;
      const beatSigned = beatCount % 2 === 0 ? 1 : -1;
      const bpmPulse = isPlaying ? Math.pow(Math.max(0, 1 - beatPhase * 1.45), 2.6) : 0;

      const vis = hasLiveAudio
        ? this.readLiveSpectrum()
        : this.buildSyntheticSpectrum(currentTime, isPlaying ? bpmPulse : 0.15);

      return {
        bass: bpmPulse * 0.78,
        mid: isPlaying ? Math.pow(Math.max(0, 1 - ((beatPhase + 0.5) % 1) * 1.8), 2) * 0.5 : 0,
        energy: bpmPulse * 0.7,
        beatHit: bpmPulse,
        beatPhase,
        beatCount,
        beatSigned,
        spectrum: vis.spectrum,
        waveform: vis.waveform,
      };
    }

    // Mode: Audio Synced
    if (!hasLiveAudio || !this.analyser || !this.freqData) {
      this.audioBeatHit *= 0.8;
      return {
        bass: 0,
        mid: 0,
        energy: 0,
        beatHit: this.audioBeatHit > 0.01 ? this.audioBeatHit : 0,
        beatPhase: 0,
        beatCount: this.audioBeatCount,
        beatSigned: this.audioBeatCount % 2 === 0 ? 1 : -1,
        spectrum: new Array(SPEC_BINS).fill(0.06),
        waveform: new Array(WAVE_POINTS).fill(0),
      };
    }

    const vis = this.readLiveSpectrum();
    const len = this.freqData.length;

    let bassSum = 0;
    const bassEnd = Math.max(4, Math.floor(len * 0.12));
    for (let i = 0; i < bassEnd; i++) {
      bassSum += this.freqData[i];
    }
    const liveBass = bassSum / (bassEnd * 255);

    let midSum = 0;
    const midEnd = Math.floor(len * 0.48);
    for (let i = bassEnd; i < midEnd; i++) {
      midSum += this.freqData[i];
    }
    const liveMid = midSum / (Math.max(1, midEnd - bassEnd) * 255);

    let totalSum = 0;
    for (let i = 0; i < len; i++) {
      totalSum += this.freqData[i];
    }
    const liveEnergy = totalSum / (len * 255);

    this.bassHistory.push(liveBass);
    if (this.bassHistory.length > 36) {
      this.bassHistory.shift();
    }
    const avgBass =
      this.bassHistory.reduce((acc, v) => acc + v, 0) / Math.max(1, this.bassHistory.length);

    const flux = Math.max(0, liveBass - this.lastBass);
    const nowMs = performance.now();
    const isPeak = liveBass > avgBass * 1.18 + 0.045 && flux > 0.025;

    if (isPeak && nowMs - this.lastOnsetMs > 150) {
      this.lastOnsetMs = nowMs;
      this.audioBeatCount += 1;
      const strength = Math.min(1, 0.55 + flux * 4.2 + (liveBass - avgBass) * 2.2);
      this.audioBeatHit = Math.max(this.audioBeatHit, strength);
    } else {
      this.audioBeatHit *= 0.84;
    }

    this.lastBass = liveBass;

    return {
      bass: liveBass,
      mid: liveMid,
      energy: liveEnergy,
      beatHit: this.audioBeatHit > 0.01 ? this.audioBeatHit : 0,
      beatPhase: 0,
      beatCount: this.audioBeatCount,
      beatSigned: this.audioBeatCount % 2 === 0 ? 1 : -1,
      spectrum: vis.spectrum,
      waveform: vis.waveform,
    };
  }
}
