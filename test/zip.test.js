import test from 'node:test';
import assert from 'node:assert/strict';
import {batchZip} from '../public/zip.js';

test('ZIP keeps payloads, UTF-8 filenames, unique safe paths and matching central directory',async()=>{
  const files=['réef.jpg','RÉEF.jpg','../reef.jpg','CON.txt'].map(name=>new File(['123456789'],name));
  const data=Buffer.from(await (await batchZip(files,'Dive')).arrayBuffer());
  const end=data.length-22,central=data.readUInt32LE(end+16);
  assert.equal(data.readUInt32LE(end),0x06054b50);
  assert.equal(data.readUInt16LE(end+10),4);
  let offset=0,entry=central;
  for(const name of ['réef.jpg','RÉEF (2).jpg','_reef.jpg','_CON.txt']){
    const length=data.readUInt16LE(offset+26),start=offset+30+length;
    assert.equal(data.readUInt32LE(offset),0x04034b50);
    assert.equal(data.readUInt16LE(offset+6),0x800);
    assert.equal(data.readUInt32LE(offset+14),0xcbf43926);
    assert.equal(data.toString('utf8',offset+30,start),'Dive/'+name);
    assert.equal(data.toString('utf8',start,start+9),'123456789');
    assert.equal(data.readUInt32LE(entry),0x02014b50);
    assert.equal(data.readUInt32LE(entry+42),offset);
    assert.equal(data.toString('utf8',entry+46,entry+46+length),'Dive/'+name);
    offset=start+9;entry+=46+length;
  }
  assert.equal(offset,central);assert.equal(entry,end);
});
test('ZIP rejects oversize collections without reading file data',async()=>{
  await assert.rejects(batchZip([{size:0xffffffff}],'Dive'),/4 GiB/);
});
