import { LayerItem, PALETTES, StylePresetId } from '../types';
import { parseEmphasisWords, stripEmphasisMarkers } from './fx';
import { computeWordTrackState, hasCustomBackgroundMedia, RenderFrameInput } from './renderer';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1));
}

function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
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

// 4x4 Bayer matrix for authentic One-Bit Dither pattern
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function isOpenMotionPreset(preset: StylePresetId): boolean {
  return (
    preset === 'echo-stack' ||
    preset === 'neon-outline' ||
    preset === 'shutter-bands' ||
    preset === 'corner-frames' ||
    preset === 'one-bit-dither' ||
    preset === 'aurora-gradient'
  );
}

export function getOpenMotionBackground(preset: StylePresetId, activeIdx: number): string {
  switch (preset) {
    case 'echo-stack':
      return activeIdx >= 0 && activeIdx % 2 === 1 ? '#EFE8DA' : '#14172A';
    case 'neon-outline':
      return '#0C0A10';
    case 'shutter-bands':
      return activeIdx >= 0 && activeIdx % 2 === 1 ? '#F2EEE6' : '#0E1A2B';
    case 'corner-frames':
      return '#0A1220';
    case 'one-bit-dither':
      return activeIdx >= 0 && activeIdx % 2 === 1 ? '#F5F1E8' : '#0F1830';
    case 'aurora-gradient':
      return '#0B0610';
    default:
      return '#09090B';
  }
}

export function isOpenMotionLightBg(preset: StylePresetId, activeIdx: number): boolean {
  if (preset === 'echo-stack' || preset === 'shutter-bands' || preset === 'one-bit-dither') {
    return activeIdx >= 0 && activeIdx % 2 === 1;
  }
  return false;
}

