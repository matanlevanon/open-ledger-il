-- Recurring: the service period each copy names. 'previous_month', 'current_month' or 'next_month',
-- counted from the copy's date. Each line of the copy ends with "for November 2026" / "עבור נובמבר 2026".
-- Null: the lines stay as in the template.
ALTER TABLE recurring_schedules ADD COLUMN service_period TEXT
  CHECK (service_period IS NULL OR service_period IN ('previous_month', 'current_month', 'next_month'));
