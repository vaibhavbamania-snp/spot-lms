import { isSafeUrl } from '../utils/sanitize';

export type VideoSourceType = 'youtube' | 'vimeo' | 'gdrive' | 'html5';

export interface ParsedVideoSource {
  type: VideoSourceType;
  videoId?: string;
  embedUrl: string;
  originalUrl: string;
}

export function parseVideoSource(url: string): ParsedVideoSource | null {
  if (!isSafeUrl(url)) return null;
  const trimmed = url.trim();

  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([^"&?/\s]{11})/
  );
  if (ytMatch?.[1]) {
    return {
      type: 'youtube',
      videoId: ytMatch[1],
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?enablejsapi=1&rel=0&modestbranding=1`,
      originalUrl: trimmed,
    };
  }

  const vimeoMatch = trimmed.match(
    /(?:vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/[^/]*\/videos\/|album\/\d+\/video\/|video\/)?)(\d+)/
  );
  if (vimeoMatch?.[1]) {
    return {
      type: 'vimeo',
      videoId: vimeoMatch[1],
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}?title=0&byline=0`,
      originalUrl: trimmed,
    };
  }

  const gdriveMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (gdriveMatch?.[1]) {
    return {
      type: 'gdrive',
      videoId: gdriveMatch[1],
      embedUrl: `https://drive.google.com/file/d/${gdriveMatch[1]}/preview`,
      originalUrl: trimmed,
    };
  }

  return {
    type: 'html5',
    embedUrl: trimmed,
    originalUrl: trimmed,
  };
}

export type WatchRange = [number, number];

export function mergeWatchRanges(existing: WatchRange[], start: number, end: number): WatchRange[] {
  if (end <= start || !Number.isFinite(start) || !Number.isFinite(end)) {
    return existing;
  }
  let sNew = Math.max(0, start);
  let eNew = end;
  const result: WatchRange[] = [];
  let inserted = false;

  for (const [s, e] of existing) {
    if (eNew < s) {
      if (!inserted) {
        result.push([sNew, eNew]);
        inserted = true;
      }
      result.push([s, e]);
    } else if (sNew > e) {
      result.push([s, e]);
    } else {
      sNew = Math.min(sNew, s);
      eNew = Math.max(eNew, e);
    }
  }
  if (!inserted) {
    result.push([sNew, eNew]);
  }
  return result;
}

export function computeWatchedSeconds(ranges: WatchRange[]): number {
  return ranges.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
}

export function calculateFocusScore(params: {
  tabSwitches: number;
  blurCount: number;
  awaySeconds: number;
  strikes: number;
}): number {
  const deductions =
    params.tabSwitches * 10 +
    params.blurCount * 5 +
    params.awaySeconds * 0.33 +
    params.strikes * 20;
  return Math.round(Math.max(0, Math.min(100, 100 - deductions)) * 10) / 10;
}
