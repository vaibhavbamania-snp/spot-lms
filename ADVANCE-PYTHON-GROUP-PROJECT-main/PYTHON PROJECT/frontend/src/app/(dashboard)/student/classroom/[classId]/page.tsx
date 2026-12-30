'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Film, Radio, Hand, Download, BarChart2, ShieldCheck } from 'lucide-react';
import { apiFetch, resolveFileUrl } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/auth.store';
import { useNotificationStore } from '@/store/notification.store';
import { UniversalVideoPlayer } from '@/components/video/universal-video-player';
import { WebRTCStage } from '@/components/classroom/webrtc-stage';
import { ChatPanel } from '@/components/classroom/chat-panel';
import { Card, CardHeader, CardTitle, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { downloadAuthenticatedFile } from '@/lib/utils';

interface ClassInfo {
  id: string;
  roomCode: string;
  title: string;
  currentVideoUrl?: string | null;
  currentVideoTitle?: string | null;
  chatLocked: boolean;
  subject: { code: string; name: string };
  teacher: { user: { fullName: string } };
  sharedFiles: Array<{ id: string; title: string; fileAsset: { id: string; originalName: string } }>;
  polls: Array<{ id: string; question: string; options: string[]; votes?: Array<{ optionIndex: number }> }>;
}

export default function StudentClassroomPage() {
  const { classId } = useParams<{ classId: string }>();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const pushToast = useNotificationStore((s) => s.pushToast);

  const [cls, setCls] = useState<ClassInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'lecture' | 'live'>('lecture');
  const [watchPct, setWatchPct] = useState(0);
  const [isFocused, setIsFocused] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [peers, setPeers] = useState<Array<{ userId: string; name: string; role: string }>>([]);
  const [polls, setPolls] = useState<ClassInfo['polls']>([]);

  useEffect(() => {
    apiFetch<{ classSession: ClassInfo; myAttendance?: { watchPercentage: number } }>(`/student/classes/${classId}`)
      .then((d) => {
        setCls(d.classSession);
        setPolls(d.classSession.polls || []);
        setWatchPct(d.myAttendance?.watchPercentage ?? 0);
      })
      .catch((err) => pushToast({ title: 'Could not load class', description: String(err.message), variant: 'danger' }))
      .finally(() => setLoading(false));
  }, [classId, pushToast]);

  // Socket connection + real-time telemetry listeners
  useEffect(() => {
    const socket = getSocket();
    socket.emit('class:join', { classId }, (ack?: { error?: string; participants?: Array<{ userId: string; name: string; role: string }> }) => {
      if (ack?.error) {
        pushToast({ title: 'Access Denied', description: ack.error, variant: 'danger' });
        router.push('/student');
        return;
      }
      if (ack?.participants) setPeers(ack.participants);
    });

    const onVideoUpdated = (data: { videoUrl: string; videoTitle: string }) => {
      setCls((prev) => (prev ? { ...prev, currentVideoUrl: data.videoUrl, currentVideoTitle: data.videoTitle } : prev));
      setWatchPct(0);
      pushToast({ title: 'New Lecture Assigned', description: data.videoTitle, variant: 'info' });
    };
    const onControls = (c: { chatLocked?: boolean }) => {
      if (typeof c.chatLocked === 'boolean') {
        setCls((prev) => (prev ? { ...prev, chatLocked: c.chatLocked! } : prev));
      }
    };
    const onKicked = ({ message }: { message: string }) => {
      pushToast({ title: 'Removed from Class', description: message, variant: 'danger' });
      router.push('/student');
    };
    const onPoll = (poll: ClassInfo['polls'][number]) => {
      setPolls((prev) => [poll, ...prev.filter((p) => p.id !== poll.id)]);
    };
    const onQuizStarted = ({ quizId }: { quizId: string }) => {
      pushToast({ title: 'Monitored Quiz Started', description: 'Redirecting to quiz...', variant: 'warning' });
      router.push(`/student/quizzes/${quizId}`);
    };
    const onParticipants = (d: { participants: Array<{ userId: string; name: string; role: string }> }) => {
      setPeers(d.participants);
    };

    socket.on('class:video-updated', onVideoUpdated);
    socket.on('class:controls-updated', onControls);
    socket.on('class:kicked', onKicked);
    socket.on('poll:created', onPoll);
    socket.on('poll:updated', onPoll);
    socket.on('quiz:started', onQuizStarted);
    socket.on('class:participants-public', onParticipants);

    const onVis = () => {
      const active = !document.hidden;
      setIsFocused(active);
      socket.emit('telemetry:visibility', { isActive: active });
    };
    const onBlur = () => {
      setIsFocused(false);
      socket.emit('telemetry:blur');
    };
    const onFocus = () => setIsFocused(true);

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);

    return () => {
      socket.off('class:video-updated', onVideoUpdated);
      socket.off('class:controls-updated', onControls);
      socket.off('class:kicked', onKicked);
      socket.off('poll:created', onPoll);
      socket.off('poll:updated', onPoll);
      socket.off('quiz:started', onQuizStarted);
      socket.off('class:participants-public', onParticipants);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [classId, pushToast, router]);

  const handleProgressChunk = useCallback(
    (startSeconds: number, endSeconds: number, totalDuration: number) => {
      getSocket().emit('telemetry:video-progress', { startSeconds, endSeconds, totalDuration });
      setWatchPct((prev) => {
        const added = totalDuration > 0 ? ((endSeconds - startSeconds) / totalDuration) * 100 : 0;
        return Math.min(100, Math.round((prev + added) * 10) / 10);
      });
    },
    []
  );

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    getSocket().emit('media:state', { isHandRaised: next });
  };

  if (loading) return <Skeleton className="h-[520px] w-full" />;
  if (!cls || !user) return <Card>Classroom not found.</Card>;

  return (
    <div className="space-y-5">
      {/* Transparency Banner */}
      <div className="spot-card p-4 bg-emerald-500/10 border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-emerald-500 shrink-0" aria-hidden="true" />
          <div>
            <h1 className="font-display font-bold text-ink-primary">{cls.title}</h1>
            <p className="text-xs text-ink-secondary">
              {cls.subject.code} • Host: {cls.teacher.user.fullName} • Tab activity and video watch progress are shared with the teacher.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={isFocused ? 'emerald' : 'danger'}>
            {isFocused ? 'Focused in Classroom' : 'Away / Unfocused'}
          </Badge>
          <Button size="sm" variant={handRaised ? 'primary' : 'secondary'} onClick={toggleHand}>
            <Hand className="w-4 h-4" aria-hidden="true" />
            {handRaised ? 'Hand Raised' : 'Raise Hand'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          <Card className="space-y-4">
            {/* Fully Wired Mode Switcher: Assigned Lecture vs Teacher Live Stream */}
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={mode === 'lecture' ? 'primary' : 'secondary'}
                  onClick={() => setMode('lecture')}
                >
                  <Film className="w-4 h-4" aria-hidden="true" /> Assigned Lecture Video
                </Button>
                <Button
                  size="sm"
                  variant={mode === 'live' ? 'primary' : 'secondary'}
                  onClick={() => setMode('live')}
                >
                  <Radio className="w-4 h-4" aria-hidden="true" /> Teacher Live Stream
                </Button>
              </div>
              <Badge variant="cyan">{watchPct.toFixed(1)}% Verified</Badge>
            </div>

            {mode === 'lecture' ? (
              <UniversalVideoPlayer
                videoUrl={cls.currentVideoUrl || ''}
                title={cls.currentVideoTitle || cls.title}
                onProgressChunk={handleProgressChunk}
              />
            ) : (
              <WebRTCStage
                displayName={user.fullName}
                isTeacher={false}
                existingPeers={peers}
                myUserId={user.id}
              />
            )}

            {/* Verified Progress Bar */}
            <div>
              <div className="flex justify-between text-xs text-ink-secondary mb-1.5">
                <span>Video Watch Progress</span>
                <span className="font-mono font-bold text-ink-primary">{watchPct.toFixed(1)}%</span>
              </div>
              <div className="h-2.5 rounded-full bg-surface-elevated overflow-hidden">
                <div
                  className="h-full spot-gradient-bg transition-all duration-300"
                  style={{ width: `${Math.min(100, watchPct)}%` }}
                />
              </div>
            </div>
          </Card>

          {/* Active Polls */}
          {polls.map((poll) => {
            const totalVotes = poll.votes?.length ?? 0;
            return (
              <Card key={poll.id}>
                <CardHeader>
                  <CardTitle className="text-base"><BarChart2 className="w-4 h-4 text-sky-500" aria-hidden="true" /> Live Poll: {poll.question}</CardTitle>
                </CardHeader>
                <div className="space-y-2">
                  {poll.options.map((opt, idx) => {
                    const count = poll.votes?.filter((v) => v.optionIndex === idx).length ?? 0;
                    const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => getSocket().emit('poll:vote', { pollId: poll.id, optionIndex: idx })}
                        className="w-full text-left p-2.5 rounded-xl border border-surface-border bg-surface-elevated hover:border-emerald-500 transition-colors flex items-center justify-between text-sm"
                      >
                        <span>{opt}</span>
                        <span className="font-mono text-xs text-ink-muted">{count} ({pct}%)</span>
                      </button>
                    );
                  })}
                </div>
              </Card>
            );
          })}

          {/* Shared Files */}
          {cls.sharedFiles.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Shared Classroom Files</CardTitle></CardHeader>
              <div className="flex flex-wrap gap-2">
                {cls.sharedFiles.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => void downloadAuthenticatedFile(resolveFileUrl(f.fileAsset.id, true), f.fileAsset.originalName)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-surface-border bg-surface-elevated hover:bg-surface-hover"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                    {f.title}
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>

        <div>
          <ChatPanel classId={classId} chatLocked={cls.chatLocked} />
        </div>
      </div>
    </div>
  );
}
