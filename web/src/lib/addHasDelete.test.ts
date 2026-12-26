import { describe, expect, it } from 'vitest';

/**
 * R57: Every Add has a Delete. A screen with an Add, New or Create button also offers Delete, unless
 * it is listed below: the Delete sits on another screen, or the law keeps the item. A new screen
 * with an Add and neither fails here.
 */

const SOURCES = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Screens with an Add and no Delete of their own, each with the reason. Paths from web/src. */
export const ADD_WITHOUT_DELETE_HERE: Record<string, string> = {
  'features/dashboard/DashboardPage.tsx': 'Create receipt: a draft deletes on the document page. A final document is kept by law, cancel or credit it.',
  'features/documents/ImportedDocuments.tsx': 'Create receipt: a draft deletes on the document page. A final document is kept by law.',
  'features/documents/index.tsx': 'New document: a draft deletes on the document page. A final document is kept by law.',
  'features/financy/actions.tsx': 'Add expense: the expense deletes on its own page until it is filed. A filed expense is kept by law.',
  'features/import/UploadExistingDocumentsSection.tsx': 'Create client: the client deletes on the client page.',
  'features/settings/ClientGroupsPanel.tsx': 'Create a brand: the brand deletes in Settings, Brands.',
  'features/settings/BusinessesTab.tsx': 'A business holds its numbering series and legal mode history, which the law keeps. Move it out instead.',
  'features/time/TimePage.tsx': 'Add time by hand: each entry deletes in the day list under it (DayList.tsx).',
  'features/time/Unbilled.tsx': 'Create draft: a draft deletes on the document page, and its hours open again.',
  'layout/BusinessSwitcher.tsx': 'Add business: a business is kept, as in Settings, Businesses.',
  'features/settings/DigitalSignatureCard.tsx': 'A signing key verifies signed documents, so it is retired, never deleted.',
  'features/settings/TaxTab.tsx': 'VAT rates carry effective dates that finalized documents rely on. The law keeps them.',
  'layout/Sidebar.tsx': 'Create new: links to the screens above, each with its own Delete.',
  'features/exports/UnifiedFilePage.tsx': 'Create files: an export run for the Tax Authority is kept by law.',
  'features/settings/McpTab.tsx': 'New token: one token at a time. Making a new one replaces the old, and the switch turns MCP off.',
};

/** The last part of an i18n key that names an Add button. */
const ADD_KEY = /\bt\('([a-zA-Z]+\.[a-zA-Z.]+)'/g;
const isAddKey = (key: string) => {
  const last = key.split('.').pop()!;
  if (!/^(add|new|create)/.test(last)) return false;
  return !/^(address|created)/.test(last) && !/Error/.test(last);
};
const HAS_DELETE = /DeleteButton|'DELETE'|t\('[a-zA-Z.]*\.(remove|delete|revoke)[A-Za-z]*'/;

const rel = (path: string) => path.replace(/^\.\.\//, '');

describe('R57 Every Add has a Delete', () => {
  const withAdd = Object.entries(SOURCES).filter(([, src]) => [...src.matchAll(ADD_KEY)].some((m) => isAddKey(m[1]!)));

  it('finds the screens with an Add', () => {
    expect(withAdd.length).toBeGreaterThan(10);
  });

  it('every screen with an Add has a Delete, or is listed with the reason', () => {
    const missing = withAdd.filter(([path, src]) => !HAS_DELETE.test(src) && !(rel(path) in ADD_WITHOUT_DELETE_HERE)).map(([path]) => rel(path));
    expect(missing).toEqual([]);
  });

  it('the list holds no stale entry: each listed screen still has an Add and no Delete', () => {
    const live = new Map(withAdd.map(([path, src]) => [rel(path), src]));
    for (const path of Object.keys(ADD_WITHOUT_DELETE_HERE)) {
      expect(live.has(path), `${path} has no Add any more`).toBe(true);
      expect(HAS_DELETE.test(live.get(path)!), `${path} has a Delete now`).toBe(false);
    }
  });
});
