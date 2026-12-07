-- R53 task 1: contracts and work orders print under a brand, like documents (2430_business_scope).
-- contract_templates.brand_id: the brand a template's contracts start with. NULL: the default brand.
-- contracts.brand_id: the brand this contract prints, mails and signs under. Taken from the template
-- (or the client's home brand) when the draft is made, changeable while it is a draft, fixed at send.
-- NULL on every contract made before brands: it prints the default brand, exactly as before.

ALTER TABLE contract_templates ADD COLUMN brand_id INTEGER;
ALTER TABLE contracts ADD COLUMN brand_id INTEGER;

-- A brand of another business is refused, on templates and on contracts.
CREATE TRIGGER contract_templates_brand_insert BEFORE INSERT ON contract_templates
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER contract_templates_brand_update BEFORE UPDATE OF brand_id ON contract_templates
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER contracts_brand_insert BEFORE INSERT ON contracts
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER contracts_brand_update BEFORE UPDATE OF brand_id ON contracts
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

-- Fixed at send, like design_json (4802): the sent PDF, the signing page and the signed PDF keep it.
CREATE TRIGGER contracts_brand_fixed BEFORE UPDATE OF brand_id ON contracts
WHEN OLD.status <> 'draft' AND NEW.brand_id IS NOT OLD.brand_id
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed');
END;
