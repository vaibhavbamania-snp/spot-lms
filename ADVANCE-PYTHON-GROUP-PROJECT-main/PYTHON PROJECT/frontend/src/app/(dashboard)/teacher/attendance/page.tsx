'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { API_BASE_URL, apiFetch, getAccessToken } from '@/lib/api';
import { downloadAuthenticatedFile, formatDateTime, formatDuration } from '@/lib/utils';
import { Card, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface TeacherAttendanceRow {
  id: string;
  joinTime: string;
  leaveTime: string | null;
  durationSeconds: number;
  focusPercentage: number;
  watchPercentage: number;
  warningCount: number;
  quizCompleted: boolean;
  student: { rollNumber: string; user: { fullName: string } };
  classSession: { roomCode: string; title: string };
}

export default function TeacherAttendancePage() {
  const [records, setRecords] = useState<TeacherAttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ records: TeacherAttendanceRow[] }>('/teacher/attendance')
      .then((d) => setRecords(d.records))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Attendance & Export</h1>
          <p className="text-sm text-ink-secondary">Export verified classroom attendance as CSV or PDF.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/teacher/attendance/export?format=csv`, 'spot_attendance.csv', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> Export CSV
          </Button>
          <Button size="sm" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/teacher/attendance/export?format=pdf`, 'spot_attendance.pdf', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> Export PDF
          </Button>
        </div>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-surface-border text-xs uppercase text-ink-muted">
              <tr>
                <th className="py-3 px-3">Student</th>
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
                    <div className="font-semibold text-ink-primary">{r.student.user.fullName}</div>
                    <div className="text-xs font-mono text-ink-muted">{r.student.rollNumber}</div>
                  </td>
                  <td className="py-3 px-3 text-xs">{r.classSession.roomCode}</td>
                  <td className="py-3 px-3 text-xs">{formatDateTime(r.joinTime)}</td>
                  <td className="py-3 px-3 font-mono text-xs">{formatDuration(r.durationSeconds)}</td>
                  <td className="py-3 px-3"><Badge variant={r.focusPercentage >= 80 ? 'emerald' : 'amber'}>{r.focusPercentage}%</Badge></td>
                  <td className="py-3 px-3"><Badge variant="cyan">{r.watchPercentage}%</Badge></td>
                  <td className="py-3 px-3"><Badge variant={r.warningCount > 0 ? 'danger' : 'emerald'}>{r.warningCount}</Badge></td>
                  <td className="py-3 px-3">{r.quizCompleted ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
