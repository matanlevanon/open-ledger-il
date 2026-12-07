-- R54 task 1: each document line service (items) belongs to one brand.
-- A document line dropdown lists the services of the document's brand only.
-- SQLite cannot add a NOT NULL column without a default, so NOT NULL holds through triggers:
-- an insert with no brand takes the business's default brand, and an update to NULL is refused.

ALTER TABLE items ADD COLUMN brand_id INTEGER;

-- Backfill: every existing service goes to its business's default brand.
UPDATE items
SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = items.business_id AND b.is_default = 1)
WHERE brand_id IS NULL;

-- A brand of another business is refused.
CREATE TRIGGER items_brand_insert BEFORE INSERT ON items
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER items_brand_update BEFORE UPDATE OF brand_id, business_id ON items
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

-- An insert with no brand takes the default brand of its business.
CREATE TRIGGER items_brand_default AFTER INSERT ON items
WHEN NEW.brand_id IS NULL
BEGIN
  UPDATE items
  SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = NEW.business_id AND b.is_default = 1)
  WHERE id = NEW.id;
END;

-- A service never loses its brand.
CREATE TRIGGER items_brand_not_null BEFORE UPDATE OF brand_id ON items
WHEN NEW.brand_id IS NULL AND OLD.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'brand_required');
END;

CREATE INDEX items_business_brand ON items (business_id, brand_id, active, sort_order);
