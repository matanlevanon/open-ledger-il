import { Link } from 'react-router-dom';
import { useT } from '../../i18n';
import { usePendingApprovals } from './Recurring';

/** Recurring documents waiting for approval, with a link to review them. Shown on Quick and the Dashboard. */
export function PendingApprovalsBanner({ className = '' }: { className?: string }) {
  const t = useT();
  const count = usePendingApprovals();
  if (count <= 0) return null;
  return (
    <Link
      to="/income/approvals"
      className={`flex items-center justify-between rounded-card border border-brand bg-surface px-4 py-3 text-sm font-semibold text-ink ${className}`}
    >
      <span>{t('quick.pendingApprovals', { count })}</span>
      <span className="text-brand">{t('quick.review')}</span>
    </Link>
  );
}
