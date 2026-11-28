import React, { useEffect, useState } from 'react';
import { isGifAsset } from '../engine/gifDecoder';
import {
  ASPECT_DIMENSIONS,
  AspectRatioId,
  BeatMode,
  CameraFollowMode,
  LayerItem,
  LyricLine,
  MediaCropRatio,
} from '../types';
import { formatTime } from '../utils/lrc';
import { CanvasTransformGizmo, GizmoEditMode } from './CanvasTransformGizmo';
import { PauseIcon, PlayIcon } from './Icons';
import { LayerTimelineTracks } from './LayerTimelineTracks';
import { WaveformTimeline } from './WaveformTimeline';

export type ClipMode = 'lyrics' | 'full' | 'custom';

const QUICK_CROP_CHIPS: { id: MediaCropRatio; label: string }[] = [
  { id: 'original', label: 'Asli' },
  { id: '1:1', label: '1:1' },
  { id: '4:5', label: '4:5' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: 'circle', label: 'Bulat' },
];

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
  layers: LayerItem[];
  isExporting: boolean;
  isSyncMode: boolean;
  syncPointer: number;
  totalLines: number;
  selectedLayer: LayerItem | null;
  selectedLayerAspect: number;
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
  onSelectLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<LayerItem>) => void;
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
  layers,
  isExporting,
  isSyncMode,
  syncPointer,
  totalLines,
  selectedLayer,
  selectedLayerAspect,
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
  onSelectLayer,
  onUpdateLayer,
}) => {
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  const [isDragOver, setIsDragOver] = useState(false);
  const [gizmoMode, setGizmoMode] = useState<GizmoEditMode>('transform');

  const clipLenSec = Math.max(0.5, clipEnd - clipStart);
  const isMediaLayer = Boolean(
    selectedLayer && (selectedLayer.type === 'image' || selectedLayer.type === 'video')
  );
  const isAnimatedMedia = Boolean(
    selectedLayer &&
      (selectedLayer.type === 'video' ||
        (selectedLayer.type === 'image' && isGifAsset(selectedLayer.assetName || selectedLayer.assetSrc)))
  );
  const isLayerEditable = Boolean(
    selectedLayer &&
      selectedLayer.visible &&
      selectedLayer.type !== 'background' &&
      selectedLayer.type !== 'hud'
  );
  const isLayerVisibleNow = Boolean(
    selectedLayer &&
      (selectedLayer.startTime === undefined || currentTime >= selectedLayer.startTime) &&
      (selectedLayer.endTime === undefined || currentTime <= selectedLayer.endTime)
  );

  // Reset to Transform mode whenever switching to a non-media layer
  useEffect(() => {
    if (!isMediaLayer && gizmoMode === 'crop') {
      setGizmoMode('transform');
    }
  }, [gizmoMode, isMediaLayer]);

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

  const clipModeLabel =
    clipMode === 'custom'
      ? `Reff ${clipLenSec.toFixed(1)}s`
      : clipMode === 'lyrics'
      ? 'Ikuti Lirik'
      : 'Full Audio';

  const trackViewStart = trimOpen ? 0 : clipStart;
  const trackViewEnd = trimOpen ? Math.max(1, duration) : clipEnd;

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
          {isLayerEditable && selectedLayer
            ? `${selectedLayer.name}: tarik sudut (Zoom), atas (Putar), tengah (${gizmoMode === 'crop' ? 'Geser Crop' : 'Pindah'})`
            : 'Drag & drop gambar, GIF, atau video (.mp4) ke kanvas'}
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
          />

          {/* CapCut-Style Direct Visual Transform & Crop Gizmo */}
          {selectedLayer && isLayerEditable && isLayerVisibleNow && !isExporting && (
            <CanvasTransformGizmo
              layer={selectedLayer}
              aspectRatio={aspectRatio}
              mediaAspect={selectedLayerAspect}
              mode={gizmoMode}
              disabled={isExporting}
              onUpdateLayer={onUpdateLayer}
            />
          )}

          {isDragOver && (
            <div className="drop-overlay" role="status">
              <strong>Lepas gambar, GIF, atau video di sini</strong>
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

      {/* CapCut-Style Direct Visual Toolbar for Selected Layer */}
      {selectedLayer && isLayerEditable && !isExporting && (
        <div className="canvas-quickbar" role="toolbar" aria-label={`Aksi Cepat ${selectedLayer.name}`}>
          <div className="quickbar-group">
            <span className="quickbar-layer-tag">{selectedLayer.name}</span>

            {isMediaLayer && (
              <div className="beat-mode-group cam-mode-group" role="group" aria-label="Mode Manipulasi Kanvas">
                <button
                  type="button"
                  className={`beat-mode-btn ${gizmoMode === 'transform' ? 'is-active' : ''}`}
                  onClick={() => setGizmoMode('transform')}
                >
                  Transform
                </button>
                <button
                  type="button"
                  className={`beat-mode-btn ${gizmoMode === 'crop' ? 'is-active' : ''}`}
                  onClick={() => setGizmoMode('crop')}
                >
                  Crop
                </button>
              </div>
            )}

            {!isLayerVisibleNow && (
              <button
                type="button"
                className="btn-tool-chip is-highlight"
                onClick={() => onSeek(selectedLayer.startTime ?? clipStart)}
              >
                Lompat ke Layer ({formatTime(selectedLayer.startTime ?? clipStart)})
              </button>
            )}
          </div>

          <div className="quickbar-group">
            {gizmoMode === 'crop' && isMediaLayer ? (
              <>
                {QUICK_CROP_CHIPS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`btn-tool-chip ${(selectedLayer.cropRatio ?? 'original') === c.id ? 'is-highlight' : ''}`}
                    onClick={() => onUpdateLayer(selectedLayer.id, { cropRatio: c.id })}
                  >
                    {c.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn-tool-chip"
                  onClick={() =>
                    onUpdateLayer(selectedLayer.id, {
                      cropRatio: 'original',
                      cropZoom: 1,
                      cropX: 0,
                      cropY: 0,
                    })
                  }
                >
                  Reset
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-tool-chip"
                  onClick={() =>
                    onUpdateLayer(selectedLayer.id, {
                      scale: Number(Math.max(0.25, selectedLayer.scale - 0.1).toFixed(2)),
                    })
                  }
                  aria-label="Perkecil layer"
                >
                  −
                </button>
                <span className="quickbar-metric">{Math.round(selectedLayer.scale * 100)}%</span>
                <button
                  type="button"
                  className="btn-tool-chip"
                  onClick={() =>
                    onUpdateLayer(selectedLayer.id, {
                      scale: Number(Math.min(2.5, selectedLayer.scale + 0.1).toFixed(2)),
                    })
                  }
                  aria-label="Perbesar layer"
                >
                  +
                </button>
                {isAnimatedMedia && (
                  <button
                    type="button"
                    className="btn-tool-chip"
                    title="Klik untuk ganti kecepatan putar GIF/Video"
                    onClick={() => {
                      const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
                      const cur = selectedLayer.playbackSpeed ?? 1;
                      const nextIdx = (speeds.findIndex((s) => Math.abs(s - cur) < 0.08) + 1) % speeds.length;
                      onUpdateLayer(selectedLayer.id, { playbackSpeed: speeds[nextIdx] });
                    }}
                  >
                    {(selectedLayer.playbackSpeed ?? 1).toFixed(2).replace(/\.00$/, '')}x
                  </button>
                )}
                <button
                  type="button"
                  className="btn-tool-chip"
                  onClick={() =>
                    onUpdateLayer(selectedLayer.id, { x: 0, y: 0, scale: 1, rotation: 0 })
                  }
                >
                  Reset
                </button>
              </>
            )}

            <button
              type="button"
              className="btn-tool-chip"
              onClick={() => onSelectLayer(null)}
              title="Sembunyikan kotak gizmo untuk preview bersih"
            >
              Selesai
            </button>
          </div>
        </div>
      )}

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
          <div className="timeline-stack">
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

            {/* CapCut-Style Draggable Duration Bars for Media Layers (GIF / Image / Video / EQ) */}
            <LayerTimelineTracks
              layers={layers}
              selectedLayerId={selectedLayer?.id ?? null}
              viewStart={trackViewStart}
              viewEnd={trackViewEnd}
              duration={duration}
              disabled={isExporting}
              onSelectLayer={(id) => onSelectLayer(id)}
              onUpdateLayer={onUpdateLayer}
            />
          </div>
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
