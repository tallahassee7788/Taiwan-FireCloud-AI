"""Feature contract shared by training and inference.

Do not silently replace unavailable measurements with zero. Missingness is meaningful.
"""
FEATURE_COLUMNS = [
    "temperature_c",
    "relative_humidity_pct",
    "dew_point_c",
    "pressure_hpa",
    "wind_speed_ms",
    "wind_direction_sin",
    "wind_direction_cos",
    "cloud_cover_pct",
    "precipitation_mm",
    "low_cloud_cover_pct",
    "mid_cloud_cover_pct",
    "high_cloud_cover_pct",
    "cloud_base_m",
    "cloud_top_temperature_c",
    "satellite_cloud_motion_ms",
    "solar_elevation_deg",
    "solar_azimuth_sin",
    "solar_azimuth_cos",
    "terrain_elevation_m",
    "horizon_obstruction_deg",
    "lead_hours",
    "is_sunrise_window",
    "is_sunset_window",
]
LABEL_COLUMN = "target"
