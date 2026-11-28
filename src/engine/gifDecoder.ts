export interface DecodedGifFrame {
  canvas: HTMLCanvasElement;
  delayMs: number;
  endMs: number;
}

export interface DecodedGif {
  width: number;
  height: number;
  totalDurationMs: number;
  frames: DecodedGifFrame[];
}

export function isGifAsset(nameOrSrc?: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase() === 'image/gif') return true;
  if (!nameOrSrc) return false;
  const lower = nameOrSrc.toLowerCase().split('?')[0];
  return lower.endsWith('.gif') || lower.startsWith('data:image/gif');
}

export function getGifFrameAtTime(
  gif: DecodedGif,
  elapsedSeconds: number,
  speed = 1
): HTMLCanvasElement | null {
  if (!gif || gif.frames.length === 0) return null;
  if (gif.frames.length === 1 || gif.totalDurationMs <= 0) {
    return gif.frames[0].canvas;
  }
  const safeSpeed = Math.max(0.1, Math.min(4, speed || 1));
  const ms = (Math.max(0, elapsedSeconds) * 1000 * safeSpeed) % gif.totalDurationMs;

  // Binary search for frame matching ms
  let lo = 0;
  let hi = gif.frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (gif.frames[mid].endMs <= ms) lo = mid + 1;
    else hi = mid;
  }
  return gif.frames[lo]?.canvas ?? gif.frames[0].canvas;
}

// Fast native WebCodecs ImageDecoder path (Chrome, Edge, Android, Desktop)
async function decodeWithImageDecoder(buffer: ArrayBuffer): Promise<DecodedGif | null> {
  const Win = window as unknown as {
    ImageDecoder?: new (init: { data: BufferSource; type: string }) => {
      tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } | null };
      decode: (opts: { frameIndex: number }) => Promise<{
        image: {
          displayWidth: number;
          displayHeight: number;
          codedWidth: number;
          codedHeight: number;
          duration?: number | null;
          close: () => void;
        };
      }>;
      close: () => void;
    };
  };

  if (typeof Win.ImageDecoder !== 'function') return null;

  let decoder: InstanceType<NonNullable<typeof Win.ImageDecoder>> | null = null;
  try {
    decoder = new Win.ImageDecoder({ data: new Uint8Array(buffer), type: 'image/gif' });
    await decoder.tracks.ready;
    const frameCount = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (frameCount <= 0) return null;

    const frames: DecodedGifFrame[] = [];
    let totalMs = 0;
    let width = 0;
    let height = 0;
    const maxFrames = Math.min(frameCount, 450);

    for (let i = 0; i < maxFrames; i++) {
      const result = await decoder.decode({ frameIndex: i });
      const vf = result.image;
      const w = vf.displayWidth || vf.codedWidth || 1;
      const h = vf.displayHeight || vf.codedHeight || 1;
      if (i === 0) {
        width = w;
        height = h;
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(vf as unknown as CanvasImageSource, 0, 0, w, h);
      }

      // VideoFrame.duration is in microseconds; normalize tiny/zero delays to 100ms per GIF spec
      const rawDelayMs = vf.duration ? vf.duration / 1000 : 100;
      const delayMs = rawDelayMs < 20 ? 100 : rawDelayMs;
      vf.close();

      totalMs += delayMs;
      frames.push({ canvas, delayMs, endMs: totalMs });
    }

    if (frames.length === 0) return null;
    return { width, height, totalDurationMs: totalMs, frames };
  } catch {
    return null;
  } finally {
    decoder?.close();
  }
}

