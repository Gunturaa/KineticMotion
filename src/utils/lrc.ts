import { LyricLine } from '../types';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseLrcTime(tag: string): number | null {
  const match = tag.match(/(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?/);
  if (!match) return null;
  const mins = parseInt(match[1], 10);
  const secs = parseInt(match[2], 10);
  const fracRaw = match[3] ?? '0';
  const frac = parseInt(fracRaw.padEnd(3, '0').slice(0, 3), 10) / 1000;
  return mins * 60 + secs + frac;
}

export function parseLyricsInput(raw: string, defaultDuration = 2.4): LyricLine[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const lrcPattern = /^\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]\s*(.*)$/;
  const hasLrcTags = lines.some((line) => lrcPattern.test(line));

  if (hasLrcTags) {
    // Collect all timed entries first (including blank timestamp markers like [02:26.81])
    const entries: { time: number; text: string }[] = [];
    for (const rawLine of lines) {
      const m = rawLine.match(lrcPattern);
      if (!m) continue;
      const time = parseLrcTime(m[1]);
      if (time === null) continue;
      entries.push({ time, text: m[2].trim() });
    }

    entries.sort((a, b) => a.time - b.time);

    const parsed: LyricLine[] = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      if (!item.text) {
        // Blank timestamp marks the end of the previous lyric line (instrumental break)
        if (parsed.length > 0 && parsed[parsed.length - 1].endTime === undefined) {
          parsed[parsed.length - 1].endTime = Number(item.time.toFixed(2));
        }
        continue;
      }

      parsed.push({
        id: `lrc-${i}-${Math.round(item.time * 1000)}`,
        time: Number(item.time.toFixed(2)),
        text: item.text,
      });
    }
    return parsed;
  }

  return lines.map((text, idx) => ({
    id: `line-${idx}-${Date.now()}`,
    time: Number((idx * defaultDuration + 0.3).toFixed(2)),
    text,
  }));
}

export function normalizeLyricsToZero(lines: LyricLine[], leadInSeconds = 0.2): LyricLine[] {
  if (lines.length === 0) return lines;
  const sorted = [...lines].sort((a, b) => a.time - b.time);
  const baseOffset = sorted[0].time - leadInSeconds;
  return sorted.map((line) => ({
    ...line,
    time: Number(Math.max(0, line.time - baseOffset).toFixed(2)),
    endTime:
      line.endTime !== undefined
        ? Number(Math.max(0, line.endTime - baseOffset).toFixed(2))
        : undefined,
    words: line.words?.map((w) => ({
      ...w,
      start: Number(Math.max(0, w.start - baseOffset).toFixed(2)),
      end: Number(Math.max(0, w.end - baseOffset).toFixed(2)),
    })),
  }));
}

export function shiftLyricsTime(lines: LyricLine[], deltaSeconds: number): LyricLine[] {
  return lines
    .map((line) => ({
      ...line,
      time: Number(Math.max(0, line.time + deltaSeconds).toFixed(2)),
      endTime:
        line.endTime !== undefined
          ? Number(Math.max(0, line.endTime + deltaSeconds).toFixed(2))
          : undefined,
      words: line.words?.map((w) => ({
        ...w,
        start: Number(Math.max(0, w.start + deltaSeconds).toFixed(2)),
        end: Number(Math.max(0, w.end + deltaSeconds).toFixed(2)),
      })),
    }))
    .sort((a, b) => a.time - b.time);
}

export function exportToLrc(lines: LyricLine[]): string {
  const out: string[] = [];
  const sorted = [...lines].sort((a, b) => a.time - b.time);
  for (const line of sorted) {
    out.push(`[${formatTime(line.time)}] ${line.text}`);
    if (line.endTime !== undefined) {
      out.push(`[${formatTime(line.endTime)}]`);
    }
  }
  return out.join('\n');
}
