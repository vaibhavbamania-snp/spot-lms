'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, FileText, Download } from 'lucide-react';
import { apiFetch, getAccessToken, resolveFileUrl } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { downloadAuthenticatedFile, formatFileSize } from '@/lib/utils';
import { Card, Badge, Skeleton, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Textarea, Label } from '@/components/ui/input';

interface TeacherItem {
  id: string;
  employeeId: string;
  department: string;
  verificationStatus: string;
  rejectionReason?: string | null;
  user: { id: string; fullName: string; email: string; phoneNumber?: string | null };
  verificationDocuments: Array<{
    id: string;
    docType: string;
    fileAsset: { id: string; originalName: string; mimeType: string; sizeBytes: number; scanStatus: string };
  }>;
}

export default function AdminTeacherVerificationPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectTarget, setRejectTarget] = useState<TeacherItem | null>(null);
  const [reason, setReason] = useState('');

  const load = () => {
    setLoading(true);
    apiFetch<{ teachers: TeacherItem[] }>('/admin/teachers')
      .then((d) => setTeachers(d.teachers))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const approve = async (id: string) => {
    await apiFetch(`/admin/teachers/${id}/approve`, { method: 'POST' });
    pushToast({ title: 'Teacher Approved', description: 'Teacher Center access unlocked.', variant: 'success' });
    load();
  };

  const reject = async () => {
    if (!rejectTarget || !reason.trim()) return;
    await apiFetch(`/admin/teachers/${rejectTarget.id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason.trim() }),
    });
    pushToast({ title: 'Teacher Rejected', variant: 'warning' });
    setRejectTarget(null);
    setReason('');
    load();
  };

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-ink-primary">Teacher Approval Queue</h1>
        <p className="text-sm text-ink-secondary">Review the submitted teacher documents before granting access.</p>
      </div>

      {teachers.length === 0 ? (
        <EmptyState icon={<FileText className="w-6 h-6" />} title="No teachers registered" description="Applications will appear here." />
      ) : (
        <div className="space-y-4">
          {teachers.map((t) => (
            <Card key={t.id} className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-lg font-bold text-ink-primary">{t.user.fullName}</h2>
                    <Badge variant={t.verificationStatus === 'ACTIVE' ? 'emerald' : t.verificationStatus === 'REJECTED' ? 'danger' : 'amber'}>
                      {t.verificationStatus === 'PENDING_VERIFICATION' ? 'PENDING APPROVAL' : t.verificationStatus}
                    </Badge>
                    <Badge variant="cyan">{t.employeeId}</Badge>
                  </div>
                  <p className="text-xs text-ink-secondary mt-1">
                    {t.user.email} • {t.department} {t.user.phoneNumber ? `• ${t.user.phoneNumber}` : ''}
                  </p>
                  {t.rejectionReason && (
                    <p className="text-xs text-rose-500 mt-1">Rejection reason: {t.rejectionReason}</p>
                  )}
                </div>

                {t.verificationStatus !== 'ACTIVE' && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void approve(t.id)}>
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Approve
                    </Button>
                    {t.verificationStatus !== 'REJECTED' && (
                      <Button size="sm" variant="danger" onClick={() => setRejectTarget(t)}>
                        <XCircle className="w-4 h-4" aria-hidden="true" /> Reject
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {t.verificationDocuments.length === 0 ? (
                  <p className="text-xs text-ink-muted col-span-3">No documents attached (seeded account).</p>
                ) : (
                  t.verificationDocuments.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => void downloadAuthenticatedFile(resolveFileUrl(d.fileAsset.id, true), d.fileAsset.originalName, getAccessToken())}
                      className="p-3 rounded-xl border border-surface-border bg-surface-elevated hover:border-emerald-500 text-left flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-ink-primary">{d.docType.replace('_', ' ')}</div>
                        <div className="text-[11px] text-ink-muted truncate">{d.fileAsset.originalName} ({formatFileSize(d.fileAsset.sizeBytes)})</div>
                      </div>
                      <Download className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                    </button>
                  ))
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title={`Reject ${rejectTarget?.user.fullName}`}>
        <div className="space-y-4">
          <div>
            <Label htmlFor="rej-reason">Reason for Rejection (required)</Label>
            <Textarea id="rej-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Faculty ID card image is illegible." />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button variant="danger" onClick={reject}>Confirm Rejection</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
