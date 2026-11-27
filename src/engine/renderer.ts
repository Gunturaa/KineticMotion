import {
  AudioMetrics,
  LayerItem,
  LyricLine,
  PALETTES,
  ProjectSettings,
  StylePresetId,
} from '../types';
import {
  getExtendedCodingBackground,
  isExtendedCodingLightBg,
  isExtendedCodingPreset,
  renderExtendedCodingPreset,
} from './codeRenderers';
import {
  applyPostProcessingFx,
  drawVideoLayer,
  drawVisualizerLayer,
  parseEmphasisWords,
  stripEmphasisMarkers,
} from './fx';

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

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: LayerItem,
  input: RenderFrameInput,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number,
  isSelected: boolean
) {
  const { width, height, settings, metrics, imageCache } = input;
  const palette = PALETTES[settings.palette];
  const img = layer.assetSrc ? imageCache.get(layer.assetSrc) : undefined;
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
    // Alternates Zoom-IN on even beats and Zoom-OUT dip on odd beats, driven by BPM + audio bass
    const beatPunch = metrics.beatHit * 0.26 * zoomStr;
    const altSwing = metrics.beatSigned * metrics.beatHit * 0.14 * zoomStr;
    const bassLift = layer.beatReact ? metrics.bass * 0.14 * settings.audioReactivity : 0;
    modeZoom = Math.max(0.55, 1.0 + beatPunch + altSwing + bassLift);
    beatTilt = metrics.beatSigned * metrics.beatHit * 0.075 * zoomStr;
  } else if (zoomMode === 'zoom-in') {
    // Continuous push-in from 0.84 -> 1.30 + punchy kick on every beat
    const continuous = lerp(0.86, 1.0 + 0.34 * Math.max(0.5, zoomStr), lineProg);
    const kick = layer.beatReact ? metrics.beatHit * 0.2 * zoomStr : 0;
    modeZoom = continuous + kick;
    beatTilt = metrics.beatSigned * metrics.beatHit * 0.04 * zoomStr;
  } else if (zoomMode === 'zoom-out') {
    // Starts zoomed in (1.42) and pulls back smoothly to 0.88 + beat kick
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

  // Beat micro-shake offset
  const shakeAmt = layer.beatReact && zoomMode !== 'static' ? metrics.beatHit * 14 * zoomStr : 0;
  const shakeX = (hash(metrics.beatCount * 13 + seed) - 0.5) * shakeAmt;
  const shakeY = (hash(metrics.beatCount * 29 + seed) - 0.5) * shakeAmt;

  const cx = width / 2 + layer.x * width + driftX + shakeX;
  const cy = height / 2 + layer.y * height + driftY + shakeY;
  const baseSize = Math.min(width, height) * 0.46 * layer.scale * finalZoom;

  const floatRot = Math.sin(input.time * 1.4 + seed) * 0.03 * settings.motionIntensity;

  ctx.save();
  ctx.globalAlpha = clamp(layer.opacity, 0, 1);
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180 + floatRot + beatTilt);

  let drawW = baseSize;
  let drawH = baseSize;

  if (img && img.complete && img.naturalWidth > 0) {
    const aspect = img.naturalWidth / img.naturalHeight;
    if (aspect >= 1) {
      drawW = baseSize;
      drawH = baseSize / aspect;
    } else {
      drawH = baseSize;
      drawW = baseSize * aspect;
    }
  }

  if (layer.polaroidFrame || settings.preset === 'polaroid-cinema') {
    // Crisp Polaroid frame (like Penjaga Hati reference)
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

    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -drawW / 2, -frameH / 2 + pad, drawW, drawH);
    } else {
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(-drawW / 2, -frameH / 2 + pad, drawW, drawH);
    }
  } else {
    if (settings.longShadow && settings.preset !== 'swiss-kinetic') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
      for (let s = 1; s <= 14; s++) {
        ctx.fillRect(-drawW / 2 + s * 4, -drawH / 2 + s * 5, drawW, drawH);
      }
    }

    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    } else {
      ctx.fillStyle = palette.bgDark;
      ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(drawW, drawH) * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = palette.bgLight;
    ctx.lineWidth = 4;
    ctx.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
  }

  if (isSelected && !input.isExporting) {
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(-drawW / 2 - 12, -drawH / 2 - 12, drawW + 24, drawH + 24);
    ctx.setLineDash([]);
  }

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

  const isLightScene = activeIdx % 2 === 1;
  const invBg = isLightScene ? palette.bgDark : palette.bgLight;
  const invFg = isLightScene ? palette.textOnDark : palette.textOnLight;

  const whipDur = 0.26;
  const whipProgress = clamp(lineElapsed / whipDur, 0, 1);
  const whipEase = easeOutExpo(whipProgress);
  // Cycle 5 distinct camera transition moves so consecutive scenes never feel repetitive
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

  if (moveType === 0) {
    // Whip from right + zoom-in settle
    camZoomBase = lerp(1.42, 1.0, whipEase);
    camPanX = (1 - whipEase) * width * 0.45 * intensity;
    whipTilt = (1 - whipEase) * 0.14 * intensity;
    blurDir = 1;
  } else if (moveType === 1) {
    // Punch zoom-out from tight macro + slide up
    camZoomBase = lerp(0.68, 1.04, whipEase);
    camPanY = (1 - whipEase) * height * 0.28 * intensity;
    whipTilt = -(1 - whipEase) * 0.1 * intensity;
    blurDir = -1;
  } else if (moveType === 2) {
    // Whip from left + Dutch spin settle
    camZoomBase = lerp(1.26, 0.98, whipEase);
    camPanX = -(1 - whipEase) * width * 0.48 * intensity;
    whipTilt = -(1 - whipEase) * 0.18 * intensity;
    blurDir = -1;
  } else if (moveType === 3) {
    // Drop from top + diagonal zoom push
    camZoomBase = lerp(1.5, 1.02, whipEase);
    camPanY = -(1 - whipEase) * height * 0.34 * intensity;
    camPanX = (1 - whipEase) * width * 0.16 * intensity;
    whipTilt = (1 - whipEase) * 0.08 * intensity;
    blurDir = 1;
  } else {
    // Smooth zoom-in continuous push across the line
    const lineProg = clamp(lineElapsed / Math.max(0.4, lineDuration), 0, 1);
    camZoomBase = lerp(0.86, 1.18, lineProg);
    whipTilt = lerp(-0.04, 0.04, lineProg) * intensity;
    blurDir = 1;
  }

  const camZoom = camZoomBase * beatScale * layer.scale;
  const camTilt =
    whipTilt +
    metrics.beatSigned * metrics.beatHit * 0.035 * zoomStr +
    (layer.rotation * Math.PI) / 180;

  const blurPasses = settings.motionBlur && whipProgress < 0.95 && moveType !== 4 ? 4 : 1;

  for (let pass = blurPasses - 1; pass >= 0; pass--) {
    const passAlpha = (pass === 0 ? 1 : 0.18 / pass) * layer.opacity;
    const passOffset = pass * 28 * (1 - whipEase) * blurDir;

    ctx.save();
    ctx.globalAlpha = passAlpha;
    ctx.translate(width / 2 + layer.x * width + camPanX + passOffset, height / 2 + layer.y * height + camPanY);
    ctx.rotate(camTilt);
    ctx.scale(camZoom, camZoom);

    if (metrics.beatHit > 0.28 && pass === 0) {
      ctx.save();
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 8 * metrics.beatHit;
      ctx.beginPath();
      ctx.moveTo(-width * 0.6, height * 0.25);
      ctx.lineTo(width * 0.6, -height * 0.25);
      ctx.stroke();
      ctx.restore();
    }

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
    const wordStagger = Math.min(0.11, (lineDuration * 0.55) / Math.max(1, words.length));

    let wordIdx = 0;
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

        const wStart = wordIdx * wordStagger;
        const wProg = clamp((lineElapsed - wStart) / 0.15, 0, 1);
        const emphBoost = wordObj.emphasized ? 1.18 + metrics.beatHit * 0.08 : 1.0;
        const wScale = wProg <= 0 ? 0.001 : easeOutBack(wProg) * emphBoost;
        const isAccentWord =
          wordObj.emphasized ||
          wordIdx === words.length - 1 ||
          (wordObj.text.length > 5 && hash(seed + wordIdx) > 0.72);
        const boxBg = isAccentWord ? palette.accent : invBg;
        const boxText = isAccentWord ? '#FFFFFF' : invFg;
        const angle = (hash(seed + wordIdx * 7) - 0.5) * 0.11 * intensity;

        if (wProg > 0) {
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
        }
        wordIdx++;
      });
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

  // Alternate high-contrast poster color schemes every scene (like raka_cihuyy)
  const mood = activeIdx % 3;
  const fg = mood === 1 ? palette.textOnLight : palette.textOnDark;
  const starColor = mood === 2 ? '#F6EBA8' : palette.accent;

  const beatScale = 1 + metrics.beatHit * 0.18 * zoomStr;
  const entryZoom = lerp(1.32, 1.0, easeOutExpo(clamp(lineElapsed / 0.22, 0, 1)));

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

  // Main kinetic typography punching on beat
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180 + metrics.beatSigned * metrics.beatHit * 0.03 * zoomStr);
  ctx.scale(layer.scale * entryZoom * (1 + metrics.beatHit * 0.12 * zoomStr), layer.scale * entryZoom * (1 + metrics.beatHit * 0.12 * zoomStr));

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
  const stagger = Math.min(0.12, (lineDuration * 0.55) / Math.max(1, words.length));

  let wIdx = 0;
  rows.forEach((row, rIdx) => {
    const rowWidths = row.map((w) => ctx.measureText(w.text + ' ').width * (w.emphasized ? 1.15 : 1));
    const totalW = rowWidths.reduce((a, b) => a + b, 0);
    let cursorX = -totalW / 2;
    const y = startY + rIdx * lh;

    row.forEach((wordObj, cIdx) => {
      const wProg = clamp((lineElapsed - wIdx * stagger) / 0.14, 0, 1);
      const pop = wProg <= 0 ? 0 : easeOutBack(wProg) * (wordObj.emphasized ? 1.16 : 1);
      const ww = rowWidths[cIdx];

      if (pop > 0) {
        ctx.save();
        ctx.translate(cursorX + ww / 2, y);
        ctx.scale(pop, pop);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (settings.longShadow) {
          ctx.fillStyle = 'rgba(0,0,0,0.75)';
          ctx.fillText(wordObj.text, 8, 8);
        }

        ctx.fillStyle = wordObj.emphasized || wIdx === 0 || wIdx === words.length - 1 ? starColor : fg;
        ctx.fillText(wordObj.text, 0, 0);
        ctx.restore();
      }
      cursorX += ww;
      wIdx++;
    });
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
  const words = line.text.split(/\s+/).filter(Boolean);
  const lineProg = clamp(lineElapsed / Math.max(0.5, lineDuration), 0, 1);

  // Camera smoothly tracks left-to-right across words and zooms out dramatically near end of line (like Penjaga Hati)
  const zoomCurve = lerp(1.28, 0.92, lineProg) * (1 + metrics.beatHit * 0.05 * settings.beatZoomStrength);
  const activeWordFloat = lineProg * Math.max(1, words.length);
  const activeWordIdx = Math.min(words.length - 1, Math.floor(activeWordFloat));

  const baseFont = Math.round(Math.min(width, height) * 0.125 * settings.fontSizeScale);
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.font = `400 ${baseFont}px "${settings.font}", Georgia, serif`;

  const wordWidths = words.map((w) => ctx.measureText(w + '  ').width);
  const totalWidth = wordWidths.reduce((a, b) => a + b, 0);

  // Compute target center X of current active word so camera pans smoothly to follow it
  let targetWordCenter = 0;
  let acc = -totalWidth / 2;
  const centers: number[] = [];
  for (let i = 0; i < words.length; i++) {
    const cx = acc + wordWidths[i] / 2;
    centers.push(cx);
    acc += wordWidths[i];
  }
  const curCenter = centers[activeWordIdx] ?? 0;
  const nextCenter = centers[Math.min(words.length - 1, activeWordIdx + 1)] ?? curCenter;
  const wordFrac = activeWordFloat - Math.floor(activeWordFloat);
  targetWordCenter = lerp(curCenter, nextCenter, easeOutExpo(wordFrac));

  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.scale(layer.scale * zoomCurve, layer.scale * zoomCurve);
  ctx.translate(-targetWordCenter * 0.72, 0);

  words.forEach((word, idx) => {
    const dist = Math.abs(idx - activeWordFloat);
    const alpha = clamp(1 - dist * 0.55, 0.18, 1);
    const scale = idx === activeWordIdx ? 1.06 : 0.96;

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
  const words = line.text.split(/\s+/).filter(Boolean);
  const zoomStr = settings.beatZoomStrength;

  // Alternating mode: Even scenes = iMessage / Chat Bubbles popping in; Odd scenes = Giant 3D Extruded Word Zoom (like sir.payy)
  const isExtrudeScene = activeIdx % 2 === 1;

  const entryZoom = lerp(0.76, 1.04, easeOutExpo(clamp(lineElapsed / 0.26, 0, 1)));
  const beatZoom = 1 + metrics.beatHit * 0.14 * zoomStr;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180 + metrics.beatSigned * metrics.beatHit * 0.025 * zoomStr);
  ctx.scale(layer.scale * entryZoom * beatZoom, layer.scale * entryZoom * beatZoom);

  if (isExtrudeScene) {
    // 3D Extruded Typography Zoom (like "CARI" in sir.payy video)
    const heroWord = words.join(' ').toUpperCase();
    const baseFont = Math.round(Math.min(width, height) * (heroWord.length > 10 ? 0.11 : 0.16) * settings.fontSizeScale);
    ctx.font = `800 ${baseFont}px "${settings.font}", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const depth = 22;
    for (let d = depth; d >= 1; d--) {
      ctx.fillStyle = d % 2 === 0 ? palette.accent : '#FACC15';
      ctx.fillText(heroWord, -d * 2.4, d * 1.4);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(heroWord, 0, 0);
  } else {
    // iMessage / OS Chat Bubbles popping up word-by-word
    const baseFont = Math.round(Math.min(width, height) * 0.058 * settings.fontSizeScale);
    ctx.font = `700 ${baseFont}px "Plus Jakarta Sans", sans-serif`;

    // Pair words into 2-3 crisp bubbles
    const bubbles: string[] = [];
    for (let i = 0; i < words.length; i += 2) {
      bubbles.push(words.slice(i, i + 2).join(' '));
    }

    const gapY = baseFont * 2.15;
    const startY = -((bubbles.length - 1) * gapY) / 2;
    const stagger = Math.min(0.18, (lineDuration * 0.5) / Math.max(1, bubbles.length));

    bubbles.forEach((text, idx) => {
      const prog = clamp((lineElapsed - idx * stagger) / 0.18, 0, 1);
      const pop = prog <= 0 ? 0 : easeOutBack(prog);
      if (pop <= 0) return;

      const tw = ctx.measureText(text).width;
      const bw = tw + baseFont * 1.4;
      const bh = baseFont * 1.75;
      const isRight = idx % 2 === 0;
      const bx = isRight ? width * 0.06 : -width * 0.06;
      const by = startY + idx * gapY;

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(pop, pop);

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
  lineElapsed: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const zoomStr = settings.beatZoomStrength;

  const camEase = easeOutExpo(clamp(lineElapsed / 0.42, 0, 1));
  const prevIdx = Math.max(0, activeIdx - 1);
  const virtualIdx = lerp(prevIdx, activeIdx, camEase);

  const lineGap = height * 0.16;
  const baseFont = Math.round(Math.min(width, height) * 0.058 * settings.fontSizeScale);

  ctx.save();
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate(Math.sin(input.time * 0.8) * 0.015 * settings.motionIntensity + (layer.rotation * Math.PI) / 180);
  const camBeatZoom = 1 + metrics.beatHit * 0.1 * zoomStr;
  ctx.scale(layer.scale * camBeatZoom, layer.scale * camBeatZoom);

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

    const words = lyrics[i].text.split(/\s+/);
    const maxW = width * 0.78;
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

    ctx.restore();
  }

  ctx.restore();
}

function renderThresholdGlitchLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const zoomStr = settings.beatZoomStrength;

  const isInvertFlash = lineElapsed < 0.09 || metrics.beatHit > 0.7;
  const fg = isInvertFlash ? palette.textOnLight : palette.textOnDark;

  const offCtx = ensureOffscreen(width, height);
  const drawTarget = offCtx ?? ctx;

  drawTarget.clearRect(0, 0, width, height);

  const baseFont = Math.round(Math.min(width, height) * 0.11 * settings.fontSizeScale);
  const punch = easeOutExpo(clamp(lineElapsed / 0.18, 0, 1));
  const scaleX = lerp(1.75, 1.0, punch) * (1 + metrics.beatHit * 0.18 * zoomStr) * layer.scale;
  const scaleY = lerp(0.62, 1.0, punch) * (1 + metrics.beatHit * 0.1 * zoomStr) * layer.scale;

  drawTarget.save();
  drawTarget.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  drawTarget.rotate((layer.rotation * Math.PI) / 180);
  drawTarget.scale(scaleX, scaleY);

  drawTarget.font = `800 ${baseFont}px "${settings.font}", sans-serif`;
  drawTarget.textAlign = 'center';
  drawTarget.textBaseline = 'middle';

  const words = line.text.split(/\s+/);
  const maxW = width * 0.82;
  const rows: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (drawTarget.measureText(test).width > maxW && cur) {
      rows.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) rows.push(cur);

  const lh = baseFont * 1.05;
  const topY = -((rows.length - 1) * lh) / 2;

  rows.forEach((r, idx) => {
    const y = topY + idx * lh;
    drawTarget.fillStyle = palette.accent;
    drawTarget.fillText(r, 10 * settings.motionIntensity, y - 5);
    drawTarget.fillStyle = fg;
    drawTarget.fillText(r, 0, y);
  });

  drawTarget.restore();

  if (offCtx && offscreenCanvas) {
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    const glitchAmount =
      (lineElapsed < 0.22 ? 1 - lineElapsed / 0.22 : metrics.beatHit * 0.85) * settings.motionIntensity;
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
  const dynZoom = lerp(codeZooms[codeShotFrom], codeZooms[codeShotTo], codeEase);

  const tilt = dynTilt + (layer.rotation * Math.PI) / 180;
  ctx.rotate(tilt);
  ctx.transform(1, -0.03 * settings.motionIntensity, -0.05 * settings.motionIntensity, 1, 0, 0);
  ctx.scale(layer.scale * beatZoom * dynZoom, layer.scale * beatZoom * dynZoom);

  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const startX = -width * (isPortrait ? 0.41 : 0.44);

  // Measure active line typed width so camera gently tracks the typing cursor on long lines
  let activeCursorWidth = 0;
  if (activeIdx >= 0 && activeIdx < lyrics.length) {
    const activeTokens = buildCodeTokensForLine(lyrics[activeIdx].text, activeIdx, lyrics[activeIdx].time);
    const fullLen = activeTokens.reduce((sum, t) => sum + t.text.length, 0);
    const typeDur = Math.min(Math.max(0.55, lineDuration * 0.65), 1.6);
    const typedCount = Math.max(1, Math.floor(clamp(lineElapsed / typeDur, 0, 1) * fullLen));
    const typedStr = activeTokens.map((t) => t.text).join('').slice(0, typedCount);
    activeCursorWidth = ctx.measureText(typedStr).width;
  }
  const maxSafeW = width * (isPortrait ? 0.72 : 0.78);
  const camFollowX = activeCursorWidth > maxSafeW ? -(activeCursorWidth - maxSafeW) : 0;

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
    const typeDuration = Math.min(Math.max(0.55, lineDuration * 0.65), 1.6);
    const visibleChars = isFocused
      ? Math.max(1, Math.floor(clamp(lineElapsed / typeDuration, 0, 1) * fullStrLen))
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
      const blinkOn = Math.floor(input.time * 4) % 2 === 0 || lineElapsed < typeDuration;
      if (blinkOn) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(cursorX + 3, y - fontSize * 0.55, Math.max(4, fontSize * 0.45), fontSize * 1.1);
      }
    }

    ctx.restore();
  }

  ctx.restore();

  // Top & bottom dark macro vignette fade (matches MotionArray shot)
  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.28);
  topGrad.addColorStop(0, 'rgba(4, 5, 8, 0.96)');
  topGrad.addColorStop(1, 'rgba(4, 5, 8, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.28);

  const botGrad = ctx.createLinearGradient(0, height * 0.72, 0, height);
  botGrad.addColorStop(0, 'rgba(4, 5, 8, 0)');
  botGrad.addColorStop(1, 'rgba(4, 5, 8, 0.96)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.72, width, height * 0.28);
}

interface CameraPose {
  zoom: number;
  panX: number; // fraction of width
  tilt: number; // radians
  yBias: number; // fraction of height offset from active lyric
}

// 7 chained non-repeating cinematic camera poses (each shot starts exactly where the previous shot ended)
const SPOTIFY_KEYFRAME_POSES: CameraPose[] = [
  { zoom: 1.04, panX: 0.04, tilt: -0.025, yBias: 0 },     // 0: start wide left
  { zoom: 1.28, panX: -0.055, tilt: -0.04, yBias: 0 },   // 1: slow push-in right
  { zoom: 0.96, panX: 0.02, tilt: 0.052, yBias: -0.03 }, // 2: pull-back reveal + right tilt
  { zoom: 1.4, panX: -0.065, tilt: -0.02, yBias: 0.01 }, // 3: macro close-up track
  { zoom: 1.14, panX: 0.06, tilt: 0.072, yBias: 0 },     // 4: Dutch angle diagonal sweep
  { zoom: 0.9, panX: 0, tilt: -0.015, yBias: -0.16 },    // 5: glance up toward album art / player
  { zoom: 1.32, panX: 0.03, tilt: 0.028, yBias: 0.01 },  // 6: swoop back in close & centered
];

function renderSpotifyLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, time, duration, lyrics, layers, settings, metrics, imageCache } = input;
  const isPortrait = height >= width;
  const spotifyGreen = '#1DB954';

  // Find cover artwork from the Spotify cover layer or first visible image layer
  const coverLayer =
    layers.find((l) => l.id === 'img-spotify-cover' && l.visible) ??
    layers.find((l) => l.type === 'image' && l.visible);
  const coverImg = coverLayer?.assetSrc ? imageCache.get(coverLayer.assetSrc) : undefined;

  // Ambient blurred album backdrop
  ctx.save();
  ctx.fillStyle = '#121214';
  ctx.fillRect(0, 0, width, height);
  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    ctx.globalAlpha = 0.34;
    ctx.filter = 'blur(64px)';
    const bgScale = Math.max(width / coverImg.naturalWidth, height / coverImg.naturalHeight) * 1.25;
    const bw = coverImg.naturalWidth * bgScale;
    const bh = coverImg.naturalHeight * bgScale;
    ctx.drawImage(coverImg, (width - bw) / 2, (height - bh) / 2, bw, bh);
    ctx.filter = 'none';
  }
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(18, 18, 22, 0.42)');
  grad.addColorStop(0.55, 'rgba(14, 14, 18, 0.78)');
  grad.addColorStop(1, 'rgba(10, 10, 12, 0.96)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Continuous chained camera choreography (zero repetitive reset jumps!)
  const safeIdx = Math.max(0, activeIdx);
  const lineProg = clamp(lineElapsed / Math.max(0.45, lineDuration), 0, 1);
  const smoothStep = (t: number) => t * t * (3 - 2 * t);
  const easeInOutCubic = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const lineTransition = smoothStep(clamp(lineElapsed / 0.62, 0, 1));
  const prevIdx = Math.max(0, safeIdx - 1);
  const virtualIdx = activeIdx < 0 ? -0.8 : lerp(prevIdx, safeIdx, lineTransition);

  // Pick chained pose pair: poseFrom -> poseTo
  const poseCount = SPOTIFY_KEYFRAME_POSES.length;
  const poseFrom = SPOTIFY_KEYFRAME_POSES[safeIdx % poseCount];
  const poseTo = SPOTIFY_KEYFRAME_POSES[(safeIdx + 1) % poseCount];
  const shotEase = easeInOutCubic(lineProg);

  const motionScale = settings.motionIntensity;
  const beatZoom = 1 + metrics.beatHit * 0.055 * settings.beatZoomStrength;

  // Multi-frequency organic handheld drift (non-periodic feel)
  const driftX = (Math.sin(time * 0.67) * 0.008 + Math.sin(time * 1.43) * 0.004) * width * motionScale;
  const driftY = (Math.cos(time * 0.53) * 0.006 + Math.sin(time * 1.19) * 0.003) * height * motionScale;
  const driftTilt = (Math.sin(time * 0.47) * 0.008 + Math.cos(time * 1.07) * 0.004) * motionScale;

  const baseZoom =
    activeIdx < 0
      ? 0.94 + Math.sin(time * 0.8) * 0.02
      : lerp(1.0, lerp(poseFrom.zoom, poseTo.zoom, shotEase), clamp(motionScale, 0.35, 1.35));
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

  // Virtual Spotify layout metrics
  const cardW = isPortrait ? width * 0.86 : width * 0.62;
  const coverSize = isPortrait ? cardW * 0.52 : Math.min(width, height) * 0.28;
  const playerTopY = -height * 0.46;
  const lyricsBlockTopY = playerTopY + coverSize + (isPortrait ? 250 : 180);
  const lyricRowGap = Math.round(Math.min(width, height) * (isPortrait ? 0.13 : 0.145));

  // Target Y where camera locks so the active lyric stays centered (plus occasional glance upward)
  const activeWorldY =
    activeIdx < 0
      ? playerTopY + coverSize * 0.65
      : lyricsBlockTopY + virtualIdx * lyricRowGap + yBias;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width + panX, height / 2 + layer.y * height + driftY);
  ctx.rotate(tilt);
  ctx.scale(camZoom, camZoom);
  ctx.translate(0, -activeWorldY);

  const leftX = -cardW / 2;

  // === TOP PLAYER HEADER (Album Cover + Title + Controls + Scrubber) ===
  ctx.save();
  // Album Cover with soft elevation shadow
  const coverX = isPortrait ? -coverSize / 2 : leftX;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 18;
  drawRoundedRect(ctx, coverX, playerTopY, coverSize, coverSize, 18);
  ctx.fillStyle = '#202026';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, coverX, playerTopY, coverSize, coverSize, 18);
  ctx.clip();
  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    const aspect = coverImg.naturalWidth / coverImg.naturalHeight;
    let sw = coverImg.naturalWidth;
    let sh = coverImg.naturalHeight;
    let sx = 0;
    let sy = 0;
    if (aspect > 1) {
      sw = sh;
      sx = (coverImg.naturalWidth - sw) / 2;
    } else {
      sh = sw;
      sy = (coverImg.naturalHeight - sh) / 2;
    }
    ctx.drawImage(coverImg, sx, sy, sw, sh, coverX, playerTopY, coverSize, coverSize);
  } else {
    ctx.fillStyle = '#18181B';
    ctx.fillRect(coverX, playerTopY, coverSize, coverSize);
    ctx.fillStyle = spotifyGreen;
    ctx.beginPath();
    ctx.arc(coverX + coverSize / 2, playerTopY + coverSize / 2, coverSize * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Track Title, Artist & Spotify Check Badge
  const metaY = isPortrait ? playerTopY + coverSize + 44 : playerTopY + coverSize * 0.35;
  const metaX = isPortrait ? leftX : leftX + coverSize + 36;
  const titleFont = Math.round(Math.min(width, height) * 0.044);
  const artistFont = Math.round(titleFont * 0.62);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(settings.title, metaX, metaY);

  ctx.fillStyle = '#B3B3B3';
  ctx.font = `500 ${artistFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(settings.artist, metaX, metaY + titleFont * 0.92);

  // Green verified/saved circle on right
  const badgeR = Math.max(14, Math.round(titleFont * 0.38));
  const badgeX = leftX + cardW - badgeR;
  ctx.beginPath();
  ctx.arc(badgeX, metaY + 8, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = spotifyGreen;
  ctx.fill();
  ctx.strokeStyle = '#09090B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(badgeX - badgeR * 0.42, metaY + 8);
  ctx.lineTo(badgeX - badgeR * 0.1, metaY + 8 + badgeR * 0.32);
  ctx.lineTo(badgeX + badgeR * 0.44, metaY + 8 - badgeR * 0.32);
  ctx.stroke();

  // Progress Bar
  const barY = isPortrait ? metaY + titleFont * 1.95 : playerTopY + coverSize + 38;
  const prog = clamp(time / Math.max(1, duration), 0, 1);
  drawRoundedRect(ctx, leftX, barY, cardW, 8, 4);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fill();
  drawRoundedRect(ctx, leftX, barY, Math.max(10, cardW * prog), 8, 4);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Scrubber knob
  ctx.beginPath();
  ctx.arc(leftX + cardW * prog, barY + 4, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Timestamps under progress bar
  const tcFont = Math.max(16, Math.round(titleFont * 0.42));
  ctx.font = `600 ${tcFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#A3A3A3';
  const curMin = Math.floor(time / 60);
  const curSec = Math.floor(time % 60);
  const durMin = Math.floor(duration / 60);
  const durSec = Math.floor(duration % 60);
  ctx.textAlign = 'left';
  ctx.fillText(`${curMin}:${String(curSec).padStart(2, '0')}`, leftX, barY + 28);
  ctx.textAlign = 'right';
  ctx.fillText(`${durMin}:${String(durSec).padStart(2, '0')}`, leftX + cardW, barY + 28);

  // Playback buttons row (Prev / Play Circle / Next)
  const ctrlY = barY + 72;
  const playR = Math.round(Math.min(width, height) * 0.036);
  ctx.beginPath();
  ctx.arc(0, ctrlY, playR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  // Pause bars inside circle
  ctx.fillStyle = '#121214';
  const pw = Math.max(5, playR * 0.19);
  const ph = playR * 0.72;
  ctx.fillRect(-pw * 1.4, ctrlY - ph / 2, pw, ph);
  ctx.fillRect(pw * 0.4, ctrlY - ph / 2, pw, ph);

  // Prev / Next triangles
  const sideDist = playR * 2.5;
  ctx.fillStyle = '#E5E5E5';
  ctx.beginPath();
  ctx.moveTo(-sideDist - 16, ctrlY);
  ctx.lineTo(-sideDist + 10, ctrlY - 14);
  ctx.lineTo(-sideDist + 10, ctrlY + 14);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-sideDist - 20, ctrlY - 14, 5, 28);

  ctx.beginPath();
  ctx.moveTo(sideDist + 16, ctrlY);
  ctx.lineTo(sideDist - 10, ctrlY - 14);
  ctx.lineTo(sideDist - 10, ctrlY + 14);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(sideDist + 15, ctrlY - 14, 5, 28);
  ctx.restore();

  // === SPOTIFY LYRICS CARD ===
  const cardTop = lyricsBlockTopY - lyricRowGap * 1.05;
  const cardHeight = Math.max(height * 0.85, (lyrics.length + 2) * lyricRowGap);
  drawRoundedRect(ctx, leftX - 24, cardTop, cardW + 48, cardHeight, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // "Lyrics" label header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(titleFont * 0.56)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Lyrics', leftX + 8, cardTop + 44);

  // Spotify green LIVE pill dot
  ctx.beginPath();
  ctx.arc(leftX + cardW - 12, cardTop + 44, 7, 0, Math.PI * 2);
  ctx.fillStyle = spotifyGreen;
  ctx.fill();

  // Render visible lyric lines around activeIdx with smooth focus & word-by-word highlight
  const baseFont = Math.round(Math.min(width, height) * (isPortrait ? 0.05 : 0.048) * settings.fontSizeScale);
  const startIdx = Math.max(0, safeIdx - 4);
  const endIdx = Math.min(lyrics.length - 1, safeIdx + 5);

  for (let i = startIdx; i <= endIdx; i++) {
    const dist = i - virtualIdx;
    const absDist = Math.abs(dist);
    const rowY = lyricsBlockTopY + i * lyricRowGap;
    const isFocused = i === activeIdx;

    const lineScale = isFocused ? lerp(1.0, 1.06, lineTransition) : lerp(0.98, 0.9, clamp(absDist / 2.5, 0, 1));
    const lineAlpha = isFocused ? 1 : clamp(0.42 - absDist * 0.08, 0.14, 0.42);

    ctx.save();
    ctx.translate(leftX + 8, rowY);
    ctx.scale(lineScale, lineScale);
    ctx.globalAlpha = lineAlpha * layer.opacity;

    if (!isFocused && absDist > 1.2 && settings.motionBlur) {
      ctx.filter = `blur(${Math.min(4, (absDist - 1) * 1.4).toFixed(1)}px)`;
    }

    ctx.font = `800 ${baseFont}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const words = parseEmphasisWords(lyrics[i].text);
    const maxW = cardW - 24;

    // Wrap into rows
    const rows: typeof words[] = [];
    let curRow: typeof words = [];
    let curW = 0;
    for (const w of words) {
      const ww = ctx.measureText(w.text + ' ').width;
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

    const subLh = baseFont * 1.18;
    const topSubY = -((rows.length - 1) * subLh) / 2;
    const activeWordPos = isFocused ? lineProg * words.length : i < activeIdx ? words.length : -1;

    let wordCursor = 0;
    rows.forEach((rowWords, rIdx) => {
      let wx = 0;
      const wy = topSubY + rIdx * subLh;
      rowWords.forEach((wordObj) => {
        const wText = wordObj.text + ' ';
        const ww = ctx.measureText(wText).width;
        if (isFocused) {
          const wordSung = clamp(activeWordPos - wordCursor + 0.35, 0, 1);
          const lift = wordSung > 0 && wordSung < 1 ? -5 * Math.sin(wordSung * Math.PI) : 0;
          ctx.fillStyle =
            wordSung > 0.25
              ? wordObj.emphasized
                ? spotifyGreen
                : '#FFFFFF'
              : 'rgba(255, 255, 255, 0.42)';
          ctx.fillText(wordObj.text, wx, wy + lift);
        } else {
          ctx.fillStyle = i < activeIdx ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.72)';
          ctx.fillText(wordObj.text, wx, wy);
        }
        wx += ww;
        wordCursor++;
      });
    });

    ctx.restore();
  }

  ctx.restore();
}

function renderSwissKineticLyrics(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];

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

  const words = line.text.split(/\s+/).filter(Boolean);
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

  let wIdx = 0;
  rows.forEach((row, rIdx) => {
    let x = margin + Math.max(-margin * 0.5, layer.x * width * 0.4);
    const y = startY + rIdx * lh;
    row.forEach((word) => {
      const prog = easeOutExpo(clamp((lineElapsed - wIdx * 0.07) / 0.24, 0, 1));
      const wordW = ctx.measureText(word + ' ').width;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 4, y - baseFont * 0.65, wordW + 8, baseFont * 1.25);
      ctx.clip();

      const slideY = (1 - prog) * baseFont * 1.1;
      ctx.fillStyle = wIdx === words.length - 1 ? palette.accent : palette.textOnLight;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(word, x, y + slideY);
      ctx.restore();

      x += wordW;
      wIdx++;
    });
  });

  ctx.fillStyle = palette.accent;
  const barW = (width - margin * 2) * clamp(0.12 + metrics.energy * 0.88, 0.1, 1);
  ctx.fillRect(margin, height - margin * 1.8 - 2, barW, 4);
  ctx.restore();
}

function drawSafeHud(input: RenderFrameInput, layer: LayerItem, activeIdx: number) {
  const { ctx, width, height, time, settings, lyrics } = input;
  const preset = activeIdx >= 0 ? (lyrics[activeIdx].presetOverride ?? settings.preset) : settings.preset;
  const isLightBg =
    preset === 'swiss-kinetic' ||
    preset === 'polaroid-cinema' ||
    isExtendedCodingLightBg(preset) ||
    (preset === 'collage-whip' && activeIdx >= 0 && activeIdx % 2 === 1) ||
    (preset === 'pop-starburst' && activeIdx >= 0 && activeIdx % 3 === 1);
  const hudColor = isLightBg ? 'rgba(12,12,14,0.75)' : 'rgba(250,250,250,0.75)';

  const pad = Math.round(Math.min(width, height) * 0.055);
  const fontSize = Math.max(16, Math.round(Math.min(width, height) * 0.02));

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.fillStyle = hudColor;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;

  const mins = Math.floor(time / 60);
  const secs = Math.floor(time % 60);
  const frames = Math.floor((time % 1) * 60);
  const tc = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${settings.artist.toUpperCase()} / ${settings.title.toUpperCase()}`, pad, pad);

  ctx.textAlign = 'right';
  const beatTag =
    settings.beatMode === 'none'
      ? 'SMOOTH'
      : settings.beatMode === 'audio'
        ? 'AUDIO SYNC'
        : `${settings.bpm} BPM`;
  ctx.fillText(`${beatTag}  ${tc}`, width - pad, pad);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  const sceneLabel =
    activeIdx >= 0
      ? `SCENE ${String(activeIdx + 1).padStart(2, '0')}/${String(lyrics.length).padStart(2, '0')}`
      : 'STANDBY';
  ctx.fillText(sceneLabel, pad, height - pad);
  ctx.restore();
}

function drawBackgroundLayer(input: RenderFrameInput, layer: LayerItem, activeIdx: number, lineElapsed: number) {
  const { ctx, width, height, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const preset = activeIdx >= 0 ? (input.lyrics[activeIdx].presetOverride ?? settings.preset) : settings.preset;

  let bg = palette.bgDark;
  if (preset === 'swiss-kinetic') {
    bg = palette.bgLight;
  } else if (preset === 'code-rain') {
    bg = '#050608';
  } else if (isExtendedCodingPreset(preset)) {
    bg = getExtendedCodingBackground(preset);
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
      drawSafeHud(input, layer, activeIdx);
      continue;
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
          const palette = PALETTES[settings.palette];
          ctx.save();
          ctx.globalAlpha = layer.opacity;
          ctx.fillStyle = preset === 'polaroid-cinema' ? '#18181B' : palette.textOnDark;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const titleSize = Math.round(Math.min(width, height) * 0.065);
          ctx.font = `800 ${titleSize}px "${settings.font}", sans-serif`;
          ctx.fillText(settings.title.toUpperCase(), width / 2, height / 2 - titleSize * 0.45);
          ctx.fillStyle = palette.accent;
          ctx.font = `600 ${Math.round(titleSize * 0.4)}px "JetBrains Mono", monospace`;
          ctx.fillText(settings.artist.toUpperCase(), width / 2, height / 2 + titleSize * 0.45);
          ctx.restore();
        } else {
          switch (preset) {
            case 'collage-whip':
              renderCollageWhipLyrics(input, layer, activeIdx, lineElapsed, lineDuration);
              break;
            case 'camera-stack':
              renderCameraStackLyrics(input, layer, activeIdx, lineElapsed);
              break;
            case 'threshold-glitch':
              renderThresholdGlitchLyrics(input, layer, activeIdx, lineElapsed);
              break;
            case 'swiss-kinetic':
              renderSwissKineticLyrics(input, layer, activeIdx, lineElapsed);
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
              if (isExtendedCodingPreset(preset)) {
                renderExtendedCodingPreset(preset, input, layer, activeIdx, lineElapsed, lineDuration);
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
