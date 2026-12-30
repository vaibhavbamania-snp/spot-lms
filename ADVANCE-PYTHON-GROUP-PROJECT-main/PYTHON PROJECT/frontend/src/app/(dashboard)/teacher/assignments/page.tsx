'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2, Download } from 'lucide-react';
import { apiFetch, resolveFileUrl } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { downloadAuthenticatedFile, formatDateTime } from '@/lib/utils';
import { Card, CardHeader, CardTitle, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';

interface Assignment {
  id: string;
  title: string;
  description: string;
  dueAt: string;
  maxMarks: number;
  subject: { code: string; name: string };
  submissions: Array<{
    id: string;
    marks: number | null;
    feedback?: string | null;
    textContent?: string | null;
    submittedAt: string;
    student: { user: { fullName: string } };
    fileAsset?: { id: string; originalName: string } | null;
  }>;
}

export default function TeacherAssignmentsPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [subjects, setSubjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [grading, setGrading] = useState<{ subId: string; studentName: string; maxMarks: number } | null>(null);
  const [marks, setMarks] = useState('');
  const [feedback, setFeedback] = useState('');

  const [form, setForm] = useState({ subjectId: '', title: '', description: '', dueAt: '', maxMarks: '100', videoUrl: '' });
  const [file, setFile] = useState<File | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [aRes, dRes] = await Promise.all([
        apiFetch<{ assignments: Assignment[] }>('/teacher/assignments'),
        apiFetch<{ subjects: Array<{ id: string; code: string; name: string }> }>('/teacher/dashboard'),
      ]);
      setAssignments(aRes.assignments);
      setSubjects(dRes.subjects);
      if (dRes.subjects[0] && !form.subjectId) setForm((f) => ({ ...f, subjectId: dRes.subjects[0].id }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('subjectId', form.subjectId);
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('dueAt', new Date(form.dueAt).toISOString());
      fd.append('maxMarks', form.maxMarks);
      if (form.videoUrl) fd.append('videoUrl', form.videoUrl);
      if (file) fd.append('files', file);

      await apiFetch('/teacher/assignments', { method: 'POST', body: fd });
      pushToast({ title: 'Assignment Published', variant: 'success' });
      setOpen(false);
      setFile(null);
      void load();
    } catch (err) {
      pushToast({ title: 'Failed', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
    }
  };

  const remove = async (id: string) => {
    await apiFetch(`/teacher/assignments/${id}`, { method: 'DELETE' });
    pushToast({ title: 'Assignment Deleted', variant: 'info' });
    void load();
  };

  const saveGrade = async () => {
    if (!grading) return;
    await apiFetch(`/teacher/submissions/${grading.subId}/grade`, {
      method: 'POST',
      body: JSON.stringify({ marks: Number(marks), feedback }),
    });
    pushToast({ title: 'Grade Saved', description: `Notified ${grading.studentName}.`, variant: 'success' });
    setGrading(null);
    setMarks('');
    setFeedback('');
    void load();
  };

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Assignments & Grading</h1>
          <p className="text-sm text-ink-secondary">Create assignments with PDF/video attachments and grade submissions.</p>
        </div>
        <Button onClick={() => setOpen(true)}><Plus className="w-4 h-4" aria-hidden="true" /> New Assignment</Button>
      </div>

      <div className="space-y-4">
        {assignments.map((a) => (
          <Card key={a.id} className="space-y-4">
            <CardHeader className="mb-0">
              <div>
                <CardTitle>{a.title} <Badge variant="neutral">{a.subject.code}</Badge></CardTitle>
                <p className="text-xs text-ink-muted mt-1">Due {formatDateTime(a.dueAt)} • Max {a.maxMarks} marks • {a.submissions.length} submissions</p>
              </div>
              <Button size="sm" variant="danger" onClick={() => void remove(a.id)} aria-label={`Delete ${a.title}`}>
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </CardHeader>

            {a.submissions.length > 0 && (
              <div className="space-y-2">
                {a.submissions.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl border border-surface-border bg-surface-elevated flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-ink-primary">{s.student.user.fullName}</span>
                      <span className="text-ink-muted ml-2">{formatDateTime(s.submittedAt)}</span>
                      {s.textContent && <p className="text-ink-secondary mt-1">{s.textContent}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {s.fileAsset && (
                        <Button size="sm" variant="secondary" onClick={() => void downloadAuthenticatedFile(resolveFileUrl(s.fileAsset!.id, true), s.fileAsset!.originalName)}>
                          <Download className="w-3 h-3" aria-hidden="true" /> File
                        </Button>
                      )}
                      <Badge variant={s.marks !== null ? 'emerald' : 'amber'}>
                        {s.marks !== null ? `${s.marks}/${a.maxMarks}` : 'Ungraded'}
                      </Badge>
                      <Button size="sm" onClick={() => { setGrading({ subId: s.id, studentName: s.student.user.fullName, maxMarks: a.maxMarks }); setMarks(String(s.marks ?? '')); setFeedback(s.feedback ?? ''); }}>
                        Grade
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title="Create Assignment">
        <form onSubmit={create} className="space-y-3">
          <div>
            <Label htmlFor="a-sub">Subject</Label>
            <Select id="a-sub" required value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="a-title">Title</Label>
            <Input id="a-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="a-desc">Instructions</Label>
            <Textarea id="a-desc" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="a-due">Due Date & Time</Label>
              <Input id="a-due" type="datetime-local" required value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="a-max">Max Marks</Label>
              <Input id="a-max" type="number" required value={form.maxMarks} onChange={(e) => setForm({ ...form, maxMarks: e.target.value })} />
            </div>
          </div>
          <div>
            <Label htmlFor="a-vid">Optional Video URL</Label>
            <Input id="a-vid" value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} placeholder="https://www.youtube.com/watch?v=..." />
          </div>
          <div>
            <Label htmlFor="a-file">Attach PDF / Document</Label>
            <input id="a-file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-xs text-ink-secondary" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Publish Assignment</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={Boolean(grading)} onClose={() => setGrading(null)} title={`Grade: ${grading?.studentName}`}>
        <div className="space-y-4">
          <div>
            <Label htmlFor="g-marks">Marks (out of {grading?.maxMarks})</Label>
            <Input id="g-marks" type="number" value={marks} onChange={(e) => setMarks(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="g-fb">Feedback</Label>
            <Textarea id="g-fb" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setGrading(null)}>Cancel</Button>
            <Button onClick={saveGrade}>Save Grade</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
