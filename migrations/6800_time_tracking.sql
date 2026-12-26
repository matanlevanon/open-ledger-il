-- R84: time tracking.
-- time_entries           one piece of work: who, for which client, which hourly service, how long.
--                        minutes is the exact time and never changes when billing rounds.
--                        billed_* are set when the entry goes on a document and cleared when it reopens.
-- time_timers            the running timer. The primary key keeps it to one per person.
-- client_service_rates   an hourly rate for one client. Without a row the service's own price counts.
-- time_reminders         the end of day email, per person and business. No row means off.
-- document_timesheets    whether the timesheet PDF goes out with the document.

CREATE TABLE time_entries (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  user_id INTEGER NOT NULL REFERENCES users (id),
  client_id INTEGER NOT NULL REFERENCES clients (id),
  item_id INTEGER NOT NULL REFERENCES items (id),
  work_date TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  note TEXT,
  billable INTEGER NOT NULL DEFAULT 1 CHECK (billable IN (0, 1)),
  started_at TEXT,
  ended_at TEXT,
  billed_document_id INTEGER REFERENCES documents (id) ON DELETE SET NULL,
  billed_minutes INTEGER,
  billed_rate_minor INTEGER,
  demo_session_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX time_entries_by_day ON time_entries (business_id, user_id, work_date);
CREATE INDEX time_entries_by_client ON time_entries (business_id, client_id, work_date);
CREATE INDEX time_entries_by_document ON time_entries (billed_document_id) WHERE billed_document_id IS NOT NULL;
CREATE INDEX time_entries_demo_session ON time_entries (demo_session_id) WHERE demo_session_id IS NOT NULL;

CREATE TABLE time_timers (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  client_id INTEGER NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  note TEXT,
  billable INTEGER NOT NULL DEFAULT 1 CHECK (billable IN (0, 1)),
  started_at TEXT NOT NULL
);

CREATE TABLE client_service_rates (
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  client_id INTEGER NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  rate_minor INTEGER NOT NULL CHECK (rate_minor >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (client_id, item_id)
);

CREATE TABLE time_reminders (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses (id),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  at_time TEXT NOT NULL DEFAULT '18:00',
  -- One digit per day it goes out on, Sunday is 0.
  days TEXT NOT NULL DEFAULT '01234',
  last_sent_on TEXT,
  PRIMARY KEY (user_id, business_id)
);

CREATE TABLE document_timesheets (
  document_id INTEGER PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
  attach INTEGER NOT NULL DEFAULT 1 CHECK (attach IN (0, 1))
);

-- A cancelled document gives its hours back. A revised payment request moves them to the new one
-- before it cancels the old one, so nothing is left here to reopen.
CREATE TRIGGER time_entries_reopen_on_cancel
AFTER UPDATE OF status ON documents
WHEN NEW.status = 'cancelled' AND OLD.status <> 'cancelled'
BEGIN
  UPDATE time_entries SET billed_document_id = NULL, billed_minutes = NULL, billed_rate_minor = NULL WHERE billed_document_id = NEW.id;
END;
