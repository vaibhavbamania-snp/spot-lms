'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Video, Plus, AlertTriangle, ArrowRight, ClipboardCheck, FileText } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { Card, CardHeader, CardTitle, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Label, Select } from '@/components/ui/input';
import { formatDateTime } from '@/lib/utils';

interface TeacherDashboardData {
  subjects: Array<{ id: string; code: string; name: string }>;
  classes: Array<{
    id: string;
    roomCode: string;
    title: string;
    status: string;
    scheduledStart: string;
    subject: { code: string };
    _count: { attendances: number; warnings: number };
  }>;
  quizAnalytics: Array<{ id: string; title: string; submissions: number; avgScore: number; avgTotal: number; violations: number }>;
  recentWarnings: Array<{ id: string; violationType: string; details: string; severity: string; createdAt: string; user: { fullName: string } }>;
  kpis: {
    totalClasses: number;
    liveClasses: number;
    totalAssignments: number;
    totalQuizzes: number;
    avgFocusPercentage: number;
    avgWatchPercentage: number;
    totalWarnings: number;
  };
}

export default function TeacherDashboardPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ title: '', subjectId: '', currentVideoUrl: 'https://www.youtube.com/watch?v=inWWhr5tnEA', currentVideoTitle: 'Cyber Security Essentials' });

  const load = () => {
    setLoading(true);
    apiFetch<TeacherDashboardData>('/teacher/dashboard')
      .then((d) => {
        setData(d);
        if (d.subjects[0] && !form.subjectId) {
          setForm((f) => ({ ...f, subjectId: d.subjects[0].id }));
        }
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const createClass = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const now = new Date();
      await apiFetch('/teacher/classes', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          scheduledStart: now.toISOString(),
          scheduledEnd: new Date(now.getTime() + 2 * 3600 * 1000).toISOString(),
        }),
      });
      pushToast({ title: 'Live Class Created', variant: 'success' });
      setCreateOpen(false);
      load();
    } catch (err) {
      pushToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed', variant: 'danger' });
    }
  };

  if (loading) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-72" /></div>;
  if (!data) return <Card>Failed to load dashboard.</Card>;

  return (
    <div className="space-y-6">
      <div className="spot-card p-6 bg-gradient-to-r from-emerald-500/15 via-emerald-500/5 to-sky-500/10 border-emerald-500/30 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Teacher Dashboard</h1>
          <p className="text-sm text-ink-secondary mt-1">Manage live classes, student activity, quizzes, assignments, and attendance.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" aria-hidden="true" /> Start New Class
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Live Classes</div>
          <div className="font-display text-3xl font-extrabold text-ink-primary mt-2">{data.kpis.liveClasses} / {data.kpis.totalClasses}</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Average Class Engagement</div>
          <div className="font-display text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">{data.kpis.avgFocusPercentage}%</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Avg Video Watch</div>
          <div className="font-display text-3xl font-extrabold text-sky-600 dark:text-sky-400 mt-2">{data.kpis.avgWatchPercentage}%</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Recent Warnings</div>
          <div className="font-display text-3xl font-extrabold text-rose-600 dark:text-rose-400 mt-2">{data.kpis.totalWarnings}</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><Video className="w-5 h-5 text-emerald-500" aria-hidden="true" /> Classrooms</CardTitle>
          </CardHeader>
          <div className="space-y-3">
            {data.classes.map((cls) => (
              <div key={cls.id} className="p-4 rounded-xl border border-surface-border bg-surface-elevated/60 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-ink-primary">{cls.title}</span>
                    <Badge variant={cls.status === 'LIVE' ? 'emerald' : 'neutral'}>{cls.status}</Badge>
                    <Badge variant="cyan">{cls.roomCode}</Badge>
                  </div>
                  <p className="text-xs text-ink-muted mt-1">
                    {cls.subject.code} • {cls._count.attendances} attendees • {cls._count.warnings} warnings • {formatDateTime(cls.scheduledStart)}
                  </p>
                </div>
                <Link href={`/teacher/classroom/${cls.id}`}>
                  <Button size="sm">Open Classroom <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" /></Button>
                </Link>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><AlertTriangle className="w-5 h-5 text-rose-500" aria-hidden="true" /> Recent Quiz Warnings</CardTitle>
          </CardHeader>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {data.recentWarnings.length === 0 ? (
              <p className="text-xs text-ink-muted text-center py-6">No recent quiz warnings.</p>
            ) : (
              data.recentWarnings.map((w) => (
                <div key={w.id} className="p-2.5 rounded-xl border border-rose-500/25 bg-rose-500/10 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-ink-primary">{w.user.fullName}</span>
                    <Badge variant="danger">{w.violationType.replaceAll('_', ' ')}</Badge>
                  </div>
                  <p className="text-ink-secondary mt-1">{w.details}</p>
                  <p className="text-[10px] text-ink-muted font-mono mt-1">{formatDateTime(w.createdAt)}</p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Quiz Analytics Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle><ClipboardCheck className="w-5 h-5 text-sky-500" aria-hidden="true" /> Quiz Analytics</CardTitle>
            <Link href="/teacher/quizzes" className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">Manage Quizzes</Link>
          </CardHeader>
          {data.quizAnalytics.length === 0 ? (
            <p className="text-sm text-ink-muted py-12 text-center">Create a quiz to view analytics.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.quizAnalytics}>
                  <XAxis dataKey="title" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <Tooltip />
                  <Bar dataKey="avgScore" name="Avg Score" fill="#10b981" radius={[8, 8, 0, 0]} />
                  <Bar dataKey="violations" name="Warnings" fill="#f43f5e" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="flex flex-col justify-center gap-4">
          <div className="flex items-center gap-3">
            <FileText className="w-6 h-6 text-emerald-500" aria-hidden="true" />
            <div>
              <h2 className="font-display font-bold text-ink-primary">Quick Actions</h2>
              <p className="text-xs text-ink-muted">Jump directly to teaching tools</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link href="/teacher/assignments"><Button variant="secondary" className="w-full">Assignments ({data.kpis.totalAssignments})</Button></Link>
            <Link href="/teacher/quizzes"><Button variant="secondary" className="w-full">Quizzes ({data.kpis.totalQuizzes})</Button></Link>
            <Link href="/teacher/attendance"><Button variant="secondary" className="w-full">Attendance Exports</Button></Link>
            <Button onClick={() => setCreateOpen(true)} className="w-full">New Live Class</Button>
          </div>
        </Card>
      </div>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Live Classroom">
        <form onSubmit={createClass} className="space-y-4">
          <div>
            <Label htmlFor="cls-title">Class Title</Label>
            <Input id="cls-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Week 4: Network Security" />
          </div>
          <div>
            <Label htmlFor="cls-sub">Subject</Label>
            <Select id="cls-sub" required value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
              {data.subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="cls-vid">Initial Lecture Video URL (YouTube, Vimeo, Drive, MP4)</Label>
            <Input id="cls-vid" value={form.currentVideoUrl} onChange={(e) => setForm({ ...form, currentVideoUrl: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Launch Classroom</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
