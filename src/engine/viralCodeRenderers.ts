import { LayerItem, LyricLine, StylePresetId, TypingAnimationMode } from '../types';
import { stripEmphasisMarkers } from './fx';
import { computeWordTrackState, computeWordTypedCharCount, RenderFrameInput } from './renderer';

interface ViralToken {
  text: string;
  color: string;
  glow?: string;
}

interface FormattedCodeLine {
  indent: number;
  tokens: ViralToken[];
  fullText: string;
  lyricStartChar: number;
  lyricEndChar: number;
  lyricClean: string;
  autocompleteWord?: string;
  autocompleteCharPos?: number;
  autocompleteHints?: { name: string; arg: string }[];
  isEchoMoment?: boolean;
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

function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function toCamel(words: string[]): string {
  if (words.length === 0) return 'line';
  return words
    .map((w, i) => {
      const clean = w.replace(/[^a-zA-Z0-9]/g, '');
      if (!clean) return '';
      if (i === 0) return clean.toLowerCase();
      return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
    })
    .filter(Boolean)
    .join('');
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

export function isViralCodePreset(preset: StylePresetId): boolean {
  return (
    preset === 'codin-red-macro' ||
    preset === 'malfurra-autocomplete' ||
    preset === 'codin-sketch-code'
  );
}

export function getViralCodeBackground(preset: StylePresetId): string {
  switch (preset) {
    case 'codin-red-macro':
      return '#050507';
    case 'malfurra-autocomplete':
      return '#06070A';
    case 'codin-sketch-code':
      return '#040406';
    default:
      return '#050507';
  }
}

// Transform a natural lyric line into poetic JS syntax matching @codin.dev style
function formatCodinLine(rawText: string, idx: number, totalLines: number): FormattedCodeLine {
  const clean = stripEmphasisMarkers(rawText).trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const cRed = '#F43F5E';
  const cAmber = '#FDBA74';
  const cBlue = '#60A5FA';
  const cWhite = '#F8FAFC';
  const cMuted = '#64748B';

  const pattern = idx % 5;
  let tokens: ViralToken[] = [];
  let indent = 0;
  let isEchoMoment = false;

  if (words.length <= 2) {
    const fn = toCamel(words.slice(0, 1));
    const arg = words.slice(1).join(' ');
    tokens = arg
      ? [
          { text: fn, color: cWhite },
          { text: '.', color: cMuted },
          { text: toCamel([arg]), color: cRed, glow: 'rgba(244,63,94,0.45)' },
          { text: '();', color: cMuted },
        ]
      : [
          { text: `"${clean}"`, color: cAmber },
          { text: ';', color: cMuted },
        ];
  } else if (pattern === 0) {
    // if ("first part" === lastWord) {
    const last = words[words.length - 1].replace(/[^a-zA-Z0-9]/g, '') || 'true';
    const body = words.slice(0, -1).join(' ');
    tokens = [
      { text: 'if ', color: cRed, glow: 'rgba(244,63,94,0.4)' },
      { text: '(', color: cMuted },
      { text: `"${body}"`, color: cAmber },
      { text: ' === ', color: cRed },
      { text: last, color: cAmber },
      { text: ') {', color: cMuted },
    ];
  } else if (pattern === 1) {
    //   subject.action(rest);
    indent = 1;
    const subj = toCamel(words.slice(0, 1));
    const act = toCamel(words.slice(1, 2));
    const rest = toCamel(words.slice(2));
    tokens = [
      { text: subj, color: cWhite },
      { text: '.', color: cMuted },
      { text: act, color: cRed, glow: 'rgba(244,63,94,0.4)' },
      { text: '(', color: cMuted },
      { text: rest || 'it', color: cBlue },
      { text: ');', color: cMuted },
    ];
  } else if (pattern === 2) {
    // if (you.camelRest) {
    const head = toCamel(words.slice(0, 1));
    const tail = toCamel(words.slice(1));
    tokens = [
      { text: 'if ', color: cRed, glow: 'rgba(244,63,94,0.4)' },
      { text: '(', color: cMuted },
      { text: head, color: cWhite },
      { text: '.', color: cMuted },
      { text: tail, color: cBlue },
      { text: ') {', color: cMuted },
    ];
  } else if (pattern === 3) {
    // // poetic comment echo line (like "// she's heard before" in Ref Video 1)
    isEchoMoment = true;
    tokens = [
      { text: '// ', color: cMuted },
      { text: clean, color: '#93C5FD' },
    ];
  } else {
    // subject.camelMethod(arg, "lastWord");
    const subj = toCamel(words.slice(0, 1));
    const mid = toCamel(words.slice(1, Math.max(2, words.length - 1)));
    const last = words[words.length - 1];
    tokens = [
      { text: subj, color: cWhite },
      { text: '.', color: cMuted },
      { text: mid, color: cAmber },
      { text: '(', color: cMuted },
      { text: `"${last}"`, color: cAmber },
      { text: ');', color: cMuted },
    ];
    if (idx === totalLines - 1) indent = 0;
  }

  const fullText = tokens.map((t) => t.text).join('');
  return {
    indent,
    tokens,
    fullText,
    lyricStartChar: 0,
    lyricEndChar: fullText.length,
    lyricClean: clean,
    isEchoMoment,
  };
}

// Transform a natural lyric line into chained camelCase VS Code syntax matching @malfurra style
function formatMalfurraLine(rawText: string, idx: number): FormattedCodeLine {
  const clean = stripEmphasisMarkers(rawText).trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const cWhite = '#F8FAFC';
  const cBlue = '#60A5FA';
  const cMint = '#86EFAC';
  const cPurple = '#C084FC';
  const cPeach = '#FDBA74';
  const cMuted = '#64748B';

  if (idx === 0 && words.length <= 3) {
    const tokens: ViralToken[] = [
      { text: '// ', color: cMuted },
      { text: `${clean}...`, color: cMuted },
    ];
    const fullText = tokens.map((t) => t.text).join('');
    return {
      indent: 0,
      tokens,
      fullText,
      lyricStartChar: 3,
      lyricEndChar: fullText.length,
      lyricClean: clean,
    };
  }

  const pattern = idx % 4;
  let tokens: ViralToken[] = [];
  let indent = 0;
  let autoWord = '';
  let autoPos = 0;
  let autoArg = '';

  if (words.length <= 2) {
    const first = toCamel(words.slice(0, 1));
    const second = words[1] ?? '';
    tokens = [
      { text: first, color: cWhite },
      ...(second
        ? [
            { text: '.', color: cMuted },
            { text: toCamel([second]), color: cBlue },
            { text: '()', color: cMuted },
          ]
        : []),
    ];
    autoWord = toCamel([second || first]);
    autoPos = first.length + 1;
    autoArg = first;
  } else if (pattern === 0) {
    // doYouEver.feel("the need to")
    const subj = toCamel(words.slice(0, Math.min(2, words.length - 1)));
    const verb = toCamel(words.slice(Math.min(2, words.length - 1), Math.min(3, words.length)));
    const rest = words.slice(3).join(' ');
    tokens = [
      { text: subj, color: cWhite },
      { text: '.', color: cMuted },
      { text: verb, color: cBlue },
      { text: '(', color: cMuted },
      { text: rest ? `"${rest}"` : 'it', color: rest ? cMint : cPeach },
      { text: ')', color: cMuted },
    ];
    autoWord = verb;
    autoPos = subj.length + 1;
    autoArg = rest.split(' ')[0] || 'now';
  } else if (pattern === 1) {
    //   .getAway(from.me)?
    indent = 1;
    const verb = toCamel(words.slice(0, 2));
    const arg1 = toCamel(words.slice(2, 3)) || 'you';
    const arg2 = toCamel(words.slice(3));
    tokens = [
      { text: '.', color: cMuted },
      { text: verb, color: cBlue },
      { text: '(', color: cMuted },
      { text: arg1, color: cPurple },
      ...(arg2
        ? [
            { text: '.', color: cMuted },
            { text: arg2, color: cPeach },
          ]
        : []),
      { text: ')', color: cMuted },
    ];
    autoWord = verb;
    autoPos = 1;
    autoArg = arg1;
  } else if (pattern === 2) {
    // or.doYou(wantTo).find("some peace")
    const lead = toCamel(words.slice(0, 1));
    const mid = toCamel(words.slice(1, 2));
    const rest = words.slice(2).join(' ');
    tokens = [
      { text: lead, color: cPurple },
      { text: '.', color: cMuted },
      { text: mid, color: cBlue },
      { text: '(', color: cMuted },
      { text: `"${rest}"`, color: cMint },
      { text: ')', color: cMuted },
    ];
    autoWord = mid;
    autoPos = lead.length + 1;
    autoArg = words[2] || 'us';
  } else {
    // and.theWorld.is("ours")
    const p1 = toCamel(words.slice(0, 1));
    const p2 = toCamel(words.slice(1, 2));
    const p3 = words.slice(2).join(' ');
    tokens = [
      { text: p1, color: cPurple },
      { text: '.', color: cMuted },
      { text: p2, color: cWhite },
      { text: '.', color: cMuted },
      { text: 'to', color: cBlue },
      { text: '(', color: cMuted },
      { text: `"${p3}"`, color: cPeach },
      { text: ')', color: cMuted },
    ];
    autoWord = 'to';
    autoPos = p1.length + 1 + p2.length + 1;
    autoArg = p3.split(' ')[0] || 'keep';
  }

  const fullText = tokens.map((t) => t.text).join('');
  const hints = autoWord
    ? [
        { name: autoWord, arg: `(${autoArg})` },
        { name: `${autoWord.slice(0, 2) || 'fo'}rget`, arg: '(us)' },
        { name: `${autoWord.slice(0, 1) || 'f'}ade`, arg: '(out)' },
      ]
    : undefined;

  return {
    indent,
    tokens,
    fullText,
    lyricStartChar: 0,
    lyricEndChar: fullText.length,
    lyricClean: clean,
    autocompleteWord: autoWord,
    autocompleteCharPos: autoPos,
    autocompleteHints: hints,
  };
}

function computeVisibleCodeChars(
  formatted: FormattedCodeLine,
  line: LyricLine,
  lineElapsed: number,
  lineDuration: number,
  energy: number,
  typingMode: TypingAnimationMode
): { visibleChars: number; typeProg: number; isTyping: boolean } {
  const totalLen = Math.max(1, formatted.fullText.length);
  if (typingMode === 'word') {
    const cleanWords = formatted.fullText.split(/\s+/).filter(Boolean);
    const wt = computeWordTrackState(cleanWords, lineElapsed, lineDuration, line.words, line.time);
    const chars = computeWordTypedCharCount(formatted.fullText, wt, energy);
    const prog = clamp(chars / totalLen, 0, 1);
    return {
      visibleChars: Math.max(1, chars),
      typeProg: prog,
      isTyping: prog < 0.99 || wt.wordElapsed < wt.wordDuration * 0.72,
    };
  }

  // Smooth lyrical typing timed across ~78% of lineDuration (leaves ~22% for breath / pull-back)
  const typeDur = Math.max(0.35, lineDuration * 0.78);
  const prog = clamp(lineElapsed / typeDur, 0, 1);
  const chars = Math.max(1, Math.floor(prog * totalLen));
  return {
    visibleChars: chars,
    typeProg: prog,
    isTyping: prog < 0.99,
  };
}

function drawSyntaxTokens(
  ctx: CanvasRenderingContext2D,
  tokens: ViralToken[],
  x: number,
  y: number,
  maxChars: number
): number {
  let cx = x;
  let rem = maxChars;
  for (const tok of tokens) {
    if (rem <= 0) break;
    const chunk = tok.text.slice(0, rem);
    rem -= chunk.length;
    ctx.save();
    if (tok.glow) {
      ctx.shadowColor = tok.glow;
      ctx.shadowBlur = 14;
    }
    ctx.fillStyle = tok.color;
    ctx.fillText(chunk, cx, y);
    ctx.restore();
    cx += ctx.measureText(chunk).width;
  }
  return cx;
}

// Animated minimalist vector sketches for Ref Video 3 (@codin.dev fairy.js style)
function drawAnimatedSketch(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  sceneIdx: number,
  time: number,
  beatHit: number,
  alpha: number
) {
  const kind = sceneIdx % 5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = clamp(alpha, 0, 1);

  if (kind === 0) {
    // 0: Minimalist Fairy Wings flapping softly
    const flap = Math.sin(time * 3.4) * 0.12 + beatHit * 0.08;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.36)';
    ctx.lineWidth = 1.6;
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.scale(dir * (1 - flap * 0.3), 1);
      // Upper wing
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(size * 0.25, -size * 0.65, size * 0.85, -size * 0.45, size * 0.55, size * 0.05);
      ctx.bezierCurveTo(size * 0.35, size * 0.15, size * 0.12, size * 0.08, 0, 0);
      ctx.stroke();
      // Lower wing
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(size * 0.55, size * 0.1, size * 0.62, size * 0.62, size * 0.18, size * 0.52);
      ctx.bezierCurveTo(size * 0.05, size * 0.45, 0, size * 0.2, 0, 0);
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 1) {
    // 1: Open Story Book with dotted text lines & red spine
    const bw = size * 1.35;
    const bh = size * 0.52;
    const wave = Math.sin(time * 2.2) * 5;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.28)';
    ctx.lineWidth = 1.5;
    for (let r = 0; r < 3; r++) {
      const oy = -bh * 0.4 + r * (bh * 0.34);
      ctx.beginPath();
      ctx.moveTo(-bw / 2, oy + wave);
      ctx.quadraticCurveTo(-bw * 0.25, oy - 12, 0, oy + 6);
      ctx.quadraticCurveTo(bw * 0.25, oy - 12, bw / 2, oy + wave);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -bh * 0.55);
    ctx.lineTo(0, bh * 0.55);
    ctx.stroke();
  } else if (kind === 2) {
    // 2: Glowing Infinity Loop (∞) with orbiting spark
    const rx = size * 0.72;
    const ry = size * 0.32;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const a = (i / 80) * Math.PI * 2;
      const denom = 1 + Math.sin(a) * Math.sin(a);
      const x = (rx * Math.cos(a)) / denom;
      const y = (ry * Math.sin(a) * Math.cos(a)) / denom;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    // Orbiting bright spark
    const pa = time * 2.4;
    const denom = 1 + Math.sin(pa) * Math.sin(pa);
    const px = (rx * Math.cos(pa)) / denom;
    const py = (ry * Math.sin(pa) * Math.cos(pa)) / denom;
    ctx.fillStyle = '#FDBA74';
    ctx.shadowColor = '#FDBA74';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 3) {
    // 3: Dot-Matrix Pulsing Heart (exact homage to Ref Video 3 @ 00:21)
    const pulse = 1 + beatHit * 0.14 + Math.sin(time * 4.2) * 0.04;
    ctx.scale(pulse, pulse);
    const step = Math.max(6, size * 0.075);
    const rad = size * 0.55;
    for (let y = -rad; y <= rad; y += step) {
      for (let x = -rad; x <= rad; x += step) {
        const nx = x / (rad * 0.78);
        const ny = -y / (rad * 0.78);
        const eq = Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * ny * ny * ny;
        if (eq <= 0) {
          const edgeDist = Math.abs(eq);
          const isEdge = edgeDist < 0.25;
          ctx.fillStyle = isEdge ? 'rgba(244, 63, 94, 0.85)' : 'rgba(244, 63, 94, 0.34)';
          ctx.beginPath();
          ctx.arc(x, y, isEdge ? 2.4 : 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  } else {
    // 4: Minimalist Red Orbit Wave
    const w = size * 1.4;
    const h = size * 0.32;
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const x = Math.cos(a) * w * 0.5;
      const y = Math.sin(a) * h * (0.65 + 0.35 * Math.sin(a * 2 + time * 2));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================================
// PRESET 1: Red Cursor Macro Code (Ref Video 1 — @codin.dev)
// ============================================================================
function renderCodinRedMacro(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics, time } = input;
  const isPortrait = height >= width;
  const isWordCam = settings.cameraMode === 'word';

  const fontSize = Math.round(
    Math.min(width, height) * (isPortrait ? 0.044 : 0.038) * settings.fontSizeScale
  );
  const lineH = fontSize * 1.82;
  const indentPx = fontSize * 1.5;

  const formattedAll = lyrics.map((l, idx) => formatCodinLine(l.text, idx, lyrics.length));
  const activeFmt = formattedAll[activeIdx];
  const activeLine = lyrics[activeIdx];

  const { visibleChars, typeProg, isTyping } = computeVisibleCodeChars(
    activeFmt,
    activeLine,
    lineElapsed,
    lineDuration,
    metrics.energy,
    settings.typingMode
  );

  ctx.save();
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  const activeTypedStr = activeFmt.fullText.slice(0, visibleChars);
  const activeCursorLocalX = activeFmt.indent * indentPx + ctx.measureText(activeTypedStr).width;

  // Dramatic Zoom-In on typing cursor -> Pull-Back Zoom-Out reveal on phrase cadence & final line
  const isPullBackMoment =
    !isWordCam &&
    ((activeIdx === lyrics.length - 1 && typeProg > 0.85) ||
      (activeIdx > 0 && activeIdx % 3 === 2 && typeProg > 0.82));
  const pullBackT = isPullBackMoment
    ? easeInOutCubic(clamp((typeProg - 0.82) / 0.18, 0, 1))
    : 0;

  // Entry snap from previous line into tight macro close-up
  const lineTransition = easeOutExpo(clamp(lineElapsed / 0.34, 0, 1));
  const prevIdx = Math.max(0, activeIdx - 1);
  const virtualIdx = lerp(prevIdx, activeIdx, lineTransition);

  const macroZoom = isWordCam ? 1.72 : 1.54;
  const wideZoom = 0.88;
  const camZoom =
    lerp(macroZoom, wideZoom, pullBackT) *
    (1 + metrics.beatHit * 0.045 * settings.beatZoomStrength) *
    layer.scale;

  // Organic subtle Dutch angle tilt like handheld camera shooting a monitor
  const baseTilt =
    (Math.sin(time * 0.55 + activeIdx * 0.9) * 0.032 + (activeIdx % 2 === 0 ? -0.024 : 0.02)) *
    settings.motionIntensity *
    (1 - pullBackT * 0.85);

  const worldBaseX = -width * 0.36;
  const activeWorldX = worldBaseX + activeCursorLocalX;
  const activeWorldY = virtualIdx * lineH;

  // Camera smoothly tracks the live red cursor horizontally, pulling back to center on zoom-out
  const focusWorldX = lerp(activeWorldX - fontSize * 1.2, 0, pullBackT);
  const focusWorldY = lerp(activeWorldY, Math.max(0, (activeIdx - 1.5) * lineH), pullBackT);

  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate(baseTilt + (layer.rotation * Math.PI) / 180);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-focusWorldX, -focusWorldY);

  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Render visible history + active line
  const startLine = Math.max(0, activeIdx - 5);
  for (let i = startLine; i <= activeIdx; i++) {
    const fmt = formattedAll[i];
    const isAct = i === activeIdx;
    const rowX = worldBaseX + fmt.indent * indentPx;
    const rowY = i * lineH;

    // 3D Echo stack depth + glowing amber orb on echo/comment lines (Ref Video 1 @ 00:14)
    if (isAct && fmt.isEchoMoment && typeProg > 0.65) {
      const echoGrow = easeOutExpo(clamp((typeProg - 0.65) / 0.35, 0, 1));
      for (let e = 5; e >= 1; e--) {
        ctx.save();
        ctx.globalAlpha = (0.32 - e * 0.05) * echoGrow * layer.opacity;
        const sc = 1 - e * 0.065;
        ctx.translate(rowX, rowY - e * lineH * 0.52 * echoGrow);
        ctx.scale(sc, sc);
        drawSyntaxTokens(ctx, fmt.tokens, 0, 0, fmt.fullText.length);
        ctx.restore();
      }
      // Subtle glowing orange sun/orb accent
      ctx.save();
      const orbX = rowX + ctx.measureText(activeTypedStr).width * 0.55;
      const orbY = rowY - lineH * 0.72;
      const orbGrad = ctx.createRadialGradient(orbX, orbY, 2, orbX, orbY, fontSize * 0.9);
      orbGrad.addColorStop(0, 'rgba(251, 146, 60, 0.95)');
      orbGrad.addColorStop(0.55, 'rgba(251, 146, 60, 0.35)');
      orbGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(orbX, orbY, fontSize * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Muted line number gutter (01, 02, 03...)
    ctx.save();
    ctx.globalAlpha = (isAct ? 0.5 : 0.25) * layer.opacity;
    ctx.fillStyle = '#64748B';
    ctx.font = `500 ${Math.round(fontSize * 0.58)}px "JetBrains Mono", monospace`;
    ctx.fillText(String(i + 1).padStart(2, '0'), worldBaseX - fontSize * 1.9, rowY);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = (isAct ? 1 : clamp(0.58 - (activeIdx - i) * 0.1, 0.18, 0.58)) * layer.opacity;
    const endX = drawSyntaxTokens(ctx, fmt.tokens, rowX, rowY, isAct ? visibleChars : fmt.fullText.length);

    // Subtle mirror reflection beneath the active line
    if (isAct) {
      ctx.save();
      ctx.globalAlpha = 0.13 * layer.opacity;
      ctx.translate(0, rowY + fontSize * 1.15);
      ctx.scale(1, -0.68);
      drawSyntaxTokens(ctx, fmt.tokens, rowX, 0, visibleChars);
      ctx.restore();

      // Glowing Crimson Red Block Cursor with horizontal smear trail
      const blinkOn = Math.floor(time * 4.5) % 2 === 0 || isTyping;
      if (blinkOn) {
        const curW = Math.max(8, fontSize * 0.44);
        const curH = fontSize * 1.18;
        if (isTyping) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
          ctx.fillRect(endX - curW * 0.6, rowY - curH / 2, curW * 1.4, curH);
        }
        ctx.save();
        ctx.shadowColor = '#EF4444';
        ctx.shadowBlur = 22;
        ctx.fillStyle = '#EF4444';
        ctx.fillRect(endX + 4, rowY - curH / 2, curW, curH);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  ctx.restore();
}

// ============================================================================
// PRESET 2: Autocomplete Reflection Code (Ref Video 2 — @malfurra)
// ============================================================================
function renderMalfurraAutocomplete(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics, time } = input;
  const isPortrait = height >= width;
  const isWordCam = settings.cameraMode === 'word';

  const fontSize = Math.round(
    Math.min(width, height) * (isPortrait ? 0.04 : 0.036) * settings.fontSizeScale
  );
  const lineH = fontSize * 2.05;
  const indentPx = fontSize * 1.6;

  const formattedAll = lyrics.map((l, idx) => formatMalfurraLine(l.text, idx));
  const activeFmt = formattedAll[activeIdx];
  const activeLine = lyrics[activeIdx];

  const { visibleChars, typeProg, isTyping } = computeVisibleCodeChars(
    activeFmt,
    activeLine,
    lineElapsed,
    lineDuration,
    metrics.energy,
    settings.typingMode
  );

  ctx.save();
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  const activeTypedStr = activeFmt.fullText.slice(0, visibleChars);
  const activeCursorLocalX = activeFmt.indent * indentPx + ctx.measureText(activeTypedStr).width;

  // Smooth pull-back zoom-out on the last line to reveal the full poetic code block (Ref Video 2 @ 00:26)
  const isOutroPullBack =
    !isWordCam && activeIdx === lyrics.length - 1 && typeProg > 0.78;
  const pullBackT = isOutroPullBack
    ? easeInOutCubic(clamp((typeProg - 0.78) / 0.22, 0, 1))
    : 0;

  const lineTransition = easeOutExpo(clamp(lineElapsed / 0.38, 0, 1));
  const prevIdx = Math.max(0, activeIdx - 1);
  const virtualIdx = lerp(prevIdx, activeIdx, lineTransition);

  const macroZoom = isWordCam ? 1.62 : 1.44;
  const wideZoom = 0.82;
  const camZoom =
    lerp(macroZoom, wideZoom, pullBackT) *
    (1 + metrics.beatHit * 0.035 * settings.beatZoomStrength) *
    layer.scale;

  const worldBaseX = -width * 0.35;
  const activeWorldX = worldBaseX + activeCursorLocalX;
  const activeWorldY = virtualIdx * lineH;

  const focusWorldX = lerp(activeWorldX - fontSize * 0.8, 0, pullBackT);
  const focusWorldY = lerp(activeWorldY, Math.max(0, (activeIdx - 2) * lineH), pullBackT);

  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-focusWorldX, -focusWorldY);

  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const startLine = Math.max(0, activeIdx - 6);
  let activeCursorWorldX = activeWorldX;
  let activeCursorWorldY = activeIdx * lineH;

  for (let i = startLine; i <= activeIdx; i++) {
    const fmt = formattedAll[i];
    const isAct = i === activeIdx;
    const rowX = worldBaseX + fmt.indent * indentPx;
    const rowY = i * lineH;
    const depthAlpha = isAct ? 1 : clamp(0.55 - (activeIdx - i) * 0.075, 0.16, 0.55);

    ctx.save();
    ctx.globalAlpha = depthAlpha * layer.opacity;
    const endX = drawSyntaxTokens(ctx, fmt.tokens, rowX, rowY, isAct ? visibleChars : fmt.fullText.length);

    // Signature Mirror Reflection directly below the active line (Ref Video 2)
    if (isAct) {
      activeCursorWorldX = endX;
      activeCursorWorldY = rowY;

      ctx.save();
      ctx.globalAlpha = 0.2 * layer.opacity;
      ctx.translate(0, rowY + fontSize * 1.12);
      ctx.scale(1, -0.78);
      drawSyntaxTokens(ctx, fmt.tokens, rowX, 0, visibleChars);
      ctx.restore();

      // Ultra-subtle full-height vertical guide line at cursor + crisp white I-beam cursor
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fillRect(endX + 2, rowY - height * 0.45, 1.5, height * 0.9);
      const blinkOn = Math.floor(time * 4) % 2 === 0 || isTyping;
      if (blinkOn) {
        ctx.shadowColor = 'rgba(255, 255, 255, 0.7)';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(endX + 2, rowY - fontSize * 0.62, 3, fontSize * 1.24);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // Signature VS Code IntelliSense Autocomplete Popup while typing the method name!
  if (
    activeFmt.autocompleteHints &&
    activeFmt.autocompleteWord &&
    activeFmt.autocompleteCharPos !== undefined
  ) {
    const autoStart = activeFmt.autocompleteCharPos;
    const autoEnd = autoStart + activeFmt.autocompleteWord.length;
    if (visibleChars >= autoStart && visibleChars <= autoEnd + 1) {
      const popX = worldBaseX + activeFmt.indent * indentPx + ctx.measureText(activeFmt.fullText.slice(0, autoStart)).width;
      const popY = activeCursorWorldY + fontSize * 0.85;
      const popW = Math.max(fontSize * 9.5, 240);
      const itemH = Math.round(fontSize * 0.95);
      const popH = itemH * activeFmt.autocompleteHints.length + 12;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      drawRoundedRect(ctx, popX, popY, popW, popH, 8);
      ctx.fillStyle = 'rgba(22, 24, 32, 0.96)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      const smallFont = Math.max(14, Math.round(fontSize * 0.52));
      activeFmt.autocompleteHints.forEach((hint, hIdx) => {
        const iy = popY + 6 + hIdx * itemH;
        if (hIdx === 0) {
          drawRoundedRect(ctx, popX + 4, iy, popW - 8, itemH, 5);
          ctx.fillStyle = 'rgba(59, 130, 246, 0.34)';
          ctx.fill();
        }
        // Purple method icon box [f]
        ctx.fillStyle = 'rgba(192, 132, 252, 0.22)';
        drawRoundedRect(ctx, popX + 10, iy + itemH * 0.18, itemH * 0.64, itemH * 0.64, 4);
        ctx.fill();
        ctx.fillStyle = '#C084FC';
        ctx.font = `700 ${Math.round(smallFont * 0.88)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('f', popX + 10 + itemH * 0.32, iy + itemH * 0.52);

        ctx.textAlign = 'left';
        ctx.font = `600 ${smallFont}px "JetBrains Mono", monospace`;
        ctx.fillStyle = hIdx === 0 ? '#FFFFFF' : '#94A3B8';
        ctx.fillText(hint.name, popX + 16 + itemH * 0.72, iy + itemH * 0.52);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#64748B';
        ctx.fillText(hint.arg, popX + popW - 12, iy + itemH * 0.52);
      });
    }
  }

  void activeCursorWorldX;
  ctx.restore();
}

// ============================================================================
// PRESET 3: Symbolic Code + Animated Vector Sketch (Ref Video 3 — @codin.dev)
// ============================================================================
function renderCodinSketchCode(
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
) {
  const { ctx, width, height, lyrics, settings, metrics, time } = input;
  const isPortrait = height >= width;
  const isWordCam = settings.cameraMode === 'word';

  const fontSize = Math.round(
    Math.min(width, height) * (isPortrait ? 0.04 : 0.036) * settings.fontSizeScale
  );
  const lineH = fontSize * 1.75;
  const indentPx = fontSize * 1.45;

  const formattedAll = lyrics.map((l, idx) => formatCodinLine(l.text, idx, lyrics.length));
  const activeFmt = formattedAll[activeIdx];
  const activeLine = lyrics[activeIdx];

  const { visibleChars, typeProg, isTyping } = computeVisibleCodeChars(
    activeFmt,
    activeLine,
    lineElapsed,
    lineDuration,
    metrics.energy,
    settings.typingMode
  );

  ctx.save();
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  const activeTypedStr = activeFmt.fullText.slice(0, visibleChars);
  const activeCursorLocalX = activeFmt.indent * indentPx + ctx.measureText(activeTypedStr).width;

  // Breathable Zoom-Out at the end of EVERY line (after typing finishes) to admire code + vector sketch!
  const settleOut = !isWordCam && typeProg > 0.8 ? easeInOutCubic((typeProg - 0.8) / 0.2) : 0;
  const lineTransition = easeOutExpo(clamp(lineElapsed / 0.34, 0, 1));
  const prevIdx = Math.max(0, activeIdx - 1);
  const virtualIdx = lerp(prevIdx, activeIdx, lineTransition);

  const macroZoom = isWordCam ? 1.65 : 1.48;
  const revealZoom = 0.96;
  const camZoom =
    lerp(macroZoom, revealZoom, settleOut) *
    (1 + metrics.beatHit * 0.05 * settings.beatZoomStrength) *
    layer.scale;

  const tilt =
    (Math.sin(time * 0.5 + activeIdx) * 0.025 + (activeIdx % 2 === 0 ? -0.028 : 0.022)) *
    settings.motionIntensity *
    (1 - settleOut * 0.65);

  const worldBaseX = -width * 0.36;
  const activeWorldX = worldBaseX + activeCursorLocalX;
  const activeWorldY = virtualIdx * lineH;

  // Push code slightly above vertical center so the animated vector sketch shines underneath
  const sketchOffsetY = height * 0.14;
  const focusWorldX = lerp(activeWorldX - fontSize * 1.2, 0, settleOut);
  const focusWorldY = lerp(activeWorldY, activeWorldY + fontSize * 0.8, settleOut);

  ctx.globalAlpha = layer.opacity;
  ctx.translate(width / 2 + layer.x * width, height / 2 - sketchOffsetY * 0.45 + layer.y * height);
  ctx.rotate(tilt + (layer.rotation * Math.PI) / 180);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-focusWorldX, -focusWorldY);

  // Subtle filename header above line 1 (e.g. "night_shift.js")
  ctx.save();
  ctx.globalAlpha = 0.34 * layer.opacity;
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 ${Math.round(fontSize * 0.64)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const fileSlug = `${settings.title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'lyric'}.js`;
  ctx.fillText(fileSlug, worldBaseX, -lineH * 1.05);
  ctx.restore();

  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const startLine = Math.max(0, activeIdx - 5);
  for (let i = startLine; i <= activeIdx; i++) {
    const fmt = formattedAll[i];
    const isAct = i === activeIdx;
    const rowX = worldBaseX + fmt.indent * indentPx;
    const rowY = i * lineH;

    // Subtle line number
    ctx.save();
    ctx.globalAlpha = (isAct ? 0.48 : 0.22) * layer.opacity;
    ctx.fillStyle = '#64748B';
    ctx.font = `500 ${Math.round(fontSize * 0.56)}px "JetBrains Mono", monospace`;
    ctx.fillText(String(i + 1).padStart(2, '0'), worldBaseX - fontSize * 1.9, rowY);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = (isAct ? 1 : clamp(0.55 - (activeIdx - i) * 0.09, 0.16, 0.55)) * layer.opacity;

    // Subtle dark highlight selection box behind the active typed chunk
    if (isAct && isTyping) {
      const typedW = ctx.measureText(activeTypedStr).width;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(rowX - 6, rowY - fontSize * 0.64, typedW + 14, fontSize * 1.28);
    }

    const endX = drawSyntaxTokens(ctx, fmt.tokens, rowX, rowY, isAct ? visibleChars : fmt.fullText.length);

    if (isAct) {
      const blinkOn = Math.floor(time * 4.5) % 2 === 0 || isTyping;
      if (blinkOn) {
        const curW = Math.max(7, fontSize * 0.4);
        const curH = fontSize * 1.16;
        ctx.save();
        ctx.shadowColor = '#EF4444';
        ctx.shadowBlur = 20;
        ctx.fillStyle = '#EF4444';
        ctx.fillRect(endX + 4, rowY - curH / 2, curW, curH);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  ctx.restore();

  // Animated minimalist vector / dot-matrix sketch below the code block (fixed gracefully in lower third)
  const sketchAlpha = easeOutExpo(clamp(lineElapsed / 0.45, 0, 1)) * (0.72 + settleOut * 0.28) * layer.opacity;
  drawAnimatedSketch(
    ctx,
    width / 2 + layer.x * width,
    height * 0.76 + layer.y * height * 0.4,
    Math.min(width, height) * 0.16,
    activeIdx,
    time,
    metrics.beatHit,
    sketchAlpha
  );
}

export function renderViralCodePreset(
  preset: StylePresetId,
  input: RenderFrameInput,
  layer: LayerItem,
  activeIdx: number,
  lineElapsed: number,
  lineDuration: number
): void {
  switch (preset) {
    case 'codin-red-macro':
      renderCodinRedMacro(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'malfurra-autocomplete':
      renderMalfurraAutocomplete(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
    case 'codin-sketch-code':
      renderCodinSketchCode(input, layer, activeIdx, lineElapsed, lineDuration);
      break;
  }
}
