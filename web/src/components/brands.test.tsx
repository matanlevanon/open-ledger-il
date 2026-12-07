import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Brand } from '../api/businesses';
import { PreferencesProvider } from '../app/preferences';
import { BrandChip, BrandSelect } from './brands';

const brand = (id: number, name: string, isDefault = 0, active = 1): Brand => ({
  id,
  business_id: 1,
  name_en: name,
  name_he: '',
  tagline_en: null,
  tagline_he: null,
  email: null,
  phone: null,
  website: null,
  address_en: null,
  address_he: null,
  is_default: isDefault,
  active,
});

const wrap = (node: React.ReactNode) => render(<PreferencesProvider persist={() => undefined}>{node}</PreferencesProvider>);

describe('R53 brand picker and chip', () => {
  it('a one-brand business sees no picker and no chip', () => {
    const one = [brand(1, 'MTN', 1), brand(2, 'Old brand', 0, 0)];
    wrap(
      <>
        <BrandSelect brands={one} value={null} onChange={() => undefined} label="Brand" />
        <BrandChip brands={one} brandId={2} />
      </>,
    );
    expect(screen.queryByLabelText('Brand')).toBeNull();
    expect(screen.queryByText('MTN')).toBeNull();
  });

  it('two brands: the picker shows the default for null and sends null back for it', () => {
    const two = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    const onChange = vi.fn();
    wrap(<BrandSelect brands={two} value={null} onChange={onChange} label="Brand" />);
    const select = screen.getByLabelText('Brand') as HTMLSelectElement;
    expect(select.value).toBe('1');
    fireEvent.change(select, { target: { value: '2' } });
    expect(onChange).toHaveBeenLastCalledWith(2);
    fireEvent.change(select, { target: { value: '1' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('the chip names the brand, and the default brand for an item with none', () => {
    const two = [brand(1, 'MTN', 1), brand(2, 'Open Ledger IL')];
    wrap(
      <>
        <BrandChip brands={two} brandId={2} />
        <BrandChip brands={two} brandId={null} />
      </>,
    );
    expect(screen.getByText('Open Ledger IL')).toBeInTheDocument();
    expect(screen.getByText('MTN')).toBeInTheDocument();
  });
});
