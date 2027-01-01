# Termination release selection

The grants page and grants preview in `/maps` share one release per page session.
They verify the map tables and institution data against the release manifest before
displaying data. When a selection pointer is used, they also verify the manifest
against the pointer’s checksum. Table CSV exports include the release ID; scientific downloads point to
that same release. A reload reads the selection again. There is no bundled-data
fallback after a failed request, so partial or mixed releases are never displayed.

## Switching the public site without changing the dataset

By default the public site uses `/termination-selection.json` bundled at build
time. Publishing a release or syncing the candidate branch does not update the
deployed public site. Only the exact build setting
`VITE_TERMINATION_SELECTION_URL=https://data.scienceimpacts.org/terminations/website-release.json`
opts into publication. Unset or other values keep the bundled selection. This is
a Pages build setting, not a runtime toggle. Do not change preview settings.

1. **Before enabling**, freeze promotions and confirm the selection actually
   requested on a fresh public `/grants` visit. Record its release ID, canonical
   manifest URL and SHA-256. Read the authenticated website pointer and its normal
   public URL with revalidation. Require both to match all three values exactly,
   hash the raw manifest bytes and verify the embedded ID and validation results.
   Stop on any discrepancy, including an older rehearsal pointer. Align only via
   separately authorized publication of the exact public baseline, then repeat
   these checks. Do not copy a candidate or an audit archive into the site.
2. Verify in a private build, then recheck parity immediately before an approved
   production build with the setting above. Require `Cache-Control: no-cache` on
   the pointer, immutable release objects and JSON/PBF CORS for the site origin.
   Keep the prior build available to undo the switch while promotions are frozen.
3. Before resuming promotions, confirm fresh `/grants`, its iframe and `/maps`
   read the website pointer and still show the same release. Check manifest hash,
   map tiles, institutions, regional table/CSV and scientific links. Repeat this
   visitor readback after each publish or guarded rollback. A successful pointer
   write alone is not proof; a consistent stale response can pass checksum checks.

Approval alone never changes the site. Only the separate authorized publisher
may move the pointer. The site rejects a website pointer unless `approved_by`
and `reason` are nonblank strings. Neither field proves authority.
Roll back through the same protected process to a previously
approved ID and hash. Never retry an uncertain write without reconciling it.
No rebuild is needed for subsequent releases.

## Review the daily candidate or a pinned release

Open `https://terminations-candidate.scimap.pages.dev/grants` for the latest
validated daily dataset. Open or reload that bare URL after a new daily run;
no website rebuild is needed. The grants card on `/maps` uses the same dataset
as `/grants` for the lifetime of the page, including in-app navigation.

To review an exact release or share it with another reviewer, add its ID to a
Pages preview URL, for example:

```text
https://terminations-candidate.scimap.pages.dev/grants?release=2026-11-24-daily-20261124T162915Z-02777460
```

The **Previewing dataset** banner shows the pinned ID. If the `release` value is
not a valid ID, or the link has more than one, the banner shows the rejected value,
the allowed characters and a link to the newest dataset, and no data is loaded. Use **Open default dataset**
to exit the pin. To change it, open a URL with the new ID; reloading a URL with no
`release` parameter also returns to the host's default. The override works on
`*.scimap.pages.dev` branch and deployment previews and `localhost`, not on
production (`scienceimpacts.org` or the bare `scimap.pages.dev` alias). It reads the manifest directly
from the immutable release URL instead of checking it against a pointer hash.
The manifest must report the requested ID and pass the same validation as the
normal selection path. JSON artifact hashes are still checked against that
manifest, and tile and download URLs stay in that release. An invalid, missing
or corrupt release shows an error rather than falling back to another dataset.

On those preview hosts only, `/grants?release=staging-<run-id>-<attempt>` and
`/review/staging-<run-id>-<attempt>` read the staging bucket when both parts are numeric.
Production ignores the grants override and refuses the staging review. Other IDs,
including the published baseline, still use production data.

### Live staging acceptance (pending after branch CI)

The synthetic reader test is not a live staging run. Record the validated commit pins for the
`SciMap_Maps` producer and the site preview. Use the vetted staging workflow with the latest
published production dataset as a read-only baseline. Record the workflow run URL and actual
production release ID. Verify that the staging Slack card links to the working preview and that
its Before and After IDs match the baseline and staging candidate. Check the totals and grant rows
below, and record the preview URL and Slack permalink. Do not change production selection.

### Review grant differences

