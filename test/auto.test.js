import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,correct} from '../public/engine.js';

const width=120,height=60;
function scene(pixel){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...pixel(x,y),255],4*(y*width+x));
  return data;
}
function grain(x,y){return ((13*x+7*y)%23)-11;}
function cool(x,y){const d=grain(x,y);return [19+d,56+d,87+d];}
function neutral(x,y){const gray=105+grain(x,y);return [gray,gray,gray];}
const water=()=>[3,100,216];
function result(rgb,stats,preset='auto',strength=100){
  return Array.from(correct(Uint8ClampedArray.from([...rgb,255]),stats,strength,preset)).slice(0,3);
}
test('flat water and balanced textured frames can receive an exact zero recommendation',()=>{
  for(const pixels of [scene(water),scene(neutral),scene(()=>[12,55,85])]){
    const stats=analyze(pixels,width);assert.equal(stats.autoShade,0);assert.equal(stats.autoBalance,0);
    assert.deepEqual(correct(pixels.slice(),stats,100,'auto'),pixels);
  }
});
test('a small textured subject in predominantly open water does not force an image-wide correction',()=>{
  const field=scene((x,y)=>x<8?cool(x,y):water());
  const s=analyze(field,width);assert.equal(s.autoShade,0);assert.equal(s.autoBalance,0);
});
test('increasing evidence changes shadow recommendation continuously',()=>{
  const fractions=[.015,.035,.065,.14,.35];
  const levels=fractions.map(f=>analyze(scene((x,y)=>x<width*f?cool(x,y):neutral(x,y)),width).autoShade);
  assert.ok(levels[0]<levels[1]&&levels[1]<levels[2],levels.join(', '));
  assert.ok(levels[2]<levels.at(-1));assert.ok(levels.at(-1)>.75);
});
test('Auto balances a textured broad cast without making warm, green or neutral regions gray',()=>{
  const pixels=scene((x,y)=>x<50?cool(x,y):[50+grain(x,y),109+grain(x,y),130+grain(x,y)]);
  const stats=analyze(pixels,width);
  assert.ok(stats.autoBalance>0);
  for(const rgb of [[156,74,43],[48,120,41],[99,99,99],[0,0,0],[0,90,222]])assert.deepEqual(result(rgb,stats),rgb);
  assert.notDeepEqual(result([30,65,95],stats),[30,65,95]);
  assert.deepEqual(result([30,65,95],stats,'auto',0),[30,65,95]);
});
test('preview and full-resolution strips reuse the same scene decision',()=>{
  const image=scene((x,y)=>x<40?neutral(x,y):cool(x,y)),stats=analyze(image,width);
  const full=correct(image.slice(),stats,80,'auto'),strips=image.slice();
  for(let start=0;start<strips.length;start+=4*width*7)correct(strips.subarray(start,start+4*width*7),stats,80,'auto');
  assert.deepEqual(strips,full);
});
