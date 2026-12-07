import unittest
from backend.weather.cwa_pipeline import number, timestamp, normalize, sql_value

class PipelineTests(unittest.TestCase):
    def test_missing(self):
        self.assertIsNone(number("-99", -100, 100))
        self.assertIsNone(number("NaN", 0, 100))
        self.assertEqual(number("0", 0, 100), 0)
    def test_time(self):
        self.assertEqual(timestamp("2026-12-07 12:00:00"), "2026-12-07T04:00:00+00:00")
    def test_sql(self):
        self.assertEqual(sql_value("a'b"), "'a''b'")
    def test_empty(self):
        with self.assertRaises(ValueError):
            normalize({"success":"true","result":{"resource_id":"O-A0001-001"},"records":{"Station":[]}}, "2026-12-07T04:00:00+00:00")
if __name__ == "__main__":
    unittest.main()
