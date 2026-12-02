-- One vote per app install per product: "this product belongs to this category".
-- Only a hash of the random install ID is stored; no names of people, no amounts, no shops, no dates of purchase.
CREATE TABLE IF NOT EXISTS votes (
  install TEXT NOT NULL,          -- SHA-256 of the app's random install ID
  name TEXT NOT NULL,             -- normalized product name (Latin, lower case)
  place TEXT NOT NULL DEFAULT '', -- kind of place it was bought at: '' (a shop), restaurant, fast_food, cafe, delivery, bar
  gtin TEXT,                      -- barcode, if the receipt had one
  category TEXT NOT NULL,         -- stable category key, e.g. groceries.fish_seafood
  origin TEXT NOT NULL,           -- manual | ai
  updated_at INTEGER NOT NULL,
  net TEXT,                       -- keyed hash of the sender's network (HMAC of the IP with a secret); the IP is never stored
  PRIMARY KEY (install, name, place)
);
CREATE INDEX IF NOT EXISTS votes_name ON votes (name);

-- Daily limits against spam: per install, and per network (install = "net:<hash>").
CREATE TABLE IF NOT EXISTS quota (
  install TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (install, day)
);
