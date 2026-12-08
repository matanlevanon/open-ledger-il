import { dashboardFixture } from './dashboard';
import { documentsFixture } from './documents';
import { meFixture } from './me';
import { expensesByCategoryFixture } from './reports';

/**
 * Fixture registry for VITE_MOCK=1. Keyed by API path (without query string), each entry
 * is a function returning fresh data so a caller can never mutate the shared fixture.
 * Add a line here for every fetcher that should work before the Worker route exists.
 */
export const fixtures: Record<string, () => unknown> = {
  '/me': () => meFixture,
  // R63: localStorage 'mock-attention' = 'none' shows the dashboard with nothing in Attention required.
  '/dashboard': () =>
    typeof localStorage !== 'undefined' && localStorage.getItem('mock-attention') === 'none'
      ? { ...dashboardFixture, attention: { overdueDocuments: 0, expensesToReview: 0 }, expiringDocuments: [] }
      : dashboardFixture,
  '/documents': documentsFixture,
  '/reports/r/expenses-by-category': expensesByCategoryFixture,
};
