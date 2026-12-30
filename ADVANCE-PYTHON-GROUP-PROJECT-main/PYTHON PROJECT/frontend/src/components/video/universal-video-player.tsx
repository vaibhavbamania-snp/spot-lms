'use client';

import { useEffect, useRef, useState } from 'react';
import { parseVideoSource } from '@/lib/video';
import { API_BASE_URL } from '@/lib/api';
import { Badge } from '@/components/ui/card';

interface YTPlayerInstance {
  getPlayerState: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: string | HTMLElement,
        config: {
          videoId?: string;
          events?: { onReady?: () => void; onStateChange?: () => void };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export function UniversalVideoPlayer({
  videoUrl,
  title,
  onProgressChunk,
  disableTracking = false,
}: {
  videoUrl: string;
  title?: string;
  onProgressChunk?: (startSeconds: number, endSeconds: number, totalDuration: number) => void;
  disableTracking?: boolean;
}) {
  const fullUrl = videoUrl?.startsWith('/api/v1/')
    ? `${API_BASE_URL.replace(/\/api\/v1$/, '')}${videoUrl}`
    : videoUrl;
  const parsed = parseVideoSource(fullUrl || '');
  const html5Ref = useRef<HTMLVideoElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const lastTimeRef = useRef<number>(0);
  const [ytReady, setYtReady] = useState(false);

  // Reset tracking position whenever the video URL changes
  useEffect(() => {
    lastTimeRef.current = 0;
  }, [fullUrl]);

  // HTML5 linear progress tracker (properly cleaned up — fixes duplicate listener bug!)
  useEffect(() => {
    if (parsed.type !== 'html5' || disableTracking || !onProgressChunk) return;
    const video = html5Ref.current;
    if (!video) return;

    const handleTimeUpdate = () => {
      if (video.paused || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const now = video.currentTime;
      const prev = lastTimeRef.current;
      const delta = now - prev;
      if (delta >= 0.8 && delta <= 4.5) {
        onProgressChunk(prev, now, video.duration);
        lastTimeRef.current = now;
      } else if (delta > 4.5 || delta < 0) {
        // User jumped/seeked — reset baseline without awarding skipped range
        lastTimeRef.current = now;
      }
    };

    const handleSeeking = () => {
      lastTimeRef.current = video.currentTime;
    };

    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('seeking', handleSeeking);
    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('seeking', handleSeeking);
    };
  }, [parsed.type, fullUrl, disableTracking, onProgressChunk]);

  // Load YouTube IFrame API lazily ONLY when a YouTube video is actually rendered
  useEffect(() => {
    if (parsed.type !== 'youtube' || disableTracking || !onProgressChunk || !parsed.videoId) return;

    const ensureApi = () => {
      if (window.YT?.Player) {
        setYtReady(true);
        return;
      }
      if (!document.getElementById('spot-yt-api')) {
        const script = document.createElement('script');
        script.id = 'spot-yt-api';
        script.src = 'https://www.youtube.com/iframe_api';
        document.body.appendChild(script);
      }
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        setYtReady(true);
      };
    };

    ensureApi();
  }, [parsed.type, parsed.videoId, disableTracking, onProgressChunk]);

  // Attach single YT.Player tracker cleanly (fixes fake generic timer race!)
  useEffect(() => {
    if (parsed.type !== 'youtube' || !ytReady || disableTracking || !onProgressChunk || !ytIframeRef.current) {
      return;
    }

    let interval: ReturnType<typeof setInterval> | undefined;
    try {
      ytPlayerRef.current = new window.YT!.Player(ytIframeRef.current, {
        events: {
          onReady: () => {
            interval = setInterval(() => {
              const p = ytPlayerRef.current;
              if (!p) return;
              try {
                if (p.getPlayerState() === 1) {
                  const now = p.getCurrentTime() || 0;
                  const dur = p.getDuration() || 0;
                  const prev = lastTimeRef.current;
                  const delta = now - prev;
                  if (dur > 0 && delta >= 0.8 && delta <= 4.5) {
                    onProgressChunk(prev, now, dur);
                  }
                  lastTimeRef.current = now;
                }
              } catch {
                // player transitioning
              }
            }, 1500);
          },
        },
      });
    } catch {
      // Fallback: iframe still plays seamlessly even if YT API blocked
    }

    return () => {
      if (interval) clearInterval(interval);
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
    };
  }, [parsed.type, parsed.videoId, ytReady, disableTracking, onProgressChunk]);

  if (!fullUrl) {
    return (
      <div className="spot-video-embed flex items-center justify-center text-sm text-slate-300">
        No lecture video assigned yet.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-sm font-semibold text-ink-primary truncate">{title || 'Assigned Lecture Video'}</span>
        <Badge
          variant={
            parsed.type === 'youtube'
              ? 'danger'
              : parsed.type === 'vimeo'
                ? 'cyan'
                : parsed.type === 'gdrive'
                  ? 'amber'
                  : 'emerald'
          }
        >
          {parsed.label}
        </Badge>
      </div>

      <div className="spot-video-embed border border-surface-border shadow-lg">
        {parsed.type === 'html5' ? (
          <video
            ref={html5Ref}
            key={fullUrl}
            src={fullUrl}
            controls
            playsInline
            className="w-full h-full object-contain bg-black"
          >
            Your browser does not support HTML5 video.
          </video>
        ) : (
          <iframe
            ref={parsed.type === 'youtube' ? ytIframeRef : undefined}
            key={parsed.embedUrl}
            src={parsed.embedUrl}
            title={title || parsed.label}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className="w-full h-full border-0"
          />
        )}
      </div>
    </div>
  );
}
