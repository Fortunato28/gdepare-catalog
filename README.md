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

New fields (for example nutrition values) may be added later; apps ignore fields they do not know.
`format` changes only if an existing field changes its meaning.

## Privacy

Apps send only the normalized product name, its barcode and the category key, with a random install ID
that the collector stores only as a hash. No amounts, shops, dates, names or accounts.
An entry is published when enough different installs agree on it (`MIN_VOTES`, `AGREEMENT` in
`collector/wrangler.toml`); AI answers count half of a manual correction.

## License

MIT, see [LICENSE](LICENSE).
