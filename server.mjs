import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const audioUploads = new Map();

function safeJobId(raw) {
  const s = Array.isArray(raw) ? raw[0] : raw || '';
  return s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `job_${Date.now()}`;
}

function writeRequestToFile(req, destPath) {
  return new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(destPath);
    req.pipe(ws);
    ws.on('finish', () => resolve());
    ws.on('error', reject);
    req.on('error', reject);
  });
}

function runFfmpeg(ffmpegPath, args) {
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

async function handleAudioUpload(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('Method Not Allowed');
    return;
  }
  try {
    const jobId = safeJobId(req.headers['x-job-id']);
    const extHeader = String(req.headers['x-audio-ext'] || 'mp3').replace(/[^a-zA-Z0-9]/g, '') || 'mp3';
    const audioPath = path.join(os.tmpdir(), `kinetic-${jobId}-audio.${extHeader}`);
    await writeRequestToFile(req, audioPath);
    audioUploads.set(jobId, audioPath);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(err instanceof Error ? err.message : 'Failed to store audio');
  }
}

async function handleRenderMp4(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'text/plain' });
    res.end('Method Not Allowed');
    return;
  }

  const jobId = safeJobId(req.headers['x-job-id']);
  const clipStart = Math.max(0, parseFloat(String(req.headers['x-clip-start'] || '0')) || 0);
  const clipDuration = Math.max(0.5, parseFloat(String(req.headers['x-clip-duration'] || '10')) || 10);
  const fps = Math.max(24, Math.min(60, parseInt(String(req.headers['x-fps'] || '60'), 10) || 60));
  const outFormatRaw = String(req.headers['x-output-format'] || 'mp4').toLowerCase();
  const outFormat = outFormatRaw === 'mov' || outFormatRaw === 'mov-alpha' ? outFormatRaw : 'mp4';
  const outExt = outFormat === 'mp4' ? 'mp4' : 'mov';
  const inExt = String(req.headers['x-input-ext'] || 'webm').toLowerCase() === 'mp4' ? 'mp4' : 'webm';

  const videoPath = path.join(os.tmpdir(), `kinetic-${jobId}-video.${inExt}`);
  const outPath = path.join(os.tmpdir(), `kinetic-${jobId}-out.${outExt}`);
  const audioPath = audioUploads.get(jobId);

  try {
    const ffmpegPath = ffmpegStatic;
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      throw new Error('ffmpeg-static binary tidak ditemukan.');
    }

    await writeRequestToFile(req, videoPath);

    const args = ['-y'];
    if (outFormat === 'mov-alpha' && inExt === 'webm') {
      args.push('-c:v', 'libvpx-vp9');
    }
    args.push('-i', videoPath);

    const hasAudioFile = Boolean(audioPath && fs.existsSync(audioPath));
    if (hasAudioFile && audioPath) {
      args.push('-ss', clipStart.toFixed(3), '-t', clipDuration.toFixed(3), '-i', audioPath);
      args.push('-map', '0:v:0', '-map', '1:a:0');
    }

    if (outFormat === 'mov-alpha') {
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
        'veryfast',
        '-crf',
        '18',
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

    if (hasAudioFile) {
      args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-shortest');
    } else {
      args.push('-an');
    }

    args.push('-movflags', '+faststart', outPath);

    await runFfmpeg(ffmpegPath, args);

    const outBuf = await fs.promises.readFile(outPath);
    res.writeHead(200, {
      'Content-Type': outExt === 'mov' ? 'video/quicktime' : 'video/mp4',
      'Content-Length': String(outBuf.length),
    });
    res.end(outBuf);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(err instanceof Error ? err.message : 'MP4 conversion failed');
  } finally {
    audioUploads.delete(jobId);
    for (const p of [videoPath, outPath, audioPath]) {
      if (p && fs.existsSync(p)) {
        fs.promises.unlink(p).catch(() => {});
      }
    }
  }
}

function serveStatic(req, res, pathname) {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Folder dist/ belum ada. Jalankan "npm run build" terlebih dahulu.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, ffmpeg: Boolean(ffmpegStatic) }));
    return;
  }

  if (url.pathname === '/api/export-mp4/audio') {
    handleAudioUpload(req, res);
    return;
  }

  if (url.pathname === '/api/export-mp4/render') {
    handleRenderMp4(req, res);
    return;
  }

  serveStatic(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`KINETIC // Lirik Studio production server listening on http://${HOST}:${PORT}`);
});
