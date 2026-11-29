import { LayerItem, LyricLine, ProjectSettings } from '../types';

export interface ServerRenderCapabilities {
  available: boolean;
  mode: 'same-origin' | 'proxy' | 'none';
  directOrigin: string;
  maxClipDurationSec: number;
  maxUploadBytes: number;
}

export interface ServerRenderStatus {
  jobId: string;
  status:
    | 'created'
    | 'queued'
    | 'preparing'
    | 'rendering'
    | 'encoding'
    | 'completed'
    | 'failed'
    | 'cancelled';
  stageText: string;
  progress: number;
  frame: number;
  totalFrames: number;
  queuePosition: number;
  outputExt: 'mp4' | 'mov';
  hasAudio: boolean;
  error: string | null;
  downloadReady: boolean;
}

export async function detectServerRenderCapabilities(): Promise<ServerRenderCapabilities> {
  // 1. Check same-origin InstaBox / local server first
  try {
    const res = await fetch('/api/health');
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        serverRender?: boolean;
        maxClipDurationSec?: number;
        maxUploadBytes?: number;
      };
      if (data.ok && data.serverRender) {
        return {
          available: true,
          mode: 'same-origin',
          directOrigin: '',
          maxClipDurationSec: data.maxClipDurationSec ?? 180,
          maxUploadBytes: data.maxUploadBytes ?? 150 * 1024 * 1024,
        };
      }
    }
  } catch {
    // Fall through to Vercel proxy capabilities check
  }

  // 2. Check Vercel backend proxy -> InstaBox render server
  try {
    const res = await fetch('/api/render?action=capabilities');
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as {
        available?: boolean;
        directOrigin?: string;
        maxClipDurationSec?: number;
        maxUploadBytes?: number;
      };
      if (data.available && data.directOrigin) {
        return {
          available: true,
          mode: 'proxy',
          directOrigin: data.directOrigin.replace(/\/+$/, ''),
          maxClipDurationSec: data.maxClipDurationSec ?? 180,
          maxUploadBytes: data.maxUploadBytes ?? 150 * 1024 * 1024,
        };
      }
    }
  } catch {
    // Server render unavailable
  }

  return {
    available: false,
    mode: 'none',
    directOrigin: '',
    maxClipDurationSec: 180,
    maxUploadBytes: 150 * 1024 * 1024,
  };
}

export interface RunServerRenderOptions {
  capabilities: ServerRenderCapabilities;
  settings: ProjectSettings;
  lyrics: LyricLine[];
  layers: LayerItem[];
  clipStart: number;
  clipEnd: number;
  duration: number;
  audioFile: File | null;
  mediaFilesByLayerId: Map<string, File>;
  onProgress: (progress: number, statusText: string) => void;
  onJobCreated?: (cancelFn: () => Promise<void>) => void;
}

