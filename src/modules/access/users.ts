import { type Context, Hono } from 'hono';
import { actorFrom, auditStatement } from '../../core/audit';
import {
  ACCOUNTANT_FEATURES,
  DEFAULT_ACCOUNTANT_FEATURES,
  isLedgerAdmin,
  requireRole,
  type AccountantFeature,
  type Role,
} from '../../core/auth';
import { businessIdOf } from '../../core/business';
import { all, first, stmt, todayIsrael, transaction } from '../../core/db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { AppEnv } from '../../env';
import { addUserSchema, updateUserSchema } from './schemas';

/**
 * Settings > Users (R23 task 6, R24 Phase B). Access is granted per business: a person holds one
 * role in each business they may open, owner, assistant or accountant. Lists and changes act on
 * the current business. The last owner of a business is never removed or downgraded. Every grant,
 * change and removal is audited. Cloudflare Access is separate: the app cannot add an email
 * there, so each new email comes back with the one line the owner must act on (task 7).
 */

interface MemberRow {
  id: number;
  email: string;
  name: string | null;
  role: Role;
  active: number;
  access_ends_on: string | null;
}

interface FeatureRow {
  user_id: number;
  feature: string;
  enabled: number;
}

export interface UserSummary {
  id: number;
  email: string;
  name: string | null;
  role: Role;
  active: boolean;
  accessEndsOn: string | null;
  features: Record<AccountantFeature, boolean> | null;
  /** Every business this person may open, with the role there. */
  businesses: { id: number; role: Role }[];
  /** R39: the business's only active owner. The screen offers no Remove and no role change. */
  lastOwner?: true;
  /** R48, firm edition: a Ledger admin or firm staff, listed as "Firm team". */
  firmTeam?: true;
}

/** Task 7: the step the owner takes in Cloudflare, since the app cannot add people to Access. */
export const ACCESS_NOTE =
  'Also add this email to your Cloudflare Access policy: Zero Trust > Access > Applications > the ledger app > Policies > Include > Emails.';

function featureMapFor(rows: FeatureRow[], userId: number): Record<AccountantFeature, boolean> {
  const enabled = new Map(rows.filter((r) => r.user_id === userId).map((r) => [r.feature, r.enabled === 1]));
  const out = {} as Record<AccountantFeature, boolean>;
  for (const f of ACCOUNTANT_FEATURES) out[f] = enabled.get(f) ?? DEFAULT_ACCOUNTANT_FEATURES[f];
  return out;
}

/**
 * R48, firm edition: the firm team reaches every business without a row there. They show as
 * "Firm team". A business owner who is not an admin sees no email and no other business.
 */
async function firmTeamOf(db: D1Database, viewerIsAdmin: boolean, exclude: Set<number>): Promise<UserSummary[]> {
  const today = todayIsrael();
  const rows = await all<{ id: number; email: string; name: string | null; active: number; is_ledger_admin: number; role: Role | null }>(
    db,
    `SELECT u.id, u.email, u.name, u.active, u.is_ledger_admin, g.role
       FROM users u LEFT JOIN ledger_grants g ON g.user_id = u.id AND (g.ends_at IS NULL OR g.ends_at >= ?)
      WHERE u.is_ledger_admin = 1 OR g.user_id IS NOT NULL
      ORDER BY u.is_ledger_admin DESC, u.email`,
    today,
  );
  return rows
    .filter((r) => !exclude.has(r.id))
    .map((r) => ({
      id: r.id,
      email: viewerIsAdmin ? r.email : '',
      name: viewerIsAdmin ? r.name : 'Firm team',
      role: r.is_ledger_admin === 1 ? 'owner' : (r.role ?? 'accountant'),
      active: r.active === 1,
      accessEndsOn: null,
      features: null,
      businesses: [],
      firmTeam: true as const,
    }));
}

