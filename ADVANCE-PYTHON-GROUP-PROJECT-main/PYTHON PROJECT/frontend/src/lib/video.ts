export type VideoSourceType = 'youtube' | 'vimeo' | 'gdrive' | 'html5';

export interface ParsedVideoSource {
  type: VideoSourceType;
  videoId?: string;
  embedUrl: string;
  label: string;
  originalUrl: string;
}

export function parseVideoSource(url: string): ParsedVideoSource {
  const trimmed = (url || '').trim();

  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([^"&?/\s]{11})/
  );
  if (ytMatch?.[1]) {
    return {
      type: 'youtube',
      videoId: ytMatch[1],
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?enablejsapi=1&rel=0&modestbranding=1`,
      label: 'YouTube Video',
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
      label: 'Vimeo Stream',
      originalUrl: trimmed,
    };
  }

  const gdriveMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (gdriveMatch?.[1]) {
    return {
      type: 'gdrive',
      videoId: gdriveMatch[1],
      embedUrl: `https://drive.google.com/file/d/${gdriveMatch[1]}/preview`,
      label: 'Google Drive Video',
      originalUrl: trimmed,
    };
  }

  return {
    type: 'html5',
    embedUrl: trimmed,
    label: 'Direct MP4/WebM',
    originalUrl: trimmed,
  };
}

export const VIDEO_PRESETS = [
  {
    label: 'YouTube: Cyber Security Essentials',
    title: 'Cyber Security In 7 Minutes — Safety & Privacy',
    url: 'https://www.youtube.com/watch?v=inWWhr5tnEA',
  },
  {
    label: 'YouTube: What is the Internet? (Code.org)',
    title: 'How the Internet Works — Foundations',
    url: 'https://www.youtube.com/watch?v=Dxcc6ycZ73M',
  },
  {
    label: 'YouTube: Early Computing (CrashCourse)',
    title: 'Early Computing — CS Foundations',
    url: 'https://www.youtube.com/watch?v=O5nskjZ_GoI',
  },
  {
    label: 'Sample Direct MP4',
    title: 'Sample Direct Stream Lecture',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  },
];
