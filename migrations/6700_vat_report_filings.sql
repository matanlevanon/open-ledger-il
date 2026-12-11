-- R74: a periodic VAT report the owner marked as filed, with the figures as filed.
CREATE TABLE vat_report_filings (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  period TEXT NOT NULL CHECK (length(period) = 6),
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  -- JSON: the report's figures on the day it was filed.
  figures TEXT NOT NULL,
  reference TEXT,
  filed_on TEXT NOT NULL,
  filed_by INTEGER REFERENCES users (id),
  payment_minor INTEGER CHECK (payment_minor IS NULL OR payment_minor >= 0),
  file_key TEXT,
  file_name TEXT,
  file_type TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (business_id, period)
);
