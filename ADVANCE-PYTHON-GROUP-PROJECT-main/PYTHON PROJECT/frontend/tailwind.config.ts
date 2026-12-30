import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
    './src/lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        emeraldBrand: {
          DEFAULT: '#10b981',
          dark: '#047857',
          light: '#34d399',
        },
        cyanBrand: {
          DEFAULT: '#06b6d4',
          dark: '#0284c7',
        },
        surface: {
          main: 'var(--bg-main)',
          card: 'var(--bg-card)',
          elevated: 'var(--bg-surface-elevated)',
          hover: 'var(--bg-surface-hover)',
          border: 'var(--border-subtle)',
        },
        ink: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'var(--text-muted)',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        lg: '14px',
        xl: '20px',
      },
    },
  },
  plugins: [],
};

export default config;
