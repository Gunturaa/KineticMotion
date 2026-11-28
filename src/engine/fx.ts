import { AudioMetrics, LayerItem, PALETTES, PostFxSettings, ProjectSettings } from '../types';

export interface EmphasisWord {
  text: string;
  emphasized: boolean;
}

export function parseEmphasisWords(rawText: string): EmphasisWord[] {
  const result: EmphasisWord[] = [];
  let inStar = false;
  const parts = rawText.split(/(\*)/);

  for (const part of parts) {
    if (part === '*') {
      inStar = !inStar;
      continue;
    }
    const words = part.split(/\s+/).filter(Boolean);
    for (const w of words) {
      result.push({ text: w, emphasized: inStar });
    }
  }

  return result.length > 0 ? result : [{ text: rawText.replace(/\*/g, ''), emphasized: false }];
}

export function stripEmphasisMarkers(rawText: string): string {
  return rawText.replace(/\*/g, '');
}

// Pre-generated noise canvas for 60fps Film Grain with zero per-frame allocation
let grainCanvas: HTMLCanvasElement | null = null;
let grainPattern: CanvasPattern | null = null;

function ensureGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas');
    grainCanvas.width = 128;
    grainCanvas.height = 128;
    const gCtx = grainCanvas.getContext('2d');
    if (gCtx) {
      const img = gCtx.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() > 0.5 ? 255 : 0;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = Math.floor(Math.random() * 58);
      }
      gCtx.putImageData(img, 0, 0);
    }
  }
  if (!grainPattern && grainCanvas) {
    grainPattern = ctx.createPattern(grainCanvas, 'repeat');
  }
  return grainPattern;
}

// Reusable offscreen buffer for RGB Chromatic Split & Bloom
let fxCanvas: HTMLCanvasElement | null = null;
let fxCtx: CanvasRenderingContext2D | null = null;

