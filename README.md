# Token Launch Radar

Entry for the make.fun competition **token-radar-01** — "Build the best token launch radar" ($1,325 total, 10 paid places).

- Submitted: 2026-12-08 (submission id `01a25343-7d33-7239-b21b-f88082bfa6e0`)
- Board: 226 rows, ranked by implied value. Top: #1 Steakhouse Financial, $539,510,917.
- Model: each category's multiple is the median market-cap/TVL of the token-bearing protocols in that category, computed from the snapshot at run time — no protocol is special-cased.

## What's here

- `main.ts` — builds `board.json` from the sealed snapshot and writes the dossier.
- `lib/model.ts` — the radar model (implied value + farm plan).
- `dashboard/` — the offline static dashboard (ranked board, filters, per-protocol detail, Live-token tab).
- `vendor/makefun-board.ts` — kit library used to build the dossier.
- `LICENSE` — MIT.

## Note on screenshots

The entry's 3 screenshots (board, detail, filtered — 1280×900 PNG) live in the submission bundle, not in this repo, because the push path used here is text-only and cannot carry binary files.
