-- R80 task 6: owners stay inside their own business.
-- 1. An accountant's feature switches belong to one business. The owner of business B changes
--    only B's switches. Each existing row is copied to every business the person belongs to, so
--    nobody gains or loses a switch today. Rows of people with no business left are dropped.
--    business_id defaults to 1, the business every single-business Ledger has.
-- 2. The first owner of business 1 becomes a Ledger admin. Once the businesses of a Ledger have
--    different owners, Ledger-wide actions need users.is_ledger_admin.

CREATE TABLE user_features_r80 (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL DEFAULT 1 REFERENCES businesses (id),
  feature TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, business_id, feature)
);

INSERT INTO user_features_r80 (user_id, business_id, feature, enabled, updated_at)
SELECT f.user_id, ub.business_id, f.feature, f.enabled, f.updated_at
  FROM user_features f JOIN user_businesses ub ON ub.user_id = f.user_id;

DROP TABLE user_features;
ALTER TABLE user_features_r80 RENAME TO user_features;

UPDATE users SET is_ledger_admin = 1
 WHERE id = (
   SELECT user_id FROM user_businesses
    WHERE business_id = 1 AND role = 'owner'
    ORDER BY granted_at, user_id LIMIT 1
 );
