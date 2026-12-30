'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Users, UserCheck, BookOpen, ShieldAlert, Download } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { API_BASE_URL, apiFetch, getAccessToken } from '@/lib/api';
import { downloadAuthenticatedFile, formatDateTime } from '@/lib/utils';
import { Card, CardHeader, CardTitle, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface AdminAnalytics {
  stats: {
    totalUsers: number;
    totalStudents: number;
    totalTeachers: number;
    pendingTeachers: number;
    totalCourses: number;
    totalSubjects: number;
    liveClasses: number;
    totalQuizzes: number;
    totalAssignments: number;
    totalWarnings: number;
    avgFocusPercentage: number;
    avgWatchPercentage: number;
    avgQuizScore: number;
  };
  warningsByType: Array<{ type: string; count: number }>;
  recentAudit: Array<{ id: string; action: string; entityType: string; createdAt: string; actor?: { fullName: string; role: string } | null }>;
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<AdminAnalytics>('/admin/analytics')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-72" /></div>;
  if (!data) return <Card>Could not load admin analytics.</Card>;

  return (
    <div className="space-y-6">
      <div className="spot-card p-6 bg-gradient-to-r from-emerald-500/15 via-emerald-500/5 to-sky-500/10 border-emerald-500/30 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Administrator Control Center</h1>
          <p className="text-sm text-ink-secondary mt-1">Verify faculty, manage users & courses, inspect audit logs, and export platform reports.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="secondary" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/admin/reports/export?type=attendance&format=csv`, 'spot_admin_attendance.csv', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> CSV
          </Button>
          <Button size="sm" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/admin/reports/export?type=audit&format=pdf`, 'spot_admin_audit.pdf', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> Audit PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted flex items-center gap-1.5"><Users className="w-4 h-4 text-emerald-500" aria-hidden="true" /> Total Users</div>
          <div className="font-display text-3xl font-extrabold mt-2">{data.stats.totalUsers}</div>
          <div className="text-xs text-ink-muted mt-1">{data.stats.totalStudents} students • {data.stats.totalTeachers} teachers</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted flex items-center gap-1.5"><UserCheck className="w-4 h-4 text-amber-500" aria-hidden="true" /> Pending Teachers</div>
          <div className="font-display text-3xl font-extrabold text-amber-600 dark:text-amber-400 mt-2">{data.stats.pendingTeachers}</div>
          <Link href="/admin/teachers" className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold hover:underline">Review Queue →</Link>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted flex items-center gap-1.5"><BookOpen className="w-4 h-4 text-sky-500" aria-hidden="true" /> Academics</div>
          <div className="font-display text-3xl font-extrabold mt-2">{data.stats.totalCourses}</div>
          <div className="text-xs text-ink-muted mt-1">{data.stats.totalSubjects} subjects • {data.stats.liveClasses} live now</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-muted flex items-center gap-1.5"><ShieldAlert className="w-4 h-4 text-rose-500" aria-hidden="true" /> Quiz Warnings</div>
          <div className="font-display text-3xl font-extrabold text-rose-600 dark:text-rose-400 mt-2">{data.stats.totalWarnings}</div>
          <div className="text-xs text-ink-muted mt-1">Avg focus: {data.stats.avgFocusPercentage}%</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>Quiz Warnings</CardTitle></CardHeader>
          {data.warningsByType.length === 0 ? (
            <p className="text-sm text-ink-muted py-12 text-center">No quiz warnings recorded yet.</p>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.warningsByType}>
                  <XAxis dataKey="type" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Audit Events</CardTitle>
            <Link href="/admin/audit" className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">View All</Link>
          </CardHeader>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {data.recentAudit.map((l) => (
              <div key={l.id} className="p-2.5 rounded-xl border border-surface-border bg-surface-elevated/60 flex items-center justify-between gap-2 text-xs">
                <div>
                  <Badge variant="emerald">{l.action}</Badge>
                  <span className="ml-2 text-ink-primary font-medium">{l.actor?.fullName || 'System'}</span>
                </div>
                <span className="text-[11px] text-ink-muted font-mono">{formatDateTime(l.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
