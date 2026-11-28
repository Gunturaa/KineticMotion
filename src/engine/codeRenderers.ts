import { LayerItem, LyricLine, PALETTES, StylePresetId, TypingAnimationMode } from '../types';
import {
  computeWordTrackState,
  computeWordTypedCharCount,
  RenderFrameInput,
  WordTrackState,
} from './renderer';

function getMusicWordTyping(
  line: LyricLine,
  lineElapsed: number,
  lineDuration: number,
  musicEnergy: number,
  typingMode: TypingAnimationMode = 'flow'
): {
  cleanText: string;
  words: string[];
  wt: WordTrackState;
  typedChars: number;
  isTypingActive: boolean;
  isWordTyping: boolean;
} {
  const cleanText = line.text.replace(/\*/g, '').trim();
  const words = cleanText.split(/\s+/).filter(Boolean);
  const wt = computeWordTrackState(words, lineElapsed, lineDuration, line.words, line.time);
  const isWordTyping = typingMode === 'word';

  if (isWordTyping) {
    const typedChars = computeWordTypedCharCount(cleanText, wt, musicEnergy);
    const isTypingActive = wt.wordElapsed < wt.wordDuration * 0.78;
    return { cleanText, words, wt, typedChars, isTypingActive, isWordTyping };
  }

  // Classic smooth continuous typing flow across the sentence
  const flowDur = Math.min(Math.max(0.42, lineDuration * 0.58), 1.4);
  const typedChars = Math.max(1, Math.floor(clamp(lineElapsed / flowDur, 0, 1) * cleanText.length));
  const isTypingActive = lineElapsed < flowDur;
  return { cleanText, words, wt, typedChars, isTypingActive, isWordTyping };
}

