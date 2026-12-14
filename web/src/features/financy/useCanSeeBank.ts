import { useEffect, useState } from 'react';
import { fetchMe } from '../../api/client';

/**
 * R80: bank and card rows are behind the accountant's Bank matches switch. Owners and assistants
 * see them. Until /me answers, the bank links stay hidden.
 */
export function useCanSeeBank(): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    let live = true;
    fetchMe()
      .then((me) => live && setCan(me.role !== 'accountant' || me.features.includes('bank_matches')))
      .catch(() => live && setCan(false));
    return () => {
      live = false;
    };
  }, []);
  return can;
}

/** Reports that show bank or card rows. */
export const BANK_REPORTS = ['bank-vs-books'];
