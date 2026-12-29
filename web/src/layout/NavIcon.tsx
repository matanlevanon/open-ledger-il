/** Menu icons, 18px, drawn in currentColor. One per menu path. A path with no icon gets a plain page. */
const ICONS: Record<string, string> = {
  '/': 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  '/clients': 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M16 3.500a4 4 0 0 1 0 7M18 14.500a7 7 0 0 1 4 6.500',
  '/time': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2',
  '/income/quotes': 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  '/income/payment-requests': 'M3 6h18v12H3zM3 10h18M7 15h4',
  '/income/proformas': 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h4',
  '/income/documents': 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
  '/income/recurring': 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',
  '/income/approvals': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M8 12l3 3 5-6',
  '/income/statements': 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  '/income/salary': 'M3 7h18v13H3zM9 7V4h6v3M3 13h18',
  '/services': 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  '/expenses': 'M4 6h15v13H4zM4 6l11-3v3M15 11h5v4h-5a2 2 0 0 1 0-4',
  '/quick': 'M13 3L5 14h6l-1 7 8-11h-6z',
  '/ita': 'M3 9l9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18',
  '/reports': 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  '/unified-file': 'M12 3v11M8 10l4 4 4-4M4 16v4h16v-4',
  '/accountant': 'M5 3h14v18H5zM8 7h8M8 12h1M12 12h1M16 12h0M8 16h1M12 16h1M16 16h0',
  '/business-documents': 'M3 6h7l2 2h9v11H3z',
  '/import': 'M12 15V4M8 8l4-4 4 4M4 16v4h16v-4',
  '/settings': 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  '/about': 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 11v5M12 8h0',
};
const PLAIN = 'M6 3h8l5 5v13H6zM14 3v5h5';

export function NavIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={ICONS[path] ?? PLAIN} />
    </svg>
  );
}
