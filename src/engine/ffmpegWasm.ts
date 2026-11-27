import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadingPromise: Promise<FFmpeg> | null = null;

async function getFfmpeg(onStatus?: (msg: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }
  if (ffmpegLoadingPromise) {
    return ffmpegLoadingPromise;
  }

  ffmpegLoadingPromise = (async () => {
    const ffmpeg = new FFmpeg();
    const baseURL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';

    onStatus?.('Memuat FFmpeg.wasm (pertama kali ~25MB)...');
    const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript');
    const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm');

    await ffmpeg.load({ coreURL, wasmURL });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await ffmpegLoadingPromise;
  } catch (err) {
    ffmpegLoadingPromise = null;
    throw err;
  }
}

export interface WasmTranscodeOptions {
  videoBlob: Blob;
  inputExt?: 'webm' | 'mp4';
  audioFile: File | null;
  clipStart: number;
  clipDuration: number;
  fps: number;
  format: 'mp4' | 'mov' | 'mov-alpha';
  onStatus?: (msg: string) => void;
}

export async function transcodeInBrowser(
  opts: WasmTranscodeOptions
): Promise<{ blob: Blob; ext: 'mp4' | 'mov' }> {
  const { videoBlob, inputExt = 'webm', audioFile, clipStart, clipDuration, fps, format, onStatus } = opts;
  const ffmpeg = await getFfmpeg(onStatus);

  const outExt: 'mp4' | 'mov' = format === 'mp4' ? 'mp4' : 'mov';
  const inputVideoName = `input.${inputExt}`;
  const audioExt = audioFile ? audioFile.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'mp3' : '';
  const inputAudioName = audioFile ? `input_audio.${audioExt}` : '';
  const outputName = `output.${outExt}`;

  const progressHandler = ({ progress }: { progress: number }) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
    onStatus?.(
      format === 'mov-alpha'
        ? `Render MOV Alpha di browser (${pct}%)...`
        : `Konversi ${outExt.toUpperCase()} di browser (${pct}%)...`
    );
  };

  ffmpeg.on('progress', progressHandler);

  try {
    onStatus?.(`Menyiapkan file ${outExt.toUpperCase()}...`);
    await ffmpeg.writeFile(inputVideoName, await fetchFile(videoBlob));
    if (audioFile && inputAudioName) {
      await ffmpeg.writeFile(inputAudioName, await fetchFile(audioFile));
    }

    const args: string[] = ['-y'];
    if (format === 'mov-alpha' && inputExt === 'webm') {
      args.push('-c:v', 'libvpx-vp9');
    }
    args.push('-i', inputVideoName);

    if (audioFile && inputAudioName) {
      args.push(
        '-ss',
        clipStart.toFixed(3),
        '-t',
        clipDuration.toFixed(3),
        '-i',
        inputAudioName,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0'
      );
    }

    if (format === 'mov-alpha') {
      args.push(
        '-c:v',
        'prores_ks',
        '-profile:v',
        '4444',
        '-vendor',
        'apl0',
        '-bits_per_mb',
        '8000',
        '-pix_fmt',
        'yuva444p10le',
        '-r',
        String(fps)
      );
    } else {
      args.push(
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:v',
        'libx264',
        '-profile:v',
        'high',
        '-level:v',
        '4.2',
        '-preset',
        'ultrafast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-tag:v',
        'avc1',
        '-fps_mode',
        'cfr',
        '-r',
        String(fps)
      );
    }

    if (audioFile && inputAudioName) {
      args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-shortest');
    } else {
      args.push('-an');
    }

    args.push('-movflags', '+faststart', outputName);

    onStatus?.(`Mengonversi ${outExt.toUpperCase()} di browser...`);
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      throw new Error(`FFmpeg.wasm exited with code ${exitCode}`);
    }

    const data = await ffmpeg.readFile(outputName);
    const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new TextEncoder().encode(String(data));
    const mime = outExt === 'mov' ? 'video/quicktime' : 'video/mp4';
    return {
      blob: new Blob([bytes.buffer], { type: mime }),
      ext: outExt,
    };
  } finally {
    ffmpeg.off('progress', progressHandler);
    for (const f of [inputVideoName, inputAudioName, outputName]) {
      if (f) {
        ffmpeg.deleteFile(f).catch(() => {});
      }
    }
  }
}
