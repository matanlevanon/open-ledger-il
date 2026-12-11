-- R73: in PCN874 a sale above this amount before VAT must carry the customer's VAT number
-- (spec 874, Appendix C, note A). The Tax Authority may change it, so it is dated config.
INSERT INTO thresholds (key, amount_minor, currency, effective_from, note)
VALUES ('pcn874_customer_vat', 500000, 'ILS', '2010-01-01', 'PCN874: the customer VAT number is required above this, before VAT');
