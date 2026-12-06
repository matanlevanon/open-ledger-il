-- R50 task 2: fonts a business uploaded for its designs, one row per weight. The files sit in R2
-- under design/fonts/custom-<sha256>/<weight>.<ext>, stored once per content and never
-- overwritten. Deleting a font removes its rows here. The files stay (the bucket is write-once).

CREATE TABLE design_fonts (
  business_id INTEGER NOT NULL REFERENCES businesses(id),
  family TEXT NOT NULL CHECK (family LIKE 'custom-%'),
  name TEXT NOT NULL,
  weight TEXT NOT NULL CHECK (weight IN ('light', 'regular', 'bold')),
  ext TEXT NOT NULL CHECK (ext IN ('woff2', 'woff', 'ttf', 'otf')),
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  hebrew INTEGER NOT NULL DEFAULT 0,
  latin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (business_id, family, weight)
);