function ensureFxBuffer(w: number, h: number): CanvasRenderingContext2D | null {
  if (!fxCanvas) {
    fxCanvas = document.createElement('canvas');
    fxCtx = fxCanvas.getContext('2d');
  }
  if (fxCanvas.width !== w || fxCanvas.height !== h) {
    fxCanvas.width = w;
    fxCanvas.height = h;
  }
  return fxCtx;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function drawVideoLayer(
  ctx: CanvasRenderingContext2D,
  layer: LayerItem,
  videoCache: Map<string, HTMLVideoElement>,
  width: number,
  height: number,
  settings: ProjectSettings,
  metrics: AudioMetrics,
  lineElapsed: number,
  lineDuration: number,
  isSelected: boolean,
  isExporting: boolean
): void {
  const video = layer.assetSrc ? videoCache.get(layer.assetSrc) : undefined;
  if (video) {
    const targetRate = clamp(layer.playbackSpeed ?? 1, 0.25, 2.5);
    if (Math.abs(video.playbackRate - targetRate) > 0.02) {
      video.playbackRate = targetRate;
    }
  }
  const palette = PALETTES[settings.palette];
  const zoomMode = layer.zoomMode ?? 'beat-pump';
  const zoomStr = settings.beatZoomStrength;
  const lineProg = clamp(lineElapsed / Math.max(0.4, lineDuration), 0, 1);

  let modeZoom = 1.0;
  if (zoomMode === 'beat-pump') {
    modeZoom = 1.0 + metrics.beatHit * 0.16 * zoomStr + (layer.beatReact ? metrics.bass * 0.08 * settings.audioReactivity : 0);
  } else if (zoomMode === 'zoom-in') {
    modeZoom = lerp(1.0, 1.24, lineProg) + (layer.beatReact ? metrics.beatHit * 0.1 * zoomStr : 0);
  } else if (zoomMode === 'zoom-out') {
    modeZoom = lerp(1.28, 1.0, lineProg) + (layer.beatReact ? metrics.beatHit * 0.1 * zoomStr : 0);
  }

  const cropRatio = layer.cropRatio ?? 'original';
  const isCircle = cropRatio === 'circle';
  const isCustomFrame = cropRatio !== 'original';
  const cropZoom = clamp(layer.cropZoom ?? 1, 1, 3.5);
  const cropX = clamp(layer.cropX ?? 0, -1, 1);
  const cropY = clamp(layer.cropY ?? 0, -1, 1);

  // Frame size: full canvas when 'original', or cleanly framed aspect box when cropped
  const minDim = Math.min(width, height);
  let frameW = width;
  let frameH = height;
  if (cropRatio === '1:1' || cropRatio === 'circle') {
    frameW = minDim * 0.72;
    frameH = minDim * 0.72;
  } else if (cropRatio === '4:5') {
    frameW = minDim * 0.68;
    frameH = frameW * (5 / 4);
  } else if (cropRatio === '16:9') {
    frameW = width * 0.88;
    frameH = frameW * (9 / 16);
  } else if (cropRatio === '9:16') {
    frameH = height * 0.82;
    frameW = frameH * (9 / 16);
  }

  ctx.save();
  ctx.globalAlpha = clamp(layer.opacity, 0, 1);
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(layer.scale * modeZoom, layer.scale * modeZoom);

  // Clip to frame when cropped or inner-zoomed
  ctx.save();
  ctx.beginPath();
  if (isCircle) {
    ctx.arc(0, 0, Math.min(frameW, frameH) / 2, 0, Math.PI * 2);
  } else {
    ctx.rect(-frameW / 2, -frameH / 2, frameW, frameH);
  }
  ctx.clip();

  const blurPx = layer.videoBlur ?? 0;
  if (blurPx > 0) {
    ctx.filter = `blur(${blurPx}px)`;
  }

  if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    const coverScale = Math.max(frameW / video.videoWidth, frameH / video.videoHeight) * cropZoom;
    const dw = video.videoWidth * coverScale;
    const dh = video.videoHeight * coverScale;
    const maxPanX = Math.max(0, (dw - frameW) / 2);
    const maxPanY = Math.max(0, (dh - frameH) / 2);
    const ox = cropX * maxPanX;
    const oy = cropY * maxPanY;
    ctx.drawImage(video, -dw / 2 - ox, -dh / 2 - oy, dw, dh);
  } else {
    ctx.fillStyle = '#141418';
    ctx.fillRect(-frameW / 2, -frameH / 2, frameW, frameH);
  }

  ctx.filter = 'none';

  // Dark dim overlay so lyrics remain WCAG legible over bright footage
  const dim = clamp(layer.videoDim ?? 0.35, 0, 0.9);
  if (dim > 0) {
    ctx.fillStyle = `rgba(0, 0, 0, ${dim.toFixed(2)})`;
    ctx.fillRect(-frameW, -frameH, frameW * 2, frameH * 2);
  }
  ctx.restore();

  if (isCustomFrame) {
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    if (isCircle) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(frameW, frameH) / 2, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(-frameW / 2, -frameH / 2, frameW, frameH);
    }
  }

  if (isSelected && !isExporting) {
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    if (isCircle) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(frameW, frameH) / 2 + 10, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(-frameW * 0.48, -frameH * 0.48, frameW * 0.96, frameH * 0.96);
    }
    ctx.setLineDash([]);
  }

  ctx.restore();
}

