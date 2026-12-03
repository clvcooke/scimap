"""Allowlisted public summary of a termination comparison.

The Review differences page reads one optional ``review_summary`` object from a
published release manifest. It does not read the analysis report, selection
pointer, or any other release file.

Route: ``/review/<release-id>``
Manifest: ``https://data.scienceimpacts.org/terminations/releases/<release-id>/manifest.json``
``/review/preview`` is a synthetic page and never requests a manifest. Do not
publish a release whose id is ``preview``.

Attach the returned object as the top-level manifest key ``review_summary``
before ``manifest.json`` is written or hashed. Leave it off when this function
returns None. Do not place it inside ``validation`` or ``release_validation``:
the published validator compares those objects exactly. The publisher uploads
the manifest bytes and does not reject an unknown top-level key, and the
selector only reads schema version, release id, the two validation statuses,
and ``approval_candidate``. Older manifests that omit this key stay valid.

The summary keeps run and release identity, the comparison reference and week,
source-column change categories, required-check status, and named NIH/NSF
aggregate ratios. Raw previous and current totals are copied only when the
report already provides them and they agree with that ratio. Warning text,
column names, row counts, paths, and other report fields are not copied.
"""

import json
import math
from datetime import date
from pathlib import Path
import re

RELEASE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
# Same 0.1% nationwide threshold the scientific validator uses for review.
SIGNIFICANT_CHANGE = 0.001
AGENCIES = ("nih", "nsf")
MEASURES = (
    "current_loss",
    "current_econ_loss",
    "current_job_loss",
    "overall_loss",
    "overall_econ_loss",
    "overall_job_loss",
)
SOURCE_FILES = {
    "nih": "nih_v3_terminations.csv",
    "nsf": "nsf_terminations.csv",
}
APPROVED_REFERENCE = "approved-output-fixture"


def iso_date(value):
    if not isinstance(value, str) or not ISO_DATE.fullmatch(value):
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        return None


def finite_number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value):
        return None
    return float(value)


def _checks(report):
    validation = report.get("validation")
    if not isinstance(validation, dict) or not isinstance(validation.get("checks"), list):
        return {}
    found = {}
    for check in validation["checks"]:
        if isinstance(check, dict) and isinstance(check.get("name"), str):
            found.setdefault(check["name"], check)
    return found


def _column_change(file_summary, drift):
    if (
        isinstance(file_summary, dict)
        and isinstance(file_summary.get("columns_added"), list)
        and isinstance(file_summary.get("columns_removed"), list)
    ):
        added = len(file_summary["columns_added"]) > 0
        removed = len(file_summary["columns_removed"]) > 0
        if added and removed:
            return "added_and_removed"
        if added:
            return "added"
        if removed:
            return "removed"
        return "none"
    if not isinstance(drift, dict):
        return "not_recorded"
    problem_count = drift.get("problem_count")
    if drift.get("status") == "passed" and problem_count == 0:
        return "none"
    if drift.get("status") == "warning" or (
        isinstance(problem_count, int) and not isinstance(problem_count, bool) and problem_count > 0
    ):
        return "changed"
    return "not_recorded"


def _required_check(schema):
    if not isinstance(schema, dict):
        return "not_recorded"
    if schema.get("status") == "passed":
        return "passed"
    if schema.get("status") == "error":
        return "failed"
    return "not_recorded"


def _source_files(checks):
    freshness = checks.get("source_freshness")
    sources = freshness.get("sources") if isinstance(freshness, dict) else None
    if not isinstance(sources, dict):
        sources = {}
    files = []
    for agency in AGENCIES:
        filename = SOURCE_FILES[agency]
        schema = checks.get(f"source_schema:{filename}")
        drift = checks.get(f"source_schema_drift:{filename}")
        file_summary = sources.get(filename)
        if schema is None and drift is None and not isinstance(file_summary, dict):
            continue
        files.append(
            {
                "source": agency,
                "required_check": _required_check(schema),
                "column_change": _column_change(file_summary, drift),
            }
        )
    return files


def _measure_values(raw):
    if isinstance(raw, dict):
        change = finite_number(raw.get("change"))
        previous = finite_number(raw.get("previous"))
        current = finite_number(raw.get("current"))
    else:
        change = finite_number(raw)
        previous = None
        current = None
    if change is None:
        return None
    if previous is not None and current is not None and previous != 0:
        implied = (current - previous) / previous
        if abs(implied - change) > 1e-4:
            previous = None
            current = None
    elif previous == 0:
        previous = None
        current = None
    return round(change, 6), previous, current


def _changes(totals):
    rows = []
    weeks = []
    for agency in AGENCIES:
        block = totals.get(agency)
        if not isinstance(block, dict):
            continue
        week = iso_date(block.get("week"))
        if week:
            weeks.append(week)
        for measure in MEASURES:
            if measure not in block:
                continue
            parsed = _measure_values(block.get(measure))
            if parsed is None:
                continue
            change, previous, current = parsed
            if abs(change) <= SIGNIFICANT_CHANGE:
                continue
            row = {"agency": agency, "measure": measure, "change": change}
            if week:
                row["week"] = week
            if previous is not None and current is not None:
                row["previous"] = previous
                row["current"] = current
            rows.append(row)
    comparison_week = weeks[0] if weeks and all(item == weeks[0] for item in weeks) else None
    return rows, comparison_week


def public_review_summary(report, release_id):
    """Return the public summary, or None when the report has no comparison."""
    if not isinstance(report, dict) or not isinstance(report.get("comparison"), dict):
        return None
    if not isinstance(release_id, str) or not RELEASE_ID.fullmatch(release_id):
        raise ValueError("release id is not valid")
    checks = _checks(report)
    source_files = _source_files(checks)
    drift = checks.get("drift_from_reference")
    totals = drift.get("totals") if isinstance(drift, dict) else None
    if isinstance(totals, dict):
        changes, comparison_week = _changes(totals)
        changes_recorded = True
    else:
        changes, comparison_week = [], None
        changes_recorded = False
    reference = (
        "approved-reference"
        if report["comparison"].get("reference_output") == APPROVED_REFERENCE
        else "unspecified"
    )
    summary = {
        "schema_version": 1,
        "release_id": release_id,
        "reference": reference,
        "changes_recorded": changes_recorded,
        "source_checks_recorded": bool(source_files),
        "source_files": source_files,
        "changes": changes,
    }
    as_of = iso_date(report.get("as_of"))
    if as_of:
        summary["as_of"] = as_of
    if comparison_week:
        summary["comparison_week"] = comparison_week
    return summary


def read_review_report(path):
    try:
        report = json.loads(Path(path).read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise SystemExit("Could not read --review-report") from error
    if not isinstance(report, dict):
        raise SystemExit("Could not read --review-report")
    return report


def maybe_attach_review_summary(manifest, review_report_path, release_id):
    """Attach the summary without changing fields the publisher checks."""
    if not review_report_path:
        return manifest
    summary = public_review_summary(read_review_report(review_report_path), release_id)
    if summary is not None:
        manifest["review_summary"] = summary
    return manifest
