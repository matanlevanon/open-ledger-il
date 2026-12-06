-- R50 task 3: the document design a contract was sent with. Snapshot of {id, hash, spec} taken at
-- send, so the sent PDF, the signing page and the signed PDF all use the same look even when the
-- owner edits the design later. NULL: sent before designs, or sent with today's look.

ALTER TABLE contracts ADD COLUMN design_json TEXT;

CREATE TRIGGER contracts_design_fixed BEFORE UPDATE OF design_json ON contracts
WHEN OLD.status <> 'draft' AND NEW.design_json IS NOT OLD.design_json
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed');
END;