// 1. OpenMotion · Echo Stack Type
function renderEchoStack(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const isPaper = activeIdx % 2 === 1;
  const isWordCam = settings.cameraMode === 'word';

  const cleanWords = stripEmphasisMarkers(line.text).split(/\s+/).filter(Boolean);
  const wt = computeWordTrackState(cleanWords, lineElapsed, lineDuration, line.words, line.time);

  // In word mode, stack the active word itself as a bold kinetic echo; in line mode, stack the punchy phrase
  const displayPhrase = (
    isWordCam ? cleanWords[wt.activeWordIdx] ?? cleanWords[0] ?? '' : cleanWords.join(' ')
  ).toUpperCase();

  const ink = isPaper ? '#14172A' : '#F4F1EA';
  const accent = palette.accent || '#F2602B';

  const rowCount = height > width ? 7 : 5;
  const heroRow = Math.floor(rowCount / 2);
  const baseFont = Math.round(
    Math.min(width, height) * (displayPhrase.length > 14 ? 0.092 : displayPhrase.length > 8 ? 0.125 : 0.165) * settings.fontSizeScale
  );

  // Measure and fit hero word safely inside canvas width (never crop hero row per OpenMotion review rule)
  ctx.save();
  ctx.font = `900 ${baseFont}px "${settings.font}", sans-serif`;
  const rawW = ctx.measureText(displayPhrase).width;
  const fitScale = rawW > width * 0.88 ? (width * 0.88) / rawW : 1;
  const finalFont = Math.max(28, Math.round(baseFont * fitScale));
  const rowGap = finalFont * 1.06;

  const beatTime = isWordCam ? wt.wordElapsed : lineElapsed;
  const collapseOut =
    lineDuration > 0.7 && lineElapsed > lineDuration - 0.24
      ? easeInOutCubic((lineElapsed - (lineDuration - 0.24)) / 0.24)
      : 0;
  const beatBoost = 1 + metrics.beatHit * 0.08 * settings.beatZoomStrength;
  const turningSkew = activeIdx % 4 === 2 ? -0.08 * settings.motionIntensity : 0;

  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180 + turningSkew);
  ctx.scale(layer.scale * beatBoost, layer.scale * beatBoost);

  ctx.font = `900 ${finalFont}px "${settings.font}", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let r = 0; r < rowCount; r++) {
    const dist = r - heroRow;
    const absDist = Math.abs(dist);
    const delay = r * 0.065; // 65ms top-to-bottom stamp stagger
    const stampProg = easeOutExpo(clamp((beatTime - delay) / 0.18, 0, 1));
    if (stampProg <= 0.01) continue;

    // Echo rows trail hero row with subtle x-offset and collapse toward center before next beat
    const y = lerp(dist * rowGap, 0, collapseOut);
    const echoPhase = Math.sin(input.time * 5.2 - absDist * 0.65) * 14 * settings.motionIntensity;
    const xOff = dist === 0 ? 0 : (dist > 0 ? 1 : -1) * absDist * 18 * settings.motionIntensity + echoPhase * (1 - collapseOut);
    const settleScale = lerp(1.07, 1.0, stampProg);

    ctx.save();
    ctx.translate(xOff, y);
    ctx.scale(settleScale, settleScale);

    const isHero = dist === 0;
    const isSolid = isHero || absDist % 2 === 0;
    const rowAlpha = isHero ? 1 : clamp(0.88 - absDist * 0.16, 0.22, 0.85) * (1 - collapseOut * 0.75);
    ctx.globalAlpha = rowAlpha * layer.opacity;

    if (isHero) {
      // Single bold accent bar behind or accent fill for hero row
      ctx.fillStyle = accent;
      ctx.fillText(displayPhrase, 0, 0);
    } else if (isSolid) {
      ctx.fillStyle = ink;
      ctx.fillText(displayPhrase, 0, 0);
    } else {
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(2, finalFont * 0.022);
      ctx.strokeText(displayPhrase, 0, 0);
    }
    ctx.restore();
  }

  ctx.restore();
}

// 2. OpenMotion · Neon Outline Type
function renderNeonOutline(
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

  const outlineColor = palette.accent === '#FF3B1D' ? '#FF8A3D' : palette.accent;
  const fillColor = '#FFF6EC';
  const words = parseEmphasisWords(line.text);
  const wt = computeWordTrackState(
    words.map((w) => w.text),
    lineElapsed,
    lineDuration,
    line.words,
    line.time
  );

  const baseFont = Math.round(Math.min(width, height) * 0.108 * settings.fontSizeScale);
  ctx.save();
  ctx.font = `900 ${baseFont}px "${settings.font}", sans-serif`;

  const maxW = width * 0.76;
  const rows: typeof words[] = [];
  let curRow: typeof words = [];
  let curW = 0;
  for (const w of words) {
    const ww = ctx.measureText(w.text.toUpperCase() + ' ').width;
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

  const lh = baseFont * 1.14;
  const startY = -((rows.length - 1) * lh) / 2;

  const wordLayout: { word: string; emphasized: boolean; cx: number; cy: number; w: number; idx: number }[] = [];
  let maxRowW = 0;
  let wIdx = 0;
  rows.forEach((row, rIdx) => {
    const widths = row.map((w) => ctx.measureText(w.text.toUpperCase() + ' ').width);
    const totalW = widths.reduce((a, b) => a + b, 0);
    maxRowW = Math.max(maxRowW, totalW);
    let x = -totalW / 2;
    const y = startY + rIdx * lh;
    row.forEach((wObj, cIdx) => {
      const ww = widths[cIdx];
      wordLayout.push({
        word: wObj.text.toUpperCase(),
        emphasized: wObj.emphasized,
        cx: x + ww / 2,
        cy: y,
        w: ww,
        idx: wIdx++,
      });
      x += ww;
    });
  });

  const blockW = Math.min(width * 0.88, Math.max(width * 0.36, maxRowW + baseFont * 0.9));
  const blockH = Math.max(baseFont * 1.8, rows.length * lh + baseFont * 0.85);

  let focusX = 0;
  let focusY = 0;
  let camZoom = 1 + metrics.beatHit * 0.08 * settings.beatZoomStrength;
  if (isWordCam && wordLayout.length > 0) {
    const prev = wordLayout[wt.prevWordIdx] ?? wordLayout[0];
    const cur = wordLayout[wt.activeWordIdx] ?? wordLayout[0];
    focusX = lerp(prev.cx, cur.cx, wt.snapEase);
    focusY = lerp(prev.cy, cur.cy, wt.snapEase);
    camZoom *= 1.38 + (1 - wt.snapEase) * 0.14 * settings.motionIntensity;
  }

  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(layer.scale * camZoom, layer.scale * camZoom);
  if (isWordCam) {
    ctx.translate(-focusX * 0.9, -focusY * 0.9);
  }

  // 3 nested glowing neon frames scaling out from the word block (120ms stagger)
  for (let f = 0; f < 3; f++) {
    const fProg = easeOutExpo(clamp((lineElapsed - f * 0.12) / 0.42, 0, 1));
    if (fProg <= 0.01) continue;
    const pad = (f + 1) * 28;
    const fw = (blockW + pad * 2) * lerp(0.84, 1.0, fProg);
    const fh = (blockH + pad * 2) * lerp(0.84, 1.0, fProg);

    ctx.save();
    ctx.globalAlpha = (0.55 - f * 0.14) * layer.opacity;
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = Math.max(1.5, 2.2 - f * 0.3);
    ctx.shadowColor = outlineColor;
    ctx.shadowBlur = 10;
    const rot = f === 2 ? Math.sin(input.time * 0.8 + activeIdx) * 0.025 * settings.motionIntensity : 0;
    ctx.rotate(rot);
    drawRoundedRect(ctx, -fw / 2, -fh / 2, fw, fh, 10 + f * 4);
    ctx.stroke();
    ctx.restore();
  }

  // Letter-by-letter neon outline -> switch-on fill with single 2-frame flicker
  ctx.font = `900 ${baseFont}px "${settings.font}", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let globalCharIdx = 0;
  wordLayout.forEach((item) => {
    const isActWord = isWordCam && item.idx === wt.activeWordIdx;
    const chars = Array.from(item.word);
    const wordDrawW = ctx.measureText(item.word).width;
    let cx = item.cx - wordDrawW / 2;

    ctx.save();
    if (isWordCam && !isActWord) {
      ctx.globalAlpha = layer.opacity * 0.34;
    }

    chars.forEach((ch, ci) => {
      const chW = ctx.measureText(ch).width;
      const fillStart = isWordCam
        ? (wt.wordStarts[item.idx] ?? 0) + ci * 0.032
        : 0.16 + globalCharIdx * 0.045;
      const elapsedSinceFill = lineElapsed - fillStart;
      // Single realistic neon tube flicker (off for ~35ms right after switch-on)
      const isFlickerOff = elapsedSinceFill > 0.04 && elapsedSinceFill < 0.075;
      const isFilled = elapsedSinceFill >= 0 && !isFlickerOff;

      // Glowing 2.2px neon outline always present
      ctx.save();
      ctx.strokeStyle = item.emphasized ? '#FF3D7F' : outlineColor;
      ctx.lineWidth = Math.max(2, baseFont * 0.022);
      ctx.shadowColor = item.emphasized ? '#FF3D7F' : outlineColor;
      ctx.shadowBlur = isFilled ? 12 : 8;
      ctx.strokeText(ch, cx, item.cy);
      ctx.restore();

      if (isFilled) {
        ctx.fillStyle = item.emphasized ? '#FF3D7F' : fillColor;
        ctx.fillText(ch, cx, item.cy);
      }

      cx += chW;
      globalCharIdx++;
    });

    ctx.restore();
  });

  ctx.restore();
}

