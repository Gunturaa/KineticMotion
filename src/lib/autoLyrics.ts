import { LyricLine } from '../types';
import { parseLyricsInput } from '../utils/lrc';
import { supabase } from './supabase';

export interface LrclibResult {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface FilenameGuess {
  artist: string;
  title: string;
  query: string;
}

export function guessTrackFromFilename(filename: string): FilenameGuess {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .replace(/\[[^\]]*\]|\([^)]*(official|audio|video|lyric|lyrics|mv|hd|4k|hq|visualizer|feat\.?[^)]*)[^)]*\)/gi, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const sepMatch = cleaned.split(/\s+[-–—]\s+/);
  if (sepMatch.length >= 2) {
    const artist = sepMatch[0].trim();
    const title = sepMatch.slice(1).join(' - ').trim();
    return { artist, title, query: `${artist} ${title}`.trim() };
  }

  return { artist: '', title: cleaned, query: cleaned };
}

export async function searchLrclib(
  query: string,
  targetDuration?: number | null
): Promise<LrclibResult[]> {
  const q = query.trim();
  if (!q) return [];

  const url = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`LRCLIB error (${res.status})`);
  }

  const data = (await res.json()) as LrclibResult[];
  if (!Array.isArray(data)) return [];

  // Prioritize results with syncedLyrics AND closest duration to the uploaded MP3
  return [...data]
    .filter((item) => Boolean(item.syncedLyrics || item.plainLyrics))
    .sort((a, b) => {
      const aSynced = a.syncedLyrics ? 1 : 0;
      const bSynced = b.syncedLyrics ? 1 : 0;
      if (aSynced !== bSynced) return bSynced - aSynced;

      if (targetDuration && targetDuration > 0) {
        const aDiff = a.duration ? Math.abs(a.duration - targetDuration) : 999;
        const bDiff = b.duration ? Math.abs(b.duration - targetDuration) : 999;
        return aDiff - bDiff;
      }
      return 0;
    })
    .slice(0, 8);
}

export function lrclibResultToLines(result: LrclibResult): LyricLine[] {
  const raw = result.syncedLyrics || result.plainLyrics || '';
  return parseLyricsInput(raw);
}

export interface TranscribeAiResult {
  lines: LyricLine[];
  language: string;
}

export async function transcribeAudioWithAi(
  audioFile: File,
  language: string
): Promise<TranscribeAiResult> {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error('AUTH_REQUIRED');
  }

  const formData = new FormData();
  formData.append('file', audioFile, audioFile.name);
  formData.append('language', language);

  const { data, error } = await supabase.functions.invoke('transcribe-lyrics', {
    body: formData,
  });

  if (error) {
    // Try extracting server JSON error message if present
    const contextBody = (error as { context?: Response }).context;
    if (contextBody && typeof contextBody.json === 'function') {
      try {
        const parsed = (await contextBody.json()) as { error?: string };
        if (parsed?.error) throw new Error(parsed.error);
      } catch (inner) {
        if (inner instanceof Error && inner.message !== error.message) throw inner;
      }
    }
    throw new Error(error.message || 'Gagal menghubungi Edge Function transcribe-lyrics.');
  }

  if (!data || !Array.isArray(data.lines) || data.lines.length === 0) {
    throw new Error('AI tidak menemukan vokal/lirik yang terbaca pada audio ini.');
  }

  return {
    lines: data.lines as LyricLine[],
    language: String(data.language ?? language),
  };
}
