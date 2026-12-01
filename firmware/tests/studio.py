"""Run Studio on localhost with a mock BLE device and deterministic source data."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import base64
import io
import json
import os
import shutil
import threading
import zlib

from PIL import Image
from playwright.sync_api import sync_playwright

try:
    import zxingcpp
except ImportError:
    zxingcpp = None

root = Path(__file__).resolve().parents[2]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('localhost', 0), partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://localhost:{server.server_port}/index.html'

MOCK = """
    localStorage.setItem('epaper-studio-v01', JSON.stringify({weatherEnabled:false, auto:false, template:'info18'}));
    localStorage.setItem('epaper18', JSON.stringify({rotate18:false}));
    localStorage.setItem('epaper17', JSON.stringify({opt:{autoConnect17:false,autoRestore17:false,autoTime17:false}}));
    window.writes=[];
    window.replies=[];
    window.failImageAt=0;
    window.busFault=false;
    window.rejectCrc=false;
    window.imageWrites=0;
    window.reportAutonomous=false;
    const deviceMock=new EventTarget();
    deviceMock.name='NRF_EPD_A2BB';
    deviceMock.id='mock-epd';
    const charMock=new EventTarget();
    const receive=bytes=>{
        charMock.value=new DataView(Uint8Array.from(bytes).buffer);
        charMock.dispatchEvent(new Event('characteristicvaluechanged'));
    };
    charMock.uuid='62750002-d828-918d-fb46-b6c11c675aec';
    charMock.properties={write:true,writeWithoutResponse:true,notify:true};
    charMock.startNotifications=async()=>receive([20,19,6,5,4,3,2,2,255,18,7,1,0]);
    const mockWrite=async(bytes,withResponse)=>{
        writes.push(Array.from(bytes));
        replies.push(withResponse);
        if(bytes[0]===1)receive(new TextEncoder().encode(mockLegacy?'mtu=244':'mtu=244 rle=1'));
        if(bytes[0]===0x41)receive([65,1,bytes[2],1]);
        if(bytes[0]===0x42)receive([66,1,3,reportAutonomous?12:4,4,0,0,0,1,0,0,0,0,64,0,0]);
        if(bytes[0]===0x44 && bytes.length===6)receive([68,1,bytes[1],busFault?254:1]);
        if(bytes[0]===0x45)receive([69,1,bytes[1],rejectCrc?253:1]);
        if(bytes[0]===0x30 && ++imageWrites===failImageAt)throw Error('mock write interrupted');
    };
    charMock.writeValueWithResponse=bytes=>mockWrite(bytes,true);
    charMock.writeValueWithoutResponse=bytes=>mockWrite(bytes,false);
    const versionMock={
        uuid:'62750003-d828-918d-fb46-b6c11c675aec',properties:{read:true},
        readValue:async()=>new DataView(Uint8Array.of(mockLegacy?25:26).buffer)
    };
    const svc={
        uuid:'62750001-d828-918d-fb46-b6c11c675aec',
        getCharacteristics:async()=>[charMock,versionMock],
        getCharacteristic:async id=>{
            if(id===charMock.uuid)return charMock;
            if(id===versionMock.uuid)return versionMock;
            if(mockLegacy)throw Error('NotFound');
            return {readValue:async()=>new DataView(Uint8Array.of(65,70,69,1,31).buffer)};
        }
    };
    deviceMock.gatt={
        connected:false,connect:async()=>{deviceMock.gatt.connected=true;return deviceMock.gatt;},
        disconnect:()=>{deviceMock.gatt.connected=false;deviceMock.dispatchEvent(new Event('gattserverdisconnected'));},
        getPrimaryService:async()=>svc,getPrimaryServices:async()=>[svc]
    };
    Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async()=>deviceMock}});
