-- R53 task 2: a client's home brand. New documents, contracts and work orders for the client start
-- with it, and the Clients page filters by it. NULL: the business's default brand.

ALTER TABLE clients ADD COLUMN brand_id INTEGER;

-- A brand of another business is refused.
CREATE TRIGGER clients_brand_insert BEFORE INSERT ON clients
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER clients_brand_update BEFORE UPDATE OF brand_id ON clients
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE INDEX clients_business_brand ON clients (business_id, brand_id);

-- Backfill: the brand used on most of the client's documents and contracts. A document or contract
-- with no brand counts for the default brand. A tie, no items, or the default brand winning leaves
-- NULL, the default brand.
WITH uses AS (
  SELECT d.client_id,
         COALESCE(d.brand_id, (SELECT b.id FROM brands b WHERE b.business_id = d.business_id AND b.is_default = 1)) AS brand_id
  FROM documents d WHERE d.client_id IS NOT NULL
  UNION ALL
  SELECT c.client_id,
         COALESCE(c.brand_id, (SELECT b.id FROM brands b WHERE b.business_id = c.business_id AND b.is_default = 1)) AS brand_id
  FROM contracts c
),
counts AS (
  SELECT client_id, brand_id, COUNT(*) AS n FROM uses WHERE brand_id IS NOT NULL GROUP BY client_id, brand_id
),
tops AS (
  SELECT client_id, MAX(n) AS n FROM counts GROUP BY client_id
),
winners AS (
  SELECT c.client_id, c.brand_id FROM counts c JOIN tops t ON t.client_id = c.client_id AND t.n = c.n
  WHERE (SELECT COUNT(*) FROM counts c2 WHERE c2.client_id = c.client_id AND c2.n = t.n) = 1
)
UPDATE clients
SET brand_id = (
  SELECT w.brand_id FROM winners w JOIN brands b ON b.id = w.brand_id
  WHERE w.client_id = clients.id AND b.business_id = clients.business_id AND b.is_default = 0
)
WHERE id IN (
  SELECT w.client_id FROM winners w JOIN brands b ON b.id = w.brand_id WHERE b.is_default = 0
);
