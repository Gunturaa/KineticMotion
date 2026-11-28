import {
  AudioMetrics,
  LayerItem,
  LyricLine,
  LyricWordTiming,
  MediaCropRatio,
  PALETTES,
  ProjectSettings,
  StylePresetId,
} from '../types';
import {
  getExtendedCodingBackground,
  isExtendedCodingPreset,
  renderExtendedCodingPreset,
} from './codeRenderers';
import {
  getOpenMotionBackground,
  isOpenMotionLightBg,
  isOpenMotionPreset,
  renderOpenMotionPreset,
} from './openMotionRenderers';
import {
  getViralCodeBackground,
  isViralCodePreset,
  renderViralCodePreset,
} from './viralCodeRenderers';

export function hasCustomBackgroundMedia(layers: LayerItem[]): boolean {
  const lyrIdx = layers.findIndex((l) => l.type === 'lyrics');
  return layers.some((l, idx) => {
    if (!l.visible || l.opacity <= 0) return false;
    if (l.type === 'background' && Boolean(l.assetSrc)) return true;
    if (l.type === 'video' && Boolean(l.assetSrc) && (lyrIdx === -1 || idx < lyrIdx)) return true;
    return false;
  });
}
import {
  applyPostProcessingFx,
  drawVideoLayer,
  drawVisualizerLayer,
  parseEmphasisWords,
  stripEmphasisMarkers,
} from './fx';
import { DecodedGif, getGifFrameAtTime } from './gifDecoder';

export interface RenderFrameInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  duration: number;
  lyrics: LyricLine[];
  layers: LayerItem[];
  settings: ProjectSettings;
  metrics: AudioMetrics;
  imageCache: Map<string, HTMLImageElement>;
  gifCache?: Map<string, DecodedGif>;
  videoCache: Map<string, HTMLVideoElement>;
  selectedLayerId?: string | null;
  isExporting?: boolean;
}

let offscreenCanvas: HTMLCanvasElement | null = null;
let offscreenCtx: CanvasRenderingContext2D | null = null;

function ensureOffscreen(w: number, h: number): CanvasRenderingContext2D | null {
  if (!offscreenCanvas) {
    offscreenCanvas = document.createElement('canvas');
    offscreenCtx = offscreenCanvas.getContext('2d');
  }
  if (offscreenCanvas.width !== w || offscreenCanvas.height !== h) {
    offscreenCanvas.width = w;
    offscreenCanvas.height = h;
  }
  return offscreenCtx;
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1));
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export interface WordTrackState {
  activeWordIdx: number;
  prevWordIdx: number;
  wordCount: number;
  wordElapsed: number;
  wordDuration: number;
  snapEase: number;
  wordProgress: number;
  wordStarts: number[];
  wordDurations: number[];
}

export function computeWordTrackState(
  words: string[],
  lineElapsed: number,
  lineDuration: number,
  lineWords?: LyricWordTiming[],
  lineStartTime = 0
): WordTrackState {
  const safeWords = words.length > 0 ? words : [''];
  const count = safeWords.length;
  const span = Math.max(0.35, lineDuration * 0.92);

  const wordStarts: number[] = [];
  const wordDurations: number[] = [];

  // Use real per-word vocal timestamps (e.g. from Groq Whisper AI Transcribe) when aligned
  if (lineWords && lineWords.length === count) {
    for (let i = 0; i < count; i++) {
      const wStart = Math.max(0, lineWords[i].start - lineStartTime);
      const nextStart =
        i + 1 < count ? Math.max(wStart + 0.08, lineWords[i + 1].start - lineStartTime) : null;
      const rawEnd = Math.max(wStart + 0.08, lineWords[i].end - lineStartTime);
      const dur = Math.max(0.08, nextStart !== null ? Math.min(rawEnd - wStart, nextStart - wStart) : rawEnd - wStart);
      wordStarts.push(wStart);
      wordDurations.push(dur);
    }
  } else {
    const weights = safeWords.map((w) => Math.max(2.2, w.replace(/[^a-zA-Z0-9]/g, '').length + 1.8));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
    let acc = 0;
    for (let i = 0; i < count; i++) {
      const dur = (weights[i] / totalWeight) * span;
      wordStarts.push(acc);
      wordDurations.push(dur);
      acc += dur;
    }
  }

  let activeWordIdx = 0;
  for (let i = 0; i < count; i++) {
    if (lineElapsed >= wordStarts[i]) {
      activeWordIdx = i;
    } else {
      break;
    }
  }

  const prevWordIdx = Math.max(0, activeWordIdx - 1);
  const wordElapsed = Math.max(0, lineElapsed - wordStarts[activeWordIdx]);
  const wordDuration = Math.max(0.1, wordDurations[activeWordIdx]);
  const snapDur = Math.min(0.22, wordDuration * 0.65);
  const snapEase = easeOutExpo(clamp(wordElapsed / snapDur, 0, 1));
  const lastEnd = (wordStarts[count - 1] ?? 0) + (wordDurations[count - 1] ?? 0.2);
  const wordProgress = clamp(lineElapsed / Math.max(0.25, lastEnd), 0, 1);

  return {
    activeWordIdx,
    prevWordIdx,
    wordCount: count,
    wordElapsed,
    wordDuration,
    snapEase,
    wordProgress,
    wordStarts,
    wordDurations,
  };
}

/**
 * Computes exact visible character count for word-by-word typing synced to music/vocal timing.
 * Previous words are fully typed; only the active word types progressively inside its musical window;
 * upcoming words stay hidden until their exact beat/vocal start time.
 */
export function computeWordTypedCharCount(
  cleanText: string,
  wt: WordTrackState,
  musicEnergy = 0
): number {
  if (!cleanText) return 0;
  const spans: { start: number; len: number }[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleanText)) !== null) {
    spans.push({ start: m.index, len: m[0].length });
  }
  if (spans.length === 0) return cleanText.length;

  const idx = Math.min(wt.activeWordIdx, spans.length - 1);
  const activeSpan = spans[idx];
  const typeWindow = Math.max(0.07, wt.wordDuration * 0.72);
  const rawRatio = clamp(wt.wordElapsed / typeWindow + musicEnergy * 0.04, 0, 1);
  const eased = Math.pow(rawRatio, 0.76);
  const typedInActive = Math.max(1, Math.ceil(eased * activeSpan.len));

  return Math.min(cleanText.length, activeSpan.start + typedInActive);
}

function getActiveLyricIndex(lyrics: LyricLine[], time: number): number {
  if (lyrics.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lyrics.length; i++) {
    if (lyrics[i].time <= time) {
      active = i;
    } else {
      break;
    }
  }
  // If the matched line has an explicit endTime (from a blank LRC break marker) and we passed it, hide text
  if (active >= 0) {
    const line = lyrics[active];
    if (line.endTime !== undefined && time >= line.endTime) {
      return -1;
    }
  }
  return active;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number,
  rotRad: number,
  fillStyle?: string,
  strokeStyle?: string,
  lineWidth = 4
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotRad);
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function computeFramedBox(
  baseSize: number,
  srcAspect: number,
  cropRatio: MediaCropRatio | undefined
): { drawW: number; drawH: number } {
  switch (cropRatio) {
    case '1:1':
    case 'circle':
      return { drawW: baseSize, drawH: baseSize };
    case '4:5':
      return { drawW: baseSize * 0.88, drawH: baseSize * 0.88 * (5 / 4) };
    case '16:9':
      return { drawW: baseSize * 1.18, drawH: baseSize * 1.18 * (9 / 16) };
    case '9:16':
      return { drawW: baseSize * 1.18 * (9 / 16), drawH: baseSize * 1.18 };
    default:
      if (srcAspect >= 1) {
        return { drawW: baseSize, drawH: baseSize / Math.max(0.1, srcAspect) };
      }
      return { drawW: baseSize * srcAspect, drawH: baseSize };
  }
}

function drawCroppedMedia(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  cropZoom: number,
  cropX: number,
  cropY: number,
  isCircle: boolean
): void {
  ctx.save();
  ctx.beginPath();
  if (isCircle) {
    ctx.arc(dx + dw / 2, dy + dh / 2, Math.min(dw, dh) / 2, 0, Math.PI * 2);
  } else {
    ctx.rect(dx, dy, dw, dh);
  }
  ctx.clip();

  const safeZoom = clamp(cropZoom || 1, 1, 3.5);
  const coverScale = Math.max(dw / Math.max(1, srcW), dh / Math.max(1, srcH)) * safeZoom;
  const rw = srcW * coverScale;
  const rh = srcH * coverScale;
  const maxPanX = Math.max(0, (rw - dw) / 2);
  const maxPanY = Math.max(0, (rh - dh) / 2);
  const ox = clamp(cropX || 0, -1, 1) * maxPanX;
  const oy = clamp(cropY || 0, -1, 1) * maxPanY;

  ctx.drawImage(source, dx + (dw - rw) / 2 - ox, dy + (dh - rh) / 2 - oy, rw, rh);
  ctx.restore();
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: LayerItem,
  input: RenderFrameInput,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number,
  isSelected: boolean
) {
  const { width, height, settings, metrics, imageCache, gifCache } = input;
  const palette = PALETTES[settings.palette];
  const gif = layer.assetSrc ? gifCache?.get(layer.assetSrc) : undefined;
  const gifElapsed = Math.max(0, input.time - (layer.startTime ?? 0));
  const gifFrame = gif ? getGifFrameAtTime(gif, gifElapsed, layer.playbackSpeed ?? 1) : null;
  const img = layer.assetSrc ? imageCache.get(layer.assetSrc) : undefined;
  const hasDrawable = Boolean(
    (gifFrame && gifFrame.width > 0 && gifFrame.height > 0) ||
      (img && img.complete && img.naturalWidth > 0)
  );
  const drawableSource: CanvasImageSource | null =
    gifFrame && gifFrame.width > 0
      ? gifFrame
      : img && img.complete && img.naturalWidth > 0
        ? img
        : null;
  const srcW = gifFrame && gifFrame.width > 0 ? gifFrame.width : img?.naturalWidth ?? 1;
  const srcH = gifFrame && gifFrame.height > 0 ? gifFrame.height : img?.naturalHeight ?? 1;

  const seed = (layer.seed ?? 1) + Math.max(0, activeIdx) * 5;

  const zoomMode = layer.zoomMode ?? 'beat-pump';
  const zoomStr = settings.beatZoomStrength;
  const lineProg = clamp(lineElapsed / Math.max(0.4, lineDuration), 0, 1);

  // Scene cut whip-zoom entry (snaps from zoomed-in to target on each new lyric line)
  const whipEase = easeOutExpo(clamp(lineElapsed / 0.28, 0, 1));
  const sceneCutZoom = zoomMode === 'static' ? 1 : lerp(1 + 0.38 * zoomStr, 1.0, whipEase);

  // Beat-by-beat Zoom-In / Zoom-Out envelope
  let modeZoom = 1.0;
  let beatTilt = 0;

  if (zoomMode === 'beat-pump') {
    const beatPunch = metrics.beatHit * 0.26 * zoomStr;
    const altSwing = metrics.beatSigned * metrics.beatHit * 0.14 * zoomStr;
    const bassLift = layer.beatReact ? metrics.bass * 0.14 * settings.audioReactivity : 0;
    modeZoom = Math.max(0.55, 1.0 + beatPunch + altSwing + bassLift);
    beatTilt = metrics.beatSigned * metrics.beatHit * 0.075 * zoomStr;
  } else if (zoomMode === 'zoom-in') {
    const continuous = lerp(0.86, 1.0 + 0.34 * Math.max(0.5, zoomStr), lineProg);
    const kick = layer.beatReact ? metrics.beatHit * 0.2 * zoomStr : 0;
    modeZoom = continuous + kick;
    beatTilt = metrics.beatSigned * metrics.beatHit * 0.04 * zoomStr;
  } else if (zoomMode === 'zoom-out') {
    const continuous = lerp(1.0 + 0.42 * Math.max(0.5, zoomStr), 0.88, easeOutExpo(lineProg * 0.85 + 0.15));
    const kick = layer.beatReact ? metrics.beatHit * 0.18 * zoomStr : 0;
    modeZoom = continuous + kick;
    beatTilt = -metrics.beatSigned * metrics.beatHit * 0.045 * zoomStr;
  }

  const finalZoom = sceneCutZoom * modeZoom;

  const whipDir = hash(seed) > 0.5 ? 1 : -1;
  const driftX =
    settings.preset === 'collage-whip'
      ? (1 - whipEase) * width * 0.22 * whipDir * settings.motionIntensity
      : Math.sin(input.time * 1.1 + seed) * width * 0.012 * settings.motionIntensity;
  const driftY = Math.cos(input.time * 0.9 + seed) * height * 0.01 * settings.motionIntensity;

  const shakeAmt = layer.beatReact && zoomMode !== 'static' ? metrics.beatHit * 14 * zoomStr : 0;
  const shakeX = (hash(metrics.beatCount * 13 + seed) - 0.5) * shakeAmt;
  const shakeY = (hash(metrics.beatCount * 29 + seed) - 0.5) * shakeAmt;

  const cx = width / 2 + layer.x * width + driftX + shakeX;
  const cy = height / 2 + layer.y * height + driftY + shakeY;
  const baseSize = Math.min(width, height) * 0.46 * layer.scale * finalZoom;

  const floatRot = Math.sin(input.time * 1.4 + seed) * 0.03 * settings.motionIntensity;
  const isCircle = layer.cropRatio === 'circle';
  const cropZoom = layer.cropZoom ?? 1;
  const cropX = layer.cropX ?? 0;
  const cropY = layer.cropY ?? 0;

  ctx.save();
  ctx.globalAlpha = clamp(layer.opacity, 0, 1);
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180 + floatRot + beatTilt);

  const srcAspect = hasDrawable ? srcW / Math.max(1, srcH) : 1;
  const { drawW, drawH } = computeFramedBox(baseSize, srcAspect, layer.cropRatio);

  if ((layer.polaroidFrame || settings.preset === 'polaroid-cinema') && !isCircle) {
    const pad = Math.round(baseSize * 0.065);
    const chin = Math.round(baseSize * 0.22);
    const frameW = drawW + pad * 2;
    const frameH = drawH + pad + chin;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-frameW / 2, -frameH / 2, frameW, frameH);
    ctx.restore();

    if (drawableSource) {
      drawCroppedMedia(
        ctx,
        drawableSource,
        srcW,
        srcH,
        -drawW / 2,
        -frameH / 2 + pad,
        drawW,
        drawH,
        cropZoom,
        cropX,
        cropY,
        false
      );
    } else {
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(-drawW / 2, -frameH / 2 + pad, drawW, drawH);
    }
  } else {
    if (settings.longShadow && settings.preset !== 'swiss-kinetic') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
      for (let s = 1; s <= 14; s++) {
        if (isCircle) {
          ctx.beginPath();
          ctx.arc(s * 4, s * 5, Math.min(drawW, drawH) / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-drawW / 2 + s * 4, -drawH / 2 + s * 5, drawW, drawH);
        }
      }
    }

    if (drawableSource) {
      drawCroppedMedia(
        ctx,
        drawableSource,
        srcW,
        srcH,
        -drawW / 2,
        -drawH / 2,
        drawW,
        drawH,
        cropZoom,
        cropX,
        cropY,
        isCircle
      );
    } else {
      ctx.fillStyle = palette.bgDark;
      if (isCircle) {
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(drawW, drawH) / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
      }
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(drawW, drawH) * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = palette.bgLight;
    ctx.lineWidth = 4;
    if (isCircle) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(drawW, drawH) / 2, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
    }
  }

  void isSelected;
  ctx.restore();
}

