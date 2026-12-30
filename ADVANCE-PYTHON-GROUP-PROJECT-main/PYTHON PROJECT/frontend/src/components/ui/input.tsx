import React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'w-full h-10 rounded-xl px-3.5 text-sm bg-surface-elevated border border-surface-border text-ink-primary placeholder:text-ink-muted focus:border-emerald-500 transition-colors',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'w-full min-h-[90px] rounded-xl p-3 text-sm bg-surface-elevated border border-surface-border text-ink-primary placeholder:text-ink-muted focus:border-emerald-500 transition-colors',
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = 'Textarea';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('block text-xs font-semibold text-ink-secondary mb-1.5', className)}
      {...props}
    />
  );
}

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'w-full h-10 rounded-xl px-3 text-sm bg-surface-elevated border border-surface-border text-ink-primary focus:border-emerald-500 transition-colors',
        className
      )}
      {...props}
    />
  )
);
Select.displayName = 'Select';
