'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ShieldAlert, Clock, Maximize2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useNotificationStore } from '@/store/notification.store';
import { Card, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { formatDuration } from '@/lib/utils';

interface QuizDetail {
  id: string;
  title: string;
  description: string;
  timeLimitMinutes: number;
  maxViolations: number;
  requireFullscreen: boolean;
  preventCopyPaste: boolean;
  questions: Array<{ id: string; prompt: string; options: string[]; points: number }>;
}

interface QuizResult {
  score: number;
  totalPossible: number;
  violationCount: number;
  autoSubmitted: boolean;
}

export default function ProctoredQuizRunnerPage() {
  const params = useParams<{ quizId: string }>();
  const router = useRouter();
  const pushToast = useNotificationStore((s) => s.pushToast);

  const [quiz, setQuiz] = useState<QuizDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [started, setStarted] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [violations, setViolations] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [warningModal, setWarningModal] = useState<string | null>(null);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const awayStartRef = useRef<number | null>(null);
  const submittedRef = useRef(false);
  const lastLogRef = useRef<Record<string, number>>({});
  const baseSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    apiFetch<{
      alreadySubmitted: boolean;
      result?: QuizResult;
      violationCount?: number;
      quiz: QuizDetail;
    }>(`/student/quizzes/${params.quizId}`)
      .then((d) => {
        setQuiz(d.quiz);
        if (d.alreadySubmitted && d.result) {
          setResult(d.result);
          submittedRef.current = true;
        } else {
          setViolations(d.violationCount ?? 0);
          setRemaining((d.quiz.timeLimitMinutes ?? 10) * 60);
        }
      })
      .catch((err) => {
        pushToast({ title: 'Quiz unavailable', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
      })
      .finally(() => setLoading(false));
  }, [params.quizId, pushToast]);

  const submitQuiz = useCallback(
    async (autoSubmitted = false) => {
      if (!quiz || submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        const res = await apiFetch<{ result: QuizResult }>(`/student/quizzes/${quiz.id}/submit`, {
          method: 'POST',
          body: JSON.stringify({ answers, autoSubmitted }),
        });
        setResult(res.result);
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => {});
        }
        pushToast({
          title: autoSubmitted ? 'Quiz Auto-Submitted' : 'Quiz Submitted',
          description: `Score: ${res.result.score} / ${res.result.totalPossible}`,
          variant: autoSubmitted ? 'danger' : 'success',
        });
      } catch (err) {
        submittedRef.current = false;
        pushToast({ title: 'Submission error', description: err instanceof Error ? err.message : 'Error', variant: 'danger' });
      } finally {
        setSubmitting(false);
      }
    },
    [quiz, answers, pushToast]
  );

  const reportViolation = useCallback(
    async (violationType: string, details: string, durationSeconds = 0) => {
      if (!quiz || submittedRef.current || !started) return;
      const now = Date.now();
      // Throttle identical events to once every 2.5 seconds
      if (lastLogRef.current[violationType] && now - lastLogRef.current[violationType] < 2500) return;
      lastLogRef.current[violationType] = now;

      try {
        const res = await apiFetch<{ violationCount: number; maxViolations: number; shouldAutoSubmit: boolean }>(
          `/student/quizzes/${quiz.id}/violation`,
          {
            method: 'POST',
            body: JSON.stringify({ violationType, details, durationSeconds }),
          }
        );
        setViolations(res.violationCount);
        setWarningModal(`${details} (Warning ${res.violationCount}/${res.maxViolations})`);
        if (res.shouldAutoSubmit) {
          await submitQuiz(true);
        }
      } catch {
        // fail gracefully
      }
    },
    [quiz, started, submitQuiz]
  );

  // Countdown timer
  useEffect(() => {
    if (!started || result || !quiz) return;
    const t = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          void submitQuiz(true);
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [started, result, quiz, submitQuiz]);

  // Quiz monitoring listeners
  useEffect(() => {
    if (!started || result || !quiz) return;
    baseSizeRef.current = { w: window.innerWidth, h: window.innerHeight };

    const onVisibility = () => {
      if (document.hidden) {
        awayStartRef.current = Date.now();
        void reportViolation('TAB_SWITCH', 'Student switched away from quiz tab or minimized browser.');
      } else if (awayStartRef.current) {
        awayStartRef.current = null;
      }
    };

    const onBlur = () => {
      void reportViolation('WINDOW_BLUR', 'Browser window lost focus (clicked external app or split screen).');
    };

    const onFullscreenChange = () => {
      if (quiz.requireFullscreen && !document.fullscreenElement) {
        void reportViolation('FULLSCREEN_EXIT', 'Exited required fullscreen mode during monitored quiz.');
      }
    };

    const onResize = () => {
      const dw = Math.abs(window.innerWidth - baseSizeRef.current.w);
      const dh = Math.abs(window.innerHeight - baseSizeRef.current.h);
      if (dw > 160 || dh > 160) {
        // DevTools docking heuristic
        const devtoolsLikely =
          window.outerWidth - window.innerWidth > 180 || window.outerHeight - window.innerHeight > 220;
        if (devtoolsLikely) {
          void reportViolation('DEVTOOLS_OPEN', 'Possible browser Developer Tools opened during assessment.');
        } else {
          void reportViolation('WINDOW_RESIZE', 'Significant browser window resize detected.');
        }
        baseSizeRef.current = { w: window.innerWidth, h: window.innerHeight };
      }
    };

    const onCopy = (e: ClipboardEvent) => {
      if (quiz.preventCopyPaste) {
        e.preventDefault();
        void reportViolation('COPY_ATTEMPT', 'Attempted to copy quiz content.');
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (quiz.preventCopyPaste) {
        e.preventDefault();
        void reportViolation('PASTE_ATTEMPT', 'Attempted to paste content during quiz.');
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (quiz.preventCopyPaste) {
        e.preventDefault();
        void reportViolation('RIGHT_CLICK', 'Right-click context menu blocked during quiz.');
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase())) ||
        (e.metaKey && e.altKey && ['I', 'J', 'C'].includes(e.key.toUpperCase()))
      ) {
        e.preventDefault();
        void reportViolation('DEVTOOLS_OPEN', 'Attempted Developer Tools keyboard shortcut.');
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('resize', onResize);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [started, result, quiz, reportViolation]);

  const beginQuiz = async () => {
    if (quiz?.requireFullscreen && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen().catch(() => {});
    }
    setStarted(true);
  };

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (!quiz) return <Card>Quiz not found.</Card>;

  if (result) {
    return (
      <Card className="max-w-lg mx-auto text-center space-y-4 py-10">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
          <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
        </div>
        <h1 className="font-display text-2xl font-bold text-ink-primary">
          {result.autoSubmitted ? 'Quiz Auto-Submitted' : 'Quiz Completed'}
        </h1>
        <p className="font-display text-4xl font-extrabold text-emerald-600 dark:text-emerald-400">
          {result.score} / {result.totalPossible}
        </p>
        <p className="text-sm text-ink-secondary">
          Quiz warnings: <strong>{result.violationCount}</strong>
        </p>
        <Button onClick={() => router.push('/student/quizzes')}>Back to Quizzes</Button>
      </Card>
    );
  }

  if (!started) {
    return (
      <Card className="max-w-xl mx-auto space-y-5 p-8">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-ink-primary">{quiz.title}</h1>
            <p className="text-xs text-ink-muted">Monitored Quiz • {quiz.questions.length} questions</p>
          </div>
        </div>
        <p className="text-sm text-ink-secondary">{quiz.description}</p>
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-ink-primary space-y-1.5">
          <div className="font-bold">Quiz Rules:</div>
          <ul className="list-disc pl-5 space-y-1">
            <li>Fullscreen mode, tab-switch, window blur, and minimize detection</li>
            <li>Copy, paste, right-click, text selection, and developer tools shortcuts</li>
            <li>Quiz warnings are recorded with timestamps and shown to your teacher</li>
            <li>Submits automatically after <strong>{quiz.maxViolations}</strong> warnings</li>
          </ul>
        </div>
        <Button onClick={beginQuiz} size="lg" className="w-full">
          <Maximize2 className="w-4 h-4" aria-hidden="true" />
          Enter Fullscreen & Begin Quiz
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-5 max-w-4xl mx-auto no-select-proctored">
      {/* Quiz status bar */}
      <div className="spot-card p-4 sticky top-20 z-10 flex flex-wrap items-center justify-between gap-3 border-emerald-500/35">
        <h1 className="font-display font-bold text-ink-primary">{quiz.title}</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant={remaining < 60 ? 'danger' : 'cyan'}>
            <Clock className="w-3.5 h-3.5" aria-hidden="true" /> {formatDuration(remaining)}
          </Badge>
          <Badge variant={violations > 0 ? 'danger' : 'emerald'}>
            Warnings: {violations} / {quiz.maxViolations}
          </Badge>
        </div>
      </div>

      {/* Questions */}
      {quiz.questions.map((q, idx) => (
        <Card key={q.id}>
          <fieldset className="space-y-3">
            <legend className="font-semibold text-base text-ink-primary flex items-baseline gap-2">
              <Badge variant="emerald">Q{idx + 1}</Badge>
              <span>{q.prompt}</span>
              <span className="text-xs text-ink-muted font-normal">({q.points} pts)</span>
            </legend>
            <div className="space-y-2 pt-2">
              {q.options.map((opt, optIdx) => {
                const selected = answers[q.id] === optIdx;
                return (
                  <label
                    key={optIdx}
                    className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors text-sm ${
                      selected
                        ? 'border-emerald-500 bg-emerald-500/15 font-semibold text-ink-primary'
                        : 'border-surface-border bg-surface-elevated/60 hover:bg-surface-hover text-ink-primary'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`q-${q.id}`}
                      checked={selected}
                      onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                      className="accent-emerald-600 w-4 h-4"
                    />
                    <span>{opt}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </Card>
      ))}

      <div className="flex justify-end pb-6">
        <Button size="lg" disabled={submitting} onClick={() => void submitQuiz(false)}>
          Submit Quiz
        </Button>
      </div>

      <Dialog open={Boolean(warningModal)} onClose={() => setWarningModal(null)} title="Quiz Warning" maxWidth="max-w-md">
        <div className="space-y-4 text-center">
          <AlertTriangle className="w-12 h-12 text-rose-500 mx-auto" aria-hidden="true" />
          <p className="text-sm text-ink-primary">{warningModal}</p>
          <p className="text-xs text-ink-muted">This incident has been persisted to the database and sent to your teacher.</p>
          <Button className="w-full" onClick={() => setWarningModal(null)}>Return to Quiz</Button>
        </div>
      </Dialog>
    </div>
  );
}
