-- R56 task 1: a brand is a full business identity. Everything a client sees belongs to a brand:
-- the owner's signature image, payment details and links, the email sender and BCC list, and the
-- message texts. The entity keeps the legal name, tax ID, numbering, tax and the PDF certifying
-- signature. Every printed or sent item reads these through brandProfile() in
-- src/modules/businesses/brand-profile.ts. An empty brand value falls back to the default brand.

ALTER TABLE brands ADD COLUMN signature_r2_key TEXT;
ALTER TABLE brands ADD COLUMN bank_details TEXT;
ALTER TABLE brands ADD COLUMN payment_instructions TEXT;
ALTER TABLE brands ADD COLUMN payment_method_ids TEXT;
ALTER TABLE brands ADD COLUMN payment_link_stripe TEXT;
ALTER TABLE brands ADD COLUMN payment_link_paypal TEXT;
-- The From name, the From address (on a domain the mail service has verified) and Reply-To.
ALTER TABLE brands ADD COLUMN sender_name TEXT;
ALTER TABLE brands ADD COLUMN sender_email TEXT;
ALTER TABLE brands ADD COLUMN reply_to TEXT;
-- Addresses blind-copied on every document email, comma separated.
ALTER TABLE brands ADD COLUMN bcc_emails TEXT;
-- A note each message carries under its standard lines.
ALTER TABLE brands ADD COLUMN text_document_email TEXT;
ALTER TABLE brands ADD COLUMN text_reminder_email TEXT;
ALTER TABLE brands ADD COLUMN text_contract_email TEXT;
ALTER TABLE brands ADD COLUMN text_whatsapp TEXT;

-- Copy: the values the business holds today move to its default brand, so a one-brand business
-- prints and sends exactly as before. Settings keys: business 1 uses the bare key, others b<id>:key.
UPDATE brands SET
  signature_r2_key = (SELECT NULLIF(b.signature_r2_key, '') FROM businesses b WHERE b.id = brands.business_id),
  bank_details = (SELECT NULLIF(b.bank_details, '') FROM businesses b WHERE b.id = brands.business_id),
  payment_instructions = (SELECT NULLIF(b.payment_instructions, '') FROM businesses b WHERE b.id = brands.business_id),
  payment_method_ids = (SELECT NULLIF(b.payment_method_ids, '') FROM businesses b WHERE b.id = brands.business_id),
  payment_link_stripe = COALESCE(
    (SELECT NULLIF(s.value, '') FROM settings s
      WHERE s.key = CASE WHEN brands.business_id = 1 THEN 'sending.stripe_payment_link' ELSE 'b' || brands.business_id || ':sending.stripe_payment_link' END),
    (SELECT NULLIF(b.payment_link_stripe, '') FROM businesses b WHERE b.id = brands.business_id)
  ),
  payment_link_paypal = COALESCE(
    (SELECT NULLIF(s.value, '') FROM settings s
      WHERE s.key = CASE WHEN brands.business_id = 1 THEN 'sending.paypal_payment_link' ELSE 'b' || brands.business_id || ':sending.paypal_payment_link' END),
    (SELECT NULLIF(b.payment_link_paypal, '') FROM businesses b WHERE b.id = brands.business_id)
  ),
  bcc_emails = (SELECT NULLIF(s.value, '') FROM settings s
    WHERE s.key = CASE WHEN brands.business_id = 1 THEN 'sending.cc_emails' ELSE 'b' || brands.business_id || ':sending.cc_emails' END),
  -- Today every email replies to the business email.
  reply_to = (SELECT NULLIF(b.email, '') FROM businesses b WHERE b.id = brands.business_id)
WHERE is_default = 1;
