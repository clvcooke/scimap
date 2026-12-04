import json
import unittest

import review_summary


RELEASE_ID = "2026-11-24-daily-example"
SECRET = "institution Example University password https://evil.example/grant <script>"


def verified_baseline():
    return {
        f"source-baseline/{name}": {"sha256": "a" * 64}
        for name in ("manifest.json", *review_summary.SOURCE_FILES.values())
    }


def october_report():
    return {
        "status": "passed",
        "as_of": "2026-10-26",
        "code": {"revision": SECRET},
        "inputs": {**verified_baseline(), "source-snapshot/nih_v3_terminations.csv": {"sha256": SECRET}},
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
                            "columns_added": ["current_status", SECRET],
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
                "comparisons": [
                    {"agency": "nih", "status": "compared"},
                    {"agency": "nsf", "status": "compared"},
                ],
                "source_checks_recorded": True,
                "source_files": [
                    {"source": "nih", "required_check": "passed", "column_change": "added_and_removed",
                     "fields": [{"name": "current_status", "change": "added", "impact": "not_assessed"}],
                     "other_field_changes": 3},
                    {"source": "nsf", "required_check": "passed", "column_change": "removed",
                     "fields": [], "other_field_changes": 1},
                ],
                "changes": [
                    {"agency": "nih", "measure": "current_loss", "change": -0.02},
                    {
                        "agency": "nih",
                        "measure": "current_econ_loss",
                        "change": -0.019,
                    },
                    {
                        "agency": "nih",
                        "measure": "current_job_loss",
                        "change": -0.017,
                    },
                    {"agency": "nih", "measure": "overall_loss", "change": 0.024},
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

    def test_legacy_r_baseline_does_not_report_columns_changed_or_unchanged(self):
        report = october_report()
        del report["inputs"]["source-baseline/manifest.json"]
        report["validation"]["checks"][2].update(status="passed", problem_count=0)
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        self.assertEqual(summary["source_files"], [
            {"source": agency, "required_check": "passed", "column_change": "not_compared"}
            for agency in ("nih", "nsf")
        ])

    def test_completed_comparison_without_changes_or_column_warnings(self):
        report = {
            "inputs": verified_baseline(),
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
        self.assertEqual(
            summary["comparisons"],
            [{"agency": "nih", "status": "compared"}, {"agency": "nsf", "status": "not_recorded"}],
        )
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
        self.assertEqual(
            summary["comparisons"],
            [{"agency": "nih", "status": "not_recorded"}, {"agency": "nsf", "status": "not_recorded"}],
        )
        self.assertTrue(summary["source_checks_recorded"])
        self.assertEqual(
            summary["source_files"],
            [
                {"source": "nih", "required_check": "failed", "column_change": "not_compared"},
                {"source": "nsf", "required_check": "not_recorded", "column_change": "not_recorded"},
            ],
        )
        self.assertNotIn(SECRET, json.dumps(summary))
        self.assertNotIn("/private/inputs", json.dumps(summary))

    def test_report_without_source_checks_marks_both_agencies_not_recorded(self):
        report = {"comparison": {"reference_output": "approved-output-fixture"}, "validation": {"checks": []}}
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        self.assertFalse(summary["source_checks_recorded"])
        self.assertEqual([row["source"] for row in summary["source_files"]], ["nih", "nsf"])

    def test_rows_do_not_carry_a_week(self):
        summary = review_summary.public_review_summary(october_report(), RELEASE_ID)
        self.assertTrue(summary["changes"])
        self.assertTrue(all("week" not in row for row in summary["changes"]))

    def test_unparseable_measures_are_not_reported_as_no_change(self):
        for raw in ("-2.0%", {"pct": -0.02}, None, {"change": float("inf")}):
            report = october_report()
            drift = report["validation"]["checks"][-2]
            drift["totals"] = {"nih": {"week": "2026-10-23", "current_loss": raw}}
            summary = review_summary.public_review_summary(report, RELEASE_ID)
            self.assertEqual(summary["changes"], [])
            self.assertEqual(
                summary["comparisons"],
                [{"agency": "nih", "status": "incomplete"}, {"agency": "nsf", "status": "not_recorded"}],
                raw,
            )

    def test_one_unreadable_measure_keeps_the_readable_rows(self):
        report = october_report()
        report["validation"]["checks"][-2]["totals"]["nih"]["overall_job_loss"] = "n/a"
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        self.assertEqual(len(summary["changes"]), 4)
        self.assertEqual(summary["comparisons"][0], {"agency": "nih", "status": "incomplete"})
        self.assertEqual(summary["comparisons"][1], {"agency": "nsf", "status": "compared"})

    def test_agency_block_without_measures_is_not_recorded(self):
        report = october_report()
        report["validation"]["checks"][-2]["totals"]["nsf"] = {"week": "2026-10-23"}
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        self.assertEqual(summary["comparisons"][1], {"agency": "nsf", "status": "not_recorded"})

    def test_large_finite_change_is_kept(self):
        report = october_report()
        report["validation"]["checks"][-2]["totals"]["nsf"]["current_loss"] = {
            "change": 11.5,
            "previous": 2000,
            "current": 25000,
        }
        summary = review_summary.public_review_summary(report, RELEASE_ID)
        nsf = [row for row in summary["changes"] if row["agency"] == "nsf"]
        self.assertEqual(
            nsf,
            [
                {
                    "agency": "nsf",
                    "measure": "current_loss",
                    "change": 11.5,
                    "previous": 2000,
                    "current": 25000,
                }
            ],
        )

    def test_release_ids_match_the_builder_rule(self):
        long_id = "r" + "a" * 240
        self.assertEqual(review_summary.public_review_summary(october_report(), long_id)["release_id"], long_id)
        self.assertEqual(review_summary.public_review_summary(october_report(), "preview")["release_id"], "preview")
        for bad in ("../x", "a/b", "", "-x"):
            with self.assertRaises(ValueError):
                review_summary.public_review_summary(october_report(), bad)

if __name__ == "__main__":
    unittest.main()
