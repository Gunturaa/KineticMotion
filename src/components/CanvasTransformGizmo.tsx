import React, { useRef, useState } from 'react';
import { AppLang, STUDIO_COPY } from '../lib/i18n';
import { AspectRatioId, ASPECT_DIMENSIONS, LayerItem } from '../types';

export type GizmoEditMode = 'transform' | 'crop';

interface CanvasTransformGizmoProps {
  lang?: AppLang;
  layer: LayerItem;
  aspectRatio: AspectRatioId;
  mediaAspect: number; // natural width / height of image/gif/video
  mode: GizmoEditMode;
  disabled: boolean;
  onUpdateLayer: (id: string, patch: Partial<LayerItem>) => void;
}

type DragKind =
  | { type: 'move'; startX: number; startY: number; initLayerX: number; initLayerY: number }
  | { type: 'crop-pan'; startX: number; startY: number; initCropX: number; initCropY: number }
  | {
      type: 'scale';
      centerX: number;
      centerY: number;
      startDist: number;
      initScale: number;
      initCropZoom: number;
    }
  | {
      type: 'rotate';
      centerX: number;
      centerY: number;
      startAngle: number;
      initRot: number;
    };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeLayerBoxNormalized(
  layer: LayerItem,
  aspectRatio: AspectRatioId,
  mediaAspect: number
): { wPct: number; hPct: number } {
  const dims = ASPECT_DIMENSIONS[aspectRatio];
  const minDim = Math.min(dims.width, dims.height);

  if (layer.type === 'image') {
    const baseSize = minDim * 0.46 * layer.scale;
    let drawW = baseSize;
    let drawH = baseSize;
    switch (layer.cropRatio) {
      case '1:1':
      case 'circle':
        drawW = baseSize;
        drawH = baseSize;
        break;
      case '4:5':
        drawW = baseSize * 0.88;
        drawH = drawW * (5 / 4);
        break;
      case '16:9':
        drawW = baseSize * 1.18;
        drawH = drawW * (9 / 16);
        break;
      case '9:16':
        drawH = baseSize * 1.18;
        drawW = drawH * (9 / 16);
        break;
      default: {
        const a = Math.max(0.2, mediaAspect || 1);
        if (a >= 1) {
          drawW = baseSize;
          drawH = baseSize / a;
        } else {
          drawH = baseSize;
          drawW = baseSize * a;
        }
      }
    }
    return {
      wPct: clamp((drawW / dims.width) * 100, 10, 96),
      hPct: clamp((drawH / dims.height) * 100, 10, 96),
    };
  }

  if (layer.type === 'video') {
    let fw = dims.width * layer.scale;
    let fh = dims.height * layer.scale;
    if (layer.cropRatio === '1:1' || layer.cropRatio === 'circle') {
      fw = minDim * 0.72 * layer.scale;
      fh = fw;
    } else if (layer.cropRatio === '4:5') {
      fw = minDim * 0.68 * layer.scale;
      fh = fw * (5 / 4);
    } else if (layer.cropRatio === '16:9') {
      fw = dims.width * 0.88 * layer.scale;
      fh = fw * (9 / 16);
    } else if (layer.cropRatio === '9:16') {
      fh = dims.height * 0.82 * layer.scale;
      fw = fh * (9 / 16);
    }
    return {
      wPct: clamp((fw / dims.width) * 100, 14, 96),
      hPct: clamp((fh / dims.height) * 100, 14, 96),
    };
  }

  if (layer.type === 'visualizer') {
    return {
      wPct: clamp(82 * layer.scale, 20, 96),
      hPct: clamp(28 * layer.scale, 14, 80),
    };
  }

  // Lyrics bounding box
  return {
    wPct: clamp(78 * layer.scale, 24, 94),
    hPct: clamp(32 * layer.scale, 16, 84),
  };
}

