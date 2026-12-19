"""Offline preview regression tests. No API key or network needed."""
import datetime as dt
import io
from pathlib import Path
import sys
import unittest
import zipfile

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend/weather"))
from satellite_motion import decode
from satellite_collect import pair_quality


def tile(title="2026-12-20_0510.B13.ASA", link="0/0/0.kml", stamp=""):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("doc.kml", f"""<kml xmlns="http://www.opengis.net/kml/2.2">
        <Document><name>{title}</name><NetworkLink><Link><href>{link}</href>
        </Link></NetworkLink></Document></kml>""")
        z.writestr("0/0/0.kml", f"""<kml><Document><GroundOverlay>{stamp}
        <Icon><href>0.png</href></Icon><LatLonBox><north>49.92</north><south>0</south>
        <east>151.92</east><west>102</west></LatLonBox></GroundOverlay></Document></kml>""")
        z.writestr("0/0/0.png", cv2.imencode(".png", np.zeros((32,32),np.uint8))[1].tobytes())
    return decode(buf.getvalue())[1]


class CwaTimeTest(unittest.TestCase):
    def test_real_title_format(self):
        t = dt.datetime.fromisoformat("2026-12-19T21:10:00+00:00")
        self.assertEqual(tile(), t)
        self.assertEqual(pair_quality(t,t,tile()), "embedded_confirmed")

    def test_wrong_product_or_link(self):
        self.assertIsNone(tile(title="2026-12-20_0510.B08.ASA"))
        self.assertIsNone(tile(link="another.kml"))
        self.assertIsNone(tile(title=""))

    def test_metadata_mismatch(self):
        t = tile()
        later = t + dt.timedelta(minutes=10)
        for before,after in [(t,later),(later,later),(later,t)]:
            with self.assertRaises(ValueError):
                pair_quality(before,after,t)

    def test_conflicting_time(self):
        for when in ("2026-12-20T05:20:00+08:00","invalid","2026-12-20T05:10:00"):
            with self.assertRaises(ValueError):
                tile(stamp=f"<TimeStamp><when>{when}</when></TimeStamp>")

    def test_missing_time_stays_unverified(self):
        t = tile()
        self.assertEqual(pair_quality(t,t,tile(title="")),"metadata_bracketed")
