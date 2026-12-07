import type { ComponentType } from 'react';
import type { Me } from '../api/client';
import type { FeatureRoute } from '../features';
import type { MessageKey } from '../i18n';

/**
 * R51, R52: the paid edition's start up for the web app. Open Ledger has no paid code, so it adds
 * no Settings tab, no screen and nothing to the shared screens. A licensed build overlays this file
 * from MTN's private pro/ folder. main.tsx calls startPro() once, before the first render.
 */

export interface ProSettingsTab {
  key: string;
  label: MessageKey;
  /** The built-in tab it follows. */
  after: string;
  /** R56: a brand-level tab gets the brand Settings is open on. */
  Component: ComponentType<{ brandId?: number | null }>;
  /** Shown only when this says so. Missing: always shown. */
  visible?: (me: Me) => boolean;
  /** R56: 'brand' shows the tab under each brand when the business has more than one. Missing: the entity. */
  level?: 'entity' | 'brand';
}

/** Places in the shared screens where a licensed build adds a piece. */
export interface ProSlots {
  /** Under the top bar, on every screen. */
  'app.banner': ComponentType[];
  /** Items in the business switcher's menu, before Add a business. */
  'switcher.items': ComponentType<{ close: () => void }>[];
  /** Lines in Settings > Updates, under the version. */
  'settings.updates': ComponentType<{ edition?: 'single' | 'firm' }>[];
}

const tabs: ProSettingsTab[] = [];
const slots: ProSlots = { 'app.banner': [], 'switcher.items': [], 'settings.updates': [] };

export function startPro(): void {}

/** The extra Settings tabs. Always empty here. */
export function proSettingsTabs(): readonly ProSettingsTab[] {
  return tabs;
}

/** The pieces a licensed build adds at one place. Always empty here. */
export function proSlot<K extends keyof ProSlots>(name: K): ProSlots[K] {
  return slots[name];
}

/** The extra screens. None here. */
export function proRoutes(): FeatureRoute[] {
  return [];
}