export const CanvasTransformGizmo: React.FC<CanvasTransformGizmoProps> = ({
  lang = 'id',
  layer,
  aspectRatio,
  mediaAspect,
  mode,
  disabled,
  onUpdateLayer,
}) => {
  const t = STUDIO_COPY[lang].gizmo;
  const overlayRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragKind | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchInitRef = useRef<{ dist: number; angle: number; scale: number; cropZoom: number; rot: number } | null>(
    null
  );
  const [liveHud, setLiveHud] = useState<string | null>(null);

  if (disabled || layer.type === 'background' || layer.type === 'hud' || !layer.visible) {
    return null;
  }

  const isCropMode = mode === 'crop' && (layer.type === 'image' || layer.type === 'video');
  const isCircle = layer.cropRatio === 'circle';
  const { wPct, hPct } = computeLayerBoxNormalized(layer, aspectRatio, mediaAspect);
  const leftPct = (0.5 + layer.x) * 100;
  const topPct = (0.5 + layer.y) * 100;

  const getBoxCenter = () => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return { cx: 0, cy: 0 };
    return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 };
  };

  const handleBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-zoom & rotate (CapCut mobile feel)
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      pinchInitRef.current = {
        dist: Math.max(10, dist),
        angle,
        scale: layer.scale,
        cropZoom: layer.cropZoom ?? 1,
        rot: layer.rotation,
      };
      dragRef.current = null;
      return;
    }

    if (isCropMode) {
      dragRef.current = {
        type: 'crop-pan',
        startX: e.clientX,
        startY: e.clientY,
        initCropX: layer.cropX ?? 0,
        initCropY: layer.cropY ?? 0,
      };
    } else {
      dragRef.current = {
        type: 'move',
        startX: e.clientX,
        startY: e.clientY,
        initLayerX: layer.x,
        initLayerY: layer.y,
      };
    }
  };

  const handleBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch gesture
    if (activePointersRef.current.size === 2 && pinchInitRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      const ratio = dist / pinchInitRef.current.dist;

      if (isCropMode) {
        const nextCropZoom = Number(clamp(pinchInitRef.current.cropZoom * ratio, 1, 3.2).toFixed(2));
        onUpdateLayer(layer.id, { cropZoom: nextCropZoom });
        setLiveHud(t.cropZoomHud(Math.round(nextCropZoom * 100)));
      } else {
        const nextScale = Number(clamp(pinchInitRef.current.scale * ratio, 0.25, 2.5).toFixed(2));
        const deltaDeg = ((angle - pinchInitRef.current.angle) * 180) / Math.PI;
        let nextRot = Math.round(pinchInitRef.current.rot + deltaDeg);
        if (Math.abs(nextRot) < 4) nextRot = 0; // gentle snap to 0°
        nextRot = clamp(nextRot, -180, 180);
        onUpdateLayer(layer.id, { scale: nextScale, rotation: nextRot });
        setLiveHud(`${Math.round(nextScale * 100)}% · ${nextRot}°`);
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();

    if (drag.type === 'move') {
      const parentRect = overlayRef.current?.getBoundingClientRect();
      if (!parentRect || parentRect.width <= 0) return;
      const dx = (e.clientX - drag.startX) / parentRect.width;
      const dy = (e.clientY - drag.startY) / parentRect.height;
      let nextX = clamp(drag.initLayerX + dx, -0.6, 0.6);
      let nextY = clamp(drag.initLayerY + dy, -0.6, 0.6);
      // Gentle magnetic center snap like CapCut
      if (Math.abs(nextX) < 0.015) nextX = 0;
      if (Math.abs(nextY) < 0.015) nextY = 0;
      onUpdateLayer(layer.id, {
        x: Number(nextX.toFixed(3)),
        y: Number(nextY.toFixed(3)),
      });
      setLiveHud(`X ${Math.round(nextX * 100)}% · Y ${Math.round(nextY * 100)}%`);
    } else if (drag.type === 'crop-pan') {
      const boxRect = boxRef.current?.getBoundingClientRect();
      if (!boxRect || boxRect.width <= 0) return;
      // Drag right moves image right -> negative cropX offset
      const dx = (e.clientX - drag.startX) / (boxRect.width * 0.5);
      const dy = (e.clientY - drag.startY) / (boxRect.height * 0.5);
      const nextCropX = Number(clamp(drag.initCropX - dx, -1, 1).toFixed(2));
      const nextCropY = Number(clamp(drag.initCropY - dy, -1, 1).toFixed(2));
      onUpdateLayer(layer.id, { cropX: nextCropX, cropY: nextCropY });
      setLiveHud(`Crop X ${Math.round(nextCropX * 100)}% · Y ${Math.round(nextCropY * 100)}%`);
    }
  };

  const handleBoxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchInitRef.current = null;
    }
    if (dragRef.current?.type === 'move' || dragRef.current?.type === 'crop-pan') {
      dragRef.current = null;
      setLiveHud(null);
    }
  };

  const handleCornerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const { cx, cy } = getBoxCenter();
    const startDist = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
    dragRef.current = {
      type: 'scale',
      centerX: cx,
      centerY: cy,
      startDist,
      initScale: layer.scale,
      initCropZoom: layer.cropZoom ?? 1,
    };
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.type !== 'scale' || disabled) return;
    e.stopPropagation();
    const curDist = Math.max(8, Math.hypot(e.clientX - drag.centerX, e.clientY - drag.centerY));
    const ratio = curDist / drag.startDist;

    if (isCropMode) {
      const nextZoom = Number(clamp(drag.initCropZoom * ratio, 1, 3.2).toFixed(2));
      onUpdateLayer(layer.id, { cropZoom: nextZoom });
      setLiveHud(t.cropZoomHud(Math.round(nextZoom * 100)));
    } else {
      const nextScale = Number(clamp(drag.initScale * ratio, 0.25, 2.5).toFixed(2));
      onUpdateLayer(layer.id, { scale: nextScale });
      setLiveHud(t.scaleHud(Math.round(nextScale * 100)));
    }
  };

  const handleCornerPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.type === 'scale') {
      e.stopPropagation();
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragRef.current = null;
      setLiveHud(null);
    }
  };

  const handleRotatePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const { cx, cy } = getBoxCenter();
    const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
    dragRef.current = {
      type: 'rotate',
      centerX: cx,
      centerY: cy,
      startAngle,
      initRot: layer.rotation,
    };
  };

  const handleRotatePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.type !== 'rotate' || disabled) return;
    e.stopPropagation();
    const curAngle = Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX);
    const deltaDeg = ((curAngle - drag.startAngle) * 180) / Math.PI;
    let nextRot = Math.round(drag.initRot + deltaDeg);
    // Magnetic snap to 0°, ±45°, ±90°
    for (const snap of [-90, -45, 0, 45, 90]) {
      if (Math.abs(nextRot - snap) <= 3) {
        nextRot = snap;
        break;
      }
    }
    nextRot = clamp(nextRot, -180, 180);
    onUpdateLayer(layer.id, { rotation: nextRot });
    setLiveHud(t.rotateHud(nextRot));
  };

  const handleRotatePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.type === 'rotate') {
      e.stopPropagation();
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragRef.current = null;
      setLiveHud(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.08 : -0.08;
    if (isCropMode) {
      const nextZoom = Number(clamp((layer.cropZoom ?? 1) + step, 1, 3.2).toFixed(2));
      onUpdateLayer(layer.id, { cropZoom: nextZoom });
    } else {
      const nextScale = Number(clamp(layer.scale + step, 0.25, 2.5).toFixed(2));
      onUpdateLayer(layer.id, { scale: nextScale });
    }
  };

  const showCenterGuides =
    dragRef.current?.type === 'move' && (Math.abs(layer.x) < 0.001 || Math.abs(layer.y) < 0.001);

  return (
    <div ref={overlayRef} className="gizmo-overlay" aria-label={t.overlayAria(layer.name)}>
      {/* Magnetic center alignment guides (CapCut style) */}
      {showCenterGuides && Math.abs(layer.x) < 0.001 && <div className="gizmo-guide-v" aria-hidden="true" />}
      {showCenterGuides && Math.abs(layer.y) < 0.001 && <div className="gizmo-guide-h" aria-hidden="true" />}

      <div
        ref={boxRef}
        className={`gizmo-box ${isCropMode ? 'is-crop' : ''} ${isCircle ? 'is-circle' : ''}`}
        style={{
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${wPct}%`,
          height: `${hPct}%`,
          transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
        }}
        onPointerDown={handleBoxPointerDown}
        onPointerMove={handleBoxPointerMove}
        onPointerUp={handleBoxPointerUp}
        onPointerCancel={handleBoxPointerUp}
        onWheel={handleWheel}
      >
        {/* Subtle Rule-of-Thirds grid when in Crop mode */}
        {isCropMode && (
          <div className="gizmo-crop-grid" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
        )}

        {/* 4 Corner Zoom / Resize Handles */}
        {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
          <button
            key={corner}
            type="button"
            className={`gizmo-corner corner-${corner}`}
            aria-label={isCropMode ? t.cornerCropAria : t.cornerScaleAria}
            title={isCropMode ? t.cornerCropTitle : t.cornerScaleTitle}
            onPointerDown={handleCornerPointerDown}
            onPointerMove={handleCornerPointerMove}
            onPointerUp={handleCornerPointerUp}
          />
        ))}

        {/* Top Rotate Handle (Transform mode) */}
        {!isCropMode && (
          <button
            type="button"
            className="gizmo-rotate-handle"
            aria-label={t.rotateAria}
            title={t.rotateTitle}
            onPointerDown={handleRotatePointerDown}
            onPointerMove={handleRotatePointerMove}
            onPointerUp={handleRotatePointerUp}
          >
            ↻
          </button>
        )}

        {/* Live measurement pill while dragging */}
        {liveHud && <span className="gizmo-live-pill">{liveHud}</span>}
      </div>
    </div>
  );
};
