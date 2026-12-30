'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { GraduationCap, UserCog, Shield, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useNotificationStore } from '@/store/notification.store';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type LoginTab = 'STUDENT' | 'TEACHER' | 'ADMIN';

export default function LoginPage() {
  const router = useRouter();
  const { user, initialized, hydrate, loginStudent, loginStaff } = useAuthStore();
  const pushToast = useNotificationStore((s) => s.pushToast);

  const [tab, setTab] = useState<LoginTab>('STUDENT');

  useEffect(() => {
    if (!initialized) void hydrate();
  }, [initialized, hydrate]);

  useEffect(() => {
    const requestedRole = new URLSearchParams(window.location.search).get('role');
    if (requestedRole === 'STUDENT' || requestedRole === 'TEACHER' || requestedRole === 'ADMIN') {
      setTab(requestedRole);
    }
  }, []);
  const [rollNumber, setRollNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'STUDENT') {
        await loginStudent({ rollNumber: rollNumber.trim(), email: email.trim(), password });
        pushToast({ title: 'Welcome back!', description: 'Signed in to Student Portal.', variant: 'success' });
        const next = new URLSearchParams(window.location.search).get('next');
        router.replace(next === '/student' || next?.startsWith('/student/') ? next : '/student');
      } else {
        await loginStaff({ email: email.trim(), password, role: tab });
        pushToast({
          title: 'Welcome back!',
          description: tab === 'ADMIN' ? 'Signed in to Admin Portal.' : 'Signed in to Teacher Center.',
          variant: 'success',
        });
        const defaultPath = tab === 'ADMIN' ? '/admin' : '/teacher';
        const next = new URLSearchParams(window.location.search).get('next');
        const allowedPrefix = tab === 'ADMIN' ? '/admin' : '/teacher';
        router.replace(next === allowedPrefix || next?.startsWith(`${allowedPrefix}/`) ? next : defaultPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main id="main-content" className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="spot-card w-full max-w-md p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <img src="/logo.svg" alt="SPOT LMS Logo" className="w-10 h-10" />
            <span className="font-display text-2xl font-extrabold text-ink-primary">SPOT LMS</span>
          </Link>
          <p className="text-sm text-ink-secondary">Sign in to the selected portal</p>
        </div>

        {user && user.role !== tab && (
          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs text-ink-secondary" role="status">
            You are currently signed in as <strong>{user.role.toLowerCase()}</strong>. Signing in here will switch the active account in this browser to the {tab.toLowerCase()} portal. Your previous server session is not deleted.
          </div>
        )}

        {user && user.role === tab && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-ink-secondary" role="status">
            You are already signed in as <strong>{user.fullName}</strong>. <Link href={user.role === 'ADMIN' ? '/admin' : user.role === 'TEACHER' ? '/teacher' : '/student'} className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">Continue to your dashboard</Link>.
          </div>
        )}

        {/* Role tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-elevated border border-surface-border" role="tablist" aria-label="Account role">
          {([
            { id: 'STUDENT', label: 'Student', icon: GraduationCap },
            { id: 'TEACHER', label: 'Teacher', icon: UserCog },
            { id: 'ADMIN', label: 'Admin', icon: Shield },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={cn(
                'flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all',
                tab === id
                  ? 'spot-gradient-bg text-white shadow'
                  : 'text-ink-secondary hover:text-ink-primary'
              )}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300 font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === 'STUDENT' && (
            <div>
              <Label htmlFor="login-roll">University Roll Number</Label>
              <Input
                id="login-roll"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="e.g. UNI-2025-001"
                required
                autoComplete="username"
              />
            </div>
          )}

          <div>
            <Label htmlFor="login-email">
              {tab === 'STUDENT' ? 'Student Email' : tab === 'TEACHER' ? 'Official Teacher Email' : 'Administrator Email'}
            </Label>
            <Input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={tab === 'STUDENT' ? 'aarav@student.spotlms.edu' : 'name@spotlms.edu'}
              required
              autoComplete="email"
            />
          </div>

          <div>
            <Label htmlFor="login-password">Password</Label>
            <div className="relative">
              <Input
                id="login-password"
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                autoComplete="current-password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink-primary"
              >
                {showPw ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <Button type="submit" disabled={submitting} className="w-full" size="lg">
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Sign in as {tab === 'STUDENT' ? 'Student' : tab === 'TEACHER' ? 'Teacher' : 'Administrator'}
          </Button>
        </form>

        <div className="pt-3 border-t border-surface-border text-center text-xs text-ink-secondary space-y-2">
          {tab === 'TEACHER' ? (
            <p>New faculty member?{' '}<Link href="/register/teacher" className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline">Apply for a teacher account</Link></p>
          ) : tab === 'STUDENT' ? (
            <p>Student accounts are issued or enrolled by the institution. Contact your administrator if you need an account.</p>
          ) : (
            <p>Administrator accounts cannot be created through public registration.</p>
          )}
        </div>
      </div>
    </main>
  );
}