interface CodeToken {
  text: string;
  color: string;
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

function drawMacWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  opts: {
    bg: string;
    headerBg: string;
    borderColor: string;
    titleColor: string;
    radius?: number;
    headerH?: number;
  }
) {
  const radius = opts.radius ?? 22;
  const headerH = opts.headerH ?? 54;

  // Elevation shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 22;
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = opts.bg;
  ctx.fill();
  ctx.restore();

  // Clip window interior
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  // Header bar
  ctx.fillStyle = opts.headerBg;
  ctx.fillRect(x, y, w, headerH);
  ctx.fillStyle = opts.borderColor;
  ctx.fillRect(x, y + headerH - 1, w, 1);

  // macOS Traffic Lights
  const dotR = Math.max(6, Math.round(headerH * 0.14));
  const dotY = y + headerH / 2;
  const startDotX = x + 26;
  const gap = dotR * 3.1;
  const colors = ['#FF5F56', '#FFBD2E', '#27C93F'];
  colors.forEach((c, idx) => {
    ctx.beginPath();
    ctx.arc(startDotX + idx * gap, dotY, dotR, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
  });

  // Centered title
  ctx.fillStyle = opts.titleColor;
  ctx.font = `600 ${Math.max(14, Math.round(headerH * 0.32))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + w / 2, dotY);

  ctx.restore();

  // Crisp outer window border
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = opts.borderColor;
  ctx.lineWidth = 2;
  ctx.stroke();

  return headerH;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const clean = text.replace(/\*/g, '');
  const words = clean.split(/\s+/).filter(Boolean);
  const rows: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) {
      rows.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) rows.push(cur);
  return rows.length > 0 ? rows : [''];
}

function drawTypedTokens(
  ctx: CanvasRenderingContext2D,
  tokens: CodeToken[],
  x: number,
  y: number,
  visibleChars: number
): number {
  let cx = x;
  let rem = visibleChars;
  for (const tok of tokens) {
    if (rem <= 0) break;
    const chunk = tok.text.slice(0, rem);
    rem -= chunk.length;
    ctx.fillStyle = tok.color;
    ctx.fillText(chunk, cx, y);
    cx += ctx.measureText(chunk).width;
  }
  return cx;
}

const WINDOW_CAMERA_POSES = [
  { zoom: 0.96, panX: -0.02, panY: 0.01, tilt: -0.02 },
  { zoom: 1.12, panX: 0.03, panY: -0.02, tilt: 0.025 },
  { zoom: 0.98, panX: 0.025, panY: 0.02, tilt: -0.03 },
  { zoom: 1.16, panX: -0.03, panY: -0.015, tilt: 0.015 },
  { zoom: 1.02, panX: 0, panY: 0.01, tilt: -0.012 },
];

function applyDynamicWindowCamera(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, time, lyrics, settings, metrics } = input;
  const isWordCam = settings.cameraMode === 'word' && activeIdx >= 0 && activeIdx < lyrics.length;

  if (isWordCam) {
    const activeLine = lyrics[activeIdx];
    const cleanWords = activeLine.text.replace(/\*/g, '').split(/\s+/).filter(Boolean);
    const wt = computeWordTrackState(cleanWords, lineElapsed, lineDuration, activeLine.words, activeLine.time);
    const m = clamp(settings.motionIntensity, 0.35, 1.5);
    const count = Math.max(1, wt.wordCount);
    const prevFrac = count > 1 ? wt.prevWordIdx / (count - 1) : 0.5;
    const curFrac = count > 1 ? wt.activeWordIdx / (count - 1) : 0.5;
    const smoothFrac = lerp(prevFrac, curFrac, wt.snapEase);

    // Macro follow left-to-right across the macOS window with word-step punch
    const wordPunch = (1 - wt.snapEase) * 0.14 * m;
    const zoom = (1.26 + Math.sin(smoothFrac * Math.PI) * 0.12 + wordPunch) * (1 + metrics.beatHit * 0.06 * settings.beatZoomStrength);
    const panX = lerp(0.15, -0.15, smoothFrac) * width * clamp(m, 0.45, 1.25);
    const panY = lerp(0.03, -0.03, smoothFrac) * height * clamp(m, 0.45, 1.25);
    const prevTilt = (wt.prevWordIdx % 2 === 0 ? 1 : -1) * 0.028 * m;
    const curTilt = (wt.activeWordIdx % 2 === 0 ? 1 : -1) * 0.028 * m;
    const tilt = lerp(prevTilt, curTilt, wt.snapEase) + (layer.rotation * Math.PI) / 180;

    ctx.translate(width / 2 + layer.x * width + panX, height / 2 + layer.y * height + panY);
    ctx.rotate(tilt);
    ctx.scale(layer.scale * zoom, layer.scale * zoom);
    return;
  }

  const poseCount = WINDOW_CAMERA_POSES.length;
  const pFrom = WINDOW_CAMERA_POSES[Math.max(0, activeIdx) % poseCount];
  const pTo = WINDOW_CAMERA_POSES[(Math.max(0, activeIdx) + 1) % poseCount];

  const prog = clamp(lineElapsed / Math.max(0.45, lineDuration), 0, 1);
  const ease = prog < 0.5 ? 4 * prog * prog * prog : 1 - Math.pow(-2 * prog + 2, 3) / 2;
  const m = settings.motionIntensity;

  const zoom = lerp(1.0, lerp(pFrom.zoom, pTo.zoom, ease), clamp(m, 0.3, 1.3)) * (1 + metrics.beatHit * 0.08 * settings.beatZoomStrength);
  const panX = lerp(pFrom.panX, pTo.panX, ease) * width * m + Math.sin(time * 0.63) * width * 0.006 * m;
  const panY = lerp(pFrom.panY, pTo.panY, ease) * height * m + Math.cos(time * 0.51) * height * 0.005 * m;
  const tilt = lerp(pFrom.tilt, pTo.tilt, ease) * m + Math.sin(time * 0.44) * 0.006 * m + (layer.rotation * Math.PI) / 180;

  ctx.translate(width / 2 + layer.x * width + panX, height / 2 + layer.y * height + panY);
  ctx.rotate(tilt);
  ctx.scale(layer.scale * zoom, layer.scale * zoom);
}

// 1. macOS VS Code Window
function renderMacOsVsCode(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings } = input;
  const isPortrait = height > width;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const winW = width * (isPortrait ? 0.9 : 0.84);
  const winH = height * (isPortrait ? 0.56 : 0.74);
  const wx = -winW / 2;
  const wy = -winH / 2;

  const headerH = drawMacWindow(ctx, wx, wy, winW, winH, `${settings.title.toLowerCase().replace(/\s+/g, '_')}.tsx - Visual Studio Code`, {
    bg: '#161821',
    headerBg: '#1E202B',
    borderColor: '#2E3244',
    titleColor: '#9CA3AF',
    headerH: Math.round(Math.min(width, height) * 0.05),
  });

  // Tab strip
  const tabH = Math.round(headerH * 0.85);
  ctx.fillStyle = '#13151D';
  ctx.fillRect(wx + 1, wy + headerH, winW - 2, tabH);
  ctx.fillStyle = '#161821';
  ctx.fillRect(wx + (isPortrait ? 1 : winW * 0.22), wy + headerH, winW * 0.3, tabH);
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(wx + (isPortrait ? 1 : winW * 0.22), wy + headerH, winW * 0.3, 3);

  const tabFont = Math.max(14, Math.round(tabH * 0.4));
  ctx.font = `600 ${tabFont}px "JetBrains Mono", monospace`;
  ctx.fillStyle = '#E2E8F0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('lyrics.tsx', wx + (isPortrait ? 18 : winW * 0.22 + 18), wy + headerH + tabH / 2);

  // Sidebar explorer on landscape
  const codeLeft = isPortrait ? wx + 22 : wx + winW * 0.22 + 22;
  if (!isPortrait) {
    ctx.fillStyle = '#12141C';
    ctx.fillRect(wx + 1, wy + headerH, winW * 0.22, winH - headerH - 1);
    ctx.fillStyle = '#2E3244';
    ctx.fillRect(wx + winW * 0.22, wy + headerH, 1, winH - headerH - 1);

    const files = ['EXPLORER', '  src/', '    lyrics.tsx', '    beat.ts', '    camera.ts', '    export.ts'];
    ctx.font = `500 ${Math.max(13, Math.round(tabFont * 0.95))}px "JetBrains Mono", monospace`;
    files.forEach((f, idx) => {
      ctx.fillStyle = idx === 2 ? '#38BDF8' : idx === 0 ? '#64748B' : '#94A3B8';
      ctx.fillText(f, wx + 18, wy + headerH + 34 + idx * (tabFont * 1.9));
    });
  }

  // Code Editor area
  const codeTop = wy + headerH + tabH + 26;
  const codeW = wx + winW - codeLeft - 24;
  const fontSize = Math.round(Math.min(width, height) * (isPortrait ? 0.032 : 0.03) * settings.fontSizeScale);
  const lineH = fontSize * 1.65;

  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Show surrounding lines + active typed lyric wrapped cleanly inside window
  const line = lyrics[activeIdx];
  const prevLine = activeIdx > 0 ? lyrics[activeIdx - 1] : null;
  const nextLine = activeIdx + 1 < lyrics.length ? lyrics[activeIdx + 1] : null;

  const { cleanText, typedChars: typedTotal, isTypingActive } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    input.metrics.energy,
    settings.typingMode
  );
  const wrappedActive = wrapTextLines(ctx, cleanText, codeW - fontSize * 4.5);

  let curY = codeTop;
  let lineNo = Math.max(1, activeIdx * 3 + 1);

  // Function header
  ctx.fillStyle = '#475569';
  ctx.fillText(String(lineNo++).padStart(2, '0'), codeLeft, curY);
  drawTypedTokens(
    ctx,
    [
      { text: 'export ', color: '#C084FC' },
      { text: 'function ', color: '#38BDF8' },
      { text: `Scene_${activeIdx + 1}`, color: '#FACC15' },
      { text: '() {', color: '#94A3B8' },
    ],
    codeLeft + fontSize * 2.2,
    curY,
    999
  );
  curY += lineH;

  if (prevLine) {
    ctx.globalAlpha = 0.45 * layer.opacity;
    ctx.fillStyle = '#475569';
    ctx.fillText(String(lineNo++).padStart(2, '0'), codeLeft, curY);
    const shortPrev = prevLine.text.length > 34 ? prevLine.text.slice(0, 34) + '...' : prevLine.text;
    ctx.fillStyle = '#64748B';
    ctx.fillText(`  // ${shortPrev}`, codeLeft + fontSize * 2.2, curY);
    curY += lineH;
    ctx.globalAlpha = layer.opacity;
  }

  // Active lyric return statement
  ctx.fillStyle = '#475569';
  ctx.fillText(String(lineNo++).padStart(2, '0'), codeLeft, curY);
  drawTypedTokens(
    ctx,
    [
      { text: '  return ', color: '#C084FC' },
      { text: '<Lyric ', color: '#38BDF8' },
      { text: 'active', color: '#4ADE80' },
      { text: '>', color: '#38BDF8' },
    ],
    codeLeft + fontSize * 2.2,
    curY,
    999
  );
  curY += lineH;

  let remaining = typedTotal;
  wrappedActive.forEach((rowStr, rIdx) => {
    const showCount = clamp(remaining, 0, rowStr.length);
    remaining -= rowStr.length + 1;

    // Active line highlight
    ctx.fillStyle = 'rgba(56, 189, 248, 0.11)';
    ctx.fillRect(codeLeft - 10, curY - lineH * 0.46, codeW + 14, lineH * 0.92);

    ctx.fillStyle = '#94A3B8';
    ctx.fillText(String(lineNo++).padStart(2, '0'), codeLeft, curY);

    const typedPart = rowStr.slice(0, showCount);
    ctx.fillStyle = '#F8FAFC';
    const textX = codeLeft + fontSize * 3.4;
    ctx.fillText(typedPart, textX, curY);

    if (showCount > 0 && (remaining <= 0 || rIdx === wrappedActive.length - 1)) {
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        const cx = textX + ctx.measureText(typedPart).width;
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(cx + 3, curY - fontSize * 0.55, 4, fontSize * 1.1);
      }
    }
    curY += lineH;
  });

  ctx.fillStyle = '#475569';
  ctx.fillText(String(lineNo++).padStart(2, '0'), codeLeft, curY);
  drawTypedTokens(ctx, [{ text: '  </Lyric>;', color: '#38BDF8' }], codeLeft + fontSize * 2.2, curY, 999);
  curY += lineH;

  if (nextLine && curY < wy + winH - 50) {
    ctx.globalAlpha = 0.35 * layer.opacity;
    ctx.fillStyle = '#475569';
    ctx.fillText(String(lineNo++).padStart(2, '0'), codeLeft, curY);
    const shortNext = nextLine.text.length > 32 ? nextLine.text.slice(0, 32) + '...' : nextLine.text;
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(`  // next: "${shortNext}"`, codeLeft + fontSize * 2.2, curY);
    ctx.globalAlpha = layer.opacity;
  }

  // Bottom status bar
  const statusH = Math.round(headerH * 0.6);
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(wx + 1, wy + winH - statusH - 1, winW - 2, statusH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `600 ${Math.max(12, Math.round(statusH * 0.45))}px "JetBrains Mono", monospace`;
  ctx.fillText(`main*   TypeScript JSX   Ln ${lineNo}, Col ${typedTotal}`, wx + 18, wy + winH - statusH / 2 - 1);

  ctx.restore();
}

