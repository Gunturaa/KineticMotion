import React, { useEffect, useRef, useState } from 'react';
import {
  guessTrackFromFilename,
  LrclibResult,
  lrclibResultToLines,
  searchLrclib,
  transcribeAudioWithAi,
} from '../lib/autoLyrics';
import { LyricLine, StylePresetId } from '../types';
import {
  exportToLrc,
  formatTime,
  normalizeLyricsToZero,
  parseLyricsInput,
  shiftLyricsTime,
} from '../utils/lrc';
import { PlusIcon, SyncIcon, TrashIcon, UploadIcon } from './Icons';
import type { ClipMode } from './StageCanvas';

interface LyricEditorProps {
  lyrics: LyricLine[];
  currentTime: number;
  activeIndex: number;
  clipMode: ClipMode;
  clipStart: number;
  clipEnd: number;
  isSyncMode: boolean;
  syncPointer: number;
  audioName: string | null;
  audioFile: File | null;
  audioDuration: number | null;
  coverName: string | null;
  bgMediaName: string | null;
  isSignedIn: boolean;
  autoSuggestion: LrclibResult | null;
  onDismissSuggestion: () => void;
  onApplyMetadata: (title: string, artist: string) => void;
  onOpenLogin: () => void;
  onOpenTrimmer: () => void;
  onAudioUpload: (file: File) => void;
  onLoadDemoAudio: () => void;
  onCoverUpload: (file: File) => void;
  onBackgroundUpload: (file: File) => void;
  onClearBackground: () => void;
  onUpdateLyrics: (lines: LyricLine[], autoFitClip?: boolean) => void;
  onSeek: (time: number) => void;
  onFitClipToLyrics: () => void;
  onToggleSyncMode: () => void;
  onTapSync: () => void;
  onLoadSample: () => void;
}

