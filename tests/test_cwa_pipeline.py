import unittest
from backend.cwa.client import normalize_file_payload
from datetime import datetime, timezone
from backend.weather.d1_ingest import fresh_humidity
from backend.weather.cwa_pipeline import number, timestamp, normalize, sql_value

class PipelineTests(unittest.TestCase):
    def test_file_envelope(self):
        stations = [{"StationId": "A"}]
        payload = {"cwaopendata": {"dataid": "O-A0001-001", "dataset": {"Station": stations}}}
        self.assertEqual(normalize_file_payload(payload, "O-A0001-001")["records"]["Station"], stations)
        with self.assertRaises(ValueError):
            normalize_file_payload(payload, "O-A0003-001")
    def test_file_nested_stations(self):
        stations = [{"StationId": "A"}]
        payload = {"cwaopendata": {"dataid": "O-A0003-001", "dataset": {"Stations": {"Station": stations}}}}
        self.assertEqual(normalize_file_payload(payload, "O-A0003-001")["records"]["Station"], stations)
    def test_file_identity_alias(self):
        stations = [{"StationId": "A"}]
        payload = {"cwaopendata": {"dataId": "O-A0003-001", "dataset": {"Station": stations}}}
        self.assertEqual(normalize_file_payload(payload, "O-A0003-001")["records"]["Station"], stations)
        payload["cwaopendata"]["dataid"] = "O-A0001-001"
        with self.assertRaises(ValueError):
            normalize_file_payload(payload, "O-A0003-001")
    def test_official_a0003_file_identity(self):
        stations = [{"StationId": "466940", "ObsTime": {"DateTime": "2026-11-20T03:40:00+08:00"}, "WeatherElement": {"RelativeHumidity": 55}}]
        payload = {"cwaopendata": {"dataid": "O-A0003_001", "dataset": {"Station": stations}}}
        result = normalize_file_payload(payload, "O-A0003-001")
        self.assertEqual(result["result"]["resource_id"], "O-A0003-001")
        self.assertEqual(result["records"]["Station"], stations)
        with self.assertRaises(ValueError):
            normalize_file_payload(payload, "O-A0001-001")
        payload["cwaopendata"]["dataId"] = "O-A0001-001"
        with self.assertRaises(ValueError):
            normalize_file_payload(payload, "O-A0003-001")
    def test_freshness_boundary(self):
        now = datetime(2026, 12, 8, 12, tzinfo=timezone.utc)
        def row(t, humidity):
            return ("CWA", "O-A0003-001", t, "", "A", 23, 120, humidity)
        self.assertTrue(fresh_humidity([row("2026-12-08T09:00:00+00:00", '{"humidity_pct":80}')], now))
        self.assertFalse(fresh_humidity([row("2026-12-08T08:59:59+00:00", '{"humidity_pct":80}')], now))
        self.assertFalse(fresh_humidity([row("2026-12-08T09:00:00+00:00", '{"humidity_pct":null}')], now))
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