/** The people of one business, with their role there. */
async function summarize(db: D1Database, businessId: number, firm?: { viewerIsAdmin: boolean }): Promise<UserSummary[]> {
  const members = await all<MemberRow>(
    db,
    `SELECT u.id, u.email, u.name, ub.role, u.active, COALESCE(ub.ends_at, u.access_ends_on) AS access_ends_on
       FROM users u JOIN user_businesses ub ON ub.user_id = u.id AND ub.business_id = ?
      ORDER BY CASE ub.role WHEN 'owner' THEN 0 WHEN 'assistant' THEN 1 ELSE 2 END, u.email`,
    businessId,
  );
  // R80: the switches of this business only.
  const features = await all<FeatureRow>(db, 'SELECT user_id, feature, enabled FROM user_features WHERE business_id = ?', businessId);
  const grants = await all<{ user_id: number; business_id: number; role: Role }>(db, 'SELECT user_id, business_id, role FROM user_businesses ORDER BY business_id');
  const today = todayIsrael();
  const activeOwners = members.filter((u) => u.role === 'owner' && u.active === 1 && (!u.access_ends_on || u.access_ends_on >= today));
  const lastOwnerId = activeOwners.length === 1 ? activeOwners[0]!.id : null;
  const own: UserSummary[] = members.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    active: u.active === 1,
    accessEndsOn: u.access_ends_on,
    features: u.role === 'accountant' ? featureMapFor(features, u.id) : null,
    // R48: in the firm edition a business owner sees only this business, never the others.
    businesses: grants
      .filter((g) => g.user_id === u.id && (!firm || firm.viewerIsAdmin || g.business_id === businessId))
      .map((g) => ({ id: g.business_id, role: g.role })),
    ...(u.id === lastOwnerId ? { lastOwner: true as const } : {}),
  }));
  if (!firm) return own;
  const team = await firmTeamOf(db, firm.viewerIsAdmin, new Set());
  const teamIds = new Set(team.map((t) => t.id));
  // A firm-team member with a row on this business still shows as the firm team, never by email.
  const masked = own.map((u) => (teamIds.has(u.id) ? { ...team.find((t) => t.id === u.id)!, role: u.role } : u));
  const ownIds = new Set(own.map((u) => u.id));
  return [...masked, ...team.filter((t) => !ownIds.has(t.id))];
}

/** R48: the firm-edition view of the user list, or undefined in the single edition. */
function firmView(c: Context<AppEnv>): { viewerIsAdmin: boolean } | undefined {
  return c.get('user').edition === 'firm' ? { viewerIsAdmin: c.get('user').ledgerAdmin === true } : undefined;
}

/** True when this user is firm staff or an admin, so a business owner may not change the account. */
export async function isFirmTeam(db: D1Database, userId: number): Promise<boolean> {
  const row = await first<{ n: number }>(
    db,
    'SELECT COALESCE((SELECT is_ledger_admin FROM users WHERE id = ?), 0) + (SELECT COUNT(*) FROM ledger_grants WHERE user_id = ?) AS n',
    userId,
    userId,
  );
  return (row?.n ?? 0) > 0;
}

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('The user id must be a positive whole number.');
  return id;
}

async function loadMember(db: D1Database, id: number, businessId: number): Promise<MemberRow> {
  const row = await first<MemberRow>(
    db,
    `SELECT u.id, u.email, u.name, ub.role, u.active, u.access_ends_on
       FROM users u JOIN user_businesses ub ON ub.user_id = u.id AND ub.business_id = ? WHERE u.id = ?`,
    businessId,
    id,
  );
  if (!row) throw new NotFoundError('user', id);
  return row;
}

/**
 * The last owner of a business is never removed or downgraded. R39: only an owner who can still
 * sign in counts, an active user whose access has not ended, so a turned-off second owner does
 * not let the only working one go.
 */
