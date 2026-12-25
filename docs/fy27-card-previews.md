# Local FY27 report cards

Run from a clean, committed checkout. Use Node 22.13+ with `npm ci`, Python 3.10+ with `playwright` and `tqdm`, and `python -m playwright install chromium --only-shell`. Leave localhost:5173 free (the tile service permits localhost). Chromium needs WebGL and access to the SCIMaP and CARTO map services.

```sh
# Use the checked-in card data. This does NOT check private CSVs.
python scripts/preview_fy27.py --current --output /tmp/fy27-current --keys AL AL-01 AK-00 DC-98

# Rebuild from a flat snapshot directory. Omit --keys for all matching cards.
python scripts/preview_fy27.py --source /path/to/snapshot --output /tmp/fy27-rebuilt
```

Each run needs a **new directory outside the checkout**. The programs never upload or switch versions. The command exits **1** for any partial selection, data gaps, mismatches or failures, even if the requested examples render. Invalid arguments exit 2. Exit 0 means every map card rendered without issues. A `stale` entry alone does not fail the run: it describes the checked-in card, not the rebuilt preview. A successful run is not approval to publish. Don't chain the review command with `&&` after a partial run.

The eight source files are `NIH_budget27_{state,cong}.csv`, `NSF_budget27_{state,cong}.csv`, `top5inst_budg27_{state,cong}.csv` and `NSF_budget27_{state,cong}_top5inst.csv`. Use both levels from one release matching the checkout's FY27 tables. The preview runs the original generator against temporary files. It starts from NIH rows, uses the FY26 card bounds for the same congressional districts, preserves CSV names, sums repeated institution names and takes the top three per agency by economic loss. The NIA, NCI and NIAID placeholders remain zero. The standalone generator still writes to `src/data` and defaults absent NSF totals to zero. Preview validation checks the source rows separately so missing totals and invalid institutions are not treated as verified zeros. Use the preview command, not the standalone writer, for review.

## Review

- `manifest.json` records mode, revision, SHA-256 inputs, online JSON and per-card results. `missing` and `mismatches` summarize the preview inventory. `stale` lists checked-in cards differing from a successful CSV rebuild, including institution changes; it is `null` without a source comparison. Malformed files (including duplicate JSON keys) can stop the run before inventory; check `errors` first. The map inventory is independent of `--keys`.
- `data/` contains the two online JSON files used by the isolated Vite build in `site/`. To inspect the interactive routes, run `node_modules/.bin/vite preview --outDir /tmp/fy27-current/site --host localhost --port 5173 --strictPort` and open e.g. `http://localhost:5173/scorecard?stateCode=DC&districtId=98&fiscalYear=fy27`. In this build FY27 downloads resolve locally, never to production. Only successfully rendered examples have verified downloads. Do not deploy this site.
- `site/report-cards-fy27-v2/report-card-KEY.png` is a new capture of the same scorecard, without the surrounding page. Chromium waits for the fonts, logo, idle basemap and target polygon in each Deck layer. Sparse ocean tiles can return 404; inspect `tile_404s` and visually review maps. Live tiles and basemaps are not pinned by the checkout. Visible labels are checked against the inputs and the download button must return the same bytes. Hashes establish artifact identity, not visual quality or live object freshness.
- Compare card economics and jobs to both agencies and totals in the map tables (absolute tolerances $0.01 and 0.0001 jobs). Per-card `warnings` record cosmetic roster differences (spacing, equivalent quote or hyphen characters, or a comma before Jr./Sr.) without excluding the card. Other name or party differences still block the card. No roster values are rewritten. DC uses card `DC-98`, representative `DC-00`; at-large `00` remains `00`. Inventory conflicts are excluded from both online JSON files and capture. Each selected tile feature must also match the table losses and not be marked `no_data`. Float32 values are checked against the range that rounds to the table value. Confirmed conflicts remove affected cards from the final site, JSON and PNGs, including districts using a conflicting state overview. Failed or unselected captures alone leave online data intact without a local download.

Use `map_counts`, `missing` and `mismatches` in the `--current` manifest to review checked-in coverage. At the time of review, 477 of 497 records were eligible before live tile checks, including ten with cosmetic warnings. Ten districts had unresolved roster conflicts; AS, GU, MP, PR and VI lacked both state and district records. These describe local inputs and preview checks, not an audit of live downloads. Coverage, approved inputs and publication remain separate decisions.

Tests: `python -m unittest discover -s scripts -p test_preview_fy27.py`, `node --experimental-strip-types --test scripts/test_card_preview_tile.mjs` and `npm test -- src/lib/scorecard-return.test.tsx`.
