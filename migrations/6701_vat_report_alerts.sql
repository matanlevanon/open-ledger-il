-- R74: the deadline alerts sent, once each. Kinds: 7d, 3d, due, overdue_<n>, and advance_<kind>.
CREATE TABLE vat_report_alerts (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  period TEXT NOT NULL,
  kind TEXT NOT NULL,
  fired_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (business_id, period, kind)
);

ALTER TABLE businesses ADD COLUMN vat_alerts INTEGER NOT NULL DEFAULT 1 CHECK (vat_alerts IN (0, 1));
ALTER TABLE businesses ADD COLUMN vat_alert_days TEXT NOT NULL DEFAULT '7,3';

-- Income tax advance payments. The assessing officer sets the rate.
ALTER TABLE businesses ADD COLUMN advance_payments INTEGER NOT NULL DEFAULT 0 CHECK (advance_payments IN (0, 1));
ALTER TABLE businesses ADD COLUMN advance_reporting TEXT NOT NULL DEFAULT 'bimonthly' CHECK (advance_reporting IN ('monthly', 'bimonthly'));
ALTER TABLE businesses ADD COLUMN advance_rate_bp INTEGER CHECK (advance_rate_bp IS NULL OR advance_rate_bp BETWEEN 0 AND 10000);
