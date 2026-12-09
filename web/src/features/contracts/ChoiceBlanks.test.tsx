import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { blankLabels } from './blanks';
import { BlankInputs, isEmptyValue } from './ContractEditor';
import type { FieldDef } from './api';

/** R68: one box per blank of a ticked option, each named by the words around it. */

const billing = {
  key: 'billing',
  kind: 'choice',
  labelEn: 'Billing',
  labelHe: 'חיוב',
  required: true,
  options: [
    { value: 'milestones', labelEn: 'On milestones: ___', labelHe: '', freeText: true },
    { value: 'build_split', labelEn: 'Build: ___% at signing, ___% at acceptance', labelHe: 'בנייה: ___% בחתימה, ___% בקבלה', freeText: true },
  ],
  multiple: false,
  allowOther: false,
} as FieldDef;

function Harness({ label, start }: { label: string; start: string[] }) {
  const [texts, setTexts] = useState(start);
  return (
    <>
      <BlankInputs label={label} texts={texts} onChange={setTexts} />
      <output data-testid="texts">{JSON.stringify(texts)}</output>
    </>
  );
}

describe('R68 choice blanks in the form', () => {
  it('names each blank by its words, in English and Hebrew', () => {
    expect(blankLabels('Build: ___% at signing, ___% at acceptance')).toEqual(['% at signing', '% at acceptance']);
    expect(blankLabels('בנייה: ___% בחתימה, ___% בקבלה')).toEqual(['% בחתימה', '% בקבלה']);
    expect(blankLabels('On milestones: ___')).toEqual(['On milestones']);
  });

  it('two blanks get two boxes, filled in order', () => {
    render(<Harness label="Build: ___% at signing, ___% at acceptance" start={[]} />);
    fireEvent.change(screen.getByRole('textbox', { name: '% at acceptance' }), { target: { value: '50' } });
    fireEvent.change(screen.getByRole('textbox', { name: '% at signing' }), { target: { value: '40' } });
    expect(screen.getByTestId('texts').textContent).toBe('["40","50"]');
  });

  it('one blank keeps one box, and an old single string shows in it', () => {
    render(<Harness label="On milestones: ___" start={['Design, launch']} />);
    const boxes = screen.getAllByRole('textbox');
    expect(boxes).toHaveLength(1);
    expect((boxes[0] as HTMLInputElement).value).toBe('Design, launch');
    expect(boxes[0]!.getAttribute('aria-label')).toBe('On milestones: ___');
  });

  it('a ticked option is empty until every blank has text', () => {
    expect(isEmptyValue({ selected: [{ value: 'build_split', text: ['50', ''] }] }, billing)).toBe(true);
    expect(isEmptyValue({ selected: [{ value: 'build_split', text: '50, 50' }] }, billing)).toBe(true);
    expect(isEmptyValue({ selected: [{ value: 'build_split', text: ['50', '50'] }] }, billing)).toBe(false);
    expect(isEmptyValue({ selected: [{ value: 'milestones', text: 'Design' }] }, billing)).toBe(false);
  });
});
