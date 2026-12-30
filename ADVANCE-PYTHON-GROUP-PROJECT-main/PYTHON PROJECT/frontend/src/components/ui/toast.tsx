'use client';

import { CheckCircle2, AlertTriangle, Info, ShieldAlert, X } from 'lucide-react';
import { useNotificationStore } from '@/store/notification.store';
import { cn } from '@/lib/utils';

export function ToastViewport() {
  const { toasts, dismissToast } = useNotificationStore();
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm"
      aria-live="polite"
      role="status"
    >
      {toasts.map((t) => {
        const Icon =
          t.variant === 'success'
            ? CheckCircle2
            : t.variant === 'warning'
              ? AlertTriangle
              : t.variant === 'danger'
                ? ShieldAlert
                : Info;
        const border =
          t.variant === 'success'
            ? 'border-l-emerald-500'
            : t.variant === 'warning'
              ? 'border-l-amber-500'
              : t.variant === 'danger'
                ? 'border-l-rose-500'
                : 'border-l-sky-500';
        return (
          <div
            key={t.id}
            className={cn(
              'spot-card p-3.5 border-l-4 shadow-xl flex items-start gap-3',
              border
            )}
          >
            <Icon className="w-5 h-5 shrink-0 mt-0.5 text-ink-primary" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-ink-primary">{t.title}</div>
              {t.description && (
                <div className="text-xs text-ink-secondary mt-0.5 break-words">{t.description}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-ink-muted hover:text-ink-primary p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
