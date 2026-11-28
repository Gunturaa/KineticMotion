import React, { useRef, useState } from 'react';
import {
  ASPECT_DIMENSIONS,
  AspectRatioId,
  BeatMode,
  CameraFollowMode,
  LayerItem,
  LyricLine,
} from '../types';
import { formatTime } from '../utils/lrc';
import { PauseIcon, PlayIcon } from './Icons';
import { WaveformTimeline } from './WaveformTimeline';

export type ClipMode = 'lyrics' | 'full' | 'custom';

interface StageCanvasProps {
  canvasRef: React.RefObject<HTMLCanvasElement>;
  aspectRatio: AspectRatioId;
  beatMode: BeatMode;
  cameraMode: CameraFollowMode;
  hasAudio: boolean;
  isPlaying: boolean;
  currentTime: number;
  clipStart: number;
  clipEnd: number;
  clipMode: ClipMode;
  trimOpen: boolean;
  duration: number;
  beatLevel: number;
  waveformPeaks: number[];
  lyrics: LyricLine[];
  isExporting: boolean;
  isSyncMode: boolean;
  syncPointer: number;
  totalLines: number;
  selectedLayer: LayerItem | null;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onMoveLyricTime: (id: string, newTime: number) => void;
  onCycleClipMode: () => void;
  onToggleTrimOpen: () => void;
  onChangeTrimRange: (start: number, end: number) => void;
  onSetTrimStartHere: () => void;
  onSetTrimEndHere: () => void;
  onSetTrimLength: (seconds: number) => void;
  onResetTrim: () => void;
  onAspectChange: (ratio: AspectRatioId) => void;
  onBeatModeChange: (mode: BeatMode) => void;
  onCameraModeChange: (mode: CameraFollowMode) => void;
  onDropMediaOnStage: (file: File, normX: number, normY: number) => void;
  onDragSelectedLayer: (x: number, y: number) => void;
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  canvasRef,
  aspectRatio,
  beatMode,
  cameraMode,
  hasAudio,
  isPlaying,
  currentTime,
  clipStart,
  clipEnd,
  clipMode,
  trimOpen,
  duration,
  beatLevel,
  waveformPeaks,
  lyrics,
  isExporting,
  isSyncMode,
  syncPointer,
  totalLines,
  selectedLayer,
  onTogglePlay,
  onSeek,
  onMoveLyricTime,
  onCycleClipMode,
  onToggleTrimOpen,
  onChangeTrimRange,
  onSetTrimStartHere,
  onSetTrimEndHere,
  onSetTrimLength,
  onResetTrim,
  onAspectChange,
  onBeatModeChange,
  onCameraModeChange,
  onDropMediaOnStage,
  onDragSelectedLayer,
}) => {
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  const [isDragOver, setIsDragOver] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startLayerX: number;
    startLayerY: number;
  } | null>(null);

  const clipLenSec = Math.max(0.5, clipEnd - clipStart);

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setIsDragOver(true);
    }
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file || (!file.type.startsWith('image/') && !file.type.startsWith('video/'))) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const normX = Math.max(-0.45, Math.min(0.45, (e.clientX - rect.left) / rect.width - 0.5));
    const normY = Math.max(-0.45, Math.min(0.45, (e.clientY - rect.top) / rect.height - 0.5));
    onDropMediaOnStage(file, Number(normX.toFixed(2)), Number(normY.toFixed(2)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!selectedLayer || selectedLayer.type === 'background' || selectedLayer.type === 'hud' || isExporting) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLayerX: selectedLayer.x,
      startLayerY: selectedLayer.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragStateRef.current;
    if (!st?.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - st.startClientX) / rect.width;
    const dy = (e.clientY - st.startClientY) / rect.height;
    const nextX = Math.max(-0.6, Math.min(0.6, Number((st.startLayerX + dx).toFixed(3))));
    const nextY = Math.max(-0.6, Math.min(0.6, Number((st.startLayerY + dy).toFixed(3))));
    onDragSelectedLayer(nextX, nextY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current?.active) {
      dragStateRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const clipModeLabel =
    clipMode === 'custom'
      ? `Reff ${clipLenSec.toFixed(1)}s`
      : clipMode === 'lyrics'
      ? 'Ikuti Lirik'
      : 'Full Audio';

  return (
    <main className="stage-panel" aria-label="Kanvas Preview">
      <div className="stage-topbar">
        <div className="ratio-group" role="group" aria-label="Rasio Kanvas">
          {(Object.keys(ASPECT_DIMENSIONS) as AspectRatioId[]).map((ratio) => (
            <button
              key={ratio}
              type="button"
              className={`ratio-btn ${aspectRatio === ratio ? 'is-active' : ''}`}
              onClick={() => onAspectChange(ratio)}
              disabled={isExporting}
            >
              {ASPECT_DIMENSIONS[ratio].label}
            </button>
          ))}
        </div>

        <div className="stage-hint">
          {selectedLayer && selectedLayer.type !== 'background' && selectedLayer.type !== 'hud'
            ? `Layer aktif: ${selectedLayer.name} (geser di kanvas)`
            : 'Drag & drop gambar atau video (.mp4) ke kanvas'}
        </div>

        <div className="beat-controls-inline">
          <div className="beat-mode-group cam-mode-group" role="group" aria-label="Mode Kamera Lirik">
            <button
              type="button"
              className={`beat-mode-btn ${cameraMode === 'line' ? 'is-active' : ''}`}
              onClick={() => onCameraModeChange('line')}
              disabled={isExporting}
              title="Kamera bergerak mengikuti pergantian kalimat"
            >
              Kalimat
            </button>
            <button
              type="button"
              className={`beat-mode-btn ${cameraMode === 'word' ? 'is-active' : ''}`}
              onClick={() => onCameraModeChange('word')}
              disabled={isExporting}
              title="Kamera zoom & mengikuti setiap kata satu per satu"
            >
              Per Kata
            </button>
          </div>

          <div className="beat-mode-group" role="group" aria-label="Mode Beat">
            <button
              type="button"
              className={`beat-mode-btn ${beatMode === 'none' ? 'is-active' : ''}`}
              onClick={() => onBeatModeChange('none')}
              disabled={isExporting}
            >
              No Beat
            </button>
            <button
              type="button"
              className={`beat-mode-btn ${beatMode === 'audio' ? 'is-active' : ''}`}
              onClick={() => onBeatModeChange('audio')}
              disabled={isExporting}
              title={hasAudio ? 'Ikuti bass & kick musik asli' : 'Upload audio dulu agar beat mengikuti musik'}
            >
              Musik
            </button>
            <button
              type="button"
              className={`beat-mode-btn ${beatMode === 'bpm' ? 'is-active' : ''}`}
              onClick={() => onBeatModeChange('bpm')}
              disabled={isExporting}
            >
              BPM
            </button>
          </div>

          <div className="beat-meter" aria-label="Indikator Audio Beat">
            <span className="beat-label">BEAT</span>
            <div className="beat-track">
              <div
                className="beat-fill"
                style={{ width: `${Math.min(100, Math.round(beatLevel * 100))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="canvas-viewport">
        <div
          className={`canvas-frame ratio-${aspectRatio.replace(':', '-')} ${isDragOver ? 'is-drag-over' : ''}`}
          style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <canvas
            ref={canvasRef}
            width={dims.width}
            height={dims.height}
            className="stage-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          />

          {isDragOver && (
            <div className="drop-overlay" role="status">
              <strong>Lepas gambar atau video di sini</strong>
              <span>Tambah sebagai layer baru di posisi ini</span>
            </div>
          )}

          {isSyncMode && (
            <div className="sync-overlay" role="status">
              <span>TAP-TO-SYNC AKTIF: Tekan SPACE sesuai beat</span>
              <strong>
                Baris {Math.min(syncPointer + 1, totalLines)} / {totalLines}
              </strong>
            </div>
          )}

          {isExporting && (
            <div className="export-overlay" role="status">
              <span>MEREKAM VIDEO...</span>
              <small>Jangan tutup tab sampai selesai</small>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Trim Reff (In / Out) Strip */}
      {trimOpen && (
        <div className="trim-strip" role="region" aria-label="Pengaturan Rentang Potong Reff">
          <div className="trim-strip-info">
            <span className="trim-strip-title">POTONG REFF</span>
            <span className="trim-strip-range">
              {formatTime(clipStart)} - {formatTime(clipEnd)} ({clipLenSec.toFixed(1)}s)
            </span>
          </div>

          <div className="trim-strip-actions">
            <button
              type="button"
              className="btn-tool-chip is-highlight"
              onClick={onSetTrimStartHere}
              disabled={isExporting}
              title="Jadikan posisi playhead sekarang sebagai awal reff"
            >
              Set Mulai ({formatTime(currentTime)})
            </button>
            <button
              type="button"
              className="btn-tool-chip is-highlight"
              onClick={onSetTrimEndHere}
              disabled={isExporting}
              title="Jadikan posisi playhead sekarang sebagai akhir reff"
            >
              Set Selesai
            </button>
            <button
              type="button"
              className="btn-tool-chip"
              onClick={() => onSetTrimLength(15)}
              disabled={isExporting}
              title="Set durasi 15 detik dari titik mulai"
            >
              15s
            </button>
            <button
              type="button"
              className="btn-tool-chip"
              onClick={() => onSetTrimLength(30)}
              disabled={isExporting}
              title="Set durasi 30 detik dari titik mulai"
            >
              30s
            </button>
            <button
              type="button"
              className="btn-tool-chip"
              onClick={onResetTrim}
              disabled={isExporting}
            >
              Reset
            </button>
            <button
              type="button"
              className="btn-accent trim-done-btn"
              onClick={onToggleTrimOpen}
              disabled={isExporting}
            >
              Pakai
            </button>
          </div>
        </div>
      )}

      <div className="transport-bar">
        <div className="transport-waveform-slot">
          <WaveformTimeline
            peaks={waveformPeaks}
            lyrics={lyrics}
            currentTime={currentTime}
            clipStart={clipStart}
            clipEnd={clipEnd}
            duration={duration}
            disabled={isExporting}
            isTrimMode={trimOpen}
            trimStart={clipStart}
            trimEnd={clipEnd}
            onSeek={onSeek}
            onMoveLyricTime={onMoveLyricTime}
            onChangeTrimRange={onChangeTrimRange}
          />
        </div>

        <div className="transport-controls-row">
          <button
            type="button"
            className="btn-play"
            onClick={onTogglePlay}
            disabled={isExporting}
            aria-label={isPlaying ? 'Jeda' : 'Putar'}
          >
            {isPlaying ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
          </button>

          <div className="transport-times">
            <span className="time-readout">{formatTime(currentTime)}</span>
            <span className="time-sep" aria-hidden="true">/</span>
            <span className="time-readout muted">
              {formatTime(trimOpen ? duration : clipEnd)}
            </span>
          </div>

          <button
            type="button"
            className={`btn-ghost trim-toggle-btn ${trimOpen || clipMode === 'custom' ? 'is-active' : ''}`}
            onClick={onToggleTrimOpen}
            disabled={isExporting}
            title="Pilih rentang awal dan akhir (khusus reff) pada lagu"
          >
            {trimOpen ? 'Tutup Potong' : 'Potong Reff'}
          </button>

          <button
            type="button"
            className="btn-ghost clip-badge-btn"
            onClick={onCycleClipMode}
            disabled={isExporting}
            title={
              clipMode === 'custom'
                ? `Mode Rentang Reff (${formatTime(clipStart)} - ${formatTime(clipEnd)}). Klik untuk ganti ke Ikuti Lirik / Full Audio.`
                : clipMode === 'lyrics'
                ? 'Durasi otomatis mengikuti timestamp lirik. Klik untuk ubah ke Full Audio.'
                : `Durasi penuh (${formatTime(duration)}). Klik untuk ikuti timestamp lirik.`
            }
          >
            {clipModeLabel}
          </button>
        </div>
      </div>
    </main>
  );
};
