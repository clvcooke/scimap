import copy
import json
from pathlib import Path
import tempfile
import unittest

import review_summary


RELEASE_ID = "2026-11-24-daily-example"
SECRET = "institution Example University password https://evil.example/grant <script>"


def october_report():
    return {
        "status": "passed",
        "as_of": "2026-10-26",
        "code": {"revision": SECRET},
        "inputs": {"source-snapshot/nih_v3_terminations.csv": {"sha256": SECRET}},
        "comparison": {
            "mode": "report",
            "reference_output": "approved-output-fixture",
            "files": {"terminations_state.csv": {"keys": 54, "changed_values": 12, "note": SECRET}},
        },
        "validation": {
            "status": "passed",
            "warnings": ["source_schema_drift:nih_v3_terminations.csv", "drift_from_reference"],
            "checks": [
                {
                    "name": "source_schema:nih_v3_terminations.csv",
                    "status": "passed",
                    "problems": [],
                    "problem_count": 0,
                },
                {
                    "name": "source_schema:nsf_terminations.csv",
                    "status": "passed",
                    "problems": [],
                    "problem_count": 0,
                },
                {
                    "name": "source_schema_drift:nih_v3_terminations.csv",
                    "status": "warning",
                    "problems": [f"nih_v3_terminations.csv: column removed Type {SECRET}"],
                    "problem_count": 2,
                },
                {
                    "name": "source_schema_drift:nsf_terminations.csv",
                    "status": "warning",
                    "problems": [f"nsf_terminations.csv: column removed {SECRET}"],
                    "problem_count": 1,
                },
                {
                    "name": "source_freshness",
                    "status": "passed",
                    "problems": [],
                    "sources": {
                        "nih_v3_terminations.csv": {
                            "rows": 5736,
                            "columns_added": [],
                            "columns_removed": ["", "Type"],
                            "required_data_changed": True,
                        },
                        "nsf_terminations.csv": {
                            "rows": 2018,
                            "columns_added": [],
                            "columns_removed": [""],
                        },
                    },
                },
                {
                    "name": "drift_from_reference",
                    "status": "warning",
                    "problems": [
                        "nih current_loss changed -2.0% at 2026-10-23",
                        "nih overall_loss changed +2.4% at 2026-10-23",
                        SECRET,
                    ],
                    "totals": {
                        "nih": {
                            "week": "2026-10-23",
                            "current_loss": -0.02,
                            "current_econ_loss": -0.019,
                            "current_job_loss": -0.017,
                            "overall_loss": 0.024,
                            "overall_econ_loss": 0.0004,
                        },
                        "nsf": {
                            "week": "2026-10-23",
                            "current_loss": 0.0002,
                        },
                    },
                },
                {
                    "name": "new_institutions",
                    "status": "warning",
                    "problems": [SECRET],
                },
            ],
        },
    }


def published_contract_accepts(manifest, scientific_validation, release_warnings):
    """Fields checked by the published validator and selector at scimap ca167515."""
    if manifest.get("status") != "candidate" or manifest.get("approval_candidate") is not True:
        return False
    if manifest.get("schema_version") != 1:
        return False
    if manifest.get("validation") != scientific_validation:
        return False
    expected_release = {"status": "passed", "warnings": sorted(release_warnings)}
    return manifest.get("release_validation") == expected_release


