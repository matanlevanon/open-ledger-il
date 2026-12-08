-- R60: a work order with included terms prints the work order first, then the terms.
-- Contracts sent before this migration keep the order of the PDF they were sent with: the
-- column is 0 on every existing row, and the send sets it to 1. Fixed once a contract leaves draft.
ALTER TABLE contracts ADD COLUMN work_order_first INTEGER NOT NULL DEFAULT 0 CHECK (work_order_first IN (0, 1));

CREATE TRIGGER contracts_work_order_first_fixed BEFORE UPDATE OF work_order_first ON contracts
WHEN OLD.status <> 'draft' AND NEW.work_order_first IS NOT OLD.work_order_first
BEGIN
  SELECT RAISE(ABORT, 'contract_fixed');
END;
