'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2, KeyRound, Ban, CheckCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { Card, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';

interface UserRow {
  id: string;
  fullName: string;
  email: string;
  role: string;
  status: string;
  studentProfile?: { rollNumber: string; course?: { code: string } | null } | null;
  teacherProfile?: { employeeId: string; department: string } | null;
}

export default function AdminUsersPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [courses, setCourses] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [pwTarget, setPwTarget] = useState<UserRow | null>(null);
  const [newPw, setNewPw] = useState('');
  const [delTarget, setDelTarget] = useState<UserRow | null>(null);
  const [stuForm, setStuForm] = useState({ fullName: '', email: '', rollNumber: '', password: '', courseId: '', semester: '1' });

  const load = async () => {
    setLoading(true);
    try {
      const [uRes, cRes] = await Promise.all([
        apiFetch<{ users: UserRow[] }>('/admin/users'),
        apiFetch<{ courses: Array<{ id: string; code: string; name: string }> }>('/admin/courses'),
      ]);
      setUsers(uRes.users);
      setCourses(cRes.courses);
      if (cRes.courses[0] && !stuForm.courseId) setStuForm((f) => ({ ...f, courseId: cRes.courses[0].id }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const createStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/admin/users/student', {
        method: 'POST',
        body: JSON.stringify({ ...stuForm, semester: Number(stuForm.semester) }),
      });
      pushToast({ title: 'Student Created', variant: 'success' });
      setCreateOpen(false);
      setStuForm({ fullName: '', email: '', rollNumber: '', password: '', courseId: courses[0]?.id || '', semester: '1' });
      void load();
    } catch (err) {
      pushToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed', variant: 'danger' });
    }
  };

  const toggleStatus = async (u: UserRow) => {
    const next = u.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    await apiFetch(`/admin/users/${u.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
    pushToast({ title: `Account ${next === 'ACTIVE' ? 'Reactivated' : 'Suspended'}`, variant: 'info' });
    void load();
  };

  const resetPassword = async () => {
    if (!pwTarget || newPw.length < 8) return;
    await apiFetch(`/admin/users/${pwTarget.id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword: newPw }) });
    pushToast({ title: 'Password Reset', description: `Updated for ${pwTarget.fullName}.`, variant: 'success' });
    setPwTarget(null);
    setNewPw('');
  };

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">User Management</h1>
          <p className="text-sm text-ink-secondary">Create students, suspend/reactivate accounts, reset passwords, and remove users.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" aria-hidden="true" /> Add Student</Button>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-surface-border text-xs uppercase text-ink-muted">
              <tr>
                <th className="py-3 px-3">User</th>
                <th className="py-3 px-3">Role</th>
                <th className="py-3 px-3">Identifier</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-ink-primary">{u.fullName}</div>
                    <div className="text-xs text-ink-muted">{u.email}</div>
                  </td>
                  <td className="py-3 px-3"><Badge variant="cyan">{u.role}</Badge></td>
                  <td className="py-3 px-3 font-mono text-xs">{u.studentProfile?.rollNumber || u.teacherProfile?.employeeId || 'ADMIN'}</td>
                  <td className="py-3 px-3"><Badge variant={u.status === 'ACTIVE' ? 'emerald' : u.status === 'SUSPENDED' || u.status === 'REJECTED' ? 'danger' : 'amber'}>{u.status}</Badge></td>
                  <td className="py-3 px-3 flex gap-1.5">
                    <Button size="sm" variant="secondary" aria-label={`Reset password for ${u.fullName}`} onClick={() => setPwTarget(u)}><KeyRound className="w-3.5 h-3.5" aria-hidden="true" /></Button>
                    <Button size="sm" variant="secondary" aria-label={`Toggle suspend for ${u.fullName}`} onClick={() => void toggleStatus(u)}>
                      {u.status === 'SUSPENDED' ? <CheckCircle className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" /> : <Ban className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />}
                    </Button>
                    <Button size="sm" variant="danger" aria-label={`Delete ${u.fullName}`} onClick={() => setDelTarget(u)}><Trash2 className="w-3.5 h-3.5" aria-hidden="true" /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Student Account">
        <form onSubmit={createStudent} className="space-y-3">
          <div><Label htmlFor="s-name">Full Name</Label><Input id="s-name" required value={stuForm.fullName} onChange={(e) => setStuForm({ ...stuForm, fullName: e.target.value })} /></div>
          <div><Label htmlFor="s-email">Student Email</Label><Input id="s-email" type="email" required value={stuForm.email} onChange={(e) => setStuForm({ ...stuForm, email: e.target.value })} /></div>
          <div><Label htmlFor="s-roll">University Roll Number</Label><Input id="s-roll" required value={stuForm.rollNumber} onChange={(e) => setStuForm({ ...stuForm, rollNumber: e.target.value })} /></div>
          <div><Label htmlFor="s-pw">Initial Password (min 8 chars)</Label><Input id="s-pw" type="password" required minLength={8} value={stuForm.password} onChange={(e) => setStuForm({ ...stuForm, password: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="s-course">Course</Label>
              <Select id="s-course" value={stuForm.courseId} onChange={(e) => setStuForm({ ...stuForm, courseId: e.target.value })}>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
              </Select>
            </div>
            <div><Label htmlFor="s-sem">Semester</Label><Input id="s-sem" type="number" min={1} max={12} value={stuForm.semester} onChange={(e) => setStuForm({ ...stuForm, semester: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create Student</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={Boolean(pwTarget)} onClose={() => setPwTarget(null)} title={`Reset Password: ${pwTarget?.fullName}`}>
        <div className="space-y-4">
          <div>
            <Label htmlFor="new-pw">New Password (min 8 chars)</Label>
            <Input id="new-pw" type="password" minLength={8} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPwTarget(null)}>Cancel</Button>
            <Button onClick={resetPassword}>Reset Password</Button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(delTarget)}
        onClose={() => setDelTarget(null)}
        title="Delete Account?"
        description={`Permanently delete ${delTarget?.fullName} (${delTarget?.email}) and revoke all sessions?`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (!delTarget) return;
          await apiFetch(`/admin/users/${delTarget.id}`, { method: 'DELETE' });
          pushToast({ title: 'User Deleted', variant: 'info' });
          void load();
        }}
      />
    </div>
  );
}
