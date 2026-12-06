/**
 * R25: the safe Markdown subset for contract bodies. Every character of the source is escaped
 * before any markup is added, so a template can never inject HTML. Supported:
 *
 *   # Heading (levels 1 to 4)        **bold**   *italic*
 *   - bullet, 1. numbered            > quoted block (indented clauses)
 *   | a | b | pipe tables (a |---| row under the first row makes it a header)
 *   ---  a rule                      a blank line starts a new paragraph
 *   {{field_key}} a field. Alone on a line it renders as a block (a scope list, a signature box).
 *   {{field_key:fees}} the fee table of a scope field.
 *
 * R50 (Document design):
 *   ---page---   alone on a line: a page break. Printed only between content, so a break before
 *                nothing, two breaks in a row or a break left by a dropped section never make an
 *                empty page. Inside a paragraph it stays text.
 *   :::labels    alone on the line before a two-column pipe table: a label table. The first
 *                column is the label, narrow and in the accent colour, no lines. Mirrors in Hebrew.
 *   :::section key="about" label="About us" optional
 *   ...          a section. The person preparing the contract keeps or drops each optional
 *   :::          section. A dropped section leaves nothing in the document. No `optional` means
 *                the section is always kept. Sections do not nest.
 */

export interface TokenHook {
  /** HTML for one field token. `block` is true when the token stands alone on its line. */
  (key: string, block: boolean): string;
}

const TOKEN = /\{\{\s*([a-z][a-z0-9_]*(?::[a-z]+)?)\s*\}\}/g;

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Every field key named in a body, in order of first use. `key:fees` reads as `key`. */
export function tokensIn(body: string): string[] {
  const seen: string[] = [];
  for (const m of body.matchAll(TOKEN)) {
    const key = m[1]!.split(':')[0]!;
    if (!seen.includes(key)) seen.push(key);
  }
  return seen;
}

function inline(text: string, hook: TokenHook): string {
  // Tokens become placeholders first, so their HTML never passes through the bold and italic rules.
  const tokens: string[] = [];
  const marked = text.replace(TOKEN, (_m, key: string) => {
    tokens.push(key);
    return `\u0000${tokens.length - 1}\u0000`;
  });
  let html = escapeHtml(marked);
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*\w])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1<em>$2</em>');
  return html.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => hook(tokens[Number(i)]!, false));
}

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

const isSeparatorRow = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);

function table(lines: string[], hook: TokenHook, labels = false): string {
  const rows = lines.map(splitRow);
  let head: string[] | null = null;
  let body = rows;
  if (lines.length > 1 && isSeparatorRow(lines[1]!)) {
    head = rows[0]!;
    body = rows.slice(2);
  }
  const cells = (row: string[], tag: 'th' | 'td') => row.map((c) => `<${tag}>${inline(c, hook)}</${tag}>`).join('');
  return `<table class="md-table${labels ? ' md-labels' : ''}">${head ? `<thead><tr>${cells(head, 'th')}</tr></thead>` : ''}<tbody>${body.map((r) => `<tr>${cells(r, 'td')}</tr>`).join('')}</tbody></table>`;
}

const PAGE = /^\s*---page---\s*$/;
const LABELS = /^\s*:::labels\s*$/;
/** Placeholder for a page break until the whole body is known. */
const PAGE_MARK = '\u0001page\u0001';
export const PAGE_BREAK_HTML = '<div class="page-break"></div>';

/**
 * A page break prints only with content on both sides: leading and trailing breaks go, and two or
 * more in a row print as one.
 */
function placePageBreaks(blocks: string[]): string[] {
  const out: string[] = [];
  let pending = false;
  for (const b of blocks) {
    if (b === PAGE_MARK) {
      pending = out.length > 0;
      continue;
    }
    if (pending) out.push(PAGE_BREAK_HTML);
    pending = false;
    out.push(b);
  }
  return out;
}

const SECTION_OPEN = /^\s*:::section\s+key="([a-z][a-z0-9_]{0,39})"(?:\s+label="([^"]{0,80})")?(\s+optional)?\s*$/;
const SECTION_CLOSE = /^\s*:::\s*$/;

