-- R65: PDFs agreed earlier, attached to a contract or work order so the signature covers them.
-- Each attachment is an appendix after the work order and the terms, in list order. A draft adds,
-- renames, reorders and deletes them. Once the contract leaves draft they are locked with it.
CREATE TABLE contract_attachments (
  id INTEGER PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts (id),
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  -- upload: a PDF from the computer. document: the stored PDF of a final document of this Ledger.
  source TEXT NOT NULL CHECK (source IN ('upload', 'document')),
  document_id INTEGER REFERENCES documents (id),
  r2_key TEXT NOT NULL,
  file_name TEXT,
  size_bytes INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  -- SHA-256 of the PDF bytes. Checked again at send and printed on the signature certificate.
  sha256 TEXT NOT NULL,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((source = 'document') = (document_id IS NOT NULL))
);
CREATE INDEX contract_attachments_contract ON contract_attachments (contract_id, position);

CREATE TRIGGER contract_attachments_insert_draft BEFORE INSERT ON contract_attachments
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NOT EXISTS (SELECT 1 FROM contracts WHERE id = NEW.contract_id AND business_id = NEW.business_id);
  SELECT RAISE(ABORT, 'contract_fixed')
  WHERE NOT EXISTS (SELECT 1 FROM contracts WHERE id = NEW.contract_id AND status = 'draft');
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NEW.document_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM documents WHERE id = NEW.document_id AND business_id = NEW.business_id);
END;

CREATE TRIGGER contract_attachments_fixed BEFORE UPDATE ON contract_attachments
BEGIN
  SELECT RAISE(ABORT, 'business_mismatch')
  WHERE NEW.business_id IS NOT OLD.business_id OR NEW.contract_id IS NOT OLD.contract_id;
  SELECT RAISE(ABORT, 'contract_fixed')
  WHERE NOT EXISTS (SELECT 1 FROM contracts WHERE id = OLD.contract_id AND status = 'draft');
END;

CREATE TRIGGER contract_attachments_no_delete BEFORE DELETE ON contract_attachments
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed')
  WHERE NOT EXISTS (SELECT 1 FROM contracts WHERE id = OLD.contract_id AND status = 'draft');
END;

-- A template carries no files. It may carry a reminder line, like "Attach the accepted quote".
ALTER TABLE contract_templates ADD COLUMN attachment_reminder TEXT;
