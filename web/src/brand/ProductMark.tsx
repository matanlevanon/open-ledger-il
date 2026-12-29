import { useAppName } from '../app/demo';
import { usePreferences } from '../app/preferences';
import { useIdentity } from './identity';
import symbol from './open-ledger-symbol.svg';

/**
 * R61: the product mark at the top of the sidebar. The Open Ledger symbol with the product name.
 * On dark, where the navy symbol would vanish, it shows the app icon instead (BRAND.md).
 * The full logo files wait for the leak-check decision recorded in the private BUILD-RUNS R61.
 */
export function ProductMark({ slim = false }: { slim?: boolean }) {
  useIdentity();
  const appName = useAppName();
  const { theme } = usePreferences();
  return (
    <span className="flex items-center gap-2">
      <img src={theme === 'dark' ? '/icons/favicon-48.png' : symbol} alt="" className="h-7 w-auto" data-testid="product-symbol" />
      <span className={slim ? 'sr-only' : 'text-base font-bold text-brand'}>{appName}</span>
    </span>
  );
}
