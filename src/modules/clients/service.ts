import { type AuditActor, actorBiz, auditStatement } from '../../core/audit';
import { all, first, nowIso, stmt, transaction, type SqlValue } from '../../core/db';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { deleteOrRefuse, ref } from '../../core/deletion';
import { clientBalances, openDemands } from '../documents/balances';
import { uploadService } from '../import';
import { manualConsentDetail, manualConsentStatement } from '../sending/consent';
import { assertMethodIdsExist } from '../payment-methods/service';
import { brandByName, brandsCondition, unmatchedGroupWarning } from './brand-match';
import { hasClientName, NO_NAME_MESSAGE, type ClientInput, type ClientPatch, type ConsentInput, type ContactInput } from './schemas';

export interface ClientRow {
  id: number;
  name_en: string;
  name_he: string | null;
  company_id: string | null;
  vat_number: string | null;
  country: string;
  foreign_resident: number;
  currency: string;
  client_copy_lang: 'en' | 'bilingual';
  email: string | null;
  cc_emails: string | null;
  phone: string | null;
  address_en: string | null;
  address_he: string | null;
  city: string | null;
  postal_code: string | null;
  notes: string | null;
  /** R45, R55: a client group no brand matched. Read only by the Settings, Brands panel. */
  client_group: string | null;
  payment_instructions: string | null;
  /** R28: 1 sends automatic payment and signing reminders, 0 sends none. */
  auto_reminders: number;
  /** R28 task 11: JSON array of payment_methods.id, NULL when the client has no default. */
  default_payment_method_ids: string | null;
  archived_at: string | null;
  /** R18 task 6, replacing archived_at as the field the app reads: default active. */
  active: number;
  /** R53: the client's home brand. NULL: the default brand. New items for the client start with it. */
  brand_id?: number | null;
  created_at: string;
  updated_at: string;
}

export interface ContactRow {
  id: number;
  client_id: number;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  is_primary: number;
}

/** Input field to column. Order matters for INSERT. */
const COLUMNS: [keyof ClientInput, keyof ClientRow][] = [
  ['nameEn', 'name_en'],
  ['nameHe', 'name_he'],
  ['companyId', 'company_id'],
  ['vatNumber', 'vat_number'],
  ['country', 'country'],
  ['foreignResident', 'foreign_resident'],
  ['currency', 'currency'],
  ['clientCopyLang', 'client_copy_lang'],
  ['email', 'email'],
  ['ccEmails', 'cc_emails'],
  ['phone', 'phone'],
  ['addressEn', 'address_en'],
  ['city', 'city'],
  ['postalCode', 'postal_code'],
  ['notes', 'notes'],
  ['paymentInstructions', 'payment_instructions'],
  ['autoReminders', 'auto_reminders'],
  ['defaultPaymentMethodIds', 'default_payment_method_ids'],
];

/** R53: a turned-on brand of this business. Another business's brand reads as not found. */
async function homeBrand(db: D1Database, brandId: number, businessId: number): Promise<number> {
  const row = await first<{ active: number }>(db, 'SELECT active FROM brands WHERE id = ? AND business_id = ?', brandId, businessId);
  if (!row) throw new NotFoundError('Brand', brandId);
  if (row.active !== 1) throw new ValidationError('This brand is turned off.');
  return brandId;
}

/** R24: a client of another business reads as not found. */
export async function getClient(db: D1Database, id: number, businessId: number): Promise<ClientRow> {
  const row = await first<ClientRow>(db, 'SELECT * FROM clients WHERE id = ? AND business_id = ?', id, businessId);
  if (!row) throw new NotFoundError('Client', id);
  return row;
}

