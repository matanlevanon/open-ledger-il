# Time tracking (R84)

Hours per client, logged live or typed in, billed as one line per service on a payment request draft.

## Data (migration 6800)

- `time_entries`: person, client, hourly service, day, exact minutes, note, billable. `billed_document_id`, `billed_minutes` and `billed_rate_minor` are set while the entry is on a document.
- `time_timers`: the running timer. The primary key is the person, so there is one each, across businesses.
- `client_service_rates`: a client's own hourly rate. Without a row, the price of the service counts.
- `time_reminders`: per person and business. No row means off.
- `document_timesheets`: whether the timesheet goes out with the document's email.

## Rules

- A service can be tracked only when its unit is Hour. The unit is locked while hours on it are open.
- A timer entry belongs to the Israeli day it started. It saves at least 1 minute and at most 24 hours. The start and end times stay on the entry.
- Billing groups by client, brand and currency. Rounding is per entry, up, and never touches the logged minutes.
- Billed entries are locked. The guard is in the SQL (`billed_document_id IS NULL`), not only in the code before it.
- Hours reopen when the draft is deleted (foreign key), the document is cancelled (trigger), or its credits reach its total (`hours-lock.ts`, inside the finalize batch). Credits on the receipt or invoice made from the document count. A revised payment request takes its hours along in the same batch.
- Cancelling a credit does not lock the hours again.
- The reminder runs on the 15-minute cron. It is claimed for the day before it is sent, so overlapping runs send one.

## Access

`time` is a feature for owners and assistants. An accountant never has it. Billing needs `issue_documents`. Rates and rounding are owner only. Hours by client needs `reports` and `income_documents`, and names people only to an owner.

In the public demo a visitor logs private entries. Billing, rates and settings are refused.
