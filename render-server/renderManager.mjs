import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import ffmpegStatic from 'ffmpeg-static';

const DEFAULT_DATA_DIR = '/data/renders';
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB per asset
const MAX_JOB_TOTAL_BYTES = 350 * 1024 * 1024; // 350 MB total assets per job
const MAX_CLIP_DURATION_SEC = 180; // 3 minutes max per render job
const MAX_CONCURRENT_RENDERS = Math.max(1, parseInt(process.env.MAX_CONCURRENT_RENDERS || '1', 10) || 1);
const MAX_QUEUE_SIZE = Math.max(2, parseInt(process.env.MAX_QUEUE_SIZE || '12', 10) || 12);
const RENDER_TIMEOUT_MS = Math.max(60_000, parseInt(process.env.RENDER_TIMEOUT_MS || String(10 * 60 * 1000), 10) || 600_000);
const JOB_TTL_MS = 30 * 60 * 1000; // 30 minutes retention for completed downloads
const TOKEN_TTL_MS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_JOBS_PER_IP = 8;

const ASPECT_DIMS = {
  '9:16': { '720p': { width: 720, height: 1280 }, '1080p': { width: 1080, height: 1920 } },
  '16:9': { '720p': { width: 1280, height: 720 }, '1080p': { width: 1920, height: 1080 } },
  '1:1': { '720p': { width: 720, height: 720 }, '1080p': { width: 1080, height: 1080 } },
};

