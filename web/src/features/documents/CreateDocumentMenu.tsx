import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Role } from '../../api/client';
import { useT } from '../../i18n';
import { CREATE_NEW_LABEL_KEYS } from '../../layout/nav';
import { type DocType, docsApi } from './api';
import { newDocumentPath, offeredDocumentTypes } from './format';
import { Card, PageTitle } from './ui';

/**
 * R77: the document types a user may start, in the order of the current legal mode (R19 task 7).
 * One list for the sidebar's Create new, the dashboard's Create document and the type picker.
 */
export function useOfferedDocumentTypes(enabled = true): DocType[] {
  const [types, setTypes] = useState<DocType[] | null>(null);
  useEffect(() => {
    if (!enabled || types !== null) return;
    let live = true;
    docsApi
      .types()
      .then((res) => live && setTypes(res.types))
      .catch(() => live && setTypes([]));
    return () => {
      live = false;
    };
  }, [enabled, types]);
  return offeredDocumentTypes(types ?? []);
}

function useTypeLabel() {
  const t = useT();
  return (ty: DocType) => (CREATE_NEW_LABEL_KEYS[ty.code] ? t(CREATE_NEW_LABEL_KEYS[ty.code]!) : ty.name_en);
}

/** Who may create documents: issuing is on and the user is not the accountant. */
export function canCreateDocuments(role: Role | undefined, issuing: boolean): boolean {
  return issuing && role !== 'accountant';
}

interface CreateDocumentMenuProps {
  role: Role | undefined;
  issuing: boolean;
  label: string;
  buttonClassName: string;
  /** stretch: the menu is as wide as the button (sidebar). end: it hangs under the button's end edge (dashboard). */
  align?: 'stretch' | 'end';
  /** The slim menu strip: a plus sign, with the label for screen readers. The list stays closed. */
  slim?: boolean;
  onNavigate?: () => void;
}

/**
 * R77: a button that opens the list of document types. Enter or Space opens it, the arrows move,
 * Escape closes it and returns focus to the button, a click outside closes it.
 */
export function CreateDocumentMenu({ role, issuing, label, buttonClassName, align = 'stretch', slim = false, onNavigate }: CreateDocumentMenuProps) {
  const allowed = canCreateDocuments(role, issuing);
  const items = useOfferedDocumentTypes(allowed);
  const typeLabel = useTypeLabel();
  const [open, setOpen] = useState(false);
  const [focusFirst, setFocusFirst] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLAnchorElement | null)[]>([]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (slim) setOpen(false);
  }, [slim]);

  useEffect(() => {
    if (!open) return;
    const onMouse = (e: globalThis.MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', onMouse);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onMouse);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Opened from the keyboard: focus moves to the first type once the list is there.
  useEffect(() => {
    if (open && focusFirst && items.length > 0) {
      itemRefs.current[0]?.focus();
      setFocusFirst(false);
    }
  }, [open, focusFirst, items.length]);

  if (!allowed) return null;

  const onButtonClick = (e: MouseEvent<HTMLButtonElement>) => {
    // detail 0: the click came from Enter or Space.
    if (!open && e.detail === 0) setFocusFirst(true);
    setOpen((o) => !o);
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setFocusFirst(true);
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const links = itemRefs.current.filter((el): el is HTMLAnchorElement => el !== null);
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    const move = (to: number) => {
      e.preventDefault();
      links[(to + links.length) % links.length]?.focus();
    };
    if (e.key === 'ArrowDown') move(at + 1);
    else if (e.key === 'ArrowUp') move(at - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(links.length - 1);
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className="relative" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onButtonClick}
        onKeyDown={onButtonKey}
      >
        {slim ? (
          <>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="mx-auto">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span className="sr-only">{label}</span>
          </>
        ) : (
          label
        )}
      </button>
      {open && !slim && (
        <ul
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={`absolute z-20 mt-2 rounded-card border border-line bg-canvas p-1 text-start shadow-card ${align === 'end' ? 'end-0 min-w-[14rem]' : 'start-0 end-0'}`}
        >
          {items.map((ty, i) => (
            <li key={ty.code} role="none">
              <Link
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                role="menuitem"
                to={newDocumentPath(ty.code)}
                className="block rounded-md px-3 py-3 text-sm text-ink hover:bg-surface focus:bg-surface focus:outline-none md:py-2"
                onClick={() => {
                  setOpen(false);
                  onNavigate?.();
                }}
              >
                {typeLabel(ty)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** R77: /income/documents/new with no type asks which document to create. It never assumes a receipt. */
export function ChooseDocumentType() {
  const t = useT();
  const items = useOfferedDocumentTypes();
  const typeLabel = useTypeLabel();
  return (
    <section aria-labelledby="page-title" className="mx-auto max-w-3xl">
      <PageTitle>{t('documents.chooseType.title')}</PageTitle>
      <Card>
        <p className="text-sm text-muted">{t('documents.chooseType.body')}</p>
        <ul className="mt-3 flex flex-col gap-1" aria-label={t('documents.chooseType.title')}>
          {items.map((ty) => (
            <li key={ty.code}>
              <Link to={newDocumentPath(ty.code)} className="block rounded-control px-3 py-2 text-sm font-semibold text-brand hover:bg-surface">
                {typeLabel(ty)}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
