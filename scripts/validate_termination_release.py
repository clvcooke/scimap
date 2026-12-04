#!/usr/bin/env python3
"""Verify a generated termination release against its manifest."""

import argparse
import hashlib
import importlib.util
import json
import math
import re
from pathlib import Path

from review_summary import public_review_summary


def _load_tile_reader():
    path = Path(__file__).with_name("vector_tiles.py")
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.read_tile


read_tile = _load_tile_reader()
TERRITORY_FIPS = {"60", "66", "69", "72", "78"}
TERRITORY_STATES = {"AS", "GU", "MP", "PR", "VI"}
ID_WIDTH = {"counties": 5, "districts": 4}
# Table "total_*" values are current measures; they must match these tile properties.
TABLE_TO_TILE = {
    "total_econ_loss": "terminated_current_econ_loss",
    "total_funding_loss": "terminated_current_loss",
    "total_job_loss": "terminated_current_job_loss",
    "nih_econ_loss": "nih_current_econ_loss",
    "nih_funding_loss": "nih_current_loss",
    "nih_job_loss": "nih_current_job_loss",
    "nsf_econ_loss": "nsf_current_econ_loss",
    "nsf_funding_loss": "nsf_current_loss",
    "nsf_job_loss": "nsf_current_job_loss",
}
# Tile totals and their agency parts: (total, current part names, overall total, overall part names).
TILE_SUMS = [
    (f"terminated_current_{kind}", f"terminated_{kind}")
    for kind in ("loss", "econ_loss", "job_loss")
]


def check_tile_feature(level, identifier, properties):
    """Totals equal NIH + NSF, and current loss never exceeds overall loss."""
    for current, overall in TILE_SUMS:
        if current not in properties or overall not in properties:
            continue
        kind = current.removeprefix("terminated_current_")
        for total, parts in (
            (current, (f"nih_current_{kind}", f"nsf_current_{kind}")),
            (overall, (f"nih_overall_{kind}", f"nsf_overall_{kind}")),
        ):
            if all(part in properties for part in parts):
                expected = sum(properties[part] for part in parts)
                if not math.isclose(properties[total], expected, rel_tol=1e-6, abs_tol=0.05):
                    raise RuntimeError(f"{level} {identifier}: {total} {properties[total]} != NIH + NSF {expected}")
        if properties[current] > properties[overall] * (1 + 1e-6) + 0.05:
            raise RuntimeError(f"{level} {identifier}: {current} exceeds {overall}")


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def digest_tree(directory):
    digest = hashlib.sha256()
    files = sorted(path for path in directory.rglob("*") if path.is_file())
    for path in files:
        digest.update(path.relative_to(directory).as_posix().encode())
        digest.update(b"\0")
        digest.update(bytes.fromhex(sha256(path)))
    return len(files), digest.hexdigest()


def validate_file(root, record):
    path = root / record["path"]
    if not path.is_file():
        raise RuntimeError(f"Missing release file: {path}")
    if "bytes" in record and path.stat().st_size != record["bytes"]:
        raise RuntimeError(f"Size mismatch: {path}")
    if sha256(path) != record["sha256"]:
        raise RuntimeError(f"Checksum mismatch: {path}")



# The full scientific run report holds unreviewed diagnostics (problem text, source
# columns, reference fingerprints) and stays with the run. A release publishes only
# this allowlisted projection of it, bound to the exact report by its SHA-256.
SCIENTIFIC_RUN_PATH = "inputs/scientific-run.json"
PUBLIC_RUN_SCHEMA = 1
RELEASE_INPUTS = {"analysis_files", "scientific_run"}
CHECK_NAME = re.compile(r"[a-z][a-z0-9_]*(:[a-z0-9][a-z0-9_.-]*\.csv)?")
FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]*")
SNAPSHOT_NAME = re.compile(r"source-snapshot/[A-Za-z0-9][A-Za-z0-9_.-]*")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
SHA256 = re.compile(r"[0-9a-f]{64}")
GIT_REVISION = re.compile(r"[0-9a-f]{40}")
FRESHNESS_FIELDS = {
    "latest_event_on_or_before_as_of": "date",
    "events_after_as_of": "count",
    "rows": "count",
    "required_data_changed": "flag",
}


class NotPublishable(ValueError):
    """A run-report value falls outside the public allowlist."""


def _public(kind, value, field):
    if kind == "date":
        ok = value is None or (isinstance(value, str) and ISO_DATE.fullmatch(value))
    elif kind == "count":
        ok = type(value) is int and value >= 0
    elif kind == "flag":
        ok = type(value) is bool
    else:
        ok = isinstance(value, str) and kind.fullmatch(value)
    if not ok:
        raise NotPublishable(f"Scientific run field {field} is not publishable")
    return value


