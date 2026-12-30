'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  GraduationCap,
  UserCog,
  Shield,
  FileText,
  ClipboardCheck,
  CalendarCheck,
  Users,
  BookOpen,
  ShieldCheck,
  UserCheck,
  ScrollText,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
} from 'lucide-react';
import { useAuthStore, UserRole } from '@/store/auth.store';
import { useThemeStore } from '@/store/theme.store';
import { NotificationBell } from '@/components/layout/notification-bell';
import { TransparencyModal } from '@/components/layout/transparency-modal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_BY_ROLE: Record<UserRole, NavItem[]> = {
  STUDENT: [
    { href: '/student', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/student/assignments', label: 'Assignments', icon: FileText },
    { href: '/student/quizzes', label: 'Quizzes', icon: ClipboardCheck },
    { href: '/student/attendance', label: 'Attendance', icon: CalendarCheck },
  ],
  TEACHER: [
    { href: '/teacher', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/teacher/assignments', label: 'Assignments', icon: FileText },
    { href: '/teacher/quizzes', label: 'Quizzes & Logs', icon: ClipboardCheck },
    { href: '/teacher/attendance', label: 'Attendance', icon: CalendarCheck },
  ],
  ADMIN: [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/teachers', label: 'Teacher Approval', icon: UserCheck },
    { href: '/admin/users', label: 'User Management', icon: Users },
    { href: '/admin/courses', label: 'Courses & Subjects', icon: BookOpen },
    { href: '/admin/quizzes', label: 'Quizzes', icon: ClipboardCheck },
    { href: '/admin/audit', label: 'Audit & Reports', icon: ScrollText },
  ],
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, initialized, hydrate, logout } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [charterOpen, setCharterOpen] = useState(false);

  useEffect(() => {
    if (!initialized) void hydrate();
  }, [initialized, hydrate]);

  // Strict client-side RBAC route protection (server also enforces JWT + role!)
  useEffect(() => {
    if (!initialized) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (pathname.startsWith('/admin') && user.role !== 'ADMIN') {
      router.replace(`/login?role=ADMIN&next=${encodeURIComponent(pathname)}`);
    } else if (pathname.startsWith('/teacher') && user.role !== 'TEACHER') {
      router.replace(`/login?role=TEACHER&next=${encodeURIComponent(pathname)}`);
    } else if (pathname.startsWith('/student') && user.role !== 'STUDENT') {
      router.replace(`/login?role=STUDENT&next=${encodeURIComponent(pathname)}`);
    }
  }, [initialized, user, pathname, router]);

  const requiredRole = pathname.startsWith('/admin')
    ? 'ADMIN'
    : pathname.startsWith('/teacher')
      ? 'TEACHER'
      : pathname.startsWith('/student')
        ? 'STUDENT'
        : null;

  if (!initialized || !user || (requiredRole !== null && user.role !== requiredRole)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="spot-card px-8 py-6 text-sm text-ink-secondary animate-pulse">
          Verifying portal access...
        </div>
      </div>
    );
  }

  const navItems = NAV_BY_ROLE[user.role];

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside
        className={cn(
          'fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-surface-main border-r border-surface-border flex flex-col transition-transform',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
        aria-label="Primary navigation"
      >
        <div className="h-16 px-5 border-b border-surface-border flex items-center justify-between">
          <Link href={`/${user.role.toLowerCase()}`} className="flex items-center gap-2.5">
            <img src="/logo.svg" alt="SPOT LMS" className="w-8 h-8" />
            <span className="font-display font-extrabold text-lg text-ink-primary">SPOT LMS</span>
          </Link>
          <button
            type="button"
            className="lg:hidden text-ink-muted hover:text-ink-primary"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || (href !== `/${user.role.toLowerCase()}` && pathname.startsWith(href));
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setSidebarOpen(false)}
                className={cn(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all',
                  active
                    ? 'spot-gradient-bg text-white shadow'
                    : 'text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary'
                )}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-surface-border space-y-2">
          <button
            type="button"
            onClick={() => setCharterOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 hover:bg-emerald-500/20 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            Privacy Charter
          </button>
          <div className="px-3 py-2 rounded-xl bg-surface-elevated border border-surface-border">
            <div className="text-xs font-bold text-ink-primary truncate">{user.fullName}</div>
            <div className="text-[11px] text-ink-muted truncate">{user.email}</div>
            <Badge variant="emerald" className="mt-1.5">{user.role}</Badge>
          </div>
          <Button
            variant="ghost"
            className="w-full justify-start text-rose-500 hover:text-rose-600"
            onClick={async () => {
              await logout();
              router.replace('/login');
            }}
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 px-4 sm:px-6 bg-surface-main/90 backdrop-blur border-b border-surface-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="secondary"
              size="icon"
              className="lg:hidden shrink-0"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </Button>
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-1 rounded-xl border border-surface-border bg-surface-elevated p-1" aria-label="Switch portal">
                {[
                  { role: 'STUDENT' as const, label: 'Student', icon: GraduationCap, path: '/student' },
                  { role: 'TEACHER' as const, label: 'Teacher', icon: UserCog, path: '/teacher' },
                  { role: 'ADMIN' as const, label: 'Admin', icon: Shield, path: '/admin' },
                ].map(({ role, label, icon: Icon, path }) => (
                  <Link
                    key={role}
                    href={user.role === role ? path : `/login?role=${role}&next=${encodeURIComponent(path)}`}
                    aria-current={user.role === role ? 'page' : undefined}
                    title={user.role === role ? `Current portal: ${label}` : `Sign in to ${label} portal`}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors',
                      user.role === role
                        ? 'spot-gradient-bg text-white shadow'
                        : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-hover'
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{label}</span>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <NotificationBell />
            <Button
              variant="secondary"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </Button>
          </div>
        </header>

        <main id="main-content" className="flex-1 p-4 sm:p-6 max-w-[1520px] w-full mx-auto">
          {children}
        </main>
      </div>

      <TransparencyModal open={charterOpen} onClose={() => setCharterOpen(false)} />
    </div>
  );
}
