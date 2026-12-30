'use client';

import { ShieldCheck, CheckCircle2, XCircle } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';

export function TransparencyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Privacy & Transparency Charter" maxWidth="max-w-xl">
      <div className="space-y-5 text-sm text-ink-secondary">
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            SPOT LMS explains classroom activity clearly. Students always know what is recorded during
            live classes and monitored quizs.
          </p>
        </div>

        <div>
          <h3 className="font-display font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-2 mb-2">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> What the Class Records
          </h3>
          <ul className="space-y-1.5 list-disc pl-5">
            <li>Tab visibility & window focus events during active classes and monitored quizzes.</li>
            <li>Video watch progress during class.</li>
            <li>Quiz activity such as leaving fullscreen, copying, or pasting.</li>
            <li>Classroom chat moderation (profanity, spam, repeats, excessive caps).</li>
          </ul>
        </div>

        <div>
          <h3 className="font-display font-bold text-rose-700 dark:text-rose-400 flex items-center gap-2 mb-2">
            <XCircle className="w-4 h-4" aria-hidden="true" /> NEVER Accessed or Shared
          </h3>
          <ul className="space-y-1.5 list-disc pl-5">
            <li>Personal files, local storage, photos, or browsing history outside this LMS.</li>
            <li>Covert camera/microphone access without explicit user consent.</li>
            <li>Other students&apos; roll numbers, teacher approval documents, or admin audit logs.</li>
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
