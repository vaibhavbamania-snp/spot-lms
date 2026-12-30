'use client';

import { useEffect } from 'react';
import { useThemeStore } from '@/store/theme.store';

export function ThemeHydrator() {
  const setTheme = useThemeStore((s) => s.setTheme);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('spot-lms-theme');
      if (saved === 'light' || saved === 'dark') {
        setTheme(saved);
        return;
      }
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      setTheme(prefersDark ? 'dark' : 'light');
    } catch {
      setTheme('dark');
    }
  }, [setTheme]);

  return null;
}