// 3. OpenMotion · Shutter Bands
function renderShutterBands(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const line = lyrics[activeIdx];
  const isAlt = activeIdx % 2 === 1;
  const isWordCam = settings.cameraMode === 'word';

  const navy = '#0E1A2B';
  const ivory = '#F2EEE6';
  const accent = palette.accent || '#FF5A1F';

  const words = stripEmphasisMarkers(line.text).split(/\s+/).filter(Boolean);
  const wt = computeWordTrackState(words, lineElapsed, lineDuration, line.words, line.time);

  // Split words into up to 3 bold full-width alternating rows (per OpenMotion Shutter Bands Look)
  const chunkCount = Math.min(3, Math.max(1, words.length));
  const rowTexts: string[] = [];
  const perRow = Math.ceil(words.length / chunkCount);
  for (let i = 0; i < words.length; i += perRow) {
    rowTexts.push(words.slice(i, i + perRow).join(' ').toUpperCase());
  }

  const lineProg = clamp(lineElapsed / Math.max(0.5, lineDuration), 0, 1);
  // Slow 4% scale push on held text so the frame never freezes
  const slowPush = lerp(1.0, 1.045, lineProg) * (1 + metrics.beatHit * 0.05 * settings.beatZoomStrength);

  ctx.save();
  ctx.globalAlpha = layer.opacity;

  const bandH = height / Math.max(3, rowTexts.length);
  const startY = (height - bandH * rowTexts.length) / 2;

  // Draw alternating light/dark full-width rows sliding in expo-out (450ms)
  rowTexts.forEach((rText, rIdx) => {
    const enterEase = easeOutExpo(clamp((lineElapsed - rIdx * 0.08) / 0.42, 0, 1));
    const dir = rIdx % 2 === 0 ? 1 : -1;
    const slideX = (1 - enterEase) * width * 0.55 * dir * settings.motionIntensity;
    const ry = startY + rIdx * bandH;

    const isAccentRow = rIdx === rowTexts.length - 1;
    const rowBg = isAccentRow ? accent : (rIdx + (isAlt ? 1 : 0)) % 2 === 0 ? navy : ivory;
    const rowFg = isAccentRow ? '#FFFFFF' : rowBg === navy ? ivory : navy;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, ry, width, bandH + 1);
    ctx.clip();

    const hasBgMedia = hasCustomBackgroundMedia(input.layers);
    ctx.save();
    ctx.globalAlpha = (hasBgMedia ? 0.48 : 1) * layer.opacity;
    ctx.fillStyle = rowBg;
    ctx.fillRect(0, ry, width, bandH + 1);
    ctx.restore();

    const fontSize = Math.round(
      Math.min(width * 0.14, bandH * 0.44) * settings.fontSizeScale
    );
    ctx.font = `900 ${fontSize}px "${settings.font}", sans-serif`;
    const tw = ctx.measureText(rText).width;
    const fit = tw > width * 0.86 ? (width * 0.86) / tw : 1;

    const activeRowIdx = Math.min(rowTexts.length - 1, Math.floor(wt.activeWordIdx / Math.max(1, perRow)));
    const focusBoost = isWordCam && rIdx === activeRowIdx ? 1.14 + (1 - wt.snapEase) * 0.1 : 1.0;

    ctx.translate(width / 2 + layer.x * width + slideX, ry + bandH / 2 + layer.y * height * 0.35);
    ctx.scale(layer.scale * slowPush * fit * focusBoost, layer.scale * slowPush * fit * focusBoost);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rowFg;
    if (isWordCam && rIdx !== activeRowIdx) {
      ctx.globalAlpha = 0.42 * layer.opacity;
    }
    ctx.fillText(rText, 0, 0);
    ctx.restore();
  });

  // 6 horizontal shutter transition strips sliding across on scene enter (340ms, 32ms stagger)
  const shutterTotal = 0.52;
  if (lineElapsed < shutterTotal) {
    const strips = 6;
    const sh = height / strips;
    for (let s = 0; s < strips; s++) {
      const localT = clamp((lineElapsed - s * 0.032) / 0.32, 0, 1);
      if (localT >= 1) continue;
      const exitEase = easeInOutCubic(localT);
      const fromRight = s % 2 === 1;
      const x = fromRight ? -width * exitEase : width * exitEase;
      ctx.fillStyle = s % 3 === 0 ? accent : s % 2 === 0 ? navy : ivory;
      ctx.fillRect(x, s * sh, width, sh + 2);
    }
  }

  ctx.restore();
}

