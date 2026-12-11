-- R73: a gift given abroad has its own yearly cap per recipient. 1972 Regulations, reg 2(4).
ALTER TABLE expenses ADD COLUMN gift_abroad INTEGER NOT NULL DEFAULT 0 CHECK (gift_abroad IN (0, 1));
