'use client';

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { Card, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface AdminQuizRow {
  id: string;
  title: string;
  timeLimitMinutes: number;
  subject: { code: string };
  teacher: { user: { fullName: string } };
  _count: { questions: number; results: number; warnings: number };
}

export default function AdminQuizzesPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [quizzes, setQuizzes] = useState<AdminQuizRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    apiFetch<{ quizzes: AdminQuizRow[] }>('/admin/quizzes')
      .then((d) => setQuizzes(d.quizzes))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const remove = async (id: string) => {
    await apiFetch(`/admin/quizzes/${id}`, { method: 'DELETE' });
    pushToast({ title: 'Quiz Removed', variant: 'info' });
    load();
  };

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-ink-primary">Global Quiz Oversight</h1>
        <p className="text-sm text-ink-secondary">Monitor published assessments, submissions, and quiz warnings across all subjects.</p>
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-surface-border text-xs uppercase text-ink-muted">
              <tr>
                <th className="py-3 px-3">Quiz</th>
                <th className="py-3 px-3">Teacher</th>
                <th className="py-3 px-3">Questions</th>
                <th className="py-3 px-3">Results</th>
                <th className="py-3 px-3">Warnings</th>
                <th className="py-3 px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {quizzes.map((q) => (
                <tr key={q.id}>
                  <td className="py-3 px-3"><div className="font-semibold text-ink-primary">{q.title}</div><div className="text-xs font-mono text-ink-muted">{q.subject.code}</div></td>
                  <td className="py-3 px-3 text-xs">{q.teacher.user.fullName}</td>
                  <td className="py-3 px-3">{q._count.questions}</td>
                  <td className="py-3 px-3">{q._count.results}</td>
                  <td className="py-3 px-3"><Badge variant={q._count.warnings > 0 ? 'danger' : 'emerald'}>{q._count.warnings}</Badge></td>
                  <td className="py-3 px-3">
                    <Button size="sm" variant="danger" onClick={() => void remove(q.id)} aria-label={`Delete quiz ${q.title}`}>
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
