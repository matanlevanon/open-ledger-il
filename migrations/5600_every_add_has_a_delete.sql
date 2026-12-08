-- R57 task 3: Every Add has a Delete. These triggers refused every delete. They now refuse only the
-- case the law keeps or a record depends on: a template or version behind a contract, a contract
-- once sent with its events and codes, a brand in use or the default brand, a business document
-- confirmed, shared or replaced. Finalized documents, allocations, the audit log and the hash chain keep their
-- triggers as they are.

DROP TRIGGER IF EXISTS contract_templates_no_delete;
CREATE TRIGGER contract_templates_no_delete BEFORE DELETE ON contract_templates
BEGIN
  SELECT RAISE(ABORT, 'in_use')
  WHERE EXISTS (SELECT 1 FROM contracts WHERE template_id = OLD.id OR included_template_id = OLD.id);
END;

DROP TRIGGER IF EXISTS contract_template_versions_no_delete;
CREATE TRIGGER contract_template_versions_no_delete BEFORE DELETE ON contract_template_versions
BEGIN
  SELECT RAISE(ABORT, 'in_use')
  WHERE EXISTS (SELECT 1 FROM contracts WHERE template_id = OLD.template_id OR included_template_id = OLD.template_id);
END;

DROP TRIGGER IF EXISTS contracts_no_delete;
CREATE TRIGGER contracts_no_delete BEFORE DELETE ON contracts
BEGIN
  SELECT RAISE(ABORT, 'append_only') WHERE OLD.status <> 'draft';
END;

DROP TRIGGER IF EXISTS contract_events_no_delete;
CREATE TRIGGER contract_events_no_delete BEFORE DELETE ON contract_events
BEGIN
  SELECT RAISE(ABORT, 'append_only')
  WHERE NOT EXISTS (SELECT 1 FROM contracts WHERE id = OLD.contract_id AND status = 'draft');
END;

DROP TRIGGER IF EXISTS contract_codes_no_delete;
CREATE TRIGGER contract_codes_no_delete BEFORE DELETE ON contract_codes
BEGIN
  SELECT RAISE(ABORT, 'append_only')
  WHERE NOT EXISTS (SELECT 1 FROM contracts WHERE id = OLD.contract_id AND status = 'draft');
END;

DROP TRIGGER IF EXISTS brands_no_delete;
CREATE TRIGGER brands_no_delete BEFORE DELETE ON brands
BEGIN
  SELECT RAISE(ABORT, 'brand_in_use')
  WHERE OLD.is_default = 1
     OR EXISTS (SELECT 1 FROM documents WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM contracts WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM clients WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM items WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM contract_services WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM contract_templates WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM payment_methods WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM document_designs WHERE brand_id = OLD.id)
     OR EXISTS (SELECT 1 FROM client_group_brand_log WHERE brand_id = OLD.id);
END;

DROP TRIGGER IF EXISTS business_documents_no_delete;
CREATE TRIGGER business_documents_no_delete BEFORE DELETE ON business_documents
BEGIN
  SELECT RAISE(ABORT, 'append_only')
  WHERE OLD.confirmed_at IS NOT NULL
     OR EXISTS (SELECT 1 FROM business_document_links WHERE document_id = OLD.id)
     OR EXISTS (SELECT 1 FROM business_documents WHERE replaced_by = OLD.id);
END;
