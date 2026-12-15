import { useEffect, useState } from 'react';
import { type Brand, fetchBrands } from '../api/businesses';
import { fetchMe } from '../api/client';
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

/** R54: a list's brand filter, remembered in this browser per list, user and business. Never throws. */
function readBrandPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeBrandPref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered, still works this session.
  }
}

/**
 * R54: the brand a list shows, with no "All". Starts on the remembered brand, else the default
 * brand. Null until the brands load, and always null for a one-brand business.
 */
export function useRememberedBrand(list: string, brands: Brand[]): [number | null, (id: number) => void] {
  const [me, setMe] = useState<{ email: string; businessId?: number | null } | null>(null);
  const [brand, setBrand] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetchMe()
      .then((m) => {
        if (live) setMe(m);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const key = `mtn-ledger-${list}-brand:${me?.email ?? ''}:${me?.businessId ?? 1}`;
  useEffect(() => {
    if (!manyBrands(brands)) {
      setBrand(null);
      return;
    }
    const active = brands.filter((b) => b.active === 1);
    const saved = Number(readBrandPref(key) ?? '');
    setBrand(active.some((b) => b.id === saved) ? saved : (defaultBrand(brands)?.id ?? active[0]?.id ?? null));
  }, [key, brands]);
  const choose = (id: number) => {
    setBrand(id);
    writeBrandPref(key, String(id));
  };
  return [brand, choose];
}

interface BrandFilterProps {
  brands: Brand[];
  /** '' is "All", when `allLabel` is given. */
  value: string;
  onChange: (id: string) => void;
  label: string;
  allLabel?: string;
  testId?: string;
}

/** R53, R54: one pill per active brand, above a list. Renders nothing for a one-brand business. */
export function BrandFilter({ brands, value, onChange, label, allLabel, testId }: BrandFilterProps) {
  const t = useT();
  if (!manyBrands(brands)) return null;
  const pills = [
    ...(allLabel !== undefined ? [{ id: '', name: allLabel }] : []),
    ...brands.filter((b) => b.active === 1).map((b) => ({ id: String(b.id), name: brandName(b, t('brands.sameAsBusiness')) })),
  ];
  return (
    <div role="tablist" aria-label={label} className="mb-4 flex flex-wrap gap-2" data-testid={testId}>
      {pills.map((b) => (
        <button
          key={b.id || 'all'}
          type="button"
          role="tab"
          aria-selected={value === b.id}
          onClick={() => onChange(b.id)}
          className={`rounded-control border px-3 py-1 text-sm ${value === b.id ? 'border-brand bg-brand text-brand-ink' : 'border-line text-muted hover:text-ink'}`}
        >
          {b.name}
        </button>
      ))}
    </div>
  );
}

/**
 * R54: the items of one brand, for the document line dropdown and the work order scope picker.
 * An item with no brand counts as the default brand. Null `brandId` (a one-brand business) keeps all.
 */
export function ofBrand<T extends { brand_id?: number | null } | { brandId?: number | null }>(items: T[], brandId: number | null, defaultBrandId: number | null): T[] {
  if (brandId === null) return items;
  const own = (x: T) => ('brand_id' in x ? x.brand_id : 'brandId' in x ? x.brandId : null) ?? defaultBrandId;
  return items.filter((x) => own(x) === brandId);
}

/**
 * R81: the payment methods of the brand a document or client is tied to, so a method copied to
 * another brand shows once, a turned-off brand's copy included. A null brand is the default brand.
 */
export function methodsOfBrand<T extends { brand_id?: number | null }>(methods: T[], brands: Brand[], brandId: number | null | undefined): T[] {
  const def = defaultBrand(brands)?.id ?? null;
  return ofBrand(methods, brands.length > 1 ? (brandId ?? def) : null, def);
}
