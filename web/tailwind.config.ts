import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from 'tailwindcss';

const here = dirname(fileURLToPath(import.meta.url));

// Colors come from CSS variables in src/styles/tokens.css, so light and dark share one palette name.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: [join(here, 'index.html'), join(here, 'src/**/*.{ts,tsx}')],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        page: token('color-page'),
        canvas: token('color-canvas'),
        surface: token('color-surface'),
        'surface-2': token('color-surface-2'),
        band: token('color-band'),
        ink: token('color-ink'),
        muted: token('color-muted'),
        line: token('color-line'),
        chrome: token('color-chrome'),
        // R61, Open Ledger (BRAND.md). brand: navy, primary buttons, headings, active nav.
        // accent: teal for marks and selected indicators, never text. accent-ink: teal text and
        // icons. accent-2: links and focus rings. blue-2 and info: the calm informational blue.
        brand: token('color-brand'),
        'brand-hover': token('color-brand-hover'),
        'brand-ink': token('color-brand-ink'),
        accent: token('color-accent'),
        'accent-ink': token('color-accent-ink'),
        'accent-2': token('color-accent-2'),
        'blue-2': token('color-blue-2'),
        info: token('color-info'),
        danger: token('color-danger'),
        success: token('color-success'),
        warning: token('color-warning'),
        'tile-blue': token('color-tile-blue'),
        'tile-green': token('color-tile-green'),
        'tile-peach': token('color-tile-peach'),
        'tile-lilac': token('color-tile-lilac'),
        'tile-red': token('color-tile-red'),
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        heading: ['var(--font-heading)'],
        hebrew: ['var(--font-hebrew)'],
      },
      borderRadius: {
        card: 'var(--radius-card)',
        control: 'var(--radius-control)',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
      },
    },
  },
  plugins: [],
} satisfies Config;