export async function listClients(db: D1Database, q: { q?: string; active: '0' | '1' | 'all'; brand?: number; brands?: number[] }, today: string, businessId: number) {
  const where: string[] = ['business_id = ?'];
  const params: (string | number)[] = [businessId];
  // R53: a client with no home brand belongs to the default brand.
  if (q.brand !== undefined) {
    const brand = await first<{ is_default: number }>(db, 'SELECT is_default FROM brands WHERE id = ? AND business_id = ?', q.brand, businessId);
    if (!brand) throw new NotFoundError('Brand', q.brand);
    where.push(brand.is_default === 1 ? '(brand_id IS NULL OR brand_id = ?)' : 'brand_id = ?');
    params.push(q.brand);
  }
  // R55: clients of any of these brands. Empty: every brand.
  const inBrands = await brandsCondition(db, businessId, q.brands ?? []);
  if (inBrands) {
    where.push(inBrands.sql);
    params.push(...inBrands.params);
  }
  if (q.active === '1') where.push('active = 1');
  if (q.active === '0') where.push('active = 0');
  if (q.q) {
    where.push('(name_en LIKE ? OR name_he LIKE ? OR company_id LIKE ? OR email LIKE ?)');
    const like = `%${q.q.replace(/[%_]/g, '')}%`;
    params.push(like, like, like, like);
  }
  const rows = await all<ClientRow>(
    db,
    // R19: a client may have only a Hebrew name; sort by the resolved display name (name_en,
    // falling back to name_he), not by name_en alone, so a Hebrew-only client is not stuck at
    // the top under an empty string.
    `SELECT * FROM clients WHERE ${where.join(' AND ')}
     ORDER BY COALESCE(NULLIF(name_en, ''), name_he) COLLATE NOCASE`,
    ...params,
  );
  const balances = await clientBalances(db, businessId);
  const overdue = new Map<number, Record<string, number>>();
  for (const d of await openDemands(db, businessId)) {
    if (d.client_id === null || !d.due_date || d.due_date >= today) continue;
    const t = overdue.get(d.client_id) ?? {};
    t[d.currency] = (t[d.currency] ?? 0) + d.remaining_minor;
    overdue.set(d.client_id, t);
  }
  return rows.map((r) => ({ ...r, balances: balances.get(r.id) ?? {}, overdue: overdue.get(r.id) ?? {} }));
}

/**
 * R55: the client groups no brand matched, with how many clients each, for the Settings, Brands
 * panel. The only reader of client_group.
 */
export async function listClientGroups(db: D1Database, businessId: number): Promise<{ name: string; count: number }[]> {
  return all<{ name: string; count: number }>(
    db,
    'SELECT client_group AS name, COUNT(*) AS count FROM clients WHERE business_id = ? AND client_group IS NOT NULL GROUP BY client_group COLLATE NOCASE ORDER BY client_group COLLATE NOCASE',
    businessId,
  );
}

async function groupClientCount(db: D1Database, businessId: number, group: string): Promise<number> {
  const row = await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM clients WHERE business_id = ? AND client_group = ? COLLATE NOCASE', businessId, group);
  if (!row || row.n === 0) throw new NotFoundError('Client group', group);
  return row.n;
}

/** R55: every client of a group moves to a brand, and the group is gone. Returns how many moved. */
export async function moveGroupToBrand(db: D1Database, actor: AuditActor, group: string, brandId: number): Promise<number> {
  const businessId = actorBiz(actor);
  const n = await groupClientCount(db, businessId, group);
  await homeBrand(db, brandId, businessId);
  await transaction(db, [
    stmt(
      db,
      'UPDATE clients SET brand_id = ?, client_group = NULL, updated_at = ? WHERE business_id = ? AND client_group = ? COLLATE NOCASE',
      brandId,
      nowIso(),
      businessId,
      group,
    ),
    auditStatement(db, actor, 'client.group_to_brand', 'brand', brandId, { group, clients: n }),
  ]);
  return n;
}

/** R55: the group label leaves its clients. Their brand stays. Returns how many lost it. */
export async function dropClientGroup(db: D1Database, actor: AuditActor, group: string): Promise<number> {
  const businessId = actorBiz(actor);
  const n = await groupClientCount(db, businessId, group);
  await transaction(db, [
    stmt(db, 'UPDATE clients SET client_group = NULL, updated_at = ? WHERE business_id = ? AND client_group = ? COLLATE NOCASE', nowIso(), businessId, group),
    auditStatement(db, actor, 'client.group_drop', 'client', null, { group, clients: n }),
  ]);
  return n;
}

