'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  Lock,
  Unlock,
  VolumeX,
  UserX,
  Power,
  Upload,
  Eye,
  BarChart2,
  ClipboardCheck,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/auth.store';
import { useNotificationStore } from '@/store/notification.store';
import { VIDEO_PRESETS } from '@/lib/video';
import { UniversalVideoPlayer } from '@/components/video/universal-video-player';
import { WebRTCStage } from '@/components/classroom/webrtc-stage';
import { ChatPanel } from '@/components/classroom/chat-panel';
import { Card, CardHeader, CardTitle, Badge, Switch, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { formatDateTime } from '@/lib/utils';

interface HostClassData {
  id: string;
  roomCode: string;
  title: string;
  status: string;
  chatLocked: boolean;
  isRoomLocked: boolean;
  videoEnabled: boolean;
  requireFullscreen: boolean;
  currentVideoUrl?: string | null;
  currentVideoTitle?: string | null;
  attendances: Array<{
    studentId: string;
    focusPercentage: number;
    watchPercentage: number;
    tabSwitchCount: number;
    windowBlurCount: number;
    isMuted: boolean;
    student: { user: { id: string; fullName: string } };
  }>;
  warnings: Array<{ id: string; details: string; severity: string; createdAt: string; user: { fullName: string } }>;
}

export default function TeacherClassroomHostPage() {
  const { classId } = useParams<{ classId: string }>();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const pushToast = useNotificationStore((s) => s.pushToast);

  const [cls, setCls] = useState<HostClassData | null>(null);
  const [loading, setLoading] = useState(true);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [participants, setParticipants] = useState<Array<{ userId: string; name: string; role: string }>>([]);
  const [incidents, setIncidents] = useState<Array<{ id: string; details: string; timestamp: string; type: string }>>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState('Yes\nNo');
  const [kickTarget, setKickTarget] = useState<{ userId: string; name: string } | null>(null);

  const load = () => {
    apiFetch<{ classSession: HostClassData }>(`/teacher/classes/${classId}`)
      .then((d) => {
        setCls(d.classSession);
        setVideoUrl(d.classSession.currentVideoUrl || '');
        setVideoTitle(d.classSession.currentVideoTitle || '');
        setIncidents(
          d.classSession.warnings.map((w) => ({
            id: w.id,
            type: w.severity,
            details: `${w.user.fullName}: ${w.details}`,
            timestamp: w.createdAt,
          }))
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [classId]);

  useEffect(() => {
    const socket = getSocket();
    socket.emit('class:join', { classId }, (ack?: { participants?: Array<{ userId: string; name: string; role: string }> }) => {
      if (ack?.participants) setParticipants(ack.participants);
    });

    const onParticipants = (d: { participants: Array<{ userId: string; name: string; role: string }> }) => {
      setParticipants(d.participants);
    };
    const onStudentUpdate = (u: {
      userId: string;
      studentId: string;
      studentName: string;
      focusPercentage: number;
      watchPercentage: number;
      tabSwitchCount: number;
      windowBlurCount: number;
    }) => {
      setCls((prev) => {
        if (!prev) return prev;
        const exists = prev.attendances.some((a) => a.studentId === u.studentId);
        const nextList = exists
          ? prev.attendances.map((a) =>
              a.studentId === u.studentId
                ? {
                    ...a,
                    focusPercentage: u.focusPercentage,
                    watchPercentage: u.watchPercentage,
                    tabSwitchCount: u.tabSwitchCount,
                    windowBlurCount: u.windowBlurCount,
                  }
                : a
            )
          : [
              {
                studentId: u.studentId,
                focusPercentage: u.focusPercentage,
                watchPercentage: u.watchPercentage,
                tabSwitchCount: u.tabSwitchCount,
                windowBlurCount: u.windowBlurCount,
                isMuted: false,
                student: { user: { id: u.userId, fullName: u.studentName } },
              },
              ...prev.attendances,
            ];
        return { ...prev, attendances: nextList };
      });
    };
    const onIncident = (inc: { type: string; details: string; timestamp: string }) => {
      setIncidents((prev) => [{ id: `${Date.now()}`, ...inc }, ...prev].slice(0, 30));
      pushToast({ title: inc.type === 'MODERATION' ? 'Moderation Alert' : 'Tab Switch Alert', description: inc.details, variant: 'danger' });
    };

    socket.on('class:participants', onParticipants);
    socket.on('telemetry:student-updated', onStudentUpdate);
    socket.on('class:incident', onIncident);
    return () => {
      socket.off('class:participants', onParticipants);
      socket.off('telemetry:student-updated', onStudentUpdate);
      socket.off('class:incident', onIncident);
    };
  }, [classId, pushToast]);

  const updateControl = async (patch: Record<string, unknown>) => {
    try {
      const res = await apiFetch<{ classSession: HostClassData }>(`/teacher/classes/${classId}/controls`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setCls((prev) => (prev ? { ...prev, ...res.classSession } : prev));
      pushToast({ title: 'Classroom Updated', variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Update Failed', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
    }
  };

  const assignVideo = async () => {
    try {
      await apiFetch(`/teacher/classes/${classId}/video`, {
        method: 'POST',
        body: JSON.stringify({ videoUrl, videoTitle: videoTitle || 'Assigned Lecture' }),
      });
      setCls((prev) => (prev ? { ...prev, currentVideoUrl: videoUrl, currentVideoTitle: videoTitle } : prev));
      pushToast({ title: 'Video Assigned', description: 'All students synced & watch progress reset.', variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Invalid Video URL', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
    }
  };

  const uploadLectureFile = async (file: File, asLecture: boolean) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', file.name);
    fd.append('assignAsLecture', String(asLecture));
    try {
      await apiFetch(`/teacher/classes/${classId}/files`, { method: 'POST', body: fd });
      pushToast({ title: asLecture ? 'Video Uploaded & Assigned' : 'File Shared', description: file.name, variant: 'success' });
      load();
    } catch (err) {
      pushToast({ title: 'Upload Failed', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
    }
  };

  const createPoll = () => {
    const options = pollOpts.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!pollQ.trim() || options.length < 2) return;
    getSocket().emit('poll:create', { question: pollQ.trim(), options });
    setPollOpen(false);
    setPollQ('');
    pushToast({ title: 'Live Poll Launched', variant: 'success' });
  };

  if (loading) return <Skeleton className="h-[600px] w-full" />;
  if (!cls || !user) return <Card>Class not found.</Card>;

  return (
    <div className="space-y-5">
      {/* Host Header Controls */}
      <div className="spot-card p-5 flex flex-wrap items-center justify-between gap-4 border-emerald-500/35">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display text-xl font-extrabold text-ink-primary">{cls.title}</h1>
            <Badge variant={cls.status === 'LIVE' ? 'emerald' : 'neutral'}>{cls.status}</Badge>
            <Badge variant="cyan">{cls.roomCode}</Badge>
          </div>
          <p className="text-xs text-ink-muted mt-1">{participants.length} live participant(s) connected</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button size="sm" variant="secondary" onClick={() => getSocket().emit('host:action', { action: 'MUTE_ALL' })}>
            <VolumeX className="w-4 h-4" aria-hidden="true" /> Mute Everyone
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              getSocket().emit('host:action', { action: cls.isRoomLocked ? 'UNLOCK_ROOM' : 'LOCK_ROOM' })
            }
          >
            {cls.isRoomLocked ? <Unlock className="w-4 h-4" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}
            {cls.isRoomLocked ? 'Unlock Room' : 'Lock Room'}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPollOpen(true)}>
            <BarChart2 className="w-4 h-4" aria-hidden="true" /> Start Poll
          </Button>
          <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-surface-elevated border border-surface-border text-xs font-semibold cursor-pointer hover:bg-surface-hover">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" /> Share File
            <input type="file" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadLectureFile(f, false); }} />
          </label>
          <Button size="sm" variant="danger" onClick={() => setConfirmEnd(true)}>
            <Power className="w-4 h-4" aria-hidden="true" /> End Class
          </Button>
        </div>
      </div>

      {/* Quick Control Switches */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="flex items-center justify-between py-3.5">
          <span className="text-sm font-semibold text-ink-primary">Lock Chat</span>
          <Switch id="sw-chat" label="Lock classroom chat" checked={cls.chatLocked} onChange={(v) => void updateControl({ chatLocked: v })} />
        </Card>
        <Card className="flex items-center justify-between py-3.5">
          <span className="text-sm font-semibold text-ink-primary">Video Enabled</span>
          <Switch id="sw-vid" label="Enable lecture video" checked={cls.videoEnabled} onChange={(v) => void updateControl({ videoEnabled: v })} />
        </Card>
        <Card className="flex items-center justify-between py-3.5">
          <span className="text-sm font-semibold text-ink-primary">Enforce Fullscreen</span>
          <Switch id="sw-fs" label="Enforce fullscreen" checked={cls.requireFullscreen} onChange={(v) => void updateControl({ requireFullscreen: v })} />
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          {/* Live Video Stage */}
          <Card>
            <CardHeader><CardTitle className="text-base">Live Video Class</CardTitle></CardHeader>
            <WebRTCStage displayName={user.fullName} isTeacher existingPeers={participants} myUserId={user.id} />
          </Card>

          {/* Lecture Video Assigner */}
          <Card className="space-y-4">
            <CardHeader className="mb-0">
              <CardTitle className="text-base">Assign Lecture Video (YouTube, Vimeo, Drive, MP4)</CardTitle>
              <Button size="sm" variant="secondary" onClick={() => setShowPreview((p) => !p)}>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" /> {showPreview ? 'Hide Preview' : 'Preview'}
              </Button>
            </CardHeader>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
              <div>
                <Label htmlFor="host-vid-title">Video Title</Label>
                <Input id="host-vid-title" value={videoTitle} onChange={(e) => setVideoTitle(e.target.value)} placeholder="Lecture title" />
              </div>
              <div>
                <Label htmlFor="host-vid-url">Video URL</Label>
                <Input id="host-vid-url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
              </div>
              <Button onClick={assignVideo}>Assign</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {VIDEO_PRESETS.map((p) => (
                <button
                  key={p.url}
                  type="button"
                  onClick={() => { setVideoTitle(p.title); setVideoUrl(p.url); }}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-surface-border bg-surface-elevated hover:bg-surface-hover text-ink-secondary font-medium"
                >
                  {p.label}
                </button>
              ))}
              <label className="text-xs px-2.5 py-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer">
                Upload MP4 Lecture
                <input type="file" accept="video/mp4,video/webm" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadLectureFile(f, true); }} />
              </label>
            </div>
            {showPreview && videoUrl && (
              <UniversalVideoPlayer videoUrl={videoUrl} title={videoTitle} disableTracking />
            )}
          </Card>

          {/* Student Activity */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base"><ClipboardCheck className="w-4 h-4 text-emerald-500" aria-hidden="true" /> Live Class Activity</CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-surface-border text-xs uppercase text-ink-muted">
                  <tr>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3">Watch %</th>
                    <th className="py-2.5 px-3">Tabs</th>
                    <th className="py-2.5 px-3">Blurs</th>
                    <th className="py-2.5 px-3">Focus %</th>
                    <th className="py-2.5 px-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {cls.attendances.length === 0 ? (
                    <tr><td colSpan={6} className="text-center py-6 text-ink-muted text-xs">No students have joined yet.</td></tr>
                  ) : (
                    cls.attendances.map((a) => (
                      <tr key={a.studentId}>
                        <td className="py-2.5 px-3 font-semibold text-ink-primary">{a.student.user.fullName}</td>
                        <td className="py-2.5 px-3"><Badge variant="cyan">{a.watchPercentage.toFixed(1)}%</Badge></td>
                        <td className="py-2.5 px-3"><Badge variant={a.tabSwitchCount >= 3 ? 'danger' : a.tabSwitchCount > 0 ? 'amber' : 'emerald'}>{a.tabSwitchCount}</Badge></td>
                        <td className="py-2.5 px-3 font-mono text-xs">{a.windowBlurCount}</td>
                        <td className="py-2.5 px-3"><Badge variant={a.focusPercentage >= 80 ? 'emerald' : a.focusPercentage >= 50 ? 'amber' : 'danger'}>{a.focusPercentage}%</Badge></td>
                        <td className="py-2.5 px-3 flex gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            aria-label={a.isMuted ? `Unmute ${a.student.user.fullName}` : `Mute ${a.student.user.fullName}`}
                            onClick={() =>
                              getSocket().emit('host:action', {
                                action: a.isMuted ? 'UNMUTE_STUDENT' : 'MUTE_STUDENT',
                                targetUserId: a.student.user.id,
                              })
                            }
                          >
                            {a.isMuted ? 'Unmute' : 'Mute'}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            aria-label={`Remove ${a.student.user.fullName}`}
                            onClick={() => setKickTarget({ userId: a.student.user.id, name: a.student.user.fullName })}
                          >
                            <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* Right Sidebar: Live Incidents & Moderated Chat */}
        <div className="space-y-5">
          <Card className="max-h-72 flex flex-col">
            <CardHeader className="mb-2">
              <CardTitle className="text-base"><AlertTriangle className="w-4 h-4 text-rose-500" aria-hidden="true" /> Incident Feed</CardTitle>
            </CardHeader>
            <div className="overflow-y-auto space-y-2 flex-1">
              {incidents.length === 0 ? (
                <p className="text-xs text-ink-muted text-center py-4">No incidents logged.</p>
              ) : (
                incidents.map((i) => (
                  <div key={i.id} className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs">
                    <div className="text-ink-primary font-medium">{i.details}</div>
                    <div className="text-[10px] text-ink-muted font-mono mt-0.5">{formatDateTime(i.timestamp)}</div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <ChatPanel classId={classId} chatLocked={cls.chatLocked} />
        </div>
      </div>

      <ConfirmDialog
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title="End Live Class?"
        description="Ending this session disconnects active live attendance tracking for all students."
        confirmLabel="End Class"
        danger
        onConfirm={() => {
          getSocket().emit('host:action', { action: 'END_MEETING' });
          pushToast({ title: 'Class Ended', variant: 'info' });
          router.push('/teacher');
        }}
      />

      <ConfirmDialog
        open={Boolean(kickTarget)}
        onClose={() => setKickTarget(null)}
        title="Remove Participant?"
        description={`Remove ${kickTarget?.name} from this live classroom and terminate their socket connection?`}
        confirmLabel="Remove"
        danger
        onConfirm={() => {
          if (kickTarget) {
            getSocket().emit('host:action', { action: 'KICK_STUDENT', targetUserId: kickTarget.userId });
          }
        }}
      />

      <Dialog open={pollOpen} onClose={() => setPollOpen(false)} title="Launch Live Classroom Poll">
        <div className="space-y-4">
          <div>
            <Label htmlFor="poll-q">Poll Question</Label>
            <Input id="poll-q" value={pollQ} onChange={(e) => setPollQ(e.target.value)} placeholder="Did everyone understand symmetric encryption?" />
          </div>
          <div>
            <Label htmlFor="poll-opts">Options (one per line)</Label>
            <textarea
              id="poll-opts"
              value={pollOpts}
              onChange={(e) => setPollOpts(e.target.value)}
              rows={4}
              className="w-full rounded-xl p-3 text-sm bg-surface-elevated border border-surface-border text-ink-primary"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPollOpen(false)}>Cancel</Button>
            <Button onClick={createPoll}>Launch Poll</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