// 2. macOS Terminal Zsh
function renderMacOsTerminal(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings } = input;
  const isPortrait = height > width;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const winW = width * (isPortrait ? 0.9 : 0.8);
  const winH = height * (isPortrait ? 0.52 : 0.68);
  const wx = -winW / 2;
  const wy = -winH / 2;

  const headerH = drawMacWindow(ctx, wx, wy, winW, winH, `${settings.artist.toLowerCase().replace(/\s+/g, '')} : -zsh : 108x32`, {
    bg: '#0E0F12',
    headerBg: '#1C1D22',
    borderColor: '#32343D',
    titleColor: '#A1A1AA',
    headerH: Math.round(Math.min(width, height) * 0.048),
  });

  const pad = 28;
  const fontSize = Math.round(Math.min(width, height) * (isPortrait ? 0.032 : 0.031) * settings.fontSizeScale);
  const lineH = fontSize * 1.65;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let curY = wy + headerH + 34;
  const maxW = winW - pad * 2;

  // Previous 2 commands as history
  for (let i = Math.max(0, activeIdx - 2); i < activeIdx; i++) {
    ctx.globalAlpha = 0.42 * layer.opacity;
    const prevRows = wrapTextLines(ctx, `$ say "${lyrics[i].text}"`, maxW);
    ctx.fillStyle = '#4ADE80';
    ctx.fillText(prevRows[0], wx + pad, curY);
    curY += lineH;
  }

  ctx.globalAlpha = layer.opacity;
  // Active prompt line
  const promptText = `macbook@studio ~ % `;
  drawTypedTokens(
    ctx,
    [
      { text: 'macbook@studio ', color: '#4ADE80' },
      { text: '~ % ', color: '#38BDF8' },
      { text: 'echo', color: '#FACC15' },
    ],
    wx + pad,
    curY,
    999
  );
  curY += lineH * 1.1;

  const line = lyrics[activeIdx];
  const { cleanText, wt, typedChars, isTypingActive, isWordTyping } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    input.metrics.energy,
    settings.typingMode
  );
  const wrapped = wrapTextLines(ctx, `"${cleanText}"`, maxW - 12);
  const isDone = isWordTyping
    ? typedChars >= cleanText.length && wt.wordElapsed >= wt.wordDuration * 0.72
    : typedChars >= cleanText.length;
  let remaining = isDone ? cleanText.length + 2 : typedChars + 1;

  wrapped.forEach((rowStr, idx) => {
    const count = clamp(remaining, 0, rowStr.length);
    remaining -= rowStr.length + 1;
    const part = rowStr.slice(0, count);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(part, wx + pad + 8, curY);

    if (count > 0 && (remaining <= 0 || idx === wrapped.length - 1)) {
      const cx = wx + pad + 8 + ctx.measureText(part).width;
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        ctx.fillStyle = '#4ADE80';
        ctx.fillRect(cx + 4, curY - fontSize * 0.55, fontSize * 0.52, fontSize * 1.1);
      }
    }
    curY += lineH;
  });

  // Execution status line once typed
  if (isDone && curY < wy + winH - 28) {
    ctx.fillStyle = '#A1A1AA';
    ctx.fillText(`→ [exit 0] scene #${activeIdx + 1} (${promptText.length}ms)`, wx + pad, curY + 8);
  }

  ctx.restore();
}

