import { ApiError, type ApiErrorBody, apiGet } from '../../api/client';
import { apiSend } from '../documents/api';

/** R50: /api/design. Shapes follow src/modules/design. */

export const DESIGN_GROUPS = ['quotes', 'requests', 'tax', 'contracts'] as const;
export type DesignGroup = (typeof DESIGN_GROUPS)[number];
export type FontWeightName = 'light' | 'regular' | 'bold';
export interface ImageRef {
  sha256: string;
  type: 'image/png' | 'image/jpeg';
}

export interface DesignSpec {
  version: 1;
  fonts: { heading: { family: string; weight: FontWeightName }; body: { family: string; weight: FontWeightName } };
  headings: { uppercase: boolean; letterSpacing: 'none' | 'wide' | 'wider'; size: 'S' | 'M' | 'L' };
  colors: { accent: string; text: string; muted: string; lines: string; headerFill: string };
  header: { logo: 'left' | 'right' | 'center'; logoSize: 'S' | 'M' | 'L'; details: 'line' | 'block'; tagline: boolean };
  background: { kind: 'none' | 'fill' | 'panel' | 'images'; fill: string; panel: string; first: ImageRef | null; rest: ImageRef | null };
  table: 'ruled' | 'striped' | 'minimal';
  totals: 'plain' | 'filled';
  footer: { en: string; he: string };
  margins: 'normal' | 'wide';
}

export interface DesignView {
  id: number;
  name: string;
  spec: DesignSpec;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface AddonView {
  /** True when Document design is on for this Ledger. */
  on: boolean;
  /** R51: why it is off. none: no grant. not_in_licence: the key lacks it. expired: the grant ran out. invalid: a grant that does not check. */
  reason?: 'on' | 'none' | 'not_in_licence' | 'expired' | 'invalid';
  checkedAt?: string | null;
  expiresAt?: string | null;
  error?: string | null;
}

export interface DesignState {
  designs: DesignView[];
  defaultId: number | null;
  groups: Record<DesignGroup, number | null>;
  addon?: AddonView;
}

export interface LibraryFont {
  id: string;
  name: string;
  category: string;
  weights: FontWeightName[];
  hebrew: boolean;
  latin: boolean;
  hebrewPair: string | null;
  licence: string;
}

export interface CustomFont {
  family: string;
  name: string;
  weights: { weight: FontWeightName; ext: string; sizeBytes: number }[];
  hebrew: boolean;
  latin: boolean;
}

export interface FontUploadResult {
  family: string;
  weight: FontWeightName;
  hebrew: boolean;
  latin: boolean;
  message: string;
  custom: CustomFont[];
}

async function upload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { Accept: 'application/json' }, body: form });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, err?.error.code ?? 'http_error', err?.error.message ?? 'Request failed.', err?.error.details);
  }
  return (await res.json()) as T;
}

async function post(path: string, body: unknown): Promise<Response> {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, err?.error.code ?? 'http_error', err?.error.message ?? 'Request failed.', err?.error.details);
  }
  return res;
}

export interface PreviewRequest {
  spec: DesignSpec;
  group: DesignGroup;
  lang: 'en' | 'he';
}

export const designApi = {
  state: () => apiGet<DesignState>('/design'),
  /** R51: Check again. Asks the licence broker at once. */
  refreshAddons: () => apiSend<{ status: 'ok' | 'no_broker' | 'failed'; error?: string }>('POST', '/addons/refresh'),
  create: (name: string, spec?: DesignSpec) => apiSend<DesignState & { id: number }>('POST', '/design', spec ? { name, spec } : { name }),
  update: (id: number, input: { name?: string; spec?: DesignSpec }) => apiSend<DesignState>('PATCH', `/design/${id}`, input),
  duplicate: (id: number) => apiSend<DesignState & { id: number }>('POST', `/design/${id}/duplicate`),
  archive: (id: number) => apiSend<DesignState>('POST', `/design/${id}/archive`),
  assign: (input: { defaultId?: number | null; groups?: Partial<Record<DesignGroup, number | null>> }) => apiSend<DesignState>('PUT', '/design/assignments', input),
  exportUrl: (id: number) => `/api/design/${id}/export`,
  import: (file: unknown) => apiSend<DesignState & { id: number }>('POST', '/design/import', file),
  fonts: () => apiGet<{ library: LibraryFont[]; custom: CustomFont[] }>('/design/fonts'),
  uploadFont: (file: File, name: string, weight: FontWeightName, family: string | null) => {
    const form = new FormData();
    form.set('file', file);
    form.set('name', name);
    form.set('weight', weight);
    if (family) form.set('family', family);
    return upload<FontUploadResult>('/design/fonts', form);
  },
  uploadImage: (file: File) => {
    const form = new FormData();
    form.set('file', file);
    return upload<ImageRef>('/design/images', form);
  },
  preview: async (req: PreviewRequest) => (await post('/design/preview', req)).text(),
  previewPdf: async (req: PreviewRequest) => (await post('/design/preview/pdf', req)).blob(),
};

/** The look of today's documents. Mirrors defaultSpec() in src/modules/design/schema.ts. */
export function blankSpec(): DesignSpec {
  return {
    version: 1,
    fonts: { heading: { family: 'hanken-grotesk', weight: 'bold' }, body: { family: 'hanken-grotesk', weight: 'regular' } },
    headings: { uppercase: false, letterSpacing: 'none', size: 'M' },
    colors: { accent: '#2a6fdb', text: '#1a1a1a', muted: '#6b7280', lines: '#dde3eb', headerFill: '#ffffff' },
    header: { logo: 'right', logoSize: 'M', details: 'line', tagline: true },
    background: { kind: 'none', fill: '#ffffff', panel: '#ffffff', first: null, rest: null },
    table: 'ruled',
    totals: 'plain',
    footer: { en: '', he: '' },
    margins: 'normal',
  };
}
