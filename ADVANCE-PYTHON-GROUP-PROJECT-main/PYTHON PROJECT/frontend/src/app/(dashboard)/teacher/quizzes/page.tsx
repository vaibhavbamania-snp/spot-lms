'use client';

import { useEffect, useState } from 'react';
import { Plus, ShieldAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useNotificationStore } from '@/store/notification.store';
import { Card, CardHeader, CardTitle, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { formatDateTime } from '@/lib/utils';

interface QuizRow {
  id: string;
  title: string;
  timeLimitMinutes: number;
  maxViolations: number;
  subject: { code: string };
  _count: { questions: number; results: number };
  results: Array<{ id: string; score: number; totalPossible: number; violationCount: number; autoSubmitted: boolean; student: { user: { fullName: string } } }>;
  warnings: Array<{ id: string; violationType: string; severity: string; details: string; createdAt: string; user: { fullName: string } }>;
}

export default function TeacherQuizzesPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [quizzes, setQuizzes] = useState<QuizRow[]>([]);
  const [subjects, setSubjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [form, setForm] = useState({
    subjectId: '',
    title: '',
    description: '',
    timeLimitMinutes: '15',
    maxViolations: '3',
    qPrompt: '',
    qOpt0: '',
    qOpt1: '',
    qOpt2: '',
    qOpt3: '',
    correctIdx: '0',
    points: '10',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [qRes, dRes] = await Promise.all([
        apiFetch<{ quizzes: QuizRow[] }>('/teacher/quizzes'),
        apiFetch<{ subjects: Array<{ id: string; code: string; name: string }> }>('/teacher/dashboard'),
      ]);
      setQuizzes(qRes.quizzes);
      setSubjects(dRes.subjects);
      if (dRes.subjects[0] && !form.subjectId) setForm((f) => ({ ...f, subjectId: dRes.subjects[0].id }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const socket = getSocket();
    const onViolation = (v: { quizTitle: string; studentName: string; violationType: string; totalViolations: number }) => {
      pushToast({
        title: `Live Quiz Warning: ${v.studentName}`,
        description: `${v.violationType} on ${v.quizTitle} (${v.totalViolations} total)`,
        variant: 'danger',
      });
      void load();
    };
    socket.on('quiz:violation', onViolation);
    return () => { socket.off('quiz:violation', onViolation); };
  }, [pushToast]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/teacher/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: form.subjectId,
          title: form.title,
          description: form.description,
          timeLimitMinutes: Number(form.timeLimitMinutes),
          maxViolations: Number(form.maxViolations),
          requireFullscreen: true,
          preventCopyPaste: true,
          isPublished: true,
          questions: [
            {
              prompt: form.qPrompt,
              options: [form.qOpt0, form.qOpt1, form.qOpt2, form.qOpt3].filter(Boolean),
              correctOptionIndex: Number(form.correctIdx),
              points: Number(form.points),
            },
          ],
        }),
      });
      pushToast({ title: 'Quiz Published', variant: 'success' });
      setOpen(false);
      void load();
    } catch (err) {
      pushToast({ title: 'Create Failed', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
    }
  };

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Quizzes & Recent Warnings</h1>
          <p className="text-sm text-ink-secondary">Set quiz warning limits and monitor quiz activity live.</p>
        </div>
        <Button onClick={() => setOpen(true)}><Plus className="w-4 h-4" aria-hidden="true" /> Create Quiz</Button>
      </div>

      <div className="space-y-4">
        {quizzes.map((q) => (
          <Card key={q.id} className="space-y-4">
            <CardHeader className="mb-0">
              <div>
                <CardTitle>{q.title} <Badge variant="neutral">{q.subject.code}</Badge></CardTitle>
                <p className="text-xs text-ink-muted mt-1">{q._count.questions} questions • {q.timeLimitMinutes} min • Auto-submit after {q.maxViolations} warnings</p>
              </div>
              <Badge variant="cyan">{q._count.results} submissions</Badge>
            </CardHeader>

            {q.results.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-surface-border text-ink-muted uppercase">
                    <tr>
                      <th className="py-2 px-2">Student</th>
                      <th className="py-2 px-2">Score</th>
                      <th className="py-2 px-2">Warnings</th>
                      <th className="py-2 px-2">Auto-Submit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {q.results.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 px-2 font-semibold">{r.student.user.fullName}</td>
                        <td className="py-2 px-2">{r.score} / {r.totalPossible}</td>
                        <td className="py-2 px-2"><Badge variant={r.violationCount > 0 ? 'danger' : 'emerald'}>{r.violationCount}</Badge></td>
                        <td className="py-2 px-2">{r.autoSubmitted ? 'Yes' : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {q.warnings.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-rose-500 flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" /> Warning Log
                </div>
                {q.warnings.slice(0, 8).map((w) => (
                  <div key={w.id} className="text-xs p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 flex flex-wrap justify-between gap-2">
                    <span><strong>{w.user.fullName}</strong> — {w.violationType.replaceAll('_', ' ')}: {w.details}</span>
                    <span className="font-mono text-ink-muted">{formatDateTime(w.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Monitored Quiz" maxWidth="max-w-xl">
        <form onSubmit={create} className="space-y-3">
          <div>
            <Label htmlFor="q-sub">Subject</Label>
            <Select id="q-sub" required value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="q-title">Quiz Title</Label>
            <Input id="q-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="q-desc">Description</Label>
            <Textarea id="q-desc" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="q-min">Time Limit (min)</Label><Input id="q-min" type="number" value={form.timeLimitMinutes} onChange={(e) => setForm({ ...form, timeLimitMinutes: e.target.value })} /></div>
            <div><Label htmlFor="q-vio">Maximum Warnings (auto-submit)</Label><Input id="q-vio" type="number" value={form.maxViolations} onChange={(e) => setForm({ ...form, maxViolations: e.target.value })} /></div>
          </div>
          <div className="border-t border-surface-border pt-3 space-y-2">
            <Label htmlFor="q-prompt">Question 1</Label>
            <Input id="q-prompt" required value={form.qPrompt} onChange={(e) => setForm({ ...form, qPrompt: e.target.value })} placeholder="Enter question prompt..." />
            <div className="grid grid-cols-2 gap-2">
              <Input required placeholder="Option A" value={form.qOpt0} onChange={(e) => setForm({ ...form, qOpt0: e.target.value })} />
              <Input required placeholder="Option B" value={form.qOpt1} onChange={(e) => setForm({ ...form, qOpt1: e.target.value })} />
              <Input placeholder="Option C" value={form.qOpt2} onChange={(e) => setForm({ ...form, qOpt2: e.target.value })} />
              <Input placeholder="Option D" value={form.qOpt3} onChange={(e) => setForm({ ...form, qOpt3: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label htmlFor="q-cor">Correct Option (0-3)</Label><Input id="q-cor" type="number" min={0} max={3} value={form.correctIdx} onChange={(e) => setForm({ ...form, correctIdx: e.target.value })} /></div>
              <div><Label htmlFor="q-pts">Points</Label><Input id="q-pts" type="number" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} /></div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Publish Quiz</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
