import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../api/client';
import { usePreferences } from '../../app/preferences';
import { useToast } from '../../components/Toast';
import type { MessageKey } from '../../i18n';
import { useT } from '../../i18n';
import { showDate } from '../../lib/dates';
import { btnPrimary, btnSecondary, input, label } from '../documents/ui';
import {
  type AddonView,
  type CustomFont,
  DESIGN_GROUPS,
  type DesignGroup,
  type DesignSpec,
  type DesignState,
  type FontWeightName,
  type LibraryFont,
  blankSpec,
  designApi,
} from './api';

/** Where "Ask MTN" points. The shop's contact page, from site.config.json (shopUrl). */
export const DESIGN_CONTACT_URL = 'https://get.open-ledger.dev/contact';

type Api = typeof designApi;

interface Props {
  /** Injected in tests. */
  api?: Api;
}

const GROUP_LABEL: Record<DesignGroup, MessageKey> = {
  quotes: 'design.group.quotes',
  requests: 'design.group.requests',
  tax: 'design.group.tax',
  contracts: 'design.group.contracts',
};

const WEIGHTS: FontWeightName[] = ['light', 'regular', 'bold'];

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

const isLocked = (err: unknown) => err instanceof ApiError && err.status === 402;

/**
 * R50 task 4: Settings > Document design. The design list, the group table and the editor with a
 * live HTML preview. Locked without the add-on: a short preview of the feature and the contact line.
 */
