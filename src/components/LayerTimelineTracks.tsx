import React, { useRef, useState } from 'react';
import { isGifAsset } from '../engine/gifDecoder';
import { AppLang, STUDIO_COPY } from '../lib/i18n';
import { LayerItem } from '../types';
import { formatTime } from '../utils/lrc';

interface LayerTimelineTracksProps {
  lang?: AppLang;
  layers: LayerItem[];
  selectedLayerId: string | null;
  viewStart: number;
  viewEnd: number;
  duration: number;
  disabled: boolean;
  onSelectLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<LayerItem>) => void;
}

type TrackDrag = {
  layerId: string;
  edge: 'left' | 'right' | 'body';
  startClientX: number;
  initStart: number;
  initEnd: number;
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const LayerTimelineTracks: React.FC<LayerTimelineTracksProps> = ({
  lang = 'id',
  layers,
  selectedLayerId,
  viewStart,
  viewEnd,
  duration,
  disabled,
  onSelectLayer,
  onUpdateLayer,
}) => {
  const t = STUDIO_COPY[lang].layerTracks;
  const laneRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<TrackDrag | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const trackLayers = layers.filter(
    (l) => l.visible && (l.type === 'image' || l.type === 'video' || l.type === 'visualizer')
  );

  if (trackLayers.length === 0) return null;

  const span = Math.max(0.5, viewEnd - viewStart);

  const pxToDeltaSec = (dxPx: number): number => {
    const rect = laneRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return (dxPx / rect.width) * span;
  };

  const beginDrag = (
    e: React.PointerEvent<HTMLElement>,
    layer: LayerItem,
    edge: 'left' | 'right' | 'body'
  ) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelectLayer(layer.id);

    const initStart = layer.startTime ?? viewStart;
    const initEnd = layer.endTime ?? viewEnd;
    dragRef.current = {
      layerId: layer.id,
      edge,
      startClientX: e.clientX,
      initStart,
      initEnd,
    };
    setDraggingId(layer.id);
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || disabled) return;
    e.stopPropagation();

    const dt = pxToDeltaSec(e.clientX - drag.startClientX);
    const minLen = 0.35;

    if (drag.edge === 'left') {
      const nextStart = Number(clamp(drag.initStart + dt, 0, drag.initEnd - minLen).toFixed(2));
      onUpdateLayer(drag.layerId, { startTime: nextStart, endTime: Number(drag.initEnd.toFixed(2)) });
    } else if (drag.edge === 'right') {
      const nextEnd = Number(clamp(drag.initEnd + dt, drag.initStart + minLen, duration).toFixed(2));
      onUpdateLayer(drag.layerId, { startTime: Number(drag.initStart.toFixed(2)), endTime: nextEnd });
    } else {
      const len = Math.max(minLen, drag.initEnd - drag.initStart);
      const nextStart = Number(clamp(drag.initStart + dt, 0, Math.max(0, duration - len)).toFixed(2));
      const nextEnd = Number(Math.min(duration, nextStart + len).toFixed(2));
      onUpdateLayer(drag.layerId, { startTime: nextStart, endTime: nextEnd });
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current) {
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already released
      }
      dragRef.current = null;
      setDraggingId(null);
    }
  };

  return (
    <div className="layer-tracks-wrap" aria-label={t.wrapAria}>
      <div ref={laneRef} className="layer-tracks-list">
        {trackLayers.map((layer) => {
          const isSelected = layer.id === selectedLayerId;
          const isGif = layer.type === 'image' && isGifAsset(layer.assetName || layer.assetSrc);
          const tag = isGif ? 'GIF' : layer.type === 'video' ? 'VID' : layer.type === 'visualizer' ? 'EQ' : 'IMG';

          const effStart = layer.startTime ?? viewStart;
          const effEnd = layer.endTime ?? viewEnd;
          const leftPct = clamp(((effStart - viewStart) / span) * 100, 0, 96);
          const rightPct = clamp(((effEnd - viewStart) / span) * 100, leftPct + 4, 100);
          const widthPct = Math.max(4, rightPct - leftPct);
          const lenSec = Math.max(0.1, effEnd - effStart);

          return (
            <div key={layer.id} className="layer-track-lane">
              <div
                className={`layer-clip-bar type-${isGif ? 'gif' : layer.type} ${isSelected ? 'is-selected' : ''} ${draggingId === layer.id ? 'is-dragging' : ''}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                title={t.clipTitle(layer.name, formatTime(effStart), formatTime(effEnd))}
                onPointerDown={(e) => beginDrag(e, layer, 'body')}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <button
                  type="button"
                  className="clip-trim-edge edge-left"
                  aria-label={t.trimLeftAria(layer.name)}
                  onPointerDown={(e) => beginDrag(e, layer, 'left')}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                />

                <span className="clip-bar-label">
                  <span className="clip-bar-tag">{tag}</span>
                  <span className="clip-bar-name">{layer.name}</span>
                  <span className="clip-bar-dur">{lenSec.toFixed(1)}s</span>
                </span>

                <button
                  type="button"
                  className="clip-trim-edge edge-right"
                  aria-label={t.trimRightAria(layer.name)}
                  onPointerDown={(e) => beginDrag(e, layer, 'right')}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
