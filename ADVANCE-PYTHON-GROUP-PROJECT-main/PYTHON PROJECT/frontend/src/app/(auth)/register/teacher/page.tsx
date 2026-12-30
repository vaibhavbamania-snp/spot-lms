'use client';

import { useState } from 'react';
import Link from 'next/link';
import { UploadCloud, CheckCircle2, ArrowLeft, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';

export default function TeacherRegisterPage() {
  const [form, setForm] = useState({
    fullName: '',
    officialEmail: '',
    employeeId: '',
    department: '',
    phoneNumber: '',
    password: '',
  });
  const [files, setFiles] = useState<{
    governmentId: File | null;
    facultyId: File | null;
    appointmentLetter: File | null;
  }>({ governmentId: null, facultyId: null, appointmentLetter: null });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!files.governmentId || !files.facultyId || !files.appointmentLetter) {
      setError('Please upload all three required supporting documents (Government ID, Faculty ID, Appointment Letter).');
      return;
    }

    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));
    fd.append('governmentId', files.governmentId);
    fd.append('facultyId', files.facultyId);
    fd.append('appointmentLetter', files.appointmentLetter);

    setSubmitting(true);
    try {
      await apiFetch('/auth/register/teacher', { method: 'POST', body: fd });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <main id="main-content" className="min-h-screen flex items-center justify-center p-4">
        <div className="spot-card max-w-md w-full p-8 text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-bold text-ink-primary">Pending Approval</h1>
          <p className="text-sm text-ink-secondary">
            Thank you, <strong>{form.fullName}</strong>. Your supporting documents have been securely stored and sent to
            the administrator. You will be able to sign in once your account is approved.
          </p>
          <Link href="/login">
            <Button className="w-full">Return to Sign In</Button>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main id="main-content" className="min-h-screen py-10 px-4 flex items-center justify-center">
      <div className="spot-card w-full max-w-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-ink-primary">Teacher Registration</h1>
            <p className="text-sm text-ink-secondary mt-1">
              Submit your faculty credentials and supporting documents for administrator review.
            </p>
          </div>
          <Link href="/login" className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Back to login
          </Link>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300 font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="t-name">Full Name</Label>
              <Input id="t-name" required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Prof. Priya Nair" />
            </div>
            <div>
              <Label htmlFor="t-email">Official Email</Label>
              <Input id="t-email" type="email" required value={form.officialEmail} onChange={(e) => setForm({ ...form, officialEmail: e.target.value })} placeholder="priya.nair@university.edu" />
            </div>
            <div>
              <Label htmlFor="t-emp">Employee ID</Label>
              <Input id="t-emp" required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} placeholder="EMP-2045" />
            </div>
            <div>
              <Label htmlFor="t-dept">Department</Label>
              <Input id="t-dept" required value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} placeholder="Computer Science" />
            </div>
            <div>
              <Label htmlFor="t-phone">Phone Number</Label>
              <Input id="t-phone" required value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} placeholder="+91-9876543210" />
            </div>
            <div>
              <Label htmlFor="t-pw">Account Password</Label>
              <Input id="t-pw" type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Min 8 chars, A-Z, a-z, 0-9" />
            </div>
          </div>

          <div className="pt-2 space-y-3">
            <h2 className="font-display font-bold text-sm text-ink-primary flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-emerald-500" aria-hidden="true" />
              Supporting Documents (PDF, JPG, PNG, WEBP — max 10 MB each)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {([
                { key: 'governmentId', label: 'Government ID' },
                { key: 'facultyId', label: 'Faculty ID Card' },
                { key: 'appointmentLetter', label: 'Appointment Letter' },
              ] as const).map(({ key, label }) => (
                <div key={key} className="p-3 rounded-xl border border-dashed border-surface-border bg-surface-elevated/60">
                  <Label htmlFor={`doc-${key}`}>{label} *</Label>
                  <input
                    id={`doc-${key}`}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    required
                    onChange={(e) => setFiles((prev) => ({ ...prev, [key]: e.target.files?.[0] ?? null }))}
                    className="block w-full text-xs text-ink-secondary file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-emerald-600 file:text-white file:text-xs file:font-semibold hover:file:bg-emerald-700"
                  />
                  {files[key] && (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 truncate">
                      {files[key]!.name}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <Button type="submit" disabled={submitting} className="w-full" size="lg">
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Submit Teacher Application
          </Button>
        </form>
      </div>
    </main>
  );
}