// Pure-TypeScript GIF87a/GIF89a LZW Decoder fallback (works in Safari iOS, Firefox, and every browser)
function lzwDecode(minCodeSize: number, data: Uint8Array, pixelCount: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let codeMask = (1 << codeSize) - 1;

  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);
  const out = new Uint8Array(pixelCount);

  for (let i = 0; i < clearCode; i++) {
    suffix[i] = i;
  }

  let available = clearCode + 2;
  let oldCode = -1;
  let firstChar = 0;
  let bitBuf = 0;
  let bitCount = 0;
  let dataPos = 0;
  let outPos = 0;

  while (outPos < pixelCount) {
    while (bitCount < codeSize) {
      if (dataPos >= data.length) return out;
      bitBuf |= data[dataPos++] << bitCount;
      bitCount += 8;
    }

    const code = bitBuf & codeMask;
    bitBuf >>= codeSize;
    bitCount -= codeSize;

    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      codeMask = (1 << codeSize) - 1;
      available = clearCode + 2;
      oldCode = -1;
      continue;
    }

    if (code === eoiCode) break;

    if (oldCode === -1) {
      out[outPos++] = suffix[code];
      oldCode = code;
      firstChar = code;
      continue;
    }

    let inCode = code;
    let stackTop = 0;

    if (code >= available) {
      stack[stackTop++] = firstChar;
      inCode = oldCode;
    }

    while (inCode >= clearCode) {
      if (stackTop >= 4096) break;
      stack[stackTop++] = suffix[inCode];
      inCode = prefix[inCode];
    }

    firstChar = suffix[inCode];
    stack[stackTop++] = firstChar;

    while (stackTop > 0 && outPos < pixelCount) {
      out[outPos++] = stack[--stackTop];
    }

    if (available < 4096) {
      prefix[available] = oldCode;
      suffix[available] = firstChar;
      available++;
      if ((available & codeMask) === 0 && available < 4096) {
        codeSize++;
        codeMask = (1 << codeSize) - 1;
      }
    }
    oldCode = code;
  }

  return out;
}

