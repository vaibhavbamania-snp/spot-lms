import Link from 'next/link';
import { ShieldQuestion } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="spot-card max-w-md w-full p-8 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-500">
          <ShieldQuestion className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-3xl font-bold text-ink-primary">404</h1>
        <p className="text-sm text-ink-secondary">
          The page you are looking for does not exist or has moved.
        </p>
        <div className="pt-2">
          <Link href="/">
            <Button>Return to SPOT LMS</Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
