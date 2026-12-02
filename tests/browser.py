"""Exercise the production entry point below a GitHub Pages-style path."""
import ast
import base64
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
from statistics import median
import threading
from time import perf_counter
from urllib.parse import urlsplit

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
GOLDEN = ROOT / 'tests/golden'
PREFIX = '/e-paper-studio/'
APP_VERSION = json.loads((ROOT / 'version.json').read_text())['version']
MOCK_SOURCE = ast.parse((ROOT / 'firmware/tests/studio.py').read_text())
BLE_MOCK = ast.literal_eval(next(
    node.value for node in MOCK_SOURCE.body if isinstance(node, ast.Assign)
    and any(isinstance(arg, ast.Name) and arg.id == 'MOCK' for arg in node.targets)
))
FIXED_TIME = datetime(2026, 7, 20, 1, 45, tzinfo=timezone.utc)
PALETTE = {(0, 0, 0), (255, 255, 255), (255, 0, 0)}


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if not self.path.startswith(PREFIX):
            self.send_error(404)
            return
        self.path = '/' + self.path[len(PREFIX):]
        super().do_GET()


@contextmanager
def server():
    instance = ThreadingHTTPServer(('localhost', 0), partial(Static, directory=str(ROOT)))
    threading.Thread(target=instance.serve_forever, daemon=True).start()
    try:
        yield f'http://localhost:{instance.server_port}{PREFIX}'
    finally:
        instance.shutdown()
        instance.server_close()


def loaded(page):
    page.wait_for_function('globalThis.studioReady && fontReady && lastPlanes?.[0]?.length===15000')


def visit(page, url):
    mark = perf_counter()
    page.goto(url)
    loaded(page)
    return round((perf_counter() - mark) * 1000)


def navigation(page, name, tab=None):
    page.locator(f'[data-view="{name}"]').click()
    if tab:
        page.locator(f'[data-tab="{tab}"]').click()


def test_responsive(browser, url):
    results = []
    for width, height in [(390, 844), (844, 390), (820, 1180), (1440, 920)]:
        context = browser.new_context(viewport={'width': width, 'height': height}, service_workers='block')
        page = context.new_page()
        failures = []
        page.on('pageerror', lambda error: failures.append(str(error)))
        boot = visit(page, url)
        for view in ['studio', 'automation', 'data', 'device', 'home']:
            navigation(page, view)
            assert page.locator(f'#view-{view}').is_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), (width, height, view)
        assert page.locator('#previewCard').is_visible()
        for mode in ['dark', 'light']:
            page.locator('#consoleTheme').select_option(mode)
            assert page.locator('html').get_attribute('data-console-theme') == mode
        page.locator('#pixelToggle').click()
        assert page.locator('#pixelToggle').get_attribute('aria-pressed') == 'true'
        navigation(page, 'studio', 'templateEditor')
        page.locator('#templateType').select_option('todo')
        page.get_by_label('待辦（每行一項）', exact=True).fill('跨裝置測試')
        layout = page.locator('#templateEditor details').first
        layout.locator('summary').click()
        page.locator('#layoutNewType').select_option('number')
        page.locator('#layoutAdd').click()
        page.locator('#layoutLiteral').fill('32.57')
        page.locator('#layoutUnit').fill('°C')
        page.locator('#layoutDigits').fill('1')
        page.locator('#layoutThreshold').fill('30')
        page.locator('#layoutBind').click()
        assert page.evaluate('currentTemplate.widgets.at(-1).threshold===30')
        page.locator('#layoutUndo').click()
        assert page.evaluate('currentTemplate.widgets.at(-1).threshold===undefined')
        assert not failures, failures
        results.append([width, height, boot])
        context.close()
    return results


def test_font_fallback(browser, url):
    context = browser.new_context(service_workers='block')
    page = context.new_page()
    failures = []
    page.on('pageerror', lambda error: failures.append(str(error)))
    page.route('**/*.woff2', lambda route: route.abort())
    visit(page, url)
    assert page.evaluate("lastPreviewPage==='info18' && appState.state.preview.valid")
    assert not failures, failures
    context.close()


def test_image_editor(browser, url):
    context = browser.new_context(viewport={'width': 1150, 'height': 900}, service_workers='block')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    visit(page, url)
    navigation(page, 'studio', 'imageEditor')
    with BytesIO() as source:
        Image.new('RGB',(72,48),(255, 32, 20)).save(source,format='PNG')
        page.locator('#studioPhotoFile').set_input_files({
            'name':'base.png','mimeType':'image/png','buffer':source.getvalue()
        })
    page.wait_for_function("$('photoSurface').getContext('2d').getImageData(200,150,1,1).data[1]<64")
    page.locator('#photoTool').select_option('brush')
    page.locator('#photoSurface').scroll_into_view_if_needed()
    canvas_rect = page.locator('#photoSurface').bounding_box()
    assert canvas_rect
    x = canvas_rect['x'] + canvas_rect['width'] * .5
    y = canvas_rect['y'] + canvas_rect['height'] * .5
    page.mouse.move(x - 45, y)
    page.mouse.down()
    page.mouse.move(x + 45, y, steps=6)
    page.mouse.up()
    page.locator('#photoCompare').click()
    page.wait_for_function("!$('photoQuantized').hidden")
    assert page.evaluate("""() => {
        const frame=$('photoQuantized').getContext('2d').getImageData(200,150,1,1).data;
        return frame[0]===0 && frame[1]===0 && frame[2]===0;
    }""")
    page.locator('#photoApply').click()
    assert page.evaluate("cfg.template==='image' && photo.editorOverlay && canvas.width===400 && !isDiagnostic()")
    assert not errors, errors
    context.close()


