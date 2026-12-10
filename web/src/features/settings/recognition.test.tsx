import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../../app/preferences';
import { ToastProvider } from '../../components/Toast';
import { AnnualCapsSection, type CapsBody } from './AnnualCapsSection';
import { ApplyRatesSection } from './ApplyRatesSection';
import { type BusinessCategory, ExpenseCategoriesSection } from './ExpenseCategoriesSection';
import { type TaxProfile, TaxProfileCard, typedBp } from './TaxProfileCard';

const show = (node: ReactNode, locale: 'en' | 'he' = 'en') => {
  document.documentElement.lang = locale;
  return render(
    <PreferencesProvider persist={() => undefined}>
      <ToastProvider>{node}</ToastProvider>
    </PreferencesProvider>,
  );
};

const PROFILE: TaxProfile = { vehicleKind: 'none', carMainUseBusiness: false, phoneMainUseBusiness: false, homeOfficeBp: 0, homeIsMainPlace: false };

const CAR: BusinessCategory = {
  id: 1, key: 'car_running', name_en: 'Car', name_he: 'רכב', sort_order: 1, hidden: 0, own: 0,
  income_tax_rule: 'profile_vehicle', income_tax_bp: null, vat_rule: 'profile_car', vat_bp: null, fixed_asset: 0, depreciation_bp: null,
  rule_note_en: 'Vehicle rules.', rule_note_he: 'תקנות רכב.', rates_changed: 0,
};

const categories = (rates = vi.fn(async (_key: string, _rates: unknown) => [{ ...CAR, income_tax_rule: 'fixed', income_tax_bp: 6000, rates_changed: 1 }])) => ({
  list: vi.fn(async () => [CAR]),
  change: vi.fn(async () => [CAR]),
  add: vi.fn(async () => [CAR]),
  remove: vi.fn(async () => [CAR]),
  rates,
});
const profileOf = (entityType: string) => ({ get: async () => ({ profile: PROFILE, entityType }) });

describe('R70 settings', () => {
  it('reads a percent, or refuses it', () => {
    expect(typedBp('45')).toBe(4500);
    expect(typedBp('33.33')).toBe(3333);
    for (const bad of ['', 'x', '-1', '101']) expect(typedBp(bad)).toBeNull();
  });

  it('saves the tax profile, with the home share in basis points', async () => {
    const save = vi.fn(async (p: TaxProfile) => p);
    show(<TaxProfileCard api={{ ...profileOf('osek_murshe'), save }} />);
    fireEvent.change(await screen.findByLabelText('Vehicle'), { target: { value: 'private_car' } });
    fireEvent.change(screen.getByLabelText('Home office share, %'), { target: { value: '12.5' } });
    fireEvent.click(screen.getByLabelText(/The car serves mainly/));
    fireEvent.click(screen.getByRole('button', { name: 'Save tax profile' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...PROFILE, vehicleKind: 'private_car', homeOfficeBp: 1250, carMainUseBusiness: true }));
  });

  it('hides the VAT facts from an osek patur, in Hebrew', async () => {
    show(<TaxProfileCard api={{ ...profileOf('osek_patur'), save: async (p) => p }} />, 'he');
    expect(await screen.findByText('פרופיל מס')).toBeTruthy();
    expect(screen.queryByLabelText(/הרכב משמש בעיקר/)).toBeNull();
  });

  it('edits the rates of a category and resets them', async () => {
    const api = categories();
    show(<ExpenseCategoriesSection api={api} profile={profileOf('osek_murshe')} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rates: Car' }));
    expect(screen.getByText('Vehicle rules.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Income tax, %'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('VAT'), { target: { value: 'two_thirds' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rates' }));
    await waitFor(() => expect(api.rates).toHaveBeenCalledWith('car_running', { incomeTaxPercent: 60, vatRule: 'two_thirds' }));
    await waitFor(() => expect(screen.queryByTestId('category-rates')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Rates: Car' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to the legal default' }));
    await waitFor(() => expect(api.rates).toHaveBeenLastCalledWith('car_running', null));
  });

  it('shows no VAT rates to an osek patur, with a note', async () => {
    show(<ExpenseCategoriesSection api={categories()} profile={profileOf('osek_patur')} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rates: Car' }));
    expect(await screen.findByText(/An osek patur deducts no VAT/)).toBeTruthy();
    expect(screen.queryByLabelText('VAT')).toBeNull();
  });

  it('previews past expenses and applies only after the second click', async () => {
    const preview = { count: 3, byCategory: [{ categoryId: 1, key: 'gifts', nameEn: 'Gifts', nameHe: null, count: 3 }], byYear: [{ year: '2026', recognizedBeforeMinor: 100000, recognizedAfterMinor: 24000, vatBeforeMinor: 0, vatAfterMinor: 500 }] };
    const api = { preview: vi.fn(async () => preview), apply: vi.fn(async () => preview) };
    show(<ApplyRatesSection patur={false} api={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show what changes' }));
    expect(await screen.findByText('3 expenses change.')).toBeTruthy();
    expect(screen.getByText('₪240.00')).toBeTruthy();
    expect(api.apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 3 expenses' }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));
  });

  it('lets a Ledger admin edit and verify a cap, and nobody else', async () => {
    const body: CapsBody = { year: 2026, years: [2026], caps: [{ year: 2026, key: 'gift_per_recipient_il', amount_minor: 24000, currency: 'ILS', verified: 0, source_url: 'https://example.org' }] };
    const save = vi.fn(async () => body);
    const { unmount } = show(<AnnualCapsSection api={{ get: async () => body, save, canEdit: async () => true }} />);
    const field = await screen.findByRole('textbox', { name: 'Gift per recipient in Israel, per year' });
    fireEvent.change(field, { target: { value: '250' } });
    fireEvent.blur(field);
    await waitFor(() => expect(save).toHaveBeenCalledWith(2026, 'gift_per_recipient_il', { amountMinor: 25000 }));
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(2026, 'gift_per_recipient_il', { verified: true }));
    unmount();
    show(<AnnualCapsSection api={{ get: async () => body, save, canEdit: async () => false }} />);
    expect(await screen.findByText(/A Ledger admin edits these/)).toBeTruthy();
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
  });
});