Open `/review/<release-id>` with the exact candidate ID. Check the **Before** and **After**
release IDs above the grant totals. **Change** shows After minus Before for grant counts and
funding losses in dollars. The aggregate summary below may use a different reference.
Current covers grants still disrupted;
Cumulative also includes previously disrupted grants that were restored. A deletion is a grant
missing from the newer dataset, not a restoration. The table lists deletions first, then modifications
and insertions. Use **Next page** and **Previous page** to review all grant IDs. Each category
counts a grant ID once per agency, regardless of how many fields changed.

The totals are the published organization totals. NIH totals count subaward records, so they can
differ from the number of grants listed. The page does not sum changed rows to reconstruct totals.
If the available totals imply a change but no grant changes are listed, overall or for that agency,
the page keeps the comparison visible and says to check the release before approving.

The page does check that combined grant counts equal NIH plus NSF, and that combined dollars are
within one cent of that sum, because each total is rounded separately. If one agency is missing, the
combined totals must still leave possible values for it. Unknown amounts are not zero, and the page
does not fill them in.

Only this page downloads the grant rows (`tables/grant_changes.json`), and it verifies their
SHA-256 against the manifest. If the file is missing, altered, or does not match the published
counts, the page says the grant-level comparison is unavailable. That does not mean zero changes.

A release without grant-level comparison data is not evidence of zero changes. The older
aggregate comparison and source checks are still shown when present. The review page does not
approve or select a release.

### One-time Cloudflare Pages setup

1. In the `scimap` Pages project's Git branch controls, allow preview builds for
   the existing `terminations-candidate` branch (no change if all non-production
   branches are already enabled). Deploy it as a **preview**, not as production.
2. Share the stable branch alias `https://terminations-candidate.scimap.pages.dev/grants`,
   not a deployment-specific URL. Only this exact hostname selects
   `https://data.scienceimpacts.org/terminations/latest-validated.json` by default.
   No build variable is needed: do **not** set `VITE_TERMINATION_SELECTION_URL` to
   the daily pointer in Pages. The candidate and staging aliases use their own
   pointers regardless of the build setting unless a preview ID is supplied.

Once the workflow is on `main`, **Sync Terminations Candidate Branch** mirrors
`main` to `terminations-candidate` on pushes to `main`, daily at 23:00 UTC, and
on manual runs from `main`. The candidate branch is deploy-only: the workflow
replaces its tip with the exact `main` commit and never pushes back to `main`.
Do not commit directly to `terminations-candidate`. The workflow's token must be
allowed to update the candidate branch, including non-fast-forward updates. It
uses the existing `SLACK_WEBHOOK_URL` repository secret to report a failed sync.

The built-in workflow token cannot update files under `.github/workflows/`, so
GitHub rejects a sync whose new `main` changes a workflow file relative to the
candidate branch. This happens on the first sync after this workflow merges and
again whenever `main` changes a workflow. The run fails and the Slack alert names
this reason. Then someone allowed to update workflow files runs, once:

```sh
git fetch origin main && git push --force origin origin/main:terminations-candidate
```

Later syncs work normally until `main` changes a workflow file again.

## Prepare, select and roll back

Use AWS CLI v2 for publication and selection (the hosted termination workflow pins 2.40.0).
Both commands need `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_ENDPOINT`
(or `R2_ACCOUNT_ID` to derive the endpoint). Supply credentials in the environment,
not on the command line. They use an explicit R2 endpoint and `--region auto`,
force JSON output, and disable the CLI pager and prompts.

Publish a new release ID:

```sh
python scripts/publish_termination_release.py /path/to/release \
  --remote s3://scimap-data \
  --scientific-report /path/to/analysis/run-report.json \
  --record /path/to/upload-record.json
```

Everything in the release directory is public. The builder never copies the
scientific `run-report.json` into it, because that report holds unreviewed
diagnostics (problem text, source column names, reference fingerprints). The
release carries `inputs/scientific-run.json` instead. That file has only
allowlisted fields: status, cutoff, code revision, validation mode and status,
error and warning check names, each check's name, status and problem count,
output and source-snapshot sizes and SHA-256, and per-source freshness dates and
counts. It also records the SHA-256 of the exact report it came from. The build
stops if a report value does not fit the allowlist. The manifest's `sources`,
`validation` and `code.SciMap_Maps` must equal this file. Keep the full report
with the run's private operations evidence. With `--scientific-report`,
validation and publication also check that the release was built from exactly
that report. Without it, they check the allowlisted fields only.

The publisher refuses a destination that already has objects, puts each object with `If-None-Match: *` and `Content-MD5`, uploads every file except the manifest, downloads every object and checks its size and SHA-256, checks public checksums, and uploads the manifest last. Listings pass `--no-paginate` so the publisher owns continuation tokens. `AWS_DEFAULT_OUTPUT=off` or `text` cannot make an occupied prefix look empty, and each listing response stays one service page. A blank, malformed, or incomplete listing fails before any upload. The upload record stores the publisher git revision separately from the candidate manifest's code provenance. It does not change `latest-validated.json`, `website-release.json`, or `/termination-selection.json`.

