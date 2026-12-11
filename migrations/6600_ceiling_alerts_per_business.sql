-- R73: one alert per threshold per business and year. The key from 0800 left the business out, so
-- one business's alert stopped every other business from getting the same one. Rows and ids stay.
CREATE TABLE ceiling_alerts_new (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL DEFAULT 1,
  year INTEGER NOT NULL,
  threshold_pct INTEGER NOT NULL CHECK (threshold_pct IN (70, 85, 95, 100)),
  turnover_minor INTEGER NOT NULL,
  limit_minor INTEGER NOT NULL,
  fired_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (business_id, year, threshold_pct)
);
INSERT INTO ceiling_alerts_new (id, business_id, year, threshold_pct, turnover_minor, limit_minor, fired_at)
  SELECT id, business_id, year, threshold_pct, turnover_minor, limit_minor, fired_at FROM ceiling_alerts;
DROP TABLE ceiling_alerts;
ALTER TABLE ceiling_alerts_new RENAME TO ceiling_alerts;
