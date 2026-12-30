'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Video,
  FileText,
  ClipboardCheck,
  CalendarCheck,
  BookOpen,
  Award,
  ArrowRight,
  Calendar,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { apiFetch } from '@/lib/api';
import { Card, CardHeader, CardTitle, Badge, Skeleton, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/utils';

interface StudentDashboardData {
  profile: {
    fullName: string;
    email: string;
    rollNumber: string;
    semester: number;
    course: { code: string; name: string; department: string } | null;
  };
  subjects: Array<{ id: string; code: string; name: string; teacher?: { user: { fullName: string } } | null }>;
  classes: Array<{
    id: string;
    roomCode: string;
    title: string;
    status: string;
    scheduledStart: string;
    subject: { code: string; name: string };
    teacher: { user: { fullName: string } };
  }>;
  assignments: Array<{
    id: string;
    title: string;
    dueAt: string;
    maxMarks: number;
    subject: { code: string };
    submissions: Array<{ id: string; marks: number | null }>;
  }>;
  quizResults: Array<{
    id: string;
    score: number;
    totalPossible: number;
    violationCount: number;
    submittedAt: string;
    quiz: { id: string; title: string; subject: { code: string } };
  }>;
  summary: {
    classesAttended: number;
    avgFocusPercentage: number;
    avgWatchPercentage: number;
    avgQuizPercentage: number;
    pendingAssignments: number;
  };
}

export default function StudentDashboardPage() {
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<StudentDashboardData>('/student/dashboard')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={<BookOpen className="w-6 h-6" />}
        title="Could not load student dashboard"
        description={error || 'Please refresh the page.'}
      />
    );
  }

  const chartData = data.quizResults.slice(0, 6).reverse().map((q) => ({
    name: q.quiz.title.slice(0, 14),
    score: q.totalPossible > 0 ? Math.round((q.score / q.totalPossible) * 100) : 0,
  }));

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="spot-card p-6 bg-gradient-to-r from-emerald-500/15 via-emerald-500/5 to-sky-500/10 border-emerald-500/30 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">
            Welcome, {data.profile.fullName}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">
            Roll No: <strong className="font-mono">{data.profile.rollNumber}</strong> •{' '}
            {data.profile.course ? `${data.profile.course.code} — ${data.profile.course.name}` : 'Not enrolled in a course yet'} • Semester {data.profile.semester}
          </p>
        </div>
        <Badge variant="emerald">Privacy Protected View</Badge>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Classes Attended</div>
          <div className="font-display text-3xl font-extrabold text-ink-primary mt-2">{data.summary.classesAttended}</div>
          <div className="text-xs text-ink-secondary mt-1 flex items-center gap-1">
            <CalendarCheck className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" /> Avg Watch: {data.summary.avgWatchPercentage}%
          </div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Focus Score</div>
          <div className="font-display text-3xl font-extrabold text-ink-primary mt-2">{data.summary.avgFocusPercentage}%</div>
          <div className="text-xs text-ink-secondary mt-1">Across all live sessions</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Quiz Average</div>
          <div className="font-display text-3xl font-extrabold text-ink-primary mt-2">{data.summary.avgQuizPercentage}%</div>
          <div className="text-xs text-ink-secondary mt-1 flex items-center gap-1">
            <Award className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" /> {data.quizResults.length} completed
          </div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted">Pending Assignments</div>
          <div className="font-display text-3xl font-extrabold text-ink-primary mt-2">{data.summary.pendingAssignments}</div>
          <Link href="/student/assignments" className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold mt-1 inline-flex items-center gap-1 hover:underline">
            View assignments <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </Link>
        </Card>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Today's Live Classes */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle><Video className="w-5 h-5 text-emerald-500" aria-hidden="true" /> Today&apos;s Classes</CardTitle>
          </CardHeader>
          {data.classes.length === 0 ? (
            <EmptyState icon={<Video className="w-6 h-6" />} title="No classes scheduled" description="Your teacher will schedule live classes here." />
          ) : (
            <div className="space-y-3">
              {data.classes.map((cls) => (
                <div key={cls.id} className="p-4 rounded-xl border border-surface-border bg-surface-elevated/60 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-ink-primary">{cls.title}</span>
                      <Badge variant={cls.status === 'LIVE' ? 'emerald' : cls.status === 'ENDED' ? 'neutral' : 'cyan'}>
                        {cls.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-ink-secondary mt-1">
                      {cls.subject.code} • {cls.teacher.user.fullName} • {formatDateTime(cls.scheduledStart)}
                    </p>
                  </div>
                  <Link href={`/student/classroom/${cls.id}`}>
                    <Button size="sm">
                      {cls.status === 'LIVE' ? 'Join Classroom' : 'Review Lecture'}
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Subjects */}
        <Card>
          <CardHeader>
            <CardTitle><BookOpen className="w-5 h-5 text-sky-500" aria-hidden="true" /> Enrolled Subjects</CardTitle>
          </CardHeader>
          {data.subjects.length === 0 ? (
            <p className="text-sm text-ink-muted">No subjects enrolled yet.</p>
          ) : (
            <div className="space-y-2.5">
              {data.subjects.map((sub) => (
                <div key={sub.id} className="p-3 rounded-xl border border-surface-border bg-surface-elevated/50">
                  <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400 font-bold">{sub.code}</div>
                  <div className="text-sm font-semibold text-ink-primary">{sub.name}</div>
                  <div className="text-xs text-ink-muted mt-0.5">{sub.teacher?.user.fullName || 'Unassigned'}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Grid: Quiz Performance & Upcoming Calendar/Assignments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle><ClipboardCheck className="w-5 h-5 text-emerald-500" aria-hidden="true" /> Performance Trend</CardTitle>
          </CardHeader>
          {chartData.length === 0 ? (
            <p className="text-sm text-ink-muted py-12 text-center">Complete a quiz to view your score trend.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <Tooltip />
                  <Bar dataKey="score" fill="#10b981" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><Calendar className="w-5 h-5 text-amber-500" aria-hidden="true" /> Upcoming Deadlines</CardTitle>
            <Link href="/student/assignments" className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
              See all
            </Link>
          </CardHeader>
          {data.assignments.length === 0 ? (
            <p className="text-sm text-ink-muted py-8 text-center">No assignments right now.</p>
          ) : (
            <div className="space-y-2.5">
              {data.assignments.slice(0, 5).map((a) => {
                const sub = a.submissions[0];
                return (
                  <div key={a.id} className="p-3 rounded-xl border border-surface-border flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink-primary truncate flex items-center gap-2">
                        <FileText className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                        {a.title}
                      </div>
                      <div className="text-xs text-ink-muted mt-0.5">
                        {a.subject.code} • Due {formatDateTime(a.dueAt)}
                      </div>
                    </div>
                    <Badge variant={sub ? (sub.marks !== null ? 'emerald' : 'cyan') : 'amber'}>
                      {sub ? (sub.marks !== null ? `${sub.marks}/${a.maxMarks}` : 'Submitted') : 'Pending'}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