function decodeGifPureJs(buffer: ArrayBuffer): DecodedGif | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 14) return null;

  const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
  if (header !== 'GIF87a' && header !== 'GIF89a') return null;

  let pos = 6;
  const width = bytes[pos] | (bytes[pos + 1] << 8);
  const height = bytes[pos + 2] | (bytes[pos + 3] << 8);
  const packed = bytes[pos + 4];
  pos += 7; // width(2) + height(2) + packed(1) + bgColor(1) + aspect(1)

  if (width <= 0 || height <= 0) return null;

  let gct: Uint8Array | null = null;
  if (packed & 0x80) {
    const gctSize = 1 << ((packed & 0x07) + 1);
    gct = bytes.subarray(pos, pos + gctSize * 3);
    pos += gctSize * 3;
  }

  const readSubBlocks = (): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      const chunk = bytes.subarray(pos, Math.min(bytes.length, pos + len));
      chunks.push(chunk);
      total += chunk.length;
      pos += len;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  };

  const skipSubBlocks = () => {
    while (pos < bytes.length) {
      const len = bytes[pos++];
      if (len === 0) break;
      pos += len;
    }
  };

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext('2d');
  if (!compCtx) return null;

  const frames: DecodedGifFrame[] = [];
  let totalMs = 0;

  let delayMs = 100;
  let disposal = 0;
  let transparentIdx = -1;
  let prevBackup: ImageData | null = null;

  while (pos < bytes.length && frames.length < 450) {
    const blockId = bytes[pos++];
    if (blockId === 0x3b) break; // Trailer

    if (blockId === 0x21) {
      // Extension
      const label = bytes[pos++];
      if (label === 0xf9) {
        // Graphic Control Extension
        const blockSize = bytes[pos++];
        if (blockSize >= 4) {
          const gcePacked = bytes[pos];
          disposal = (gcePacked >> 2) & 0x07;
          const hasTransparent = (gcePacked & 0x01) !== 0;
          const rawDelay = (bytes[pos + 1] | (bytes[pos + 2] << 8)) * 10;
          delayMs = rawDelay < 20 ? 100 : rawDelay;
          transparentIdx = hasTransparent ? bytes[pos + 3] : -1;
        }
        pos += blockSize;
        if (bytes[pos] === 0) pos++;
      } else {
        skipSubBlocks();
      }
      continue;
    }

    if (blockId === 0x2c) {
      // Image Descriptor
      const left = bytes[pos] | (bytes[pos + 1] << 8);
      const top = bytes[pos + 2] | (bytes[pos + 3] << 8);
      const fw = bytes[pos + 4] | (bytes[pos + 5] << 8);
      const fh = bytes[pos + 6] | (bytes[pos + 7] << 8);
      const imgPacked = bytes[pos + 8];
      pos += 9;

      let ct = gct;
      if (imgPacked & 0x80) {
        const lctSize = 1 << ((imgPacked & 0x07) + 1);
        ct = bytes.subarray(pos, pos + lctSize * 3);
        pos += lctSize * 3;
      }

      const interlaced = (imgPacked & 0x40) !== 0;
      const minCodeSize = bytes[pos++];
      const lzwData = readSubBlocks();

      if (!ct || fw <= 0 || fh <= 0) {
        delayMs = 100;
        disposal = 0;
        transparentIdx = -1;
        continue;
      }

      if (disposal === 3) {
        prevBackup = compCtx.getImageData(0, 0, width, height);
      }

      const indices = lzwDecode(minCodeSize, lzwData, fw * fh);
      const frameImgData = compCtx.getImageData(left, top, fw, fh);
      const dst = frameImgData.data;

      const writeRow = (srcRow: number, dstRow: number) => {
        const srcOff = srcRow * fw;
        const dstOff = dstRow * fw * 4;
        for (let x = 0; x < fw; x++) {
          const colorIdx = indices[srcOff + x];
          if (colorIdx === transparentIdx) continue;
          const cOff = colorIdx * 3;
          const pOff = dstOff + x * 4;
          dst[pOff] = ct![cOff] ?? 0;
          dst[pOff + 1] = ct![cOff + 1] ?? 0;
          dst[pOff + 2] = ct![cOff + 2] ?? 0;
          dst[pOff + 3] = 255;
        }
      };

      if (interlaced) {
        const starts = [0, 4, 2, 1];
        const steps = [8, 8, 4, 2];
        let srcRow = 0;
        for (let pass = 0; pass < 4; pass++) {
          for (let y = starts[pass]; y < fh; y += steps[pass]) {
            writeRow(srcRow++, y);
          }
        }
      } else {
        for (let y = 0; y < fh; y++) {
          writeRow(y, y);
        }
      }

      compCtx.putImageData(frameImgData, left, top);

      // Snapshot composited frame
      const snap = document.createElement('canvas');
      snap.width = width;
      snap.height = height;
      const snapCtx = snap.getContext('2d');
      snapCtx?.drawImage(compCanvas, 0, 0);

      totalMs += delayMs;
      frames.push({ canvas: snap, delayMs, endMs: totalMs });

      // Apply disposal for next frame
      if (disposal === 2) {
        compCtx.clearRect(left, top, fw, fh);
      } else if (disposal === 3 && prevBackup) {
        compCtx.putImageData(prevBackup, 0, 0);
      }

      prevBackup = null;
      delayMs = 100;
      disposal = 0;
      transparentIdx = -1;
      continue;
    }

    // Unknown byte; bail gracefully to avoid infinite loop
    break;
  }

  if (frames.length === 0) return null;
  return { width, height, totalDurationMs: totalMs, frames };
}

export async function decodeAnimatedGif(source: Blob | ArrayBuffer | string): Promise<DecodedGif | null> {
  try {
    let buffer: ArrayBuffer;
    if (source instanceof ArrayBuffer) {
      buffer = source;
    } else if (source instanceof Blob) {
      buffer = await source.arrayBuffer();
    } else {
      const res = await fetch(source);
      if (!res.ok) return null;
      buffer = await res.arrayBuffer();
    }

    // Try native WebCodecs ImageDecoder first, fall back to pure-JS GIF89a LZW decoder
    const fast = await decodeWithImageDecoder(buffer);
    if (fast && fast.frames.length > 0) return fast;

    return decodeGifPureJs(buffer);
  } catch {
    return null;
  }
}
