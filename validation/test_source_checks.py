"""Safeguards for the nightly trace and the public Theft downloads."""
import csv
import json
from collections import Counter, defaultdict
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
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

