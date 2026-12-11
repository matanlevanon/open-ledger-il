import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { usePreferences } from '../../app/preferences';
import { type Client, clientsApi } from '../documents/api';

/** The name the picker shows and searches: the Hebrew name in Hebrew when there is one. */
function shownName(c: Pick<Client, 'name_en' | 'name_he'>, locale: string): string {
  return locale === 'he' && c.name_he ? c.name_he : c.name_en;
}

/**
 * R76: one client or all clients for Client reports. Search by name in English or Hebrew.
 * A user who cannot open Clients still keeps the client in the URL, shown by its name from
 * the report.
 */
export function ClientPicker({ value, fallbackName, onChange }: { value?: string; fallbackName?: string; onChange: (clientId?: string) => void }) {
  const t = useT();
  const { locale } = usePreferences();
  const [clients, setClients] = useState<Client[]>([]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    clientsApi
      .list()
      .then((r) => live && setClients(r.clients))
      .catch(() => live && setClients([]));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const picked = clients.find((c) => String(c.id) === value);
  const label = value ? (picked ? shownName(picked, locale) : fallbackName ?? `#${value}`) : t('reports.clients.all');
  const needle = q.trim().toLowerCase();
  const matches = clients.filter((c) => !needle || c.name_en.toLowerCase().includes(needle) || (c.name_he ?? '').includes(q.trim())).slice(0, 50);

  const choose = (id?: string) => {
    onChange(id);
    setOpen(false);
    setQ('');
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('reports.clients.pick')}
        data-testid="client-picker"
        onClick={() => setOpen((o) => !o)}
        className="max-w-[16rem] truncate rounded-control border border-line px-3 py-1.5 text-sm text-ink hover:bg-surface"
      >
        {t('rfilter.client')}: {label}
      </button>
      {open && (
        <div className="absolute end-0 z-20 mt-1 w-72 rounded-card border border-line bg-canvas p-2 shadow-card">
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('reports.clients.search')}
            aria-label={t('reports.clients.search')}
            className="w-full rounded-control border border-line px-2 py-1 text-sm"
          />
          <ul role="listbox" aria-label={t('reports.clients.pick')} className="mt-2 max-h-64 overflow-y-auto">
            <li role="option" aria-selected={!value}>
              <button type="button" onClick={() => choose(undefined)} className="block w-full rounded-md px-2 py-1 text-start text-sm hover:bg-surface">
                {t('reports.clients.all')}
              </button>
            </li>
            {matches.map((c) => (
              <li key={c.id} role="option" aria-selected={String(c.id) === value}>
                <button type="button" onClick={() => choose(String(c.id))} className="block w-full rounded-md px-2 py-1 text-start text-sm hover:bg-surface">
                  {shownName(c, locale)}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="px-2 py-1 text-sm text-muted">{t('reports.clients.none')}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
