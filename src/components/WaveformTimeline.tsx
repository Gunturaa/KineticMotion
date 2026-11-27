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
  onSeek: (time: number) => void;
  onMoveLyricTime: (id: string, newTime: number) => void;
}

export const WaveformTimeline: React.FC<WaveformTimelineProps> = ({
  peaks,
  lyrics,
  currentTime,
  clipStart,
  clipEnd,
  duration,
  disabled,
  onSeek,
  onMoveLyricTime,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const span = Math.max(0.5, clipEnd - clipStart);
  const playPct = Math.max(0, Math.min(100, ((currentTime - clipStart) / span) * 100));

  const clientXToTime = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return clipStart;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((clipStart + ratio * span).toFixed(2));
  };

  // Slice waveform peaks corresponding to [clipStart, clipEnd] within total duration
  const displayBars = React.useMemo(() => {
    const barCount = 84;
    if (peaks.length === 0) {
      return Array.from({ length: barCount }, (_, i) => 0.14 + Math.abs(Math.sin(i * 0.45)) * 0.18);
    }
    const safeDur = Math.max(1, duration);
    const startFrac = Math.max(0, Math.min(1, clipStart / safeDur));
    const endFrac = Math.max(startFrac + 0.01, Math.min(1, clipEnd / safeDur));
    const out: number[] = [];
    for (let i = 0; i < barCount; i++) {
      const f = startFrac + (i / barCount) * (endFrac - startFrac);
      const idx = Math.min(peaks.length - 1, Math.floor(f * peaks.length));
      out.push(Math.max(0.08, peaks[idx] ?? 0.1));
    }
    return out;
  }, [clipEnd, clipStart, duration, peaks]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || draggingId) return;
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

  return (
    <div
      ref={trackRef}
      className="waveform-track"
      role="slider"
      aria-label="Waveform Timeline dan Marker Lirik"
      aria-valuemin={clipStart}
      aria-valuemax={clipEnd}
      aria-valuenow={Number(currentTime.toFixed(2))}
      tabIndex={0}
      onPointerDown={handleTrackPointerDown}
    >
      <div className="waveform-bars" aria-hidden="true">
        {displayBars.map((amp, idx) => {
          const barPct = (idx / displayBars.length) * 100;
          const passed = barPct <= playPct;
          return (
            <span
              key={idx}
              className={`wf-bar ${passed ? 'is-passed' : ''}`}
              style={{ height: `${Math.round(amp * 100)}%` }}
            />
          );
        })}
      </div>

      {/* Draggable lyric markers */}
      {lyrics.map((line, idx) => {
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