// 3. macOS Spotlight Search
function renderMacOsSpotlight(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings } = input;
  const isPortrait = height > width;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const boxW = width * (isPortrait ? 0.88 : 0.72);
  const barH = Math.round(Math.min(width, height) * 0.105);
  const cardH = Math.round(Math.min(width, height) * (isPortrait ? 0.36 : 0.34));
  const totalH = barH + 14 + cardH;
  const bx = -boxW / 2;
  const by = -totalH / 2;

  // Search Pill
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, bx, by, boxW, barH, 20);
  ctx.fillStyle = 'rgba(30, 31, 38, 0.96)';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, bx, by, boxW, barH, 20);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Magnifying glass icon
  const iconX = bx + barH * 0.48;
  const iconY = by + barH / 2;
  const iconR = barH * 0.17;
  ctx.strokeStyle = '#A1A1AA';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(iconX, iconY - 2, iconR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(iconX + iconR * 0.72, iconY + iconR * 0.62);
  ctx.lineTo(iconX + iconR * 1.4, iconY + iconR * 1.3);
  ctx.stroke();

  // Typed lyric inside Spotlight bar
  const line = lyrics[activeIdx];
  const { cleanText, typedChars, isWordTyping } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    input.metrics.energy,
    settings.typingMode
  );
  const searchFont = Math.round(barH * 0.36 * settings.fontSizeScale);
  ctx.font = `600 ${searchFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let typed = cleanText.slice(0, typedChars);
  const maxBarTextW = boxW - barH * 1.85;
  while (ctx.measureText(typed).width > maxBarTextW && typed.length > 3) {
    typed = typed.slice(1);
  }

  const textStartX = bx + barH * 0.92;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(typed, textStartX, iconY);

  const cursorX = textStartX + ctx.measureText(typed).width;
  ctx.fillStyle = '#3B82F6';
  ctx.fillRect(cursorX + 4, iconY - searchFont * 0.55, 4, searchFont * 1.1);

  // ⌘K shortcut badge
  const badgeW = barH * 0.72;
  const badgeH = barH * 0.46;
  drawRoundedRect(ctx, bx + boxW - badgeW - 18, by + (barH - badgeH) / 2, badgeW, badgeH, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.fillStyle = '#A1A1AA';
  ctx.font = `600 ${Math.round(badgeH * 0.52)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('⌘K', bx + boxW - badgeW / 2 - 18, iconY);

  // Result Preview Card underneath
  const cy = by + barH + 14;
  drawRoundedRect(ctx, bx, cy, boxW, cardH, 20);
  ctx.fillStyle = 'rgba(24, 25, 31, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#60A5FA';
  ctx.font = `700 ${Math.max(14, Math.round(searchFont * 0.58))}px "JetBrains Mono", monospace`;
  ctx.fillText(`TOP HIT // SCENE ${String(activeIdx + 1).padStart(2, '0')}`, bx + 28, cy + 38);

  const bodyFont = Math.round(searchFont * 1.08);
  ctx.font = `800 ${bodyFont}px "Plus Jakarta Sans", sans-serif`;
  const rows = wrapTextLines(ctx, isWordTyping ? cleanText.slice(0, typedChars) : cleanText, boxW - 56);
  ctx.fillStyle = '#FAFAFA';
  rows.slice(0, 3).forEach((r, idx) => {
    ctx.fillText(r, bx + 28, cy + 92 + idx * (bodyFont * 1.35));
  });

  ctx.restore();
}