export function DesignSection({ api = designApi }: Props) {
  const t = useT();
  const toast = useToast();
  const [state, setState] = useState<DesignState | null>(null);
  const [fonts, setFonts] = useState<{ library: LibraryFont[]; custom: CustomFont[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);

  const fail = (err: unknown) => {
    if (isLocked(err)) setLocked(true);
    else toast.push(errorMessage(err, t('design.error')), 'danger');
  };

  const load = () =>
    api
      .state()
      .then((s) => {
        setState(s);
        const off = !!s.addon && !s.addon.on;
        setLocked(off);
        if (!off) api.fonts().then(setFonts).catch(fail);
        return s;
      })
      .catch((err) => {
        if (isLocked(err)) setLocked(true);
        else setError(errorMessage(err, t('design.loadError')));
        return null;
      });

  useEffect(() => {
    void load();
  }, [api]);

  /** R51: Check again asks the licence broker at once, then reads the page again. */
  const checkAgain = async () => {
    try {
      const r = await api.refreshAddons();
      const s = await load();
      if (s?.addon?.on) toast.push(t('design.locked.nowOn'), 'success');
      else toast.push(r.status === 'failed' ? t('design.locked.checkFailed') : t('design.locked.stillOff'), r.status === 'failed' ? 'danger' : 'brand');
    } catch (err) {
      toast.push(errorMessage(err, t('design.locked.checkFailed')), 'danger');
    }
  };

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!state && !locked) return <p className="text-sm text-muted">{t('settings.loading')}</p>;
  if (locked) return <LockedPanel keptDesigns={state?.designs.filter((d) => !d.archivedAt).length ?? 0} addon={state?.addon} onCheck={checkAgain} />;
  const s = state!;
  const live = s.designs.filter((d) => !d.archivedAt);
  const current = editing === null ? null : (live.find((d) => d.id === editing) ?? null);

  const run = async (fn: () => Promise<DesignState>, done?: string) => {
    try {
      const next = await fn();
      setState(next);
      if (done) toast.push(done, 'success');
      return next;
    } catch (err) {
      fail(err);
      return null;
    }
  };

  const importFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const next = await run(() => api.import(parsed), t('design.imported'));
      if (next && 'id' in next) setEditing((next as DesignState & { id: number }).id);
    } catch (err) {
      if (err instanceof SyntaxError) toast.push(t('design.importBadFile'), 'danger');
      else fail(err);
    }
  };

  if (current && fonts) {
    return (
      <DesignEditor
        key={current.id}
        api={api}
        name={current.name}
        spec={current.spec}
        fonts={fonts}
        setFonts={setFonts}
        onLocked={() => setLocked(true)}
        onClose={() => setEditing(null)}
        onSave={async (name, spec) => {
          const next = await run(() => api.update(current.id, { name, spec }), t('design.saved'));
          return Boolean(next);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6" data-testid="design-section">
      <div>
        <h2 className="font-heading text-xl text-ink">{t('design.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('design.intro')}</p>
      </div>

      <section aria-labelledby="design-groups">
        <h3 id="design-groups" className={label}>
          {t('design.groups.title')}
        </h3>
        <table className="mt-2 w-full text-sm">
          <tbody>
            <tr className="border-b border-line">
              <td className="py-2 pe-3 font-semibold">{t('design.groups.default')}</td>
              <td className="py-2">
                <select
                  aria-label={t('design.groups.default')}
                  className={input}
                  value={s.defaultId ?? ''}
                  onChange={(e) => run(() => api.assign({ defaultId: e.target.value ? Number(e.target.value) : null }), t('design.groups.saved'))}
                >
                  <option value="">{t('design.groups.todayLook')}</option>
                  {live.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
            {DESIGN_GROUPS.map((g) => (
              <tr key={g} className="border-b border-line">
                <td className="py-2 pe-3">{t(GROUP_LABEL[g])}</td>
                <td className="py-2">
                  <select
                    aria-label={t(GROUP_LABEL[g])}
                    className={input}
                    value={s.groups[g] ?? ''}
                    onChange={(e) => run(() => api.assign({ groups: { [g]: e.target.value ? Number(e.target.value) : null } }), t('design.groups.saved'))}
                  >
                    <option value="">{t('design.groups.followDefault')}</option>
                    {live.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="design-list">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="design-list" className={label}>
            {t('design.list.title')}
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btnPrimary}
              onClick={async () => {
                const next = await run(() => api.create(t('design.list.newName'), blankSpec()));
                if (next && 'id' in next) setEditing((next as DesignState & { id: number }).id);
              }}
            >
              {t('design.list.new')}
            </button>
            <label className={`${btnSecondary} cursor-pointer`}>
              {t('design.list.import')}
              <input
                type="file"
                accept=".oldesign,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void importFile(file);
                }}
              />
            </label>
          </div>
        </div>
        {live.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{t('design.list.empty')}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {live.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-semibold text-ink" dir="auto">
                  {d.name}
                  {s.defaultId === d.id && <span className="ms-2 text-xs font-normal text-muted">{t('design.list.isDefault')}</span>}
                </span>
                <span className="flex flex-wrap gap-2">
                  <button type="button" className={btnSecondary} onClick={() => setEditing(d.id)}>
                    {t('design.list.edit')}
                  </button>
                  <button type="button" className={btnSecondary} onClick={() => run(() => api.duplicate(d.id), t('design.list.duplicated'))}>
                    {t('design.list.duplicate')}
                  </button>
                  <a className={btnSecondary} href={api.exportUrl(d.id)} download>
                    {t('design.list.export')}
                  </a>
                  <button type="button" className={btnSecondary} onClick={() => run(() => api.archive(d.id), t('design.list.archived'))}>
                    {t('design.list.archive')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function LockedPanel({ keptDesigns, addon, onCheck }: { keptDesigns: number; addon?: AddonView; onCheck: () => Promise<void> }) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      await onCheck();
    } finally {
      setChecking(false);
    }
  };
  const why = addon?.reason === 'expired' && addon.expiresAt ? t('design.locked.expired', { date: showDate(addon.expiresAt) }) : t('design.locked.off');
  return (
    <div className="flex flex-col gap-3" data-testid="design-locked">
      <h2 className="font-heading text-xl text-ink">{t('design.title')}</h2>
      <p className="text-sm text-ink">{t('design.locked.what')}</p>
      <ul className="list-disc ps-5 text-sm text-muted">
        <li>{t('design.locked.point1')}</li>
        <li>{t('design.locked.point2')}</li>
        <li>{t('design.locked.point3')}</li>
      </ul>
      {keptDesigns > 0 && (
        <p role="note" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-ink">
          {why}
        </p>
      )}
      {keptDesigns === 0 && addon?.reason === 'expired' && addon.expiresAt && (
        <p role="note" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-ink">
          {why}
        </p>
      )}
      <p className="text-sm text-ink">
        {t('design.locked.ask')}{' '}
        <a className="font-semibold text-brand underline" href={DESIGN_CONTACT_URL} target="_blank" rel="noreferrer">
          {t('design.locked.contact')}
        </a>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnSecondary} onClick={() => void check()} disabled={checking}>
          {checking ? t('design.locked.checking') : t('design.locked.check')}
        </button>
        {addon?.checkedAt && <span className="text-xs text-muted">{t('design.locked.lastChecked', { date: showDate(addon.checkedAt) })}</span>}
      </div>
    </div>
  );
}

interface EditorProps {
  api: Api;
  name: string;
  spec: DesignSpec;
  fonts: { library: LibraryFont[]; custom: CustomFont[] };
  setFonts: (f: { library: LibraryFont[]; custom: CustomFont[] }) => void;
  onSave: (name: string, spec: DesignSpec) => Promise<boolean>;
  onClose: () => void;
  onLocked: () => void;
}

function DesignEditor({ api, name: initialName, spec: initialSpec, fonts, setFonts, onSave, onClose, onLocked }: EditorProps) {
  const t = useT();
  const toast = useToast();
  const { locale } = usePreferences();
  const [name, setName] = useState(initialName);
  const [spec, setSpec] = useState<DesignSpec>(initialSpec);
  const [group, setGroup] = useState<DesignGroup>('quotes');
  const [lang, setLang] = useState<'en' | 'he'>(locale === 'he' ? 'he' : 'en');
  const [html, setHtml] = useState('');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const specKey = JSON.stringify(spec);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api
        .preview({ spec, group, lang })
        .then((h) => {
          setHtml(h);
          setPreviewError(null);
        })
        .catch((err) => (isLocked(err) ? onLocked() : setPreviewError(errorMessage(err, t('design.preview.error')))));
    }, 350);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [specKey, group, lang, api]);

  const set = <K extends keyof DesignSpec>(key: K, value: DesignSpec[K]) => setSpec((prev) => ({ ...prev, [key]: value }));

  const families = useMemo(
    () => [
      ...fonts.library.map((f) => ({ id: f.id, name: f.name, weights: f.weights, hebrew: f.hebrew || Boolean(f.hebrewPair), licence: f.licence })),
      ...fonts.custom.map((f) => ({ id: f.family, name: f.name, weights: f.weights.map((w) => w.weight), hebrew: f.hebrew, licence: null as string | null })),
    ],
    [fonts],
  );

  const pdf = async () => {
    setBusy(true);
    try {
      const blob = await api.previewPdf({ spec, group, lang });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      if (isLocked(err)) onLocked();
      else toast.push(errorMessage(err, t('design.preview.pdfError')), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      if (await onSave(name.trim(), spec)) onClose();
    } finally {
      setBusy(false);
    }
  };

  const fontRow = (role: 'heading' | 'body') => {
    const choice = spec.fonts[role];
    const fam = families.find((f) => f.id === choice.family);
    return (
      <div className="flex flex-col gap-1">
        <span className={label}>{t(role === 'heading' ? 'design.fonts.heading' : 'design.fonts.body')}</span>
        <div className="flex gap-2">
          <select
            aria-label={t(role === 'heading' ? 'design.fonts.heading' : 'design.fonts.body')}
            className={input}
            value={choice.family}
            onChange={(e) => set('fonts', { ...spec.fonts, [role]: { ...choice, family: e.target.value } })}
          >
            {families.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('design.fonts.weight')}
            className={`${input} w-auto`}
            value={choice.weight}
            onChange={(e) => set('fonts', { ...spec.fonts, [role]: { ...choice, weight: e.target.value as FontWeightName } })}
          >
            {WEIGHTS.map((w) => (
              <option key={w} value={w}>
                {t(`design.weight.${w}` as MessageKey)}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted" dir="auto">
          {t('design.fonts.sample')}
          {fam && !fam.hebrew ? ` ${t('design.fonts.noHebrew')}` : ''}
          {fam?.licence ? ` · ${fam.licence}` : ''}
        </p>
      </div>
    );
  };

  const color = (key: keyof DesignSpec['colors'], msg: MessageKey) => (
    <label key={key} className="flex items-center justify-between gap-2 text-sm">
      <span>{t(msg)}</span>
      <input type="color" aria-label={t(msg)} value={spec.colors[key]} onChange={(e) => set('colors', { ...spec.colors, [key]: e.target.value })} />
    </label>
  );

  const choice = <T extends string>(msg: MessageKey, value: T, options: T[], onChange: (v: T) => void, optLabel: (v: T) => string) => (
    <label className="block">
      <span className={label}>{t(msg)}</span>
      <select aria-label={t(msg)} className={input} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {optLabel(o)}
          </option>
        ))}
      </select>
    </label>
  );

  const imageInput = (which: 'first' | 'rest', msg: MessageKey) => (
    <label className="block text-sm">
      <span className={label}>{t(msg)}</span>
      <input
        type="file"
        accept="image/png,image/jpeg"
        aria-label={t(msg)}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const ref = await api.uploadImage(file);
            setSpec((prev) => ({ ...prev, background: { ...prev.background, [which]: ref } }));
          } catch (err) {
            if (isLocked(err)) onLocked();
            else toast.push(errorMessage(err, t('design.error')), 'danger');
          }
        }}
      />
      {spec.background[which] && <span className="ms-2 text-xs text-muted">{t('design.background.uploaded')}</span>}
    </label>
  );

  const sizeLabel = (v: 'S' | 'M' | 'L') => t(`design.size.${v}` as MessageKey);

  return (
    <div className="flex flex-col gap-4" data-testid="design-editor">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className="block min-w-[16rem] flex-1">
          <span className={label}>{t('design.editor.name')}</span>
          <input className={input} dir="auto" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="flex gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            {t('design.editor.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !name.trim()} onClick={save}>
            {t('design.editor.save')}
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="font-semibold text-ink">{t('design.section.fonts')}</legend>
            {fontRow('heading')}
            {fontRow('body')}
            <FontUpload api={api} custom={fonts.custom} onUploaded={(custom) => setFonts({ ...fonts, custom })} onLocked={onLocked} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={spec.headings.uppercase} onChange={(e) => set('headings', { ...spec.headings, uppercase: e.target.checked })} />
              {t('design.headings.uppercase')}
            </label>
            {choice('design.headings.spacing', spec.headings.letterSpacing, ['none', 'wide', 'wider'], (v) => set('headings', { ...spec.headings, letterSpacing: v }), (v) => t(`design.spacing.${v}` as MessageKey))}
            {choice('design.headings.size', spec.headings.size, ['S', 'M', 'L'], (v) => set('headings', { ...spec.headings, size: v }), sizeLabel)}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-semibold text-ink">{t('design.section.colors')}</legend>
            {color('accent', 'design.colors.accent')}
            {color('text', 'design.colors.text')}
            {color('muted', 'design.colors.muted')}
            {color('lines', 'design.colors.lines')}
            {color('headerFill', 'design.colors.headerFill')}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-semibold text-ink">{t('design.section.header')}</legend>
            {choice('design.header.logo', spec.header.logo, ['left', 'right', 'center'], (v) => set('header', { ...spec.header, logo: v }), (v) => t(`design.align.${v}` as MessageKey))}
            {choice('design.header.logoSize', spec.header.logoSize, ['S', 'M', 'L'], (v) => set('header', { ...spec.header, logoSize: v }), sizeLabel)}
            {choice('design.header.details', spec.header.details, ['line', 'block'], (v) => set('header', { ...spec.header, details: v }), (v) => t(`design.details.${v}` as MessageKey))}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={spec.header.tagline} onChange={(e) => set('header', { ...spec.header, tagline: e.target.checked })} />
              {t('design.header.tagline')}
            </label>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-semibold text-ink">{t('design.section.background')}</legend>
            {choice('design.background.kind', spec.background.kind, ['none', 'fill', 'panel', 'images'], (v) => set('background', { ...spec.background, kind: v }), (v) => t(`design.background.${v}` as MessageKey))}
            {(spec.background.kind === 'fill' || spec.background.kind === 'panel') && (
              <label className="flex items-center justify-between gap-2 text-sm">
                <span>{t('design.background.fillColor')}</span>
                <input type="color" aria-label={t('design.background.fillColor')} value={spec.background.fill} onChange={(e) => set('background', { ...spec.background, fill: e.target.value })} />
              </label>
            )}
            {spec.background.kind === 'panel' && (
              <label className="flex items-center justify-between gap-2 text-sm">
                <span>{t('design.background.panelColor')}</span>
                <input type="color" aria-label={t('design.background.panelColor')} value={spec.background.panel} onChange={(e) => set('background', { ...spec.background, panel: e.target.value })} />
              </label>
            )}
            {spec.background.kind === 'images' && (
              <>
                {imageInput('first', 'design.background.first')}
                {imageInput('rest', 'design.background.rest')}
                <p className="text-xs text-muted">{t('design.background.imageHint')}</p>
              </>
            )}
            {choice('design.margins', spec.margins, ['normal', 'wide'], (v) => set('margins', v), (v) => t(`design.margins.${v}` as MessageKey))}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-semibold text-ink">{t('design.section.table')}</legend>
            {choice('design.table.style', spec.table, ['ruled', 'striped', 'minimal'], (v) => set('table', v), (v) => t(`design.table.${v}` as MessageKey))}
            {choice('design.totals', spec.totals, ['plain', 'filled'], (v) => set('totals', v), (v) => t(`design.totals.${v}` as MessageKey))}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="font-semibold text-ink">{t('design.section.footer')}</legend>
            <label className="block">
              <span className={label}>{t('design.footer.en')}</span>
              <input className={input} dir="ltr" maxLength={200} value={spec.footer.en} onChange={(e) => set('footer', { ...spec.footer, en: e.target.value })} />
            </label>
            <label className="block">
              <span className={label}>{t('design.footer.he')}</span>
              <input className={input} dir="rtl" maxLength={200} value={spec.footer.he} onChange={(e) => set('footer', { ...spec.footer, he: e.target.value })} />
            </label>
            <p className="text-xs text-muted">{t('design.locked.fixed')}</p>
          </fieldset>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={t('design.preview.group')} className={`${input} w-auto`} value={group} onChange={(e) => setGroup(e.target.value as DesignGroup)}>
              {DESIGN_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {t(GROUP_LABEL[g])}
                </option>
              ))}
            </select>
            <div role="group" aria-label={t('design.preview.language')} className="flex gap-1">
              {(['en', 'he'] as const).map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} className={lang === l ? btnPrimary : btnSecondary} onClick={() => setLang(l)}>
                  {t(`design.preview.lang.${l}` as MessageKey)}
                </button>
              ))}
            </div>
            <button type="button" className={btnSecondary} disabled={busy} onClick={pdf}>
              {t('design.preview.pdf')}
            </button>
          </div>
          {previewError && <p className="text-sm text-danger">{previewError}</p>}
          <iframe title={t('design.preview.title')} data-testid="design-preview" sandbox="" srcDoc={html} className="h-[42rem] w-full rounded-md border border-line bg-white" />
        </div>
      </div>
    </div>
  );
}