def _choice(value, allowed, field):
    if type(value) not in (str, int) or value not in allowed:
        raise NotPublishable(f"Scientific run field {field} is not publishable")
    return value


def _mapping(value, field):
    if not isinstance(value, dict):
        raise NotPublishable(f"Scientific run field {field} is not publishable")
    return value


def _file_records(records, field, pattern):
    return {
        _public(pattern, name, field): {
            "bytes": _public("count", _mapping(record, field).get("bytes"), f"{field}.bytes"),
            "sha256": _public(SHA256, record.get("sha256"), f"{field}.sha256"),
        }
        for name, record in _mapping(records, field).items()
    }


def _freshness(source):
    source = _mapping(source, "sources.freshness")
    return {
        field: _public(kind, source[field], f"sources.freshness.{field}")
        for field, kind in FRESHNESS_FIELDS.items()
        if field in source
    }


def _publishable(view):
    """Rebuild a scientific run view from allowlisted fields only, or raise NotPublishable."""
    view = _mapping(view, "run")
    validation = _mapping(view.get("validation"), "validation")
    code = _mapping(view.get("code"), "code")
    sources = _mapping(view.get("sources"), "sources")
    checks = validation.get("checks")
    if not isinstance(checks, list):
        raise NotPublishable("Scientific run field validation.checks is not publishable")
    names = {}
    for key in ("errors", "warnings"):
        if not isinstance(validation.get(key), list):
            raise NotPublishable(f"Scientific run field validation.{key} is not publishable")
        names[key] = [_public(CHECK_NAME, name, f"validation.{key}") for name in validation[key]]
    return {
        "schema_version": _choice(view.get("schema_version"), {PUBLIC_RUN_SCHEMA}, "schema_version"),
        "report_sha256": _public(SHA256, view.get("report_sha256"), "report_sha256"),
        "status": _choice(view.get("status"), {"passed", "failed"}, "status"),
        "as_of": _public(ISO_DATE, view.get("as_of"), "as_of"),
        "code": {
            "revision": _public(GIT_REVISION, code.get("revision"), "code.revision"),
            "dirty": _public("flag", code.get("dirty"), "code.dirty"),
        },
        "validation": {
            "mode": _choice(validation.get("mode"), {"enforce", "report"}, "validation.mode"),
            "status": _choice(validation.get("status"), {"passed", "failed"}, "validation.status"),
            **names,
            "checks": [
                {
                    "name": _public(CHECK_NAME, _mapping(check, "validation.checks").get("name"), "validation.checks.name"),
                    "status": _choice(check.get("status"), {"passed", "info", "warning", "error"}, "validation.checks.status"),
                    "problem_count": _public("count", check.get("problem_count"), "validation.checks.problem_count"),
                }
                for check in checks
            ],
        },
        "outputs": _file_records(view.get("outputs"), "outputs", FILE_NAME),
        "sources": {
            "snapshot_files": _file_records(sources.get("snapshot_files"), "sources.snapshot_files", SNAPSHOT_NAME),
            "freshness": {
                _public(FILE_NAME, name, "sources.freshness"): _freshness(source)
                for name, source in _mapping(sources.get("freshness"), "sources.freshness").items()
            },
        },
    }


def public_scientific_run(report, report_sha256):
    """The publishable projection of a full scientific run report."""
    report = _mapping(report, "run")
    validation = _mapping(report.get("validation"), "validation")
    checks = validation.get("checks", [])
    freshness = next(
        (check.get("sources", {}) for check in checks if isinstance(check, dict) and check.get("name") == "source_freshness"),
        {},
    )
    inputs = _mapping(report.get("inputs", {}), "inputs")
    return _publishable({
        "schema_version": PUBLIC_RUN_SCHEMA,
        "report_sha256": report_sha256,
        "status": report.get("status"),
        "as_of": report.get("as_of"),
        "code": report.get("code"),
        "validation": {
            "mode": validation.get("mode"),
            "status": validation.get("status"),
            "errors": validation.get("errors", []),
            "warnings": validation.get("warnings"),
            "checks": checks,
        },
        "outputs": report.get("outputs"),
        "sources": {
            "snapshot_files": {name: record for name, record in inputs.items() if name.startswith("source-snapshot/")},
            "freshness": freshness,
        },
    })


