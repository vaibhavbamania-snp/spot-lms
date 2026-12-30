'use client';

import { useEffect, useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDateTime, formatDuration } from '@/lib/utils';
import { Card, Badge, Skeleton, EmptyState } from '@/components/ui/card';

interface AttendanceRecord {
  id: string;
  joinTime: string;
  leaveTime: string | null;
  durationSeconds: number;
  focusPercentage: number;
  watchPercentage: number;
  warningCount: number;
  quizCompleted: boolean;
  classSession: { roomCode: string; title: string; subject: { code: string; name: string } };
}

export default function StudentAttendancePage() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ records: AttendanceRecord[] }>('/student/attendance')
      .then((d) => setRecords(d.records))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-ink-primary">My Attendance</h1>
        <p className="text-sm text-ink-secondary">Personal session join/leave timestamps, duration, focus %, watch %, and warnings.</p>
      </div>

      <Card>
        {records.length === 0 ? (
          <EmptyState icon={<CalendarCheck className="w-6 h-6" />} title="No attendance records yet" description="Join a live class to start recording attendance." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-surface-border text-xs uppercase text-ink-muted">
                <tr>
                  <th className="py-3 px-3">Class</th>
                  <th className="py-3 px-3">Join Time</th>
                  <th className="py-3 px-3">Duration</th>
                  <th className="py-3 px-3">Focus %</th>
                  <th className="py-3 px-3">Watch %</th>
                  <th className="py-3 px-3">Warnings</th>
                  <th className="py-3 px-3">Quiz</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-ink-primary">{r.classSession.title}</div>
                      <div className="text-xs text-ink-muted font-mono">{r.classSession.subject.code} • {r.classSession.roomCode}</div>
                    </td>
                    <td className="py-3 px-3 text-ink-secondary text-xs">{formatDateTime(r.joinTime)}</td>
                    <td className="py-3 px-3 font-mono text-xs">{formatDuration(r.durationSeconds)}</td>
                    <td className="py-3 px-3"><Badge variant={r.focusPercentage >= 80 ? 'emerald' : r.focusPercentage >= 50 ? 'amber' : 'danger'}>{r.focusPercentage}%</Badge></td>
                    <td className="py-3 px-3"><Badge variant="cyan">{r.watchPercentage}%</Badge></td>
                    <td className="py-3 px-3"><Badge variant={r.warningCount > 0 ? 'danger' : 'emerald'}>{r.warningCount}</Badge></td>
                    <td className="py-3 px-3"><Badge variant={r.quizCompleted ? 'emerald' : 'neutral'}>{r.quizCompleted ? 'Done' : 'Pending'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
