import React, { useEffect, useState } from 'react';
import { isGifAsset } from '../engine/gifDecoder';
import { AppLang, STUDIO_COPY } from '../lib/i18n';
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

interface StageCanvasProps {
  lang?: AppLang;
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
  lang = 'id',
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
  const t = STUDIO_COPY[lang].stage;
  const quickCropChips: { id: MediaCropRatio; label: string }[] = [
    { id: 'original', label: t.cropOriginal },
    { id: '1:1', label: '1:1' },
    { id: '4:5', label: '4:5' },
    { id: '16:9', label: '16:9' },
    { id: '9:16', label: '9:16' },
    { id: 'circle', label: t.cropCircle },
  ];
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  const [isDragOver, setIsDragOver] = useState(false);
  const [gizmoMode, setGizmoMode] = useState<GizmoEditMode>('transform');
  const [showSafeZone, setShowSafeZone] = useState(false);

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
      ? t.clipCustom(clipLenSec.toFixed(1))
      : clipMode === 'lyrics'
      ? t.clipLyrics
      : t.clipFull;

  const trackViewStart = trimOpen ? 0 : clipStart;
  const trackViewEnd = trimOpen ? Math.max(1, duration) : clipEnd;

  return (
    <main className="stage-panel" aria-label={t.panelAria}>
      <div className="stage-topbar">
        <div className="ratio-group" role="group" aria-label={t.ratioAria}>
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

        {aspectRatio === '9:16' && (
          <button
            type="button"
            className={`btn-tool-chip ${showSafeZone ? 'is-highlight' : ''}`}
            onClick={() => setShowSafeZone((v) => !v)}
            title={
              lang === 'en'
                ? 'Toggle TikTok / Reels 9:16 safe-zone guide (not rendered in export)'
                : 'Tampilkan garis batas aman TikTok / Reels 9:16 (tidak ikut ter-export)'
            }
          >
            Safe Zone
          </button>
        )}

        <div className="stage-hint">
          {isLayerEditable && selectedLayer
            ? t.hintLayer(selectedLayer.name, gizmoMode === 'crop')
            : t.hintDrop}
        </div>

        <div className="beat-controls-inline">
          <div className="beat-mode-group cam-mode-group" role="group" aria-label={t.cameraAria}>
            <button
              type="button"
              className={`beat-mode-btn ${cameraMode === 'line' ? 'is-active' : ''}`}
              onClick={() => onCameraModeChange('line')}
              disabled={isExporting}
              title={t.cameraLineTitle}
            >
              {t.cameraLine}
            </button>
            <button
              type="button"
              className={`beat-mode-btn ${cameraMode === 'word' ? 'is-active' : ''}`}
              onClick={() => onCameraModeChange('word')}
              disabled={isExporting}
              title={t.cameraWordTitle}
            >
              {t.cameraWord}
            </button>
          </div>

          <div className="beat-mode-group" role="group" aria-label={t.beatAria}>
            <button
              type="button"
              className={`beat-mode-btn ${beatMode === 'none' ? 'is-active' : ''}`}
              onClick={() => onBeatModeChange('none')}
              disabled={isExporting}
            >
              {t.beatNone}
            </button>
            <button
              type="button"
              className={`beat-mode-btn ${beatMode === 'audio' ? 'is-active' : ''}`}
              onClick={() => onBeatModeChange('audio')}
              disabled={isExporting}
              title={hasAudio ? t.beatAudioTitleReady : t.beatAudioTitleEmpty}
            >
              {t.beatAudio}
            </button>
            <button
              type="button"
              className={`beat-mode-btn ${beatMode === 'bpm' ? 'is-active' : ''}`}
              onClick={() => onBeatModeChange('bpm')}
              disabled={isExporting}
            >
              {t.beatBpm}
            </button>
          </div>

          <div className="beat-meter" aria-label={t.beatMeterAria}>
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

          {/* TikTok / Reels / Shorts 9:16 Safe-Zone Guide (preview-only, never exported) */}
          {showSafeZone && aspectRatio === '9:16' && !isExporting && (
            <div className="safezone-overlay" aria-hidden="true">
              <div className="safezone-top" />
              <div className="safezone-right-icons" />
              <div className="safezone-bottom" />
              <span className="safezone-badge">SAFE ZONE 9:16</span>
            </div>
          )}

          {/* CapCut-Style Direct Visual Transform & Crop Gizmo */}
          {selectedLayer && isLayerEditable && isLayerVisibleNow && !isExporting && (
            <CanvasTransformGizmo
              lang={lang}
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
              <strong>{t.dropTitle}</strong>
              <span>{t.dropSub}</span>
            </div>
          )}

          {isSyncMode && (
            <div className="sync-overlay" role="status">
              <span>{t.syncBanner}</span>
              <strong>{t.syncLineCount(Math.min(syncPointer + 1, totalLines), totalLines)}</strong>
            </div>
          )}

          {isExporting && (
            <div className="export-overlay" role="status">
              <span>{t.recordingTitle}</span>
              <small>{t.recordingSub}</small>
            </div>
          )}
        </div>
      </div>

      {/* CapCut-Style Direct Visual Toolbar for Selected Layer */}
      {selectedLayer && isLayerEditable && !isExporting && (
        <div className="canvas-quickbar" role="toolbar" aria-label={t.quickbarAria(selectedLayer.name)}>
          <div className="quickbar-group">
            <span className="quickbar-layer-tag">{selectedLayer.name}</span>

            {isMediaLayer && (
              <div className="beat-mode-group cam-mode-group" role="group" aria-label={t.gizmoModeAria}>
                <button
                  type="button"
                  className={`beat-mode-btn ${gizmoMode === 'transform' ? 'is-active' : ''}`}
                  onClick={() => setGizmoMode('transform')}
                >
                  {t.transform}
                </button>
                <button
                  type="button"
                  className={`beat-mode-btn ${gizmoMode === 'crop' ? 'is-active' : ''}`}
                  onClick={() => setGizmoMode('crop')}
                >
                  {t.crop}
                </button>
              </div>
            )}

            {!isLayerVisibleNow && (
              <button
                type="button"
                className="btn-tool-chip is-highlight"
                onClick={() => onSeek(selectedLayer.startTime ?? clipStart)}
              >
                {t.jumpToLayer(formatTime(selectedLayer.startTime ?? clipStart))}
              </button>
            )}
          </div>

          <div className="quickbar-group">
            {gizmoMode === 'crop' && isMediaLayer ? (
              <>
                {quickCropChips.map((c) => (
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
                  {t.reset}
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
                  aria-label={t.scaleDownAria}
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
                  aria-label={t.scaleUpAria}
                >
                  +
                </button>
                {isAnimatedMedia && (
                  <button
                    type="button"
                    className="btn-tool-chip"
                    title={t.speedTitle}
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
                  {t.reset}
                </button>
              </>
            )}

            <button
              type="button"
              className="btn-tool-chip"
              onClick={() => onSelectLayer(null)}
              title={t.doneTitle}
            >
              {t.done}
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Trim Reff (In / Out) Strip */}
      {trimOpen && (
        <div className="trim-strip" role="region" aria-label={t.trimRegionAria}>
          <div className="trim-strip-info">
            <span className="trim-strip-title">{t.trimTitle}</span>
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
              title={t.trimSetStartTitle}
            >
              {t.trimSetStart(formatTime(currentTime))}
            </button>
            <button
              type="button"
              className="btn-tool-chip is-highlight"
              onClick={onSetTrimEndHere}
              disabled={isExporting}
              title={t.trimSetEndTitle}
            >
              {t.trimSetEnd}
            </button>
            <button
              type="button"
              className="btn-tool-chip"
              onClick={() => onSetTrimLength(15)}
              disabled={isExporting}
              title={t.trim15Title}
            >
              15s
            </button>
            <button
              type="button"
              className="btn-tool-chip"
              onClick={() => onSetTrimLength(30)}
              disabled={isExporting}
              title={t.trim30Title}
            >
              30s
            </button>
            <button
              type="button"
              className="btn-tool-chip"
              onClick={onResetTrim}
              disabled={isExporting}
            >
              {t.reset}
            </button>
            <button
              type="button"
              className="btn-accent trim-done-btn"
              onClick={onToggleTrimOpen}
              disabled={isExporting}
            >
              {t.trimApply}
            </button>
          </div>
        </div>
      )}

      <div className="transport-bar">
        <div className="transport-waveform-slot">
          <div className="timeline-stack">
            <WaveformTimeline
              lang={lang}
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
              lang={lang}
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
            aria-label={isPlaying ? t.pauseAria : t.playAria}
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
            title={t.trimToggleTitle}
          >
            {trimOpen ? t.trimClose : t.trimOpen}
          </button>

          <button
            type="button"
            className="btn-ghost clip-badge-btn"
            onClick={onCycleClipMode}
            disabled={isExporting}
            title={
              clipMode === 'custom'
                ? t.clipCustomTitle(formatTime(clipStart), formatTime(clipEnd))
                : clipMode === 'lyrics'
                ? t.clipLyricsTitle
                : t.clipFullTitle(formatTime(duration))
            }
          >
            {clipModeLabel}
          </button>
        </div>
      </div>
    </main>
  );
};
