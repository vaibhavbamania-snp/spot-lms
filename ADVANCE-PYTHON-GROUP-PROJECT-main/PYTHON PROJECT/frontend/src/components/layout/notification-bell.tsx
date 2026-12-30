'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useNotificationStore } from '@/store/notification.store';
import { formatDateTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const pushToast = useNotificationStore((s) => s.pushToast);

  const load = async () => {
    try {
      const data = await apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications');
      setItems(data.notifications);
      setUnread(data.unreadCount);
    } catch {
      // ignore if unauthenticated
    }
  };

  useEffect(() => {
    void load();
    const socket = getSocket();
    const onNew = (n: NotificationItem) => {
      setItems((prev) => [n, ...prev].slice(0, 40));
      setUnread((c) => c + 1);
      pushToast({
        title: n.title,
        description: n.body,
        variant: n.type === 'WARNING' ? 'danger' : 'info',
      });
    };
    socket.on('notification:new', onNew);
    return () => {
      socket.off('notification:new', onNew);
    };
  }, [pushToast]);

  const markAllRead = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' }).catch(() => {});
    setItems((prev) => prev.map((i) => ({ ...i, isRead: true })));
    setUnread(0);
  };

  return (
    <div className="relative">
      <Button
        variant="secondary"
        size="icon"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications (${unread} unread)`}
        className="relative"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center px-1">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </Button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 sm:w-96 spot-card p-3 shadow-2xl z-50 max-h-[420px] flex flex-col"
          role="region"
          aria-label="Notifications"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-surface-border">
            <span className="font-display font-bold text-sm text-ink-primary">Notifications</span>
            <button
              type="button"
              onClick={markAllRead}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 hover:underline"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Mark all read
            </button>
          </div>
          <div className="overflow-y-auto space-y-2 flex-1">
            {items.length === 0 ? (
              <p className="text-xs text-ink-muted text-center py-6">No notifications yet.</p>
            ) : (
              items.map((n, idx) => (
                <div
                  key={n.id || idx}
                  className={`p-2.5 rounded-xl border text-xs ${
                    n.isRead
                      ? 'bg-transparent border-surface-border opacity-75'
                      : 'bg-emerald-500/10 border-emerald-500/25'
                  }`}
                >
                  <div className="font-semibold text-ink-primary">{n.title}</div>
                  <div className="text-ink-secondary mt-0.5">{n.body}</div>
                  <div className="flex items-center justify-between mt-1.5 text-[11px] text-ink-muted">
                    <span>{formatDateTime(n.createdAt)}</span>
                    {n.linkUrl && (
                      <Link
                        href={n.linkUrl}
                        onClick={() => setOpen(false)}
                        className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                      >
                        Open
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
