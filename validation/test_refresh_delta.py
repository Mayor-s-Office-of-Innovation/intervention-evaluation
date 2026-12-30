"""Citywide totals in the weekly data refresh pull request."""
import unittest

from validation.refresh_delta import citywide_at


class RefreshDeltaTest(unittest.TestCase):
    def test_citywide_already_includes_the_districts(self):
        series = {"Mission": [3, 4], "Northern": [2, 6], "Citywide": [5, 10]}
        agg = {"months": ["2026-10", "2026-11"], "signals": {"encampment": {"series": series}}}
        self.assertEqual(citywide_at(agg, "encampment", "2026-11"), 10)

    def test_district_only_theft_series_excludes_arrests(self):
        series = {
            "Mission": {"reported": [3], "arrests": [1]},
            "Northern": {"reported": [2], "arrests": [4]},
        }
        agg = {"months": ["2026-11"], "signals": {"shoplifting": {"series": series}}}
        self.assertEqual(citywide_at(agg, "shoplifting", "2026-11"), 5)

    def test_zero_and_missing_are_distinct(self):
        series = {"Mission": [0], "Citywide": [0]}
        agg = {"months": ["2026-11"], "signals": {"cfs_drug": {"series": series}}}
        self.assertEqual(citywide_at(agg, "cfs_drug", "2026-11"), 0)
        self.assertIsNone(citywide_at(agg, "cfs_drug", "2026-12"))
        self.assertIsNone(citywide_at(agg, "missing", "2026-11"))
