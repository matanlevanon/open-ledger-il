-- R80 task 4: the expense inbox checks who really sent the mail.
-- inbox_events gains three outcomes:
--   unverified  the sender's domain did not pass SPF or DKIM in the authentication results
--   refused     mail to the plain address while a private inbox address is set
--   capped      over 30 messages an hour, or over 10 attachments in one message
-- SQLite cannot change a CHECK, so the table is rebuilt with its rows.
-- inbox_arrivals counts each message for the hourly cap. Both keep 90 days (daily cron).

CREATE TABLE inbox_events_r80 (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sender TEXT NOT NULL,
  subject TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('expense', 'duplicate', 'ignored', 'confirmation', 'empty', 'off', 'unverified', 'refused', 'capped')),
  expense_id INTEGER REFERENCES expenses (id),
  business_id INTEGER NOT NULL DEFAULT 1
);
INSERT INTO inbox_events_r80 (id, at, sender, subject, outcome, expense_id, business_id)
  SELECT id, at, sender, subject, outcome, expense_id, business_id FROM inbox_events;
DROP TABLE inbox_events;
ALTER TABLE inbox_events_r80 RENAME TO inbox_events;
CREATE INDEX inbox_events_at ON inbox_events (business_id, at);

CREATE TABLE inbox_arrivals (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  business_id INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX inbox_arrivals_at ON inbox_arrivals (business_id, at);