// 4. macOS Finder & Code Files
function renderMacOsFinder(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings } = input;
  const isPortrait = height > width;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const winW = width * (isPortrait ? 0.9 : 0.8);
  const winH = height * (isPortrait ? 0.54 : 0.72);
  const wx = -winW / 2;
  const wy = -winH / 2;

  const headerH = drawMacWindow(ctx, wx, wy, winW, winH, `~/Projects/${settings.title.replace(/\s+/g, '')}`, {
    bg: '#F8FAFC',
    headerBg: '#EEF2F6',
    borderColor: '#CBD5E1',
    titleColor: '#334155',
    headerH: Math.round(Math.min(width, height) * 0.05),
  });

  // Folder icons representing words of the lyric line
  const line = lyrics[activeIdx];
  const { words, wt, isWordTyping } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    input.metrics.energy,
    settings.typingMode
  );
  const cols = isPortrait ? 2 : 3;
  const showWords = words.slice(0, 6);
  const cellW = (winW - 60) / cols;
  const rowsCount = Math.ceil(showWords.length / cols);
  const cellH = (winH - headerH - 56) / Math.max(1, rowsCount);
  const flowStagger = Math.min(0.12, (lineDuration * 0.55) / Math.max(1, showWords.length));

  showWords.forEach((word, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const fx = wx + 30 + col * cellW + cellW / 2;
    const fy = wy + headerH + 28 + row * cellH + cellH / 2;

    const wStart = isWordTyping ? wt.wordStarts[idx] ?? 0 : idx * flowStagger;
    const prog = clamp((lineElapsed - wStart) / 0.16, 0, 1);
    const pop = prog <= 0 ? 0 : easeOutBack(prog);
    if (pop <= 0) return;

    const folderW = Math.min(cellW * 0.56, 160);
    const folderH = folderW * 0.74;

    ctx.save();
    ctx.translate(fx, fy - 12);
    ctx.scale(pop, pop);

    // Highlight pill behind the currently active word folder
    const isLatest = isWordTyping
      ? idx === Math.min(wt.activeWordIdx, showWords.length - 1)
      : idx === showWords.length - 1 || lineElapsed < (idx + 1) * flowStagger + 0.18;
    if (isLatest) {
      drawRoundedRect(ctx, -folderW * 0.68, -folderH * 0.68, folderW * 1.36, folderH * 1.56, 14);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.12)';
      ctx.fill();
    }

    // macOS Blue Folder graphic
    drawRoundedRect(ctx, -folderW / 2, -folderH / 2 - folderH * 0.14, folderW * 0.42, folderH * 0.25, 6);
    ctx.fillStyle = '#3B82F6';
    ctx.fill();
    drawRoundedRect(ctx, -folderW / 2, -folderH / 2, folderW, folderH, 10);
    ctx.fillStyle = '#2563EB';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(-folderW / 2 + 4, -folderH / 2 + 8, folderW - 8, 4);

    // Label beneath folder
    const labelFont = Math.max(18, Math.round(folderW * 0.18 * settings.fontSizeScale));
    ctx.font = `700 ${labelFont}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = isLatest ? '#1D4ED8' : '#0F172A';
    ctx.fillText(word, 0, folderH / 2 + 12);

    ctx.restore();
  });

  ctx.restore();
}

// 5. Git Diff Commit
function renderGitDiff(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings } = input;
  const isPortrait = height > width;

  const slide = easeOutExpo(clamp(lineElapsed / 0.25, 0, 1));

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const cardW = width * (isPortrait ? 0.92 : 0.84);
  const cardH = height * (isPortrait ? 0.48 : 0.62);
  const cx = -cardW / 2;
  const cy = -cardH / 2;

  const headerH = drawMacWindow(
    ctx,
    cx,
    cy,
    cardW,
    cardH,
    `git diff / commit #${(activeIdx + 104).toString(16)}`,
    {
      bg: '#0D1117',
      headerBg: '#161B22',
      borderColor: '#30363D',
      titleColor: '#8B949E',
      headerH: Math.round(Math.min(width, height) * 0.048),
    }
  );

  const fontSize = Math.round(Math.min(width, height) * (isPortrait ? 0.032 : 0.032) * settings.fontSizeScale);
  const lineH = fontSize * 1.7;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let y = cy + headerH + 26;
  // Hunk header
  ctx.fillStyle = 'rgba(56, 139, 253, 0.14)';
  ctx.fillRect(cx + 2, y - lineH * 0.45, cardW - 4, lineH * 0.9);
  ctx.fillStyle = '#58A6FF';
  ctx.fillText(`@@ -${activeIdx + 10},1 +${activeIdx + 11},2 @@ chorus.ts`, cx + 24, y);
  y += lineH * 1.25;

  // Previous line as red deletion (-)
  if (activeIdx > 0) {
    const prevRows = wrapTextLines(ctx, lyrics[activeIdx - 1].text, cardW - 96);
    prevRows.slice(0, 2).forEach((r) => {
      ctx.fillStyle = 'rgba(248, 81, 73, 0.16)';
      ctx.fillRect(cx + 2, y - lineH * 0.46, cardW - 4, lineH * 0.92);
      ctx.fillStyle = '#F85149';
      ctx.fillText('-', cx + 22, y);
      ctx.fillStyle = '#FFA198';
      ctx.fillText(r, cx + 52, y);
      y += lineH;
    });
    y += 10;
  }

  // Active line as green addition (+)
  const line = lyrics[activeIdx];
  const { cleanText, typedChars, isTypingActive } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    input.metrics.energy,
    settings.typingMode
  );
  const activeRows = wrapTextLines(ctx, cleanText, cardW - 96);
  let remaining = typedChars;

  activeRows.forEach((r, rIdx) => {
    const count = clamp(remaining, 0, r.length);
    remaining -= r.length + 1;
    const part = r.slice(0, count);

    ctx.save();
    ctx.translate((1 - slide) * 40, 0);
    ctx.fillStyle = 'rgba(46, 160, 67, 0.22)';
    ctx.fillRect(cx + 2, y - lineH * 0.48, cardW - 4, lineH * 0.96);
    ctx.fillStyle = '#3FB950';
    ctx.fillRect(cx + 2, y - lineH * 0.48, 5, lineH * 0.96);
    ctx.fillText('+', cx + 22, y);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(part, cx + 52, y);

    if (count > 0 && (remaining <= 0 || rIdx === activeRows.length - 1)) {
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        const curX = cx + 52 + ctx.measureText(part).width;
        ctx.fillStyle = '#3FB950';
        ctx.fillRect(curX + 4, y - fontSize * 0.52, 4, fontSize * 1.05);
      }
    }
    ctx.restore();
    y += lineH;
  });

  ctx.restore();
}