Public checksum reads retry timeouts, connection errors, and interrupted HTTP responses up to three total attempts per object, hashing the full response from the start each time. HTTP status errors and checksum mismatches fail immediately. If retries run out, the upload record names the failing object; a failed artifact check leaves the manifest unpublished.

Use an upload record from `publish_termination_release.py` with status `published`.
The selector checks the public manifest hash, validation, code cleanliness, supported
point policy and recorded public checksums for every table/CSV/institution artifact.
A dry run performs reads only. Keep the exact reviewed manifest/hash and actual team
approval in the handoff. `--approved-by` records authorization; it does not grant it.

```sh
python scripts/select_termination_release.py \
  --upload-record /path/to/upload-record.json --pointer website-release \
  --approved-by 'actual approving reviewers' --reason 'approved release cutover'
```

Inspect the prepared result. Add `--apply --record /new/path/selection-record.json`
only for the authorized selection. The selector uses the `scimap-data` bucket by
default. Each change first archives the previous pointer under
`terminations/selections/` without overwriting history, writes one pointer and
checks both object-store and public contents. Keep local records as private
operations evidence.

Rollback uses the exact same command with the earlier approved release's upload
record and a new reason/record. It does not rebuild data or overwrite a release.
Do not change `latest-validated` for a historical replay. Normal daily publication
advances latest only after upload verification and rejects a backwards cutoff.
Neither path automatically selects a release for website production.

If a pointer write or its readback fails, the record says `unconfirmed` (an abrupt
kill can leave `write_started`). Pointer writes disable AWS CLI retries. Inspect
both copies without writing to R2 (set `pointer` to the affected one):

```sh
pointer=latest-validated
authenticated_pointer=$(mktemp)
AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
  AWS_SESSION_TOKEN= AWS_SECURITY_TOKEN= \
  aws s3api get-object --bucket scimap-data --key "terminations/$pointer.json" \
  --endpoint-url "${R2_ENDPOINT:-https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com}" \
  --region auto --output json --no-cli-pager --no-cli-auto-prompt "$authenticated_pointer"
curl --fail --silent --show-error \
  "https://data.scienceimpacts.org/terminations/$pointer.json?verify=$(date +%s)"
```

Compare the authenticated file and the public response with `selection` in the
original receipt before taking another action. Do not blindly retry or reuse the
receipt path. All hosted pointer writers must share the `termination-release-publication`
concurrency group. Before using the local CLI, ensure no hosted or local writer
will run concurrently.

## Territory map coverage

State/county geometry references cover the 50 states plus DC. The generator reuses territory-wide polygons from the existing 119th-Congress district reference for Puerto Rico (`7298`), the Virgin Islands (`7898`) and Guam (`6698`). Guam is keyed as `GU` on the state map and `66000` as a territory-wide county aggregate; its table/download county stays `66010`. The tile validator reconciles the aggregate against the county rows. A missing required district polygon fails generation instead of silently dropping the territory.

The reference is `CongDist_shp_119.zip` under the existing R2 reference-data URL in `scripts/terminations.py` (verified SHA-256 `746dd8fd7d07888ba5290b88480011710025aa1a89322438bce428d8f4e59a8b`). Its Guam polygon is valid and covers Guam's native Pacific coordinates; no artificial inset or scientific reassignment is introduced.

Adding this generator support does not change an already-published immutable release. Build from a clean code revision, validate a new release ID, obtain publication approval, then publish/select a new preview candidate. Old releases retain their recorded coverage warnings. The frontend shows a generic "Some areas have limited map coverage" notice whenever the selected manifest lists any warning, and shows no notice when it lists none.

Territory population values are separate from map geometry. The territory state rows and at-large district rows use April 1, 2020 Census counts, stored in the historical `pop_2024` column; they are not 2024 estimates. Puerto Rico municipio rows stay blank. See `scripts/reference/README.md` for sources and the appended territory county rows.

## Checks before enabling production selection

- Exact candidate approved by Mallory, Elena and Joshua; current website PR remains draft until then.
- Check both `/grants` and `/maps`, NIH/NSF/Combined, all three geographies, exports and scientific downloads.
- In staging, publish B while selecting A; confirm A remains displayed. Select B and reload; confirm all views use B. Roll back to A and reload.
- Run the daily workflow locally first, then with the agreed runner/secrets. Retain reports and stage logs, including an induced builder failure and corrected rerun.
- Assign the operational owner, final freshness/unmatched-location policies and retention rule. No automatic retention deletion is implemented.
