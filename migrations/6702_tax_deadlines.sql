-- R74: the Tax Authority's deadline calendar. One row per reported month and kind, as published each year.
CREATE TABLE tax_deadlines (
  id INTEGER PRIMARY KEY,
  period TEXT NOT NULL CHECK (length(period) = 6 AND period GLOB '[0-9][0-9][0-9][0-9][01][0-9]'),
  kind TEXT NOT NULL CHECK (kind IN ('vat_periodic', 'vat_detailed', 'income_tax_advance', 'withholding')),
  due_date TEXT NOT NULL,
  source_url TEXT,
  published_on TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (period, kind)
);

-- The legal day of the next month, for a period with no published row. Dated config (CLAUDE.md rule 4).
CREATE TABLE tax_deadline_days (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 28),
  effective_from TEXT NOT NULL,
  UNIQUE (kind, effective_from)
);
INSERT INTO tax_deadline_days (kind, day, effective_from) VALUES
  ('vat_periodic', 15, '2020-01-01'),
  ('income_tax_advance', 15, '2020-01-01'),
  ('withholding', 16, '2020-01-01'),
  ('vat_detailed', 23, '2020-01-01');

-- 1: the business files the detailed report (PCN874). Its periodic report is then due with it.
ALTER TABLE businesses ADD COLUMN vat_detailed_track INTEGER NOT NULL DEFAULT 0 CHECK (vat_detailed_track IN (0, 1));

-- Tax Authority notice of 15.10.2025.
INSERT INTO tax_deadlines (period, kind, due_date, source_url, published_on) VALUES
  ('202601', 'vat_periodic', '2026-02-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202601', 'income_tax_advance', '2026-02-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202601', 'withholding', '2026-02-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202601', 'vat_detailed', '2026-02-23', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202602', 'vat_periodic', '2026-03-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202602', 'income_tax_advance', '2026-03-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202602', 'withholding', '2026-03-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202602', 'vat_detailed', '2026-03-26', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202603', 'vat_periodic', '2026-04-27', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202603', 'income_tax_advance', '2026-04-27', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202603', 'withholding', '2026-04-27', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202603', 'vat_detailed', '2026-04-27', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202604', 'vat_periodic', '2026-05-18', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202604', 'income_tax_advance', '2026-05-18', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202604', 'withholding', '2026-05-18', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202604', 'vat_detailed', '2026-05-26', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202605', 'vat_periodic', '2026-06-15', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202605', 'income_tax_advance', '2026-06-15', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202605', 'withholding', '2026-06-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202605', 'vat_detailed', '2026-06-23', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202606', 'vat_periodic', '2026-07-15', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202606', 'income_tax_advance', '2026-07-15', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202606', 'withholding', '2026-07-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202606', 'vat_detailed', '2026-07-27', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202607', 'vat_periodic', '2026-08-17', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202607', 'income_tax_advance', '2026-08-17', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202607', 'withholding', '2026-08-17', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202607', 'vat_detailed', '2026-08-24', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202608', 'vat_periodic', '2026-09-24', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202608', 'income_tax_advance', '2026-09-24', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202608', 'withholding', '2026-09-24', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202608', 'vat_detailed', '2026-09-24', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202609', 'vat_periodic', '2026-10-19', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202609', 'income_tax_advance', '2026-10-19', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202609', 'withholding', '2026-10-19', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202609', 'vat_detailed', '2026-10-26', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202610', 'vat_periodic', '2026-11-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202610', 'income_tax_advance', '2026-11-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202610', 'withholding', '2026-11-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202610', 'vat_detailed', '2026-11-23', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202611', 'vat_periodic', '2026-12-15', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202611', 'income_tax_advance', '2026-12-15', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202611', 'withholding', '2026-12-16', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202611', 'vat_detailed', '2026-12-23', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202612', 'vat_periodic', '2027-01-18', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202612', 'income_tax_advance', '2027-01-18', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202612', 'withholding', '2027-01-18', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15'),
  ('202612', 'vat_detailed', '2027-01-26', 'https://www.gov.il/he/pages/pa151025-2', '2025-10-15');