// 6. Neovim CRT Phosphor
function renderNvimCrt(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const zoomStr = settings.beatZoomStrength;
  const beatZoom = 1 + metrics.beatHit * 0.13 * zoomStr;
  const line = lyrics[activeIdx];
  const { cleanText, wt, typedChars, isTypingActive } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    metrics.energy,
    settings.typingMode
  );
  const isWordCam = settings.cameraMode === 'word';

  const fontSize = Math.round(Math.min(width, height) * 0.052 * settings.fontSizeScale);
  const lineH = fontSize * 1.45;
  ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;

  const padX = width * 0.09;
  const left = -width / 2 + padX;
  const maxW = width - padX * 2 - fontSize * 2.4;
  const rows = wrapTextLines(ctx, cleanText, maxW);
  const startY = -((rows.length - 1) * lineH) / 2;

  // Locate live cursor coordinate so Word Camera locks straight onto the actively typed word
  let cursorFocusX = 0;
  let cursorFocusY = 0;
  if (isWordCam) {
    let remCalc = typedChars;
    rows.forEach((r, idx) => {
      const c = clamp(remCalc, 0, r.length);
      remCalc -= r.length + 1;
      if (c > 0) {
        cursorFocusX = left + fontSize * 2.1 + ctx.measureText(r.slice(0, c)).width;
        cursorFocusY = startY + idx * lineH;
      }
    });
  }

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  const camWordZoom = isWordCam ? 1.38 + (1 - wt.snapEase) * 0.14 * settings.motionIntensity : 1;
  ctx.scale(layer.scale * beatZoom * camWordZoom, layer.scale * beatZoom * camWordZoom);
  if (isWordCam) {
    ctx.translate(-cursorFocusX * 0.85, -cursorFocusY * 0.85);
  }

  ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let remaining = typedChars;

  rows.forEach((r, idx) => {
    const count = clamp(remaining, 0, r.length);
    remaining -= r.length + 1;
    const part = r.slice(0, count);
    const y = startY + idx * lineH;

    // Relative vim line number
    ctx.fillStyle = '#15803D';
    ctx.fillText(String(activeIdx + idx + 1).padStart(2, '0'), left, y);

    // Subtle phosphor chromatic split
    ctx.fillStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.fillText(part, left + fontSize * 2.1 + 3, y);
    ctx.fillStyle = '#4ADE80';
    ctx.fillText(part, left + fontSize * 2.1, y);

    if (count > 0 && (remaining <= 0 || idx === rows.length - 1)) {
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        const cx = left + fontSize * 2.1 + ctx.measureText(part).width;
        ctx.fillStyle = '#86EFAC';
        ctx.fillRect(cx + 4, y - fontSize * 0.55, fontSize * 0.55, fontSize * 1.1);
      }
    }
  });

  ctx.restore();

  // CRT Scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let sy = 0; sy < height; sy += 6) {
    ctx.fillRect(0, sy, width, 2);
  }

  // Neovim bottom statusline
  const barH = Math.round(Math.min(width, height) * 0.048);
  const barY = height - barH * 1.9;
  ctx.fillStyle = '#14532D';
  ctx.fillRect(0, barY, width, barH);
  ctx.fillStyle = '#4ADE80';
  ctx.fillRect(0, barY, Math.min(220, width * 0.26), barH);

  const stFont = Math.max(15, Math.round(barH * 0.46));
  ctx.font = `700 ${stFont}px "JetBrains Mono", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#052E16';
  ctx.fillText(' INSERT ', 18, barY + barH / 2);
  ctx.fillStyle = '#DCFCE7';
  ctx.fillText(`lyrics.lua  [${activeIdx + 1}/${lyrics.length}]`, Math.min(238, width * 0.28), barY + barH / 2);
}

// 7. JSON API Payload Stream
function renderJsonApi(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const isPortrait = height > width;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const boxW = width * (isPortrait ? 0.9 : 0.78);
  const boxH = height * (isPortrait ? 0.5 : 0.64);
  const bx = -boxW / 2;
  const by = -boxH / 2;

  const headerH = drawMacWindow(ctx, bx, by, boxW, boxH, `GET /api/v1/lyrics/${activeIdx + 1}  •  200 OK`, {
    bg: '#0F111A',
    headerBg: '#171A26',
    borderColor: '#292E42',
    titleColor: '#7AA2F7',
    headerH: Math.round(Math.min(width, height) * 0.048),
  });

  const fontSize = Math.round(Math.min(width, height) * (isPortrait ? 0.032 : 0.032) * settings.fontSizeScale);
  const lineH = fontSize * 1.65;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  let y = by + headerH + 34;
  const left = bx + 28;
  const maxW = boxW - 96;

  drawTypedTokens(ctx, [{ text: '{', color: '#89DDFF' }], left, y, 99);
  y += lineH;

  drawTypedTokens(
    ctx,
    [
      { text: '  "track"', color: '#7AA2F7' },
      { text: ': ', color: '#89DDFF' },
      { text: `"${settings.title}"`, color: '#9ECE6A' },
      { text: ',', color: '#565F89' },
    ],
    left,
    y,
    99
  );
  y += lineH;

  drawTypedTokens(
    ctx,
    [
      { text: '  "energy"', color: '#7AA2F7' },
      { text: ': ', color: '#89DDFF' },
      { text: (0.4 + metrics.beatHit * 0.6).toFixed(2), color: '#FF9E64' },
      { text: ',', color: '#565F89' },
    ],
    left,
    y,
    99
  );
  y += lineH;

  // Main lyric value with live typing
  drawTypedTokens(
    ctx,
    [
      { text: '  "lyric"', color: '#BB9AF7' },
      { text: ': ', color: '#89DDFF' },
    ],
    left,
    y,
    99
  );
  y += lineH;

  const line = lyrics[activeIdx];
  const { cleanText, wt, typedChars, isTypingActive, isWordTyping } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    metrics.energy,
    settings.typingMode
  );
  const rows = wrapTextLines(ctx, `"${cleanText}"`, maxW);
  const isDone = isWordTyping
    ? typedChars >= cleanText.length && wt.wordElapsed >= wt.wordDuration * 0.72
    : typedChars >= cleanText.length;
  let remaining = isDone ? cleanText.length + 2 : typedChars + 1;

  rows.forEach((r, rIdx) => {
    const count = clamp(remaining, 0, r.length);
    remaining -= r.length + 1;
    const part = `    ${r.slice(0, count)}`;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(part, left, y);
    if (count > 0 && (remaining <= 0 || rIdx === rows.length - 1)) {
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        const curX = left + ctx.measureText(part).width;
        ctx.fillStyle = '#7AA2F7';
        ctx.fillRect(curX + 4, y - fontSize * 0.52, 4, fontSize * 1.05);
      }
    }
    y += lineH;
  });

  drawTypedTokens(ctx, [{ text: '}', color: '#89DDFF' }], left, y, 99);
  ctx.restore();
}

// 8. CI Build Log Runner
function renderBuildLog(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics } = input;
  const palette = PALETTES[settings.palette];
  const zoomStr = settings.beatZoomStrength;
  const lineProg = clamp(lineElapsed / Math.max(0.4, lineDuration), 0, 1);
  const beatZoom = 1 + metrics.beatHit * 0.08 * zoomStr;
  const line = lyrics[activeIdx];
  const { cleanText, wt, typedChars, isTypingActive } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    metrics.energy,
    settings.typingMode
  );
  const isWordCam = settings.cameraMode === 'word';

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  const wordZoom = isWordCam ? 1.24 + (1 - wt.snapEase) * 0.12 * settings.motionIntensity : 1;
  ctx.scale(layer.scale * beatZoom * wordZoom, layer.scale * beatZoom * wordZoom);

  const fontSize = Math.round(Math.min(width, height) * 0.04 * settings.fontSizeScale);
  const lineH = fontSize * 1.65;
  ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const pad = width * 0.08;
  const left = -width / 2 + pad;
  const maxW = width - pad * 2;
  let y = -height * 0.22;

  ctx.fillStyle = '#64748B';
  ctx.fillText(`▸ BUILD PIPELINE  [${activeIdx + 1}/${lyrics.length}]`, left, y);
  y += lineH * 1.3;

  // Completed previous step
  if (activeIdx > 0) {
    ctx.fillStyle = '#22C55E';
    ctx.fillText('✓', left, y);
    ctx.fillStyle = '#94A3B8';
    const prev = lyrics[activeIdx - 1].text;
    ctx.fillText(prev.length > 34 ? prev.slice(0, 34) + '...' : prev, left + fontSize * 1.4, y);
    y += lineH * 1.3;
  }

  // Active compiling lyric
  const rows = wrapTextLines(ctx, cleanText, maxW - fontSize * 1.5);
  const isWordTyping = settings.typingMode === 'word';
  let remaining = isWordTyping ? typedChars : cleanText.length;
  rows.forEach((r, idx) => {
    const count = clamp(remaining, 0, r.length);
    remaining -= r.length + 1;
    const part = r.slice(0, count);
    if (idx === 0) {
      ctx.fillStyle = palette.accent;
      ctx.fillText('▶', left, y);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(part, left + fontSize * 1.4, y);
    if (isWordTyping && count > 0 && (remaining <= 0 || idx === rows.length - 1)) {
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        const curX = left + fontSize * 1.4 + ctx.measureText(part).width;
        ctx.fillStyle = palette.accent;
        ctx.fillRect(curX + 4, y - fontSize * 0.52, fontSize * 0.45, fontSize * 1.05);
      }
    }
    y += lineH;
  });

  // Live build progress bar synced to lyric duration
  y += lineH * 0.6;
  const barW = maxW;
  const barH = 14;
  drawRoundedRect(ctx, left, y, barW, barH, 7);
  ctx.fillStyle = '#1E293B';
  ctx.fill();

  drawRoundedRect(ctx, left, y, Math.max(16, barW * lineProg), barH, 7);
  ctx.fillStyle = palette.accent;
  ctx.fill();

  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 ${Math.round(fontSize * 0.62)}px "JetBrains Mono", monospace`;
  ctx.fillText(`compiling chunk... ${Math.round(lineProg * 100)}%`, left, y + 38);

  ctx.restore();
}

