import { describe, expect, it } from 'vitest';
import { blankTexts, fillBlanks } from '../../../src/modules/contracts/blanks';
import { choiceText } from '../../../src/modules/contracts/render';
import type { FieldDef } from '../../../src/modules/contracts/types';
import { missingOwnerFields } from '../../../src/modules/contracts/values';

/** R68: one text per blank in a choice option. Print, old values, empty blanks, the Send check, en and he. */

const billing: FieldDef = {
  key: 'billing',
  kind: 'choice',
  labelEn: 'Billing',
  labelHe: 'חיוב',
  required: true,
  options: [
    { value: 'monthly', labelEn: 'Monthly in advance', labelHe: 'חודשי מראש', freeText: false },
    { value: 'milestones', labelEn: 'On milestones: ___', labelHe: 'לפי אבני דרך: ___', freeText: true },
    { value: 'build_split', labelEn: 'Build: ___% at signing, ___% at acceptance', labelHe: 'בנייה: ___% בחתימה, ___% בקבלה', freeText: true },
  ],
  multiple: false,
  allowOther: false,
};

const pick = (value: string, text: string | string[] | null) => ({ selected: [{ value, text }] });

describe('R68 choice blanks', () => {
  it('two blanks print both values, in English and Hebrew', () => {
    expect(choiceText(billing, pick('build_split', ['50', '50']), 'en')).toBe('Build: 50% at signing, 50% at acceptance');
    expect(choiceText(billing, pick('build_split', ['40', '60']), 'he')).toBe('בנייה: 40% בחתימה, 60% בקבלה');
  });

  it('one blank prints as before', () => {
    expect(choiceText(billing, pick('milestones', ['Design, launch']), 'en')).toBe('On milestones: Design, launch');
    expect(choiceText(billing, pick('monthly', null), 'en')).toBe('Monthly in advance');
  });

  it('an old single-string value prints exactly as before', () => {
    expect(choiceText(billing, pick('milestones', 'Design, launch'), 'en')).toBe('On milestones: Design, launch');
    // The bug's own value: one string fills the first blank only, as the sent contract printed it.
    expect(choiceText(billing, pick('build_split', '50, 50'), 'en')).toBe('Build: 50, 50% at signing, ___% at acceptance');
  });

  it('an empty blank stays ___', () => {
    expect(choiceText(billing, pick('build_split', ['50', '']), 'en')).toBe('Build: 50% at signing, ___% at acceptance');
    expect(choiceText(billing, pick('build_split', []), 'en')).toBe('Build: ___% at signing, ___% at acceptance');
    expect(fillBlanks('No blank', ['note'])).toBe('No blank note');
    expect(blankTexts(['  7 ', null as unknown as string])).toEqual(['7', '']);
  });

  it('Send is blocked until every blank of a ticked option is filled, with the field named', () => {
    expect(missingOwnerFields([billing], { billing: pick('build_split', ['50', '']) })).toEqual(['Billing']);
    expect(missingOwnerFields([billing], { billing: pick('build_split', '50, 50') })).toEqual(['Billing']);
    expect(missingOwnerFields([billing], { billing: pick('milestones', ['']) })).toEqual(['Billing']);
    expect(missingOwnerFields([billing], { billing: pick('build_split', ['50', '50']) })).toEqual([]);
    expect(missingOwnerFields([billing], { billing: pick('monthly', null) })).toEqual([]);
  });
});
