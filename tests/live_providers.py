"""Read public endpoints using a fixed public location. HTTP results vary with coverage and rate limits."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.parse import urlencode, urljoin
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET
import json

ORIGIN = 'https://hfsa924.github.io'
GATEWAY = 'https://epaper-gateway.sithoufai.workers.dev'
HKO = 'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_256/R4_GIS_server_Radar_256.kml'
RV = 'https://api.rainviewer.com/public/weather-maps.json'
NOW = datetime.now(timezone.utc)
DAY = (NOW - timedelta(hours=4)).date()
WMS = urlencode({
    'SERVICE': 'WMS', 'VERSION': '1.3.0', 'REQUEST': 'GetMap',
    'LAYERS': 'Himawari_AHI_Band13_Clean_Infrared', 'STYLES': '', 'FORMAT': 'image/png',
    'TRANSPARENT': 'FALSE', 'WIDTH': 256, 'HEIGHT': 256, 'CRS': 'EPSG:4326',
    'BBOX': '19,111,25,117', 'TIME': str(DAY) + 'T00:00:00Z',
})
POINT = 'https://api.adsb.lol/v2/point/22.2/113.55/25'
ADDRESSES = {
    'Open-Meteo': 'https://api.open-meteo.com/v1/forecast?' + urlencode({
        'latitude': 22.2, 'longitude': 113.55,
        'current': 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,surface_pressure',
        'daily': 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
        'forecast_days': 3, 'timezone': 'auto',
    }),
    'BigDataCloud': 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=22.2&longitude=113.55&localityLanguage=zh',
    'ADSB.lol': POINT,
    'Airplanes.live': 'https://api.airplanes.live/v2/point/22.2/113.55/25',
    'OpenSky public': 'https://opensky-network.org/api/states/all?lamin=22&lomin=113&lamax=23&lomax=114',
    'ADSBDB': 'https://api.adsbdb.com/v0/callsign/CPA251',
    'RainViewer metadata': RV,
    'HKO KML': HKO,
    'NASA GIBS WMS': 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?' + WMS,
    'OpenStreetMap': 'https://tile.openstreetmap.org/8/208/111.png',
    'SMG public website': 'https://www.smg.gov.mo/zh/subpage/9',
    'Production Gateway health': GATEWAY + '/health',
    'Production Gateway ADS-B': GATEWAY + '/?' + urlencode({'url': POINT}),
    'Production Gateway HKO': GATEWAY + '/?' + urlencode({'url': HKO}),
}


def read(url):
    req = Request(url, headers={
        'Origin': ORIGIN, 'Referer': ORIGIN + '/e-paper-studio/',
        'User-Agent': 'E-Paper-Studio/0.3 (verification; github.com/HFSa924/e-paper-studio)',
    })
    try:
        with urlopen(req, timeout=12) as res:
            return ({
                'status': res.status, 'type': res.headers.get('content-type'),
                'cors': res.headers.get('access-control-allow-origin'),
                'cache': res.headers.get('x-gateway-cache'),
            }, res.read(2_100_000))
    except HTTPError as error:
        return ({'status': error.code, 'retryAfter': error.headers.get('retry-after')}, b'')
    except OSError:
        return ({'status': 'transport error'}, b'')


def verify(entry):
    name, url = entry
    status, payload = read(url)
    if not payload:
        return name, status
    status['bytes'] = len(payload)
    if 'json' in (status['type'] or ''):
        try:
            data = json.loads(payload)
            if isinstance(data, dict):
                status['keys'] = list(data)[:12]
            if name == 'Production Gateway health':
                status['version'] = data.get('version')
            if name == 'RainViewer metadata':
                source = data['radar']['past'][-1]['path']
                if data['host'] == 'https://tilecache.rainviewer.com' and source.startswith('/v2/radar/'):
                    status['tile'], _ = read(data['host'] + source + '/256/6/22.2000/113.5500/2/0_0.png')
        except (ValueError, KeyError, IndexError, TypeError):
            status['parse'] = 'unavailable'
    if name == 'HKO KML':
        overlays = ET.fromstring(payload).findall('.//{*}GroundOverlay')
        if overlays:
            href = overlays[-1].find('.//{*}href').text.strip()
            target = urljoin(HKO, href)
            if target.startswith('https://www.hko.gov.hk/wxinfo/radars/'):
                status['image'], _ = read(target)
    return name, status


if __name__ == '__main__':
    with ThreadPoolExecutor(max_workers=8) as pool:
        print(json.dumps(dict(pool.map(verify, ADDRESSES.items())), indent=2))
