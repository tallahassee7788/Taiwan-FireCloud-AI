# Experimental DEM input (V4.9.3.14)

No elevation dataset is bundled. Missing cells must be null, never assumed sea level.
Place a licensed, documented WGS84 regular grid in dem.json:
{"source":"dataset/version/license","west":118,"north":27,"step":0.01,"width":2,"height":2,"elevation":[null,null,null,null]}
Example only, not real elevations. Coordinates are cell centers; row-major north to south.
Elevations in metres above mean sea level. Maximum 1,000,000 cells, step <=0.02 degrees.
The diagnostic samples at 1 km intervals and cannot certify unobstructed terrain between samples.
A complete 300 km ray may extend beyond Taiwan; missing coverage remains unknown.
No automatic downloads or new API calls are enabled.
