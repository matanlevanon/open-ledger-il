import { useState } from 'react';
import { ApiError } from '../api/client';
import { useT } from '../i18n';
import { useToast } from './Toast';

/**
 * R57: Every Add has a Delete. One button for every list: a confirm that names the item, then the
 * delete. When the server answers 409 `in_use`, the button shows why and offers Switch off instead,
 * when the screen has one. The check runs on the server, never only here.
 */
export interface DeleteButtonProps {
  /** The item's name, in the confirm and the toast. */
  name: string;
  onDelete: () => Promise<unknown>;
  /** After a delete, so the list reloads or the page leaves. The switch off reloads in its own call. */
  onDone?: () => void;
  /** The safe option when something uses the item. Omit when the screen has none. */
  onSwitchOff?: () => Promise<unknown>;
  className?: string;
  testId?: string;
  /** The button's word. Default: Delete. */
  label?: string;
}

export function DeleteButton({ name, onDelete, onDone, onSwitchOff, className, testId, label }: DeleteButtonProps) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [inUse, setInUse] = useState<string | null>(null);

  const run = async () => {
    if (!window.confirm(t('delete.confirm', { name }))) return;
    setBusy(true);
    try {
      await onDelete();
      toast.push(t('delete.done', { name }), 'success');
      onDone?.();
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'in_use' || err.code === 'brand_in_use' || err.status === 409)) setInUse(err.message);
      else toast.push(err instanceof Error ? err.message : t('delete.error'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const switchOff = async () => {
    if (!onSwitchOff) return;
    setBusy(true);
    try {
      await onSwitchOff();
      setInUse(null);
      toast.push(t('delete.switchedOff', { name }), 'success');
    } catch (err) {
      toast.push(err instanceof Error ? err.message : t('delete.error'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid={testId}>
      <button type="button" className={className ? `${className} !border-danger !text-danger hover:!bg-tile-red` : 'text-sm text-danger hover:underline disabled:opacity-50'} disabled={busy} aria-label={label ? `${label}: ${name}` : t('delete.label', { name })} onClick={() => void run()}>
        {label ?? t('delete.button')}
      </button>
      {inUse && (
        <span role="alert" className="text-xs text-muted">
          {inUse}
          {onSwitchOff && (
            <>
              {' '}
              <button type="button" className="text-brand hover:underline" disabled={busy} onClick={() => void switchOff()}>
                {t('delete.switchOff')}
              </button>
            </>
          )}
        </span>
      )}
    </span>
  );
}