def validate_scientific_provenance(root, manifest, scientific_report=None):
    """Require the packaged downloads to be the exact outputs that passed science checks.

    The release carries only the public projection. With scientific_report (the
    run's private run-report.json), rederive both public projections. A release
    carrying a review summary always requires the private report for validation.
    """
    record = manifest["artifacts"]["inputs"].get("scientific_run")
    if not record:
        raise RuntimeError("Missing scientific run record")
    if record.get("path") != SCIENTIFIC_RUN_PATH:
        raise RuntimeError("Scientific run record is not the public projection")
    validate_file(root, record)
    run = json.loads((root / record["path"]).read_text())
    try:
        allowed = _publishable(run)
    except NotPublishable as error:
        raise RuntimeError(f"Public scientific run is not allowlisted: {error}") from error
    if allowed != run:
        raise RuntimeError("Public scientific run contains fields outside the allowlist")
    if scientific_report is None and "review_summary" in manifest:
        raise RuntimeError("Review summary validation requires --scientific-report")
    if scientific_report is not None:
        report_bytes = Path(scientific_report).read_bytes()
        if hashlib.sha256(report_bytes).hexdigest() != run["report_sha256"]:
            raise RuntimeError("Scientific run report is not the one this release was built from")
        report = json.loads(report_bytes)
        try:
            expected = public_scientific_run(report, run["report_sha256"])
        except NotPublishable as error:
            raise RuntimeError(f"Scientific run report is not publishable: {error}") from error
        if expected != run:
            raise RuntimeError("Public scientific run differs from the scientific run report")
        try:
            summary = public_review_summary(report, manifest.get("release_id"))
        except ValueError as error:
            raise RuntimeError(f"Invalid review summary: {error}") from error
        if ((summary is None and "review_summary" in manifest)
                or json.dumps(manifest.get("review_summary"), sort_keys=True)
                != json.dumps(summary, sort_keys=True)):
            raise RuntimeError("Review summary differs from the scientific run report")
    validation = run["validation"]
    if (run["status"] != "passed" or validation["mode"] != "enforce"
            or validation["status"] != "passed" or validation["errors"]):
        raise RuntimeError("Scientific run did not pass enforced validation")
    if run["code"] != manifest["code"]["SciMap_Maps"]:
        raise RuntimeError("Scientific code provenance differs from the manifest")
    if run["as_of"] != manifest.get("as_of"):
        raise RuntimeError("Scientific cutoff differs from the manifest")
    if manifest.get("validation") != {
        "status": validation["status"], "warnings": validation["warnings"]
    }:
        raise RuntimeError("Scientific validation differs from the manifest")
    if manifest.get("sources") != run["sources"]:
        raise RuntimeError("Source provenance differs from the scientific run")
    for name, artifact in manifest["artifacts"]["downloads"].items():
        expected = run["outputs"].get(name)
        if not expected or any(artifact.get(key) != expected.get(key) for key in ("bytes", "sha256")):
            raise RuntimeError(f"Download does not match validated output: {name}")


def validate_release(root, scientific_report=None):
    manifest_path = root / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    if manifest.get("status") != "candidate":
        raise RuntimeError("Release manifest is not a candidate")
    if manifest.get("approval_candidate") is not True:
        raise RuntimeError("Release was not built from a validated scientific run (prototype releases are never published)")
    if manifest["code"]["scimap"]["dirty"] or manifest["code"]["SciMap_Maps"]["dirty"]:
        raise RuntimeError("Candidate was generated from dirty code")

    artifacts = manifest["artifacts"]
    if set(artifacts["inputs"]) != RELEASE_INPUTS:
        raise RuntimeError("Release inputs must be exactly the analysis file list and the public scientific run")
    validate_scientific_provenance(root, manifest, scientific_report)
    for record in artifacts["tables"].values():
        validate_file(root, record)
    validate_file(root, artifacts["institutions"])
    validate_file(root, artifacts["state_totals"])
    for record in artifacts["downloads"].values():
        validate_file(root, record)
    for record in artifacts["inputs"].values():
        if record is not None:
            validate_file(root, record)

    for level, record in artifacts["tiles"].items():
        tile_dir = root / "tiles" / level
        count, digest = digest_tree(tile_dir)
        if count != record["file_count"] or digest != record["sha256"]:
            raise RuntimeError(f"Tile tree mismatch: {level}")

    reject_undeclared_files(root, artifacts)
    warnings = validate_tile_content(root, manifest)
    validate_release_warnings(manifest, warnings)
    for warning in warnings:
        print(f"Warning: {warning}")
    return manifest


def validate_release_warnings(manifest, warnings):
    expected = {"status": "passed", "warnings": sorted(warnings)}
    if manifest.get("release_validation") != expected:
        raise RuntimeError("Release validation warnings differ from the manifest")


def tile_id(level, value):
    return str(value).zfill(ID_WIDTH[level]) if level in ID_WIDTH else str(value)


def is_territory(level, identifier):
    return identifier in TERRITORY_STATES if level == "states" else identifier[:2] in TERRITORY_FIPS


