-- R56 task 2: each payment method belongs to one brand, as services do (R54, migration 5200).
-- A document lists and prints the payment methods of its own brand only.
-- SQLite cannot add a NOT NULL column without a default, so NOT NULL holds through triggers:
-- an insert with no brand takes the business's default brand, and an update to NULL is refused.

ALTER TABLE payment_methods ADD COLUMN brand_id INTEGER;

-- Backfill: every existing payment method goes to its business's default brand.
UPDATE payment_methods
SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = payment_methods.business_id AND b.is_default = 1)
WHERE brand_id IS NULL;

-- A brand of another business is refused.
CREATE TRIGGER payment_methods_brand_insert BEFORE INSERT ON payment_methods
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER payment_methods_brand_update BEFORE UPDATE OF brand_id, business_id ON payment_methods
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

-- An insert with no brand takes the default brand of its business.
CREATE TRIGGER payment_methods_brand_default AFTER INSERT ON payment_methods
WHEN NEW.brand_id IS NULL
BEGIN
  UPDATE payment_methods
  SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = NEW.business_id AND b.is_default = 1)
  WHERE id = NEW.id;
END;

-- A payment method never loses its brand.
CREATE TRIGGER payment_methods_brand_not_null BEFORE UPDATE OF brand_id ON payment_methods
WHEN NEW.brand_id IS NULL AND OLD.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'brand_required');
END;

CREATE INDEX payment_methods_business_brand ON payment_methods (business_id, brand_id, active, sort_order);