// 4. OpenMotion · Corner Frames
function renderCornerFrames(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const line = lyrics[activeIdx];
  const isWordCam = settings.cameraMode === 'word';

  const cyan = '#5BE0E6';
  const lime = '#B8F25C';

  // Faint 40px technical grid at 6% opacity + soft horizontal scan line
  ctx.save();
  ctx.strokeStyle = 'rgba(91, 224, 230, 0.06)';
  ctx.lineWidth = 1;
  const gridStep = 44;
  ctx.beginPath();
  for (let gx = 0; gx < width; gx += gridStep) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
  }
  for (let gy = 0; gy < height; gy += gridStep) {
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
  }
  ctx.stroke();

  const scanY = ((input.time * 0.24) % 1) * height;
  const scanGrad = ctx.createLinearGradient(0, scanY - 36, 0, scanY + 36);
  scanGrad.addColorStop(0, 'rgba(91, 224, 230, 0)');
  scanGrad.addColorStop(0.5, 'rgba(91, 224, 230, 0.14)');
  scanGrad.addColorStop(1, 'rgba(91, 224, 230, 0)');
  ctx.fillStyle = scanGrad;
  ctx.fillRect(0, scanY - 36, width, 72);
  ctx.restore();

  const words = parseEmphasisWords(line.text);
  const wt = computeWordTrackState(
    words.map((w) => w.text),
    lineElapsed,
    lineDuration,
    line.words,
    line.time
  );

  const baseFont = Math.round(Math.min(width, height) * 0.078 * settings.fontSizeScale);
  ctx.save();
  ctx.font = `700 ${baseFont}px "${settings.font}", sans-serif`;

  const maxW = width * 0.74;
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

  const lh = baseFont * 1.24;
  const startY = -((rows.length - 1) * lh) / 2;

  const wordBoxes: { word: string; emphasized: boolean; cx: number; cy: number; w: number; h: number; idx: number }[] = [];
  let maxRowW = 0;
  let wi = 0;
  rows.forEach((row, rIdx) => {
    const widths = row.map((w) => ctx.measureText(w.text + ' ').width);
    const totalW = widths.reduce((a, b) => a + b, 0);
    maxRowW = Math.max(maxRowW, totalW);
    let x = -totalW / 2;
    const y = startY + rIdx * lh;
    row.forEach((wObj, cIdx) => {
      const ww = widths[cIdx];
      const ownW = ctx.measureText(wObj.text).width;
      wordBoxes.push({
        word: wObj.text,
        emphasized: wObj.emphasized,
        cx: x + ownW / 2,
        cy: y,
        w: ownW,
        h: baseFont,
        idx: wi++,
      });
      x += ww;
    });
  });

  // Target rectangle enclosed by the 4 gliding L-shaped corner brackets
  let boxCx = 0;
  let boxCy = 0;
  let boxW = Math.max(width * 0.34, maxRowW + 76);
  let boxH = Math.max(baseFont * 1.9, rows.length * lh + 66);

  const lineGlide = easeInOutCubic(clamp(lineElapsed / 0.45, 0, 1));
  if (isWordCam && wordBoxes.length > 0) {
    const prev = wordBoxes[wt.prevWordIdx] ?? wordBoxes[0];
    const cur = wordBoxes[wt.activeWordIdx] ?? wordBoxes[0];
    boxCx = lerp(prev.cx, cur.cx, wt.snapEase);
    boxCy = lerp(prev.cy, cur.cy, wt.snapEase);
    boxW = lerp(prev.w, cur.w, wt.snapEase) + 64;
    boxH = baseFont * 1.55;
  } else {
    // Brackets glide smoothly from outer screen edges into tight headline frame
    boxW = lerp(width * 0.86, boxW, lineGlide);
    boxH = lerp(height * 0.56, boxH, lineGlide);
  }

  const camZoom =
    (isWordCam ? 1.32 + (1 - wt.snapEase) * 0.12 * settings.motionIntensity : 1.0) *
    (1 + metrics.beatHit * 0.06 * settings.beatZoomStrength) *
    layer.scale;

  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(camZoom, camZoom);
  if (isWordCam) {
    ctx.translate(-boxCx * 0.85, -boxCy * 0.85);
  }

  // Dark tech UI card behind enclosed target
  const bx = boxCx - boxW / 2;
  const by = boxCy - boxH / 2;
  ctx.fillStyle = 'rgba(16, 28, 46, 0.78)';
  ctx.fillRect(bx, by, boxW, boxH);
  ctx.strokeStyle = 'rgba(91, 224, 230, 0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, boxW, boxH);

  // Draw lyrics inside the frame
  ctx.font = `700 ${baseFont}px "${settings.font}", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  wordBoxes.forEach((wb) => {
    const isAct = !isWordCam || wb.idx === wt.activeWordIdx;
    ctx.save();
    ctx.globalAlpha = (isAct ? 1 : 0.3) * layer.opacity;
    ctx.fillStyle = wb.emphasized ? lime : '#F8FAFC';
    ctx.fillText(wb.word, wb.cx, wb.cy);
    ctx.restore();
  });

  // 4 L-shaped cyan corner brackets (46px arms, 4px stroke)
  const arm = Math.min(46, boxW * 0.25, boxH * 0.32);
  ctx.strokeStyle = cyan;
  ctx.lineWidth = 4;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(bx, by + arm);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + arm, by);
  // Top-right
  ctx.moveTo(bx + boxW - arm, by);
  ctx.lineTo(bx + boxW, by);
  ctx.lineTo(bx + boxW, by + arm);
  // Bottom-left
  ctx.moveTo(bx, by + boxH - arm);
  ctx.lineTo(bx, by + boxH);
  ctx.lineTo(bx + arm, by + boxH);
  // Bottom-right
  ctx.moveTo(bx + boxW - arm, by + boxH);
  ctx.lineTo(bx + boxW, by + boxH);
  ctx.lineTo(bx + boxW, by + boxH - arm);
  ctx.stroke();

  // Mono target label riding above top-left corner + lime live signal dot
  const labelFont = Math.max(15, Math.round(Math.min(width, height) * 0.02));
  ctx.font = `700 ${labelFont}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = lime;
  ctx.beginPath();
  ctx.arc(bx + 8, by - 14 - labelFont * 0.4, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = cyan;
  const tagText = isWordCam
    ? `TARGET ${String(activeIdx + 1).padStart(2, '0')}.${String(wt.activeWordIdx + 1).padStart(2, '0')}`
    : `TARGET ${String(activeIdx + 1).padStart(2, '0')}`;
  ctx.fillText(tagText, bx + 22, by - 12);

  ctx.restore();
}

