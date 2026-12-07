import { useEffect, useState } from 'react';
import { type Brand, fetchBrands } from '../api/businesses';
import { useT } from '../i18n';
import { StatusChip } from './StatusChip';

/**
 * R53: brands on contracts, work orders and clients. A business with one active brand sees no
 * picker, no chip and no filter: every helper here renders nothing until there are two.
 */

let cache: { at: number; brands: Brand[] } | null = null;
const CACHE_MS = 30_000;

/** Forget the cached list, for tests and after Settings > Brands changes. */
export function resetBrandCache(): void {
  cache = null;
}

/** The business's brands, turned-off ones included so an old item still shows its chip. */
export function useBrands(): Brand[] {
  const [brands, setBrands] = useState<Brand[]>(cache && Date.now() - cache.at < CACHE_MS ? cache.brands : []);
  useEffect(() => {
    if (cache && Date.now() - cache.at < CACHE_MS) {
      setBrands(cache.brands);
      return;
    }
    let live = true;
    fetchBrands()
      .then((b) => {
        cache = { at: Date.now(), brands: b.brands };
        if (live) setBrands(b.brands);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return brands;
}

/** True when the business has more than one active brand. */
export function manyBrands(brands: Brand[]): boolean {
  return brands.filter((b) => b.active === 1).length > 1;
}

export function defaultBrand(brands: Brand[]): Brand | undefined {
  return brands.find((b) => b.is_default === 1);
}

export function brandName(b: Brand, sameAsBusiness: string): string {
  return b.name_en || b.name_he || sameAsBusiness;
}

interface BrandSelectProps {
  brands: Brand[];
  /** Null is the default brand. */
  value: number | null;
  onChange: (id: number | null) => void;
  label: string;
  labelClass?: string;
  inputClass?: string;
  disabled?: boolean;
}

/** A labelled brand picker. Null stands for the default brand. Renders nothing for a one-brand business. */
export function BrandSelect({ brands, value, onChange, label, labelClass, inputClass, disabled }: BrandSelectProps) {
  const t = useT();
  if (!manyBrands(brands)) return null;
  const def = defaultBrand(brands);
  const shown = value ?? def?.id ?? '';
  const choices = brands.filter((b) => b.active === 1 || b.id === value);
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      <select
        className={inputClass}
        aria-label={label}
        value={shown}
        disabled={disabled}
        onChange={(e) => {
          const id = Number(e.target.value);
          onChange(def && id === def.id ? null : id);
        }}
      >
        {choices.map((b) => (
          <option key={b.id} value={b.id}>
            {brandName(b, t('brands.sameAsBusiness'))}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The brand an item prints under, as a small chip. Renders nothing for a one-brand business. */
export function BrandChip({ brands, brandId }: { brands: Brand[]; brandId: number | null | undefined }) {
  const t = useT();
  if (!manyBrands(brands)) return null;
  const b = (brandId ? brands.find((x) => x.id === brandId) : undefined) ?? defaultBrand(brands);
  if (!b) return null;
  return <StatusChip tone="neutral">{brandName(b, t('brands.sameAsBusiness'))}</StatusChip>;
}
