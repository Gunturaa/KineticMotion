import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

function safeJobId(raw: string | string[] | undefined): string {
  const s = Array.isArray(raw) ? raw[0] : raw ?? '';
  return s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `job_${Date.now()}`;
}

function writeRequestToFile(req: IncomingMessage, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(destPath);
    req.pipe(ws);
    ws.on('finish', () => resolve());
    ws.on('error', reject);
    req.on('error', reject);
  });
}

function runFfmpeg(ffmpegPath: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-400)}`));
    });
  });
}

function localMp4ExportPlugin(): Plugin {
  const audioUploads = new Map<string, string>();

  const attachMiddleware = (middlewares: {
    use: (route: string, fn: (req: IncomingMessage, res: ServerResponse) => void) => void;
  }) => {
    middlewares.use('/api/export-mp4/audio', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end('Method Not Allowed');
        return;
      }
      try {
        const jobId = safeJobId(req.headers['x-job-id']);
        const extHeader = String(req.headers['x-audio-ext'] ?? 'mp3').replace(/[^a-zA-Z0-9]/g, '') || 'mp3';
        const audioPath = path.join(os.tmpdir(), `kinetic-${jobId}-audio.${extHeader}`);
        await writeRequestToFile(req, audioPath);
        audioUploads.set(jobId, audioPath);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.statusCode = 500;
        res.end(err instanceof Error ? err.message : 'Failed to store audio');
      }
    });

    middlewares.use('/api/export-mp4/render', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end('Method Not Allowed');
        return;
      }

      const jobId = safeJobId(req.headers['x-job-id']);
      const clipStart = Math.max(0, parseFloat(String(req.headers['x-clip-start'] ?? '0')) || 0);
      const clipDuration = Math.max(0.5, parseFloat(String(req.headers['x-clip-duration'] ?? '10')) || 10);
      const fps = Math.max(24, Math.min(60, parseInt(String(req.headers['x-fps'] ?? '60'), 10) || 60));

      const videoPath = path.join(os.tmpdir(), `kinetic-${jobId}-video.webm`);
      const outPath = path.join(os.tmpdir(), `kinetic-${jobId}-out.mp4`);
      const audioPath = audioUploads.get(jobId);

      try {
        const ffmpegMod = await import('ffmpeg-static');
        const ffmpegPath = ffmpegMod.default as unknown as string;
        if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
          throw new Error('ffmpeg-static binary tidak ditemukan.');
        }

        await writeRequestToFile(req, videoPath);

        const args: string[] = ['-y', '-i', videoPath];
        if (audioPath && fs.existsSync(audioPath)) {
          args.push(
            '-ss',
            clipStart.toFixed(3),
            '-t',
            clipDuration.toFixed(3),
            '-i',
            audioPath,
            '-map',
            '0:v:0',
            '-map',
            '1:a:0',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '18',
            '-pix_fmt',
            'yuv420p',
            '-r',
            String(fps),
            '-c:a',
            'aac',
            '-b:a',
            '192k',
            '-shortest',
            '-movflags',
            '+faststart',
            outPath
          );
        } else {
          args.push(
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '18',
            '-pix_fmt',
            'yuv420p',
            '-r',
            String(fps),
            '-an',
            '-movflags',
            '+faststart',
            outPath
          );
        }

        await runFfmpeg(ffmpegPath, args);

        const mp4Buf = await fs.promises.readFile(outPath);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Length', String(mp4Buf.length));
        res.end(mp4Buf);
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(err instanceof Error ? err.message : 'MP4 conversion failed');
      } finally {
        audioUploads.delete(jobId);
        for (const p of [videoPath, outPath, audioPath]) {
          if (p && fs.existsSync(p)) {
            fs.promises.unlink(p).catch(() => {});
          }
        }
      }
    });
  };

  return {
    name: 'kinetic-local-mp4-export',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), localMp4ExportPlugin()],
});
