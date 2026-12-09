-- R67: send your own PDF for signature. A contract starts from a template, as before, or from a
-- PDF the owner uploads and places fields on. The PDF lives write-once in the files bucket under
-- business/<id>/contracts/uploads/<sha256>.pdf. Its field layout is JSON on the contract. Both lock
-- once the contract leaves draft.

ALTER TABLE contracts ADD COLUMN source TEXT NOT NULL DEFAULT 'template' CHECK (source IN ('template', 'upload'));
-- What the owner called the uploaded document. 'terms' is stored with kind 'contract'.
ALTER TABLE contracts ADD COLUMN doc_kind TEXT CHECK (doc_kind IS NULL OR doc_kind IN ('contract', 'terms', 'work_order'));
ALTER TABLE contracts ADD COLUMN upload_r2_key TEXT;
ALTER TABLE contracts ADD COLUMN upload_sha256 TEXT;
ALTER TABLE contracts ADD COLUMN upload_file_name TEXT;
ALTER TABLE contracts ADD COLUMN upload_size_bytes INTEGER;
ALTER TABLE contracts ADD COLUMN upload_page_count INTEGER;
-- Each page as shown: [{ "w": points, "h": points }], rotation applied.
ALTER TABLE contracts ADD COLUMN upload_pages_json TEXT;
-- The placed fields: id, kind, page, x, y, w, h as fractions of the page, label, required.
ALTER TABLE contracts ADD COLUMN upload_fields_json TEXT NOT NULL DEFAULT '[]';

-- An upload contract has its PDF from the start. A template contract never has one.
CREATE TRIGGER contracts_upload_insert BEFORE INSERT ON contracts
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed')
  WHERE (NEW.source = 'upload' AND (NEW.upload_r2_key IS NULL OR NEW.upload_sha256 IS NULL OR NEW.doc_kind IS NULL))
     OR (NEW.source = 'template' AND NEW.upload_r2_key IS NOT NULL);
END;

-- The PDF and its fields change only in a draft. Once sent, they are what the client signs.
CREATE TRIGGER contracts_upload_fixed BEFORE UPDATE OF source, doc_kind, upload_r2_key, upload_sha256, upload_file_name, upload_size_bytes, upload_page_count, upload_pages_json, upload_fields_json ON contracts
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed')
  WHERE NEW.source IS NOT OLD.source
     OR (OLD.status <> 'draft' AND (
          NEW.doc_kind IS NOT OLD.doc_kind
       OR NEW.upload_r2_key IS NOT OLD.upload_r2_key
       OR NEW.upload_sha256 IS NOT OLD.upload_sha256
       OR NEW.upload_file_name IS NOT OLD.upload_file_name
       OR NEW.upload_size_bytes IS NOT OLD.upload_size_bytes
       OR NEW.upload_page_count IS NOT OLD.upload_page_count
       OR NEW.upload_pages_json IS NOT OLD.upload_pages_json
       OR NEW.upload_fields_json IS NOT OLD.upload_fields_json));
  SELECT RAISE(ABORT, 'contract_fixed') WHERE NEW.source = 'upload' AND (NEW.upload_r2_key IS NULL OR NEW.upload_sha256 IS NULL);
END;

-- A template is text (as before), a saved PDF with its field layout, or the hidden base template
-- that contracts started from a fresh upload point at. Contracts copy the PDF and the layout, so a
-- later change to a PDF template never reaches a sent contract.
ALTER TABLE contract_templates ADD COLUMN format TEXT NOT NULL DEFAULT 'text' CHECK (format IN ('text', 'pdf', 'pdf_base'));
ALTER TABLE contract_templates ADD COLUMN pdf_r2_key TEXT;
ALTER TABLE contract_templates ADD COLUMN pdf_sha256 TEXT;
ALTER TABLE contract_templates ADD COLUMN pdf_file_name TEXT;
ALTER TABLE contract_templates ADD COLUMN pdf_size_bytes INTEGER;
ALTER TABLE contract_templates ADD COLUMN pdf_page_count INTEGER;
ALTER TABLE contract_templates ADD COLUMN pdf_pages_json TEXT;
ALTER TABLE contract_templates ADD COLUMN pdf_fields_json TEXT;
ALTER TABLE contract_templates ADD COLUMN pdf_doc_kind TEXT CHECK (pdf_doc_kind IS NULL OR pdf_doc_kind IN ('contract', 'terms', 'work_order'));

CREATE TRIGGER contract_templates_format_fixed BEFORE UPDATE OF format ON contract_templates
WHEN NEW.format IS NOT OLD.format
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed');
END;

CREATE TRIGGER contract_templates_pdf_insert BEFORE INSERT ON contract_templates
WHEN NEW.format = 'pdf' AND (NEW.pdf_r2_key IS NULL OR NEW.pdf_sha256 IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed');
END;