function drawRansomWordBox(
  ctx: CanvasRenderingContext2D,
  word: string,
  x: number,
  y: number,
  fontSize: number,
  fontFamily: string,
  boxBg: string,
  textColor: string,
  shadowColor: string,
  angleRad: number,
  scale: number,
  longShadow: boolean
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.scale(scale, scale);

  ctx.font = `800 ${fontSize}px "${fontFamily}", sans-serif`;
  const metrics = ctx.measureText(word);
  const padX = fontSize * 0.28;
  const padY = fontSize * 0.16;
  const boxW = metrics.width + padX * 2;
  const boxH = fontSize * 1.05 + padY * 2;

  if (longShadow) {
    const depth = 16;
    ctx.fillStyle = shadowColor;
    for (let i = 1; i <= depth; i++) {
      ctx.fillRect(-boxW / 2 + i * 2.5, -boxH / 2 + i * 3.2, boxW, boxH);
    }
  }

  ctx.fillStyle = boxBg;
  ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, 0, fontSize * 0.04);

  ctx.restore();
}

function renderCollageWhipLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, settings, metrics, lyrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const seed = activeIdx * 17 + 3;
  const isWordCam = settings.cameraMode === 'word';

  const isLightScene = activeIdx % 2 === 1;
  const invBg = isLightScene ? palette.bgDark : palette.bgLight;
  const invFg = isLightScene ? palette.textOnDark : palette.textOnLight;

  const words = parseEmphasisWords(line.text);
  const baseSize = Math.round(Math.min(width, height) * 0.082 * settings.fontSizeScale);
  const maxLineW = width * 0.78;

  ctx.font = `800 ${baseSize}px "${settings.font}", sans-serif`;
  const rows: typeof words[] = [];
  let currentRow: typeof words = [];
  let currentW = 0;
  for (const w of words) {
    const wScaleHint = w.emphasized ? 1.18 : 1.0;
    const wWidth = ctx.measureText(w.text).width * wScaleHint + baseSize * 0.75;
    if (currentRow.length > 0 && currentW + wWidth > maxLineW) {
      rows.push(currentRow);
      currentRow = [w];
      currentW = wWidth;
    } else {
      currentRow.push(w);
      currentW += wWidth;
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  const rowHeight = baseSize * 1.55;
  const startY = -((rows.length - 1) * rowHeight) / 2;

  const wordLayout: { wordObj: (typeof words)[number]; x: number; y: number; wordIdx: number }[] = [];
  let layoutIdx = 0;
  rows.forEach((row, rIdx) => {
    const rowWidths = row.map(
      (w) => ctx.measureText(w.text).width * (w.emphasized ? 1.18 : 1.0) + baseSize * 0.72
    );
    const totalRowW = rowWidths.reduce((a, b) => a + b, 0);
    let cursorX = -totalRowW / 2;
    const y = startY + rIdx * rowHeight;

    row.forEach((wordObj, cIdx) => {
      const wW = rowWidths[cIdx];
      const x = cursorX + wW / 2;
      cursorX += wW + baseSize * 0.14;
      wordLayout.push({ wordObj, x, y, wordIdx: layoutIdx++ });
    });
  });

  const wt = computeWordTrackState(
    words.map((w) => w.text),
    lineElapsed,
    lineDuration,
    line.words,
    line.time
  );

  const whipDur = 0.26;
  const whipProgress = clamp(lineElapsed / whipDur, 0, 1);
  const whipEase = easeOutExpo(whipProgress);
  const moveType = activeIdx % 5;
  const intensity = settings.motionIntensity;
  const zoomStr = settings.beatZoomStrength;
  const react = layer.beatReact ? settings.audioReactivity : 0;
  const beatScale = 1 + metrics.beatHit * 0.14 * zoomStr * Math.max(0.5, react);

  let camZoomBase = 1.0;
  let camPanX = 0;
  let camPanY = 0;
  let whipTilt = 0;
  let blurDir = 1;
  let camFocusX = 0;
  let camFocusY = 0;

  if (isWordCam && wordLayout.length > 0) {
    const prevPos = wordLayout[wt.prevWordIdx] ?? wordLayout[0];
    const curPos = wordLayout[wt.activeWordIdx] ?? wordLayout[0];
    camFocusX = lerp(prevPos.x, curPos.x, wt.snapEase);
    camFocusY = lerp(prevPos.y, curPos.y, wt.snapEase);
    camZoomBase = 1.44 + (1 - wt.snapEase) * 0.24 * intensity;
    const prevTilt = (wt.prevWordIdx % 2 === 0 ? 1 : -1) * 0.052 * intensity;
    const curTilt = (wt.activeWordIdx % 2 === 0 ? 1 : -1) * 0.052 * intensity;
    whipTilt = lerp(prevTilt, curTilt, wt.snapEase);
    blurDir = curPos.x >= prevPos.x ? 1 : -1;
  } else if (moveType === 0) {
    camZoomBase = lerp(1.42, 1.0, whipEase);
    camPanX = (1 - whipEase) * width * 0.45 * intensity;
    whipTilt = (1 - whipEase) * 0.14 * intensity;
    blurDir = 1;
  } else if (moveType === 1) {
    camZoomBase = lerp(0.68, 1.04, whipEase);
    camPanY = (1 - whipEase) * height * 0.28 * intensity;
    whipTilt = -(1 - whipEase) * 0.1 * intensity;
    blurDir = -1;
  } else if (moveType === 2) {
    camZoomBase = lerp(1.26, 0.98, whipEase);
    camPanX = -(1 - whipEase) * width * 0.48 * intensity;
    whipTilt = -(1 - whipEase) * 0.18 * intensity;
    blurDir = -1;
  } else if (moveType === 3) {
    camZoomBase = lerp(1.5, 1.02, whipEase);
    camPanY = -(1 - whipEase) * height * 0.34 * intensity;
    camPanX = (1 - whipEase) * width * 0.16 * intensity;
    whipTilt = (1 - whipEase) * 0.08 * intensity;
    blurDir = 1;
  } else {
    const lineProg = clamp(lineElapsed / Math.max(0.4, lineDuration), 0, 1);
    camZoomBase = lerp(0.86, 1.18, lineProg);
    whipTilt = lerp(-0.04, 0.04, lineProg) * intensity;
    blurDir = 1;
  }

  const camZoom = camZoomBase * beatScale * layer.scale;
  const camTilt =
    whipTilt +
    metrics.beatSigned * metrics.beatHit * 0.03 * zoomStr +
    (layer.rotation * Math.PI) / 180;

  const blurProgress = isWordCam ? wt.snapEase : whipProgress;
  const blurPasses =
    settings.motionBlur && blurProgress < 0.92 && (isWordCam || moveType !== 4) ? 4 : 1;

  for (let pass = blurPasses - 1; pass >= 0; pass--) {
    const passAlpha = (pass === 0 ? 1 : 0.18 / pass) * layer.opacity;
    const passOffset = pass * 24 * (1 - (isWordCam ? wt.snapEase : whipEase)) * blurDir;

    ctx.save();
    ctx.globalAlpha = passAlpha;
    ctx.translate(width / 2 + layer.x * width + camPanX + passOffset, height / 2 + layer.y * height + camPanY);
    ctx.rotate(camTilt);
    ctx.scale(camZoom, camZoom);
    if (isWordCam) {
      ctx.translate(-camFocusX, -camFocusY);
    }

    if (metrics.beatHit > 0.28 && pass === 0) {
      ctx.save();
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 8 * metrics.beatHit;
      ctx.beginPath();
      ctx.moveTo(camFocusX - width * 0.6, camFocusY + height * 0.25);
      ctx.lineTo(camFocusX + width * 0.6, camFocusY - height * 0.25);
      ctx.stroke();
      ctx.restore();
    }

    const wordStagger = Math.min(0.11, (lineDuration * 0.55) / Math.max(1, words.length));

    wordLayout.forEach(({ wordObj, x, y, wordIdx }) => {
      const wStart = isWordCam ? wt.wordStarts[wordIdx] ?? 0 : wordIdx * wordStagger;
      const wProg = clamp((lineElapsed - wStart) / 0.14, 0, 1);
      const isActiveWord = isWordCam && wordIdx === wt.activeWordIdx;
      const emphBoost =
        (wordObj.emphasized ? 1.18 + metrics.beatHit * 0.08 : 1.0) * (isActiveWord ? 1.08 : 1.0);
      const wScale = wProg <= 0 ? 0.001 : easeOutBack(wProg) * emphBoost;
      const isAccentWord =
        isActiveWord ||
        wordObj.emphasized ||
        wordIdx === words.length - 1 ||
        (wordObj.text.length > 5 && hash(seed + wordIdx) > 0.72);
      const boxBg = isAccentWord ? palette.accent : invBg;
      const boxText = isAccentWord ? '#FFFFFF' : invFg;
      const angle = (hash(seed + wordIdx * 7) - 0.5) * 0.11 * intensity;

      if (wProg > 0) {
        ctx.save();
        if (isWordCam && !isActiveWord) {
          ctx.globalAlpha = passAlpha * 0.44;
        }
        drawRansomWordBox(
          ctx,
          wordObj.text,
          x,
          y,
          baseSize,
          settings.font,
          boxBg,
          boxText,
          isLightScene ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.16)',
          angle,
          wScale,
          settings.longShadow && pass === 0
        );
        ctx.restore();
      }
    });

    ctx.restore();
  }
}

function renderPopStarburstLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, settings, metrics, lyrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const zoomStr = settings.beatZoomStrength;
  const isWordCam = settings.cameraMode === 'word';

  const mood = activeIdx % 3;
  const fg = mood === 1 ? palette.textOnLight : palette.textOnDark;
  const starColor = mood === 2 ? '#F6EBA8' : palette.accent;

  const beatScale = 1 + metrics.beatHit * 0.18 * zoomStr;
  const entryZoom = lerp(1.32, 1.0, easeOutExpo(clamp(lineElapsed / 0.22, 0, 1)));

  const words = parseEmphasisWords(line.text);
  const baseFont = Math.round(Math.min(width, height) * 0.12 * settings.fontSizeScale);
  ctx.font = `800 ${baseFont}px "${settings.font}", sans-serif`;

  const maxW = width * 0.84;
  const rows: typeof words[] = [];
  let curRow: typeof words = [];
  let curW = 0;
  for (const w of words) {
    const ww = ctx.measureText(w.text + ' ').width * (w.emphasized ? 1.15 : 1);
    if (curRow.length > 0 && curW + ww > maxW) {
      rows.push(curRow);
      curRow = [w];
      curW = ww;
    } else {
      curRow.push(w);
      curW += ww;
    }
  }
  if (curRow.length > 0) rows.push(curRow);

  const lh = baseFont * 1.02;
  const startY = -((rows.length - 1) * lh) / 2;

  const wordLayout: { wordObj: (typeof words)[number]; cx: number; cy: number; wordIdx: number }[] = [];
  let layoutIdx = 0;
  rows.forEach((row, rIdx) => {
    const rowWidths = row.map((w) => ctx.measureText(w.text + ' ').width * (w.emphasized ? 1.15 : 1));
    const totalW = rowWidths.reduce((a, b) => a + b, 0);
    let cursorX = -totalW / 2;
    const y = startY + rIdx * lh;
    row.forEach((wordObj, cIdx) => {
      const ww = rowWidths[cIdx];
      wordLayout.push({ wordObj, cx: cursorX + ww / 2, cy: y, wordIdx: layoutIdx++ });
      cursorX += ww;
    });
  });

  const wt = computeWordTrackState(
    words.map((w) => w.text),
    lineElapsed,
    lineDuration,
    line.words,
    line.time
  );

  ctx.save();
  ctx.globalAlpha = layer.opacity;

  // Spinning kinetic starbursts in corners that pulse on every beat
  const starR = Math.min(width, height) * 0.24 * beatScale;
  drawStarburst(
    ctx,
    width * 0.86,
    height * 0.16,
    8,
    starR,
    starR * 0.36,
    input.time * 0.9 + metrics.beatCount * 0.25,
    starColor,
    undefined
  );
  drawStarburst(
    ctx,
    width * 0.14,
    height * 0.84,
    7,
    starR * 0.85,
    starR * 0.3,
    -input.time * 0.75,
    undefined,
    fg,
    5
  );

  let camFocusX = 0;
  let camFocusY = 0;
  let camZoom = layer.scale * entryZoom * (1 + metrics.beatHit * 0.12 * zoomStr);
  let camRot = (layer.rotation * Math.PI) / 180 + metrics.beatSigned * metrics.beatHit * 0.03 * zoomStr;

  if (isWordCam && wordLayout.length > 0) {
    const prevPos = wordLayout[wt.prevWordIdx] ?? wordLayout[0];
    const curPos = wordLayout[wt.activeWordIdx] ?? wordLayout[0];
    camFocusX = lerp(prevPos.cx, curPos.cx, wt.snapEase);
    camFocusY = lerp(prevPos.cy, curPos.cy, wt.snapEase);
    const wordPunch = 1.42 + (1 - wt.snapEase) * 0.22 * settings.motionIntensity;
    camZoom = layer.scale * wordPunch * (1 + metrics.beatHit * 0.1 * zoomStr);
    const prevT = (wt.prevWordIdx % 2 === 0 ? 1 : -1) * 0.045 * settings.motionIntensity;
    const curT = (wt.activeWordIdx % 2 === 0 ? 1 : -1) * 0.045 * settings.motionIntensity;
    camRot = (layer.rotation * Math.PI) / 180 + lerp(prevT, curT, wt.snapEase);
  }

  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate(camRot);
  ctx.scale(camZoom, camZoom);
  if (isWordCam) {
    ctx.translate(-camFocusX, -camFocusY);
  }

  ctx.font = `800 ${baseFont}px "${settings.font}", sans-serif`;
  const stagger = Math.min(0.12, (lineDuration * 0.55) / Math.max(1, words.length));

  wordLayout.forEach(({ wordObj, cx, cy, wordIdx }) => {
    const wStart = isWordCam ? wt.wordStarts[wordIdx] ?? 0 : wordIdx * stagger;
    const wProg = clamp((lineElapsed - wStart) / 0.14, 0, 1);
    const isActiveWord = isWordCam && wordIdx === wt.activeWordIdx;
    const pop = wProg <= 0 ? 0 : easeOutBack(wProg) * (wordObj.emphasized ? 1.16 : 1) * (isActiveWord ? 1.1 : 1);

    if (pop > 0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pop, pop);
      if (isWordCam && !isActiveWord) {
        ctx.globalAlpha = layer.opacity * 0.36;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (settings.longShadow) {
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillText(wordObj.text, 8, 8);
      }

      ctx.fillStyle =
        isActiveWord || wordObj.emphasized || (!isWordCam && (wordIdx === 0 || wordIdx === words.length - 1))
          ? starColor
          : fg;
      ctx.fillText(wordObj.text, 0, 0);
      ctx.restore();
    }
  });

  ctx.restore();
}

function renderPolaroidCinemaLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, settings, metrics, lyrics } = input;
  const line = lyrics[activeIdx];
  const words = line.text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
  const lineProg = clamp(lineElapsed / Math.max(0.5, lineDuration), 0, 1);
  const isWordCam = settings.cameraMode === 'word';
  const wt = computeWordTrackState(words, lineElapsed, lineDuration, line.words, line.time);

  const zoomCurve = isWordCam
    ? (lerp(1.48, 1.24, lineProg) + (1 - wt.snapEase) * 0.14 * settings.motionIntensity) *
      (1 + metrics.beatHit * 0.05 * settings.beatZoomStrength)
    : lerp(1.28, 0.92, lineProg) * (1 + metrics.beatHit * 0.05 * settings.beatZoomStrength);
  const activeWordFloat = lineProg * Math.max(1, words.length);
  const activeWordIdx = isWordCam
    ? wt.activeWordIdx
    : Math.min(words.length - 1, Math.floor(activeWordFloat));

  const baseFont = Math.round(Math.min(width, height) * 0.125 * settings.fontSizeScale);
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.font = `400 ${baseFont}px "${settings.font}", Georgia, serif`;

  const wordWidths = words.map((w) => ctx.measureText(w + '  ').width);
  const totalWidth = wordWidths.reduce((a, b) => a + b, 0);

  let acc = -totalWidth / 2;
  const centers: number[] = [];
  for (let i = 0; i < words.length; i++) {
    const cx = acc + wordWidths[i] / 2;
    centers.push(cx);
    acc += wordWidths[i];
  }

  let targetWordCenter = 0;
  if (isWordCam) {
    const prevCenter = centers[wt.prevWordIdx] ?? 0;
    const curCenter = centers[wt.activeWordIdx] ?? 0;
    targetWordCenter = lerp(prevCenter, curCenter, wt.snapEase);
  } else {
    const curCenter = centers[activeWordIdx] ?? 0;
    const nextCenter = centers[Math.min(words.length - 1, activeWordIdx + 1)] ?? curCenter;
    const wordFrac = activeWordFloat - Math.floor(activeWordFloat);
    targetWordCenter = lerp(curCenter, nextCenter, easeOutExpo(wordFrac));
  }

  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.scale(layer.scale * zoomCurve, layer.scale * zoomCurve);
  ctx.translate(-targetWordCenter * (isWordCam ? 0.98 : 0.72), 0);

  words.forEach((word, idx) => {
    const dist = isWordCam ? Math.abs(idx - wt.activeWordIdx) : Math.abs(idx - activeWordFloat);
    const alpha = clamp(1 - dist * (isWordCam ? 0.65 : 0.55), 0.16, 1);
    const scale = idx === activeWordIdx ? (isWordCam ? 1.12 : 1.06) : 0.94;

    ctx.save();
    ctx.translate(centers[idx], 0);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha * layer.opacity;
    if (dist > 0.7 && settings.motionBlur) {
      ctx.filter = `blur(${Math.min(5, dist * 2.5).toFixed(1)}px)`;
    }
    ctx.fillStyle = '#18181B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(word, 0, 0);
    ctx.restore();
  });

  ctx.restore();

  // Cinematic black letterbox bars top & bottom
  const barH = Math.round(height * 0.11);
  ctx.fillStyle = '#070709';
  ctx.fillRect(0, 0, width, barH);
  ctx.fillRect(0, height - barH, width, barH);
}

function renderChatOsPopLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, settings, metrics, lyrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const words = line.text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
  const zoomStr = settings.beatZoomStrength;
  const isWordCam = settings.cameraMode === 'word';
  const wt = computeWordTrackState(words, lineElapsed, lineDuration, line.words, line.time);

  const isExtrudeScene = activeIdx % 2 === 1;

  const entryZoom = isWordCam
    ? 1.12 + (1 - wt.snapEase) * 0.24 * settings.motionIntensity
    : lerp(0.76, 1.04, easeOutExpo(clamp(lineElapsed / 0.26, 0, 1)));
  const beatZoom = 1 + metrics.beatHit * 0.14 * zoomStr;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate(
    (layer.rotation * Math.PI) / 180 +
      (isWordCam
        ? ((wt.activeWordIdx % 2 === 0 ? 1 : -1) * 0.035 * settings.motionIntensity)
        : metrics.beatSigned * metrics.beatHit * 0.025 * zoomStr)
  );
  ctx.scale(layer.scale * entryZoom * beatZoom, layer.scale * entryZoom * beatZoom);

  if (isExtrudeScene) {
    // In word camera mode, punch each individual word in giant 3D extruded typography
    const heroWord = (isWordCam ? words[wt.activeWordIdx] ?? words[0] ?? '' : words.join(' ')).toUpperCase();
    const baseFont = Math.round(
      Math.min(width, height) * (heroWord.length > 10 ? 0.11 : 0.16) * settings.fontSizeScale
    );
    ctx.font = `800 ${baseFont}px "${settings.font}", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const popScale = isWordCam ? easeOutBack(clamp(wt.wordElapsed / 0.14, 0, 1)) : 1;
    ctx.scale(popScale, popScale);

    const depth = 22;
    for (let d = depth; d >= 1; d--) {
      ctx.fillStyle = d % 2 === 0 ? palette.accent : '#FACC15';
      ctx.fillText(heroWord, -d * 2.4, d * 1.4);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(heroWord, 0, 0);
  } else {
    const baseFont = Math.round(Math.min(width, height) * 0.058 * settings.fontSizeScale);
    ctx.font = `700 ${baseFont}px "Plus Jakarta Sans", sans-serif`;

    // In word camera mode: 1 word per bubble with camera tracking each bubble directly
    const bubbles: string[] = [];
    if (isWordCam) {
      for (const w of words) bubbles.push(w);
    } else {
      for (let i = 0; i < words.length; i += 2) {
        bubbles.push(words.slice(i, i + 2).join(' '));
      }
    }

    const gapY = baseFont * 2.15;
    const startY = -((bubbles.length - 1) * gapY) / 2;
    const stagger = Math.min(0.18, (lineDuration * 0.5) / Math.max(1, bubbles.length));

    const bubblePos = bubbles.map((_, idx) => ({
      bx: idx % 2 === 0 ? width * 0.08 : -width * 0.08,
      by: startY + idx * gapY,
    }));

    if (isWordCam && bubblePos.length > 0) {
      const pPos = bubblePos[wt.prevWordIdx] ?? bubblePos[0];
      const cPos = bubblePos[wt.activeWordIdx] ?? bubblePos[0];
      const fx = lerp(pPos.bx, cPos.bx, wt.snapEase);
      const fy = lerp(pPos.by, cPos.by, wt.snapEase);
      ctx.scale(1.26, 1.26);
      ctx.translate(-fx, -fy);
    }

    bubbles.forEach((text, idx) => {
      const bStart = isWordCam ? wt.wordStarts[idx] ?? 0 : idx * stagger;
      const prog = clamp((lineElapsed - bStart) / 0.16, 0, 1);
      const pop = prog <= 0 ? 0 : easeOutBack(prog);
      if (pop <= 0) return;

      const tw = ctx.measureText(text).width;
      const bw = tw + baseFont * 1.4;
      const bh = baseFont * 1.75;
      const isRight = idx % 2 === 0;
      const { bx, by } = bubblePos[idx];
      const isActiveBubble = isWordCam && idx === wt.activeWordIdx;

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(pop * (isActiveBubble ? 1.08 : 1), pop * (isActiveBubble ? 1.08 : 1));
      if (isWordCam && !isActiveBubble) {
        ctx.globalAlpha = layer.opacity * 0.42;
      }

      drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
      ctx.fillStyle = isRight ? '#2563EB' : '#27272A';
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 2);
      ctx.restore();
    });
  }

  ctx.restore();
}

function renderCameraStackLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const zoomStr = settings.beatZoomStrength;
  const isWordCam = settings.cameraMode === 'word';

  const camEase = easeOutExpo(clamp(lineElapsed / 0.42, 0, 1));
  const prevIdx = Math.max(0, activeIdx - 1);
  const virtualIdx = lerp(prevIdx, activeIdx, camEase);

  const lineGap = height * 0.16;
  const baseFont = Math.round(Math.min(width, height) * 0.058 * settings.fontSizeScale);

  // Pre-compute focused line word coordinates when Word Camera is active
  const focusedLine = lyrics[activeIdx];
  const focusedWords = focusedLine.text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
  const wt = computeWordTrackState(focusedWords, lineElapsed, lineDuration, focusedLine.words, focusedLine.time);
  let camFocusX = 0;
  let camFocusY = 0;

  ctx.save();
  ctx.font = `800 ${baseFont}px "${settings.font}", sans-serif`;
  const maxW = width * 0.78;
  const focusedWordCoords: { word: string; cx: number; cy: number; idx: number }[] = [];
  if (isWordCam) {
    const fRows: string[][] = [];
    let fCur: string[] = [];
    let fW = 0;
    for (const w of focusedWords) {
      const ww = ctx.measureText(w + ' ').width;
      if (fCur.length > 0 && fW + ww > maxW) {
        fRows.push(fCur);
        fCur = [w];
        fW = ww;
      } else {
        fCur.push(w);
        fW += ww;
      }
    }
    if (fCur.length > 0) fRows.push(fCur);
    const lh = baseFont * 1.15;
    const topY = -((fRows.length - 1) * lh) / 2;
    let wi = 0;
    fRows.forEach((rowWords, rIdx) => {
      const widths = rowWords.map((w) => ctx.measureText(w + ' ').width);
      const total = widths.reduce((a, b) => a + b, 0);
      let cx = -total / 2;
      rowWords.forEach((w, cIdx) => {
        focusedWordCoords.push({ word: w, cx: cx + widths[cIdx] / 2, cy: topY + rIdx * lh, idx: wi++ });
        cx += widths[cIdx];
      });
    });
    if (focusedWordCoords.length > 0) {
      const pC = focusedWordCoords[wt.prevWordIdx] ?? focusedWordCoords[0];
      const cC = focusedWordCoords[wt.activeWordIdx] ?? focusedWordCoords[0];
      camFocusX = lerp(pC.cx, cC.cx, wt.snapEase);
      camFocusY = lerp(pC.cy, cC.cy, wt.snapEase);
    }
  }
  ctx.restore();

  ctx.save();
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  const wordTilt = isWordCam ? (wt.activeWordIdx % 2 === 0 ? 1 : -1) * 0.025 * settings.motionIntensity : 0;
  ctx.rotate(
    Math.sin(input.time * 0.8) * 0.015 * settings.motionIntensity +
      wordTilt +
      (layer.rotation * Math.PI) / 180
  );
  const wordZoom = isWordCam ? 1.36 + (1 - wt.snapEase) * 0.14 * settings.motionIntensity : 1;
  const camBeatZoom = (1 + metrics.beatHit * 0.1 * zoomStr) * wordZoom;
  ctx.scale(layer.scale * camBeatZoom, layer.scale * camBeatZoom);
  if (isWordCam) {
    ctx.translate(-camFocusX * 0.9, -camFocusY * 0.9);
  }

  for (let i = Math.max(0, activeIdx - 3); i <= Math.min(lyrics.length - 1, activeIdx + 3); i++) {
    const dist = i - virtualIdx;
    const absDist = Math.abs(dist);
    const y = dist * lineGap;
    const scale =
      lerp(1.16, 0.76, clamp(absDist, 0, 1.6) / 1.6) *
      (i === activeIdx ? 1 + metrics.beatHit * 0.09 * zoomStr : 1);
    const alpha = clamp(1 - absDist * 0.36, 0.14, 1) * layer.opacity;

    ctx.save();
    ctx.translate(0, y);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    if (absDist > 0.35 && settings.motionBlur) {
      ctx.filter = `blur(${Math.min(8, absDist * 4.2).toFixed(1)}px)`;
    }

    const isFocused = i === activeIdx;
    ctx.font = `${isFocused ? 800 : 600} ${baseFont}px "${settings.font}", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (isFocused && isWordCam && focusedWordCoords.length > 0) {
      focusedWordCoords.forEach((wc) => {
        const isAct = wc.idx === wt.activeWordIdx;
        ctx.save();
        ctx.translate(wc.cx, wc.cy);
        ctx.scale(isAct ? 1.12 : 0.95, isAct ? 1.12 : 0.95);
        ctx.globalAlpha = (isAct ? 1 : 0.36) * alpha;
        if (isAct && settings.longShadow) {
          ctx.fillStyle = palette.accent;
          ctx.fillText(wc.word, 4, 5);
        }
        ctx.fillStyle = isAct ? palette.textOnDark : 'rgba(255,255,255,0.72)';
        ctx.fillText(wc.word, 0, 0);
        ctx.restore();
      });
    } else {
      const words = lyrics[i].text.replace(/\*/g, '').split(/\s+/);
      const wrapped: string[] = [];
      let cur = '';
      for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(test).width > maxW && cur) {
          wrapped.push(cur);
          cur = w;
        } else {
          cur = test;
        }
      }
      if (cur) wrapped.push(cur);

      const lh = baseFont * 1.15;
      const topY = -((wrapped.length - 1) * lh) / 2;

      wrapped.forEach((rowText, rIdx) => {
        const ry = topY + rIdx * lh;
        if (isFocused && settings.longShadow) {
          ctx.fillStyle = palette.accent;
          ctx.fillText(rowText, 4, ry + 5);
        }
        ctx.fillStyle = isFocused ? palette.textOnDark : 'rgba(255,255,255,0.65)';
        ctx.fillText(rowText, 0, ry);
      });
    }

    ctx.restore();
  }

  ctx.restore();
}

function renderThresholdGlitchLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const zoomStr = settings.beatZoomStrength;
  const isWordCam = settings.cameraMode === 'word';

  const words = line.text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
  const wt = computeWordTrackState(words, lineElapsed, lineDuration, line.words, line.time);

  const isInvertFlash =
    lineElapsed < 0.09 || (isWordCam && wt.wordElapsed < 0.07) || metrics.beatHit > 0.7;
  const fg = isInvertFlash ? palette.textOnLight : palette.textOnDark;

  const offCtx = ensureOffscreen(width, height);
  const drawTarget = offCtx ?? ctx;

  drawTarget.clearRect(0, 0, width, height);

  const baseFont = Math.round(Math.min(width, height) * 0.11 * settings.fontSizeScale);
  drawTarget.font = `800 ${baseFont}px "${settings.font}", sans-serif`;
  drawTarget.textAlign = 'center';
  drawTarget.textBaseline = 'middle';

  const maxW = width * 0.82;
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curW = 0;
  for (const w of words) {
    const ww = drawTarget.measureText(w + ' ').width;
    if (curRow.length > 0 && curW + ww > maxW) {
      rows.push(curRow);
      curRow = [w];
      curW = ww;
    } else {
      curRow.push(w);
      curW += ww;
    }
  }
  if (curRow.length > 0) rows.push(curRow);

  const lh = baseFont * 1.05;
  const topY = -((rows.length - 1) * lh) / 2;

  const wordCoords: { word: string; cx: number; cy: number; idx: number }[] = [];
  let wi = 0;
  rows.forEach((rWords, rIdx) => {
    const widths = rWords.map((w) => drawTarget.measureText(w + ' ').width);
    const total = widths.reduce((a, b) => a + b, 0);
    let cx = -total / 2;
    rWords.forEach((w, cIdx) => {
      wordCoords.push({ word: w, cx: cx + widths[cIdx] / 2, cy: topY + rIdx * lh, idx: wi++ });
      cx += widths[cIdx];
    });
  });

  const punch = isWordCam ? wt.snapEase : easeOutExpo(clamp(lineElapsed / 0.18, 0, 1));
  const wordZoom = isWordCam ? 1.44 : 1.0;
  const scaleX = lerp(1.75, 1.0, punch) * wordZoom * (1 + metrics.beatHit * 0.18 * zoomStr) * layer.scale;
  const scaleY = lerp(0.62, 1.0, punch) * wordZoom * (1 + metrics.beatHit * 0.1 * zoomStr) * layer.scale;

  let camFocusX = 0;
  let camFocusY = 0;
  if (isWordCam && wordCoords.length > 0) {
    const pC = wordCoords[wt.prevWordIdx] ?? wordCoords[0];
    const cC = wordCoords[wt.activeWordIdx] ?? wordCoords[0];
    camFocusX = lerp(pC.cx, cC.cx, wt.snapEase);
    camFocusY = lerp(pC.cy, cC.cy, wt.snapEase);
  }

  drawTarget.save();
  drawTarget.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  drawTarget.rotate((layer.rotation * Math.PI) / 180);
  drawTarget.scale(scaleX, scaleY);
  if (isWordCam) {
    drawTarget.translate(-camFocusX, -camFocusY);
  }

  wordCoords.forEach((wc) => {
    const isAct = !isWordCam || wc.idx === wt.activeWordIdx;
    drawTarget.save();
    drawTarget.globalAlpha = isAct ? 1 : 0.32;
    drawTarget.fillStyle = palette.accent;
    drawTarget.fillText(wc.word, wc.cx + 10 * settings.motionIntensity, wc.cy - 5);
    drawTarget.fillStyle = fg;
    drawTarget.fillText(wc.word, wc.cx, wc.cy);
    drawTarget.restore();
  });

  drawTarget.restore();

  if (offCtx && offscreenCanvas) {
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    const wordGlitch = isWordCam && wt.wordElapsed < 0.14 ? 1 - wt.wordElapsed / 0.14 : 0;
    const glitchAmount =
      Math.max(
        lineElapsed < 0.22 ? 1 - lineElapsed / 0.22 : metrics.beatHit * 0.85,
        wordGlitch
      ) * settings.motionIntensity;
    if (glitchAmount > 0.05) {
      const slices = 14;
      const sliceH = Math.ceil(height / slices);
      for (let s = 0; s < slices; s++) {
        const sy = s * sliceH;
        const n = hash(activeIdx * 31 + s + Math.floor(input.time * 24));
        const shift = (n - 0.5) * width * 0.18 * glitchAmount;
        ctx.drawImage(offscreenCanvas, 0, sy, width, sliceH, shift, sy, width, sliceH);
      }
    } else {
      ctx.drawImage(offscreenCanvas, 0, 0);
    }
    ctx.restore();
  }
}

interface CodeToken {
  text: string;
  color: string;
}

