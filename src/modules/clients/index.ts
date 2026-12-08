import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { businessIdOf } from '../../core/business';
import { actorFrom } from '../../core/audit';
import { requireFeature, requireRole } from '../../core/auth';
import { todayIsrael } from '../../core/db';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { ModuleDef } from '../../core/module';
import type { AppEnv } from '../../env';
import { clientLedger } from '../documents/balances';
import { createBrand } from '../businesses/service';
import { clientInput, clientListQuery, clientPatch, consentPatch, contactInput, contactPatch, groupActionInput, ledgerQuery } from './schemas';
import {
  addContact,
  clientDetail,
  copyClientToBusiness,
  createClient,
  dropClientGroup,
  getClient,
  listClientGroups,
  listClients,
  moveGroupToBrand,
  removeContact,
  setActive,
  deleteClient,
  updateClient,
  updateContact,
} from './service';

function num(c: Context<AppEnv>, name: string): number {
  const v = Number(c.req.param(name));
  if (!Number.isSafeInteger(v) || v <= 0) throw new NotFoundError(name === 'id' ? 'Client' : 'Contact', c.req.param(name));
  return v;
}

async function body(c: Context<AppEnv>): Promise<unknown> {
  const text = await c.req.text();
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

const copyToBusinessInput = z.object({ businessId: z.number().int().positive() });

export interface ClientsModuleOptions {
  today?: () => string;
}

/** Routes under /api/clients. Reads need the `clients` feature. Writes are owner only. */
export function createClientsModule(options: ClientsModuleOptions = {}): ModuleDef {
  const today = options.today ?? (() => todayIsrael());
  const r = new Hono<AppEnv>();

  r.get('/', requireFeature('clients'), async (c) => {
    const q = clientListQuery.parse(c.req.query());
    return c.json({ clients: await listClients(c.env.DB, q, today(), businessIdOf(c)) });
  });

  // R55: the client groups no brand matched, for the Settings, Brands panel, and its three actions.
  r.get('/groups', requireFeature('clients'), async (c) => c.json({ groups: await listClientGroups(c.env.DB, businessIdOf(c)) }));

  r.post('/groups/move', requireRole('owner'), async (c) => {
    const input = groupActionInput.parse(await body(c));
    if (!input.brandId) throw new ValidationError('Pick a brand.');
    const moved = await moveGroupToBrand(c.env.DB, actorFrom(c), input.group, input.brandId);
    return c.json({ moved, brandId: input.brandId, groups: await listClientGroups(c.env.DB, businessIdOf(c)) });
  });

  r.post('/groups/create-brand', requireRole('owner'), async (c) => {
    const input = groupActionInput.parse(await body(c));
    const brandId = await createBrand(c.env.DB, actorFrom(c), { nameEn: input.group });
    const moved = await moveGroupToBrand(c.env.DB, actorFrom(c), input.group, brandId);
    return c.json({ moved, brandId, groups: await listClientGroups(c.env.DB, businessIdOf(c)) }, 201);
  });

  r.post('/groups/drop', requireRole('owner'), async (c) => {
    const input = groupActionInput.parse(await body(c));
    const dropped = await dropClientGroup(c.env.DB, actorFrom(c), input.group);
    return c.json({ dropped, groups: await listClientGroups(c.env.DB, businessIdOf(c)) });
  });

  r.post('/', requireRole('owner', 'assistant'), async (c) => {
    const raw = await body(c);
    const { consent } = consentPatch.parse(raw);
    const warnings: string[] = [];
    const id = await createClient(c.env.DB, actorFrom(c), clientInput.parse(raw), consent, warnings);
    return c.json({ ...(await clientDetail(c.env.DB, id, businessIdOf(c))), ...(warnings.length ? { warnings } : {}) }, 201);
  });

  r.get('/:id', requireFeature('clients'), async (c) => c.json(await clientDetail(c.env.DB, num(c, 'id'), businessIdOf(c))));

  r.patch('/:id', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    const raw = await body(c);
    const { consent } = consentPatch.parse(raw);
    const warnings: string[] = [];
    await updateClient(c.env.DB, actorFrom(c), id, clientPatch.parse(raw), consent, warnings);
    return c.json({ ...(await clientDetail(c.env.DB, id, businessIdOf(c))), ...(warnings.length ? { warnings } : {}) });
  });

  r.post('/:id/activate', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    await setActive(c.env.DB, actorFrom(c), id, true);
    return c.json(await clientDetail(c.env.DB, id, businessIdOf(c)));
  });

  r.post('/:id/deactivate', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    await setActive(c.env.DB, actorFrom(c), id, false);
    return c.json(await clientDetail(c.env.DB, id, businessIdOf(c)));
  });

  r.delete('/:id', requireRole('owner'), async (c) => {
    await deleteClient(c.env.DB, actorFrom(c), num(c, 'id'));
    return c.json({ deleted: true });
  });

  r.post('/:id/contacts', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    await addContact(c.env.DB, actorFrom(c), id, contactInput.parse(await body(c)));
    return c.json(await clientDetail(c.env.DB, id, businessIdOf(c)), 201);
  });

  r.patch('/:id/contacts/:contactId', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    await updateContact(c.env.DB, actorFrom(c), id, num(c, 'contactId'), contactPatch.parse(await body(c)));
    return c.json(await clientDetail(c.env.DB, id, businessIdOf(c)));
  });

  r.delete('/:id/contacts/:contactId', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    await removeContact(c.env.DB, actorFrom(c), id, num(c, 'contactId'));
    return c.json(await clientDetail(c.env.DB, id, businessIdOf(c)));
  });

  // R24 B5: copy one client into another business this person may issue in. Never automatic.
  r.post('/:id/copy-to-business', requireRole('owner', 'assistant'), async (c) => {
    const id = num(c, 'id');
    const { businessId } = copyToBusinessInput.parse(await body(c));
    const target = c.get('user').businesses.find((b) => b.id === businessId);
    if (!target || target.role === 'accountant') throw new ForbiddenError('You cannot add clients to that business.');
    const copyId = await copyClientToBusiness(c.env.DB, actorFrom(c), id, businessId);
    return c.json({ clientId: copyId, businessId }, 201);
  });

  /** Client book (תוספת ה׳): every document and payment with a running balance per currency. */
  r.get('/:id/ledger', requireFeature('clients'), async (c) => {
    const id = num(c, 'id');
    const client = await getClient(c.env.DB, id, businessIdOf(c));
    const q = ledgerQuery.parse(c.req.query());
    if (q.from && q.to && q.from > q.to) throw new ValidationError('The start date is after the end date.');
    const ledger = await clientLedger(c.env.DB, id, q.from, q.to, true);
    return c.json({ client: { id: client.id, name_en: client.name_en, name_he: client.name_he }, ...ledger });
  });

  return { name: 'clients', basePath: '/clients', routes: r };
}

export const clientsModule = createClientsModule();
