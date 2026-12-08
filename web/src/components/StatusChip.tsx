import type { ReactNode } from 'react';

export type ChipTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

/** R61 (BRAND.md): a chip is a light tint, dark text and a colour dot. The text carries the meaning, never the colour alone. */
const TONE_CLASS: Record<ChipTone, { chip: string; dot: string }> = {
  neutral: { chip: 'bg-surface', dot: 'bg-muted' },
  brand: { chip: 'bg-tile-blue', dot: 'bg-info' },
  success: { chip: 'bg-tile-green', dot: 'bg-success' },
  warning: { chip: 'bg-tile-peach', dot: 'bg-warning' },
  danger: { chip: 'bg-tile-red', dot: 'bg-danger' },
};

interface StatusChipProps {
  tone?: ChipTone;
  children: ReactNode;
}

/** The status chip for documents and requests. Tone is a colour, not a status lookup. */
export function StatusChip({ tone = 'neutral', children }: StatusChipProps) {
  const { chip, dot } = TONE_CLASS[tone];
  return (
    <span data-tone={tone} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium text-ink ${chip}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
      {children}
    </span>
  );
}