export async function clientDetail(db: D1Database, id: number, businessId: number) {
  const client = await getClient(db, id, businessId);
  const contacts = await all<ContactRow>(db, 'SELECT * FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, id', id);
  const balances = (await clientBalances(db, businessId)).get(id) ?? {};
  const consent = await manualConsentDetail(db, id);
  // R17 task 7: documents uploaded from another system (SUMIT, Wave, other), labeled by source.
  const externalDocuments = await uploadService.listExternalDocuments(db, { clientId: id }, businessId);
  return { client, contacts, balances, consent, externalDocuments };
}

/** Writes a consent row plus its own audit entry. Called after the client id is known. */
async function writeConsent(db: D1Database, actor: AuditActor, clientId: number, consent: ConsentInput): Promise<void> {
  await transaction(db, [
    manualConsentStatement(db, clientId, consent),
    auditStatement(db, actor, consent.granted ? 'client.consent_grant' : 'client.consent_revoke', 'client', clientId, {
      source: consent.granted ? consent.source : null,
      date: consent.date,
    }),
  ]);
}

/** `clients.name_en` is `NOT NULL`; a missing English name stores '' there, never NULL. */
function columnValue(key: keyof ClientInput, value: SqlValue | boolean | number[] | undefined): SqlValue | boolean {
  // R28: the default payment methods are a JSON array, NULL when empty.
  if (Array.isArray(value)) return value.length > 0 ? JSON.stringify(value) : null;
  return key === 'nameEn' ? value ?? '' : value ?? null;
}

/**
 * R55: a group given on a create or update names a brand by the match rule. An explicit brand wins.
 * A group with no match changes nothing and adds a warning.
 */
async function brandOfGroup(db: D1Database, businessId: number, group: string | null | undefined, warnings?: string[]): Promise<number | null> {
  if (!group) return null;
  const id = await brandByName(db, businessId, group);
  if (id === null) warnings?.push(unmatchedGroupWarning(group));
  return id;
}