async function assertNotLastOwner(db: D1Database, member: MemberRow, businessId: number): Promise<void> {
  if (member.role !== 'owner') return;
  const others = await first<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM user_businesses ub JOIN users u ON u.id = ub.user_id
      WHERE ub.business_id = ? AND ub.role = 'owner' AND ub.user_id != ? AND u.active = 1
        AND (COALESCE(ub.ends_at, u.access_ends_on) IS NULL OR COALESCE(ub.ends_at, u.access_ends_on) >= ?)`,
    businessId,
    member.id,
    todayIsrael(),
  );
  if ((others?.n ?? 0) === 0) throw new ConflictError('last_owner', 'A business must keep at least one owner. Add another owner first.');
}

export const usersRoutes = new Hono<AppEnv>();

usersRoutes.get('/', requireRole('owner'), async (c) => {
  return c.json({ users: await summarize(c.env.DB, businessIdOf(c), firmView(c)), accessNote: ACCESS_NOTE });
});

/**
 * Adds a person to one or more businesses with one role. Without a role, an accountant, as
 * before businesses existed. A person already in the Ledger is added to the businesses named.
 * The owner must own every business named.
 */
usersRoutes.post('/', requireRole('owner'), async (c) => {
  const body = addUserSchema.parse(await c.req.json());
  const db = c.env.DB;
  const user = c.get('user');
  const role: Role = body.role ?? 'accountant';
  const businessIds = body.businessIds ?? [businessIdOf(c)];
  for (const id of businessIds) {
    if (!user.businesses.some((b) => b.id === id && b.role === 'owner')) throw new ForbiddenError('You can only add people to businesses you own.');
  }
  if (role === 'accountant') {
    if (!body.accessEndsOn) throw new ValidationError('An accountant needs an access end date.');
    if (body.accessEndsOn <= todayIsrael()) throw new ValidationError('The access end date must be in the future.');
  }

  const existing = await first<{ id: number }>(db, 'SELECT id FROM users WHERE email = ?', body.email);
  if (existing) {
    const already = await first(
      db,
      `SELECT 1 FROM user_businesses WHERE user_id = ? AND business_id IN (${businessIds.map(() => '?').join(',')})`,
      existing.id,
      ...businessIds,
    );
    if (already) throw new ConflictError('user_exists', 'An account with this email already exists.');
  }

  const features: Record<AccountantFeature, boolean> = { ...DEFAULT_ACCOUNTANT_FEATURES, ...body.features };
  const endsAt = role === 'accountant' ? body.accessEndsOn! : null;
  try {
    await transaction(db, [
      ...(existing
        ? []
        : [
            // users.role is kept for history and only says accountant or not. user_businesses holds the real role.
            stmt(
              db,
              'INSERT INTO users (email, name, role, access_ends_on) VALUES (?, ?, ?, ?)',
              body.email,
              body.name ?? null,
              role === 'accountant' ? 'accountant' : 'owner',
              endsAt,
            ),
          ]),
      ...businessIds.map((businessId) =>
        stmt(
          db,
          `INSERT INTO user_businesses (user_id, business_id, role, granted_by, ends_at)
           SELECT id, ?, ?, ?, ? FROM users WHERE email = ?
           ON CONFLICT (user_id, business_id) DO UPDATE SET role = excluded.role, granted_by = excluded.granted_by, ends_at = excluded.ends_at`,
          businessId,
          role,
          user.id,
          endsAt,
          body.email,
        ),
      ),
      ...(role === 'accountant'
        ? businessIds.flatMap((businessId) =>
            ACCOUNTANT_FEATURES.map((f) =>
              stmt(
                db,
                `INSERT INTO user_features (user_id, business_id, feature, enabled) SELECT id, ?, ?, ? FROM users WHERE email = ?
                 ON CONFLICT (user_id, business_id, feature) DO UPDATE SET enabled = excluded.enabled`,
                businessId,
                f,
                features[f],
                body.email,
              ),
            ),
          )
        : []),
      auditStatement(db, actorFrom(c), 'user.invite', 'user', body.email, {
        name: body.name ?? null,
        role,
        businessIds,
        accessEndsOn: endsAt,
        ...(role === 'accountant' ? { features } : {}),
      }),
    ]);
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      throw new ConflictError('user_exists', 'An account with this email already exists.');
    }
    throw err;
  }

  const created = (await summarize(db, businessIds[0]!, firmView(c))).find((u) => u.email === body.email && !u.firmTeam);
  return c.json({ user: created, accessNote: ACCESS_NOTE }, 201);
});

usersRoutes.patch('/:id', requireRole('owner'), async (c) => {
  const id = parseId(c.req.param('id'));
  const body = updateUserSchema.parse(await c.req.json());
  const db = c.env.DB;
  const businessId = businessIdOf(c);
  const target = await loadMember(db, id, businessId);

  const accountantFields = body.name !== undefined || body.accessEndsOn !== undefined || body.features !== undefined;
  if (body.role === undefined && target.role !== 'accountant') throw new ValidationError('Only an accountant account can be changed here.');
  if (accountantFields && target.role !== 'accountant' && body.role !== 'accountant') {
    throw new ValidationError('Only an accountant has an end date and feature switches.');
  }

  const statements: D1PreparedStatement[] = [];
  if (body.role !== undefined && body.role !== target.role) {
    if (target.role === 'owner') await assertNotLastOwner(db, target, businessId);
    if (body.role === 'accountant' && !body.accessEndsOn && !target.access_ends_on) {
      throw new ValidationError('An accountant needs an access end date.');
    }
    statements.push(stmt(db, 'UPDATE user_businesses SET role = ?, granted_by = ? WHERE user_id = ? AND business_id = ?', body.role, c.get('user').id, id, businessId));
  }
  // R48, R80: the users row is shared by every business the person reaches. An owner who is not a
  // Ledger admin changes only the grant on this business, never the account itself, so the owner
  // of one business can't lock a person out of another.
  const sharedAccount = !isLedgerAdmin(c.get('user'));
  if (sharedAccount && body.accessEndsOn !== undefined) {
    statements.push(stmt(db, 'UPDATE user_businesses SET ends_at = ? WHERE user_id = ? AND business_id = ?', body.accessEndsOn, id, businessId));
  }
  if (body.name !== undefined && !sharedAccount) {
    statements.push(stmt(db, `UPDATE users SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, body.name, id));
  }
  if (body.accessEndsOn !== undefined && !sharedAccount) {
    const reactivate = body.accessEndsOn > todayIsrael();
    statements.push(
      stmt(
        db,
        `UPDATE users SET access_ends_on = ?, active = CASE WHEN ? = 1 THEN 1 ELSE active END,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
        body.accessEndsOn,
        reactivate,
        id,
      ),
      stmt(db, 'UPDATE user_businesses SET ends_at = ? WHERE user_id = ? AND business_id = ?', body.accessEndsOn, id, businessId),
    );
  }
  if (body.features) {
    for (const [feature, enabled] of Object.entries(body.features)) {
      statements.push(
        stmt(
          db,
          `INSERT INTO user_features (user_id, business_id, feature, enabled) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, business_id, feature) DO UPDATE SET enabled = excluded.enabled, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
          id,
          businessId,
          feature,
          enabled,
        ),
      );
    }
  }
  statements.push(auditStatement(db, actorFrom(c), body.role !== undefined ? 'user.role_change' : 'user.update', 'user', target.email, body));
  await transaction(db, statements);

  const updated = (await summarize(db, businessId, firmView(c))).find((u) => u.id === id && !u.firmTeam);
  return c.json({ user: updated });
});

