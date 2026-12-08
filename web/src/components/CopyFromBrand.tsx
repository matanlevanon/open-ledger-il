import { useEffect, useId, useState } from 'react';
import { type Brand, type CopyItem, type CopyKind, copyFromBrand, fetchCopySource } from '../api/businesses';
import { btnPrimary, btnSecondary, input } from '../features/documents/ui';
import { useT } from '../i18n';
import { useToast } from './Toast';
import { brandName, manyBrands, useBrands } from './brands';

/**
 * R57: "Copy from another brand". Lists of brand items (payment methods, services, work order
 * services, contract templates, designs) copy ticked items into this brand. The single-value tabs
 * (Profile, Email, Message texts) fill their form from another brand, for review before Save.
 * A business with one brand sees neither.
 */

/** The other active brands of the business. Empty for a one-brand business. */
function useOtherBrands(brandId: number | null | undefined): Brand[] {
  const brands = useBrands();
  if (!manyBrands(brands) || !brandId) return [];
  return brands.filter((b) => b.active === 1 && b.id !== brandId);
}

interface PickerProps {
  others: Brand[];
  onPick: (id: number) => void;
  testId: string;
}

/** The button, then a dropdown of the other brands. */
function BrandPicker({ others, onPick, testId }: PickerProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const selectId = useId();
  const name = (b: Brand) => brandName(b, t('brands.sameAsBusiness'));
  if (!open) {
    return (
      <button type="button" className={`${btnSecondary} w-fit`} onClick={() => setOpen(true)} data-testid={testId}>
        {t('brands.copy.button')}
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={testId}>
      <label htmlFor={selectId} className="text-sm text-muted">
        {t('brands.copy.from')}
      </label>
      <select
        id={selectId}
        className={`${input} w-auto`}
        defaultValue=""
        onChange={(e) => {
          const id = Number(e.target.value);
          if (id) onPick(id);
        }}
      >
        <option value="">{t('brands.copy.pickBrand')}</option>
        {others.map((b) => (
          <option key={b.id} value={b.id}>
            {name(b)}
          </option>
        ))}
      </select>
      <button type="button" className="text-sm text-muted hover:underline" onClick={() => setOpen(false)}>
        {t('brands.copy.cancel')}
      </button>
    </div>
  );
}

interface ListProps {
  /** The brand being edited. */
  brandId: number | null | undefined;
  kind: CopyKind;
  /** After a copy, so the list reloads. */
  onCopied: () => void;
}

/** "Copy from another brand" on a list: pick a brand, tick its items, Copy. */
export function CopyFromBrand({ brandId, kind, onCopied }: ListProps) {
  const t = useT();
  const toast = useToast();
  const others = useOtherBrands(brandId);
  const [source, setSource] = useState<number | null>(null);
  const [items, setItems] = useState<CopyItem[] | null>(null);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(0);

  useEffect(() => {
    if (!source || !brandId) return;
    let live = true;
    setItems(null);
    fetchCopySource(brandId, source, kind)
      .then((r) => {
        if (!live) return;
        setItems(r.items);
        setTicked(new Set(r.items.filter((i) => !i.alreadyHere).map((i) => i.id)));
      })
      .catch((err) => toast.push(err instanceof Error ? err.message : t('brands.copy.error'), 'danger'));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, brandId, kind]);

  if (others.length === 0 || !brandId) return null;

  const close = () => {
    setSource(null);
    setItems(null);
    setPicker(picker + 1);
  };

  const run = async () => {
    setBusy(true);
    try {
      const res = await copyFromBrand(brandId, source!, kind, [...ticked]);
      toast.push(t('brands.copy.done', { count: res.copied.ids.length }), 'success');
      close();
      onCopied();
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('brands.copy.error'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: number) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTicked(next);
  };

  return (
    <div className="flex flex-col gap-2" data-testid={`copy-from-${kind}`}>
      {source === null ? (
        <BrandPicker key={picker} others={others} onPick={setSource} testId={`copy-from-${kind}-button`} />
      ) : (
        <section className="flex flex-col gap-2 rounded-md border border-line p-3" aria-label={t('brands.copy.listTitle', { name: brandName(others.find((b) => b.id === source)!, t('brands.sameAsBusiness')) })}>
          <p className="text-sm font-semibold text-ink">{t('brands.copy.listTitle', { name: brandName(others.find((b) => b.id === source)!, t('brands.sameAsBusiness')) })}</p>
          {!items ? (
            <p className="text-sm text-muted">{t('settings.loading')}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted">{t('brands.copy.empty')}</p>
          ) : (
            <>
              <div className="flex gap-3 text-xs">
                <button type="button" className="text-brand hover:underline" onClick={() => setTicked(new Set(items.map((i) => i.id)))}>
                  {t('brands.copy.selectAll')}
                </button>
                <button type="button" className="text-brand hover:underline" onClick={() => setTicked(new Set())}>
                  {t('brands.copy.clear')}
                </button>
              </div>
              <ul className="flex flex-col gap-1">
                {items.map((i) => (
                  <li key={i.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={ticked.has(i.id)} onChange={() => toggle(i.id)} />
                      <span>{i.name || t('brands.copy.noName')}</span>
                      {i.alreadyHere && <span className="text-xs text-muted">{t('brands.copy.alreadyHere')}</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} disabled={busy || ticked.size === 0} onClick={() => void run()}>
              {t('brands.copy.copy')}
            </button>
            <button type="button" className={btnSecondary} onClick={close}>
              {t('brands.copy.cancel')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

interface FillProps {
  brandId: number;
  /** The brand picked. The tab fills its form from it, and nothing is saved. */
  onPick: (sourceBrandId: number) => void;
  testId: string;
}

/** "Copy from another brand" on a single-value tab: fills the form for review. */
export function CopyFillFrom({ brandId, onPick, testId }: FillProps) {
  const others = useOtherBrands(brandId);
  const [picker, setPicker] = useState(0);
  if (others.length === 0) return null;
  return (
    <BrandPicker
      key={picker}
      others={others}
      testId={testId}
      onPick={(id) => {
        onPick(id);
        setPicker(picker + 1);
      }}
    />
  );
}
