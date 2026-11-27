import React, { useRef, useState } from 'react';
import { LyricLine, StylePresetId } from '../types';
import {
  exportToLrc,
  formatTime,
  normalizeLyricsToZero,
  parseLyricsInput,
  shiftLyricsTime,
} from '../utils/lrc';
import { PlusIcon, SyncIcon, TrashIcon, UploadIcon } from './Icons';

interface LyricEditorProps {
  lyrics: LyricLine[];
  currentTime: number;
  activeIndex: number;
  isSyncMode: boolean;
  syncPointer: number;
  audioName: string | null;
  coverName: string | null;
  onAudioUpload: (file: File) => void;
  onCoverUpload: (file: File) => void;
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
  isSyncMode,
  syncPointer,
  audioName,
  coverName,
  onAudioUpload,
  onCoverUpload,
  onUpdateLyrics,
  onSeek,
  onFitClipToLyrics,
  onToggleSyncMode,
  onTapSync,
  onLoadSample,
}) => {
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const audioInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const lrcInputRef = useRef<HTMLInputElement>(null);

  const firstTime = lyrics.length > 0 ? lyrics[0].time : 0;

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

  const handleLineChange = (id: string, patch: Partial<LyricLine>) => {
    const next = lyrics.map((item) => (item.id === id ? { ...item, ...patch } : item));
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
          <button
            type="button"
            className="btn-surface"
            onClick={() => audioInputRef.current?.click()}
          >
            <UploadIcon size={15} />
            <span>{audioName ? audioName : 'Upload Audio (MP3/WAV)'}</span>
          </button>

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
        </div>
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
              Import .LRC
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setBulkText(lyrics.map((l) => `[${formatTime(l.time)}] ${l.text}`).join('\n'));
                setBulkOpen((v) => !v);
              }}
            >
              {bulkOpen ? 'Tutup Teks' : 'Tempel Teks'}
            </button>
          </div>
        </div>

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
              return (
                <div
                  key={line.id}
                  role="listitem"
                  className={`lyric-row ${isActive ? 'is-active' : ''} ${isSyncTarget ? 'is-sync-target' : ''}`}
                >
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
