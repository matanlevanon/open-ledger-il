import { describe, expect, it } from 'vitest';
import { hiddenByDropped } from './ContractEditor';

describe('R50 hiddenByDropped', () => {
  const body = ':::section key="cases" label="Cases" optional\n{{case_note}} {{client_name}}\n:::\n\nFor {{client_name}}.';
  it('hides a field used only inside a dropped section', () => {
    expect([...hiddenByDropped([body], ['cases'])]).toEqual(['case_note']);
  });
  it('hides nothing when no section is dropped, or the section is fixed', () => {
    expect(hiddenByDropped([body], []).size).toBe(0);
    expect(hiddenByDropped([body.replace(' optional', '')], ['cases']).size).toBe(0);
  });
});
