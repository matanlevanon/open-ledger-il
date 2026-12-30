import type { ComponentType } from 'react';
import { lazyPage } from '../app/lazyPage';

/**
 * Feature screen registry. Each run replaces its own slot line with one entry, for example
 *   { path: '/clients/*', component: ClientsRoutes },
 * after importing its screen in the matching import slot. Keep the blank lines between slots
 * so parallel PRs merge without conflicts. A registered path replaces the placeholder.
 * Each screen is its own file (`lazyPage`), so opening the app never downloads all of them first.
 */
export interface FeatureRoute {
  /** Router path, relative to the app root. Use a trailing /* for nested routes. */
  path: string;
  component: ComponentType;
}

import { documentsRoutes } from './documents';

const SalaryRoutes = lazyPage(() => import('./salary').then((m) => m.SalaryRoutes));
const DashboardPage = lazyPage(() => import('./dashboard').then((m) => m.DashboardPage));
const QuickPage = lazyPage(() => import('./quick').then((m) => m.QuickPage));
const TimePage = lazyPage(() => import('./time').then((m) => m.TimePage));

const ExpensesRoutes = lazyPage(() => import('./expenses').then((m) => m.ExpensesRoutes));

const ReportsPage = lazyPage(() => import('./reports').then((m) => m.ReportsPage));
const UnifiedFilePage = lazyPage(() => import('./exports/UnifiedFilePage').then((m) => m.UnifiedFilePage));

const AccessPage = lazyPage(() => import('./access').then((m) => m.AccessPage));

const ImportPage = lazyPage(() => import('./import').then((m) => m.ImportPage));

// R11 legal-mode: import { ... } from './legal-mode';

const ItaScreen = lazyPage(() => import('./ita/ItaScreen').then((m) => m.ItaScreen));

const ServicesPage = lazyPage(() => import('./settings/ServicesTab').then((m) => m.ServicesPage));
const SettingsPage = lazyPage(() => import('./settings/SettingsPage').then((m) => m.SettingsPage));
const BusinessDocumentsPage = lazyPage(() => import('./business-documents/BusinessDocumentsPage').then((m) => m.BusinessDocumentsPage));

const ContractsRoutes = lazyPage(() => import('./contracts').then((m) => m.ContractsRoutes));

const AboutPage = lazyPage(() => import('./about/AboutPage').then((m) => m.AboutPage));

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
