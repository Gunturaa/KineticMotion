import {
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_POST_FX,
  LayerItem,
  LyricLine,
  ProjectSettings,
} from '../types';
import { supabase } from './supabase';

const MEDIA_BUCKET = 'project-media';
export const MAX_CLOUD_PROJECTS_FREE = 10;
export const MAX_CLOUD_AUDIO_MB = 20;
export const MAX_CLOUD_MEDIA_MB = 25;

export interface CloudProjectRecord {
  id: string;
  user_id: string;
  title: string;
  artist: string;
  settings: ProjectSettings;
  lyrics: LyricLine[];
  layers: CloudLayerItem[];
  audio_path: string | null;
  audio_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface CloudLayerItem extends LayerItem {
  storagePath?: string;
}

function getFileExt(name: string, fallback: string): string {
  const ext = name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  return ext && ext.length <= 6 ? ext : fallback;
}

export async function listCloudProjects(): Promise<CloudProjectRecord[]> {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');
  const { data, error } = await supabase
    .from('projects')
    .select('id, user_id, title, artist, settings, lyrics, layers, audio_path, audio_name, created_at, updated_at')
    .order('updated_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as CloudProjectRecord[];
}

export interface SaveCloudProjectInput {
  projectId: string | null;
  userId: string;
  settings: ProjectSettings;
  lyrics: LyricLine[];
  layers: LayerItem[];
  audioFile: File | null;
  existingAudioPath: string | null;
  existingAudioName: string | null;
  mediaFilesByLayerId: Map<string, File>;
  onProgress?: (msg: string) => void;
}

export async function saveCloudProject(input: SaveCloudProjectInput): Promise<CloudProjectRecord> {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');

  const {
    userId,
    settings,
    lyrics,
    layers,
    audioFile,
    existingAudioPath,
    existingAudioName,
    mediaFilesByLayerId,
    onProgress,
  } = input;

  const projectId = input.projectId ?? crypto.randomUUID();
  let audioPath = existingAudioPath;
  let audioName = existingAudioName;

  // Enforce fair free-tier limits before uploading to Supabase Storage
  if (!input.projectId) {
    const { count, error: countErr } = await supabase
      .from('projects')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId);
    if (!countErr && typeof count === 'number' && count >= MAX_CLOUD_PROJECTS_FREE) {
      throw new Error(
        `Batas gratis maksimal ${MAX_CLOUD_PROJECTS_FREE} proyek cloud tercapai. Hapus proyek lama di Dashboard atau perbarui proyek aktif.`
      );
    }
  }

  if (audioFile && audioFile.size > MAX_CLOUD_AUDIO_MB * 1024 * 1024) {
    throw new Error(
      `Ukuran file audio terlalu besar (${(audioFile.size / (1024 * 1024)).toFixed(1)} MB). Maksimal ${MAX_CLOUD_AUDIO_MB} MB untuk simpan ke cloud.`
    );
  }

  for (const layer of layers) {
    const localFile = mediaFilesByLayerId.get(layer.id);
    if (localFile && localFile.size > MAX_CLOUD_MEDIA_MB * 1024 * 1024) {
      throw new Error(
        `File media "${layer.name}" terlalu besar (${(localFile.size / (1024 * 1024)).toFixed(1)} MB). Maksimal ${MAX_CLOUD_MEDIA_MB} MB per file.`
      );
    }
  }

  // 1. Upload MP3/WAV audio if user attached/changed audio file
  if (audioFile) {
    onProgress?.('Mengunggah audio MP3 ke Supabase Storage...');
    const ext = getFileExt(audioFile.name, 'mp3');
    const path = `${userId}/${projectId}/audio.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(path, audioFile, {
        upsert: true,
        contentType: audioFile.type || 'audio/mpeg',
      });
    if (uploadErr) {
      throw new Error(`Gagal upload audio: ${uploadErr.message}`);
    }
    audioPath = path;
    audioName = audioFile.name;
  }

  // 2. Upload any user-added local image/video layer assets
  const serializedLayers: CloudLayerItem[] = [];
  for (const layer of layers) {
    const cloudLayer: CloudLayerItem = { ...(layer as CloudLayerItem) };
    const localFile = mediaFilesByLayerId.get(layer.id);

    if (localFile && (layer.type === 'image' || layer.type === 'video' || layer.type === 'background')) {
      onProgress?.(`Mengunggah asset "${layer.name}"...`);
      const isVid = layer.type === 'video' || layer.bgMediaType === 'video' || localFile.type.startsWith('video/');
      const ext = getFileExt(localFile.name, isVid ? 'mp4' : 'png');
      const path = `${userId}/${projectId}/layer_${layer.id}.${ext}`;
      const { error: mediaErr } = await supabase.storage
        .from(MEDIA_BUCKET)
        .upload(path, localFile, {
          upsert: true,
          contentType: localFile.type || (isVid ? 'video/mp4' : 'image/png'),
        });
      if (mediaErr) {
        throw new Error(`Gagal upload media ${layer.name}: ${mediaErr.message}`);
      }
      cloudLayer.storagePath = path;
      cloudLayer.assetSrc = undefined;
    } else if (cloudLayer.assetSrc?.startsWith('blob:')) {
      // Strip transient blob URL; keep storagePath if already stored earlier
      cloudLayer.assetSrc = undefined;
    }

    serializedLayers.push(cloudLayer);
  }

  // 3. Upsert project record in Postgres
  onProgress?.('Menyimpan data proyek ke database...');
  const row = {
    id: projectId,
    user_id: userId,
    title: settings.title.trim() || 'Untitled Project',
    artist: settings.artist.trim() || '',
    settings,
    lyrics,
    layers: serializedLayers,
    audio_path: audioPath,
    audio_name: audioName,
  };

  const { data, error } = await supabase
    .from('projects')
    .upsert(row, { onConflict: 'id' })
    .select()
    .single();

  if (error) throw new Error(`Gagal menyimpan proyek: ${error.message}`);
  return data as CloudProjectRecord;
}

export interface HydratedCloudProject {
  record: CloudProjectRecord;
  settings: ProjectSettings;
  lyrics: LyricLine[];
  layers: CloudLayerItem[];
  audioFile: File | null;
}

export async function loadCloudProject(
  record: CloudProjectRecord,
  onProgress?: (msg: string) => void
): Promise<HydratedCloudProject> {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');

  let audioFile: File | null = null;
  if (record.audio_path) {
    onProgress?.('Mengunduh audio MP3 dari cloud...');
    const { data: blob, error } = await supabase.storage
      .from(MEDIA_BUCKET)
      .download(record.audio_path);
    if (!error && blob) {
      audioFile = new File([blob], record.audio_name || 'audio.mp3', {
        type: blob.type || 'audio/mpeg',
      });
    }
  }

  const hydratedLayers: CloudLayerItem[] = [];
  for (const rawLayer of record.layers ?? []) {
    const layer: CloudLayerItem = { ...rawLayer };
    if (layer.storagePath && (layer.type === 'image' || layer.type === 'video' || layer.type === 'background')) {
      onProgress?.(`Memuat media "${layer.name}"...`);
      const { data: signed, error } = await supabase.storage
        .from(MEDIA_BUCKET)
        .createSignedUrl(layer.storagePath, 60 * 60 * 6);
      if (!error && signed?.signedUrl) {
        layer.assetSrc = signed.signedUrl;
      }
    }
    hydratedLayers.push(layer);
  }

  const settings: ProjectSettings = {
    ...record.settings,
    cameraMode: record.settings.cameraMode ?? 'line',
    typingMode: record.settings.typingMode ?? 'flow',
    fx: { ...DEFAULT_POST_FX, ...(record.settings.fx ?? {}) },
    exportConfig: { ...DEFAULT_EXPORT_CONFIG, ...(record.settings.exportConfig ?? {}) },
  };

  return {
    record,
    settings,
    lyrics: record.lyrics ?? [],
    layers: hydratedLayers,
    audioFile,
  };
}

export async function deleteCloudProject(record: CloudProjectRecord): Promise<void> {
  if (!supabase) throw new Error('Supabase belum dikonfigurasi.');

  // Clean up media files stored in bucket first
  const pathsToRemove: string[] = [];
  if (record.audio_path) pathsToRemove.push(record.audio_path);
  for (const l of record.layers ?? []) {
    if (l.storagePath) pathsToRemove.push(l.storagePath);
  }
  if (pathsToRemove.length > 0) {
    await supabase.storage.from(MEDIA_BUCKET).remove(pathsToRemove);
  }

  const { error } = await supabase.from('projects').delete().eq('id', record.id);
  if (error) throw new Error(`Gagal menghapus proyek: ${error.message}`);
}
