/**
 * R68: the blanks of a choice option. A label like "Build: ___% at signing, ___% at acceptance"
 * has two, and a picked option stores one text per blank, in order. An older value is one string,
 * read as the text of the first blank, so contracts sent before print exactly as they did.
 */

export const BLANK = '___';

/** How many blanks a label holds. */
export const blankCount = (label: string): number => label.split(BLANK).length - 1;

/** The stored text of a picked option as one text per blank. A single string is the first blank. */
export function blankTexts(text: string | readonly (string | null)[] | null | undefined): string[] {
  if (text === null || text === undefined) return [];
  return (typeof text === 'string' ? [text] : [...text]).map((t) => (t ?? '').trim());
}

/** The label with each blank replaced by its own text. An empty text leaves its blank, so a draft shows what is missing. */
export function fillBlanks(label: string, texts: string[]): string {
  const parts = label.split(BLANK);
  if (parts.length === 1) {
    const extra = texts.filter(Boolean).join(', ');
    return extra ? `${label} ${extra}` : label;
  }
  return parts.reduce((out, part, i) => (i === 0 ? part : out + (texts[i - 1] || BLANK) + part), '');
}

/** True when every blank of the option, in either language, has text. An option with no blank needs one text. */
export function blanksFilled(option: { labelEn: string; labelHe: string }, texts: string[]): boolean {
  const n = Math.max(blankCount(option.labelEn), blankCount(option.labelHe), 1);
  for (let i = 0; i < n; i++) if (!texts[i]) return false;
  return true;
}