/**
 * Removes a person from the current business. A person left with no business at all loses the
 * account: an accountant row is deleted as before, anyone with history in the books is turned off.
 */
usersRoutes.delete('/:id', requireRole('owner'), async (c) => {
  const id = parseId(c.req.param('id'));
  const db = c.env.DB;
  const businessId = businessIdOf(c);
  const target = await loadMember(db, id, businessId);
  if (target.role === 'owner') await assertNotLastOwner(db, target, businessId);
  const features = await all<FeatureRow>(db, 'SELECT user_id, feature, enabled FROM user_features WHERE user_id = ? AND business_id = ?', id, businessId);
  const others = await first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM user_businesses WHERE user_id = ? AND business_id != ?', id, businessId);
  // R48: firm staff and admins keep their account when they leave one business.
  const last = (others?.n ?? 0) === 0 && !(await isFirmTeam(db, id));

  await transaction(db, [
    auditStatement(db, actorFrom(c), 'user.revoke', 'user', target.email, {
      role: target.role,
      businessId,
      accessEndsOn: target.access_ends_on,
      ...(target.role === 'accountant' ? { features: featureMapFor(features, id) } : {}),
    }),
    stmt(db, 'DELETE FROM user_businesses WHERE user_id = ? AND business_id = ?', id, businessId),
    stmt(db, 'DELETE FROM user_features WHERE user_id = ? AND business_id = ?', id, businessId),
    ...(last && target.role === 'accountant'
      ? [stmt(db, 'DELETE FROM user_features WHERE user_id = ?', id), stmt(db, `DELETE FROM users WHERE id = ? AND role = 'accountant' AND NOT EXISTS (SELECT 1 FROM time_entries WHERE user_id = users.id)`, id)]
      : last
        ? [stmt(db, "UPDATE users SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", id)]
        : []),
  ]);

  return c.body(null, 204);
});
