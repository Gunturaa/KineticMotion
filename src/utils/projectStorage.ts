import {
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_POST_FX,
  LayerItem,
  LyricLine,
  ProjectSettings,
  SavedProjectPayload,
} from '../types';

const STORAGE_KEY = 'kinetic_lirik_studio_autosave_v1';

function sanitizeLayersForSave(layers: LayerItem[]): LayerItem[] {
  return layers.map((layer) => {
    // Blob URLs do not survive browser reloads; omit transient blob URLs but preserve data: SVG templates
    if (layer.assetSrc && layer.assetSrc.startsWith('blob:')) {
      return {
        ...layer,
        assetSrc: undefined,
        assetName: layer.assetName ? `${layer.assetName} (re-upload)` : 'Re-upload media',
      };
    }
    return { ...layer };
  });
}

export function saveProjectToLocalStorage(
  settings: ProjectSettings,
  lyrics: LyricLine[],
  layers: LayerItem[]
): void {
  try {
    const payload: SavedProjectPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      settings,
      lyrics,
      layers: sanitizeLayersForSave(layers),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function loadProjectFromLocalStorage(): SavedProjectPayload | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedProjectPayload>;
    if (!parsed || !parsed.settings || !Array.isArray(parsed.lyrics) || !Array.isArray(parsed.layers)) {
      return null;
    }
    return {
      version: parsed.version ?? 1,
      savedAt: parsed.savedAt ?? '',
      settings: {
        ...parsed.settings,
        cameraMode: parsed.settings.cameraMode ?? 'line',
        typingMode: parsed.settings.typingMode ?? 'flow',
        fx: { ...DEFAULT_POST_FX, ...(parsed.settings.fx ?? {}) },
        exportConfig: { ...DEFAULT_EXPORT_CONFIG, ...(parsed.settings.exportConfig ?? {}) },
      },
      lyrics: parsed.lyrics,
      layers: parsed.layers,
    };
  } catch {
    return null;
  }
}

export function downloadProjectJson(
  settings: ProjectSettings,
  lyrics: LyricLine[],
  layers: LayerItem[]
): void {
  const payload: SavedProjectPayload = {
    version: 1,
    savedAt: new Date().toISOString(),
    settings,
    lyrics,
    layers: sanitizeLayersForSave(layers),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = settings.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'kinetic-project';
  a.href = url;
  a.download = `${slug}.lirikproj.json`;
  a.click();
  URL.revokeObjectURL(url);
}

const MAX_PROJECT_JSON_BYTES = 5 * 1024 * 1024;

function sanitizeImportedAssetSrc(src: unknown): string | undefined {
  if (typeof src !== 'string' || !src.trim()) return undefined;
  const trimmed = src.trim();
  // Allow embedded template raster/SVG data URLs only (strip javascript:, http:, or unknown external trackers)
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml)[;,]/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co')) {
      return trimmed;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function parseProjectFile(file: File): Promise<SavedProjectPayload> {
  if (file.size > MAX_PROJECT_JSON_BYTES) {
    throw new Error('Ukuran file project terlalu besar (maksimal 5 MB).');
  }
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<SavedProjectPayload>;
  if (!parsed || !parsed.settings || !Array.isArray(parsed.lyrics) || !Array.isArray(parsed.layers)) {
    throw new Error('Format file project tidak valid.');
  }
  const safeLayers: LayerItem[] = parsed.layers.slice(0, 40).map((raw) => ({
    ...raw,
    assetSrc: sanitizeImportedAssetSrc(raw.assetSrc),
  }));
  return {
    version: parsed.version ?? 1,
    savedAt: parsed.savedAt ?? new Date().toISOString(),
    settings: {
      ...parsed.settings,
      cameraMode: parsed.settings.cameraMode ?? 'line',
      typingMode: parsed.settings.typingMode ?? 'flow',
      fx: { ...DEFAULT_POST_FX, ...(parsed.settings.fx ?? {}) },
      exportConfig: { ...DEFAULT_EXPORT_CONFIG, ...(parsed.settings.exportConfig ?? {}) },
    },
    lyrics: parsed.lyrics.slice(0, 1000),
    layers: safeLayers,
  };
}
