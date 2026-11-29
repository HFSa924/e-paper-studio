'use strict';
const assert = require('node:assert/strict');
const Render = require('../../studio/rendering.js');
const Bitmap = require('../../studio/bitmap.js');
const Transfer = require('../../studio/transfer.js');
const Templates = require('../../studio/templates.js');

function image(width, height, fn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    data.set(fn(x,y), (y*width+x)*4);
  }
  return {width,height,data};
}
const sample = (x,y) => [Math.min(255,x*4 + (y>15?50:0)),y<15?x*4:x*2,y>25?x*4:20,255];
const results = new Set();
for (const algorithm of Object.keys(Render.algorithms)) {
  const src=image(64,40,sample);
  const opt={algorithm,content:'photo',serpentine:true};
  Render.quantize(src,{},opt);
  const output=Bitmap.imageIndices(src);
  assert(output.includes(0) && output.includes(1) && output.includes(2));
  results.add(Bitmap.crc32(output));
  const copy=image(64,40,sample);
  Render.quantize(copy,{},opt);
  assert.deepEqual(copy.data,src.data);
  const neutral=image(29,7,(x,y)=>[96+x*4,96+x*4,96+x*4,255]);
  Render.quantize(neutral,{},opt);
  assert(!Bitmap.imageIndices(neutral).includes(2));
  const exact=image(4,2,(x,y)=>[[255,255,255,255],[0,0,0,255],[255,0,0,255],[0,0,0,0]][x]);
  Render.quantize(exact,{},opt);
  assert.deepEqual([...Bitmap.imageIndices(exact)],[0,1,2,0,0,1,2,0]);
}
assert.equal(results.size,8);
const flat=image(64,40,sample), serp=image(64,40,sample);
Render.quantize(flat,{}, {algorithm:'jjn',content:'photo'});
Render.quantize(serp,{}, {algorithm:'jjn',content:'photo',serpentine:true});
assert.notDeepEqual(flat.data,serp.data);

const before=image(14,4,sample), after=image(14,4,sample);
Render.quantize(before,{}, {algorithm:'none',content:'photo'});
Render.quantize(after,{}, {algorithm:'none',content:'photo',gamma:2,brightness:40,contrast:140});
assert.notDeepEqual(before.data,after.data);
const ink=image(14,4,sample), ink2=image(14,4,sample);
Render.quantize(ink,{}, {algorithm:'none',content:'ink'});
Render.quantize(ink2,{}, {algorithm:'floyd',content:'ink',gamma:.4,brightness:40});
assert.deepEqual(ink.data,ink2.data);
const sub=image(19,7,()=>[88,122,155,255]);
Render.quantize(sub,{x:3,y:1,width:12,height:4},{content:'ink'});
assert.deepEqual([...sub.data.subarray(0,4)],[88,122,155,255]);
assert.throws(()=>Render.quantize(sub,{x:4,y:0,width:18,height:1}),RangeError);
const rain=image(3,1,x=>[[225,30,12,255],[20,85,240,255],[0,0,0,0]][x]);
assert.equal(Render.classifyRadar(rain),2);
assert.deepEqual([...rain.data],[255,0,0,255,0,0,0,0,0,0,0,0]);

// Golden scanline crossing from x=7 to x=8, the next row, and the bottom-right pixel.
// Expectations use v1.9 processImageData(threeColor), where both bits are clear for red.
const width=400,height=300;
const fixture=new Uint8Array(width*height);
for (const [coordinate,color] of [[0,1],[1,2],[7,2],[8,1],[399,2],[400,2],[119999,1]]) fixture[coordinate]=color;
const planes=Bitmap.planesFromIndices(fixture,width,height);
assert.deepEqual(planes.map(plane=>plane.length),[15000,15000]);
assert.deepEqual(planes.map(plane=>[plane[0],plane[1],plane[49],plane[50],plane[14999]]),
  [[0x3e,0x7f,0xfe,0x7f,0xfe],[0xbe,0xff,0xfe,0x7f,0xff]]);