export const LyricEditor: React.FC<LyricEditorProps> = ({
  lyrics,
  currentTime,
  activeIndex,
  clipMode,
  clipStart,
  clipEnd,
  isSyncMode,
  syncPointer,
  audioName,
  audioFile,
  audioDuration,
  coverName,
  bgMediaName,
  isSignedIn,
  autoSuggestion,
  onDismissSuggestion,
  onApplyMetadata,
  onOpenLogin,
  onOpenTrimmer,
  onAudioUpload,
  onLoadDemoAudio,
  onCoverUpload,
  onBackgroundUpload,
  onClearBackground,
  onUpdateLyrics,
  onSeek,
  onFitClipToLyrics,
  onToggleSyncMode,
  onTapSync,
  onLoadSample,
}) => {
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');

  // Quick 2-click lyric range cutter (for grabbing just the chorus from full LRC)
  const [cutMode, setCutMode] = useState(false);
  const [cutStartIdx, setCutStartIdx] = useState<number | null>(null);
  const [cutEndIdx, setCutEndIdx] = useState<number | null>(null);
  const [cutUndoBackup, setCutUndoBackup] = useState<LyricLine[] | null>(null);

  // Auto Lyrics (LRCLIB search + Groq Whisper AI transcribe) state
  const [autoPanel, setAutoPanel] = useState<'none' | 'lrclib' | 'ai'>('none');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LrclibResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [aiLang, setAiLang] = useState('auto');
  const [useRangeForAi, setUseRangeForAi] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiInfo, setAiInfo] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);
  const lrcInputRef = useRef<HTMLInputElement>(null);

  const firstTime = lyrics.length > 0 ? lyrics[0].time : 0;
  const hasPartialClip =
    clipMode === 'custom' ||
    Boolean(audioDuration && audioDuration > 1 && clipEnd - clipStart < audioDuration - 1);

  useEffect(() => {
    if (clipMode === 'custom') {
      setUseRangeForAi(true);
    }
  }, [clipMode]);

  useEffect(() => {
    if (cutStartIdx !== null && cutStartIdx >= lyrics.length) setCutStartIdx(null);
    if (cutEndIdx !== null && cutEndIdx >= lyrics.length) setCutEndIdx(null);
  }, [cutEndIdx, cutStartIdx, lyrics.length]);

  useEffect(() => {
    if (audioName) {
      const guessed = guessTrackFromFilename(audioName);
      if (guessed.query) setSearchQuery(guessed.query);
    }
  }, [audioName]);

  const handleLrcFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseLyricsInput(text);
    if (parsed.length > 0) {
      onUpdateLyrics(parsed, true);
    }
    e.target.value = '';
  };

  const handleApplyBulk = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseLyricsInput(bulkText);
    if (parsed.length > 0) {
      onUpdateLyrics(parsed, true);
      setBulkOpen(false);
      setBulkText('');
    }
  };

  const handleNormalizeZero = () => {
    const normalized = normalizeLyricsToZero(lyrics, 0.2);
    onUpdateLyrics(normalized, true);
  };

  const handleShift = (delta: number) => {
    const shifted = shiftLyricsTime(lyrics, delta);
    onUpdateLyrics(shifted, false);
  };

  const handleDownloadLrc = () => {
    const content = exportToLrc(lyrics);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lyrics.lrc';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSearchLrclib = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await searchLrclib(searchQuery, audioDuration);
      setSearchResults(res);
      if (res.length === 0) {
        setSearchError('Tidak ditemukan di LRCLIB. Coba kata kunci lain atau pakai AI Transcribe.');
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Gagal mencari lirik.');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSelectLrclib = (item: LrclibResult) => {
    const lines = lrclibResultToLines(item);
    if (lines.length > 0) {
      onUpdateLyrics(lines, true);
      onApplyMetadata(item.trackName, item.artistName);
      onDismissSuggestion();
      setAutoPanel('none');
    }
  };

  const handleRunAiTranscribe = async () => {
    setAiError(null);
    setAiInfo(null);

    if (!audioFile) {
      setAiError('Upload file audio MP3/WAV dulu di bagian atas.');
      return;
    }
    if (!isSignedIn) {
      setAiError('AUTH_REQUIRED');
      return;
    }

    const shouldSlice = hasPartialClip && useRangeForAi && clipEnd - clipStart >= 0.5;

    setAiLoading(true);
    try {
      const result = await transcribeAudioWithAi(
        audioFile,
        aiLang,
        shouldSlice ? { start: clipStart, end: clipEnd } : null
      );
      setCutUndoBackup(null);
      onUpdateLyrics(result.lines, !shouldSlice);
      if (shouldSlice) {
        onSeek(clipStart);
        setAiInfo(
          `Deteksi ${result.lines.length} baris di rentang ${formatTime(clipStart)} - ${formatTime(clipEnd)} (${result.language}).`
        );
      } else {
        setAiInfo(`Berhasil mendeteksi ${result.lines.length} baris lirik (${result.language}).`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mentranskrip audio.';
      setAiError(msg);
    } finally {
      setAiLoading(false);
    }
  };

  const handleToggleCutMode = () => {
    setCutMode((prev) => {
      const next = !prev;
      if (!next) {
        setCutStartIdx(null);
        setCutEndIdx(null);
      }
      return next;
    });
  };

  const handlePickCutBoundary = (idx: number, boundary: 'start' | 'end') => {
    if (boundary === 'start') {
      if (cutEndIdx !== null && idx > cutEndIdx) {
        setCutStartIdx(cutEndIdx);
        setCutEndIdx(idx);
      } else {
        setCutStartIdx(idx);
      }
    } else {
      if (cutStartIdx === null) {
        setCutStartIdx(idx);
        setCutEndIdx(idx);
      } else if (idx < cutStartIdx) {
        setCutEndIdx(cutStartIdx);
        setCutStartIdx(idx);
      } else {
        setCutEndIdx(idx);
      }
    }
  };

  const handleApplyCutLyrics = () => {
    if (cutStartIdx === null || cutEndIdx === null) return;
    const s = Math.min(cutStartIdx, cutEndIdx);
    const e = Math.max(cutStartIdx, cutEndIdx);
    const sliced = lyrics.slice(s, e + 1);
    if (sliced.length === 0) return;
    setCutUndoBackup(lyrics);
    onUpdateLyrics(sliced, true);
    setCutMode(false);
    setCutStartIdx(null);
    setCutEndIdx(null);
  };

  const handleUndoCutLyrics = () => {
    if (!cutUndoBackup) return;
    onUpdateLyrics(cutUndoBackup, true);
    setCutUndoBackup(null);
  };

  const handleLineChange = (id: string, patch: Partial<LyricLine>) => {
    const next = lyrics.map((item) => {
      if (item.id !== id) return item;
      const updated = { ...item, ...patch };
      if (patch.text !== undefined) {
        updated.words = undefined;
      }
      if (patch.time !== undefined && item.words && item.words.length > 0) {
        const delta = patch.time - item.time;
        updated.words = item.words.map((w) => ({
          ...w,
          start: Number(Math.max(0, w.start + delta).toFixed(2)),
          end: Number(Math.max(0, w.end + delta).toFixed(2)),
        }));
      }
      return updated;
    });
    if (patch.time !== undefined) {
      next.sort((a, b) => a.time - b.time);
    }
    onUpdateLyrics(next);
  };

  const handleAddLine = () => {
    const lastTime = lyrics.length > 0 ? lyrics[lyrics.length - 1].time + 2.0 : Math.max(0.3, currentTime);
    const next = [
      ...lyrics,
      {
        id: `line-${Date.now()}`,
        time: Number(lastTime.toFixed(2)),
        text: 'BARIS LIRIK BARU',
      },
    ];
    onUpdateLyrics(next);
  };

  const handleDeleteLine = (id: string) => {
    onUpdateLyrics(lyrics.filter((item) => item.id !== id));
  };

  return (
    <aside className="panel panel-left" aria-label="Editor Lirik dan Media">
      <div className="panel-section">
        <div className="section-head">
          <h2>Media & Audio</h2>
        </div>

        <div className="media-grid">
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onAudioUpload(file);
              e.target.value = '';
            }}
          />
          <div className="bg-upload-row">
            <button
              type="button"
              className="btn-surface"
              onClick={() => audioInputRef.current?.click()}
            >
              <UploadIcon size={15} />
              <span>{audioName ? audioName : 'Upload Audio (MP3/WAV)'}</span>
            </button>
            {!audioName && (
              <button
                type="button"
                className="btn-ghost"
                onClick={onLoadDemoAudio}
                title="Muat beat demo 120 BPM bebas royalti untuk langsung coba playback & export"
              >
                Audio Demo
              </button>
            )}
          </div>

          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onCoverUpload(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn-surface"
            onClick={() => coverInputRef.current?.click()}
          >
            <UploadIcon size={15} />
            <span>{coverName ? coverName : 'Upload Cover Art (Opsional)'}</span>
          </button>

          <input
            ref={bgInputRef}
            type="file"
            accept="image/*,video/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onBackgroundUpload(file);
              e.target.value = '';
            }}
          />
          <div className="bg-upload-row">
            <button
              type="button"
              className="btn-surface"
              onClick={() => bgInputRef.current?.click()}
            >
              <UploadIcon size={15} />
              <span>{bgMediaName ? `BG: ${bgMediaName}` : 'Ganti Background (Video/GIF/Foto)'}</span>
            </button>
            {bgMediaName && (
              <button
                type="button"
                className="btn-ghost"
                onClick={onClearBackground}
                title="Hapus media background dan kembali ke warna template"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Auto-detected LRCLIB match banner */}
        {autoSuggestion && (
          <div className="auto-match-banner" role="status">
            <div className="auto-match-text">
              <strong>Lirik Synced Ditemukan</strong>
              <span>
                {autoSuggestion.trackName} / {autoSuggestion.artistName}
              </span>
            </div>
            <div className="auto-match-actions">
              <button
                type="button"
                className="btn-accent btn-mini-action"
                onClick={() => handleSelectLrclib(autoSuggestion)}
              >
                Pakai
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={onDismissSuggestion}
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="panel-section panel-lyrics-wrap">
        <div className="section-head">
          <h2>Timeline Lirik ({lyrics.length})</h2>
          <div className="head-actions">
            <input
              ref={lrcInputRef}
              type="file"
              accept=".lrc,.txt"
              className="sr-only"
              onChange={handleLrcFile}
            />
            <button
              type="button"
              className="btn-ghost"
              onClick={() => lrcInputRef.current?.click()}
            >
              .LRC
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setBulkText(lyrics.map((l) => `[${formatTime(l.time)}] ${l.text}`).join('\n'));
                setBulkOpen((v) => !v);
              }}
            >
              {bulkOpen ? 'Tutup' : 'Tempel'}
            </button>
          </div>
        </div>

        {/* Auto Lyrics Switcher: LRCLIB Free Search vs Groq Whisper AI */}
        <div className="auto-lyrics-bar">
          <button
            type="button"
            className={`btn-auto-tab ${autoPanel === 'lrclib' ? 'is-active' : ''}`}
            onClick={() => setAutoPanel((p) => (p === 'lrclib' ? 'none' : 'lrclib'))}
          >
            Cari LRC (Gratis)
          </button>
          <button
            type="button"
            className={`btn-auto-tab ${autoPanel === 'ai' ? 'is-active' : ''}`}
            onClick={() => setAutoPanel((p) => (p === 'ai' ? 'none' : 'ai'))}
          >
            AI Transcribe
          </button>
        </div>

        {autoPanel === 'lrclib' && (
          <div className="auto-drawer">
            <form className="auto-search-form" onSubmit={handleSearchLrclib}>
              <input
                type="text"
                aria-label="Cari judul lagu atau artis di LRCLIB"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Judul lagu / Artis (misal: Neck Deep December)"
              />
              <button type="submit" className="btn-accent btn-mini-action" disabled={searchLoading}>
                {searchLoading ? '...' : 'Cari'}
              </button>
            </form>

            {searchError && (
              <p className="export-error" role="alert">
                {searchError}
              </p>
            )}

            {searchResults.length > 0 && (
              <div className="lrclib-results" role="list">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="listitem"
                    className="lrclib-item"
                    onClick={() => handleSelectLrclib(item)}
                  >
                    <div className="lrclib-item-main">
                      <strong>{item.trackName}</strong>
                      <span>{item.artistName}</span>
                    </div>
                    <div className="lrclib-item-meta">
                      <span className={`sync-tag ${item.syncedLyrics ? 'is-synced' : ''}`}>
                        {item.syncedLyrics ? 'SYNCED' : 'PLAIN'}
                      </span>
                      {item.duration ? (
                        <span className="dur-tag">
                          {Math.floor(item.duration / 60)}:{String(Math.round(item.duration % 60)).padStart(2, '0')}
                        </span>
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {autoPanel === 'ai' && (
          <div className="auto-drawer">
            <p className="auto-drawer-desc">
              Deteksi lirik & timestamp langsung dari audio MP3 lewat Groq Whisper (cocok untuk lagu cover, remix, atau yang belum ada di LRCLIB).
            </p>

            {audioFile && (
              <div className="ai-range-box">
                {hasPartialClip ? (
                  <>
                    <label className="ai-range-check">
                      <input
                        type="checkbox"
                        checked={useRangeForAi}
                        onChange={(e) => setUseRangeForAi(e.target.checked)}
                        disabled={aiLoading}
                      />
                      <span>
                        Khusus rentang {formatTime(clipStart)} - {formatTime(clipEnd)} (
                        {Math.max(0.5, clipEnd - clipStart).toFixed(1)}s)
                      </span>
                    </label>
                    <button
                      type="button"
                      className="btn-tool-chip"
                      onClick={onOpenTrimmer}
                      disabled={aiLoading}
                    >
                      Ubah Rentang
                    </button>
                  </>
                ) : (
                  <div className="ai-range-tip">
                    <span>Butuh bagian reff saja?</span>
                    <button
                      type="button"
                      className="btn-tool-chip is-highlight"
                      onClick={onOpenTrimmer}
                      disabled={aiLoading}
                    >
                      Pilih Rentang Reff
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="ai-controls-row">
              <select
                aria-label="Bahasa audio untuk AI Transcribe"
                value={aiLang}
                onChange={(e) => setAiLang(e.target.value)}
                disabled={aiLoading}
              >
                <option value="auto">Bahasa: Auto</option>
                <option value="id">Indonesia</option>
                <option value="en">English</option>
                <option value="ja">Japanese</option>
                <option value="ko">Korean</option>
              </select>
              <button
                type="button"
                className="btn-accent btn-mini-action"
                disabled={aiLoading || !audioFile}
                onClick={handleRunAiTranscribe}
              >
                {aiLoading ? 'Mentranskrip...' : hasPartialClip && useRangeForAi ? 'AI Reff' : 'Mulai AI'}
              </button>
            </div>

            {!audioFile && (
              <p className="modal-muted">Upload file MP3/WAV dulu di atas sebelum menjalankan AI Transcribe.</p>
            )}

            {aiError === 'AUTH_REQUIRED' ? (
              <div className="ai-auth-prompt">
                <span>Login dulu untuk menggunakan AI Transcribe.</span>
                <button type="button" className="btn-ghost" onClick={onOpenLogin}>
                  Buka Login
                </button>
              </div>
            ) : aiError ? (
              <p className="export-error" role="alert">
                {aiError}
              </p>
            ) : null}

            {aiInfo && (
              <p className="modal-info" role="status">
                {aiInfo}
              </p>
            )}
          </div>
        )}

        <div className="sync-toolbar">
          <button
            type="button"
            className={`btn-sync ${isSyncMode ? 'is-active' : ''}`}
            onClick={onToggleSyncMode}
          >
            <SyncIcon size={15} />
            <span>{isSyncMode ? 'Stop Tap-to-Sync' : 'Mode Tap-to-Sync (Space)'}</span>
          </button>
          {isSyncMode && (
            <button
              type="button"
              className="btn-accent"
              onClick={onTapSync}
            >
              Tandai Baris #{syncPointer + 1}
            </button>
          )}

          {lyrics.length > 0 && (
            <div className="lrc-tools-bar">
              {lyrics.length >= 2 && (
                <button
                  type="button"
                  className={`btn-tool-chip ${cutMode ? 'is-highlight' : ''}`}
                  onClick={handleToggleCutMode}
                  title="Pilih baris awal dan akhir reff untuk membuang baris lainnya dalam 2 klik"
                >
                  {cutMode ? 'Tutup Potong' : 'Potong Reff'}
                </button>
              )}
              {cutUndoBackup && (
                <button
                  type="button"
                  className="btn-tool-chip is-highlight"
                  onClick={handleUndoCutLyrics}
                  title="Kembalikan seluruh baris lirik sebelum dipotong"
                >
                  Urungkan Potong
                </button>
              )}
              {firstTime > 1.5 && (
                <button
                  type="button"
                  className="btn-tool-chip is-highlight"
                  onClick={handleNormalizeZero}
                  title="Geser semua timestamp agar mulai dari 00:00.20 (untuk audio potongan)"
                >
                  Geser ke 00:00
                </button>
              )}
              <button
                type="button"
                className="btn-tool-chip"
                onClick={onFitClipToLyrics}
                title="Potong rentang Play & Export sesuai awal-akhir lirik (untuk audio lagu penuh)"
              >
                Set Clip ke Lirik
              </button>
              <button
                type="button"
                className="btn-tool-chip"
                onClick={() => handleShift(-0.5)}
                title="Majukan semua lirik 0.5 detik"
              >
                -0.5s
              </button>
              <button
                type="button"
                className="btn-tool-chip"
                onClick={() => handleShift(0.5)}
                title="Mundurkan semua lirik 0.5 detik"
              >
                +0.5s
              </button>
              <button
                type="button"
                className="btn-tool-chip"
                onClick={handleDownloadLrc}
                title="Unduh lirik sebagai file .lrc"
              >
                .LRC
              </button>
            </div>
          )}
        </div>

        {cutMode && lyrics.length >= 2 && (
          <div className="cut-lyrics-banner" role="region" aria-label="Potong Daftar Lirik Reff">
            <div className="cut-lyrics-info">
              <strong>Potong Cepat Lirik (Khusus Reff)</strong>
              <span>
                {cutStartIdx !== null && cutEndIdx !== null
                  ? (() => {
                      const s = Math.min(cutStartIdx, cutEndIdx);
                      const e = Math.max(cutStartIdx, cutEndIdx);
                      const startT = lyrics[s]?.time ?? 0;
                      const lastLine = lyrics[e];
                      const endT = lastLine?.endTime ?? (lastLine?.time ?? startT) + 2.8;
                      return `Baris #${s + 1} - #${e + 1} (${e - s + 1} baris, ~${Math.max(1, endT - startT).toFixed(1)}s)`;
                    })()
                  : cutStartIdx !== null
                  ? `Awal: #${cutStartIdx + 1} [${formatTime(lyrics[cutStartIdx].time)}]. Sekarang klik "Akhir" di baris penutup.`
                  : 'Klik tombol "Awal" di baris pertama reff, lalu "Akhir" di baris terakhir.'}
              </span>
            </div>
            <div className="cut-lyrics-actions">
              <button
                type="button"
                className="btn-accent btn-mini-action"
                disabled={cutStartIdx === null || cutEndIdx === null}
                onClick={handleApplyCutLyrics}
              >
                Ambil Bagian Ini
              </button>
              <button type="button" className="btn-ghost" onClick={handleToggleCutMode}>
                Batal
              </button>
            </div>
          </div>
        )}

        {bulkOpen && (
          <form className="bulk-form" onSubmit={handleApplyBulk}>
            <label htmlFor="bulk-lyrics-input" className="field-label">
              Tempel lirik polos atau format [mm:ss.xx]
            </label>
            <textarea
              id="bulk-lyrics-input"
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="[00:01.20] Baris pertama&#10;[00:03.50] Baris kedua"
            />
            <div className="bulk-actions">
              <button type="submit" className="btn-accent">
                Terapkan Lirik
              </button>
            </div>
          </form>
        )}

        {lyrics.length === 0 ? (
          <div className="empty-state">
            <p>Belum ada baris lirik di timeline.</p>
            <div className="empty-actions">
              <button type="button" className="btn-accent" onClick={handleAddLine}>
                Tambah Baris
              </button>
              <button type="button" className="btn-surface" onClick={onLoadSample}>
                Muat Contoh
              </button>
            </div>
          </div>
        ) : (
          <div className="lyric-list" role="list">
            {lyrics.map((line, idx) => {
              const isActive = idx === activeIndex;
              const isSyncTarget = isSyncMode && idx === syncPointer;
              const minCut =
                cutStartIdx !== null && cutEndIdx !== null
                  ? Math.min(cutStartIdx, cutEndIdx)
                  : cutStartIdx;
              const maxCut =
                cutStartIdx !== null && cutEndIdx !== null
                  ? Math.max(cutStartIdx, cutEndIdx)
                  : cutEndIdx;
              const isInCut =
                cutMode &&
                minCut !== null &&
                (maxCut !== null ? idx >= minCut && idx <= maxCut : idx === minCut);
              const isOutsideCut = cutMode && minCut !== null && maxCut !== null && !isInCut;
              return (
                <div
                  key={line.id}
                  role="listitem"
                  className={`lyric-row ${isActive ? 'is-active' : ''} ${isSyncTarget ? 'is-sync-target' : ''} ${isInCut ? 'is-in-cut-range' : ''} ${isOutsideCut ? 'is-outside-cut-range' : ''}`}
                >
                  {cutMode && (
                    <div className="cut-row-actions">
                      <span className="cut-row-num">#{idx + 1}</span>
                      <button
                        type="button"
                        className={`btn-cut-pick ${minCut === idx ? 'is-picked' : ''}`}
                        onClick={() => handlePickCutBoundary(idx, 'start')}
                      >
                        Awal
                      </button>
                      <button
                        type="button"
                        className={`btn-cut-pick ${maxCut === idx ? 'is-picked' : ''}`}
                        onClick={() => handlePickCutBoundary(idx, 'end')}
                      >
                        Akhir
                      </button>
                    </div>
                  )}
                  <div className="lyric-row-top">
                    <button
                      type="button"
                      className="time-pill"
                      onClick={() => onSeek(line.time)}
                      title="Lompat ke timestamp ini"
                    >
                      {formatTime(line.time)}
                    </button>

                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      aria-label={`Timestamp baris ${idx + 1} dalam detik`}
                      className="time-input"
                      value={line.time}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (!Number.isNaN(val) && val >= 0) {
                          handleLineChange(line.id, { time: val });
                        }
                      }}
                    />

                    <select
                      aria-label={`Preset gaya baris ${idx + 1}`}
                      className="preset-mini"
                      value={line.presetOverride ?? ''}
                      onChange={(e) =>
                        handleLineChange(line.id, {
                          presetOverride: (e.target.value || undefined) as StylePresetId | undefined,
                        })
                      }
                    >
                      <option value="">Global</option>
                      <option value="codin-red-macro">Red Cursor Macro (Ref)</option>
                      <option value="malfurra-autocomplete">Autocomplete VS (Ref)</option>
                      <option value="codin-sketch-code">Fairy.js Sketch (Ref)</option>
                      <option value="code-rain">Code Rain</option>
                      <option value="macos-vscode">macOS VS Code</option>
                      <option value="macos-terminal">macOS Terminal</option>
                      <option value="macos-spotlight">macOS Spotlight</option>
                      <option value="macos-finder">macOS Finder</option>
                      <option value="git-diff">Git Diff</option>
                      <option value="nvim-crt">Neovim CRT</option>
                      <option value="json-api">JSON API</option>
                      <option value="build-log">CI Build</option>
                      <option value="notebook-cell">macOS Jupyter</option>
                      <option value="spotify-lyrics">Spotify Lyrics</option>
                      <option value="echo-stack">Echo Stack (OM)</option>
                      <option value="neon-outline">Neon Outline (OM)</option>
                      <option value="shutter-bands">Shutter Bands (OM)</option>
                      <option value="corner-frames">Corner Frames (OM)</option>
                      <option value="one-bit-dither">One-Bit Dither (OM)</option>
                      <option value="aurora-gradient">Aurora Gradient (OM)</option>
                      <option value="collage-whip">Collage</option>
                      <option value="pop-starburst">Starburst</option>
                      <option value="polaroid-cinema">Polaroid</option>
                      <option value="chat-os-pop">Chat / OS</option>
                      <option value="camera-stack">3D Stack</option>
                      <option value="threshold-glitch">Glitch</option>
                      <option value="swiss-kinetic">Swiss</option>
                    </select>

                    <button
                      type="button"
                      className="btn-icon-danger"
                      aria-label={`Hapus baris ${idx + 1}`}
                      onClick={() => handleDeleteLine(line.id)}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>

                  <input
                    type="text"
                    aria-label={`Teks lirik baris ${idx + 1}`}
                    className="lyric-text-input"
                    value={line.text}
                    onChange={(e) => handleLineChange(line.id, { text: e.target.value })}
                  />
                </div>
              );
            })}
          </div>
        )}

        <button type="button" className="btn-surface btn-add-line" onClick={handleAddLine}>
          <PlusIcon size={15} />
          <span>Tambah Baris Lirik</span>
        </button>
        <p className="emphasis-tip">
          Tips: apit kata dengan <code>*bintang*</code> untuk efek highlight ekstra.
        </p>
      </div>
    </aside>
  );
};
