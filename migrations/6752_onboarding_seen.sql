-- R75: the onboarding walkthrough. It opens by itself once per business that misses a required
-- step. onboarding_seen_at records that once. onboarding_card_hidden holds the required steps that
-- were open when the owner hid the dashboard's Finish setup card, as a JSON array: the card comes
-- back when a step outside that list opens.
ALTER TABLE businesses ADD COLUMN onboarding_seen_at TEXT;
ALTER TABLE businesses ADD COLUMN onboarding_card_hidden TEXT;
