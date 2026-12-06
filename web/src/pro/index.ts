import type { ComponentType } from 'react';
import type { MessageKey } from '../i18n';

/**
 * R51: the paid edition's start up for the web app. The public Ledger has no paid code, so it
 * adds no Settings tab. A licensed build overlays this file from MTN's private pro/ folder.
 * main.tsx calls startPro() once, before the first render.
 */

export interface ProSettingsTab {
  key: string;
  label: MessageKey;
  /** The built-in tab it follows. */
  after: string;
  Component: ComponentType;
}

const tabs: ProSettingsTab[] = [];

export function startPro(): void {}

/** The extra Settings tabs. Always empty here. */
export function proSettingsTabs(): readonly ProSettingsTab[] {
  return tabs;
}