class ReviewSummaryTest(unittest.TestCase):
    def test_october_shape_keeps_only_public_aggregates(self):
        summary = review_summary.public_review_summary(october_report(), RELEASE_ID)
        self.assertEqual(
            summary,
            {
                "schema_version": 1,
                "release_id": RELEASE_ID,
                "as_of": "2026-10-26",
                "reference": "approved-reference",
                "comparison_week": "2026-10-23",
                "changes_recorded": True,
                "source_checks_recorded": True,
                "source_files": [
                    {"source": "nih", "required_check": "passed", "column_change": "removed"},
                    {"source": "nsf", "required_check": "passed", "column_change": "removed"},
                ],
                "changes": [
                    {"agency": "nih", "measure": "current_loss", "week": "2026-10-23", "change": -0.02},
                    {
                        "agency": "nih",
                        "measure": "current_econ_loss",
                        "week": "2026-10-23",
                        "change": -0.019,
                    },
                    {
                        "agency": "nih",
                        "measure": "current_job_loss",
                        "week": "2026-10-23",
                        "change": -0.017,
                    },
                    {"agency": "nih", "measure": "overall_loss", "week": "2026-10-23", "change": 0.024},
                ],
            },
        )
        encoded = json.dumps(summary)
        for hidden in (SECRET, "Type", "rows", "sha256", "problems", "grant", "password"):
            self.assertNotIn(hidden, encoded)

    def test_raw_totals_are_copied_only_when_they_match_the_ratio(self):
        report = october_report()
        totals = report["validation"]["checks"][-2]["totals"]["nih"]
        totals["current_loss"] = {"change": -0.02, "previous": 100000000, "current": 98000000, "note": SECRET}
        totals["overall_loss"] = {"change": 0.024, "previous": 50, "current": 10}
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        current = summary["changes"][0]
        overall = next(row for row in summary["changes"] if row["measure"] == "overall_loss")
        self.assertEqual(current["previous"], 100000000)
        self.assertEqual(current["current"], 98000000)
        self.assertNotIn("previous", overall)
        self.assertNotIn("current", overall)
        self.assertNotIn(SECRET, json.dumps(summary))

    def test_completed_comparison_without_changes_or_column_warnings(self):
        report = {
            "comparison": {"reference_output": "approved-output-fixture"},
            "validation": {
                "checks": [
                    {"name": "source_schema:nih_v3_terminations.csv", "status": "passed"},
                    {"name": "source_schema:nsf_terminations.csv", "status": "passed"},
                    {
                        "name": "source_freshness",
                        "sources": {
                            "nih_v3_terminations.csv": {"columns_added": [], "columns_removed": []},
                            "nsf_terminations.csv": {"columns_added": [], "columns_removed": []},
                        },
                    },
                    {"name": "drift_from_reference", "totals": {"nih": {"week": "2026-10-23", "current_loss": 0.0001}}},
                ]
            },
        }
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        self.assertEqual(summary["changes"], [])
        self.assertTrue(summary["changes_recorded"])
        self.assertEqual(
            summary["source_files"],
            [
                {"source": "nih", "required_check": "passed", "column_change": "none"},
                {"source": "nsf", "required_check": "passed", "column_change": "none"},
            ],
        )

    def test_missing_comparison_is_not_an_empty_summary(self):
        self.assertIsNone(review_summary.public_review_summary({"validation": {}}, RELEASE_ID))

    def test_failed_required_check_is_a_status_not_a_copied_error_string(self):
        report = {
            "comparison": {"reference_output": "/private/inputs"},
            "validation": {
                "checks": [
                    {
                        "name": "source_schema:nih_v3_terminations.csv",
                        "status": "error",
                        "problems": [SECRET],
                    }
                ]
            },
        }
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        self.assertEqual(summary["reference"], "unspecified")
        self.assertFalse(summary["changes_recorded"])
        self.assertEqual(summary["source_files"][0]["required_check"], "failed")
        self.assertNotIn(SECRET, json.dumps(summary))
        self.assertNotIn("/private/inputs", json.dumps(summary))

    def test_optional_summary_preserves_published_manifest_checks(self):
        scientific = {"status": "passed", "warnings": ["drift_from_reference"]}
        warnings = ["Guam geometry is limited"]
        manifest = {
            "schema_version": 1,
            "status": "candidate",
            "release_id": RELEASE_ID,
            "approval_candidate": True,
            "validation": scientific,
            "release_validation": {"status": "passed", "warnings": warnings},
        }
        before = copy.deepcopy(manifest)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "run-report.json")
            path.write_text(json.dumps(october_report()))
            review_summary.maybe_attach_review_summary(manifest, path, RELEASE_ID)
        self.assertTrue(published_contract_accepts(manifest, scientific, warnings))
        self.assertEqual(manifest["validation"], before["validation"])
        self.assertEqual(manifest["release_validation"], before["release_validation"])
        self.assertEqual(manifest["review_summary"]["release_id"], RELEASE_ID)
        self.assertNotIn("review_summary", manifest["validation"])

    def test_omitted_report_leaves_the_manifest_unchanged(self):
        manifest = {"schema_version": 1, "release_id": RELEASE_ID}
        before = copy.deepcopy(manifest)
        self.assertEqual(review_summary.maybe_attach_review_summary(manifest, None, RELEASE_ID), before)

    def test_unreadable_report_does_not_echo_its_contents(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "run-report.json")
            path.write_text("{not json " + SECRET)
            with self.assertRaises(SystemExit) as raised:
                review_summary.read_review_report(path)
        self.assertEqual(str(raised.exception), "Could not read --review-report")
        self.assertNotIn(SECRET, str(raised.exception))

    def test_builder_accepts_the_optional_report_without_requiring_one(self):
        import importlib.util

        path = Path(__file__).with_name("build_termination_release.py")
        spec = importlib.util.spec_from_file_location("build_termination_release", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertIsNone(module.parse_args(["--week", "2026-10-23", "--release-id", RELEASE_ID]).review_report)
        args = module.parse_args(
            ["--week", "2026-10-23", "--release-id", RELEASE_ID, "--review-report", "run-report.json"]
        )
        self.assertEqual(args.review_report, "run-report.json")


if __name__ == "__main__":
    unittest.main()
