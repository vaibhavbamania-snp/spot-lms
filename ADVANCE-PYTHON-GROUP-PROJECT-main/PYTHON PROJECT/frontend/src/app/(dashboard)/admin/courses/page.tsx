'use client';

import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { Card, CardHeader, CardTitle, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';

interface CourseItem {
  id: string;
  code: string;
  name: string;
  department: string;
  _count: { enrollments: number };
  subjects: Array<{
    id: string;
    code: string;
    name: string;
    teacher?: { id: string; user: { fullName: string } } | null;
  }>;
}

export default function AdminCoursesPage() {
  const pushToast = useNotificationStore((s) => s.pushToast);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [teachers, setTeachers] = useState<Array<{ id: string; user: { fullName: string } }>>([]);
  const [loading, setLoading] = useState(true);
  const [courseOpen, setCourseOpen] = useState(false);
  const [subOpen, setSubOpen] = useState(false);
  const [cForm, setCForm] = useState({ code: '', name: '', department: '' });
  const [sForm, setSForm] = useState({ code: '', name: '', courseId: '', teacherId: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [cRes, tRes] = await Promise.all([
        apiFetch<{ courses: CourseItem[] }>('/admin/courses'),
        apiFetch<{ teachers: Array<{ id: string; user: { fullName: string } }> }>('/admin/teachers?status=ACTIVE'),
      ]);
      setCourses(cRes.courses);
      setTeachers(tRes.teachers);
      if (cRes.courses[0] && !sForm.courseId) setSForm((f) => ({ ...f, courseId: cRes.courses[0].id }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const createCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/admin/courses', { method: 'POST', body: JSON.stringify(cForm) });
    pushToast({ title: 'Course Created', variant: 'success' });
    setCourseOpen(false);
    setCForm({ code: '', name: '', department: '' });
    void load();
  };

  const createSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/admin/subjects', { method: 'POST', body: JSON.stringify(sForm) });
    pushToast({ title: 'Subject Created', variant: 'success' });
    setSubOpen(false);
    void load();
  };

  const assignTeacher = async (subjectId: string, teacherId: string) => {
    await apiFetch(`/admin/subjects/${subjectId}/assign-teacher`, {
      method: 'PATCH',
      body: JSON.stringify({ teacherId: teacherId || null }),
    });
    pushToast({ title: 'Teacher Assignment Updated', variant: 'success' });
    void load();
  };

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Courses, Subjects & Faculty Assignment</h1>
          <p className="text-sm text-ink-secondary">Organize academic programs and assign approved teachers.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setSubOpen(true)}><Plus className="w-4 h-4" aria-hidden="true" /> New Subject</Button>
          <Button onClick={() => setCourseOpen(true)}><Plus className="w-4 h-4" aria-hidden="true" /> New Course</Button>
        </div>
      </div>

      <div className="space-y-4">
        {courses.map((c) => (
          <Card key={c.id} className="space-y-3">
            <CardHeader className="mb-0">
              <div>
                <CardTitle>{c.name} <Badge variant="emerald">{c.code}</Badge></CardTitle>
                <p className="text-xs text-ink-muted mt-1">{c.department} • {c._count.enrollments} enrolled students</p>
              </div>
            </CardHeader>
            <div className="space-y-2">
              {c.subjects.map((s) => (
                <div key={s.id} className="p-3 rounded-xl border border-surface-border bg-surface-elevated flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400 font-bold">{s.code}</span>
                    <div className="text-sm font-semibold text-ink-primary">{s.name}</div>
                  </div>
                  <div className="w-56">
                    <Select
                      aria-label={`Assign teacher to ${s.name}`}
                      value={s.teacher?.id || ''}
                      onChange={(e) => void assignTeacher(s.id, e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>{t.user.fullName}</option>
                      ))}
                    </Select>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={courseOpen} onClose={() => setCourseOpen(false)} title="Create Course">
        <form onSubmit={createCourse} className="space-y-3">
          <div><Label htmlFor="c-code">Course Code</Label><Input id="c-code" required value={cForm.code} onChange={(e) => setCForm({ ...cForm, code: e.target.value })} placeholder="MSC-SEC-2026" /></div>
          <div><Label htmlFor="c-name">Course Name</Label><Input id="c-name" required value={cForm.name} onChange={(e) => setCForm({ ...cForm, name: e.target.value })} /></div>
          <div><Label htmlFor="c-dept">Department</Label><Input id="c-dept" required value={cForm.department} onChange={(e) => setCForm({ ...cForm, department: e.target.value })} /></div>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setCourseOpen(false)}>Cancel</Button><Button type="submit">Create</Button></div>
        </form>
      </Dialog>

      <Dialog open={subOpen} onClose={() => setSubOpen(false)} title="Create Subject">
        <form onSubmit={createSubject} className="space-y-3">
          <div>
            <Label htmlFor="sub-course">Course</Label>
            <Select id="sub-course" required value={sForm.courseId} onChange={(e) => setSForm({ ...sForm, courseId: e.target.value })}>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
            </Select>
          </div>
          <div><Label htmlFor="sub-code">Subject Code</Label><Input id="sub-code" required value={sForm.code} onChange={(e) => setSForm({ ...sForm, code: e.target.value })} /></div>
          <div><Label htmlFor="sub-name">Subject Name</Label><Input id="sub-name" required value={sForm.name} onChange={(e) => setSForm({ ...sForm, name: e.target.value })} /></div>
          <div>
            <Label htmlFor="sub-t">Assign Teacher</Label>
            <Select id="sub-t" value={sForm.teacherId} onChange={(e) => setSForm({ ...sForm, teacherId: e.target.value })}>
              <option value="">Unassigned</option>
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.user.fullName}</option>)}
            </Select>
          </div>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setSubOpen(false)}>Cancel</Button><Button type="submit">Create</Button></div>
        </form>
      </Dialog>
    </div>
  );
}
