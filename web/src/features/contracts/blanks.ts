/**
 * R68: the blanks of a choice option, as the Worker reads them (src/modules/contracts/blanks.ts).
 * One text per ___ in the label, in order. An older value is one string, the first blank.
 */

export const BLANK = '___';

export const blankCount = (label: string): number => label.split(BLANK).length - 1;

export function blankTexts(text: string | readonly (string | null)[] | null | undefined): string[] {
  if (text === null || text === undefined) return [];
  return (typeof text === 'string' ? [text] : [...text]).map((t) => t ?? '');
}

/** The words around each blank, to name its box: "% at signing" and "% at acceptance". */
export function blankLabels(label: string): string[] {
  const parts = label.split(BLANK);
  const tidy = (s: string) => s.trim().replace(/^[,;:]\s*/, '').replace(/[,;:]\s*$/, '').trim();
  return parts.slice(1).map((after, i) => {
    const before = tidy(parts[i]!.split(/[,;]/).pop() ?? '');
    return tidy(after) || before || label;
  });
}

/** True when every blank of the option, in either language, has text. */
export function blanksFilled(option: { labelEn: string; labelHe: string }, texts: string[]): boolean {
  const n = Math.max(blankCount(option.labelEn), blankCount(option.labelHe), 1);
  for (let i = 0; i < n; i++) if (!texts[i]?.trim()) return false;
  return true;
}