assert.deepEqual(Bitmap.indicesFromPlanes(planes,width,height),fixture);
const fullFrame=new Uint8Array(width*height);
for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
  fullFrame[y*width+x]=(x*71+y*13+(x>>2)*(y>>3))%3;
}
assert.equal(Bitmap.crc32(...Bitmap.planesFromIndices(fullFrame,width,height)),0x6850b4db);
const compile=Bitmap.compile(planes,width,height);
assert.deepEqual([...compile.packed.subarray(0,3)],[0x60,0x02,0x40]);
assert.deepEqual(Bitmap.decodePaletteRuns(compile.rle,width*height),fixture);
assert.equal(compile.metadata.files['screen.bin'].rowStride,50);
assert.equal(compile.metadata.files['screen.bwr2.bin'].rowStride,100);
assert.equal(Bitmap.crc32(Buffer.from('123456789')),0xcbf43926);
assert.deepEqual(Bitmap.planesFromIndices(Uint8Array.of(0,1,2,0,2,1),3,2).map(x=>[...x]),
  [[0x9f,0x9f],[0xdf,0xbf]]);
assert.throws(()=>Bitmap.decodeWireChunks([new Uint8Array([0x80])],3),RangeError);
assert.throws(()=>Bitmap.decodePaletteRuns(Uint8Array.of(7,3),7),RangeError);
assert.match(Bitmap.cArray(...planes,width,height),/SCREEN_PLANE_STRIDE 50/);

for (const reported of [20,80,244]) {
  for (const modern of [true,false]) {
    const plan=Transfer.packets(planes,{reported,requested:120,modern,rle:true});
    assert(plan.output.every(({packet})=>packet.length<=Math.min(reported,120)));
    assert.equal(plan.compressed,modern);
    assert.equal(plan.crc,Bitmap.crc32(...planes));
    const [firstRed] = plan.output.slice(plan.output.findIndex(chunk=>chunk.endsPlane)+1);
    assert.equal(firstRed.packet[1],modern?7:0x00);
    assert.equal(plan.output[0].packet[1],modern?6:0x0f);
    assert.equal(plan.output.at(-1).endsPlane,true);
  }
}

for (const template of Object.values(Templates.builtins)) Templates.readSchema(template);
const todo = Templates.readSchema(Templates.builtins.todo);
const values = Templates.resolve(todo,{items:'one\ntwo'},{now:new Date(2026,0,4)});
assert.equal(values.get('date'),'2026-01-04');
assert.equal(values.get('items'),'one\ntwo');
assert.equal(Templates.dateParts('2025-02-29'),null);
assert.deepEqual(Templates.dateParts('2024-02-29'),[2024,2,29]);
assert.equal(Templates.wifiPayload('A;B','a:b','WPA'),'WIFI:T:WPA;S:A\\;B;P:a\\:b;;');
assert.equal(Templates.wifiPayload('Open','hidden','nopass'),'WIFI:T:nopass;S:Open;P:;;');
assert.throws(()=>Templates.wifiPayload('Office','','WPA'));
assert.throws(()=>Templates.readSchema({...todo,widgets:[{type:'text',x:400,w:1,y:0,h:1}]}));
assert.throws(()=>Templates.readSchema({...todo,widgets:[{type:'text',x:0,w:1,y:0,h:1,value:{bind:'missing'}}]}));
const wifi = Templates.readSchema(Templates.builtins.wifi);
assert(!wifi.variables.find(v=>v.type==='secret').default);
assert.throws(()=>Templates.readSchema({...wifi,widgets:[{type:'text',x:0,w:1,y:0,h:1,value:{bind:'password'}}]}));

async function sendTest() {
  const plan=Transfer.packets(planes,{reported:244,requested:244,modern:false});
  let index=0,lastResponse=0;
  const stats=await Transfer.send(plan,{ackEvery:10,connected:()=>true,
    write(packet,response) {
      const {endsPlane}=plan.output[index++];
      assert.equal(response,index-lastResponse===10||endsPlane);
      if (response) lastResponse=index;
    },progress() {}});
  assert.equal(stats.count,124);
  assert.equal(stats.responses,14);
  let attempts=0;
  await assert.rejects(()=>Transfer.send(plan,{ackEvery:10,connected:()=>attempts<3,
    async write(){attempts++;},progress(){}}),/連線已中斷/);
  assert.equal(attempts,3);
  console.log('Studio unit tests: 8 dither kernels, mixed BWR, both packet formats, batching and templates passed');
}
sendTest().catch(error=>{console.error(error);process.exitCode=1;});
