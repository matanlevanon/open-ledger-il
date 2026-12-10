import { useEffect, useState } from 'react';
import { apiGet, fetchMe } from '../../api/client';
import { useToast } from '../../components/Toast';
import { type MessageKey, useT } from '../../i18n';
import { formatMinor } from '../../lib/money';
import { apiSend } from '../documents/api';

export interface TaxCap {
  year: number;
  key: string;
  amount_minor: number;
  currency: string;
  verified: number;
  source_url: string | null;
}

export interface CapsBody {
  year: number;
  caps: TaxCap[];
  years: number[];
}

export const capsApi = {
  get: (year?: number) => apiGet<CapsBody>(`/expenses/tax-caps${year ? `?year=${year}` : ''}`),
  save: (year: number, key: string, input: { amountMinor?: number; verified?: boolean }) => apiSend<CapsBody>('PUT', `/expenses/tax-caps/${year}/${key}`, input),
  canEdit: async () => (await fetchMe()).ledgerAdmin === true,
};

/** R70: the law's yearly amounts. Everyone with Settings reads them, a Ledger admin edits them. */
export function AnnualCapsSection({ api = capsApi }: { api?: typeof capsApi }) {
  const t = useT();
  const toast = useToast();
  const [body, setBody] = useState<CapsBody | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});

  const load = (year?: number) =>
    api
      .get(year)
      .then((b) => {
        setBody(Array.isArray(b?.caps) ? b : null);
        setTyped({});
      })
      .catch(() => setBody(null));

  useEffect(() => {
    void load();
    api
      .canEdit()
      .then(setCanEdit)
      .catch(() => setCanEdit(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  if (!body) return null;

  const save = async (cap: TaxCap, input: { amountMinor?: number; verified?: boolean }) => {
    try {
      setBody(await api.save(body.year, cap.key, input));
      setTyped(({ [cap.key]: _gone, ...rest }) => rest);
      toast.push(t('recognition.caps.saved'), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('recognition.caps.error'), 'danger');
    }
  };

  const amountDone = (cap: TaxCap) => {
    const text = typed[cap.key];
    if (text === undefined) return;
    const minor = Math.round(Number(text.replace(/,/g, '')) * 100);
    if (text.trim() === '' || !Number.isFinite(minor) || minor < 0) {
      toast.push(t('recognition.caps.error'), 'danger');
      return;
    }
    if (minor !== cap.amount_minor) void save(cap, { amountMinor: minor });
  };

  const years = [...new Set([...body.years, body.year])].sort((a, b) => b - a);
  return (
    <section className="flex flex-col gap-2" data-testid="annual-caps">
      <h2 className="font-heading text-lg text-ink">{t('recognition.caps.title')}</h2>
      <p className="text-xs text-muted">
        {t('recognition.caps.hint')} {!canEdit && t('recognition.caps.readOnly')}
      </p>
      <label className="flex items-center gap-2 text-sm text-muted">
        {t('recognition.caps.year')}
        <select className="rounded-md border border-line bg-canvas px-2 py-1 text-sm text-ink" value={body.year} onChange={(e) => void load(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-wide text-muted">
              <th className="py-2 pe-3 text-start">{t('recognition.caps.colCap')}</th>
              <th className="pe-3 text-start">{t('recognition.caps.colAmount')}</th>
              <th className="pe-3 text-start">{t('recognition.caps.colVerified')}</th>
              <th className="text-start">{t('recognition.caps.colSource')}</th>
            </tr>
          </thead>
          <tbody>
            {body.caps.map((cap) => {
              const name = t(`recognition.cap.${cap.key}` as MessageKey) ?? cap.key;
              return (
                <tr key={cap.key} className="border-t border-line">
                  <td className="py-2 pe-3">{name}</td>
                  <td className="pe-3" dir="ltr">
                    {canEdit ? (
                      <input
                        aria-label={name}
                        inputMode="decimal"
                        className="w-28 rounded-md border border-line bg-canvas px-2 py-1 text-sm"
                        value={typed[cap.key] ?? formatMinor(cap.amount_minor)}
                        onChange={(e) => setTyped({ ...typed, [cap.key]: e.target.value })}
                        onBlur={() => amountDone(cap)}
                      />
                    ) : (
                      <span className="ltr-nums">{formatMinor(cap.amount_minor)}</span>
                    )}{' '}
                    {cap.currency}
                  </td>
                  <td className="pe-3">
                    <input
                      type="checkbox"
                      aria-label={`${t('recognition.caps.colVerified')}: ${name}`}
                      disabled={!canEdit}
                      checked={cap.verified === 1}
                      onChange={(e) => void save(cap, { verified: e.target.checked })}
                    />
                  </td>
                  <td>
                    {cap.source_url && (
                      <a href={cap.source_url} target="_blank" rel="noreferrer" className="text-accent-2 hover:underline">
                        {t('recognition.caps.source')}
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
