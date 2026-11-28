import React, { useRef, useState } from 'react';
import { LyricLine } from '../types';
import { formatTime } from '../utils/lrc';

interface WaveformTimelineProps {
  peaks: number[];
  lyrics: LyricLine[];
  currentTime: number;
  clipStart: number;
  clipEnd: number;
  duration: number;
  disabled: boolean;
  isTrimMode?: boolean;
  trimStart?: number;
  trimEnd?: number;
  onSeek: (time: number) => void;
  onMoveLyricTime: (id: string, newTime: number) => void;
  onChangeTrimRange?: (start: number, end: number) => void;
}

export const WaveformTimeline: React.FC<WaveformTimelineProps> = ({
  peaks,
  lyrics,
  currentTime,
  clipStart,
  clipEnd,
  duration,
  disabled,
  isTrimMode = false,
  trimStart = 0,
  trimEnd = duration,
  onSeek,
  onMoveLyricTime,
  onChangeTrimRange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(null);

  const viewStart = isTrimMode ? 0 : clipStart;
  const viewEnd = isTrimMode ? Math.max(1, duration) : clipEnd;
  const span = Math.max(0.5, viewEnd - viewStart);
  const playPct = Math.max(0, Math.min(100, ((currentTime - viewStart) / span) * 100));

  const safeTrimStart = Math.max(0, Math.min(trimStart, Math.max(0, duration - 0.5)));
  const safeTrimEnd = Math.max(safeTrimStart + 0.5, Math.min(trimEnd, Math.max(1, duration)));
  const trimStartPct = Math.max(0, Math.min(100, (safeTrimStart / span) * 100));
  const trimEndPct = Math.max(trimStartPct, Math.min(100, (safeTrimEnd / span) * 100));

  const clientXToTime = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return viewStart;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((viewStart + ratio * span).toFixed(2));
  };

  // Slice waveform peaks corresponding to [viewStart, viewEnd] within total duration
  const displayBars = React.useMemo(() => {
    const barCount = 84;
    if (peaks.length === 0) {
      return Array.from({ length: barCount }, (_, i) => 0.14 + Math.abs(Math.sin(i * 0.45)) * 0.18);
    }
    const safeDur = Math.max(1, duration);
    const startFrac = Math.max(0, Math.min(1, viewStart / safeDur));
    const endFrac = Math.max(startFrac + 0.01, Math.min(1, viewEnd / safeDur));
    const out: number[] = [];
    for (let i = 0; i < barCount; i++) {
      const f = startFrac + (i / barCount) * (endFrac - startFrac);
      const idx = Math.min(peaks.length - 1, Math.floor(f * peaks.length));
      out.push(Math.max(0.08, peaks[idx] ?? 0.1));
    }
    return out;
  }, [duration, peaks, viewEnd, viewStart]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || draggingId || draggingHandle) return;
    onSeek(clientXToTime(e.clientX));
  };

  const handleMarkerPointerDown = (e: React.PointerEvent<HTMLButtonElement>, lineId: string) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingId(lineId);
  };

  const handleMarkerPointerMove = (e: React.PointerEvent<HTMLButtonElement>, lineId: string) => {
    if (draggingId !== lineId || disabled) return;
    e.stopPropagation();
    const t = clientXToTime(e.clientX);
    onMoveLyricTime(lineId, t);
  };

  const handleMarkerPointerUp = (e: React.PointerEvent<HTMLButtonElement>, lineId: string) => {
    if (draggingId === lineId) {
      e.stopPropagation();
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDraggingId(null);
    }
  };

  const handleTrimPointerDown = (e: React.PointerEvent<HTMLButtonElement>, which: 'start' | 'end') => {
    if (disabled || !onChangeTrimRange) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingHandle(which);
  };

  const handleTrimPointerMove = (e: React.PointerEvent<HTMLButtonElement>, which: 'start' | 'end') => {
    if (draggingHandle !== which || disabled || !onChangeTrimRange) return;
    e.stopPropagation();
    const t = clientXToTime(e.clientX);
    const minLen = 0.5;
    if (which === 'start') {
      const nextStart = Math.max(0, Math.min(t, safeTrimEnd - minLen));
      onChangeTrimRange(Number(nextStart.toFixed(2)), safeTrimEnd);
    } else {
      const nextEnd = Math.min(duration, Math.max(t, safeTrimStart + minLen));
      onChangeTrimRange(safeTrimStart, Number(nextEnd.toFixed(2)));
    }
  };

  const handleTrimPointerUp = (e: React.PointerEvent<HTMLButtonElement>, which: 'start' | 'end') => {
    if (draggingHandle === which) {
      e.stopPropagation();
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDraggingHandle(null);
    }
  };

  return (
    <div
      ref={trackRef}
      className={`waveform-track ${isTrimMode ? 'is-trim-mode' : ''}`}
      role="slider"
      aria-label={isTrimMode ? 'Pilih rentang Reff pada Waveform' : 'Waveform Timeline dan Marker Lirik'}
      aria-valuemin={viewStart}
      aria-valuemax={viewEnd}
      aria-valuenow={Number(currentTime.toFixed(2))}
      tabIndex={0}
      onPointerDown={handleTrackPointerDown}
    >
      <div className="waveform-bars" aria-hidden="true">
        {displayBars.map((amp, idx) => {
          const barPct = (idx / displayBars.length) * 100;
          const inRange = !isTrimMode || (barPct >= trimStartPct && barPct <= trimEndPct);
          const passed = barPct <= playPct && inRange;
          return (
            <span
              key={idx}
              className={`wf-bar ${passed ? 'is-passed' : ''} ${isTrimMode && !inRange ? 'is-outside' : ''}`}
              style={{ height: `${Math.round(amp * 100)}%` }}
            />
          );
        })}
      </div>

      {/* Trim range overlays & draggable In/Out handles */}
      {isTrimMode && (
        <>
          <div
            className="trim-mask trim-mask-left"
            style={{ width: `${trimStartPct}%` }}
            aria-hidden="true"
          />
          <div
            className="trim-mask trim-mask-right"
            style={{ left: `${trimEndPct}%`, width: `${Math.max(0, 100 - trimEndPct)}%` }}
            aria-hidden="true"
          />
          <div
            className="trim-window"
            style={{
              left: `${trimStartPct}%`,
              width: `${Math.max(0.5, trimEndPct - trimStartPct)}%`,
            }}
            aria-hidden="true"
          />
          <button
            type="button"
            className={`trim-handle trim-handle-start ${draggingHandle === 'start' ? 'is-dragging' : ''}`}
            style={{ left: `${trimStartPct}%` }}
            title={`Mulai Reff: ${formatTime(safeTrimStart)} (geser untuk ubah)`}
            aria-label={`Geser titik mulai klip (${formatTime(safeTrimStart)})`}
            onPointerDown={(e) => handleTrimPointerDown(e, 'start')}
            onPointerMove={(e) => handleTrimPointerMove(e, 'start')}
            onPointerUp={(e) => handleTrimPointerUp(e, 'start')}
          >
            <span className="trim-handle-grip">IN</span>
          </button>
          <button
            type="button"
            className={`trim-handle trim-handle-end ${draggingHandle === 'end' ? 'is-dragging' : ''}`}
            style={{ left: `${trimEndPct}%` }}
            title={`Selesai Reff: ${formatTime(safeTrimEnd)} (geser untuk ubah)`}
            aria-label={`Geser titik selesai klip (${formatTime(safeTrimEnd)})`}
            onPointerDown={(e) => handleTrimPointerDown(e, 'end')}
            onPointerMove={(e) => handleTrimPointerMove(e, 'end')}
            onPointerUp={(e) => handleTrimPointerUp(e, 'end')}
          >
            <span className="trim-handle-grip">OUT</span>
          </button>
        </>
      )}

      {/* Draggable lyric markers (shown in normal zoomed clip view) */}
      {!isTrimMode &&
        lyrics.map((line, idx) => {
          if (line.time < clipStart - 0.1 || line.time > clipEnd + 0.1) return null;
          const pct = Math.max(0, Math.min(100, ((line.time - clipStart) / span) * 100));
          const isDragging = draggingId === line.id;
          return (
            <button
              key={line.id}
              type="button"
              className={`lyric-marker ${isDragging ? 'is-dragging' : ''}`}
              style={{ left: `${pct}%` }}
              title={`#${idx + 1} [${formatTime(line.time)}] ${line.text} (geser untuk ubah waktu)`}
              aria-label={`Marker lirik ${idx + 1}: ${line.text}`}
              onPointerDown={(e) => handleMarkerPointerDown(e, line.id)}
              onPointerMove={(e) => handleMarkerPointerMove(e, line.id)}
              onPointerUp={(e) => handleMarkerPointerUp(e, line.id)}
            >
              <span className="marker-head">{idx + 1}</span>
            </button>
          );
        })}

      {/* Playhead */}
      <div className="waveform-playhead" style={{ left: `${playPct}%` }} aria-hidden="true" />
    </div>
  );
};