export function drawVisualizerLayer(
  ctx: CanvasRenderingContext2D,
  layer: LayerItem,
  width: number,
  height: number,
  settings: ProjectSettings,
  metrics: AudioMetrics,
  isSelected: boolean,
  isExporting: boolean
): void {
  const palette = PALETTES[settings.palette];
  const style = layer.visualizerStyle ?? 'bars';
  const react = Math.max(0.4, settings.audioReactivity);

  ctx.save();
  ctx.globalAlpha = clamp(layer.opacity, 0, 1);
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(layer.scale, layer.scale);

  if (style === 'bars') {
    const bins = metrics.spectrum;
    const count = bins.length;
    const totalW = width * 0.78;
    const barW = Math.max(6, (totalW / count) * 0.58);
    const step = totalW / count;
    const maxH = Math.min(width, height) * 0.24 * react;

    for (let i = 0; i < count; i++) {
      // Symmetrical spectrum feel from center out
      const symIdx = Math.abs(i - count / 2) * 1.4;
      const val = bins[Math.min(count - 1, Math.floor(symIdx))] ?? 0.1;
      const h = Math.max(8, val * maxH);
      const x = -totalW / 2 + i * step + (step - barW) / 2;

      ctx.fillStyle = i % 3 === 0 ? palette.accent : '#FAFAFA';
      ctx.fillRect(x, -h / 2, barW, h);
    }
  } else if (style === 'wave') {
    const pts = metrics.waveform;
    const totalW = width * 0.84;
    const amp = Math.min(width, height) * 0.16 * react;

    ctx.lineWidth = 5;
    ctx.strokeStyle = palette.accent;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = -totalW / 2 + (i / Math.max(1, pts.length - 1)) * totalW;
      const y = pts[i] * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = -totalW / 2 + (i / Math.max(1, pts.length - 1)) * totalW;
      const y = pts[i] * amp * 0.55;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else {
    // Circular Ring
    const bins = metrics.spectrum;
    const baseR = Math.min(width, height) * 0.22 * (1 + metrics.beatHit * 0.12 * settings.beatZoomStrength);
    const maxSpike = Math.min(width, height) * 0.12 * react;
    const count = bins.length * 2;

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, baseR, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
      const val = bins[i % bins.length] ?? 0.1;
      const r1 = baseR;
      const r2 = baseR + Math.max(6, val * maxSpike);
      ctx.strokeStyle = i % 4 === 0 ? palette.accent : '#FAFAFA';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
      ctx.lineTo(Math.cos(angle) * r2, Math.sin(angle) * r2);
      ctx.stroke();
    }
  }

  if (isSelected && !isExporting) {
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.strokeRect(-width * 0.42, -height * 0.16, width * 0.84, height * 0.32);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

export function applyPostProcessingFx(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: PostFxSettings,
  metrics: AudioMetrics,
  time: number
): void {
  const needsBuffer = fx.rgbSplit > 0.02 || fx.bloom > 0.02;

  if (needsBuffer) {
    const bufCtx = ensureFxBuffer(width, height);
    if (bufCtx && fxCanvas) {
      bufCtx.clearRect(0, 0, width, height);
      bufCtx.drawImage(ctx.canvas, 0, 0);

      // Soft Bloom pass
      if (fx.bloom > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = clamp(fx.bloom * 0.42, 0, 0.55);
        ctx.filter = `blur(${Math.round(14 + fx.bloom * 18)}px)`;
        ctx.drawImage(fxCanvas, 0, 0);
        ctx.restore();
      }

      // Beat-synced Chromatic RGB Split pass
      if (fx.rgbSplit > 0.02) {
        const shift = (3 + metrics.beatHit * 18) * fx.rgbSplit;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = clamp(0.18 + fx.rgbSplit * 0.25 + metrics.beatHit * 0.22, 0, 0.5);
        ctx.drawImage(fxCanvas, shift, 0);
        ctx.drawImage(fxCanvas, -shift, 0);
        ctx.restore();
      }
    }
  }

  // CRT / VHS Scanlines
  if (fx.scanlines > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${(fx.scanlines * 0.34).toFixed(3)})`;
    for (let y = 0; y < height; y += 5) {
      ctx.fillRect(0, y, width, 2);
    }
    ctx.restore();
  }

  // Tileable Film Grain / Analog Noise (jittered per frame)
  if (fx.grain > 0.02) {
    const pattern = ensureGrainPattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.globalAlpha = clamp(fx.grain * 0.55, 0, 0.65);
      const ox = Math.floor((Math.sin(time * 97.3) * 0.5 + 0.5) * 128);
      const oy = Math.floor((Math.cos(time * 61.7) * 0.5 + 0.5) * 128);
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pattern;
      ctx.fillRect(ox, oy, width, height);
      ctx.restore();
    }
  }

  // Soft Edge Vignette
  if (fx.vignette > 0.02) {
    ctx.save();
    const grad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.3,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${clamp(fx.vignette * 0.78, 0, 0.85).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
