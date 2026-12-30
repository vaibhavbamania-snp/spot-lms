'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ClipboardCheck, ShieldAlert, Clock, ArrowRight } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Card, Badge, Skeleton, EmptyState } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface QuizListItem {
  id: string;
  title: string;
  description: string;
  timeLimitMinutes: number;
  maxViolations: number;
  requireFullscreen: boolean;
  subject: { code: string; name: string };
  _count: { questions: number };
  results: Array<{
    score: number;
    totalPossible: number;
    violationCount: number;
    autoSubmitted: boolean;
    submittedAt: string | null;
  }>;
}

export default function StudentQuizzesPage() {
  const [quizzes, setQuizzes] = useState<QuizListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ quizzes: QuizListItem[] }>('/student/quizzes')
      .then((d) => setQuizzes(d.quizzes))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-ink-primary">Monitored Quizzes</h1>
        <p className="text-sm text-ink-secondary">Quizzes include rules for tab switching, leaving fullscreen, copying, and pasting.</p>
      </div>

      {quizzes.length === 0 ? (
        <EmptyState icon={<ClipboardCheck className="w-6 h-6" />} title="No quizzes available" description="Published assessments for your subjects will appear here." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {quizzes.map((q) => {
            const done = q.results.find((r) => r.submittedAt);
            return (
              <Card key={q.id} className="flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="neutral">{q.subject.code}</Badge>
                    <Badge variant="amber">
                      <ShieldAlert className="w-3 h-3" aria-hidden="true" /> Maximum {q.maxViolations} warnings
                    </Badge>
                    <Badge variant="cyan">
                      <Clock className="w-3 h-3" aria-hidden="true" /> {q.timeLimitMinutes} min
                    </Badge>
                  </div>
                  <h2 className="font-display text-lg font-bold text-ink-primary">{q.title}</h2>
                  <p className="text-sm text-ink-secondary">{q.description}</p>
                  <p className="text-xs text-ink-muted">{q._count.questions} questions {q.requireFullscreen ? '• Fullscreen required' : ''}</p>
                </div>

                {done ? (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-sm">
                    <span className="font-bold text-ink-primary">Score: {done.score} / {done.totalPossible}</span>
                    <Badge variant={done.violationCount > 0 ? 'danger' : 'emerald'}>
                      {done.violationCount} warning{done.violationCount === 1 ? '' : 's'}
                    </Badge>
                  </div>
                ) : (
                  <Link href={`/student/quizzes/${q.id}`}>
                    <Button className="w-full">
                      Start Monitored Quiz <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </Link>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