function resolveRenderDataDir() {
  const configured = process.env.RENDER_DATA_DIR || DEFAULT_DATA_DIR;
  try {
    fs.mkdirSync(configured, { recursive: true });
    fs.accessSync(configured, fs.constants.W_OK);
    return configured;
  } catch {
    const fallback = path.join(os.tmpdir(), 'kinetic-renders');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function resolveSystemFfmpeg() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  try {
    const resolved = execFileSync('which', ['ffmpeg'], { encoding: 'utf8' }).trim();
    if (resolved && fs.existsSync(resolved)) return resolved;
  } catch {
    // Fallback to ffmpeg-static
  }
  if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  return null;
}

async function loadPlaywright() {
  try {
    const mod = await import('playwright');
    return mod.chromium || mod.default?.chromium || null;
  } catch {
    try {
      const mod = await import('playwright-core');
      return mod.chromium || mod.default?.chromium || null;
    } catch {
      return null;
    }
  }
}

function sanitizeId(raw, fallbackPrefix = 'job') {
  const s = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return s || `${fallbackPrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function sanitizeFilename(raw, fallback = 'asset.bin') {
  const base = path.basename(String(raw || fallback)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  if (!base || base === '.' || base === '..') return fallback;
  return base;
}

export function getExportDimensionsForConfig(aspectRatio, resolution) {
  const ratio = ASPECT_DIMS[aspectRatio] ? aspectRatio : '9:16';
  const res = resolution === '720p' ? '720p' : '1080p';
  return ASPECT_DIMS[ratio][res];
}

export class RenderManager {
  constructor({ getInternalOrigin }) {
    this.getInternalOrigin = getInternalOrigin;
    this.dataDir = resolveRenderDataDir();
    this.ffmpegPath = resolveSystemFfmpeg();
    this.tokenSecret = process.env.INSTABOX_TOKEN_SECRET || process.env.INSTABOX_API_KEY || crypto.randomBytes(32).toString('hex');
    this.apiSecret = process.env.INSTABOX_API_KEY || '';
    this.chromiumPromise = loadPlaywright();
    this.playwrightAvailable = false;
    this.chromiumPromise.then((c) => {
      this.playwrightAvailable = Boolean(c);
    });

    this.jobs = new Map();
    this.queue = [];
    this.activeCount = 0;
    this.ipRateMap = new Map();

    setInterval(() => this.cleanupExpiredJobs(), 5 * 60 * 1000).unref();
  }

  async getCapabilities() {
    const chromium = await this.chromiumPromise;
    this.playwrightAvailable = Boolean(chromium);
    return {
      ok: true,
      ffmpeg: Boolean(this.ffmpegPath),
      ffmpegPath: this.ffmpegPath ? path.basename(this.ffmpegPath) : null,
      serverRender: Boolean(chromium && this.ffmpegPath),
      playwright: Boolean(chromium),
      dataDir: this.dataDir,
      maxConcurrent: MAX_CONCURRENT_RENDERS,
      activeJobs: this.activeCount,
      queueLength: this.queue.length,
      maxClipDurationSec: MAX_CLIP_DURATION_SEC,
      maxUploadBytes: MAX_UPLOAD_BYTES,
    };
  }

  verifyApiSecret(req) {
    if (!this.apiSecret) return true;
    const provided = String(req.headers['x-instabox-secret'] || '');
    if (!provided || provided.length !== this.apiSecret.length) return false;
    return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(this.apiSecret));
  }

  signJobToken(jobId) {
    const exp = Date.now() + TOKEN_TTL_MS;
    const payload = `${jobId}.${exp}`;
    const sig = crypto.createHmac('sha256', this.tokenSecret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  verifyJobToken(jobId, token) {
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const [tokJobId, expStr, sig] = parts;
    if (tokJobId !== jobId) return false;
    const exp = parseInt(expStr, 10);
    if (!Number.isFinite(exp) || Date.now() > exp) return false;
    const expected = crypto.createHmac('sha256', this.tokenSecret).update(`${tokJobId}.${expStr}`).digest('hex');
    if (sig.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  }

  checkRateLimit(ip) {
    const now = Date.now();
    const key = String(ip || 'unknown');
    const prev = (this.ipRateMap.get(key) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (prev.length >= RATE_LIMIT_MAX_JOBS_PER_IP) {
      this.ipRateMap.set(key, prev);
      return false;
    }
    prev.push(now);
    this.ipRateMap.set(key, prev);
    return true;
  }

  validateProjectPayload(body) {
    if (!body || typeof body !== 'object') {
      throw new Error('Payload project tidak valid.');
    }
    const { settings, lyrics, layers, clipStart, clipEnd, duration } = body;
    if (!settings || typeof settings !== 'object' || !Array.isArray(lyrics) || !Array.isArray(layers)) {
      throw new Error('Data settings, lyrics, atau layers tidak lengkap.');
    }
    if (lyrics.length > 500) {
      throw new Error('Maksimal 500 baris lirik per render.');
    }
    if (layers.length > 30) {
      throw new Error('Maksimal 30 layer per render.');
    }

    const safeClipStart = Math.max(0, Number(clipStart) || 0);
    const safeClipEnd = Math.max(safeClipStart + 0.5, Number(clipEnd) || safeClipStart + 10);
    const clipDuration = safeClipEnd - safeClipStart;
    if (clipDuration > MAX_CLIP_DURATION_SEC) {
      throw new Error(`Durasi maksimal render server adalah ${MAX_CLIP_DURATION_SEC} detik.`);
    }

    const exportCfg = settings.exportConfig || {};
    const resolution = exportCfg.resolution === '720p' ? '720p' : '1080p';
    const fps = Number(exportCfg.fps) === 30 ? 30 : 60;
    const rawFormat = String(exportCfg.format || 'mp4').toLowerCase();
    const format = rawFormat === 'mov' || rawFormat === 'mov-alpha' ? rawFormat : 'mp4';
    const aspectRatio = ['9:16', '16:9', '1:1'].includes(settings.aspectRatio) ? settings.aspectRatio : '9:16';

    return {
      settings: {
        ...settings,
        aspectRatio,
        exportConfig: { resolution, fps, format },
      },
      lyrics,
      layers,
      clipStart: Number(safeClipStart.toFixed(3)),
      clipEnd: Number(safeClipEnd.toFixed(3)),
      clipDuration: Number(clipDuration.toFixed(3)),
      duration: Math.max(safeClipEnd, Number(duration) || safeClipEnd),
      dimensions: getExportDimensionsForConfig(aspectRatio, resolution),
      fps,
      format,
    };
  }

  createJob(body, clientIp) {
    if (!this.checkRateLimit(clientIp)) {
      const err = new Error('Terlalu banyak permintaan render. Coba lagi sebentar.');
      err.statusCode = 429;
      throw err;
    }
    if (this.queue.length + this.activeCount >= MAX_QUEUE_SIZE) {
      const err = new Error('Antrean render server sedang penuh. Silakan coba beberapa saat lagi.');
      err.statusCode = 503;
      throw err;
    }

    const validated = this.validateProjectPayload(body);
    const jobId = `ren_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
    const jobDir = path.resolve(this.dataDir, jobId);
    const assetsDir = path.join(jobDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });

    const uploadToken = this.signJobToken(jobId);
    const internalToken = crypto.randomBytes(24).toString('hex');
    const totalFrames = Math.max(1, Math.round(validated.clipDuration * validated.fps));

      const job = {
      id: jobId,
      dir: jobDir,
      assetsDir,
      uploadToken,
      internalToken,
      status: 'created',
      stageText: 'Menyiapkan aset...',
      progress: 0,
      frame: 0,
      totalFrames,
      totalUploadBytes: 0,
      audioAsset: null,
      layerAssets: {},
      payload: validated,
      outputPath: null,
      outputExt: validated.format === 'mp4' ? 'mp4' : 'mov',
      error: null,
      cancelled: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      renderStartedAt: null,
      finishedAt: null,
      ffmpegProc: null,
      browserPage: null,
      frameStreamResolver: null,
      frameStreamRejector: null,
      pendingWriteChain: Promise.resolve(),
    };

    this.jobs.set(jobId, job);
    return job;
  }

  getJob(jobId) {
    const safeId = sanitizeId(jobId, '');
    return safeId ? this.jobs.get(safeId) || null : null;
  }

  resolveJobAssetPath(job, filename) {
    const cleanName = sanitizeFilename(filename);
    const target = path.resolve(job.assetsDir, cleanName);
    const resolvedBase = path.resolve(job.assetsDir);
    if (target !== resolvedBase && !target.startsWith(resolvedBase + path.sep)) {
      return null;
    }
    return target;
  }

  async saveUploadedAsset(job, req, kind, layerId, rawFilename) {
    if (job.status !== 'created') {
      const err = new Error('Job sudah dimulai dan tidak dapat menerima aset baru.');
      err.statusCode = 409;
      throw err;
    }

    const cleanName = sanitizeFilename(rawFilename, kind === 'audio' ? 'audio.mp3' : 'layer.bin');
    const prefix = kind === 'audio' ? 'audio_' : `layer_${sanitizeId(layerId, 'l')}_`;
    const storedName = `${prefix}${cleanName}`;
    const destPath = this.resolveJobAssetPath(job, storedName);
    if (!destPath) {
      const err = new Error('Nama file tidak valid.');
      err.statusCode = 400;
      throw err;
    }

    const writtenBytes = await new Promise((resolve, reject) => {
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
        if (received > MAX_UPLOAD_BYTES || job.totalUploadBytes + received > MAX_JOB_TOTAL_BYTES) {
          req.pause();
          const err = new Error('Ukuran aset melebihi batas maksimal server.');
          err.statusCode = 413;
          fail(err);
        }
      });
      req.on('error', fail);
      ws.on('error', fail);
      ws.on('finish', () => {
        if (!settled) {
          settled = true;
          resolve(received);
        }
      });
      req.pipe(ws);
    });

    job.totalUploadBytes += writtenBytes;
    job.updatedAt = Date.now();
    if (kind === 'audio') {
      job.audioAsset = storedName;
    } else if (layerId) {
      job.layerAssets[layerId] = storedName;
    }
    return { storedName, bytes: writtenBytes };
  }

  startJob(job) {
    if (job.status !== 'created') {
      return this.serializeJobStatus(job);
    }
    job.status = 'queued';
    job.stageText = 'Dalam antrean render server...';
    job.updatedAt = Date.now();
    this.queue.push(job.id);
    this.processQueue();
    return this.serializeJobStatus(job);
  }

  cancelJob(job) {
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return this.serializeJobStatus(job);
    }
    job.cancelled = true;
    job.status = 'cancelled';
    job.stageText = 'Render dibatalkan.';
    job.updatedAt = Date.now();
    job.finishedAt = Date.now();

    const qIdx = this.queue.indexOf(job.id);
    if (qIdx !== -1) this.queue.splice(qIdx, 1);

    if (job.ffmpegProc && !job.ffmpegProc.killed) {
      try {
        job.ffmpegProc.kill('SIGKILL');
      } catch {}
    }
    if (job.browserPage) {
      job.browserPage.close().catch(() => {});
    }
    if (job.frameStreamRejector) {
      job.frameStreamRejector(new Error('Job dibatalkan oleh pengguna.'));
    }
    this.cleanupJobDir(job);
    return this.serializeJobStatus(job);
  }

  serializeJobStatus(job) {
    const qPos = job.status === 'queued' ? this.queue.indexOf(job.id) + 1 : 0;
    return {
      jobId: job.id,
      status: job.status,
      stageText: job.stageText,
      progress: Number(job.progress.toFixed(4)),
      frame: job.frame,
      totalFrames: job.totalFrames,
      queuePosition: qPos,
      outputExt: job.outputExt,
      hasAudio: Boolean(job.audioAsset),
      error: job.error,
      downloadReady: job.status === 'completed' && Boolean(job.outputPath && fs.existsSync(job.outputPath)),
    };
  }

  processQueue() {
    while (this.activeCount < MAX_CONCURRENT_RENDERS && this.queue.length > 0) {
      const nextId = this.queue.shift();
      const job = this.jobs.get(nextId);
      if (!job || job.cancelled) continue;
      this.activeCount += 1;
      this.executeJob(job)
        .catch(() => {})
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          this.processQueue();
        });
    }
  }

  async executeJob(job) {
    let browser = null;
    let page = null;
    let timeoutTimer = null;

    try {
      const chromium = await this.chromiumPromise;
      if (!chromium) {
        throw new Error('Playwright Chromium belum terinstal di server InstaBox.');
      }
      if (!this.ffmpegPath) {
        throw new Error('FFmpeg native tidak ditemukan di server InstaBox.');
      }

      job.status = 'preparing';
      job.stageText = 'Membuka engine render di server...';
      job.updatedAt = Date.now();

      const outExt = job.outputExt;
      const outPath = path.join(job.dir, `output.${outExt}`);
      const audioPath = job.audioAsset ? this.resolveJobAssetPath(job, job.audioAsset) : null;
      const { width, height } = job.payload.dimensions;
      const { fps, format, clipStart, clipDuration } = job.payload;

      // Spawn native FFmpeg 7.1.5 reading raw RGBA frames directly from stdin (zero frame files on disk)
      const ffmpegArgs = [
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${width}x${height}`,
        '-r',
        String(fps),
        '-i',
        'pipe:0',
      ];

      const hasAudio = Boolean(audioPath && fs.existsSync(audioPath));
      if (hasAudio && audioPath) {
        ffmpegArgs.push('-ss', clipStart.toFixed(3), '-t', clipDuration.toFixed(3), '-i', audioPath);
        ffmpegArgs.push('-map', '0:v:0', '-map', '1:a:0');
      }

      if (format === 'mov-alpha') {
        ffmpegArgs.push(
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
        ffmpegArgs.push(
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
          '-threads',
          '0',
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

      if (hasAudio) {
        ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-shortest');
      } else {
        ffmpegArgs.push('-an');
      }

      ffmpegArgs.push('-movflags', '+faststart', outPath);

      const ffmpegProc = spawn(this.ffmpegPath, ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
      job.ffmpegProc = ffmpegProc;

      let ffmpegStderr = '';
      ffmpegProc.stderr.on('data', (chunk) => {
        ffmpegStderr = (ffmpegStderr + String(chunk)).slice(-1200);
      });

      const ffmpegExitPromise = new Promise((resolve, reject) => {
        ffmpegProc.on('error', reject);
        ffmpegProc.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`FFmpeg keluar dengan kode ${code}: ${ffmpegStderr.slice(-300)}`));
        });
      });

      const frameStreamDone = new Promise((resolve, reject) => {
        job.frameStreamResolver = resolve;
        job.frameStreamRejector = reject;
      });

      timeoutTimer = setTimeout(() => {
        job.cancelled = true;
        job.error = 'Render melebihi batas waktu maksimal server.';
        if (ffmpegProc && !ffmpegProc.killed) {
          try {
            ffmpegProc.kill('SIGKILL');
          } catch {}
        }
        if (job.frameStreamRejector) {
          job.frameStreamRejector(new Error(job.error));
        }
      }, RENDER_TIMEOUT_MS);

      browser = await chromium.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--use-gl=angle',
          '--use-angle=swiftshader',
        ],
      });

      page = await browser.newPage({ viewport: { width: Math.min(width, 1280), height: Math.min(height, 1280) } });
      job.browserPage = page;

      page.on('pageerror', (err) => {
        if (job.frameStreamRejector) {
          job.frameStreamRejector(new Error(`Kesalahan renderer browser: ${err.message}`));
        }
      });

      const internalOrigin = this.getInternalOrigin();
      const renderUrl = `${internalOrigin}/__render?jobId=${encodeURIComponent(job.id)}&token=${encodeURIComponent(job.internalToken)}`;
      await page.goto(renderUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });

      job.status = 'rendering';
      job.renderStartedAt = Date.now();
      job.stageText = `Merender frame 0 / ${job.totalFrames}...`;
      job.updatedAt = Date.now();

      await frameStreamDone;
      await job.pendingWriteChain;

      if (job.cancelled) {
        throw new Error(job.error || 'Render dibatalkan.');
      }

      job.status = 'encoding';
      job.stageText = `Finalisasi ${outExt.toUpperCase()} dengan FFmpeg...`;
      job.progress = 0.96;
      job.updatedAt = Date.now();

      ffmpegProc.stdin.end();
      await ffmpegExitPromise;

      if (!fs.existsSync(outPath)) {
        throw new Error('File hasil render tidak ditemukan.');
      }

      job.outputPath = outPath;
      job.status = 'completed';
      job.stageText = 'Render selesai!';
      job.progress = 1;
      job.finishedAt = Date.now();
      job.updatedAt = Date.now();
    } catch (err) {
      if (!job.cancelled) {
        job.status = 'failed';
        job.error = err instanceof Error ? err.message : 'Gagal merender video di server.';
        job.stageText = job.error;
        job.finishedAt = Date.now();
        job.updatedAt = Date.now();
      }
      this.cleanupJobDir(job);
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (page) await page.close().catch(() => {});
      if (browser) await browser.close().catch(() => {});
      job.browserPage = null;
      job.ffmpegProc = null;
    }
  }

  async pushRawFrame(job, rawBuffer, frameIndex) {
    if (job.cancelled || !job.ffmpegProc || !job.ffmpegProc.stdin || job.ffmpegProc.stdin.destroyed) {
      throw new Error('Stream FFmpeg tidak aktif.');
    }

    const writePromise = job.pendingWriteChain.then(async () => {
      if (job.cancelled || !job.ffmpegProc || job.ffmpegProc.stdin.destroyed) return;
      const ok = job.ffmpegProc.stdin.write(rawBuffer);
      if (!ok) {
        await once(job.ffmpegProc.stdin, 'drain');
      }
      job.frame = Math.min(job.totalFrames, frameIndex + 1);
      job.progress = Math.min(0.95, (job.frame / Math.max(1, job.totalFrames)) * 0.95);
      const elapsedSec = Math.max(0.2, (Date.now() - (job.renderStartedAt || job.createdAt)) / 1000);
      const speedFps = (job.frame / elapsedSec).toFixed(1);
      job.stageText = `Merender di server: ${Math.round((job.frame / Math.max(1, job.totalFrames)) * 100)}% (${job.frame}/${job.totalFrames} · ${speedFps} fps)`;
      job.updatedAt = Date.now();
    });

    job.pendingWriteChain = writePromise;
    await writePromise;
  }

  cleanupJobDir(job) {
    if (job && job.dir && fs.existsSync(job.dir)) {
      fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  cleanupExpiredJobs() {
    const now = Date.now();
    for (const [id, job] of this.jobs.entries()) {
      const age = now - (job.finishedAt || job.createdAt);
      if (
        (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') &&
        age > JOB_TTL_MS
      ) {
        this.cleanupJobDir(job);
        this.jobs.delete(id);
      } else if (job.status === 'created' && now - job.createdAt > TOKEN_TTL_MS) {
        this.cleanupJobDir(job);
        this.jobs.delete(id);
      }
    }
  }
}
