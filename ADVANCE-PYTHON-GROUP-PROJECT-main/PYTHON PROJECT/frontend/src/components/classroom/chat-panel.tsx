'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Pin,
  Trash2,
  Reply,
  Search,
  Megaphone,
  Edit3,
  AlertTriangle,
  Lock,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuthStore } from '@/store/auth.store';
import { useNotificationStore } from '@/store/notification.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/card';
import { cn, formatDateTime } from '@/lib/utils';

export interface ChatMessageItem {
  id: string;
  content: string;
  isAnnouncement: boolean;
  isPinned: boolean;
  isFlagged: boolean;
  isEdited?: boolean;
  replyTo?: { id: string; filteredContent: string; sender: { fullName: string } } | null;
  sender: { id: string; fullName: string; role: string };
  createdAt: string;
}

const REACTIONS = ['👏', '💡', '❓', '🚀', '👍', '🎉'];

export function ChatPanel({
  classId,
  chatLocked,
  onReaction,
}: {
  classId: string;
  chatLocked: boolean;
  onReaction?: (emoji: string) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const pushToast = useNotificationStore((s) => s.pushToast);
  const isStaff = user?.role === 'TEACHER' || user?.role === 'ADMIN';

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [showPinned, setShowPinned] = useState(false);
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageItem | null>(null);
  const [editing, setEditing] = useState<ChatMessageItem | null>(null);
  const [warningText, setWarningText] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadHistory = async (q = '') => {
    try {
      const data = await apiFetch<{ messages: ChatMessageItem[] }>(
        `/chat/${classId}/messages${q ? `?q=${encodeURIComponent(q)}` : ''}`
      );
      setMessages(data.messages);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadHistory();
    const socket = getSocket();

    const onMsg = (m: ChatMessageItem) => {
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
    };
    const onDel = ({ messageId }: { messageId: string }) => {
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    };
    const onPin = ({ messageId, isPinned }: { messageId: string; isPinned: boolean }) => {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, isPinned } : m)));
    };
    const onWarn = ({ message }: { message: string }) => {
      setWarningText(message);
      pushToast({ title: 'Moderation Warning', description: message, variant: 'danger' });
    };

    socket.on('chat:message', onMsg);
    socket.on('chat:deleted', onDel);
    socket.on('chat:pinned', onPin);
    socket.on('moderation:warning', onWarn);

    return () => {
      socket.off('chat:message', onMsg);
      socket.off('chat:deleted', onDel);
      socket.off('chat:pinned', onPin);
      socket.off('moderation:warning', onWarn);
    };
  }, [classId, pushToast]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    if (editing) {
      try {
        const res = await apiFetch<{ message: ChatMessageItem }>(`/chat/messages/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ content: trimmed }),
        });
        setMessages((prev) => prev.map((m) => (m.id === editing.id ? { ...m, content: res.message.content, isEdited: true } : m)));
        setEditing(null);
        setText('');
      } catch (err) {
        pushToast({ title: 'Edit failed', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
      }
      return;
    }

    const socket = getSocket();
    socket.emit(
      'chat:send',
      {
        content: trimmed,
        replyToId: replyTo?.id,
        isAnnouncement: isStaff && isAnnouncement,
      },
      (ack?: { error?: string }) => {
        if (ack?.error) {
          pushToast({ title: 'Message Blocked', description: ack.error, variant: 'warning' });
        }
      }
    );
    setText('');
    setReplyTo(null);
    setIsAnnouncement(false);
  };

  const visibleMessages = showPinned ? messages.filter((m) => m.isPinned) : messages;

  return (
    <div className="spot-card flex flex-col h-[520px] max-h-[75vh] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-surface-border bg-surface-elevated flex items-center justify-between gap-2">
        <div className="font-display font-bold text-sm text-ink-primary">Classroom Chat</div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={showPinned ? 'primary' : 'ghost'}
            onClick={() => setShowPinned((p) => !p)}
            aria-label="Toggle pinned messages"
          >
            <Pin className="w-3.5 h-3.5" aria-hidden="true" />
            Pinned
          </Button>
          <Badge variant="emerald">Moderated</Badge>
        </div>
      </div>

      {/* Search */}
      <div className="px-3 py-2 border-b border-surface-border flex gap-2 items-center">
        <Search className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            void loadHistory(e.target.value);
          }}
          placeholder="Search messages..."
          aria-label="Search chat messages"
          className="w-full bg-transparent text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none"
        />
      </div>

      {chatLocked && !isStaff && (
        <div className="px-3 py-2 bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2 border-b border-rose-500/25">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          Chat is locked by the teacher (broadcast mode).
        </div>
      )}

      {warningText && (
        <div className="px-3 py-2 bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between gap-2 border-b border-amber-500/25">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {warningText}
          </span>
          <button type="button" onClick={() => setWarningText(null)} aria-label="Dismiss warning">
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {visibleMessages.length === 0 ? (
          <p className="text-xs text-ink-muted text-center py-8">
            {showPinned ? 'No pinned messages yet.' : 'Start the conversation respectfully.'}
          </p>
        ) : (
          visibleMessages.map((m) => {
            const own = m.sender.id === user?.id;
            const fromStaff = m.sender.role === 'TEACHER' || m.sender.role === 'ADMIN';
            return (
              <div
                key={m.id}
                className={cn(
                  'rounded-xl px-3 py-2 text-xs border max-w-[90%] group',
                  own ? 'ml-auto bg-emerald-500/15 border-emerald-500/35' : 'bg-surface-elevated border-surface-border',
                  m.isAnnouncement && 'border-sky-500/50 bg-sky-500/10',
                  m.isFlagged && 'border-rose-500/40 bg-rose-500/10'
                )}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={cn('font-bold', fromStaff ? 'text-emerald-700 dark:text-emerald-300' : 'text-ink-primary')}>
                      {m.sender.fullName}
                    </span>
                    {m.isAnnouncement && <Badge variant="cyan">Announcement</Badge>}
                    {m.isPinned && <Pin className="w-3 h-3 text-amber-500" aria-label="Pinned" />}
                    {m.isFlagged && <Badge variant="danger">Moderated</Badge>}
                  </div>
                  <span className="text-[10px] text-ink-muted font-mono">{formatDateTime(m.createdAt)}</span>
                </div>

                {m.replyTo && (
                  <div className="mb-1.5 pl-2 border-l-2 border-emerald-500/50 text-[11px] text-ink-muted truncate">
                    Replying to <strong>{m.replyTo.sender.fullName}</strong>: {m.replyTo.filteredContent}
                  </div>
                )}

                <p className="text-sm text-ink-primary break-words whitespace-pre-wrap">
                  {m.content}
                  {m.isEdited && <span className="ml-1 text-[10px] text-ink-muted">(edited)</span>}
                </p>

                <div className="flex items-center gap-2 mt-1.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => setReplyTo(m)}
                    className="text-[11px] text-ink-muted hover:text-ink-primary flex items-center gap-1"
                  >
                    <Reply className="w-3 h-3" aria-hidden="true" /> Reply
                  </button>
                  {own && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(m);
                        setText(m.content);
                      }}
                      className="text-[11px] text-ink-muted hover:text-ink-primary flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" aria-hidden="true" /> Edit
                    </button>
                  )}
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => getSocket().emit('chat:pin', { messageId: m.id })}
                      className="text-[11px] text-ink-muted hover:text-ink-primary flex items-center gap-1"
                    >
                      <Pin className="w-3 h-3" aria-hidden="true" /> {m.isPinned ? 'Unpin' : 'Pin'}
                    </button>
                  )}
                  {(own || isStaff) && (
                    <button
                      type="button"
                      onClick={() => getSocket().emit('chat:delete', { messageId: m.id })}
                      className="text-[11px] text-rose-500 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" /> Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Reactions bar */}
      <div className="px-3 py-1.5 border-t border-surface-border bg-surface-elevated/60 flex items-center gap-1.5 overflow-x-auto">
        {REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              getSocket().emit('class:reaction', { emoji });
              onReaction?.(emoji);
            }}
            className="text-base px-2 py-1 rounded-lg hover:bg-surface-hover transition-transform hover:scale-110"
            aria-label={`Send reaction ${emoji}`}
          >
            {emoji}
          </button>
        ))}
      </div>

      {/* Reply / Edit indicator */}
      {(replyTo || editing) && (
        <div className="px-3 py-1.5 bg-emerald-500/10 border-t border-emerald-500/25 flex items-center justify-between text-xs text-ink-secondary">
          <span className="truncate">
            {editing ? `Editing message` : `Replying to ${replyTo?.sender.fullName}: ${replyTo?.content}`}
          </span>
          <button
            type="button"
            onClick={() => {
              setReplyTo(null);
              setEditing(null);
              setText('');
            }}
            aria-label="Cancel reply or edit"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Composer */}
      <div className="p-3 border-t border-surface-border flex items-center gap-2">
        {isStaff && (
          <Button
            variant={isAnnouncement ? 'primary' : 'ghost'}
            size="icon"
            onClick={() => setIsAnnouncement((a) => !a)}
            aria-label="Toggle announcement mode"
            title="Send as Announcement"
          >
            <Megaphone className="w-4 h-4" aria-hidden="true" />
          </Button>
        )}
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          disabled={chatLocked && !isStaff}
          placeholder={isAnnouncement ? 'Post classroom announcement...' : 'Message classroom (use @name to mention)...'}
          aria-label="Chat message input"
        />
        <Button onClick={handleSend} disabled={chatLocked && !isStaff} aria-label="Send message">
          <Send className="w-4 h-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
