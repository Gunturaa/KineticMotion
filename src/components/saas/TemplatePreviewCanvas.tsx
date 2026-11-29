import React, { useEffect, useMemo, useRef } from 'react';
import { renderFrame } from '../../engine/renderer';
import {
  AudioMetrics,
  CameraFollowMode,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_POST_FX,
  LyricLine,
  MotionTemplate,
  ProjectSettings,
} from '../../types';
import { cloneTemplateLayers } from '../../templates';

export type SaasRoute =
  | '/'
  | '/templates'
  | '/docs'
  | '/dashboard'
  | '/admin'
  | '/editor'
  | '/privacy'
  | '/terms';

const PREVIEW_LYRICS: LyricLine[] = [
  { id: 'p-1', time: 0.0, text: 'if *love* was a promise' },
  { id: 'p-2', time: 2.2, text: 'would you *break* it tonight' },
  { id: 'p-3', time: 4.5, text: 'under the *neon* city lights' },
  { id: 'p-4', time: 6.8, text: 'we keep *running* in time' },
];

const PREVIEW_DURATION = 9.2;

function buildSyntheticMetrics(time: number, bpm: number): AudioMetrics {
  const beatsPerSec = Math.max(60, bpm) / 60;
  const totalBeats = time * beatsPerSec;
  const beatCount = Math.floor(totalBeats);
  const beatPhase = totalBeats - beatCount;
  const beatHit = Math.pow(Math.max(0, 1 - beatPhase * 1.5), 2.5);
  const spectrum = Array.from({ length: 32 }, (_, i) =>
    Math.max(0.08, Math.min(1, (0.25 + beatHit * 0.65) * (0.6 + 0.4 * Math.sin(time * 5 + i * 0.6))))
  );
  const waveform = Array.from({ length: 64 }, (_, i) =>
    Math.sin((i / 64) * Math.PI * 4 + time * 7) * (0.2 + beatHit * 0.5)
  );
  return {
    bass: beatHit * 0.72,
    mid: beatHit * 0.48,
    energy: 0.35 + beatHit * 0.55,
    beatHit,
    beatPhase,
    beatCount,
    beatSigned: beatCount % 2 === 0 ? 1 : -1,
    spectrum,
    waveform,
  };
}

interface TemplatePreviewCanvasProps {
  template: MotionTemplate;
  animate: boolean;
  cameraMode?: CameraFollowMode;
  className?: string;
}

export const TemplatePreviewCanvas: React.FC<TemplatePreviewCanvasProps> = ({
  template,
  animate,
  cameraMode = 'line',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const videoCacheRef = useRef<Map<string, HTMLVideoElement>>(new Map());

  const previewDims = useMemo(() => {
    if (template.aspectRatio === '16:9') return { width: 480, height: 270 };
    if (template.aspectRatio === '1:1') return { width: 360, height: 360 };
    return { width: 360, height: 640 };
  }, [template.aspectRatio]);

  const previewSettings = useMemo<ProjectSettings>(
    () => ({
      title: 'NIGHT SHIFT',
      artist: 'KINETIC LAB',
      templateId: template.id,
      preset: template.preset,
      aspectRatio: template.aspectRatio,
      font: template.font,
      palette: template.palette,
      beatMode: 'bpm',
      cameraMode,
      typingMode: 'flow',
      bpm: template.bpm,
      fontSizeScale: template.fontSizeScale,
      motionIntensity: template.motionIntensity,
      audioReactivity: template.audioReactivity,
      beatZoomStrength: template.beatZoomStrength,
      motionBlur: false,
      longShadow: template.longShadow,
      fx: {
        ...DEFAULT_POST_FX,
        grain: 0,
        rgbSplit: 0,
        bloom: 0,
        scanlines: 0,
        vignette: 0.18,
      },
      exportConfig: { ...DEFAULT_EXPORT_CONFIG },
    }),
    [cameraMode, template]
  );

  const previewLayers = useMemo(
    () => cloneTemplateLayers(template.layers).filter((l) => l.type !== 'hud'),
    [template]
  );

  useEffect(() => {
    for (const layer of previewLayers) {
      if (layer.type === 'image' && layer.assetSrc && !imageCacheRef.current.has(layer.assetSrc)) {
        const img = new Image();
        img.src = layer.assetSrc;
        imageCacheRef.current.set(layer.assetSrc, img);
      }
    }
  }, [previewLayers]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawAt = (t: number) => {
      renderFrame({
        ctx,
        width: previewDims.width,
        height: previewDims.height,
        time: t,
        duration: PREVIEW_DURATION,
        lyrics: PREVIEW_LYRICS,
        layers: previewLayers,
        settings: previewSettings,
        metrics: buildSyntheticMetrics(t, template.bpm),
        imageCache: imageCacheRef.current,
        videoCache: videoCacheRef.current,
        isExporting: true,
      });
    };

    if (!animate) {
      // Render a crisp representative frame once (0% idle CPU for gallery grids)
      drawAt(1.35);
      const timer = window.setTimeout(() => drawAt(1.35), 260);
      return () => window.clearTimeout(timer);
    }

    let rafId = 0;
    let startMs: number | null = null;

    const loop = (now: number) => {
      if (startMs === null) startMs = now;
      const elapsed = ((now - startMs) / 1000) % PREVIEW_DURATION;
      drawAt(elapsed);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [animate, previewDims.height, previewDims.width, previewLayers, previewSettings, template.bpm]);

  return (
    <canvas
      ref={canvasRef}
      width={previewDims.width}
      height={previewDims.height}
      className={`tpl-preview-canvas ${className}`}
    />
  );
};