function buildCodeTokensForLine(text: string, idx: number, time: number): CodeToken[] {
  const safeText = stripEmphasisMarkers(text).replace(/"/g, "'");
  const mm = String(Math.floor(time / 60)).padStart(2, '0');
  const ss = String(Math.floor(time % 60)).padStart(2, '0');
  const pattern = idx % 6;

  const cTag = '#4ADE80'; // emerald green tags & identifiers
  const cKey = '#FB923C'; // warm orange keywords & comments
  const cStr = '#F8FAFC'; // crisp white lyric string
  const cDim = '#64748B'; // subtle punctuation
  const cAttr = '#A3E635'; // lime accent

  switch (pattern) {
    case 0:
      return [
        { text: '<p ', color: cTag },
        { text: 'style=', color: cKey },
        { text: '"color:orange;"', color: cAttr },
        { text: '>', color: cTag },
        { text: safeText, color: cStr },
        { text: '</p>', color: cTag },
      ];
    case 1:
      return [
        { text: 'const ', color: cKey },
        { text: `verse_${idx + 1}`, color: cTag },
        { text: ' = ', color: cDim },
        { text: `"${safeText}"`, color: cStr },
        { text: ';', color: cDim },
      ];
    case 2:
      return [
        { text: 'self.', color: cTag },
        { text: 'lyrics', color: cAttr },
        { text: ' = ', color: cDim },
        { text: 'observable(', color: cKey },
        { text: `"${safeText}"`, color: cStr },
        { text: ');', color: cDim },
      ];
    case 3:
      return [
        { text: `<span data-t="${mm}:${ss}">`, color: cTag },
        { text: safeText, color: cStr },
        { text: '</span>', color: cTag },
      ];
    case 4:
      return [
        { text: 'await ', color: cKey },
        { text: 'track.emit(', color: cTag },
        { text: `"${safeText}"`, color: cStr },
        { text: ', { sync: true });', color: cDim },
      ];
    default:
      return [
        { text: `// [${mm}:${ss}] `, color: cKey },
        { text: 'return ', color: cTag },
        { text: `"${safeText}"`, color: cStr },
        { text: ';', color: cDim },
      ];
  }
}

function buildFillerCodeLine(seed: number): CodeToken[] {
  const cTag = '#22C55E';
  const cKey = '#D97706';
  const cDim = '#475569';
  const samples: CodeToken[][] = [
    [
      { text: '// Non-persisted property ', color: cKey },
      { text: 'function syncFrame(data) {', color: cTag },
    ],
    [
      { text: '  var self = this; ', color: cTag },
      { text: '<html>', color: cKey },
      { text: ' <errorMessage = ko.observable();>', color: cDim },
    ],
    [
      { text: '  <body style="background-color:yellowgreen;">', color: cTag },
      { text: '  data = dta }}', color: cDim },
    ],
    [
      { text: '  self.items = ', color: cTag },
      { text: 'ko.observableArray(data.text);', color: cKey },
    ],
    [
      { text: '  // while the text runs across the monitor', color: cKey },
    ],
  ];
  return samples[Math.abs(seed) % samples.length];
}

function renderCodeRainLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const zoomStr = settings.beatZoomStrength;
  const isPortrait = height > width;

  // Smooth vertical camera tracking to current active lyric line
  const scrollEase = easeOutExpo(clamp(lineElapsed / 0.35, 0, 1));
  const prevIdx = Math.max(0, activeIdx - 1);
  const virtualIdx = lerp(prevIdx, activeIdx, scrollEase);

  const fontSize = Math.round(
    Math.min(width, height) * (isPortrait ? 0.036 : 0.038) * settings.fontSizeScale
  );
  const lineH = fontSize * 1.72;
  const beatZoom = 1 + metrics.beatHit * 0.075 * zoomStr;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);

  // Macro-lens 3D tilted monitor perspective that smoothly evolves angle & zoom per scene
  const codeShotFrom = activeIdx % 4;
  const codeShotTo = (activeIdx + 1) % 4;
  const codeAngles = [-0.065, 0.04, -0.035, 0.055];
  const codeZooms = [0.98, 1.14, 1.02, 1.18];
  const codeProg = clamp(lineElapsed / Math.max(0.5, lineDuration), 0, 1);
  const codeEase = codeProg * codeProg * (3 - 2 * codeProg);

  const dynTilt = lerp(codeAngles[codeShotFrom], codeAngles[codeShotTo], codeEase) * settings.motionIntensity;
  const isWordCam = settings.cameraMode === 'word' && activeIdx >= 0 && activeIdx < lyrics.length;
  const activeLineObj = activeIdx >= 0 && activeIdx < lyrics.length ? lyrics[activeIdx] : null;
  const activeLyricClean = activeLineObj ? stripEmphasisMarkers(activeLineObj.text).replace(/"/g, "'") : '';
  const activeCleanWords = activeLyricClean ? activeLyricClean.split(/\s+/).filter(Boolean) : [];
  const wt = computeWordTrackState(
    activeCleanWords,
    lineElapsed,
    lineDuration,
    activeLineObj?.words,
    activeLineObj?.time ?? 0
  );
  const dynZoom = isWordCam
    ? 1.34 + (1 - wt.snapEase) * 0.14 * settings.motionIntensity
    : lerp(codeZooms[codeShotFrom], codeZooms[codeShotTo], codeEase);

  const tilt = dynTilt + (layer.rotation * Math.PI) / 180;
  ctx.rotate(tilt);
  ctx.transform(1, -0.03 * settings.motionIntensity, -0.05 * settings.motionIntensity, 1, 0, 0);
  ctx.scale(layer.scale * beatZoom * dynZoom, layer.scale * beatZoom * dynZoom);

  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const startX = -width * (isPortrait ? 0.41 : 0.44);

  // Typing count for the active code line (word-by-word music mode vs classic smooth flow)
  const isWordTyping = settings.typingMode === 'word';
  const flowTypeDur = Math.min(Math.max(0.55, lineDuration * 0.65), 1.6);
  let activeVisibleChars = 1;
  let activeCursorWidth = 0;
  let camFollowX = 0;
  if (activeLineObj) {
    const activeTokens = buildCodeTokensForLine(activeLineObj.text, activeIdx, activeLineObj.time);
    const fullStr = activeTokens.map((t) => t.text).join('');
    const fullLen = fullStr.length;
    const lyricStartIdx = Math.max(0, fullStr.indexOf(activeLyricClean));
    const lyricEndIdx = lyricStartIdx + activeLyricClean.length;

    if (isWordTyping) {
      const lyricTypedChars = computeWordTypedCharCount(activeLyricClean, wt, metrics.energy);
      const isLastWordDone =
        wt.activeWordIdx >= activeCleanWords.length - 1 &&
        wt.wordElapsed >= wt.wordDuration * 0.72;
      activeVisibleChars = isLastWordDone
        ? fullLen
        : Math.min(lyricEndIdx, lyricStartIdx + lyricTypedChars);
    } else {
      activeVisibleChars = Math.max(1, Math.floor(clamp(lineElapsed / flowTypeDur, 0, 1) * fullLen));
    }

    const typedStr = fullStr.slice(0, activeVisibleChars);
    activeCursorWidth = ctx.measureText(typedStr).width;

    if (isWordCam) {
      // Lock camera smoothly onto the active word (or live typing cursor in word-typing mode)
      const prefixW = ctx.measureText(fullStr.slice(0, lyricStartIdx)).width;
      const wordCenters: number[] = [];
      let wCursor = prefixW;
      for (const w of activeCleanWords) {
        const ww = ctx.measureText(w + ' ').width;
        wordCenters.push(wCursor + ww * 0.48);
        wCursor += ww;
      }
      const prevCX = wordCenters[wt.prevWordIdx] ?? activeCursorWidth;
      const curCX = wordCenters[wt.activeWordIdx] ?? activeCursorWidth;
      const targetWordX = isWordTyping ? Math.max(curCX, activeCursorWidth - fontSize * 1.4) : curCX;
      const targetLocalX = lerp(prevCX, targetWordX, wt.snapEase);
      camFollowX = -(startX + targetLocalX);
    } else {
      const maxSafeW = width * (isPortrait ? 0.72 : 0.78);
      camFollowX = activeCursorWidth > maxSafeW ? -(activeCursorWidth - maxSafeW) : 0;
    }
  }

  // Render context lines around the active lyric line (-5 .. +5)
  const minOffset = -5;
  const maxOffset = 5;

  for (let offset = minOffset; offset <= maxOffset; offset++) {
    const idx = activeIdx + offset;
    const visualDist = idx - virtualIdx;
    const absDist = Math.abs(visualDist);
    const y = visualDist * lineH;

    let tokens: CodeToken[];
    if (idx >= 0 && idx < lyrics.length) {
      tokens = buildCodeTokensForLine(lyrics[idx].text, idx, lyrics[idx].time);
    } else {
      tokens = buildFillerCodeLine(idx + 100);
    }

    const isFocused = idx === activeIdx;
    const fullStrLen = tokens.reduce((sum, t) => sum + t.text.length, 0);
    const visibleChars = isFocused
      ? activeVisibleChars
      : idx < activeIdx
        ? fullStrLen
        : Math.floor(fullStrLen * 0.85);

    const alpha = isFocused ? 1 : clamp(0.68 - absDist * 0.14, 0.12, 0.68);

    ctx.save();
    ctx.globalAlpha = alpha * layer.opacity;

    // Shallow depth-of-field blur on far top/bottom lines like a real macro camera lens
    if (!isFocused && absDist > 1.05 && settings.motionBlur) {
      ctx.filter = `blur(${Math.min(5.5, (absDist - 0.8) * 1.45).toFixed(1)}px)`;
    }

    const rowBaseX = startX + (isFocused ? camFollowX : camFollowX * 0.35);

    // Subtle active-line highlight bar in the IDE
    if (isFocused) {
      ctx.fillStyle = 'rgba(74, 222, 128, 0.08)';
      ctx.fillRect(rowBaseX - 24, y - lineH * 0.48, Math.max(width * 0.96, activeCursorWidth + 180), lineH * 0.96);
      ctx.fillStyle = '#4ADE80';
      ctx.fillRect(rowBaseX - 24, y - lineH * 0.48, 4, lineH * 0.96);
    }

    // Line number gutter
    const lineNum = String(Math.max(1, idx + 12)).padStart(2, '0');
    ctx.fillStyle = isFocused ? '#94A3B8' : '#334155';
    ctx.fillText(lineNum, rowBaseX - fontSize * 2.1, y);

    // Draw syntax-highlighted tokens with typewriter clipping
    let cursorX = rowBaseX;
    let remaining = visibleChars;
    for (const tok of tokens) {
      if (remaining <= 0) break;
      const chunk = tok.text.slice(0, remaining);
      remaining -= chunk.length;

      // Wrap gracefully onto next sub-offset only if extremely long, otherwise keep crisp scrolling code look
      ctx.fillStyle = tok.color;
      ctx.fillText(chunk, cursorX, y);
      cursorX += ctx.measureText(chunk).width;
    }

    // Blinking terminal cursor on active line
    if (isFocused) {
      const isActivelyTyping = isWordTyping
        ? wt.wordElapsed < wt.wordDuration * 0.75
        : lineElapsed < flowTypeDur;
      const blinkOn = Math.floor(input.time * 4) % 2 === 0 || isActivelyTyping;
      if (blinkOn) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(cursorX + 3, y - fontSize * 0.55, Math.max(4, fontSize * 0.45), fontSize * 1.1);
      }
    }

    ctx.restore();
  }

  ctx.restore();

  // Top & bottom dark macro vignette fade (softened when user sets custom video/GIF/photo background)
  const hasBgMedia = hasCustomBackgroundMedia(input.layers);
  const fadeAlpha = hasBgMedia ? 0.45 : 0.96;
  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.26);
  topGrad.addColorStop(0, `rgba(4, 5, 8, ${fadeAlpha})`);
  topGrad.addColorStop(1, 'rgba(4, 5, 8, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.26);

  const botGrad = ctx.createLinearGradient(0, height * 0.74, 0, height);
  botGrad.addColorStop(0, 'rgba(4, 5, 8, 0)');
  botGrad.addColorStop(1, `rgba(4, 5, 8, ${fadeAlpha})`);
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.74, width, height * 0.26);
}

interface CameraPose {
  zoom: number;
  panX: number; // fraction of width
  tilt: number; // radians
  yBias: number; // fraction of height offset from active lyric
}

// 7 chained smooth cinematic camera poses tuned to keep the Spotify UI and lyrics cleanly framed
const SPOTIFY_KEYFRAME_POSES: CameraPose[] = [
  { zoom: 1.0, panX: 0.014, tilt: -0.01, yBias: 0 },      // 0: clean balanced center-left
  { zoom: 1.12, panX: -0.02, tilt: -0.016, yBias: 0 },    // 1: gentle push-in
  { zoom: 0.97, panX: 0.01, tilt: 0.018, yBias: -0.02 },  // 2: calm pull-back reveal
  { zoom: 1.16, panX: -0.024, tilt: -0.01, yBias: 0.01 }, // 3: close-up lyric focus
  { zoom: 1.06, panX: 0.022, tilt: 0.022, yBias: 0 },     // 4: soft diagonal sweep
  { zoom: 0.94, panX: 0, tilt: -0.008, yBias: -0.1 },     // 5: subtle glance toward album art
  { zoom: 1.1, panX: 0.012, tilt: 0.012, yBias: 0.005 },  // 6: return centered
];

function fitCanvasTextEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out + '...').width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + '...';
}

function renderSpotifyLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, time, duration, lyrics, layers, settings, metrics, imageCache, gifCache } = input;
  const isPortrait = height >= width;
  const u = Math.min(width, height);
  const spotifyGreen = '#1DB954';

  // Find cover artwork from the Spotify cover layer or first visible image layer (supports animated GIF too)
  const coverLayer =
    layers.find((l) => l.id === 'img-spotify-cover' && l.visible) ??
    layers.find((l) => l.type === 'image' && l.visible);
  const coverGif = coverLayer?.assetSrc ? gifCache?.get(coverLayer.assetSrc) : undefined;
  const coverGifFrame = coverGif
    ? getGifFrameAtTime(coverGif, Math.max(0, time - (coverLayer?.startTime ?? 0)), coverLayer?.playbackSpeed ?? 1)
    : null;
  const coverImg = coverLayer?.assetSrc ? imageCache.get(coverLayer.assetSrc) : undefined;
  const coverDrawable: CanvasImageSource | null =
    coverGifFrame && coverGifFrame.width > 0
      ? coverGifFrame
      : coverImg && coverImg.complete && coverImg.naturalWidth > 0
        ? coverImg
        : null;
  const coverSrcW = coverGifFrame && coverGifFrame.width > 0 ? coverGifFrame.width : coverImg?.naturalWidth ?? 0;
  const coverSrcH = coverGifFrame && coverGifFrame.height > 0 ? coverGifFrame.height : coverImg?.naturalHeight ?? 0;

  // Ambient blurred album backdrop (adapts cleanly when user supplies a custom background video/GIF/photo)
  const hasBgMedia = hasCustomBackgroundMedia(layers);
  ctx.save();
  if (!hasBgMedia) {
    ctx.fillStyle = '#101114';
    ctx.fillRect(0, 0, width, height);
    if (coverDrawable && coverSrcW > 0 && coverSrcH > 0) {
      ctx.globalAlpha = 0.36;
      ctx.filter = `blur(${Math.round(u * 0.08)}px)`;
      const bgScale = Math.max(width / coverSrcW, height / coverSrcH) * 1.25;
      const bw = coverSrcW * bgScale;
      const bh = coverSrcH * bgScale;
      ctx.drawImage(coverDrawable, (width - bw) / 2, (height - bh) / 2, bw, bh);
      ctx.filter = 'none';
    }
  }
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, hasBgMedia ? 'rgba(12, 12, 16, 0.28)' : 'rgba(18, 19, 24, 0.45)');
  grad.addColorStop(0.55, hasBgMedia ? 'rgba(10, 10, 14, 0.46)' : 'rgba(14, 15, 19, 0.80)');
  grad.addColorStop(1, hasBgMedia ? 'rgba(8, 8, 12, 0.68)' : 'rgba(10, 10, 12, 0.96)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Continuous chained camera choreography
  const safeIdx = Math.max(0, activeIdx);
  const lineProg = clamp(lineElapsed / Math.max(0.45, lineDuration), 0, 1);
  const smoothStep = (t: number) => t * t * (3 - 2 * t);
  const easeInOutCubic = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const lineTransition = smoothStep(clamp(lineElapsed / 0.52, 0, 1));
  const prevIdx = Math.max(0, safeIdx - 1);

  const poseCount = SPOTIFY_KEYFRAME_POSES.length;
  const poseFrom = SPOTIFY_KEYFRAME_POSES[safeIdx % poseCount];
  const poseTo = SPOTIFY_KEYFRAME_POSES[(safeIdx + 1) % poseCount];
  const shotEase = easeInOutCubic(lineProg);

  const motionScale = settings.motionIntensity;
  const beatZoom = 1 + metrics.beatHit * 0.036 * settings.beatZoomStrength;

  // Gentle organic handheld drift
  const driftX = (Math.sin(time * 0.63) * 0.0045 + Math.sin(time * 1.37) * 0.002) * width * motionScale;
  const driftY = (Math.cos(time * 0.51) * 0.0035 + Math.sin(time * 1.13) * 0.0015) * height * motionScale;
  const driftTilt = (Math.sin(time * 0.45) * 0.004 + Math.cos(time * 1.03) * 0.002) * motionScale;

  const baseZoom =
    activeIdx < 0
      ? 0.98 + Math.sin(time * 0.8) * 0.012
      : lerp(1.0, lerp(poseFrom.zoom, poseTo.zoom, shotEase), clamp(motionScale, 0.25, 1.2));
  const camZoom = baseZoom * beatZoom * layer.scale;

  const panX =
    activeIdx < 0
      ? driftX
      : lerp(poseFrom.panX, poseTo.panX, shotEase) * width * motionScale + driftX;

  const tilt =
    activeIdx < 0
      ? driftTilt + (layer.rotation * Math.PI) / 180
      : lerp(poseFrom.tilt, poseTo.tilt, shotEase) * motionScale + driftTilt + (layer.rotation * Math.PI) / 180;

  const yBias =
    activeIdx < 0 ? 0 : lerp(poseFrom.yBias, poseTo.yBias, shotEase) * height * motionScale;

  // === 100% PROPORTIONAL SPOTIFY LAYOUT METRICS (scales cleanly from 360px preview to 1080p60 export) ===
  const cardW = isPortrait ? width * 0.84 : Math.min(width * 0.64, height * 1.05);
  const leftX = -cardW / 2;
  const cardPadX = Math.round(u * 0.045);
  const contentMaxW = cardW - cardPadX * 2;

  const topChromeY = -height * 0.44;
  const coverSize = isPortrait ? cardW * 0.58 : u * 0.30;
  const coverY = topChromeY + u * 0.068;

  const titleFont = Math.max(12, Math.round(u * 0.046));
  const artistFont = Math.max(10, Math.round(titleFont * 0.64));
  const metaY = isPortrait ? coverY + coverSize + u * 0.056 : coverY + coverSize * 0.34;
  const metaX = isPortrait ? leftX : leftX + coverSize + u * 0.045;

  const barY = isPortrait ? metaY + titleFont * 1.95 : coverY + coverSize + u * 0.05;
  const barH = Math.max(3, Math.round(u * 0.0065));
  const knobR = Math.max(4, Math.round(u * 0.011));
  const tcFont = Math.max(9, Math.round(u * 0.021));
  const tcY = barY + barH + Math.round(u * 0.028);

  const playR = Math.max(12, Math.round(u * 0.042));
  const ctrlY = tcY + playR + Math.round(u * 0.032);

  // Lyrics Card sits cleanly BELOW player controls with zero overlap
  const cardTop = ctrlY + playR + Math.round(u * 0.052);
  const cardHeaderH = Math.round(u * 0.088);
  const lyricsInnerTop = cardTop + cardHeaderH + Math.round(u * 0.025);

  const baseFont = Math.max(13, Math.round(u * (isPortrait ? 0.052 : 0.048) * settings.fontSizeScale));
  const subLh = baseFont * 1.24;
  const lineBlockGap = Math.round(baseFont * 0.72);

  // Pre-wrap ALL lyrics and compute exact cumulative Y centers so multi-line lyrics NEVER overlap!
  interface WrappedSpotifyLine {
    words: ReturnType<typeof parseEmphasisWords>;
    rows: ReturnType<typeof parseEmphasisWords>[];
    centerY: number;
    height: number;
  }

  ctx.save();
  ctx.font = `800 ${baseFont}px "Plus Jakarta Sans", sans-serif`;
  const wrappedLines: WrappedSpotifyLine[] = [];
  let cursorY = lyricsInnerTop;

  for (let i = 0; i < lyrics.length; i++) {
    const words = parseEmphasisWords(lyrics[i].text);
    const rows: ReturnType<typeof parseEmphasisWords>[] = [];
    let curRow: ReturnType<typeof parseEmphasisWords> = [];
    let curW = 0;
    for (const w of words) {
      const ww = ctx.measureText(w.text + ' ').width;
      if (curRow.length > 0 && curW + ww > contentMaxW) {
        rows.push(curRow);
        curRow = [w];
        curW = ww;
      } else {
        curRow.push(w);
        curW += ww;
      }
    }
    if (curRow.length > 0) rows.push(curRow);
    const blockH = Math.max(1, rows.length) * subLh;
    const centerY = cursorY + blockH / 2;
    wrappedLines.push({ words, rows, centerY, height: blockH });
    cursorY += blockH + lineBlockGap;
  }

  const totalLyricsH = Math.max(height * 0.62, cursorY - cardTop + Math.round(u * 0.14));

  // Compute smooth virtual vertical target between previous and active wrapped line
  const prevLineY = wrappedLines[prevIdx]?.centerY ?? lyricsInnerTop;
  const curLineY = wrappedLines[safeIdx]?.centerY ?? lyricsInnerTop;
  const smoothLineY = activeIdx < 0 ? coverY + coverSize * 0.6 : lerp(prevLineY, curLineY, lineTransition);

  // Word-level tracking for Per Kata camera and Ketik Per Kata animation
  const isWordCam = settings.cameraMode === 'word' && activeIdx >= 0 && activeIdx < lyrics.length;
  const isWordTyping = settings.typingMode === 'word' && activeIdx >= 0 && activeIdx < lyrics.length;
  let spotifyWordCamWorldX = 0;
  let spotifyWordCamWorldY = smoothLineY;
  let spotifyWordWt: WordTrackState | null = null;

  if ((isWordCam || isWordTyping) && activeIdx >= 0 && wrappedLines[activeIdx]) {
    const activeWrap = wrappedLines[activeIdx];
    spotifyWordWt = computeWordTrackState(
      activeWrap.words.map((w) => w.text),
      lineElapsed,
      lineDuration,
      lyrics[activeIdx].words,
      lyrics[activeIdx].time
    );

    if (isWordCam) {
      const topSubY = -((activeWrap.rows.length - 1) * subLh) / 2;
      const wordCenters: { x: number; y: number }[] = [];
      activeWrap.rows.forEach((rowWords, rIdx) => {
        let wx = 0;
        const wy = topSubY + rIdx * subLh;
        rowWords.forEach((wordObj) => {
          const ww = ctx.measureText(wordObj.text + ' ').width;
          const wordOnlyW = ctx.measureText(wordObj.text).width;
          wordCenters.push({
            x: leftX + cardPadX + wx + wordOnlyW * 0.5,
            y: smoothLineY + wy,
          });
          wx += ww;
        });
      });

      if (wordCenters.length > 0) {
        const prevC = wordCenters[spotifyWordWt.prevWordIdx] ?? wordCenters[0];
        const curC = wordCenters[spotifyWordWt.activeWordIdx] ?? wordCenters[0];
        // Clamp horizontal camera shift so edges of the Spotify card stay comfortably visible
        const rawWordX = lerp(prevC.x, curC.x, spotifyWordWt.snapEase);
        spotifyWordCamWorldX = clamp(rawWordX * 0.55, -cardW * 0.22, cardW * 0.22);
        spotifyWordCamWorldY = lerp(prevC.y, curC.y, spotifyWordWt.snapEase);
      }
    }
  }
  ctx.restore();

  // Target world coordinates for camera lock
  const activeWorldX = isWordCam ? spotifyWordCamWorldX : 0;
  const activeWorldY =
    activeIdx < 0
      ? coverY + coverSize * 0.62
      : isWordCam
        ? spotifyWordCamWorldY
        : smoothLineY + yBias;

  const finalZoom =
    isWordCam && spotifyWordWt
      ? (1.24 + (1 - spotifyWordWt.snapEase) * 0.08 * motionScale) * beatZoom * layer.scale
      : camZoom;
  const finalTilt =
    isWordCam && spotifyWordWt
      ? lerp(
          (spotifyWordWt.prevWordIdx % 2 === 0 ? 1 : -1) * 0.015 * motionScale,
          (spotifyWordWt.activeWordIdx % 2 === 0 ? 1 : -1) * 0.015 * motionScale,
          spotifyWordWt.snapEase
        ) +
        driftTilt * 0.5 +
        (layer.rotation * Math.PI) / 180
      : tilt;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(
    width / 2 + layer.x * width + (isWordCam ? driftX * 0.45 : panX),
    height / 2 + layer.y * height + driftY
  );
  ctx.rotate(finalTilt);
  ctx.scale(finalZoom, finalZoom);
  ctx.translate(-activeWorldX, -activeWorldY);

  // === TOP SPOTIFY CHROME BAR (Down Chevron | NOW PLAYING | Menu Dots) ===
  ctx.save();
  const chromeFont = Math.max(8, Math.round(u * 0.018));
  const chevSize = Math.max(5, Math.round(u * 0.014));
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.lineWidth = Math.max(1.5, u * 0.0035);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(leftX, topChromeY - chevSize * 0.3);
  ctx.lineTo(leftX + chevSize * 0.75, topChromeY + chevSize * 0.4);
  ctx.lineTo(leftX + chevSize * 1.5, topChromeY - chevSize * 0.3);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = `700 ${chromeFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText('NOW PLAYING', 0, topChromeY);

  // 3 menu dots on right
  const dotR = Math.max(1.4, u * 0.0034);
  const dotGap = dotR * 3.2;
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  for (let d = 0; d < 3; d++) {
    ctx.beginPath();
    ctx.arc(leftX + cardW - d * dotGap, topChromeY, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // === TOP PLAYER HEADER (Album Cover + Title + Verified Badge + Scrubber + Transport) ===
  ctx.save();
  const coverX = isPortrait ? -coverSize / 2 : leftX;
  const coverRadius = Math.max(8, Math.round(u * 0.022));

  // Soft elevation shadow under album art
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.52)';
  ctx.shadowBlur = Math.round(u * 0.055);
  ctx.shadowOffsetY = Math.round(u * 0.022);
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, coverRadius);
  ctx.fillStyle = '#1d1e24';
  ctx.fill();
  ctx.restore();

  // Album artwork clipped cleanly
  ctx.save();
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, coverRadius);
  ctx.clip();
  if (coverDrawable && coverSrcW > 0 && coverSrcH > 0) {
    drawCroppedMedia(
      ctx,
      coverDrawable,
      coverSrcW,
      coverSrcH,
      coverX,
      coverY,
      coverSize,
      coverSize,
      coverLayer?.cropZoom ?? 1,
      coverLayer?.cropX ?? 0,
      coverLayer?.cropY ?? 0,
      false
    );
  } else {
    ctx.fillStyle = '#18181B';
    ctx.fillRect(coverX, coverY, coverSize, coverSize);
    ctx.fillStyle = spotifyGreen;
    ctx.beginPath();
    ctx.arc(coverX + coverSize / 2, coverY + coverSize / 2, coverSize * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Subtle crisp rim on cover art
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, coverRadius);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = Math.max(1, u * 0.0018);
  ctx.stroke();

  // Track Title, Artist & Green Saved Check Badge (with safe ellipsis so text never overlaps badge)
  const badgeR = Math.max(7, Math.round(titleFont * 0.36));
  const badgeX = leftX + cardW - badgeR;
  const badgeY = metaY + titleFont * 0.32;
  const metaMaxW = Math.max(40, badgeX - badgeR - metaX - u * 0.025);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(fitCanvasTextEllipsis(ctx, settings.title || 'Untitled', metaMaxW), metaX, metaY);

  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = `500 ${artistFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(
    fitCanvasTextEllipsis(ctx, settings.artist || 'Artist', metaMaxW),
    metaX,
    metaY + titleFont * 0.92
  );

  // Green saved check circle
  ctx.beginPath();
  ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = spotifyGreen;
  ctx.fill();
  ctx.strokeStyle = '#09090B';
  ctx.lineWidth = Math.max(1.8, badgeR * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(badgeX - badgeR * 0.4, badgeY + badgeR * 0.02);
  ctx.lineTo(badgeX - badgeR * 0.1, badgeY + badgeR * 0.32);
  ctx.lineTo(badgeX + badgeR * 0.42, badgeY - badgeR * 0.28);
  ctx.stroke();

  // Slim Progress Bar + Scrubber Knob
  const prog = clamp(time / Math.max(1, duration), 0, 1);
  drawRoundedRect(ctx, leftX, barY, cardW, barH, barH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fill();
  drawRoundedRect(ctx, leftX, barY, Math.max(barH, cardW * prog), barH, barH / 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(leftX + cardW * prog, barY + barH / 2, knobR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Proportional Timestamps
  ctx.font = `600 ${tcFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  const curMin = Math.floor(time / 60);
  const curSec = Math.floor(time % 60);
  const durMin = Math.floor(duration / 60);
  const durSec = Math.floor(duration % 60);
  ctx.textAlign = 'left';
  ctx.fillText(`${curMin}:${String(curSec).padStart(2, '0')}`, leftX, tcY);
  ctx.textAlign = 'right';
  ctx.fillText(`${durMin}:${String(durSec).padStart(2, '0')}`, leftX + cardW, tcY);

  // Authentic Proportional Transport Controls (Shuffle | Prev | Play/Pause Circle | Next | Repeat)
  ctx.beginPath();
  ctx.arc(0, ctrlY, playR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.fillStyle = '#101114';
  const pw = Math.max(3, playR * 0.18);
  const ph = playR * 0.66;
  ctx.fillRect(-pw * 1.45, ctrlY - ph / 2, pw, ph);
  ctx.fillRect(pw * 0.45, ctrlY - ph / 2, pw, ph);

  const skipDist = playR * 2.25;
  const triH = playR * 0.44;
  const triW = playR * 0.52;
  const barW = Math.max(2, playR * 0.12);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';

  // Prev button
  ctx.beginPath();
  ctx.moveTo(-skipDist - triW * 0.4, ctrlY);
  ctx.lineTo(-skipDist + triW * 0.6, ctrlY - triH);
  ctx.lineTo(-skipDist + triW * 0.6, ctrlY + triH);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-skipDist - triW * 0.4 - barW, ctrlY - triH, barW, triH * 2);

  // Next button
  ctx.beginPath();
  ctx.moveTo(skipDist + triW * 0.4, ctrlY);
  ctx.lineTo(skipDist - triW * 0.6, ctrlY - triH);
  ctx.lineTo(skipDist - triW * 0.6, ctrlY + triH);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(skipDist + triW * 0.4, ctrlY - triH, barW, triH * 2);

  // Subtle Shuffle (left) & Repeat (right) strokes matching Spotify mobile
  const edgeDist = cardW * 0.44;
  const iconR = playR * 0.34;
  ctx.strokeStyle = spotifyGreen;
  ctx.lineWidth = Math.max(1.5, u * 0.0034);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-edgeDist - iconR, ctrlY - iconR * 0.6);
  ctx.lineTo(-edgeDist + iconR, ctrlY + iconR * 0.6);
  ctx.moveTo(-edgeDist - iconR, ctrlY + iconR * 0.6);
  ctx.lineTo(-edgeDist + iconR, ctrlY - iconR * 0.6);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.58)';
  drawRoundedRect(ctx, edgeDist - iconR, ctrlY - iconR * 0.65, iconR * 2, iconR * 1.3, iconR * 0.55);
  ctx.stroke();
  ctx.restore();

  // === SPOTIFY LYRICS CARD ===
  const cardRadius = Math.max(12, Math.round(u * 0.032));
  drawRoundedRect(ctx, leftX, cardTop, cardW, totalLyricsH, cardRadius);
  ctx.fillStyle = hasBgMedia ? 'rgba(18, 20, 26, 0.72)' : 'rgba(255, 255, 255, 0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = Math.max(1, u * 0.002);
  ctx.stroke();

  // Card header: "Lyrics" + subtle pill label on right
  const headerFont = Math.max(10, Math.round(u * 0.028));
  const headerMidY = cardTop + cardHeaderH * 0.54;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${headerFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Lyrics', leftX + cardPadX, headerMidY);

  // Subtle green SYNCED indicator pill on right of card header
  const pillFont = Math.max(8, Math.round(u * 0.017));
  ctx.font = `700 ${pillFont}px "JetBrains Mono", monospace`;
  const pillText = settings.cameraMode === 'word' ? 'WORD SYNC' : 'LYRICS';
  const pillW = ctx.measureText(pillText).width + u * 0.034;
  const pillH = Math.round(u * 0.038);
  const pillX = leftX + cardW - cardPadX - pillW;
  drawRoundedRect(ctx, pillX, headerMidY - pillH / 2, pillW, pillH, pillH / 2);
  ctx.fillStyle = 'rgba(29, 185, 84, 0.18)';
  ctx.fill();
  ctx.fillStyle = spotifyGreen;
  ctx.textAlign = 'center';
  ctx.fillText(pillText, pillX + pillW / 2, headerMidY + 0.5);

  // Subtle divider line under card header
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = Math.max(1, u * 0.0016);
  ctx.beginPath();
  ctx.moveTo(leftX + cardPadX, cardTop + cardHeaderH);
  ctx.lineTo(leftX + cardW - cardPadX, cardTop + cardHeaderH);
  ctx.stroke();

  // Clip lyric rows strictly inside the lyrics card body so they never bleed over the header!
  ctx.save();
  ctx.beginPath();
  ctx.rect(leftX, cardTop + cardHeaderH + 2, cardW, totalLyricsH - cardHeaderH - 4);
  ctx.clip();

  const startIdx = Math.max(0, safeIdx - 4);
  const endIdx = Math.min(lyrics.length - 1, safeIdx + 6);

  for (let i = startIdx; i <= endIdx; i++) {
    const wrap = wrappedLines[i];
    if (!wrap) continue;

    const dist = i - (activeIdx < 0 ? 0 : lerp(prevIdx, safeIdx, lineTransition));
    const absDist = Math.abs(dist);
    const isFocused = i === activeIdx;

    const lineScale = isFocused
      ? lerp(0.99, 1.03, lineTransition)
      : lerp(0.98, 0.94, clamp(absDist / 2.5, 0, 1));
    const lineAlpha = isFocused ? 1 : clamp(0.46 - absDist * 0.08, 0.16, 0.46);

    ctx.save();
    ctx.translate(leftX + cardPadX, wrap.centerY);
    ctx.scale(lineScale, lineScale);
    ctx.globalAlpha = lineAlpha * layer.opacity;

    if (!isFocused && absDist > 1.35 && settings.motionBlur) {
      ctx.filter = `blur(${Math.min(3, (absDist - 1.2) * 1.1).toFixed(1)}px)`;
    }

    ctx.font = `800 ${baseFont}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const topSubY = -((wrap.rows.length - 1) * subLh) / 2;
    const activeWordPos = isFocused
      ? lineProg * wrap.words.length
      : i < activeIdx
        ? wrap.words.length
        : -1;

    // Optional Ketik Per Kata character limit on active line
    const cleanLineText = wrap.words.map((w) => w.text).join(' ');
    const typedLimit =
      isFocused && isWordTyping && spotifyWordWt
        ? computeWordTypedCharCount(cleanLineText, spotifyWordWt, metrics.energy)
        : cleanLineText.length;

    let wordCursor = 0;
    let charCursor = 0;

    wrap.rows.forEach((rowWords, rIdx) => {
      let wx = 0;
      const wy = topSubY + rIdx * subLh;
      rowWords.forEach((wordObj) => {
        const wText = wordObj.text + ' ';
        const ww = ctx.measureText(wText).width;
        const wordStartChar = charCursor;
        charCursor += wordObj.text.length + 1;

        if (isFocused) {
          let displayWord = wordObj.text;
          if (isWordTyping) {
            const visibleInWord = clamp(typedLimit - wordStartChar, 0, wordObj.text.length);
            displayWord = wordObj.text.slice(0, visibleInWord);
            if (!displayWord) {
              wx += ww;
              wordCursor++;
              return;
            }
          }

          const isCurWord = isWordCam && spotifyWordWt && wordCursor === spotifyWordWt.activeWordIdx;
          const wordSung =
            isWordCam && spotifyWordWt
              ? wordCursor <= spotifyWordWt.activeWordIdx
                ? 1
                : 0
              : clamp(activeWordPos - wordCursor + 0.35, 0, 1);

          const liftPx = u * 0.008;
          const lift = isCurWord
            ? -liftPx * (1 - (spotifyWordWt?.snapEase ?? 0) * 0.35)
            : wordSung > 0 && wordSung < 1
              ? -liftPx * 0.75 * Math.sin(wordSung * Math.PI)
              : 0;

          ctx.fillStyle = isCurWord
            ? wordObj.emphasized
              ? spotifyGreen
              : '#FFFFFF'
            : wordSung > 0.25
              ? isWordCam
                ? 'rgba(255, 255, 255, 0.62)'
                : wordObj.emphasized
                  ? spotifyGreen
                  : '#FFFFFF'
              : 'rgba(255, 255, 255, 0.34)';

          ctx.fillText(displayWord, wx, wy + lift);
        } else {
          ctx.fillStyle = i < activeIdx ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 255, 255, 0.74)';
          ctx.fillText(wordObj.text, wx, wy);
        }

        wx += ww;
        wordCursor++;
      });
    });

    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

function renderSwissKineticLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const isWordCam = settings.cameraMode === 'word';

  const margin = Math.round(Math.min(width, height) * 0.08);
  ctx.save();
  ctx.globalAlpha = layer.opacity;

  ctx.strokeStyle = 'rgba(0,0,0,0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(margin, margin * 1.8);
  ctx.lineTo(width - margin, margin * 1.8);
  ctx.moveTo(margin, height - margin * 1.8);
  ctx.lineTo(width - margin, height - margin * 1.8);
  ctx.stroke();

  const words = line.text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
  const wt = computeWordTrackState(words, lineElapsed, lineDuration, line.words, line.time);
  const beatBump = 1 + metrics.beatHit * 0.06 * settings.beatZoomStrength;
  const baseFont = Math.round(Math.min(width, height) * 0.078 * settings.fontSizeScale * layer.scale * beatBump);
  ctx.font = `800 ${baseFont}px "${settings.font}", sans-serif`;

  const maxW = (width - margin * 2) * 0.88;
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curW = 0;
  for (const w of words) {
    const ww = ctx.measureText(w + ' ').width;
    if (curRow.length > 0 && curW + ww > maxW) {
      rows.push(curRow);
      curRow = [w];
      curW = ww;
    } else {
      curRow.push(w);
      curW += ww;
    }
  }
  if (curRow.length > 0) rows.push(curRow);

  const lh = baseFont * 1.18;
  const startY = height / 2 + layer.y * height - ((rows.length - 1) * lh) / 2;

  const wordLayout: { word: string; x: number; y: number; wordW: number; cx: number; idx: number }[] = [];
  let lIdx = 0;
  rows.forEach((row, rIdx) => {
    let x = margin + Math.max(-margin * 0.5, layer.x * width * 0.4);
    const y = startY + rIdx * lh;
    row.forEach((word) => {
      const wordW = ctx.measureText(word + ' ').width;
      const ownW = ctx.measureText(word).width;
      wordLayout.push({ word, x, y, wordW, cx: x + ownW * 0.5, idx: lIdx++ });
      x += wordW;
    });
  });

  ctx.save();
  if (isWordCam && wordLayout.length > 0) {
    const pW = wordLayout[wt.prevWordIdx] ?? wordLayout[0];
    const cW = wordLayout[wt.activeWordIdx] ?? wordLayout[0];
    const fx = lerp(pW.cx, cW.cx, wt.snapEase);
    const fy = lerp(pW.y, cW.y, wt.snapEase);
    const zoom = 1.42 + (1 - wt.snapEase) * 0.16 * settings.motionIntensity;
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-fx, -fy);
  }

  wordLayout.forEach((wl) => {
    const wStart = isWordCam ? wt.wordStarts[wl.idx] ?? 0 : wl.idx * 0.07;
    const prog = easeOutExpo(clamp((lineElapsed - wStart) / 0.22, 0, 1));
    const isAct = isWordCam && wl.idx === wt.activeWordIdx;

    ctx.save();
    ctx.beginPath();
    ctx.rect(wl.x - 4, wl.y - baseFont * 0.65, wl.wordW + 8, baseFont * 1.25);
    ctx.clip();

    const slideY = (1 - prog) * baseFont * 1.1;
    if (isWordCam && !isAct) {
      ctx.globalAlpha = layer.opacity * 0.36;
    }
    ctx.fillStyle =
      isAct || (!isWordCam && wl.idx === words.length - 1) ? palette.accent : palette.textOnLight;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(wl.word, wl.x, wl.y + slideY);
    ctx.restore();
  });
  ctx.restore();

  ctx.fillStyle = palette.accent;
  const barW = (width - margin * 2) * clamp(0.12 + metrics.energy * 0.88, 0.1, 1);
  ctx.fillRect(margin, height - margin * 1.8 - 2, barW, 4);
  ctx.restore();
}

function drawBackgroundLayer(input: RenderFrameInput, layer: LayerItem, activeIdx: number, lineElapsed: number) {
  const { ctx, width, height, settings, metrics, imageCache, gifCache, videoCache } = input;
  const palette = PALETTES[settings.palette];
  const preset = activeIdx >= 0 ? (input.lyrics[activeIdx].presetOverride ?? settings.preset) : settings.preset;

  let bg = palette.bgDark;
  if (preset === 'swiss-kinetic') {
    bg = palette.bgLight;
  } else if (preset === 'code-rain') {
    bg = '#050608';
  } else if (isViralCodePreset(preset)) {
    bg = getViralCodeBackground(preset);
  } else if (isExtendedCodingPreset(preset)) {
    bg = getExtendedCodingBackground(preset);
  } else if (isOpenMotionPreset(preset)) {
    bg = getOpenMotionBackground(preset, activeIdx);
  } else if (preset === 'polaroid-cinema') {
    bg = '#F8F8F6';
  } else if (preset === 'chat-os-pop') {
    bg = activeIdx >= 0 && activeIdx % 2 === 1 ? '#5F6F82' : '#111114';
  } else if (preset === 'pop-starburst') {
    const mood = Math.max(0, activeIdx) % 3;
    bg = mood === 0 ? palette.bgDark : mood === 1 ? palette.bgLight : '#991B1B';
  } else if (preset === 'collage-whip' && activeIdx >= 0 && activeIdx % 2 === 1) {
    bg = palette.bgLight;
  } else if (preset === 'threshold-glitch' && activeIdx >= 0 && (lineElapsed < 0.09 || metrics.beatHit > 0.7)) {
    bg = palette.bgLight;
  }

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Universal Custom Background Media (Video / Animated GIF / PNG / JPG) for ALL templates
  if (layer.assetSrc) {
    const isVid = layer.bgMediaType === 'video' || videoCache.has(layer.assetSrc);
    let source: CanvasImageSource | null = null;
    let srcW = 0;
    let srcH = 0;

    if (isVid) {
      const vid = videoCache.get(layer.assetSrc);
      if (vid) {
        const targetRate = clamp(layer.playbackSpeed ?? 1, 0.25, 2.5);
        if (Math.abs(vid.playbackRate - targetRate) > 0.02) {
          vid.playbackRate = targetRate;
        }
        if (vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
          source = vid;
          srcW = vid.videoWidth;
          srcH = vid.videoHeight;
        }
      }
    } else {
      const gif = gifCache?.get(layer.assetSrc);
      const gifFrame = gif
        ? getGifFrameAtTime(gif, Math.max(0, input.time - (layer.startTime ?? 0)), layer.playbackSpeed ?? 1)
        : null;
      if (gifFrame && gifFrame.width > 0 && gifFrame.height > 0) {
        source = gifFrame;
        srcW = gifFrame.width;
        srcH = gifFrame.height;
      } else {
        const img = imageCache.get(layer.assetSrc);
        if (img && img.complete && img.naturalWidth > 0) {
          source = img;
          srcW = img.naturalWidth;
          srcH = img.naturalHeight;
        }
      }
    }

    if (source && srcW > 0 && srcH > 0) {
      ctx.save();
      const blurPx = layer.videoBlur ?? 0;
      if (blurPx > 0) {
        ctx.filter = `blur(${blurPx}px)`;
      }
      const beatBgZoom = layer.beatReact ? 1 + metrics.beatHit * 0.06 * settings.beatZoomStrength : 1;
      drawCroppedMedia(
        ctx,
        source,
        srcW,
        srcH,
        0,
        0,
        width,
        height,
        (layer.cropZoom ?? 1) * beatBgZoom,
        layer.cropX ?? 0,
        layer.cropY ?? 0,
        false
      );
      ctx.filter = 'none';

      const dim = clamp(layer.videoDim ?? 0.36, 0, 0.92);
      if (dim > 0) {
        ctx.fillStyle = `rgba(0, 0, 0, ${dim.toFixed(2)})`;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
  }

  // Subtle radial vignette pulse on beat for extra punch
  if (layer.beatReact && metrics.beatHit > 0.15 && preset !== 'polaroid-cinema') {
    const grad = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.25,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.75
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(metrics.beatHit * 0.32).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function renderInstrumentalInterlude(
  input: RenderFrameInput,
  layer: LayerItem,
  preset: StylePresetId
) {
  const { ctx, width, height, time, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const beatBoost = 1 + metrics.beatHit * 0.22 * settings.beatZoomStrength;

  // Polaroid Cinema: keep clean letterbox bars only, letting floating Polaroid layers breathe
  if (preset === 'polaroid-cinema') {
    const barH = Math.round(height * 0.11);
    ctx.fillStyle = '#070709';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
    return;
  }

  // Pop-Punk Starburst: spinning beat-reactive starburst accents in corners without any text popup
  if (preset === 'pop-starburst') {
    const starR = Math.min(width, height) * 0.22 * beatBoost;
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    drawStarburst(ctx, width * 0.86, height * 0.16, 8, starR, starR * 0.36, time * 0.9, palette.accent);
    drawStarburst(ctx, width * 0.14, height * 0.84, 7, starR * 0.85, starR * 0.3, -time * 0.75, undefined, palette.textOnDark, 5);
    ctx.restore();
    return;
  }

  // Minimalist Apple-Music / Editorial 3-dot breather synced softly to rhythm (zero distracting title text)
  const isLight =
    preset === 'swiss-kinetic' ||
    preset === 'macos-finder' ||
    preset === 'notebook-cell' ||
    isOpenMotionLightBg(preset, 0);
  const dotColor = isLight ? palette.textOnLight : palette.textOnDark;
  const baseR = Math.max(7, Math.round(Math.min(width, height) * 0.011));
  const gap = baseR * 4.2;

  ctx.save();
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);

  for (let i = -1; i <= 1; i++) {
    const wave = 0.5 + 0.5 * Math.sin(time * 3.4 - i * 0.9);
    const scale = (0.72 + wave * 0.45) * (1 + metrics.beatHit * 0.18 * settings.beatZoomStrength);
    const alpha = (0.28 + wave * 0.62) * layer.opacity;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0.12, 0.95);
    ctx.beginPath();
    ctx.arc(i * gap, 0, baseR * scale, 0, Math.PI * 2);
    ctx.fillStyle = i === 0 && metrics.beatHit > 0.35 ? palette.accent : dotColor;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

export function renderFrame(input: RenderFrameInput): void {
  const { ctx, width, height, time, lyrics, layers, settings, metrics } = input;
  const activeIdx = getActiveLyricIndex(lyrics, time);
  const currentLine = activeIdx >= 0 ? lyrics[activeIdx] : null;
  const nextLine = activeIdx >= 0 ? lyrics[activeIdx + 1] : null;
  const lineElapsed = currentLine ? Math.max(0, time - currentLine.time) : 0;
  const lineDuration = currentLine
    ? currentLine.endTime !== undefined
      ? Math.max(0.4, currentLine.endTime - currentLine.time)
      : nextLine
        ? Math.max(0.4, nextLine.time - currentLine.time)
        : 3.0
    : 3.0;
  const preset: StylePresetId = currentLine?.presetOverride ?? settings.preset;

  const hasVisibleBg = layers.some((l) => l.type === 'background' && l.visible && l.opacity > 0);
  if (hasVisibleBg) {
    ctx.fillStyle = PALETTES[settings.palette].bgDark;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  // Global Beat Camera Rig (applies subtle zoom-punch to entire scene except HUD)
  const stageBeatZoom =
    preset === 'polaroid-cinema'
      ? 1 + metrics.beatHit * 0.025 * settings.beatZoomStrength
      : 1 + metrics.beatHit * 0.075 * settings.beatZoomStrength;

  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;

    if (layer.type === 'hud') {
      continue;
    }

    // Respect optional per-layer timeline duration (startTime / endTime)
    if (layer.type === 'image' || layer.type === 'video' || layer.type === 'visualizer') {
      if (layer.startTime !== undefined && time < layer.startTime) continue;
      if (layer.endTime !== undefined && time > layer.endTime) continue;
    }

    ctx.save();
    if (layer.type !== 'background') {
      ctx.translate(width / 2, height / 2);
      ctx.scale(stageBeatZoom, stageBeatZoom);
      ctx.translate(-width / 2, -height / 2);
    }

    switch (layer.type) {
      case 'background':
        drawBackgroundLayer(input, layer, activeIdx, lineElapsed);
        break;
      case 'image':
        // In Spotify template, the dedicated album cover layer is rendered inside the Spotify player card itself
        if (preset === 'spotify-lyrics' && layer.id === 'img-spotify-cover') {
          break;
        }
        drawImageLayer(ctx, layer, input, activeIdx, lineElapsed, lineDuration, layer.id === input.selectedLayerId);
        break;
      case 'video':
        drawVideoLayer(
          ctx,
          layer,
          input.videoCache,
          width,
          height,
          settings,
          metrics,
          lineElapsed,
          lineDuration,
          layer.id === input.selectedLayerId,
          Boolean(input.isExporting)
        );
        break;
      case 'visualizer':
        drawVisualizerLayer(
          ctx,
          layer,
          width,
          height,
          settings,
          metrics,
          layer.id === input.selectedLayerId,
          Boolean(input.isExporting)
        );
        break;
      case 'lyrics':
        if (preset === 'spotify-lyrics') {
          renderSpotifyLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
          break;
        }
        if (activeIdx < 0) {
          renderInstrumentalInterlude(input, layer, preset);
        } else {
          switch (preset) {
            case 'collage-whip':
              renderCollageWhipLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'camera-stack':
              renderCameraStackLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'threshold-glitch':
              renderThresholdGlitchLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'swiss-kinetic':
              renderSwissKineticLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'polaroid-cinema':
              renderPolaroidCinemaLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'pop-starburst':
              renderPopStarburstLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'chat-os-pop':
              renderChatOsPopLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'code-rain':
              renderCodeRainLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            default:
              if (isViralCodePreset(preset)) {
                renderViralCodePreset(preset, input, layer, activeIdx, lineElapsed, lineDuration);
              } else if (isExtendedCodingPreset(preset)) {
                renderExtendedCodingPreset(preset, input, layer, activeIdx, lineElapsed, lineDuration);
              } else if (isOpenMotionPreset(preset)) {
                renderOpenMotionPreset(preset, input, layer, activeIdx, lineElapsed, lineDuration);
              }
              break;
          }
        }
        break;
    }

    ctx.restore();
  }

  // Final Post-Processing FX pass (Grain, RGB Split, Bloom, Scanlines, Vignette)
  if (settings.fx) {
    applyPostProcessingFx(ctx, width, height, settings.fx, metrics, time);
  }
}
