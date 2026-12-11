-- R75 task 3b: expenses entered by hand, and a series that repeats monthly (home rent paid with
-- post-dated checks). Each month is its own expense. The series row links them and holds the one
-- file they share (the rent contract). file_id has no foreign key: deleting the last month removes
-- the file row, and the series must not stop that.
CREATE TABLE recurring_expense_series (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  supplier_name TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 24),
  start_month TEXT NOT NULL,
  file_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

ALTER TABLE expenses ADD COLUMN recurring_series_id INTEGER REFERENCES recurring_expense_series (id) ON DELETE SET NULL;
-- 1 once a month of a series was changed on its own. Deleting the series keeps those months.
ALTER TABLE expenses ADD COLUMN series_edited INTEGER NOT NULL DEFAULT 0;
CREATE INDEX expenses_by_series ON expenses (recurring_series_id);

CREATE TRIGGER expenses_series_edited
AFTER UPDATE OF supplier_id, category_id, status, document_number, document_date, currency, amount_minor, vat_amount_minor, notes, file_id ON expenses
WHEN OLD.recurring_series_id IS NOT NULL AND NEW.recurring_series_id IS NOT NULL AND OLD.series_edited = 0
BEGIN
  UPDATE expenses SET series_edited = 1 WHERE id = NEW.id;
END;

-- Home rent belongs in the home category. Its rules stay (profile_home).
UPDATE expense_categories SET
  name_en = 'Home: rent, electricity, municipal tax, building fee, internet',
  name_he = 'בית: שכר דירה, חשמל, ארנונה, ועד, אינטרנט',
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE key = 'home_office';
