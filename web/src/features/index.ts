import type { ComponentType } from 'react';

/**
 * Feature screen registry. Each run replaces its own slot line with one entry, for example
 *   { path: '/clients/*', component: ClientsRoutes },
 * after importing its screen in the matching import slot. Keep the blank lines between slots
 * so parallel PRs merge without conflicts. A registered path replaces the placeholder.
 */
export interface FeatureRoute {
  /** Router path, relative to the app root. Use a trailing /* for nested routes. */
  path: string;
  component: ComponentType;
}

import { documentsRoutes } from './documents';

import { SalaryRoutes } from './salary';
import { DashboardPage } from './dashboard';
import { QuickPage } from './quick';
import { TimePage } from './time';

import { ExpensesRoutes } from './expenses';

import { ReportsPage } from './reports';
import { UnifiedFilePage } from './exports/UnifiedFilePage';

import { AccessPage } from './access';

import { ImportPage } from './import';

// R11 legal-mode: import { ... } from './legal-mode';

import { ItaScreen } from './ita/ItaScreen';

import { ServicesPage } from './settings/ServicesTab';
import { SettingsPage } from './settings/SettingsPage';
import { BusinessDocumentsPage } from './business-documents/BusinessDocumentsPage';

import { ContractsRoutes } from './contracts';

import { AboutPage } from './about/AboutPage';

// R48, R52: screens a licensed build adds. None in Open Ledger.
import { proRoutes } from '../pro';

export const featureRoutes: FeatureRoute[] = [
  ...documentsRoutes,
  { path: '/income/salary/*', component: SalaryRoutes },

  { path: '/', component: DashboardPage },
  { path: '/quick', component: QuickPage },
  { path: '/time', component: TimePage },

  { path: '/expenses/*', component: ExpensesRoutes },

  { path: '/reports', component: ReportsPage },
  { path: '/unified-file', component: UnifiedFilePage },

  { path: '/accountant', component: AccessPage },

  { path: '/import', component: ImportPage },

  { path: '/services', component: ServicesPage },

  // R11 legal-mode

  { path: '/ita', component: ItaScreen },

  { path: '/settings', component: SettingsPage },

  ...proRoutes(),

  // R24 Phase C: business documents for the assistant and the accountant (owners also have the Settings tab).
  { path: '/business-documents', component: BusinessDocumentsPage },

  // R25: contracts and work orders. The list lives on the client page, templates in Settings.
  { path: '/contracts/*', component: ContractsRoutes },

  { path: '/about', component: AboutPage },
];
