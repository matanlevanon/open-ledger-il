import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalize, SETTINGS_INDEX, searchSettings } from './searchIndex';

/** R54 task 3: the Settings search index and its matching. */

const HERE = dirname(fileURLToPath(import.meta.url));
const FEATURES = join(HERE, '..');
const ALL = new Set(SETTINGS_INDEX.map((e) => e.tab));
const find = (q: string, available: ReadonlySet<string> = ALL) => searchSettings(q, SETTINGS_INDEX, available).map((e) => (e.section ? `${e.tab}#${e.section}` : e.tab));

describe('R54 settings search, matching', () => {
  it('"services" and "שירותים" list both service lists, "serv" too', () => {
    for (const q of ['services', 'שירותים', 'serv', 'Services', 'SERV']) {
      const hits = find(q);
      expect(hits, q).toContain('services');
      expect(hits, q).toContain('contracts#services');
    }
  });

  it('"logo" finds Business and Brands, "VAT" finds Tax', () => {
    const logo = find('logo');
    expect(logo).toContain('business');
    expect(logo).toContain('business#logo');
    expect(logo).toContain('brands');
    expect(find('VAT')).toEqual(expect.arrayContaining(['tax', 'tax#vat-rates']));
    expect(find('מע"מ')).toEqual(expect.arrayContaining(['tax', 'tax#vat-rates']));
  });

  it('ignores word order, niqqud and matches word starts only', () => {
    expect(find('services order work')).toContain('contracts#services');
    expect(find('שֵׁירוּתִים')).toContain('services');
    expect(normalize('שֵׁירוּתִים')).toBe('שירותים');
    // "ices" is inside "services", not at the start of a word.
    expect(find('ices')).not.toContain('services');
    expect(find('nothing like this here')).toEqual([]);
  });

  it('lists only tabs the person can open', () => {
    const noMcp = new Set([...ALL].filter((k) => k !== 'mcp'));
    expect(find('mcp')).toContain('mcp');
    expect(find('mcp', noMcp)).toEqual([]);
    expect(find('claude', noMcp)).toEqual([]);
  });
});

/** The tabs SettingsPage shows. Kept in step with its TABS list by the first check below. */
function builtInTabs(): string[] {
  const page = readFileSync(join(HERE, 'SettingsPage.tsx'), 'utf8');
  const block = page.slice(page.indexOf('const TABS'), page.indexOf('];', page.indexOf('const TABS')));
  return [...block.matchAll(/\['([a-zA-Z]+)', 'settings\.tabs\./g)].map((m) => m[1]!);
}

/** Every file a Settings tab renders from, and the titled sections in each. */
function titledSections(): { file: string; key: string }[] {
  const files = [
    ...readdirSync(HERE)
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .map((f) => join(HERE, f)),
    join(FEATURES, 'contracts', 'ContractTemplatesTab.tsx'),
    join(FEATURES, 'business-documents', 'BusinessDocumentsPanel.tsx'),
  ];
  const out: { file: string; key: string }[] = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<h[23]\b[^>]*>\s*\{t\('([\w.]+)'\)/g)) out.push({ file, key: m[1]! });
    for (const m of src.matchAll(/<ImageUpload\b[^>]*title=\{t\('([\w.]+)'\)/g)) out.push({ file, key: m[1]! });
  }
  return out;
}

describe('R54 settings search, every tab and titled section has an entry', () => {
  it('every built-in tab', () => {
    const tabs = builtInTabs();
    expect(tabs.length).toBeGreaterThan(15);
    for (const key of tabs) expect(SETTINGS_INDEX.some((e) => e.tab === key && !e.section), key).toBe(true);
  });

  it('every titled section', () => {
    const sections = titledSections();
    expect(sections.length).toBeGreaterThan(20);
    const headings = new Set(SETTINGS_INDEX.filter((e) => e.section).map((e) => e.heading as string));
    const missing = sections.filter((s) => !headings.has(s.key)).map((s) => `${s.key} in ${s.file.slice(FEATURES.length)}`);
    expect(missing).toEqual([]);
  });

  it('section ids are unique within a tab, and every entry names a known tab', () => {
    const tabs = new Set(builtInTabs());
    const seen = new Set<string>();
    for (const e of SETTINGS_INDEX) {
      expect(tabs.has(e.tab), e.tab).toBe(true);
      const id = `${e.tab}#${e.section ?? ''}`;
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
    }
  });
});