def test_session(browser, url):
    context = browser.new_context(timezone_id='Asia/Macau', service_workers='block')
    page = context.new_page()
    failures = []
    page.on('pageerror', lambda error: failures.append(str(error)))
    page.add_init_script('window.mockLegacy=true;' + BLE_MOCK + """
      navigator.bluetooth.getDevices=async()=>[deviceMock];
      window.gpsWaiters=[];
      Object.defineProperty(navigator,'geolocation',{value:{
        getCurrentPosition:(yes,no)=>gpsWaiters.push({yes,no})
      }});
    """)
    def upstream(route):
        host = urlsplit(route.request.url).hostname
        if host == 'api.bigdatacloud.net':
            return route.fulfill(json={'city': '新城', 'locality': '社區'})
        if host == 'api.adsb.lol':
            return route.fulfill(status=429, headers={'Retry-After': '90'}, body='limited')
        if host == 'api.airplanes.live':
            return route.fulfill(status=403, body='denied')
        if host == 'opensky-network.org':
            return route.fulfill(json={'time': int(FIXED_TIME.timestamp()), 'states': []})
        return route.abort()

    page.route('https://**/*', upstream)
    page.clock.set_fixed_time(FIXED_TIME)
    visit(page, url)
    page.evaluate("""
      preferences.gpsOnConnect=true;
      preferences.connectMode='sync';
      preferences.sendOnConnect=false;
      $('connect').click();
    """)
    page.wait_for_function('readyDevice() && gpsWaiters.length===1')
    assert page.evaluate('writes') == [[1]]
    page.evaluate("gpsWaiters.shift().no({code:1,message:'permission denied'})")
    page.wait_for_function("!locateJob && $('locStatus17').textContent.includes('定位未取得')")
    assert page.evaluate('readyDevice()')
    page.evaluate("""
      void locate21(true);
      setLoc17(22.3193,114.1694,'固定香港');
      gpsWaiters.shift().yes({coords:{latitude:23,longitude:113,accuracy:12}});
    """)
    page.wait_for_function('!locateJob')
    assert page.evaluate('cfg.city') == '固定香港'
    page.evaluate("void locate21(true); gpsWaiters.shift().yes({coords:{latitude:22.98,longitude:113.3,accuracy:15}})")
    page.wait_for_function("!locateJob && cfg.city==='新城 · 社區'")
    assert page.evaluate('Number(cfg.lat)') == 22.98
    flight = page.evaluate("fetchProduct('flight',{force:true})")
    assert flight['record']['source'] == 'OpenSky'
    assert flight['state'] == 'empty'
    assert [result['status'] for result in flight['record']['upstream']] == [429, 403]

    # Automatic transfer may change the playback receipt but never the editor or preview selections.
    frozen = page.evaluate("""
      () => {
        setTemplate('note');choosePreview('clock');
        preferences.entries=StudioCore.entriesFrom([
          {id:'first',template:'calendar',dwell:3,refresh:7},
          {id:'next',template:'info18',dwell:5,refresh:1}
        ]);
        preferences.gpsOnConnect=false;
        opt18.night18=false;
        setRun19(true,true);
        foregroundLoop.wake();
        return JSON.parse(localStorage.getItem('epaper-studio-v01')).template;
      }
    """)
    assert frozen == 'note'
    page.wait_for_function("playlist.current==='first' && !busy")
    assert page.evaluate("appState.state.screen.requested.page==='calendar' && appState.state.screen.reported===null")
    page.evaluate("cooldown=0; playlist.due=Date.now()-1; foregroundLoop.wake()")
    page.wait_for_function("playlist.current==='next' && !busy")
    assert page.evaluate("cfg.template==='note' && previewSelection==='clock' && appState.state.edit.page==='note'")
    assert page.evaluate("JSON.parse(localStorage.getItem('epaper-studio-v01')).template") == frozen
    page.evaluate("""
      window.simulatedHidden=true;
      Object.defineProperty(document,'hidden',{get:()=>window.simulatedHidden});
      document.dispatchEvent(new Event('visibilitychange'));
      window.refreshBeforeHide=writes.filter(packet=>packet[0]===5).length;
    """)
    page.clock.set_fixed_time(FIXED_TIME + timedelta(hours=2))
    page.wait_for_timeout(1100)
    assert page.evaluate("writes.filter(packet=>packet[0]===5).length===refreshBeforeHide")
    page.evaluate("window.simulatedHidden=false;document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_function("playlist.current==='first' && !busy")
    assert page.evaluate("writes.filter(packet=>packet[0]===5).length===refreshBeforeHide+1")
    page.evaluate("""
      setRun19(false);
      opt17.autoConnect17=true;opt17.autoRestore17=false;
      device.gatt.disconnect();
      recoverAt17=0;
    """)
    page.evaluate('reconnect17()')
    page.wait_for_function('readyDevice()')
    page.evaluate('connect()')
    page.evaluate('reconnect17()')
    assert page.evaluate("manualStop17 && !readyDevice() && !ch && !device.gatt.connected")
    assert not failures, failures
    context.close()


def seed_flight_groups(page):
    page.evaluate("""() => {
      cfg.lat='22.1987'; cfg.lon='113.5439';
      cfg.city='珠海市 · 香洲區 · 橫琴粵澳深度合作區 · 橫琴鎮';
      opt17.radius17='100'; geo20.map=true;
      const at=Date.now();
      const items=Array.from({length:10}, (_,i) => ({
        id:'fixture'+i, name:['CSN8157','CPA251','HDA769','HGB86','ANA946','EVA852','SIA891','JAL26','KAL194','HVN595'][i],
        type:['A321','B763','A333','B738'][i%4], lat:22.30+(i%3)*0.004, lon:113.73-(i%2)*0.004, distance:21+i*2,
        heading:(30+i*34)%360, alt:2400+i*390, speed:160+i, from:['SZX','HKG','PEK','MFM'][i%4],
        to:['BKK','LHR','HKG','CAN'][i%4]
      }));
      flight17={source:'Mock ADS-B',key:flightKey17(),fetched:at,observed:at-60000,items};
      dataManager.seed('flight',flightKey17(),flight17);
    }""")


def test_flight_pages(browser, url):
    context = browser.new_context(timezone_id='Asia/Macau', service_workers='block',
                                  viewport={'width':390,'height':844})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script('window.mockLegacy=true;' + BLE_MOCK)
    page.route('https://api.adsbdb.com/**', lambda route: route.fulfill(status=404))
    page.clock.set_fixed_time(FIXED_TIME)
    visit(page, url)
    seed_flight_groups(page)
    page.evaluate("choosePreview('flight17')")
    page.locator('#flightPageText').wait_for()
    assert page.locator('#flightPageText').text_content() == '1–4 / 10'
    points = page.evaluate("""() => {
      const observed=[];
      const real=CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText=function(value,...rest) {
        observed.push(String(value));
        return real.call(this,value,...rest);
      };
      try { render(); } finally { CanvasRenderingContext2D.prototype.fillText=real; }
      return observed;
    }""")
    for label in ['澳門','香港','深圳','廣州','MFM','HKG','SZX','CAN']:
        assert label in points, points

    page.locator('#flightNext').click()
    assert page.locator('#flightPageText').text_content() == '5–8 / 10'
    page.locator('#flightNext').click()
    assert page.locator('#flightPageText').text_content() == '9–10 / 10'
    page.locator('#flightPrev').click()
    assert page.locator('#flightPageText').text_content() == '5–8 / 10'

    page.evaluate("""() => {
      preferences.connectMode='only'; preferences.sendOnConnect=false;
      preferences.entries=StudioCore.entriesFrom([{id:'fleet',template:'flight17',dwell:5,refresh:1}]);
      opt18.night18=false;
      $('connect').click();
    }""")
    page.wait_for_function('readyDevice()')
    page.evaluate('setRun19(true,true)')
    page.wait_for_function("appState.state.screen.requested?.detail==='1–4 / 10' && !busy")
    assert page.evaluate('cooldown-Date.now()') >= 60000
    assert page.evaluate('writes.filter(p=>p[0]===5).length') == 1
    page.evaluate('schedulerTick(Date.now())')
    assert page.evaluate('writes.filter(p=>p[0]===5).length') == 1
    page.clock.set_fixed_time(FIXED_TIME + timedelta(seconds=61))
    page.evaluate('foregroundLoop.wake()')
    page.wait_for_function("appState.state.screen.requested?.detail==='5–8 / 10' && !busy")
    page.clock.set_fixed_time(FIXED_TIME + timedelta(seconds=122))
    page.evaluate('foregroundLoop.wake()')
    page.wait_for_function("appState.state.screen.requested?.detail==='9–10 / 10' && !busy")
    assert page.evaluate('writes.filter(p=>p[0]===5).length') == 3
    assert page.locator('#flightPageText').text_content() == '5–8 / 10'
    assert not errors, errors
    context.close()


def test_weather_imagery(browser, url):
    from urllib.parse import parse_qs
    from re import search

    context = browser.new_context(timezone_id='Asia/Macau', service_workers='block')
    page = context.new_page()
    calls = []
    frames = {64:(22.878,21.727,113.5496,114.794), 128:(23.4497,21.1475,112.9275,115.4159),
              256:(24.586,19.983,111.683,116.660)}
    def image_bytes(color):
        buffer = BytesIO()
        Image.new('RGBA',(80,80),color).save(buffer,format='PNG')
        return buffer.getvalue()
    old_clouds = image_bytes((159,174,193,255))
    transparent = image_bytes((0,0,0,0))
    radar_image = image_bytes((0,200,250,255))

    def upstream(route):
        uri = urlsplit(route.request.url)
        if uri.hostname == 'gibs.earthdata.nasa.gov':
            stamp = parse_qs(uri.query).get('TIME', [''])[0]
            calls.append(stamp)
            return route.fulfill(content_type='image/png', body=transparent if len(calls) <= 2 else old_clouds,
                                 headers={'Access-Control-Allow-Origin':'*'})
        n = int(search(r'R4_GIS_rad_(\d{3})', uri.path).group(1))
        if uri.path.endswith('.png'):
            return route.fulfill(content_type='image/png', body=radar_image,
                                 headers={'Access-Control-Allow-Origin':'*'})
        north,south,west,east = frames[n]
        parts = []
        for time in ['20260720093619','20260720094219']:
            parts.append(f'''<GroundOverlay><Icon><href>{time}_rad_{n:03}.png</href></Icon>
                <LatLonBox><north>{north}</north><south>{south}</south>
                <east>{east}</east><west>{west}</west></LatLonBox></GroundOverlay>''')
        return route.fulfill(content_type='application/vnd.google-earth.kml+xml',
                             body='<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+''.join(parts)+'</Document></kml>',
                             headers={'Access-Control-Allow-Origin':'*'})

    page.route('https://gibs.earthdata.nasa.gov/**', upstream)
    page.route('https://www.hko.gov.hk/wxinfo/radars/**', upstream)
    page.clock.set_fixed_time(FIXED_TIME)
    visit(page, url)
    page.evaluate("cfg.lat='22.1987'; cfg.lon='113.5439'; cfg.city='澳門'")
    summary = page.evaluate("""async () => {
      const value=await fetchProduct('satellite',{force:true});
      return {state:value.state, age:value.record?.frameAge, time:value.record?.requested};
    }""")
    assert summary['state'] == 'ok', summary
    assert len(calls) == 3
    assert summary['age'] >= 150*60000
    assert datetime.fromisoformat(calls[-1]).timestamp() * 1000 == summary['time']
    navigation(page, 'data', 'live17')
    page.locator('#radarSource18').select_option('hko')
    for n in (64,128,256):
        page.locator('#hkoRange18').select_option(str(n))
        result = page.evaluate("""async () => {
          const value=await fetchProduct('rain',{force:true});
          return {state:value.state, range:value.record?.range, coverage:value.record?.coverage, frames:value.record?.frames?.length};
        }""")
        assert result == {'state':'ok','range':n,'frames':2,
                          'coverage':'本地在範圍外' if n==64 else '本地在影像範圍'}, result
    page.locator('#rainFrame17').select_option('0')
    page.wait_for_function("historicalFrame?.provider==='hko' && historicalFrame.observed < rain17.observed")
    context.close()


def test_timeline(browser, url):
    context = browser.new_context(timezone_id='Asia/Macau', service_workers='block',
                                  viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    mock = BLE_MOCK.replace(
        "localStorage.setItem('epaper-studio-v01'",
        "if (!localStorage.getItem('epaper-studio-v01')) localStorage.setItem('epaper-studio-v01'",
        1,
    )
    page.add_init_script('window.mockLegacy=true;' + mock + """
      if (!localStorage.getItem('epaper-studio-v030')) localStorage.setItem('epaper-studio-v030',
        JSON.stringify({connectMode:'only',entries:[
          {id:'start-clock',template:'info18',dwell:5,refresh:null,source:null},
          {id:'old-calendar',template:'calendar',enabled:false,dwell:4}
        ]}));
    """)
    page.route('https://**/*', lambda route: route.abort())
    page.clock.set_fixed_time(FIXED_TIME)
    visit(page, url)
    assert page.locator('#cycleMinutes').input_value() == '5'
    page.locator('#homePage').select_option('rain17')
    page.locator('#addCurrentPage').click()
    assert page.locator('#previewCard').is_visible() and page.locator('#view-automation').is_visible()
    page.locator('#cycleMinutes').fill('15')
    page.locator('#cycleMinutes').press('Tab')
    for template in ['flight17', 'rain17']:
        page.locator('#addPlaylistPage').select_option(template)
        page.locator('#addPlaylistItem').click()
    layout = page.evaluate("timings().slots.map(({entry,start,end})=>[entry.id,entry.template,start,end])")
    assert [row[1:] for row in layout] == [
        ['info18',0,5], ['rain17',5,6], ['flight17',6,7], ['rain17',7,8],
    ]
    assert layout[1][0] != layout[3][0]
    assert '剩餘 7 分鐘' in page.locator('#cycleBalance').inner_text()

    touch = context.new_cdp_session(page)
    def drag(source, x_end, y_end):
        box = source.bounding_box()
        assert box
        x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        touch.send('Input.dispatchTouchEvent', {'type':'touchStart', 'touchPoints':[{'x':x, 'y':y}]})
        for i in range(1,7):
            touch.send('Input.dispatchTouchEvent', {'type':'touchMove', 'touchPoints':[
                {'x':x+(x_end-x)*i/6,'y':y+(y_end-y)*i/6},
            ]})
        touch.send('Input.dispatchTouchEvent', {'type':'touchEnd', 'touchPoints':[]})

    row = page.locator('#rotationList18 [data-segment]')
    row.last.scroll_into_view_if_needed()
    grip = row.nth(2).locator('.segment-grip').bounding_box()
    assert grip
    drag(row.last.locator('.segment-grip'), grip['x'] + grip['width']/2, grip['y'] + grip['height']/2)
    assert page.evaluate("timings().slots[2].entry.id") == layout[3][0]
    row.nth(2).get_by_role('button', name='向後移 降雨雷達').click()
    track = page.locator('#timelineTrack')
    handle = track.locator('.clip-resize').nth(1)
    handle.scroll_into_view_if_needed()
    box = handle.bounding_box()
    width = track.bounding_box()['width']
    drag(handle, box['x']+box['width']/2+width/15, box['y']+box['height']/2)
    assert page.evaluate("timings().slots[1].entry.dwell") == 2
    row.nth(1).locator('input[type=number]').first.fill('1')
    row.nth(1).locator('input[type=number]').first.press('Tab')

    page.locator('#cycleMinutes').fill('7')
    page.locator('#cycleMinutes').press('Tab')
    assert page.locator('#start19').is_disabled()
    assert '超出總週期 1 分鐘' in page.locator('#cycleBalance').inner_text()
    page.locator('#cycleMinutes').fill('15')
    page.locator('#cycleMinutes').press('Tab')
    page.locator('#fillCycle').click()
    assert page.evaluate('timings().used') == 15
    row.last.locator('input[type=number]').first.fill('1')
    row.last.locator('input[type=number]').first.press('Tab')
    page.reload()
    loaded(page)
    assert page.evaluate("timings().slots.map(({entry})=>entry.id)") == [item[0] for item in layout]
    assert page.locator('#cycleMinutes').input_value() == '15'
    assert not page.locator('#inactivePlaylist').evaluate('el=>el.open')

    seed_flight_groups(page)
    page.evaluate("""() => {
      opt18.night18=false;
      const img=blankRaster(376,184), g=img.getContext('2d');
      g.fillStyle='#00a3e0';g.fillRect(120,40,100,60);
      rain17={source:'RainViewer',key:rainKey17(),im:img,fetched:Date.now(),observed:Date.now(),coverage:'中心有覆蓋',
        radar:StudioCore.radarClasses(g.getImageData(0,0,376,184),'rainviewer')};
      dataManager.seed('rain',rainKey17(),rain17);
    }""")
    page.locator('#connect').click()
    page.wait_for_function('readyDevice()')
    page.locator('#start19').click()
    def step(seconds, index, sent):
        page.clock.set_fixed_time(FIXED_TIME + timedelta(seconds=seconds))
        page.evaluate("schedulerTick(Date.now())")
        if index is not None:
            page.wait_for_function("id => appState.state.screen.requested?.entry===id && !busy", arg=layout[index][0])
        assert page.evaluate('writes.filter(p=>p[0]===5).length') == sent
    step(0, 0, 1)
    step(60, 0, 1)
    step(300, 1, 2)
    step(359, 1, 2)
    step(360, 2, 3)
    step(420, 3, 4)
    step(480, 3, 4)
    step(900, 0, 5)
    page.evaluate('cooldown=Date.now()+361000')
    step(1200, 0, 5)
    seed_flight_groups(page)
    step(1261, 2, 6)
    assert page.locator('#homePage').input_value() == 'rain17'
    assert not errors, errors
    context.close()


def test_macao_calendar(browser, url):
    context = browser.new_context(timezone_id='Asia/Macau', service_workers='block')
    page = context.new_page()
    page.clock.set_fixed_time(datetime(2026, 12, 20, 1, 45, tzinfo=timezone.utc))
    visit(page, url)
    page.locator('#homePage').select_option('calendar')
    page.locator('#openPageEditor').click()
    assert page.locator('#calendarMonth').is_visible()
    assert '20 日 澳門特區成立紀念日' in page.locator('#calendarHolidays').inner_text()
    assert '21 日' not in page.locator('#calendarHolidays').inner_text()
    assert page.evaluate("document.fonts.check('700 16px \"Studio Ink TC\"','聖誕節')")
    mark = """theme => {
      const { image }=renderFrame({page:'calendar',theme});
      return Array.from(image.data).filter((value,i)=>i%4===1 && value===0).length;
    }"""
    on = page.evaluate(mark, 'light')
    page.locator('#macaoHolidays').uncheck()
    assert on > page.evaluate(mark, 'light')
    page.locator('#macaoHolidays').check()
    page.locator('#calendarMonth').fill('2027-02')
    assert '6 日 農曆正月初一' in page.locator('#calendarHolidays').inner_text()
    assert '9 日' not in page.locator('#calendarHolidays').inner_text()
    page.locator('#calendarMonth').fill('2028-01')
    assert '尚未收錄' in page.locator('#calendarHolidays').inner_text()
    context.close()


def test_firmware_manager(browser, url):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script('window.mockLegacy=true;' + BLE_MOCK.replace('255,18,7,1,0', '255,18,7,0,0'))
    visit(page, url)
    page.evaluate("""async () => {
      preferences.connectMode='only';
      const deviceMock=await navigator.bluetooth.requestDevice();
      const real=deviceMock.gatt.getPrimaryService;
      const fe59=StudioCore.SECURE_DFU_SERVICE;
      window.dfuVisible=true;
      window.dfuWrites=0;
      deviceMock.gatt.getPrimaryService=async uuid=>{
        if(uuid!==fe59) return real(uuid);
        if(!dfuVisible) throw new DOMException('', 'SecurityError');
        return {uuid:fe59,getCharacteristics:async()=>[{
          uuid:'8ec90003-f315-4f60-9fb8-838830daea50',
          properties:{write:true,indicate:true},
          writeValue:()=>{dfuWrites++;},
          startNotifications:()=>{dfuWrites++;}
        }]};
      };
    }""")
    page.locator('#connect').click()
    page.wait_for_function('readyDevice()')
    navigation(page, 'device', 'firmwareManager')
    page.wait_for_function("$('fwVersion').textContent === '0x19'")
    assert page.locator('#fwVersion').inner_text() == '0x19'
    assert page.locator('#fwAfe').inner_text() == 'Legacy'
    assert 'SSD1619_420_BWR' in page.locator('#fwHardware').inner_text()
    assert '1413060504030202FF12070000' in page.locator('#fwHardware').inner_text()
    page.wait_for_function("$('fwRelease').textContent.startsWith('Blocked')")
    page.locator('#fwInspect').click()
    page.wait_for_function("$('fwDfu').textContent.includes('Without Bonds')")
    assert 'write, indicate' in page.locator('#fwGatt').inner_text()
    assert page.evaluate('dfuWrites === 0 && JSON.stringify(writes) === "[[1]]"')
    page.locator('#fwRecord').click()
    page.locator('#firmwareManager').get_by_text('查核 OTA ZIP', exact=True).click()
    page.wait_for_function("$('fwExperiments').children.length === 2")
    assert '超出 App 分區' in page.locator('#fwExperiments').inner_text()
    assert '參考分區僅可單銀行' in page.locator('#fwExperiments').inner_text()
    data = b'A local fixture that cannot be installed'
    page.locator('#fwZip').set_input_files({'name': 'unlisted.zip', 'mimeType': 'application/zip', 'buffer': data})
    page.wait_for_function("hash => $('fwChecksum').textContent.includes(hash)", arg=sha256(data).hexdigest())
    assert '未列入' in page.locator('#fwChecksum').inner_text()
    if ota_bundle := os.environ.get('AFE_EXPERIMENTAL_OTA_BUNDLE'):
        catalog = json.loads((ROOT / 'firmware/ota/candidates.json').read_text())
        for entry in catalog['candidates']:
            page.locator('#fwZip').set_input_files(Path(ota_bundle) / entry['name'])
            page.wait_for_function("hash => $('fwChecksum').textContent.includes(hash)", arg=entry['sha256'])
            assert 'Experimental' in page.locator('#fwChecksum').inner_text()
            assert 'Blocked' in page.locator('#fwRelease').inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    page.evaluate('dfuVisible=false')
    page.locator('#fwInspect').click()
    page.wait_for_function("$('fwDfu').textContent.includes('未授權')")
    navigation(page, 'home')
    page.locator('#connect').click()
    assert page.evaluate('firmwareDiscovery===null && dfuWrites===0 && writes.length===1')
    page.reload()
    loaded(page)
    navigation(page, 'device', 'firmwareManager')
    page.get_by_text('韌體查核紀錄', exact=True).click()
    assert '版本 0x19' in page.locator('#fwLog').inner_text()
    assert not errors, errors
    context.close()

def test_update(browser, url):
    context = browser.new_context()
    page = context.new_page()
    visit(page, url + '?safe=1&v=' + APP_VERSION)
    page.wait_for_function('navigator.serviceWorker.controller !== null')
    pref = page.evaluate("""
      async () => {
        const other=new URL('../other-project/index.html',location.href);
        await (await caches.open('other-project')).put(other,new Response('other app'));
        const legacy=await caches.open('epaper-studio-v021-shell');
        await legacy.put(other,new Response('shared legacy'));
        await legacy.put(location.pathname+'index.html',new Response('old studio'));
        return localStorage.getItem(StudioCore.SETTINGS_KEY);
      }
    """)
    assert page.evaluate('safeMode')
    assert page.locator('#start19').is_disabled()
    context.set_offline(True)
    visit(page, url + '?safe=1&v=' + APP_VERSION)
    assert page.locator('#previewCard').is_visible()
    context.set_offline(False)
    page.goto(url + '?clearcache=1&safe=1')
    page.wait_for_function("new URL(location.href).searchParams.get('nocache')==='1' && globalThis.studioReady")
    assert 'clearcache' not in page.url
    assert page.evaluate("""async () => {
      const cache=await caches.open('epaper-studio-v021-shell');
      return !!await cache.match('../other-project/index.html') &&
        !await cache.match(location.pathname+'index.html') &&
        (await caches.keys()).includes('other-project');
    }""")
    assert page.evaluate('localStorage.getItem(StudioCore.SETTINGS_KEY)') == pref
    navigation(page, 'device', 'updates')
    page.locator('#checkUpdate').click()
    page.wait_for_function("version => $('updateLatest').textContent==='V'+version",arg=APP_VERSION)
    assert 'V'+APP_VERSION in page.locator('#updateCurrent').text_content()
    page.evaluate('cooldown=Date.now()+60000')
    page.locator('#applyUpdate').click()
    assert '請等候' in page.locator('#updateMessage').text_content()
    assert 'debug' not in page.url
    visit(page, url + '?debug=1&safe=1')
    assert page.locator('#developer').is_visible()
    page.once('dialog', lambda dialog: dialog.dismiss())
    visit(page, url + '?reset=1&safe=1')
    page.wait_for_function("new URL(location.href).searchParams.get('reset')===null")
    assert page.evaluate('localStorage.getItem(StudioCore.SETTINGS_KEY)') == pref
    context.close()


def test_golden(browser, url):
    context = browser.new_context(timezone_id='Asia/Macau', service_workers='block')
    page = context.new_page()
    page.clock.set_fixed_time(FIXED_TIME)
    visit(page, url)
    page.evaluate("""() => {
      const at=Date.now();
      geo20.map=false;
      wx={current:{temperature_2m:29.5,relative_humidity_2m:77,weather_code:3,wind_speed_10m:8},
        daily:{time:['2026-07-20','2026-07-21','2026-07-22'],weather_code:[3,80,1],
          temperature_2m_min:[25,24,26],temperature_2m_max:[32,30,34],
          precipitation_probability_max:[60,85,20]}};
      wxStamp17=at-480000;wxObserved17=at-900000;wxKey=key17();
      const rain=blankRaster(376,184),r=rain.getContext('2d');
      r.fillStyle='#00a3e0';r.fillRect(128,63,118,52);
      r.fillStyle='#ffaa00';r.fillRect(200,83,75,44);
      r.fillStyle='#e62800';r.fillRect(212,95,28,21);
      rain17={source:'RainViewer',key:rainKey17(),im:rain,fetched:at,observed:at-480000,coverage:'中心有覆蓋',
        radar:StudioCore.radarClasses(r.getImageData(0,0,376,184),'rainviewer')};
      const sat=blankRaster(376,184),s=sat.getContext('2d');
      const grad=s.createLinearGradient(0,0,315,143);
      grad.addColorStop(0,'#222');grad.addColorStop(.3,'#bbb');grad.addColorStop(1,'#fafafa');
      s.fillStyle=grad;s.fillRect(0,0,376,184);
      sat17={source:'NASA GIBS / Himawari IR',key:satKey18(),im:sat,requested:at-3600000,fetched:at};
      photo=blankRaster();const p=photo.getContext('2d');
      const base=p.createLinearGradient(0,0,400,300);
      base.addColorStop(0,'#061537');base.addColorStop(.5,'#ad151c');base.addColorStop(1,'#fbf1cf');
      p.fillStyle=base;p.fillRect(0,0,400,300);
      p.fillStyle='#c4bbb1';p.beginPath();p.arc(220,130,59,0,Math.PI*2);p.fill();
    }""")
    seed_flight_groups(page)
    frames = {
        'info-light': ('info18', 'light'),
        'info-dark': ('info18', 'dark'),
        'info-hybrid': ('info18', 'hybrid'),
        'seven-segment': ('digital18', 'light'),
        'calendar': ('calendar', 'light'),
        'calendar-macao-dark': ('calendar', 'dark'),
        'weekly': ('weekly','light'),
        'weather': ('weather', 'light'),
        'radar': ('rain17', 'light'),
        'satellite': ('sat17', 'light'),
        'flight': ('flight17', 'dark'),
        'flight-next': ('flight17', 'dark'),
        'radar-hko': ('rain17', 'dark'),
        'photo': ('image', 'light'),
        'offline': ('offline17', 'light'),
        'qr': ('variable', 'light'),
        'text-edge': ('note', 'dark'),
    }
    captures = []
    for name, (template, theme) in frames.items():
        if name == 'calendar-macao-dark':
            page.evaluate("cfg.calendarMonth='2026-12'")
        else:
            page.evaluate("cfg.calendarMonth=''")
        if name == 'flight-next':
            page.evaluate('flightPreviewIndex=1')
        if name == 'radar-hko':
            page.evaluate("""
              () => {
                const c=blankRaster(300,300),g=c.getContext('2d');
                const layers=[['#00c8fa',142,109,34,19],['#00d000',155,112,26,14],
                  ['#ffbf00',164,113,19,9],['#ff0000',166,115,10,5],['#3c96ff',185,137,28,11]];
                for(const [color,x,y,rx,ry] of layers){
                  g.fillStyle=color; g.beginPath();g.ellipse(x,y,rx,ry,.4,0,Math.PI*2);g.fill();
                }
                rain17={provider:'hko',source:'HKO 128 km',range:128,key:rainKey17(),im:c,
                  fetched:Date.now(),observed:Date.now()-300000,coverage:'本地在影像範圍',
                  bounds:{n:23.4497,s:21.1475,w:112.9275,e:115.4159}};
              }
            """)
        if name == 'qr':
            page.evaluate("templateKey='qr';currentTemplate=StudioTemplates.readSchema(StudioTemplates.builtins.qr);templateValues={content:'https://example.org/display'}")
        if name == 'text-edge':
            page.evaluate("(text) => {cfg.noteTitle='四角邊緣字體';cfg.noteBody=text;display16.boost='normal';}", "繁體宋體測試\n邊緣補償與像素對齊")
        artifact = page.evaluate("""([page,theme]) => {
          const frame=renderFrame({page,theme});
          const c=blankRaster();c.getContext('2d').putImageData(frame.image,0,0);
          return { png:c.toDataURL().split(',')[1], time:frame.renderMs };
        }""", [template, theme])
        binary = base64.b64decode(artifact['png'])
        png = Image.open(BytesIO(binary)).convert('RGB')
        assert png.size == (400, 300)
        colors = set(png.get_flattened_data() if hasattr(png,'get_flattened_data') else png.getdata())
        assert colors <= PALETTE and len(colors) >= 2, name
        target = GOLDEN / f'{name}.png'
        if os.environ.get('UPDATE_GOLDEN') == '1':
            GOLDEN.mkdir(exist_ok=True)
            target.write_bytes(binary)
        reference = Image.open(target).convert('RGB')
        difference = ImageChops.difference(png, reference)
        pixels = difference.get_flattened_data() if hasattr(difference,'get_flattened_data') else difference.getdata()
        pixels_different = sum(value != (0,0,0) for value in pixels)
        # Canvas text rasterization can vary slightly across Chromium patch releases.
        assert pixels_different <= 900, (name, pixels_different)
        captures.append([name, artifact['time'], pixels_different, sha256(png.tobytes()).hexdigest()[:12]])
    assert len(set(entry[3] for entry in captures)) == len(frames)
    context.close()
    return captures


def main():
    with server() as url, sync_playwright() as playwright:
        exe = os.environ.get('CHROMIUM_EXECUTABLE')
        if not exe:
            from shutil import which
            exe = which('chromium')
        browser = playwright.chromium.launch(executable_path=exe, args=['--no-sandbox'])
        responsive = test_responsive(browser, url)
        test_font_fallback(browser, url)
        test_image_editor(browser, url)
        test_session(browser, url)
        test_flight_pages(browser, url)
        test_weather_imagery(browser, url)
        test_timeline(browser, url)
        test_macao_calendar(browser, url)
        test_firmware_manager(browser, url)
        test_update(browser, url)
        golden = test_golden(browser, url)
        print(json.dumps({
            'browser': browser.version,
            'load_to_preview_ms_by_viewport': responsive,
            'render_p50_ms': median(row[1] for row in golden),
            'renders': golden,
            'mock_session': 'passed',
            'flight_groups_with_device_cooldown': 'passed',
            'hko_ranges_history_and_cloud_fallback': 'passed',
            'timeline_touch_and_ble': 'passed',
            'macao_public_holidays': 'passed',
            'firmware_manager_read_only': 'passed',
            'photo_overlay_worker': 'passed',
            'font_failure_fallback': 'passed',
            'offline_shell_and_scoped_cache_clear': 'passed',
        }, ensure_ascii=False, indent=2))
        browser.close()


if __name__ == '__main__':
    main()
