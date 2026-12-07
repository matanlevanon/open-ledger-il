-- R56 task 2: document designs (R50) belong to a brand. Each brand has its own designs, its own
-- default design and its own design per document group. A brand with none uses the default
-- brand's. The design code itself is a paid add-on. These tables exist in every Ledger, so a
-- licence added later finds the data in place.

ALTER TABLE document_designs ADD COLUMN brand_id INTEGER;

-- Backfill: every existing design goes to its business's default brand.
UPDATE document_designs
SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = document_designs.business_id AND b.is_default = 1)
WHERE brand_id IS NULL;

CREATE TRIGGER document_designs_brand_insert BEFORE INSERT ON document_designs
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER document_designs_brand_update BEFORE UPDATE OF brand_id, business_id ON document_designs
WHEN NEW.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER document_designs_brand_default AFTER INSERT ON document_designs
WHEN NEW.brand_id IS NULL
BEGIN
  UPDATE document_designs
  SET brand_id = (SELECT b.id FROM brands b WHERE b.business_id = NEW.business_id AND b.is_default = 1)
  WHERE id = NEW.id;
END;

CREATE TRIGGER document_designs_brand_not_null BEFORE UPDATE OF brand_id ON document_designs
WHEN NEW.brand_id IS NULL AND OLD.brand_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'brand_required');
END;

-- The group table, keyed by brand. The 'default' row holds the brand's default design, which
-- lived in the settings key design.default_id before.
CREATE TABLE document_design_brand_groups (
  business_id INTEGER NOT NULL REFERENCES businesses(id),
  brand_id INTEGER NOT NULL REFERENCES brands(id),
  group_key TEXT NOT NULL CHECK (group_key IN ('default', 'quotes', 'requests', 'tax', 'contracts')),
  design_id INTEGER REFERENCES document_designs(id),
  PRIMARY KEY (brand_id, group_key)
);

-- Copy: the groups and the default of each business go to its default brand.
INSERT INTO document_design_brand_groups (business_id, brand_id, group_key, design_id)
SELECT g.business_id, b.id, g.group_key, g.design_id
FROM document_design_groups g
JOIN brands b ON b.business_id = g.business_id AND b.is_default = 1;

INSERT INTO document_design_brand_groups (business_id, brand_id, group_key, design_id)
SELECT b.business_id, b.id, 'default', CAST(s.value AS INTEGER)
FROM brands b
JOIN settings s ON s.key = CASE WHEN b.business_id = 1 THEN 'design.default_id' ELSE 'b' || b.business_id || ':design.default_id' END
WHERE b.is_default = 1
  AND CAST(s.value AS INTEGER) IN (SELECT id FROM document_designs WHERE business_id = b.business_id);

DROP TABLE document_design_groups;
DELETE FROM settings WHERE key = 'design.default_id' OR key LIKE 'b%:design.default_id';

-- A group row names a brand of its business and a design of that brand.
CREATE TRIGGER document_design_brand_groups_check BEFORE INSERT ON document_design_brand_groups
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
  SELECT RAISE(ABORT, 'brand_mismatch')
  WHERE NEW.design_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM document_designs WHERE id = NEW.design_id AND brand_id = NEW.brand_id);
END;

CREATE TRIGGER document_design_brand_groups_check_update BEFORE UPDATE ON document_design_brand_groups
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM brands WHERE id = NEW.brand_id AND business_id = NEW.business_id);
  SELECT RAISE(ABORT, 'brand_mismatch')
  WHERE NEW.design_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM document_designs WHERE id = NEW.design_id AND brand_id = NEW.brand_id);
END;
