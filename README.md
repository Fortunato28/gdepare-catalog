# GdePare catalog

Shared, open catalog of products for the [GdePare](https://github.com/Fortunato28) expense tracker:
which spending category a product from a shop receipt belongs to. GdePare uses it to categorise
receipts automatically, before asking an AI, so the same product does not need to be looked up again
and again by every user.

## Files

- `v1/products.json` — the catalog. Read by the app via jsDelivr:
  `https://cdn.jsdelivr.net/gh/Fortunato28/gdepare-catalog@main/v1/products.json`
- `collector/` — a small Cloudflare Worker (free tier) where apps anonymously send their
  "product → category" corrections.
- `.github/workflows/update-catalog.yml` — once a day takes the entries enough installs agree on
  and commits them to `v1/products.json`.

## Format (version 1)

```json
{
  "format": 1,
  "updated": "2026-11-29",
  "products": [
    { "name": "dimljeni losos slajs 100g/kom", "gtin": "8600197193183", "category": "groceries.fish_seafood" }
  ]
}
```

- `name` — product name as on the receipt, normalized: Serbian Cyrillic written in Latin, lower case, single spaces.
- `gtin` — barcode, if known.
- `category` — stable category key (`groceries`, `groceries.fish_seafood`, `training.sports_nutrition`, …),
  the same in every app whatever the user calls the category.
- `place` — only when the category depends on where the product was bought: `restaurant`, `fast_food`,
  `cafe`, `delivery` or `bar` (a cola in a restaurant is a restaurant drink, in a shop it is groceries).
  An entry with a `place` applies only to purchases at that kind of place; one without applies to shops.
  The kind of place comes from the shop's name on the phone; the shop's name itself is never sent.

New fields (for example nutrition values) may be added later; apps ignore fields they do not know.
`format` changes only if an existing field changes its meaning.

## News from the developer

`news/v1/messages.json` holds messages shown to every GdePare user (news, important fixes). The app downloads it once a day; nothing is sent.

```json
{"format": 1, "messages": [
  {"id": "2026-11-29-hello", "date": "2026-11-29",
   "title": {"en": "…", "ru": "…", "sr": "…"},
   "text":  {"en": "…", "ru": "…", "sr": "…"},
   "link": "https://…",
   "minVersion": 5, "maxVersion": 9}
]}
```

- `id` must be unique and never reused; a new id means a new notification.
- Serbian is written in Cyrillic (`sr`); the app makes the Latin version. A missing language falls back to `en`.
- `link` (https only), `minVersion` and `maxVersion` (app `versionCode`) are optional.
- To post: add a message to the top of the list, commit, push. Phones pick it up within a day.

## Privacy

Apps send only the normalized product name, its barcode and the category key, with a random install ID
that the collector stores only as a hash. No amounts, shops, dates, names or accounts.
An entry is published when enough different installs agree on it (`MIN_VOTES`, `AGREEMENT` in
`collector/wrangler.toml`); AI answers count the same as a manual correction.

## License

MIT, see [LICENSE](LICENSE).
