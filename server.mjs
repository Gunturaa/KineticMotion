import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';
import { RenderManager } from './render-server/renderManager.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env automatically on Node 18+ when starting server.mjs
const envFilePath = path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
  for (const rawLine of fs.readFileSync(envFilePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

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
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB hard cap against disk exhaustion
const UPLOAD_TTL_MS = 10 * 60 * 1000;

function cleanupStaleUploads() {
  const now = Date.now();
  for (const [id, entry] of audioUploads.entries()) {
    if (now - entry.createdAt > UPLOAD_TTL_MS) {
      audioUploads.delete(id);
      if (entry.path && fs.existsSync(entry.path)) {
        fs.promises.unlink(entry.path).catch(() => {});
      }
    }
  }
}

setInterval(cleanupStaleUploads, 5 * 60 * 1000).unref();

function safeJobId(raw) {
  const s = Array.isArray(raw) ? raw[0] : raw || '';
  return s.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `job_${Date.now()}`;
}

function writeRequestToFile(req, destPath, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    let received = 0;
    let settled = false;
    const ws = fs.createWriteStream(destPath);

    const fail = (err) => {
      if (settled) return;
      settled = true;
      ws.destroy();
      fs.promises.unlink(destPath).catch(() => {});
      reject(err);
    };

    req.on('data', (chunk) => {
      received += chunk.length;
      if (received > maxBytes) {
        req.pause();
        const err = new Error('Payload too large');
        err.statusCode = 413;
        fail(err);
      }
    });
    req.on('error', fail);
    ws.on('error', fail);
    ws.on('finish', () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });
    req.pipe(ws);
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
    const extHeader = String(req.headers['x-audio-ext'] || 'mp3').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'mp3';
    const audioPath = path.join(os.tmpdir(), `kinetic-${jobId}-audio.${extHeader}`);
    await writeRequestToFile(req, audioPath);
    audioUploads.set(jobId, { path: audioPath, createdAt: Date.now() });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  } catch (err) {
    const status = err && err.statusCode === 413 ? 413 : 500;
    res.writeHead(status, { 'Content-Type': 'text/plain' });
    res.end(status === 413 ? 'Audio file exceeds maximum size limit.' : 'Failed to store audio.');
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
  const audioEntry = audioUploads.get(jobId);
  const audioPath = audioEntry ? audioEntry.path : undefined;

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
    const status = err && err.statusCode === 413 ? 413 : 500;
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(status === 413 ? 'Video payload exceeds maximum size limit.' : 'Video conversion failed.');
  } finally {
    audioUploads.delete(jobId);
    for (const p of [videoPath, outPath, audioPath]) {
      if (p && fs.existsSync(p)) {
        fs.promises.unlink(p).catch(() => {});
      }
    }
  }
}

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://kinetic.web.id',
  'https://www.kinetic.web.id',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

function getAllowedOrigins() {
  const raw = process.env.ALLOWED_ORIGINS;
  if (!raw) return DEFAULT_ALLOWED_ORIGINS;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  const allowed = getAllowedOrigins();
  if (allowed.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin) || /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-InstaBox-Secret, x-asset-kind, x-asset-name, x-layer-id, x-frame-index'
    );
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('JSON payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function readBinaryBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Frame payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function extractBearerToken(req, url) {
  const auth = String(req.headers.authorization || '');
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return url.searchParams.get('token') || '';
}

