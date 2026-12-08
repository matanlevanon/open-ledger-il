-- R55 task 1: client groups fold into brands. A client's group names the brand it belongs to.
-- Match rule, the same as src/modules/clients/brand-match.ts: case and spaces ignored, and a group
-- matches a brand when one name starts with the other ("Open Ledger" matches "Open Ledger IL").
-- An exact match wins over a prefix, then the closest length, then the oldest brand. Only turned-on
-- brands match. A match sets the client's brand and clears the group: the group was the owner's own
-- choice, so it wins over the R53 backfill. A group with no matching brand stays in client_group,
-- for the Settings, Brands panel. A later run drops the column.

-- The counts per group, kept as the record of what this migration moved.
CREATE TABLE client_group_brand_log (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL,
  client_group TEXT NOT NULL,
  brand_id INTEGER,
  clients INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE r55_group_match AS
WITH groups AS (
  SELECT business_id, client_group AS name, LOWER(REPLACE(TRIM(client_group), ' ', '')) AS norm, COUNT(*) AS clients
  FROM clients
  WHERE client_group IS NOT NULL AND TRIM(client_group) <> ''
  GROUP BY business_id, client_group
),
names AS (
  SELECT id, business_id, LOWER(REPLACE(TRIM(name_en), ' ', '')) AS norm FROM brands WHERE active = 1 AND TRIM(COALESCE(name_en, '')) <> ''
  UNION ALL
  SELECT id, business_id, LOWER(REPLACE(TRIM(name_he), ' ', '')) AS norm FROM brands WHERE active = 1 AND TRIM(COALESCE(name_he, '')) <> ''
),
ranked AS (
  SELECT g.business_id, g.name, n.id AS brand_id,
    ROW_NUMBER() OVER (
      PARTITION BY g.business_id, g.name
      ORDER BY (n.norm = g.norm) DESC, ABS(length(n.norm) - length(g.norm)), n.id
    ) AS rank
  FROM groups g
  JOIN names n ON n.business_id = g.business_id
    AND (n.norm = g.norm OR substr(n.norm, 1, length(g.norm)) = g.norm OR substr(g.norm, 1, length(n.norm)) = n.norm)
)
SELECT g.business_id, g.name, g.clients, r.brand_id
FROM groups g
LEFT JOIN ranked r ON r.business_id = g.business_id AND r.name = g.name AND r.rank = 1;

INSERT INTO client_group_brand_log (business_id, client_group, brand_id, clients)
SELECT business_id, name, brand_id, clients FROM r55_group_match;

UPDATE clients
SET brand_id = (SELECT m.brand_id FROM r55_group_match m WHERE m.business_id = clients.business_id AND m.name = clients.client_group),
    client_group = NULL
WHERE client_group IS NOT NULL
  AND EXISTS (SELECT 1 FROM r55_group_match m WHERE m.business_id = clients.business_id AND m.name = clients.client_group AND m.brand_id IS NOT NULL);

DROP TABLE r55_group_match;