export interface SectionDef {
  key: string;
  label: string;
  optional: boolean;
}

/** The sections a body declares, in order. */
export function sectionsIn(body: string): SectionDef[] {
  const out: SectionDef[] = [];
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    const m = SECTION_OPEN.exec(line);
    if (m && !out.some((s) => s.key === m[1])) out.push({ key: m[1]!, label: m[2] ?? m[1]!, optional: Boolean(m[3]) });
  }
  return out;
}

/** Checks the section markers of a body: closed, not nested, keys used once. Returns the problem, or null. */
export function sectionProblem(body: string): string | null {
  let open: string | null = null;
  const seen = new Set<string>();
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*:::section\b/.test(line)) {
      const m = SECTION_OPEN.exec(line);
      if (!m) return `Write a section like :::section key="about" label="About" optional. Found: ${line.trim().slice(0, 60)}`;
      if (open) return `Close section ${open} with ::: before section ${m[1]} starts.`;
      if (seen.has(m[1]!)) return `Section ${m[1]} is used twice.`;
      seen.add(m[1]!);
      open = m[1]!;
    } else if (SECTION_CLOSE.test(line)) {
      if (!open) return 'A ::: line closes no section.';
      open = null;
    }
  }
  return open ? `Close section ${open} with a ::: line.` : null;
}

/** The body with dropped optional sections removed, whole, and the section markers taken out. A fixed section is never dropped. */
export function applySections(body: string, dropped: ReadonlySet<string>): string {
  if (!/^\s*:::section\b/m.test(body)) return body;
  const out: string[] = [];
  let skipping = false;
  let inSection = false;
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    const m = SECTION_OPEN.exec(line);
    if (m) {
      inSection = true;
      skipping = Boolean(m[3]) && dropped.has(m[1]!);
      continue;
    }
    if (inSection && SECTION_CLOSE.test(line)) {
      inSection = false;
      skipping = false;
      continue;
    }
    if (!skipping) out.push(line);
  }
  return out.join('\n');
}

/** Renders the subset to HTML. Field tokens go through `hook`. */
export function renderMarkdown(source: string, hook: TokenHook): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  let labelsNext = false;
  const startsBlock = (line: string) =>
    /^\s*$/.test(line) ||
    /^#{1,4}\s/.test(line) ||
    /^\s*---\s*$/.test(line) ||
    PAGE.test(line) ||
    LABELS.test(line) ||
    /^>\s?/.test(line) ||
    /^\s*[-*]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    /^\s*\|/.test(line);

  while (i < lines.length) {
    const line = lines[i]!;
    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }
    if (PAGE.test(line)) {
      out.push(PAGE_MARK);
      labelsNext = false;
      i++;
      continue;
    }
    if (LABELS.test(line)) {
      labelsNext = true;
      i++;
      continue;
    }
    if (!/^\s*\|/.test(line)) labelsNext = false;
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2]!, hook)}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s*---\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }
    const alone = /^\s*\{\{\s*([a-z][a-z0-9_]*(?::[a-z]+)?)\s*\}\}\s*$/.exec(line);
    if (alone) {
      out.push(hook(alone[1]!, true));
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) quoted.push(lines[i++]!.replace(/^>\s?/, ''));
      out.push(`<blockquote>${renderMarkdown(quoted.join('\n'), hook)}</blockquote>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const pattern = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/;
      const items: string[] = [];
      while (i < lines.length && pattern.test(lines[i]!)) items.push(lines[i++]!.replace(pattern, ''));
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((it) => `<li>${inline(it, hook)}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i]!)) rows.push(lines[i++]!);
      out.push(table(rows, hook, labelsNext));
      labelsNext = false;
      continue;
    }
    const para: string[] = [line];
    i++;
    while (i < lines.length && !startsBlock(lines[i]!)) para.push(lines[i++]!);
    out.push(`<p>${para.map((p) => inline(p, hook)).join('<br>')}</p>`);
  }
  return (out.includes(PAGE_MARK) ? placePageBreaks(out) : out).join('\n');
}
