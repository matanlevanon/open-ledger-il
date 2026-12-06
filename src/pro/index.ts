import type { ModuleDef } from '../core/module';

/**
 * R51: the paid edition's start up. The public Ledger has no paid code, so this returns no
 * modules and leaves the design hooks on their no-op defaults. A licensed build overlays this
 * file from MTN's private pro/ folder. src/modules/index.ts calls it once, at start up.
 */
export function startPro(): ModuleDef[] {
  return [];
}
