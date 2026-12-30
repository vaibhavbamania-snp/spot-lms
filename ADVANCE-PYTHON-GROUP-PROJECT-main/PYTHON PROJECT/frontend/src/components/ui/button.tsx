import React from 'react';
import { cn } from '@/lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', type = 'button', ...props }, ref) => {
    const variants: Record<ButtonVariant, string> = {
      primary: 'spot-gradient-bg text-white shadow-sm hover:opacity-95',
      secondary: 'bg-surface-elevated text-ink-primary border border-surface-border hover:bg-surface-hover',
      danger: 'bg-rose-600 text-white hover:bg-rose-700',
      ghost: 'bg-transparent text-ink-secondary hover:bg-surface-elevated hover:text-ink-primary',
      outline: 'bg-transparent border border-emerald-500/40 text-ink-primary hover:bg-emerald-500/10',
    };
    const sizes: Record<ButtonSize, string> = {
      sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
      md: 'h-10 px-4 text-sm rounded-xl gap-2',
      lg: 'h-11 px-6 text-sm rounded-xl gap-2',
      icon: 'h-10 w-10 rounded-xl p-0',
    };
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