def validate_tile_content(root, manifest):
    """Decode every tile; check structure, table coverage and values. Returns warnings."""
    warnings = []
    metric_properties = {metric["tile_property"] for metric in manifest["metrics"].values() if "tile_property" in metric}
    for level, record in manifest["artifacts"]["tiles"].items():
        features = {}
        for path in sorted((root / "tiles" / level).rglob("*.pbf")):
            layers = read_tile(path.read_bytes())
            unexpected = set(layers) - {record["layer"]}
            if unexpected:
                raise RuntimeError(f"Unexpected tile layer in {path}: {', '.join(sorted(unexpected))}")
            for properties in layers.get(record["layer"], []):
                if record["id_property"] not in properties:
                    raise RuntimeError(f"{level} tile feature without {record['id_property']}: {path}")
                identifier = tile_id(level, properties[record["id_property"]])
                for name in metric_properties | {n for n in TABLE_TO_TILE.values() if n in properties}:
                    value = properties.get(name)
                    if not isinstance(value, (int, float)) or not math.isfinite(value) or value < -1e-6:
                        raise RuntimeError(f"{level} {properties[record['id_property']]} has invalid {name}: {value!r}")
                # A feature repeats across tiles and zooms; every copy must carry the same values.
                first = features.setdefault(identifier, properties)
                if first is not properties and first != properties:
                    raise RuntimeError(f"{level} {identifier} has different values in {path}")
                if first is properties:
                    check_tile_feature(level, identifier, properties)
        if not features:
            raise RuntimeError(f"No {record['layer']} features in {level} tiles")

        table = json.loads((root / manifest["artifacts"]["tables"][level]["path"]).read_text())
        columns = [column for column in TABLE_TO_TILE if column in table[0]]
        aggregates, missing = {}, []
        for row in table:
            identifier = tile_id(level, row["id"])
            feature = features.get(identifier)
            if level == "counties" and is_territory(level, identifier) and identifier[:2] + "000" in features:
                # The territory-wide feature carries the sum of all of the territory's counties.
                totals = aggregates.setdefault(identifier[:2] + "000", dict.fromkeys(columns, 0.0))
                for column in columns:
                    totals[column] += row[column]
                if feature is None:
                    continue
            if feature is None:
                (warnings if is_territory(level, identifier) else missing).append(
                    f"{level} {identifier} ({row.get('name')}) is in the table but on no map tile "
                    f"(${row['total_econ_loss']:,.2f} current economic loss)"
                )
                continue
            for column in columns:
                prop = TABLE_TO_TILE[column]
                if not math.isclose(row[column], feature[prop], rel_tol=1e-6, abs_tol=0.01):
                    raise RuntimeError(f"{level} {identifier}: table {column} {row[column]} != tile {prop} {feature[prop]}")
        if missing:
            raise RuntimeError("; ".join(missing[:10]))
        # Shapes without a table row may exist only with zero loss (e.g. counties with no grants).
        listed = {tile_id(level, row["id"]) for row in table} | set(aggregates)
        unlisted = [
            identifier for identifier, properties in features.items()
            if identifier not in listed and any(properties.get(prop) for prop in TABLE_TO_TILE.values())
        ]
        if unlisted:
            raise RuntimeError(f"{level} tile features with losses but no table row: {', '.join(sorted(unlisted)[:10])}")
        for aggregate, totals in aggregates.items():
            for column in columns:
                prop = TABLE_TO_TILE[column]
                if not math.isclose(totals[column], features[aggregate][prop], rel_tol=1e-6, abs_tol=0.05):
                    raise RuntimeError(
                        f"Territory aggregate {aggregate}: table rows sum {column} {totals[column]} != tile {prop} {features[aggregate][prop]}"
                    )
    return warnings


def reject_undeclared_files(root, artifacts):
    """Everything in the directory is published, so nothing may be undeclared."""
    declared = {"manifest.json"}
    for group in ("tables", "downloads", "inputs"):
        declared.update(record["path"] for record in artifacts[group].values() if record)
    declared.update(artifacts[name]["path"] for name in ("institutions", "state_totals"))
    tile_dirs = tuple(f"tiles/{level}/" for level in artifacts["tiles"])
    extra = sorted(
        relative
        for relative in (path.relative_to(root).as_posix() for path in root.rglob("*") if path.is_file())
        if relative not in declared and not relative.startswith(tile_dirs)
    )
    if extra:
        raise RuntimeError(f"Undeclared files in release: {', '.join(extra[:10])}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release")
    parser.add_argument(
        "--scientific-report",
        help="The run's private run-report.json; also require the release to be built from exactly this report",
    )
    args = parser.parse_args()
    manifest = validate_release(Path(args.release).resolve(), args.scientific_report)
    counts = {name: item["file_count"] for name, item in manifest["artifacts"]["tiles"].items()}
    print(f"Validated candidate {manifest['release_id']}: {counts}")


if __name__ == "__main__":
    main()
