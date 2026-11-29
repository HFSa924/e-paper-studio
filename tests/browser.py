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


def test_update(browser, url):
    context = browser.new_context()
    page = context.new_page()
    visit(page, url + '?safe=1&v=0.3.0')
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
    assert page.locator('#quickStart19').is_disabled()
    context.set_offline(True)
    visit(page, url + '?safe=1&v=0.3.0')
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
    page.wait_for_function("$('updateLatest').textContent==='V0.3.0'")
    assert 'V0.3.0' in page.locator('#updateCurrent').text_content()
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
      flight17={source:'Mock ADS-B',key:flightKey17(),fetched:at,time:at-90000,items:[
        {id:'abc123',name:'CPA251',type:'B77W',lat:22.23,lon:113.81,distance:27,heading:30,alt:6500,speed:197,from:'HKG',to:'LHR'},
        {id:'b34ab6',name:'CSN319',lat:22.02,lon:113.52,distance:20,heading:150,speed:150}
      ]};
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
    frames = {
        'info-light': ('info18', 'light'),
        'info-dark': ('info18', 'dark'),
        'info-hybrid': ('info18', 'hybrid'),
        'seven-segment': ('digital18', 'light'),
        'calendar': ('calendar', 'light'),
        'weekly': ('weekly','light'),
        'weather': ('weather', 'light'),
        'radar': ('rain17', 'light'),
        'satellite': ('sat17', 'light'),
        'flight': ('flight17', 'light'),
        'photo': ('image', 'light'),
        'offline': ('offline17', 'light'),
        'qr': ('variable', 'light'),
        'text-edge': ('note', 'dark'),
    }
    captures = []
    for name, (template, theme) in frames.items():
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
        test_update(browser, url)
        golden = test_golden(browser, url)
        print(json.dumps({
            'browser': browser.version,
            'load_to_preview_ms_by_viewport': responsive,
            'render_p50_ms': median(row[1] for row in golden),
            'renders': golden,
            'mock_session': 'passed',
            'photo_overlay_worker': 'passed',
            'font_failure_fallback': 'passed',
            'offline_shell_and_scoped_cache_clear': 'passed',
        }, ensure_ascii=False, indent=2))
        browser.close()


if __name__ == '__main__':
    main()
