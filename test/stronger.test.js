import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,correct} from '../public/engine.js';
const stats=analyze(Uint8ClampedArray.from([42,94,130,255]));
function apply(rgb,preset,strength=100){
  return Array.from(correct(Uint8ClampedArray.from([...rgb,255]),stats,strength,preset)).slice(0,3);
}
function luminance(rgb){
  const [r,g,b]=rgb.map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .213*r+.715*g+.072*b;
}
const chroma=rgb=>Math.max(...rgb)-Math.min(...rgb);
test('dark cool mixtures become near-neutral at similar luminance',()=>{
  for(const rgb of [[19,51,83],[0,29,57],[48,80,131],[29,42,69],[61,55,83],[0,5,42],[1,7,64]]){
    const out=apply(rgb,'strong');
    assert.ok(chroma(out)<=5,JSON.stringify({rgb,out}));
    assert.ok(Math.abs(luminance(out)-luminance(rgb))<.001);
  }
});
test('true black, near-black detail, highlights and saturated water stay protected',()=>{
  for(const rgb of [[0,0,0],[3,8,10],[15,70,175],[1,100,225],[216,247,255],[0,3,180]])
    assert.deepEqual(apply(rgb,'strong'),rgb);
});
test('Stronger preserves zero identity and smoothly lowers chroma with intensity',()=>{
  const rgb=[12,42,78];assert.deepEqual(apply(rgb,'strong',0),rgb);
  let previous=chroma(rgb);
  for(const strength of [20,40,60,80,100]){
    const out=apply(rgb,'strong',strength);
    assert.ok(chroma(out)<previous);previous=chroma(out);
    assert.ok(Math.abs(luminance(rgb)-luminance(out))<.001);
  }
});
test('shadow tone gradient retains brightness ordering; red noise does not become hue flecks',()=>{
  let last=0;
  for(let i=0;i<=30;i++){
    const out=apply([i%5,25+i,54+i],'strong');
    const y=luminance(out);assert.ok(y>=last);last=y;assert.ok(chroma(out)<=3);
  }
});
test('warm and leafy colors retain their dominant hue and chroma',()=>{
  for(const rgb of [[110,57,23],[29,100,39]]){
    const out=apply(rgb,'strong');
    assert.equal(out.indexOf(Math.max(...out)),rgb.indexOf(Math.max(...rgb)));
    assert.ok(chroma(out)>chroma(rgb)*.85);
  }
});