"""


def clear_writes(page):
    page.evaluate('writes.length=0; replies.length=0; imageWrites=0; cooldown=0; updateUI()')


def open_tab(page, name):
    panel = page.locator(f'[data-panel="{name}"]')
    if not panel.evaluate('element => element.open'):
        panel.locator(f'[data-tab="{name}"]').click()
    if name == 'lab':
        page.locator('#showLabPreview').click()


def asset(page, format):
    page.locator('#assetFormat').select_option(format)
    with page.expect_download() as event:
        page.locator('#assetDownload').click()
    return event.value.path().read_bytes()


def image_colors(image):
    rgb = image.convert('RGB')
    return set(rgb.get_flattened_data() if hasattr(rgb, 'get_flattened_data') else rgb.getdata())


def test_offline_editors(page):
    open_tab(page, 'lab')
    assert page.locator('#labComparisonGrid canvas').count() == 8
    if os.environ.get('AFE_TEST_CAPTURE'):
        page.screenshot(path=os.environ['AFE_TEST_CAPTURE'])
    page.locator('#labCompareView').select_option('ab')
    assert page.locator('#labComparisonGrid canvas').count() == 2
    captures = page.locator('#labComparisonGrid canvas').evaluate_all('canvases=>canvases.map(c=>c.toDataURL())')
    assert len(set(captures)) == 2
    page.locator('#labComparisonGrid button').first.click()
    assert page.evaluate("labPattern==='advanced' && lastPlanes.every(p=>p.length===15000)")
    page.locator('#labSource').select_option('radar')
    assert page.locator('#labComparisonGrid canvas').count() == 1
    for key in ['map','satellite','pixels','fonts','red']:
        page.locator('#labSource').select_option(key)
        assert page.locator('#labComparisonGrid canvas').count() in (1,2)

    open_tab(page, 'templateEditor')
    for name in ['todo','week','shifts','countdown','calendar','card','qr','wifi','custom','info']:
        page.locator('#templateType').select_option(name)
        assert page.evaluate("cfg.template==='variable' && !templateRenderError")
    page.locator('#templateType').select_option('todo')
    page.get_by_label('待辦（每行一項）', exact=True).fill('Review AFE\n測試已更新')
    before = page.evaluate('hashPlanes(lastPlanes)')
    page.locator('#templateEditor details').first.locator('summary').click()
    page.locator('#templateWidget').select_option('items')
    page.locator('#templateY').fill('95')
    page.locator('#templateGeometry').click()
    assert page.evaluate('hashPlanes(lastPlanes)') != before
    assert page.locator('#templateType').input_value() == 'custom'
    page.locator('#templateType').select_option('qr')
    expected = 'https://example.com/afe'
    page.get_by_label('內容', exact=True).fill(expected)
    page.locator('details.studio-tools').filter(has_text='編譯及匯出位圖').locator('summary').click()
    png = asset(page,'png')
    image = Image.open(io.BytesIO(png))
    assert image.size == (400,300)
    assert image_colors(image) <= {(255,255,255),(0,0,0)}
    if zxingcpp:
        assert zxingcpp.read_barcode(image).text == expected
    meta = json.loads(asset(page,'json'))
    raw = asset(page,'raw')
    assert len(raw) == 30000
    assert int(meta['files']['screen.bin']['crc32'],16) == zlib.crc32(raw)
    assert int(meta['files']['screen.png']['crc32'],16) == zlib.crc32(png)
    assert len(asset(page,'packed')) == 30000
    assert b'SCREEN_PLANE_STRIDE 50' in asset(page,'c')
    assert len(asset(page,'rle')) > 0
    bmp = asset(page,'bmp')
    assert Image.open(io.BytesIO(bmp)).convert('RGB').tobytes() == image.convert('RGB').tobytes()
    assert int(meta['files']['screen.bmp']['crc32'],16) == zlib.crc32(bmp)

    photo = Image.new('RGB',(6,6),(255,20,20))
    source=io.BytesIO()
    photo.save(source,format='PNG')
    page.locator('#templateType').select_option('custom')
    page.locator('#templateJson').fill(json.dumps({
        'schema':1,'name':'Photo and QR','background':'white','variables':[],
        'widgets':[
            {'type':'photo','id':'photo','x':10,'y':10,'w':380,'h':280,'fit':'stretch'},
            {'type':'qr','id':'qr','x':80,'y':35,'w':240,'h':240,'value':expected}
        ]
    }))
    page.locator('#templateJsonApply').click()
    assert page.evaluate('templateRenderError')
    page.locator('#templatePhoto').set_input_files({'name':'photo.png','mimeType':'image/png','buffer':source.getvalue()})
    page.wait_for_function('!templateRenderError')
    combined=Image.open(io.BytesIO(asset(page,'png')))
    assert (255,0,0) in image_colors(combined)
    if zxingcpp:
        assert zxingcpp.read_barcode(combined).text == expected

    page.locator('#templateType').select_option('wifi')
    page.get_by_label('SSID',exact=True).fill('AFE;Test')
    assert page.evaluate('templateRenderError')
    page.get_by_label('密碼',exact=True).fill('demo:only')
    assert not page.evaluate('templateRenderError')
    assert 'demo:only' not in page.evaluate("JSON.stringify(localStorage)")
    if zxingcpp:
        wifi_png=base64.b64decode(page.evaluate("canvas.toDataURL().split(',')[1]"))
        assert zxingcpp.read_barcode(Image.open(io.BytesIO(wifi_png))).text == 'WIFI:T:WPA;S:AFE\\;Test;P:demo\\:only;;'
    page.locator('#templateType').select_option('custom')
    page.evaluate("""
        cfg.jsonEnabled=true; cfg.sourceUrl='https://example.invalid/data';
        cfg.mapping='{}';
        currentTemplate=StudioTemplates.readSchema({schema:1,name:'JSON 測試',background:'white',
          variables:[{id:'text',scope:'dynamic',type:'text',source:'json.board.title'}],
          widgets:[{type:'text',id:'title',x:10,y:30,w:300,h:30,value:{bind:'text'}}]});
    """)
    page.locator('#templateDataFetch').click()
    page.wait_for_function("""templateExternal?.board?.title==='Template from JSON'""")
    assert page.evaluate("""StudioTemplates.resolve(currentTemplate,templateValues,templateData(now())).get('text')""") == 'Template from JSON'
    page.evaluate('cfg.jsonEnabled=false; setTemplate("test")')
    print('Studio Lab, template geometry/JSON binding, PNG/BIN/C/RLE and ' +
          ('independent QR/Wi-Fi decoding passed' if zxingcpp else 'QR raster checks passed (zxing-cpp unavailable)'))


def test_ble(page, legacy):
    page.evaluate('connect()')
    assert page.evaluate("$('afeClock').disabled") == legacy
    page.wait_for_function('studioHardware && developerCompatible()')
    assert page.evaluate("decodeHardwareProfile(configHex).pins.EN") == 7
    assert page.evaluate("decodeHardwareProfile('141306050403020712').pins.LED") == 18
    assert page.evaluate("decodeHardwareProfile('141306050403020712').modelId") is None
    assert page.evaluate("decodeHardwareProfile('1413060504030202FF12070300').matches")
    if legacy:
        page.evaluate('nativeCalendar(3)')
        assert page.evaluate('writes') == [[1]]
    else:
        page.evaluate("$('afeWeather').checked=false")
        page.evaluate('afeSyncProfile()')
        packet=bytes(page.evaluate('writes.at(-1)'))
        assert len(packet)==20 and packet[0]==65 and int.from_bytes(packet[-4:],'little')==zlib.crc32(packet[:16])
        assert '已確認' in page.locator('#afeState').text_content()
        page.evaluate('nativeCalendar(3)')
        assert page.evaluate('writes.at(-1)[0]') == 0x43
        assert page.evaluate('nativeHold17')
    open_tab(page,'developer')
    clear_writes(page)
    page.locator('#developer summary').filter(has_text='GATT').click()
    page.locator('#developer summary').filter(has_text='受限 HEX').click()
    page.locator('#devInspectGatt').click()
    assert 'writeWithoutResponse' in page.locator('#devGattOutput').text_content()
    assert page.locator('#devReboot').is_disabled()
    page.locator('#devArm').check()
    page.locator('#devRawHex').fill('99')
    page.locator('#devRawSend').click()
    assert page.evaluate('writes') == []
    page.locator('#devConfirm').fill('RESET NRF_EPD_A2BB')
    page.locator('#devFactory').click()
    page.wait_for_function('writes.length>0 && !busy')
    assert page.evaluate('writes.at(-1)[0]') == (0x99 if legacy else 0x41)
    assert page.locator('#devArm').is_checked() is False
    clear_writes(page)
    page.locator('#devPayload').fill('160')
    page.locator('#devPayload').press('Tab')
    page.locator('#devBatch').check()
    page.evaluate('setTemplate("test")')
    assert page.evaluate('transmit(false)')
    packet_list=page.evaluate('writes')
    commands=[p[0] for p in packet_list]
    assert commands[0] == (1 if legacy else 0x44)
    assert commands[-1] == (5 if legacy else 0x45)
    image_packets=[p for p in packet_list if p[0]==0x30]
    assert max(map(len,image_packets)) <= 160
    assert page.evaluate("lastTransfer.responses < lastTransfer.count")
    assert image_packets[0][1] == (15 if legacy else 6)
    if not legacy:
        assert page.evaluate('lastTransfer.deviceVerified')
        assert int.from_bytes(bytes(packet_list[0][2:]),'little') == page.evaluate('StudioBitmap.crc32(...lastPlanes)')
        clear_writes(page)
        page.evaluate('rejectCrc=true')
        assert not page.evaluate('transmit(false)')
        assert page.evaluate("writes.slice(-2).map(p=>p[0])") == [0x45,0x44]
        assert not page.evaluate('lastTransfer.deviceVerified')
        clear_writes(page)
        page.evaluate('rejectCrc=false; busFault=true')
        assert not page.evaluate('transmit(false)')
        assert 0x30 not in page.evaluate('writes.map(p=>p[0])')
    clear_writes(page)
    page.evaluate('busFault=false;failImageAt=3')
    assert not page.evaluate('transmit(false)')
    assert (5 if legacy else 0x45) not in page.evaluate('writes.map(p=>p[0])')
    frame_crc=page.evaluate('StudioBitmap.crc32(...failedTransfer.planes)')
    clear_writes(page)
    page.evaluate('failImageAt=0;setTemplate("clock")')
    page.locator('#devRetry').click()
    page.wait_for_function('!busy && failedTransfer===null')
    assert int(page.evaluate('lastTransfer.crc32'),16)==frame_crc


try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
        for legacy in [True,False]:
            context=browser.new_context()
            page=context.new_page()
            errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('dialog',lambda dialog:dialog.accept())
            page.add_init_script('window.mockLegacy='+str(legacy).lower()+';'+MOCK)
            page.route('https://example.invalid/**',lambda route:route.fulfill(json={'board':{'title':'Template from JSON'}}))
            page.goto(url)
            page.wait_for_function('globalThis.studioReady && fontReady')
            if not legacy:
                test_offline_editors(page)
            test_ble(page,legacy)
            if not legacy:
                page.evaluate('navigator.serviceWorker.ready')
                page.wait_for_function('navigator.serviceWorker.controller !== null')
                context.set_offline(True)
                page.reload()
                page.wait_for_function('globalThis.studioReady && fontReady')
                assert page.locator('#screen').evaluate('c=>c.width')==400
                open_tab(page,'lab')
                assert page.locator('#labComparisonGrid canvas').count()==8
            assert not errors,errors
            context.close()
        browser.close()
finally:
    server.shutdown()
print('Studio Chromium: legacy and AFE transfer, protected console, retry and offline shell passed')