// 9. Python / Jupyter Notebook Cell (macOS Light/Clean)
function renderNotebookCell(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings } = input;
  const isPortrait = height > width;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  applyDynamicWindowCamera(input, layer, activeIdx, lineElapsed, lineDuration);

  const winW = width * (isPortrait ? 0.9 : 0.8);
  const winH = height * (isPortrait ? 0.52 : 0.66);
  const wx = -winW / 2;
  const wy = -winH / 2;

  const headerH = drawMacWindow(ctx, wx, wy, winW, winH, `${settings.title.toLowerCase().replace(/\s+/g, '_')}.ipynb - Jupyter`, {
    bg: '#FFFFFF',
    headerBg: '#F1F5F9',
    borderColor: '#CBD5E1',
    titleColor: '#475569',
    headerH: Math.round(Math.min(width, height) * 0.048),
  });

  const fontSize = Math.round(Math.min(width, height) * (isPortrait ? 0.03 : 0.03) * settings.fontSizeScale);
  const lineH = fontSize * 1.55;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const pad = 26;
  const inBoxY = wy + headerH + 26;
  const inBoxH = lineH * 2.8;
  drawRoundedRect(ctx, wx + pad, inBoxY, winW - pad * 2, inBoxH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Blue left active accent bar
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(wx + pad, inBoxY + 6, 5, inBoxH - 12);

  drawTypedTokens(
    ctx,
    [
      { text: `In [${activeIdx + 1}]: `, color: '#2563EB' },
      { text: 'play_lyric', color: '#7C3AED' },
      { text: `(scene=${activeIdx + 1})`, color: '#0F172A' },
    ],
    wx + pad + 20,
    inBoxY + inBoxH * 0.36,
    99
  );
  drawTypedTokens(
    ctx,
    [
      { text: '        # ', color: '#94A3B8' },
      { text: `${settings.artist} / ${settings.title}`, color: '#64748B' },
    ],
    wx + pad + 20,
    inBoxY + inBoxH * 0.72,
    99
  );

  // Output cell (Out [n]:)
  const outY = inBoxY + inBoxH + 34;
  ctx.fillStyle = '#DC2626';
  ctx.fillText(`Out[${activeIdx + 1}]:`, wx + pad, outY);

  const line = lyrics[activeIdx];
  const { cleanText, typedChars, isTypingActive } = getMusicWordTyping(
    line,
    lineElapsed,
    lineDuration,
    input.metrics.energy,
    settings.typingMode
  );
  const outFont = Math.round(fontSize * 1.25);
  ctx.font = `800 ${outFont}px "Plus Jakarta Sans", sans-serif`;
  const rows = wrapTextLines(ctx, cleanText, winW - pad * 2 - 20);
  let rem = typedChars;

  ctx.fillStyle = '#0F172A';
  rows.slice(0, 3).forEach((r, idx) => {
    const count = clamp(rem, 0, r.length);
    rem -= r.length + 1;
    const part = r.slice(0, count);
    const ry = outY + outFont * 1.55 + idx * (outFont * 1.35);
    ctx.fillText(part, wx + pad + 8, ry);
    if (count > 0 && (rem <= 0 || idx === Math.min(2, rows.length - 1))) {
      const blink = Math.floor(input.time * 4) % 2 === 0 || isTypingActive;
      if (blink) {
        const curX = wx + pad + 8 + ctx.measureText(part).width;
        ctx.fillStyle = '#2563EB';
        ctx.fillRect(curX + 4, ry - outFont * 0.52, 4, outFont * 1.05);
        ctx.fillStyle = '#0F172A';
      }
    }
  });

  ctx.restore();
}

