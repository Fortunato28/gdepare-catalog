-- 2026-12-02: votes get the kind of place (a cola in a restaurant vs in a shop). The two votes that
-- existed for restaurant products came from a restaurant receipt.
CREATE TABLE votes_new (
  install TEXT NOT NULL,
  name TEXT NOT NULL,
  place TEXT NOT NULL DEFAULT '',
  gtin TEXT,
  category TEXT NOT NULL,
  origin TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  net TEXT,
  PRIMARY KEY (install, name, place)
);
INSERT INTO votes_new (install, name, place, gtin, category, origin, updated_at, net)
  SELECT install, name,
    CASE WHEN category = 'cafes_restaurants.fast_food' THEN 'fast_food'
         WHEN category = 'cafes_restaurants.coffee' THEN 'cafe'
         WHEN category = 'cafes_restaurants.food_delivery' THEN 'delivery'
         WHEN category LIKE 'entertainment.bars%' THEN 'bar'
         WHEN category LIKE 'cafes_restaurants.%' THEN 'restaurant'
         ELSE '' END,
    gtin, category, origin, updated_at, net FROM votes;
DROP TABLE votes;
ALTER TABLE votes_new RENAME TO votes;
CREATE INDEX IF NOT EXISTS votes_name ON votes (name);
