-- R50 task 1: document designs, a paid add-on. A design is data: a named set of choices per
-- business, validated by src/modules/design/schema.ts. Updates never touch it. No row means every
-- document renders exactly as before.
--
-- document_design_groups: which design each document group uses. design_id NULL, or no row,
-- means the group follows the business default (settings key design.default_id).

CREATE TABLE document_designs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id),
  name TEXT NOT NULL,
  json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at TEXT
);

CREATE INDEX idx_document_designs_business ON document_designs (business_id, archived_at);

CREATE TABLE document_design_groups (
  business_id INTEGER NOT NULL REFERENCES businesses(id),
  group_key TEXT NOT NULL CHECK (group_key IN ('quotes', 'requests', 'tax', 'contracts')),
  design_id INTEGER REFERENCES document_designs(id),
  PRIMARY KEY (business_id, group_key)
);