function FontUpload({ api, custom, onUploaded, onLocked }: { api: Api; custom: CustomFont[]; onUploaded: (c: CustomFont[]) => void; onLocked: () => void }) {
  const t = useT();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [weight, setWeight] = useState<FontWeightName>('regular');
  const [family, setFamily] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" className={`${btnSecondary} self-start`} onClick={() => setOpen(true)}>
        {t('design.fonts.upload')}
      </button>
    );
  }
  const send = async () => {
    if (!file) return;
    try {
      const res = await api.uploadFont(file, name.trim() || file.name, weight, family || null);
      onUploaded(res.custom);
      setResult(res.message);
      setFile(null);
    } catch (err) {
      if (isLocked(err)) onLocked();
      else toast.push(errorMessage(err, t('design.error')), 'danger');
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line p-2" data-testid="font-upload">
      <label className="block">
        <span className={label}>{t('design.fonts.uploadAddTo')}</span>
        <select className={input} value={family} onChange={(e) => setFamily(e.target.value)}>
          <option value="">{t('design.fonts.uploadNew')}</option>
          {custom.map((c) => (
            <option key={c.family} value={c.family}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {!family && (
        <label className="block">
          <span className={label}>{t('design.fonts.uploadName')}</span>
          <input className={input} dir="auto" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <label className="block">
        <span className={label}>{t('design.fonts.weight')}</span>
        <select className={input} value={weight} onChange={(e) => setWeight(e.target.value as FontWeightName)}>
          {WEIGHTS.map((w) => (
            <option key={w} value={w}>
              {t(`design.weight.${w}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      <input type="file" aria-label={t('design.fonts.uploadFile')} accept=".woff2,.woff,.ttf,.otf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <p className="text-xs text-muted">{t('design.fonts.licenceLine')}</p>
      {result && (
        <p role="status" className="text-sm text-ink">
          {result}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} disabled={!file} onClick={send}>
          {t('design.fonts.uploadSend')}
        </button>
        <button type="button" className={btnSecondary} onClick={() => setOpen(false)}>
          {t('design.editor.close')}
        </button>
      </div>
    </div>
  );
}
