import { useId, useMemo, useState } from 'react';
import { usePreferences } from '../../app/preferences';
import { useT } from '../../i18n';
import { entryTitle, searchSettings, type SettingsSearchEntry } from './searchIndex';

interface Props {
  entries: SettingsSearchEntry[];
  /** The tabs this person can open, in screen order, with their labels. */
  tabs: { key: string; label: string }[];
  onOpen: (entry: SettingsSearchEntry) => void;
}

/**
 * R54 task 3: a search box above the Settings tabs. Typing lists matches with where each lives.
 * Click or Enter opens one. No match lists the tabs.
 */
export function SettingsSearch({ entries, tabs, onOpen }: Props) {
  const t = useT();
  const { locale } = usePreferences();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const available = useMemo(() => new Set(tabs.map((x) => x.key)), [tabs]);
  const matches = useMemo(() => searchSettings(query, entries, available), [query, entries, available]);
  const labelOf = (key: string) => tabs.find((x) => x.key === key)?.label ?? key;
  const pathOf = (e: SettingsSearchEntry) => (e.section ? t('settings.search.path', { tab: labelOf(e.tab), section: entryTitle(e, locale) }) : labelOf(e.tab));
  const open = (e: SettingsSearchEntry) => {
    setQuery('');
    setActive(0);
    onOpen(e);
  };
  const typed = query.trim().length > 0;

  return (
    <div className="relative mt-4" data-testid="settings-search">
      <input
        type="search"
        role="combobox"
        aria-label={t('settings.search.label')}
        aria-expanded={typed}
        aria-controls={listId}
        placeholder={t('settings.search.placeholder')}
        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, Math.max(matches.length - 1, 0)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && matches[active]) {
            e.preventDefault();
            open(matches[active]!);
          } else if (e.key === 'Escape') {
            setQuery('');
          }
        }}
      />
      {typed && (
        <div id={listId} className="absolute z-20 mt-1 w-full rounded-md border border-line bg-canvas p-1 shadow-card">
          {matches.length > 0 ? (
            <ul role="listbox" aria-label={t('settings.search.results')}>
              {matches.map((e, i) => (
                <li key={`${e.tab}:${e.section ?? ''}`} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    className={`flex w-full flex-col items-start rounded px-3 py-2 text-start text-sm ${i === active ? 'bg-surface' : 'hover:bg-surface'}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => open(e)}
                  >
                    <span className="font-semibold text-ink">{e.section ? entryTitle(e, locale) : labelOf(e.tab)}</span>
                    <span className="text-xs text-muted">{pathOf(e)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-3 py-2 text-sm" data-testid="settings-search-empty">
              <p className="text-muted">{t('settings.search.nothing')}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {tabs.map((x) => (
                  <button
                    key={x.key}
                    type="button"
                    className="rounded-control border border-line px-2 py-0.5 text-xs hover:bg-surface"
                    onClick={() => open({ tab: x.key, heading: 'settings.title', keywords: [] })}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
