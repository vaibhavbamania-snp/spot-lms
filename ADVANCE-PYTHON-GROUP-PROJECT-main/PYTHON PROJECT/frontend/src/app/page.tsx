'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { GraduationCap, UserCog, ShieldCheck, Video, ClipboardCheck, MessageSquareText, ArrowRight, LogIn } from 'lucide-react';
import { useAuthStore, UserRole } from '@/store/auth.store';
import { Button } from '@/components/ui/button';

const portals: Array<{
  role: UserRole;
  title: string;
  description: string;
  icon: typeof GraduationCap;
  href: string;
  accent: string;
}> = [
  {
    role: 'STUDENT',
    title: 'Student Portal',
    description: 'Attend classes, access learning materials, complete quizzes and assignments, and check attendance.',
    icon: GraduationCap,
    href: '/login?role=STUDENT',
    accent: 'text-sky-500',
  },
  {
    role: 'TEACHER',
    title: 'Teacher Portal',
    description: 'Host classes, share lessons, create quizzes, review submissions and monitor class activity.',
    icon: UserCog,
    href: '/login?role=TEACHER',
    accent: 'text-emerald-500',
  },
  {
    role: 'ADMIN',
    title: 'Admin Portal',
    description: 'Manage accounts, approve teacher registrations, organise courses and review system activity.',
    icon: ShieldCheck,
    href: '/login?role=ADMIN',
    accent: 'text-violet-500',
  },
];

const dashboardForRole: Record<UserRole, string> = {
  STUDENT: '/student',
  TEACHER: '/teacher',
  ADMIN: '/admin',
};

export default function HomePage() {
  const { user, initialized, hydrate } = useAuthStore();

  useEffect(() => {
    if (!initialized) void hydrate();
  }, [initialized, hydrate]);

  return (
    <main id="main-content" className="min-h-screen flex flex-col">
      <header className="border-b border-surface-border px-6 py-4 flex items-center justify-between max-w-7xl mx-auto w-full">
        <Link href="/" className="flex items-center gap-3">
          <img src="/logo.svg" alt="SPOT LMS Logo" className="w-10 h-10" />
          <div>
            <span className="font-display text-xl font-extrabold text-ink-primary tracking-tight">SPOT LMS</span>
            <p className="text-[11px] uppercase tracking-wider text-ink-muted font-semibold">Online Classroom Platform</p>
          </div>
        </Link>
        {user ? (
          <Link href={dashboardForRole[user.role]}>
            <Button size="sm">Continue to {user.role === 'ADMIN' ? 'Admin' : user.role === 'TEACHER' ? 'Teacher' : 'Student'} Portal <ArrowRight className="w-4 h-4" /></Button>
          </Link>
        ) : (
          <Link href="/login?role=STUDENT"><Button size="sm"><LogIn className="w-4 h-4" /> Sign in</Button></Link>
        )}
      </header>

      <section className="flex-1 w-full max-w-6xl mx-auto px-6 py-14 sm:py-20">
        <div className="text-center max-w-3xl mx-auto">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-4 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-6">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" /> A shared space for learning and teaching
          </span>
          <h1 className="font-display text-4xl sm:text-6xl font-extrabold text-ink-primary tracking-tight leading-tight">
            Welcome to SPOT LMS
          </h1>
          <p className="mt-5 text-base sm:text-lg text-ink-secondary max-w-2xl mx-auto">
            Choose your portal to continue. Each portal has its own sign-in and access permissions.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5">
          {portals.map(({ role, title, description, icon: Icon, href, accent }) => {
            const isCurrentPortal = user?.role === role;
            return (
              <article key={role} className="spot-card p-6 flex flex-col gap-5">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-surface-elevated border border-surface-border flex items-center justify-center">
                    <Icon className={`w-6 h-6 ${accent}`} aria-hidden="true" />
                  </div>
                  {isCurrentPortal && (
                    <span className="text-[11px] font-bold rounded-full px-3 py-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">Signed in</span>
                  )}
                </div>
                <div className="space-y-2 flex-1">
                  <h2 className="font-display text-xl font-bold text-ink-primary">{title}</h2>
                  <p className="text-sm leading-6 text-ink-secondary">{description}</p>
                </div>
                <Link href={isCurrentPortal ? dashboardForRole[role] : href}>
                  <Button className="w-full" variant={isCurrentPortal ? 'primary' : 'secondary'}>
                    {isCurrentPortal ? 'Open dashboard' : `Sign in as ${role === 'ADMIN' ? 'Admin' : role === 'TEACHER' ? 'Teacher' : 'Student'}`}
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </Link>
                {role === 'TEACHER' && (
                  <p className="text-xs text-ink-muted text-center">
                    New faculty? <Link href="/register/teacher" className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">Apply for a teacher account</Link>
                  </p>
                )}
                {role === 'ADMIN' && <p className="text-xs text-ink-muted text-center">Administrator accounts are created securely by the system.</p>}
              </article>
            );
          })}
        </div>

        <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div className="spot-card p-5 space-y-2">
            <Video className="w-6 h-6 text-emerald-500" aria-hidden="true" />
            <h3 className="font-display font-bold text-ink-primary">Online Classrooms</h3>
            <p className="text-sm text-ink-secondary">Live lessons, shared learning resources and classroom discussions.</p>
          </div>
          <div className="spot-card p-5 space-y-2">
            <ClipboardCheck className="w-6 h-6 text-sky-500" aria-hidden="true" />
            <h3 className="font-display font-bold text-ink-primary">Quizzes & Assignments</h3>
            <p className="text-sm text-ink-secondary">Complete assessments and keep track of submissions and results.</p>
          </div>
          <div className="spot-card p-5 space-y-2">
            <MessageSquareText className="w-6 h-6 text-amber-500" aria-hidden="true" />
            <h3 className="font-display font-bold text-ink-primary">Class Communication</h3>
            <p className="text-sm text-ink-secondary">Participate in discussions with classroom message moderation.</p>
          </div>
        </div>
      </section>
      <footer className="border-t border-surface-border py-5 px-6 text-center text-xs text-ink-muted">
        SPOT LMS · Online Classroom Platform
      </footer>
    </main>
  );
}