function isLocalhostRequest(req) {
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

const renderManager = new RenderManager({
  getInternalOrigin: () => `http://127.0.0.1:${PORT}`,
});

function serveStatic(req, res, pathname) {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.resolve(DIST_DIR, safePath === '/' ? 'index.html' : safePath.replace(/^\/+/, ''));
  const resolvedDist = path.resolve(DIST_DIR);

  if (filePath !== resolvedDist && !filePath.startsWith(resolvedDist + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(resolvedDist, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Folder dist/ belum ada. Jalankan "npm run build" terlebih dahulu.');
    return;
  }

  applySecurityHeaders(res);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === '/api/health') {
    const caps = await renderManager.getCapabilities();
    sendJson(res, 200, caps);
    return;
  }

  // Create new server-side render job
  if (url.pathname === '/api/render/jobs' && req.method === 'POST') {
    if (!renderManager.verifyApiSecret(req)) {
      sendJson(res, 401, { error: 'Unauthorized InstaBox render secret.' });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
      const job = renderManager.createJob(body, clientIp);
      sendJson(res, 201, {
        jobId: job.id,
        uploadToken: job.uploadToken,
        status: job.status,
        totalFrames: job.totalFrames,
      });
    } catch (err) {
      const status = err && err.statusCode ? err.statusCode : 400;
      sendJson(res, status, { error: err instanceof Error ? err.message : 'Gagal membuat job render.' });
    }
    return;
  }

  // Scoped job endpoints: /api/render/jobs/:jobId[/action]
  const jobMatch = url.pathname.match(/^\/api\/render\/jobs\/([a-zA-Z0-9_-]+)(?:\/(assets|start|cancel|download))?$/);
  if (jobMatch) {
    const [, jobId, action] = jobMatch;
    const job = renderManager.getJob(jobId);
    if (!job) {
      sendJson(res, 404, { error: 'Job render tidak ditemukan atau sudah kedaluwarsa.' });
      return;
    }

    const token = extractBearerToken(req, url);
    if (!renderManager.verifyJobToken(job.id, token) && !renderManager.verifyApiSecret(req)) {
      sendJson(res, 401, { error: 'Token job tidak valid atau sudah kedaluwarsa.' });
      return;
    }

    if (!action && req.method === 'GET') {
      sendJson(res, 200, renderManager.serializeJobStatus(job));
      return;
    }

    if (action === 'assets' && req.method === 'POST') {
      try {
        const kind = String(req.headers['x-asset-kind'] || 'layer') === 'audio' ? 'audio' : 'layer';
        const layerId = String(req.headers['x-layer-id'] || '');
        const rawName = String(req.headers['x-asset-name'] || 'asset.bin');
        const stored = await renderManager.saveUploadedAsset(job, req, kind, layerId, rawName);
        sendJson(res, 200, { ok: true, ...stored });
      } catch (err) {
        const status = err && err.statusCode ? err.statusCode : 500;
        sendJson(res, status, { error: err instanceof Error ? err.message : 'Gagal mengunggah aset.' });
      }
      return;
    }

    if (action === 'start' && req.method === 'POST') {
      sendJson(res, 200, renderManager.startJob(job));
      return;
    }

    if (action === 'cancel' && req.method === 'POST') {
      sendJson(res, 200, renderManager.cancelJob(job));
      return;
    }

    if (action === 'download' && req.method === 'GET') {
      if (job.status !== 'completed' || !job.outputPath || !fs.existsSync(job.outputPath)) {
        sendJson(res, 409, { error: 'Video belum siap diunduh.' });
        return;
      }
      const stat = fs.statSync(job.outputPath);
      const mime = job.outputExt === 'mov' ? 'video/quicktime' : 'video/mp4';
      const titleSlug = String(job.payload.settings.title || 'kinetic-motion')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'kinetic-motion';
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': String(stat.size),
        'Content-Disposition': `attachment; filename="${titleSlug}.${job.outputExt}"`,
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(job.outputPath).pipe(res);
      return;
    }

    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  // Internal-only endpoints for headless Chromium render worker on 127.0.0.1
  const internalMatch = url.pathname.match(/^\/__internal\/render\/([a-zA-Z0-9_-]+)\/(payload|frame|complete|error|assets\/(.+))$/);
  if (internalMatch) {
    if (!isLocalhostRequest(req)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }
    const [, jobId, endpoint, assetFile] = internalMatch;
    const job = renderManager.getJob(jobId);
    const token = url.searchParams.get('token') || String(req.headers['x-internal-token'] || '');
    if (!job || !token || token.length !== job.internalToken.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(job.internalToken))) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    if (endpoint === 'payload' && req.method === 'GET') {
      const origin = `http://127.0.0.1:${PORT}`;
      const assetUrls = {};
      for (const [lid, fname] of Object.entries(job.layerAssets)) {
        assetUrls[lid] = `${origin}/__internal/render/${job.id}/assets/${encodeURIComponent(fname)}?token=${encodeURIComponent(job.internalToken)}`;
      }
      const audioUrl = job.audioAsset
        ? `${origin}/__internal/render/${job.id}/assets/${encodeURIComponent(job.audioAsset)}?token=${encodeURIComponent(job.internalToken)}`
        : null;
      sendJson(res, 200, {
        ...job.payload,
        audioUrl,
        assetUrls,
      });
      return;
    }

    if (endpoint.startsWith('assets/') && req.method === 'GET') {
      const filePath = renderManager.resolveJobAssetPath(job, decodeURIComponent(assetFile || ''));
      if (!filePath || !fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    if (endpoint === 'frame' && req.method === 'POST') {
      try {
        const frameIndex = parseInt(String(req.headers['x-frame-index'] || '0'), 10) || 0;
        const buf = await readBinaryBody(req);
        await renderManager.pushRawFrame(job, buf, frameIndex);
        res.writeHead(200);
        res.end('ok');
      } catch (err) {
        res.writeHead(500);
        res.end(err instanceof Error ? err.message : 'frame error');
      }
      return;
    }

    if (endpoint === 'complete' && req.method === 'POST') {
      if (job.frameStreamResolver) job.frameStreamResolver();
      res.writeHead(200);
      res.end('ok');
      return;
    }

    if (endpoint === 'error' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (job.frameStreamRejector) {
          job.frameStreamRejector(new Error(body?.error || 'Renderer error'));
        }
      } catch {
        if (job.frameStreamRejector) {
          job.frameStreamRejector(new Error('Renderer error'));
        }
      }
      res.writeHead(200);
      res.end('ok');
      return;
    }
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
