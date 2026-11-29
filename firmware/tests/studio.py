"""Exercise the actual Studio connect and write paths using a mock GATT server."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import shutil,threading,zlib
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[2]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('localhost',0),partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    for legacy in [True,False]:
        page=browser.new_page()
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.add_init_script('window.mockLegacy='+str(legacy).lower())
        page.add_init_script("""
            window.writes=[];
            const device=new EventTarget();
            device.name='NRF_EPD_TEST';
            const ch=new EventTarget();
            const receive=bytes=>{ch.value=new DataView(Uint8Array.from(bytes).buffer);
                ch.dispatchEvent(new Event('characteristicvaluechanged'))};
            ch.properties={write:true};
            ch.startNotifications=async()=>receive([20,19,6,5,4,3,2,2,255,18,7,1,0]);
            ch.writeValueWithResponse=async bytes=>{
                writes.push(Array.from(bytes));
                if(bytes[0]===1)receive(new TextEncoder().encode('mtu=244 rle=1'));
                if(bytes[0]===65)receive([65,1,bytes[2],1]);
            };
            const svc={getCharacteristic:async id=>{
                if(id.startsWith('62750002'))return ch;
                if(id.startsWith('62750003'))return {readValue:async()=>new DataView(Uint8Array.of(25).buffer)};
                if(mockLegacy)throw Error('NotFound');
                return {readValue:async()=>new DataView(Uint8Array.of(65,70,69,1,15).buffer)};
            }};
            device.gatt={connected:false,connect:async()=>{device.gatt.connected=true;return {getPrimaryService:async()=>svc}}};
            Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async()=>device}});
        """)
        page.goto(f'http://localhost:{server.server_port}/index.html')
        page.evaluate('connect()')
        assert page.evaluate("$('afeClock').disabled")==legacy
        if legacy:
            page.evaluate('nativeCalendar(3)')
            assert page.evaluate('writes')==[[1]]
        else:
            page.evaluate("$('afeWeather').checked=false")
            page.evaluate('afeSyncProfile()')
            payload=bytes(page.evaluate('writes.at(-1)'))
            assert len(payload)==20 and payload[0]==65 and int.from_bytes(payload[-4:],'little')==zlib.crc32(payload[:16])
            assert '已確認' in page.locator('#afeState').inner_text()
            page.on('dialog',lambda dialog:dialog.accept())
            page.evaluate('nativeCalendar(3)')
            assert page.evaluate('writes.at(-1)[0]')==0x43
        assert not errors, errors
        page.close()
    browser.close()
server.shutdown()
print('Studio Chromium mock GATT: 0x19 discovery, AFE profile ACK and time sync passed')
