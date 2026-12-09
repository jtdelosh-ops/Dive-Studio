import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,analyzeClip,correct,correctVideo} from '../public/engine.js';
const width=100,height=50;
function sample(pixel){
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...pixel(x,y),255],4*(y*width+x));
  return data;
}
const water=[1,93,174],reef=[3,174,183];
const mixed=sample((x,y)=>{
  if(y<20)return water;
  const variation=(13*x+3*y)%29-14;return [x%5,reef[1]+variation,reef[2]+variation];
});
const rgb=(fn,pixel,stats,preset='auto',amount=100)=>Array.from(fn(Uint8ClampedArray.from([...pixel,255]),stats,amount,preset)).slice(0,3);
function luminance(rgb){
  const [r,g,b]=rgb.map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .213*r+.715*g+.072*b;
}
test('depleted video mids show a visible Auto correction and Stronger retains luminance',()=>{
  const s=analyzeClip(mixed,width),old=rgb(correct,reef,s),auto=rgb(correctVideo,reef,s),strong=rgb(correctVideo,reef,s,'strong');
  assert.ok(s.videoCyanConfidence>.8);
  assert.ok(auto[0]>old[0]+45&&strong[0]>auto[0]+5);
  for(const out of [auto,strong])assert.ok(Math.abs(luminance(out)-luminance(reef))<.005);
  assert.deepEqual(rgb(correctVideo,water,s),water);
  assert.deepEqual(rgb(correctVideo,reef,s,'auto',0),reef);
});
test('depleted cyan highlights keep a smooth correction through a bright ramp',()=>{
  const s=analyzeClip(mixed,width);
  for(const preset of ['auto','strong']){
    let previous=null;
    for(let g=195;g<=248;g+=2){
      const pixel=[2,g,Math.min(255,g+7)],out=rgb(correctVideo,pixel,s,preset);
      assert.ok(Math.abs(luminance(out)-luminance(pixel))<.006);
      if(previous){
        assert.ok(out[0]>=previous[0],out+' after '+previous);
        assert.ok((out[2]-out[0])-(previous[2]-previous[0])<=2);
      }
      previous=out;
    }
    for(const pixel of [[249,250,252],[255,255,255],water])
      assert.deepEqual(rgb(correctVideo,pixel,s,preset),rgb(correct,pixel,s,preset));
  }
});
test('uniform cyan water and balanced textured scenes keep the previous clip math',()=>{
  for(const data of [sample(()=>[3,129,149]),sample((x,y)=>{const g=80+(x+y)%50;return [g,g,g];})]){
    const s=analyzeClip(data,width);assert.equal(s.videoCyanMask,undefined);
    assert.deepEqual(correctVideo(data.slice(),s,100,'auto'),correct(data.slice(),analyze(data,width),100,'auto'));
  }
});
test('clip-specific statistics are deterministic and ordinary photo pixels are unchanged',()=>{
  const first=analyzeClip(mixed,width),second=analyzeClip(mixed,width),photo=analyze(mixed,width);
  assert.deepEqual(first.videoCyanMask,second.videoCyanMask);assert.equal(photo.videoCyanMask,undefined);
  assert.deepEqual(correct(mixed.slice(),first,80,'strong'),correct(mixed.slice(),photo,80,'strong'));
  assert.deepEqual(correctVideo(mixed.slice(),first,100,'natural'),correct(mixed.slice(),photo,100,'natural'));
  const a=rgb(correctVideo,[0,137,150],first),b=rgb(correctVideo,[3,137,150],first);
  assert.ok(Math.abs(a[0]-b[0])<=3);
});
