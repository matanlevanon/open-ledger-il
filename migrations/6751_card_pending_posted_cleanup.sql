-- R75: one line per card charge. Before R75 a charge stayed twice: the pending line and the posted
-- line Financy sent under a new id when the card bill posted. This keeps one line per pair.
-- A pair: two CARD lines of one business, same account, day, amount, currency and description
-- (letter case and outer spaces ignored), one pending (value_on empty or equal to the day) and one
-- posted (value_on set to another day), and no other line with the same values. Groups of three or
-- more and lines without a partner are left alone.
-- Kept: the matched or added line when only one side is matched or added, otherwise the posted one.
-- The kept line carries the posted id and dates. A status on the removed line moves to a kept line
-- that has none. Every removed id goes to bank_transaction_aliases.
CREATE TABLE r75_card_pairs (
  pending_id INTEGER PRIMARY KEY,
  posted_id INTEGER NOT NULL,
  business_id INTEGER NOT NULL,
  pending_financy_id TEXT NOT NULL,
  posted_financy_id TEXT NOT NULL,
  posted_value_on TEXT,
  posted_description TEXT,
  posted_merchant TEXT,
  keep_id INTEGER NOT NULL,
  drop_id INTEGER NOT NULL
);

INSERT INTO r75_card_pairs (pending_id, posted_id, business_id, pending_financy_id, posted_financy_id, posted_value_on, posted_description, posted_merchant, keep_id, drop_id)
SELECT p.id, q.id, p.business_id, p.financy_id, q.financy_id, q.value_on, q.description, q.merchant,
  CASE WHEN p.match_status IN ('matched', 'added') AND q.match_status NOT IN ('matched', 'added') THEN p.id ELSE q.id END,
  CASE WHEN p.match_status IN ('matched', 'added') AND q.match_status NOT IN ('matched', 'added') THEN q.id ELSE p.id END
FROM bank_transactions p
JOIN bank_transactions q
  ON q.business_id = p.business_id AND q.id <> p.id AND q.kind = 'CARD'
 AND q.account_financy_id IS p.account_financy_id AND q.booked_on = p.booked_on
 AND q.amount_minor = p.amount_minor AND q.currency = p.currency
 AND lower(trim(coalesce(q.description, ''))) = lower(trim(coalesce(p.description, '')))
 AND q.value_on IS NOT NULL AND q.value_on <> q.booked_on
WHERE p.kind = 'CARD' AND (p.value_on IS NULL OR p.value_on = p.booked_on)
  AND (SELECT COUNT(*) FROM bank_transactions g
       WHERE g.business_id = p.business_id AND g.kind = 'CARD' AND g.account_financy_id IS p.account_financy_id
         AND g.booked_on = p.booked_on AND g.amount_minor = p.amount_minor AND g.currency = p.currency
         AND lower(trim(coalesce(g.description, ''))) = lower(trim(coalesce(p.description, '')))) = 2;

UPDATE bank_transactions SET
  match_status = (SELECT d.match_status FROM r75_card_pairs x JOIN bank_transactions d ON d.id = x.drop_id WHERE x.keep_id = bank_transactions.id),
  matched_expense_id = (SELECT d.matched_expense_id FROM r75_card_pairs x JOIN bank_transactions d ON d.id = x.drop_id WHERE x.keep_id = bank_transactions.id),
  matched_document_id = (SELECT d.matched_document_id FROM r75_card_pairs x JOIN bank_transactions d ON d.id = x.drop_id WHERE x.keep_id = bank_transactions.id)
WHERE match_status = 'unmatched'
  AND id IN (SELECT x.keep_id FROM r75_card_pairs x JOIN bank_transactions d ON d.id = x.drop_id WHERE d.match_status <> 'unmatched');

DELETE FROM bank_transactions WHERE id IN (SELECT drop_id FROM r75_card_pairs);

UPDATE bank_transactions SET
  financy_id = (SELECT x.posted_financy_id FROM r75_card_pairs x WHERE x.keep_id = bank_transactions.id),
  value_on = (SELECT x.posted_value_on FROM r75_card_pairs x WHERE x.keep_id = bank_transactions.id),
  description = (SELECT x.posted_description FROM r75_card_pairs x WHERE x.keep_id = bank_transactions.id),
  merchant = (SELECT x.posted_merchant FROM r75_card_pairs x WHERE x.keep_id = bank_transactions.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (SELECT keep_id FROM r75_card_pairs WHERE keep_id = pending_id);

INSERT OR IGNORE INTO bank_transaction_aliases (business_id, financy_id, row_id)
SELECT business_id, pending_financy_id, keep_id FROM r75_card_pairs;

DROP TABLE r75_card_pairs;
