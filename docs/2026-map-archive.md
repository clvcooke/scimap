# 2026 map archive · 119th Congress

**Not ready to launch.** Leave `VITE_ARCHIVE_2026` unset until storage and the final cutoff are approved. Setting it to `true` at build time adds the 2026 tab to `/insights?tab=archived`. It does not change the gallery, existing 2025 analyses, live routes or embeds. There is no archive-to-live fallback.

**Branch preview only:** Cloudflare Pages builds of `work/scimap-119-archive` show the tab on the [branch preview](https://work-scimap-119-archive.scimap.pages.dev/insights?tab=archived) and its deployment URLs. The labeled preview selects the matching published tile versions directly, including the FY26 outline. It still pins the grant release. This does not verify the permanent copies or enable any other build.

Each expanded 2026 preview links to `/insights/archive/2026/<map>` in a new tab (`baseline`, `grants`, `fy27`, `fy26`, `idc`). These standalone pages use the same visibility gate and snapshot as the inline maps. The map header and About copy are stored in `src/data/archive-2026/pages.json`, not read from changing live CMS pages. ZIP search stays on the archive URL; sharing that URL preserves the snapshot. Unknown maps and disabled archives return a not-found view.

## Candidate snapshot

On 2026-12-18 UTC the public site matched the versions below, the six regional tables and the member roster copied from website revision `bd746bf` into `src/data/archive-2026/`. This is a capture date, **not** the date of every observation or a claim of a refreshed roster. The roster file dates to April 7; the baseline and FY27 table revisions to December 14. The district z0 samples for the four non-grant maps were last modified November 20. Preserve the published values, including any differences between FY27 table names and map member labels.

| Map / live path                | Tile suffix or release                        | Other archived data                                                          | Existing embed selector |
| ------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------- |
| Baseline Funding `/baseline`   | `baseline_baseline-v11`                       | `table_{states,counties,districts}.json` and derived CSV                     | `baseline`              |
| Grant Terminations `/grants`   | `2026-10-23-s01-reviewed-20261118-guam-local` | release tables, derived CSV, institutions, scientific downloads and manifest | `grants`                |
| FY27 `/fy27`                   | `budget27_v7`                                 | `table_fy27_{states,counties,districts}.json` and derived CSV                | `fy27`                  |
| FY26 `/fy26`                   | `budget26_v2`                                 | state tiles also supply **all five** outline layers                          | none in builder         |
| Research infrastructure `/idc` | `idc_v2`                                      | no regional table or CSV on live map                                         | `idc`                   |

The grant selection was verified against the public `/termination-selection.json`: reporting week October 23, data through October 26, manifest created November 18, 2026. [The snapshot](../src/data/archive-2026/snapshot.ts) pins the ID and manifest SHA-256 independently of the session, staging selector and URL previews. The **Archived dataset** label below the grant map identifies the loaded release. For all five maps, the snapshot fixes the color scale domains by geography and agency for both the layer and legend. Retain the whole immutable `https://data.scienceimpacts.org/terminations/releases/<id>/` tree including `tiles/{states,counties,districts}/`. Do not use pending candidates.

## Launch checks

1. Confirm the cutoff with the project owner **before** any district change. Recheck the public assets, selection and release digest. If a later public release is required, review and update the snapshot, dates and tests together before enabling. Never regenerate science to build an archive.
2. Storage owner: preserve all objects under each of the 12 `tiles_<level>_<suffix>/` prefixes at `https://data.scienceimpacts.org/archives/2026/119/` with the same relative keys. Levels are `states`, `counties`, `districts`; suffixes are the four non-grant entries above. These tiles contain the geography and values. Preserve encodings and content types, prevent replacement/deletion, exclude from lifecycle expiry and keep an inventory of keys, byte counts and checksums. Compare every source and destination object, not just sampled tiles. Obtain the storage estimate by summing the source inventories; the public tile endpoint does not provide prefix totals.
3. Verify CORS from the site and preview origins, render all three geographies at multiple zooms (states through z7, others through z9), check territories, labels, member drawers and downloads on desktop and mobile. Test with live data requests blocked and a different `?release=`. Only the archive prefixes and pinned release should supply map data. CARTO/OSM remain the contextual basemap and place labels, not the congressional geometry. Scorecards and live share/embed controls are intentionally not offered inside 2026 maps.
4. Only after approval and testing against the real copies enable the build flag. After launch, leave this snapshot immutable; future live updates must not modify its files or prefixes.
