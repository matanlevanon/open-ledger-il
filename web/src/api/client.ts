/**
 * API client for the shell.
 *
 * Mock mode: `npm run dev:web:mock` (VITE_MOCK=1) resolves every `apiGet` call from
 * `web/src/api/fixtures` instead of hitting the Worker, so a screen can be built and
 * tested before its API route ships.
 */

import { recall, remember, shareRequest, writeCount } from './remember';

export type Role = 'owner' | 'assistant' | 'accountant';

export interface Me {
  email: string;
  name: string | null;
  role: Role;
  features: string[];
  /** R16 tasks 15/16: null until the person picks one. */
  theme: 'light' | 'dark' | null;
  locale: 'en' | 'he' | null;
  /** Whether this deployment issues documents. Missing reads as on. */
  issuing?: boolean;
  /** R24: the business this session acts on, and every business the person may open. */
  businessId?: number;
  businesses?: { id: number; role: Role }[];
  /** R48: the Ledger edition, and whether this person may take Ledger-wide actions. */
  edition?: 'single' | 'firm';
  ledgerAdmin?: boolean;
  /** R26: present on the public demo only. admin = the sample set opened from /admin. R29: ownKey tags the visitor's own rows. */
  demo?: { admin: boolean; ctaUrl: string; product: string; ownKey?: string | null };
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const MOCK_MODE = import.meta.env.VITE_MOCK === '1';

async function mockGet<T>(path: string): Promise<T> {
  const { fixtures } = await import('./fixtures');
  const key = path.split('?')[0]!;
  const fixture = fixtures[key];
  if (!fixture) throw new ApiError(404, 'not_found', `No mock fixture registered for ${key}.`);
  return structuredClone(fixture()) as T;
}

/**
 * Answers the menu, the top bar and most screens ask for again and again. They change only in
 * Settings, which is a write, so they are asked once a minute at most. Everything else is always asked.
 */
const STEADY = ['/me', '/documents/types', '/businesses', '/businesses/brands', '/firm/menu', '/signing'];
const STEADY_MS = 60_000;

export async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  if (MOCK_MODE) return mockGet<T>(path);
  if (init) return get<T>(path, init);
  const steady = STEADY.includes(path);
  const known = steady ? recall<T>(path, STEADY_MS) : null;
  if (known) return known;
  const before = writeCount();
  const answer = await shareRequest(path, () => get<T>(path));
  if (steady && writeCount() === before) remember(path, answer);
  return answer;
}

async function get<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { ...init, headers: { Accept: 'application/json', ...init?.headers } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body?.error.code ?? 'http_error', body?.error.message ?? 'Request failed.', body?.error.details);
  }
  return (await res.json()) as T;
}

export async function fetchMe(): Promise<Me> {
  const body = await apiGet<{ user: Me }>('/me');
  return body.user;
}