export async function runInstaBoxServerRender(
  opts: RunServerRenderOptions
): Promise<{ blob: Blob; ext: 'mp4' | 'mov'; hasAudio: boolean }> {
  const {
    capabilities,
    settings,
    lyrics,
    layers,
    clipStart,
    clipEnd,
    duration,
    audioFile,
    mediaFilesByLayerId,
    onProgress,
    onJobCreated,
  } = opts;

  onProgress(0.02, 'Menghubungkan ke server InstaBox...');

  // Strip transient blob: URLs from JSON payload (actual binaries are uploaded separately)
  const cleanLayers: LayerItem[] = layers.map((l) => {
    if (l.assetSrc && l.assetSrc.startsWith('blob:')) {
      return { ...l, assetSrc: undefined };
    }
    return l;
  });

  const payload = {
    settings,
    lyrics,
    layers: cleanLayers,
    clipStart,
    clipEnd,
    duration,
  };

  const createEndpoint =
    capabilities.mode === 'proxy' ? '/api/render?action=create' : '/api/render/jobs';

  const createRes = await fetch(createEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const createData = (await createRes.json().catch(() => ({}))) as {
    jobId?: string;
    uploadToken?: string;
    directOrigin?: string;
    error?: string;
  };

  if (!createRes.ok || !createData.jobId || !createData.uploadToken) {
    throw new Error(createData.error || 'Gagal membuat render job di InstaBox.');
  }

  const jobId = createData.jobId;
  const token = createData.uploadToken;
  const baseOrigin =
    capabilities.mode === 'proxy'
      ? (createData.directOrigin || capabilities.directOrigin).replace(/\/+$/, '')
      : '';

  let cancelledByUser = false;
  const cancelJob = async () => {
    cancelledByUser = true;
    await fetch(`${baseOrigin}/api/render/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  };
  onJobCreated?.(cancelJob);

  // Collect all assets to upload: audio + every visible layer with local File or blob: URL
  const uploads: { kind: 'audio' | 'layer'; layerId?: string; name: string; body: Blob }[] = [];
  if (audioFile) {
    uploads.push({ kind: 'audio', name: audioFile.name || 'audio.mp3', body: audioFile });
  }

  for (const layer of layers) {
    if (!layer.visible) continue;
    const localFile = mediaFilesByLayerId.get(layer.id);
    if (localFile) {
      uploads.push({
        kind: 'layer',
        layerId: layer.id,
        name: localFile.name || layer.assetName || 'media.bin',
        body: localFile,
      });
    } else if (layer.assetSrc && layer.assetSrc.startsWith('blob:')) {
      const blobRes = await fetch(layer.assetSrc);
      if (blobRes.ok) {
        const blob = await blobRes.blob();
        uploads.push({
          kind: 'layer',
          layerId: layer.id,
          name: layer.assetName || 'layer_media.bin',
          body: blob,
        });
      }
    }
  }

  // Upload assets sequentially to InstaBox
  for (let i = 0; i < uploads.length; i++) {
    if (cancelledByUser) throw new Error('Render dibatalkan.');
    const item = uploads[i];
    onProgress(
      0.04 + (i / Math.max(1, uploads.length)) * 0.08,
      `Mengunggah aset ${i + 1}/${uploads.length} ke server...`
    );
    const upRes = await fetch(`${baseOrigin}/api/render/jobs/${encodeURIComponent(jobId)}/assets`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-asset-kind': item.kind,
        'x-asset-name': encodeURIComponent(item.name),
        ...(item.layerId ? { 'x-layer-id': item.layerId } : {}),
      },
      body: item.body,
    });
    if (!upRes.ok) {
      const errBody = (await upRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || `Gagal mengunggah aset ${item.name}`);
    }
  }

  // Start server render job
  const startRes = await fetch(`${baseOrigin}/api/render/jobs/${encodeURIComponent(jobId)}/start`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!startRes.ok) {
    const errBody = (await startRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Gagal memulai render di server.');
  }

  // Poll real server progress
  let finalStatus: ServerRenderStatus | null = null;
  while (true) {
    if (cancelledByUser) {
      throw new Error('Render dibatalkan.');
    }
    await new Promise((r) => setTimeout(r, 650));

    const stRes = await fetch(`${baseOrigin}/api/render/jobs/${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!stRes.ok) {
      throw new Error('Gagal memeriksa status render di server.');
    }
    const st = (await stRes.json()) as ServerRenderStatus;
    const uiProgress = 0.12 + st.progress * 0.85;
    onProgress(uiProgress, st.stageText);

    if (st.status === 'completed') {
      finalStatus = st;
      break;
    }
    if (st.status === 'failed' || st.status === 'cancelled') {
      throw new Error(st.error || 'Render server gagal atau dibatalkan.');
    }
  }

  onProgress(0.98, 'Mengunduh hasil video dari server...');
  const dlRes = await fetch(
    `${baseOrigin}/api/render/jobs/${encodeURIComponent(jobId)}/download?token=${encodeURIComponent(token)}`
  );
  if (!dlRes.ok) {
    throw new Error('Gagal mengunduh file video hasil render.');
  }
  const videoBlob = await dlRes.blob();
  onProgress(1, 'Selesai!');

  return {
    blob: videoBlob,
    ext: finalStatus.outputExt,
    hasAudio: finalStatus.hasAudio,
  };
}