export function isExtendedCodingPreset(preset: StylePresetId): boolean {
  return (
    preset === 'macos-vscode' ||
    preset === 'macos-terminal' ||
    preset === 'macos-spotlight' ||
    preset === 'macos-finder' ||
    preset === 'git-diff' ||
    preset === 'nvim-crt' ||
    preset === 'json-api' ||
    preset === 'build-log' ||
    preset === 'notebook-cell'
  );
}

export function getExtendedCodingBackground(preset: StylePresetId): string {
  switch (preset) {
    case 'macos-vscode':
      return '#0B0F1A';
    case 'macos-terminal':
      return '#09090D';
    case 'macos-spotlight':
      return '#111524';
    case 'macos-finder':
      return '#DCE4F2';
    case 'git-diff':
      return '#06080C';
    case 'nvim-crt':
      return '#030A06';
    case 'json-api':
      return '#080A12';
    case 'build-log':
      return '#090B10';
    case 'notebook-cell':
      return '#E8EEF5';
    default:
      return '#09090B';
  }
}

export function isExtendedCodingLightBg(preset: StylePresetId): boolean {
  return preset === 'macos-finder' || preset === 'notebook-cell';
}

export function renderExtendedCodingPreset(
  preset: StylePresetId,
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
): void {
  switch (preset) {
    case 'macos-vscode':
      renderMacOsVsCode(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'macos-terminal':
      renderMacOsTerminal(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'macos-spotlight':
      renderMacOsSpotlight(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'macos-finder':
      renderMacOsFinder(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'git-diff':
      renderGitDiff(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'nvim-crt':
      renderNvimCrt(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'json-api':
      renderJsonApi(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'build-log':
      renderBuildLog(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'notebook-cell':
      renderNotebookCell(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
  }
}