// 5. OpenMotion · One Bit Dither
function renderOneBitDither(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const line = lyrics[activeIdx];
  const isPaperBg = activeIdx % 2 === 1;
  const isWordCam = settings.cameraMode === 'word';

  const inkDark = '#0F1830';
  const inkLight = '#F5F1E8';
  const accent = '#FF4F6D';

  const bgInk = isPaperBg ? inkLight : inkDark;
  const dotInk = isPaperBg ? inkDark : inkLight;

  // Ordered 4x4 Bayer dither field (10px cells) resolving smoothly over 550ms
  const cell = Math.max(10, Math.round(Math.min(width, height) * 0.012));
  const resolveT = easeOutExpo(clamp(lineElapsed / 0.55, 0, 1));
  const pulse = metrics.beatHit * 0.15 * settings.beatZoomStrength;

  ctx.save();
  const hasBgMedia = hasCustomBackgroundMedia(input.layers);
  ctx.globalAlpha = (hasBgMedia ? 0.24 : 1) * layer.opacity;
  ctx.fillStyle = dotInk;

  const cols = Math.ceil(width / cell);
  const rowsGrid = Math.ceil(height / cell);
  for (let gy = 0; gy < rowsGrid; gy++) {
    const ny = gy / rowsGrid;
    for (let gx = 0; gx < cols; gx++) {
      const nx = gx / cols;
      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const dist = Math.hypot(dx, dy);
      const wave = 0.5 + 0.5 * Math.sin(dist * 10 - input.time * 2.4);
      const intensity = clamp((0.28 + wave * 0.35 + pulse) * resolveT, 0, 0.88);
      const threshold = (BAYER_4X4[gy & 3][gx & 3] + 0.5) / 16;
      if (intensity > threshold) {
        ctx.fillRect(gx * cell, gy * cell, cell - 1, cell - 1);
      }
    }
  }

  // Solid crisp headline card so text NEVER sits on dither noise (OpenMotion Avoid rule)
  const words = parseEmphasisWords(line.text);
  const wt = computeWordTrackState(
    words.map((w) => w.text),
    lineElapsed,
    lineDuration,
    line.words,
    line.time
  );

  const baseFont = Math.round(Math.min(width, height) * 0.072 * settings.fontSizeScale);
  ctx.font = `700 ${baseFont}px "${settings.font}", sans-serif`;
  const maxW = width * 0.72;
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

  const lh = baseFont * 1.12;
  const cardW = Math.min(width * 0.86, Math.max(width * 0.48, maxW + 76));
  const cardH = Math.max(baseFont * 2.2, rows.length * lh + 84);

  // 2-frame glitch offset pop-in, then rock-steady while read
  const glitchOff = lineElapsed < 0.06 ? 14 : lineElapsed < 0.1 ? -8 : 0;
  const camZoom =
    (isWordCam ? 1.24 + (1 - wt.snapEase) * 0.1 * settings.motionIntensity : 1.0) * layer.scale;

  ctx.save();
  ctx.translate(width / 2 + layer.x * width + glitchOff, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(camZoom, camZoom);

  // Hard offset shadow block
  ctx.fillStyle = dotInk;
  ctx.fillRect(-cardW / 2 + 12, -cardH / 2 + 12, cardW, cardH);

  // Solid card
  ctx.fillStyle = bgInk;
  ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
  ctx.strokeStyle = dotInk;
  ctx.lineWidth = 4;
  ctx.strokeRect(-cardW / 2, -cardH / 2, cardW, cardH);

  // Single small accent square mark in top-left corner of card
  ctx.fillStyle = accent;
  ctx.fillRect(-cardW / 2 + 16, -cardH / 2 + 16, 14, 14);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const startY = -((rows.length - 1) * lh) / 2 + 4;
  let wIdx = 0;

  rows.forEach((row, rIdx) => {
    const widths = row.map((w) => ctx.measureText(w.text + ' ').width);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let x = -totalW / 2;
    const y = startY + rIdx * lh;

    row.forEach((wObj, cIdx) => {
      const ww = widths[cIdx];
      const ownW = ctx.measureText(wObj.text).width;
      const isAct = isWordCam && wIdx === wt.activeWordIdx;

      if (isAct || wObj.emphasized) {
        ctx.fillStyle = isAct ? dotInk : accent;
        ctx.fillRect(x - 6, y - baseFont * 0.56, ownW + 12, baseFont * 1.08);
        ctx.fillStyle = isAct ? bgInk : '#FFFFFF';
      } else {
        ctx.fillStyle = dotInk;
      }
      ctx.fillText(wObj.text, x, y);
      x += ww;
      wIdx++;
    });
  });
  ctx.restore();

  // Diagonal checkerboard block wipe transition on scene start (~420ms)
  if (lineElapsed < 0.42) {
    const blk = Math.max(56, Math.round(Math.min(width, height) * 0.085));
    const bCols = Math.ceil(width / blk);
    const bRows = Math.ceil(height / blk);
    ctx.fillStyle = dotInk;
    for (let r = 0; r < bRows; r++) {
      for (let c = 0; c < bCols; c++) {
        const diag = (r + c) / Math.max(1, bCols + bRows - 2);
        const reveal = lineElapsed / 0.42;
        if (diag > reveal) {
          ctx.fillRect(c * blk, r * blk, blk + 1, blk + 1);
        }
      }
    }
  }

  ctx.restore();
}

// 6. OpenMotion · Aurora Gradient
function renderAuroraGradient(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics, time } = input;
  const line = lyrics[activeIdx];
  const isWordCam = settings.cameraMode === 'word';

  // 3 slow continuously drifting aurora blobs (6-10s orbit, never pausing)
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  const blobs = [
    {
      color: 'rgba(232, 69, 154, 0.52)', // magenta #E8459A
      x: width * (0.3 + Math.sin(time * 0.68) * 0.18),
      y: height * (0.34 + Math.cos(time * 0.52) * 0.14),
      r: Math.min(width, height) * (0.48 + metrics.bass * 0.08),
    },
    {
      color: 'rgba(255, 181, 71, 0.42)', // amber #FFB547
      x: width * (0.72 + Math.cos(time * 0.58) * 0.16),
      y: height * (0.62 + Math.sin(time * 0.46) * 0.15),
      r: Math.min(width, height) * (0.44 + metrics.beatHit * 0.08 * settings.beatZoomStrength),
    },
    {
      color: 'rgba(122, 77, 255, 0.48)', // violet #7A4DFF
      x: width * (0.52 + Math.sin(time * 0.42 + 1.8) * 0.2),
      y: height * (0.5 + Math.cos(time * 0.62 + 1.1) * 0.18),
      r: Math.min(width, height) * 0.52,
    },
  ];

  ctx.globalCompositeOperation = 'screen';
  for (const b of blobs) {
    const grad = ctx.createRadialGradient(b.x, b.y, b.r * 0.04, b.x, b.y, b.r);
    grad.addColorStop(0, b.color);
    grad.addColorStop(1, 'rgba(11, 6, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalCompositeOperation = 'source-over';

  // Subtle dark scrim so white headline contrast holds over bright aurora positions (skipped over custom BG)
  if (!hasCustomBackgroundMedia(input.layers)) {
    ctx.fillStyle = 'rgba(11, 6, 16, 0.28)';
    ctx.fillRect(0, 0, width, height);
  }

  const words = parseEmphasisWords(line.text);
  const wt = computeWordTrackState(
    words.map((w) => w.text),
    lineElapsed,
    lineDuration,
    line.words,
    line.time
  );

  const baseFont = Math.round(Math.min(width, height) * 0.082 * settings.fontSizeScale);
  ctx.font = `700 ${baseFont}px "${settings.font}", sans-serif`;

  const maxW = width * 0.8;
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

  const lh = baseFont * 1.24;
  const startY = -((rows.length - 1) * lh) / 2;

  const wordLayout: { word: string; emphasized: boolean; cx: number; cy: number; idx: number }[] = [];
  let wi = 0;
  rows.forEach((row, rIdx) => {
    const widths = row.map((w) => ctx.measureText(w.text + ' ').width);
    const totalW = widths.reduce((a, b) => a + b, 0);
    let x = -totalW / 2;
    const y = startY + rIdx * lh;
    row.forEach((wObj, cIdx) => {
      const ww = widths[cIdx];
      wordLayout.push({
        word: wObj.text,
        emphasized: wObj.emphasized,
        cx: x + ww / 2,
        cy: y,
        idx: wi++,
      });
      x += ww;
    });
  });

  let focusX = 0;
  let focusY = 0;
  let camZoom = (1 + metrics.beatHit * 0.05 * settings.beatZoomStrength) * layer.scale;
  if (isWordCam && wordLayout.length > 0) {
    const prev = wordLayout[wt.prevWordIdx] ?? wordLayout[0];
    const cur = wordLayout[wt.activeWordIdx] ?? wordLayout[0];
    focusX = lerp(prev.cx, cur.cx, wt.snapEase);
    focusY = lerp(prev.cy, cur.cy, wt.snapEase);
    camZoom *= 1.34 + (1 - wt.snapEase) * 0.1 * settings.motionIntensity;
  }

  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(camZoom, camZoom);
  if (isWordCam) {
    ctx.translate(-focusX * 0.85, -focusY * 0.85);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Words fade up 24px with smooth blur clearing (350ms each, 110ms apart)
  wordLayout.forEach((wl) => {
    const startAt = isWordCam ? wt.wordStarts[wl.idx] ?? 0 : wl.idx * 0.11;
    const prog = easeOutExpo(clamp((lineElapsed - startAt) / 0.34, 0, 1));
    if (prog <= 0.01) return;

    const isAct = isWordCam && wl.idx === wt.activeWordIdx;
    const riseY = (1 - prog) * 26;
    const clearBlur = (1 - prog) * 10;

    ctx.save();
    ctx.translate(wl.cx, wl.cy + riseY);
    if (isAct) {
      ctx.scale(1.08, 1.08);
    }
    ctx.globalAlpha = prog * (isWordCam && !isAct ? 0.42 : 1) * layer.opacity;
    if (clearBlur > 0.6 && settings.motionBlur) {
      ctx.filter = `blur(${clearBlur.toFixed(1)}px)`;
    }
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = wl.emphasized || isAct ? '#FFB547' : '#FFFFFF';
    ctx.fillText(wl.word, 0, 0);
    ctx.restore();
  });

  ctx.restore();
}

export function renderOpenMotionPreset(
  preset: StylePresetId,
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
): void {
  switch (preset) {
    case 'echo-stack':
      renderEchoStack(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'neon-outline':
      renderNeonOutline(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'shutter-bands':
      renderShutterBands(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'corner-frames':
      renderCornerFrames(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'one-bit-dither':
      renderOneBitDither(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'aurora-gradient':
      renderAuroraGradient(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
  }
}