export async function createClient(
  db: D1Database,
  actor: AuditActor,
  input: ClientInput,
  consent?: ConsentInput | null,
  warnings?: string[],
): Promise<number> {
  await assertMethodIdsExist(db, input.defaultPaymentMethodIds ?? [], actorBiz(actor));
  const asked = input.brandId ?? (await brandOfGroup(db, actorBiz(actor), input.group, warnings));
  const brandId = asked ? await homeBrand(db, asked, actorBiz(actor)) : null;
  const cols = [...COLUMNS.map(([, col]) => col), 'business_id', 'brand_id'];
  const values = [...COLUMNS.map(([key]) => columnValue(key, input[key])), actorBiz(actor), brandId];
  const results = await transaction(db, [
    stmt(db, `INSERT INTO clients (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...values),
    auditStatement(db, actor, 'client.create', 'client', null, { nameEn: input.nameEn }),
  ]);
  const id = results[0]!.meta.last_row_id;
  if (consent) await writeConsent(db, actor, id, consent);
  return id;
}

export async function updateClient(
  db: D1Database,
  actor: AuditActor,
  id: number,
  patch: ClientPatch,
  consent?: ConsentInput | null,
  warnings?: string[],
): Promise<void> {
  const current = await getClient(db, id, actorBiz(actor));
  const nextNameEn = patch.nameEn !== undefined ? patch.nameEn : current.name_en;
  const nextNameHe = patch.nameHe !== undefined ? patch.nameHe : current.name_he;
  if (!hasClientName({ nameEn: nextNameEn, nameHe: nextNameHe })) throw new ValidationError(NO_NAME_MESSAGE);
  if (patch.defaultPaymentMethodIds) await assertMethodIdsExist(db, patch.defaultPaymentMethodIds, actorBiz(actor));
  const set = COLUMNS.filter(([key]) => patch[key] !== undefined);
  // R55: a group names a brand. An explicit brand wins.
  const fromGroup = patch.brandId === undefined ? await brandOfGroup(db, actorBiz(actor), patch.group, warnings) : null;
  const askedBrand = patch.brandId !== undefined ? patch.brandId : (fromGroup ?? undefined);
  // R53: the home brand, outside COLUMNS so a copy to another business never carries it.
  if (askedBrand !== undefined) {
    const brandId = askedBrand === null ? null : await homeBrand(db, askedBrand, actorBiz(actor));
    await transaction(db, [
      stmt(db, 'UPDATE clients SET brand_id = ?, updated_at = ? WHERE id = ?', brandId, nowIso(), id),
      auditStatement(db, actor, 'client.update', 'client', id, { fields: ['brand_id'], brandId }),
    ]);
  }
  if (set.length > 0) {
    await transaction(db, [
      stmt(
        db,
        `UPDATE clients SET ${set.map(([, col]) => `${col} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
        ...set.map(([key]) => columnValue(key, patch[key])),
        nowIso(),
        id,
      ),
      auditStatement(db, actor, 'client.update', 'client', id, { fields: set.map(([, col]) => col) }),
    ]);
  }
  if (consent) await writeConsent(db, actor, id, consent);
}

/**
 * A client is never deleted, only made not active (R18 task 6, replacing the old archive action).
 * Not-active clients keep all their documents, ledger and reports; they are only hidden from the
 * client picker when creating a document, unless "Show inactive" is ticked.
 */
export async function setActive(db: D1Database, actor: AuditActor, id: number, active: boolean): Promise<void> {
  const client = await getClient(db, id, actorBiz(actor));
  if (active === (client.active === 1)) {
    throw new ConflictError('no_change', active ? 'This client is already active.' : 'This client is already not active.');
  }
  await transaction(db, [
    stmt(db, 'UPDATE clients SET active = ?, updated_at = ? WHERE id = ?', active ? 1 : 0, nowIso(), id),
    auditStatement(db, actor, active ? 'client.activate' : 'client.deactivate', 'client', id),
  ]);
}

const CONTACT_COLUMNS: [keyof ContactInput, keyof ContactRow][] = [
  ['name', 'name'],
  ['role', 'role'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['isPrimary', 'is_primary'],
];

export async function addContact(db: D1Database, actor: AuditActor, clientId: number, input: ContactInput): Promise<number> {
  await getClient(db, clientId, actorBiz(actor));
  const statements = [];
  if (input.isPrimary) statements.push(stmt(db, 'UPDATE client_contacts SET is_primary = 0 WHERE client_id = ?', clientId));
  statements.push(
    stmt(
      db,
      'INSERT INTO client_contacts (client_id, name, role, email, phone, is_primary) VALUES (?, ?, ?, ?, ?, ?)',
      clientId,
      input.name,
      input.role ?? null,
      input.email ?? null,
      input.phone ?? null,
      input.isPrimary,
    ),
  );
  const insertAt = statements.length - 1;
  statements.push(auditStatement(db, actor, 'client.contact_add', 'client', clientId, { name: input.name }));
  const results = await transaction(db, statements);
  return results[insertAt]!.meta.last_row_id;
}

async function getContact(db: D1Database, clientId: number, contactId: number): Promise<ContactRow> {
  const row = await first<ContactRow>(db, 'SELECT * FROM client_contacts WHERE id = ? AND client_id = ?', contactId, clientId);
  if (!row) throw new NotFoundError('Contact', contactId);
  return row;
}

export async function updateContact(
  db: D1Database,
  actor: AuditActor,
  clientId: number,
  contactId: number,
  patch: Partial<ContactInput>,
): Promise<void> {
  await getClient(db, clientId, actorBiz(actor));
  await getContact(db, clientId, contactId);
  const set = CONTACT_COLUMNS.filter(([key]) => patch[key] !== undefined);
  if (set.length === 0) return;
  await transaction(db, [
    ...(patch.isPrimary ? [stmt(db, 'UPDATE client_contacts SET is_primary = 0 WHERE client_id = ?', clientId)] : []),
    stmt(
      db,
      `UPDATE client_contacts SET ${set.map(([, col]) => `${col} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      ...set.map(([key]) => patch[key] ?? null),
      nowIso(),
      contactId,
    ),
    auditStatement(db, actor, 'client.contact_update', 'client', clientId, { contactId }),
  ]);
}

export async function removeContact(db: D1Database, actor: AuditActor, clientId: number, contactId: number): Promise<void> {
  await getClient(db, clientId, actorBiz(actor));
  await getContact(db, clientId, contactId);
  await transaction(db, [
    stmt(db, 'DELETE FROM client_contacts WHERE id = ?', contactId),
    auditStatement(db, actor, 'client.contact_remove', 'client', clientId, { contactId }),
  ]);
}

/**
 * R24 B5: copies one client into another business, on request, one client at a time. Nothing moves
 * between businesses by itself. The copy is a new client with the same details and contacts, and
 * no documents, consent or balance: those belong to the business that issued them.
 */
export async function copyClientToBusiness(db: D1Database, actor: AuditActor, id: number, targetBusinessId: number): Promise<number> {
  const source = await getClient(db, id, actorBiz(actor));
  if (targetBusinessId === actorBiz(actor)) throw new ConflictError('same_business', 'The client is already in this business.');
  const cols = [...COLUMNS.map(([, col]) => col), 'business_id'];
  const values = [...COLUMNS.map(([, col]) => source[col] as SqlValue), targetBusinessId];
  const contacts = await all<ContactRow>(db, 'SELECT * FROM client_contacts WHERE client_id = ? ORDER BY id', id);
  const [inserted] = await transaction(db, [
    stmt(db, `INSERT INTO clients (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...values),
    auditStatement(db, actor, 'client.copy_to_business', 'client', id, { targetBusinessId }),
  ]);
  const copyId = inserted!.meta.last_row_id;
  if (contacts.length > 0) {
    await transaction(
      db,
      contacts.map((ct) =>
        stmt(
          db,
          'INSERT INTO client_contacts (client_id, name, role, email, phone, is_primary) VALUES (?, ?, ?, ?, ?, ?)',
          copyId,
          ct.name,
          ct.role,
          ct.email,
          ct.phone,
          ct.is_primary,
        ),
      ),
    );
  }
  return copyId;
}

/**
 * R57: Delete a client with no documents, contracts or messages, with its contacts, consents and
 * history. A client with records is switched off instead, since those records name the client.
 */
export async function deleteClient(db: D1Database, actor: AuditActor, id: number): Promise<void> {
  const businessId = actorBiz(actor);
  const row = await getClient(db, id, businessId);
  const contacts = await all(db, 'SELECT * FROM client_contacts WHERE client_id = ?', id);
  const consents = await all(db, 'SELECT * FROM client_consents WHERE client_id = ?', id);
  await deleteOrRefuse(db, {
    actor,
    action: 'client.delete',
    entity: 'client',
    id,
    content: { client: row, contacts, consents },
    refs: [
      ref('document/documents', 'SELECT COUNT(*) AS n FROM documents WHERE client_id = ?', id),
      ref('time entry/time entries', 'SELECT COUNT(*) AS n FROM time_entries WHERE client_id = ?', id),
      ref('contract/contracts', 'SELECT COUNT(*) AS n FROM contracts WHERE client_id = ?', id),
      ref('imported document/imported documents', 'SELECT COUNT(*) AS n FROM external_documents WHERE client_id = ?', id),
      ref('sent message/sent messages', 'SELECT COUNT(*) AS n FROM send_log WHERE client_id = ?', id),
      ref('reminder/reminders', 'SELECT COUNT(*) AS n FROM reminder_log WHERE client_id = ?', id),
    ],
    deletes: [
      stmt(db, 'DELETE FROM client_contacts WHERE client_id = ?', id),
      stmt(db, 'DELETE FROM client_consents WHERE client_id = ?', id),
      stmt(db, 'DELETE FROM history WHERE client_id = ?', id),
      stmt(db, 'DELETE FROM clients WHERE id = ? AND business_id = ?', id, businessId),
    ],
  });
}
