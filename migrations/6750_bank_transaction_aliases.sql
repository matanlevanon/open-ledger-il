-- R75: a card charge arrives first as pending, then again under a new Financy id once the card bill
-- posts. The sync moves the pending line to the posted id. The old id stays here, so a later sync
-- that still returns it finds the line it became and never adds it back as a new line.
CREATE TABLE bank_transaction_aliases (
  business_id INTEGER NOT NULL,
  financy_id TEXT NOT NULL,
  row_id INTEGER NOT NULL REFERENCES bank_transactions (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (business_id, financy_id)
);
CREATE INDEX bank_transaction_aliases_by_row ON bank_transaction_aliases (row_id);
