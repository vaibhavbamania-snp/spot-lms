'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('SPOT LMS runtime boundary:', error);
  }, [error]);

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="spot-card max-w-md w-full p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-xl bg-rose-500/15 flex items-center justify-center text-rose-500">
          <AlertTriangle className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-2xl font-bold text-ink-primary">Something went wrong</h1>
        <p className="text-sm text-ink-secondary">
          {error.message || 'An unexpected error occurred while loading this page.'}
        </p>
        <div className="flex gap-3 justify-center pt-2">
          <Button onClick={reset}>
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Try Again
          </Button>
          <Link href="/">
            <Button variant="secondary">Back Home</Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
