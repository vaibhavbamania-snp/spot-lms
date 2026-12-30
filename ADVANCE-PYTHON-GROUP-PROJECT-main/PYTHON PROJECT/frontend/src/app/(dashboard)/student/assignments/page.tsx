'use client';

import { useEffect, useState } from 'react';
import { FileText, UploadCloud, Download, ExternalLink } from 'lucide-react';
import { apiFetch, resolveFileUrl } from '@/lib/api';
import { downloadAuthenticatedFile, formatDateTime } from '@/lib/utils';
import { useNotificationStore } from '@/store/notification.store';
import { Card, Badge, Skeleton, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea, Label } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';

interface AssignmentItem {
  id: string;
  title: string;
  description: string;
  dueAt: string;
  maxMarks: number;
  subject: { code: string; name: string };
  teacher: { user: { fullName: string } };
  attachments: Array<{
    id: string;
    resourceType: string;
    title: string;
    externalUrl?: string | null;
    fileAsset?: { id: string; originalName: string } | null;
  }>;
  submissions: Array<{
    id: string;
    textContent?: string | null;
    marks: number | null;
    feedback?: string | null;
    submittedAt: string;
    fileAsset?: { id: string; originalName: string } | null;
  }>;
}

export default function StudentAssignmentsPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [items, setItems] = useState<AssignmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<AssignmentItem | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    setLoading(true);
    apiFetch<{ assignments: AssignmentItem[] }>('/student/assignments')
      .then((d) => setItems(d.assignments))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const submit = async () => {
    if (!active) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      if (file) fd.append('file', file);
      if (notes.trim()) fd.append('textContent', notes.trim());
      await apiFetch(`/student/assignments/${active.id}/submit`, { method: 'POST', body: fd });
      pushToast({ title: 'Submission Saved', description: 'Your assignment was uploaded successfully.', variant: 'success' });
      setActive(null);
      setFile(null);
      setNotes('');
      load();
    } catch (err) {
      pushToast({ title: 'Submission Failed', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="space-y-4"><Skeleton className="h-32" /><Skeleton className="h-32" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-ink-primary">Assignments</h1>
        <p className="text-sm text-ink-secondary">View resources, submit work, replace submissions before deadline, and review marks.</p>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={<FileText className="w-6 h-6" />} title="No assignments published" description="Check back when your teachers post coursework." />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {items.map((a) => {
            const sub = a.submissions[0];
            const pastDue = new Date() > new Date(a.dueAt);
            return (
              <Card key={a.id} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display font-bold text-lg text-ink-primary">{a.title}</h2>
                      <Badge variant="neutral">{a.subject.code}</Badge>
                      <Badge variant={sub ? (sub.marks !== null ? 'emerald' : 'cyan') : pastDue ? 'danger' : 'amber'}>
                        {sub ? (sub.marks !== null ? `Graded: ${sub.marks}/${a.maxMarks}` : 'Submitted') : pastDue ? 'Past Due' : 'Pending'}
                      </Badge>
                    </div>
                    <p className="text-xs text-ink-muted mt-1">
                      By {a.teacher.user.fullName} • Due {formatDateTime(a.dueAt)} • Max Marks: {a.maxMarks}
                    </p>
                  </div>
                  {!pastDue && (
                    <Button size="sm" onClick={() => { setActive(a); setNotes(sub?.textContent || ''); }}>
                      <UploadCloud className="w-4 h-4" aria-hidden="true" />
                      {sub ? 'Replace Submission' : 'Submit Work'}
                    </Button>
                  )}
                </div>

                <p className="text-sm text-ink-secondary whitespace-pre-wrap">{a.description}</p>

                {a.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {a.attachments.map((att) =>
                      att.externalUrl ? (
                        <a
                          key={att.id}
                          href={att.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-surface-border bg-surface-elevated hover:bg-surface-hover text-ink-primary"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                          {att.title}
                        </a>
                      ) : att.fileAsset ? (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => void downloadAuthenticatedFile(resolveFileUrl(att.fileAsset!.id, true), att.fileAsset!.originalName)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-surface-border bg-surface-elevated hover:bg-surface-hover text-ink-primary"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                          {att.title}
                        </button>
                      ) : null
                    )}
                  </div>
                )}

                {sub && (
                  <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1">
                    <div className="font-semibold text-ink-primary">
                      Your Submission ({formatDateTime(sub.submittedAt)})
                    </div>
                    {sub.fileAsset && <div className="text-ink-secondary">File: {sub.fileAsset.originalName}</div>}
                    {sub.feedback && <div className="text-ink-primary pt-1"><strong>Teacher Feedback:</strong> {sub.feedback}</div>}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(active)} onClose={() => setActive(null)} title={`Submit: ${active?.title || ''}`}>
        <div className="space-y-4">
          <div>
            <Label htmlFor="sub-file">Attach File (PDF, DOCX, PPTX, MP4, Image)</Label>
            <input
              id="sub-file"
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-ink-secondary file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-600 file:text-white file:font-semibold"
            />
          </div>
          <div>
            <Label htmlFor="sub-notes">Submission Notes</Label>
            <Textarea id="sub-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional comments or text submission..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setActive(null)}>Cancel</Button>
            <Button disabled={submitting} onClick={submit}>Upload Submission</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
