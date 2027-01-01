"""Safeguards for the nightly trace and the public Theft downloads."""
import csv
import json
from collections import Counter, defaultdict
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
import unittest
from unittest.mock import patch

from validation import trace

DATA = Path(__file__).resolve().parents[1] / "theft" / "data"


class TraceTest(unittest.TestCase):
    def status(self, change, fresh=False, dataset="wg3w-h783"):
        counts = {f"2025-0{m}": 10 for m in range(1, 8)}
        metric = dict(dataset=dataset, date="incident_date", count="count(*)",
                      where="true", end="2026-01-01",
                      history=[[m+"-01", n] + [0]*9 + [{}, {}] for m,n in counts.items()])
        agg = dict(signals={}, months=list(counts), latest_complete_month="2025-12",
                   arrest_context_month="2025-10")
        counts["2025-01"] += change
        with patch.object(trace, "live_monthly", return_value=counts), redirect_stdout(StringIO()):
            return trace.trace_signal("theft", "fraud", agg, {"signals": {}}, metric, fresh)[0]

    def test_single_addition_is_flagged_only_on_older_theft_snapshots(self):
        self.assertEqual(self.status(0), "ok")
        self.assertEqual(self.status(1), "revised")
        self.assertEqual(self.status(1, fresh=True), "fail")
        self.assertEqual(self.status(1, dataset="unrelated"), "fail")
        self.assertEqual(self.status(-1), "fail")
        self.assertEqual(self.status(2), "fail")

    def run_theft_trace(self, evidence, *, key="fraud", fresh=False, changes=None):
        # Keep the disputed months outside the normal recent-month tolerance.
        counts = {"2026-03": 266, "2026-04": 124, "2026-08": 258,
                  "2026-09": 20, "2026-10": 20, "2026-11": 20, "2026-12": 20}
        metric = dict(dataset="wg3w-h783", date="incident_date", count="count(distinct incident_id)",
                      where="resolution='Cite or Arrest Adult'" if key.endswith("_arrests") else "incident_category='Fraud'",
                      retrieved="2026-12-22T13:37:34.771699-08:00", end="2026-12-23",
                      history=[[m+"-01", n] + [0]*9 + [{}, {}] for m,n in counts.items()])
        agg = dict(signals={}, months=list(counts), latest_complete_month="2026-11",
                   arrest_context_month="2026-09")
        live = {**counts, **(changes or {"2026-03": 268, "2026-08": 260})}
        output = StringIO()
        with patch.object(trace, "live_monthly", return_value=live), \
                patch.object(trace, "fetch_json", side_effect=[evidence]) as fetch, redirect_stdout(output):
            status, message = trace.trace_signal("theft", key, agg, {"signals": {}}, metric, fresh)
        return status, message, output.getvalue(), fetch

    def test_late_reports_reconcile_both_months_in_one_query(self):
        evidence = [dict(month="2026-03-01", reports="268", prior="266", unchanged="266"),
                    dict(month="2026-08-01", reports="260", prior="258", unchanged="258")]
        status, message, output, fetch = self.run_theft_trace(evidence)
        self.assertEqual(status, "revised")
        self.assertIn("2 of 4 months", message)
        self.assertIn("266 → 268", output)
        self.assertIn("258 → 260", output)
        fetch.assert_called_once()
        query = parse_qs(urlsplit(fetch.call_args.args[0]).query)["$query"][0]
        self.assertIn("count(distinct incident_id) FILTER (WHERE :created_at <= '2026-12-22T21:37:34.771Z')", query)
        self.assertIn(":updated_at <= '2026-12-22T21:37:34.771Z'", query)
        self.assertIn("incident_category='Fraud'", query)
        self.assertIn("incident_date < '2026-12-23'", query)

    def test_april_arrest_additions_warn_only_on_nightly_trace(self):
        evidence = [dict(month="2026-04-01", reports="127", prior="124", unchanged="124")]
        args = dict(key="shoplifting_arrests", changes={"2026-04": 127})
        status, _, output, _ = self.run_theft_trace(evidence, **args)
        self.assertEqual(status, "revised")
        self.assertIn("::warning::shoplifting_arrests: 2026-04 gained 3 reports", output)
        status, _, _, fetch = self.run_theft_trace(evidence, fresh=True, **args)
        self.assertEqual(status, "fail")
        fetch.assert_not_called()

    def test_verified_month_cannot_mask_unexplained_drift(self):
        march = dict(month="2026-03-01", reports="268", prior="266", unchanged="266")
        august = dict(month="2026-08-01", reports="260", prior="258", unchanged="258")
        for check in ([], [dict(august, prior="259")], [dict(august, unchanged="257")],
                      [dict(august, reports="261")], [dict(august, prior="0", unchanged="0")]):
            with self.subTest(check=check):
                status, message, output, _ = self.run_theft_trace([march, *check])
                self.assertEqual(status, "fail")
                self.assertIn("2026-08: baked 258 vs source 260", message)
                self.assertIn("2026-03 gained 2 reports", output)

    def test_failed_timestamp_check_and_removals_stay_red(self):
        status, message, _, _ = self.run_theft_trace(TimeoutError("timeout"))
        self.assertEqual(status, "error")
        self.assertIn("timeout", message)
        status, _, _, fetch = self.run_theft_trace([], changes={"2026-03": 264})
        self.assertEqual(status, "fail")
        fetch.assert_not_called()


class DownloadsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.agg = json.loads((DATA / "aggregates.json").read_text())

    def test_filing_distributions(self):
        samples = defaultdict(list)
        with (DATA / "filing-delays.csv").open() as f:
            for row in csv.DictReader(f):
                samples[row["status"]].extend([int(row["days_to_file"])] * int(row["reports"]))
        for status, key in (("Open or Active", "settling"), ("Cite or Arrest Adult", "settling_arrests")):
            agg = self.agg[key]
            lags = sorted(samples[status])
            self.assertEqual(len(lags), agg["n"])
            self.assertEqual(lags[int(.9*len(lags))], agg["p90_days"])
            for day in (7, 30, 60):
                self.assertEqual(round(100 * sum(d <= day for d in lags)/len(lags)), agg[f"within_{day}_pct"])
    def test_vehicle_breakdowns(self):
        counts = defaultdict(Counter)
        with (DATA / "vehicle-counts.csv").open() as f:
            for row in csv.DictReader(f):
                counts[row["district"], row["breakdown"]][row["category"]] += int(row["reports"])
        for district, detail in self.agg["signals"]["vehicle"]["detail"].items():
            mix = detail["type_mix"]
            self.assertEqual(counts[district,"type"], {**mix["buckets"], "untyped": mix["untyped"]})
            self.assertEqual([counts[district,"hour"][str(i)] for i in range(24)], detail["hours"])
            corners = counts[district,"intersection"]
            self.assertEqual(sum(corners.values()), mix["total"])
            for corner in detail["top_intersections"]:
                self.assertEqual(corners[corner["intersection"]], corner["n"])

