-- R70 task 8b: salary slips (docs/expense-recognition.md). The owner's own salary from an employer.
-- It shows on the dashboard only. No report, export, pack, VAT figure or ceiling reads these tables.
-- Money is ILS minor units. Payslips hold personal data: owner and accountant only.

CREATE TABLE employers (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL DEFAULT 1 REFERENCES businesses(id),
  name TEXT NOT NULL,
  tax_file_number TEXT,
  company_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_employers_business ON employers(business_id);

-- The uploaded files, in R2 like expense files. A table of their own, so the expense file routes never serve one.
CREATE TABLE salary_files (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL DEFAULT 1 REFERENCES businesses(id),
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_salary_files_sha ON salary_files(business_id, sha256);

CREATE TABLE salary_slips (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL DEFAULT 1 REFERENCES businesses(id),
  employer_id INTEGER REFERENCES employers(id),
  -- YYYY-MM. Null until it is known, and for a second slip of one month until the person decides.
  period_month TEXT CHECK (period_month IS NULL OR period_month GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
  file_id INTEGER REFERENCES salary_files(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'filed', 'returned')),
  duplicate_of_id INTEGER REFERENCES salary_slips(id) ON DELETE SET NULL,
  gross_minor INTEGER,
  taxable_minor INTEGER,
  income_tax_minor INTEGER,
  national_insurance_minor INTEGER,
  health_tax_minor INTEGER,
  pension_employee_minor INTEGER,
  study_fund_employee_minor INTEGER,
  other_deductions_minor INTEGER,
  net_minor INTEGER,
  usage_values_minor INTEGER,
  credit_points TEXT,
  ytd_taxable_minor INTEGER,
  ytd_income_tax_minor INTEGER,
  read_status TEXT CHECK (read_status IN ('read', 'failed')),
  extracted_json TEXT,
  notes TEXT,
  reviewed_at TEXT,
  reviewed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (employer_id, period_month)
);
CREATE INDEX idx_salary_slips_business ON salary_slips(business_id, period_month);

-- Form 106, the employer's yearly summary. It replaces the sum of the slips for that employer and year.
CREATE TABLE salary_annual_106 (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL DEFAULT 1 REFERENCES businesses(id),
  employer_id INTEGER REFERENCES employers(id),
  year INTEGER CHECK (year IS NULL OR year BETWEEN 2000 AND 2100),
  file_id INTEGER REFERENCES salary_files(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'filed', 'returned')),
  gross_minor INTEGER,
  taxable_minor INTEGER,
  income_tax_minor INTEGER,
  national_insurance_minor INTEGER,
  health_tax_minor INTEGER,
  pension_employee_minor INTEGER,
  study_fund_employee_minor INTEGER,
  other_deductions_minor INTEGER,
  net_minor INTEGER,
  usage_values_minor INTEGER,
  credit_points TEXT,
  read_status TEXT CHECK (read_status IN ('read', 'failed')),
  extracted_json TEXT,
  notes TEXT,
  reviewed_at TEXT,
  reviewed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (employer_id, year)
);
