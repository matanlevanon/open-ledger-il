-- R54 task 2: each work order service (contract_services) belongs to one brand.
-- The work order scope picker lists the services of the work order's brand only.
-- Its items (contract_service_items) follow the service. NOT NULL holds through triggers, as in
-- 5200: an insert with no brand takes the business's default brand, an update to NULL is refused.

ALTER TABLE contract_services ADD COLUMN brand_id INTEGER;

-- Backfill: every existing work order service goes to its business's default brand.
UPDATE contract_services
SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = contract_services.business_id AND b.is_default = 1)
WHERE brand_id IS NULL;

-- A brand of another business is refused.
CREATE TRIGGER contract_services_brand_insert BEFORE INSERT ON contract_services
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER contract_services_brand_update BEFORE UPDATE OF brand_id ON contract_services
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

-- An insert with no brand takes the default brand of its business.
CREATE TRIGGER contract_services_brand_default AFTER INSERT ON contract_services
WHEN NEW.brand_id IS NULL
BEGIN
  UPDATE contract_services
  SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = NEW.business_id AND b.is_default = 1)
  WHERE id = NEW.id;
END;

-- A work order service never loses its brand.
CREATE TRIGGER contract_services_brand_not_null BEFORE UPDATE OF brand_id ON contract_services
WHEN NEW.brand_id IS NULL AND OLD.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'brand_required');
END;

CREATE INDEX contract_services_business_brand ON contract_services (business_id, brand_id, active, sort_order);
