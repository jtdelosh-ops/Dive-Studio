import test from 'node:test';
import assert from 'node:assert/strict';
import {checkGeometry,checkColor,planExport,inspectMovieFile,exportRange} from '../public/video-guards.js';
const identity=[1,0,0,0,1,0,0,0,1],ratio={num:1,den:1};
function box(type,...parts){
  const body=Buffer.concat(parts),head=Buffer.alloc(8);head.writeUInt32BE(8+body.length);head.write(type,4);return Buffer.concat([head,body]);
}
function tn(name,entry){
  const h=Buffer.alloc(12);h.write(name,8);
  return box('trak',box('mdia',box('hdlr',h),box('minf',box('stbl',box('stsd',Buffer.from([0,0,0,0,0,0,0,1]),entry)))));
}
const video=tn('vide',box('avc1',Buffer.alloc(78),box('avcC',Buffer.from([1,100,0,40])),Buffer.alloc(4)));
const audio=tn('soun',box('mp4a',Buffer.alloc(28)));
test('a full export can inspect a large file using bounded header reads',async()=>{
  const MAX_CLIP_BYTES=128*1024*1024;
  const moov=box('moov',video,audio),free=Buffer.alloc(16);
  free.writeUInt32BE(MAX_CLIP_BYTES);free.write('free',4);
  const reads=[];
  const file={size:MAX_CLIP_BYTES+moov.length,slice(start,end){
    reads.push([start,end]);
    const offset=start===0?0:start-MAX_CLIP_BYTES;
    return new Blob([(start===0?free:moov).subarray(offset,offset+end-start)]);
  }};
  assert.deepEqual(await inspectMovieFile(file),{ancillary:0});
  assert.ok(reads.every(([a,b])=>b-a<256));
});
test('whole videos and validated trim windows share the same timeline',()=>{
  assert.deepEqual(exportRange(7200),{start:0,end:7200,trimmed:false});
  assert.deepEqual(exportRange(90,{start:35.25,end:70}),{start:35.25,end:70,trimmed:true});
  for(const [start,end] of [[-1,3],[8,8],[3,2],[2,91],[NaN,9]])
    assert.throws(()=>exportRange(90,{start,end}));
});
test('preview estimates and actual output geometry use the same aspect-preserving plan',()=>{
  const wide=planExport(3840,2160,2,60,96000,'both'),tall=planExport(2160,3840,2,60,96000,'compress');
  assert.deepEqual([wide.width,wide.height,tall.width,tall.height],[1280,720,720,1280]);
  assert.equal(wide.estimatedBytes,Math.ceil(2*(wide.rate+96000)/8));assert.equal(wide.rate,4000000);
  assert.deepEqual([planExport(320,240,1,24,0,'compress').width,planExport(320,240,1,24,0,'correct').height],[320,240]);
  assert.equal(planExport(3840,2160,1,60,0,'correct').width,3840);
});
test('accept upright and quarter-turn square pixel video; reject mirrored, skewed, oversized and HDR video',()=>{
  checkGeometry(3840,2160,ratio,identity);checkGeometry(1080,1920,ratio,[0,1,0,-1,0,0,1080,0,1]);
  for(const m of [[-1,0,0,0,1,0,0,0,1],[1,1,0,0,1,0,0,0,1]])assert.throws(()=>checkGeometry(320,240,ratio,m));
  assert.throws(()=>checkGeometry(4096,2160,ratio,identity));assert.throws(()=>checkGeometry(720,480,{num:4,den:3},identity));
  checkColor({primaries:'bt709',transfer:'bt709'},false);
  assert.throws(()=>checkColor({primaries:'bt2020',transfer:'hlg'},false));assert.throws(()=>checkColor({},true));
});
test('MOV visual sample-entry zero terminator and ancillary timecode are supported',async()=>{
  const blob=new Blob([box('ftyp',Buffer.from('qt  ')),box('moov',video,audio,tn('tmcd',box('tmcd')))]);
  assert.deepEqual(await inspectMovieFile(blob),{ancillary:1});
});
test('guard rejects silently losing extra media, unsupported tracks or encrypted samples',async()=>{
  for(const extra of [video,audio,tn('text',box('text')),tn('vide',box('encv',Buffer.alloc(78)))])
    await assert.rejects(inspectMovieFile(new Blob([box('moov',video,audio,extra)])));
  await assert.rejects(inspectMovieFile(new Blob([box('moov',tn('vide',box('encv',Buffer.alloc(78))))])));
});

import {avcCandidates} from '../build/mediabunny-avc.mjs';

test('AVC fallback retains the preferred config and honors explicit profiles and levels',()=>{
  const config={codec:'avc1.640033',width:3840,height:2160,bitrate:16000000};
  const input=[{config,quantizer:null}];
  const tried=avcCandidates({codec:'avc'},input);
  assert.deepEqual(tried.map(x=>x.config.codec),['avc1.640033','avc1.42e033','avc1.420033','avc1.4d0033']);
  assert.equal(tried[0],input[0]);
  for(const {config:fallback} of tried.slice(1))assert.deepEqual({...fallback,codec:config.codec},config);
  assert.equal(avcCandidates({codec:'avc',fullCodecString:config.codec},input),input);
  assert.equal(avcCandidates({codec:'avc',alpha:'keep'},input),input);
});
