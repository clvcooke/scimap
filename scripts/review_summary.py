"""Allowlisted public summary of a termination comparison.

The Review differences page reads one optional ``review_summary`` object from a
published release manifest. It does not read the analysis report, selection
pointer, or any other release file.

Route: ``/review/<release-id>``
Manifest: ``https://data.scienceimpacts.org/terminations/releases/<release-id>/manifest.json``

To publish a summary, the release builder passes the validated analysis report
it built the candidate from to ``public_review_summary`` and stores the returned object as
the top-level manifest key ``review_summary`` before ``manifest.json`` is
written or hashed. It leaves the key off when the function returns None. Do not
place it inside ``validation`` or ``release_validation``: the published
validator compares those objects exactly. Candidates with summaries require
that same private report again for validation or publication.

The summary keeps release identity, the comparison reference and week, a
per-agency comparison status, source-column change categories, required-check
status, and named NIH/NSF aggregate ratios. Raw previous and current totals are
copied only when the report already provides them and they agree with that
ratio. Only named public source fields may appear in column notes, and
only when the report records a verified prior source capture. Warning text,
row identities, paths, and raw reference fingerprints are never copied.
"""

from datetime import date
import math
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
SHA256 = re.compile(r"[0-9a-f]{64}")
# Mirror the public names accepted by the review page, not arbitrary feed headers.
NAMED_FIELDS = {
    "nih": frozenset("""
        grant_id subgrant_id full_award_number org_name org_city org_state org_country
        obligated_at_disruption spent_at_disruption first_termination_date latest_termination_date
        latest_reinstatement_date frozen_date unfrozen_date current_status event_history topics
        disruption_indicators restoration_indicators
    """.split()),
    "nsf": frozenset("""
        grant_id org_name org_city org_state termination_date reinstatement_date
        estimated_budget estimated_outlays dir div
    """.split()),
}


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
    try:
        return float(value) if math.isfinite(value) else None
    except OverflowError:
        return None


def _checks(report):
    validation = report.get("validation")
    if not isinstance(validation, dict) or not isinstance(validation.get("checks"), list):
        return {}
    found = {}
    for check in validation["checks"]:
        if isinstance(check, dict) and isinstance(check.get("name"), str):
            found.setdefault(check["name"], check)
    return found


def _baseline_recorded(inputs, filename):
    # A legacy source-baseline CSV fingerprint can point to an R-rewritten file.
    # The runner must verify the upstream capture and record its manifest as well.
    if not isinstance(inputs, dict):
        return False
    for name in ("manifest.json", filename):
        record = inputs.get(f"source-baseline/{name}")
        digest = record.get("sha256") if isinstance(record, dict) else None
        if not isinstance(digest, str) or not SHA256.fullmatch(digest):
            return False
    return True


def _column_notes(agency, file_summary):
    if not isinstance(file_summary, dict):
        return {"column_change": "not_recorded"}
    added, removed = file_summary.get("columns_added"), file_summary.get("columns_removed")
    if not all(isinstance(items, list) and all(isinstance(name, str) for name in items)
               for items in (added, removed)) or set(added) & set(removed):
        return {"column_change": "not_recorded"}
    if not added and not removed:
        return {"column_change": "none"}
    fields = []
    other = 0
    for change, names in (("added", added), ("removed", removed)):
        for name in sorted(set(names)):
            if name in NAMED_FIELDS[agency]:
                fields.append({"name": name, "change": change, "impact": "not_assessed"})
            else:
                other += 1
    return {
        "column_change": "added_and_removed" if added and removed else "added" if added else "removed",
        "fields": fields,
        "other_field_changes": other,
    }


def _required_check(schema):
    if not isinstance(schema, dict):
        return "not_recorded"
    if schema.get("status") == "passed":
        return "passed"
    if schema.get("status") == "error":
        return "failed"
    return "not_recorded"


def _source_files(checks, inputs):
    freshness = checks.get("source_freshness")
    sources = freshness.get("sources") if isinstance(freshness, dict) else None
    if not isinstance(sources, dict):
        sources = {}
    files = []
    recorded = False
    for agency in AGENCIES:
        filename = SOURCE_FILES[agency]
        schema = checks.get(f"source_schema:{filename}")
        drift = checks.get(f"source_schema_drift:{filename}")
        file_summary = sources.get(filename)
        has_check = schema is not None or drift is not None or isinstance(file_summary, dict)
        recorded |= has_check
        if _baseline_recorded(inputs, filename):
            notes = _column_notes(agency, file_summary)
        else:
            notes = {"column_change": "not_compared" if has_check else "not_recorded"}
        files.append({"source": agency, "required_check": _required_check(schema), **notes})
    return files, recorded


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
    comparisons = []
    for agency in AGENCIES:
        block = totals.get(agency) if isinstance(totals, dict) else None
        if not isinstance(block, dict):
            comparisons.append({"agency": agency, "status": "not_recorded"})
            continue
        week = iso_date(block.get("week"))
        if week:
            weeks.append(week)
        parsed_any = False
        unreadable = False
        for measure in MEASURES:
            if measure not in block:
                continue
            parsed = _measure_values(block.get(measure))
            if parsed is None:
                unreadable = True
                continue
            parsed_any = True
            change, previous, current = parsed
            if abs(change) <= SIGNIFICANT_CHANGE:
                continue
            row = {"agency": agency, "measure": measure, "change": change}
            if previous is not None and current is not None:
                row["previous"] = previous
                row["current"] = current
            rows.append(row)
        if unreadable:
            status = "incomplete"
        elif parsed_any:
            status = "compared"
        else:
            status = "not_recorded"
        comparisons.append({"agency": agency, "status": status})
    comparison_week = weeks[0] if weeks and all(item == weeks[0] for item in weeks) else None
    return rows, comparisons, comparison_week


def public_review_summary(report, release_id):
    """Return the public summary, or None when the report has no comparison."""
    if not isinstance(report, dict) or not isinstance(report.get("comparison"), dict):
        return None
    if not isinstance(release_id, str) or not RELEASE_ID.fullmatch(release_id):
        raise ValueError("release id is not valid")
    checks = _checks(report)
    source_files, source_checks_recorded = _source_files(checks, report.get("inputs"))
    drift = checks.get("drift_from_reference")
    totals = drift.get("totals") if isinstance(drift, dict) else None
    changes, comparisons, comparison_week = _changes(totals)
    reference = (
        "approved-reference"
        if report["comparison"].get("reference_output") == APPROVED_REFERENCE
        else "unspecified"
    )
    summary = {
        "schema_version": 1,
        "release_id": release_id,
        "reference": reference,
        "comparisons": comparisons,
        "source_checks_recorded": source_checks_recorded,
        "source_files": source_files,
        "changes": changes,
    }
    as_of = iso_date(report.get("as_of"))
    if as_of:
        summary["as_of"] = as_of
    if comparison_week:
        summary["comparison_week"] = comparison_week
    return summary
