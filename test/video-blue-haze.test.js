import test from 'node:test';
import assert from 'node:assert/strict';
import {correctVideo} from '../public/engine.js';

// Independent full-range curve evaluated at these RGB values before LUT interpolation.
const patches=[
  [[0,0,0],[0,0,0]],[[255,255,255],[255,255,255]],[[224,70,41],[224,70,41]],
  [[1,92,218],[1,92,218]],[[59,110,145],[75,94,107]],[[90,132,164],[111,121,119]],
  [[40,75,98],[46,62,72]],[[110,130,145],[120,123,107]],[[180,205,233],[238,243,247]],
  [[220,233,250],[252,254,255]],[[14,148,186],[32,141,172]],[[165,121,78],[165,121,78]]
];
test('Blue Haze matches foreground, water, highlight and boundary patches without an Auto analysis',()=>{
  for(const [input,expected] of patches){
    const pixels=Uint8ClampedArray.from([...input,93]);
    correctVideo(pixels,null,100,'blue-haze');
    for(let c=0;c<3;c++)assert.ok(Math.abs(pixels[c]-expected[c])<=1);
    assert.equal(pixels[3],93);
  }
});
test('tuned Blue Haze preserves input at zero and follows the reduced warmth and softer water transition',()=>{
  // Independent full-range reference for grass, distant water, shark, saturated
  // water, pale sand, neutral gray, and warm skin. Allow LUT interpolation error.
  const inputs=[[110,130,145],[81,151,210],[59,116,163],[14,118,211],[180,205,233],[128,128,128],[200,112,80]];
  const expected={
    25:[[111,128,139],[84,151,207],[61,113,155],[14,118,211],[197,218,240],[128,128,128],[200,112,80]],
    75:[[116,124,122],[96,149,193],[71,105,134],[14,118,211],[226,236,248],[128,128,128],[200,112,80]]
  };
  const original=Uint8ClampedArray.from(inputs.flatMap((rgb,i)=>[...rgb,i*31]));
  const identity=original.slice();correctVideo(identity,null,0,'blue-haze');assert.deepEqual(identity,original);
  let earlier;
  for(const strength of [75,25,75]){
    const pixels=original.slice();correctVideo(pixels,null,strength,'blue-haze');
    for(let i=0;i<inputs.length;i++){
      for(let c=0;c<3;c++)assert.ok(Math.abs(pixels[i*4+c]-expected[strength][i][c])<=2);
      assert.equal(pixels[i*4+3],original[i*4+3]);
    }
    if(strength===75&&earlier)assert.deepEqual(pixels,earlier);
    if(strength===75)earlier=pixels;
    const strips=original.slice();
    for(let i=0;i<strips.length;i+=8)correctVideo(strips.subarray(i,i+8),null,strength,'blue-haze');
    assert.deepEqual(strips,pixels);
  }
});

test('cool shadows stay distinct from black through the lower midtones',()=>{
  for(const strength of [25,75,100]){
    const ramp=[];
    for(let n=0;n<=100;n+=4)ramp.push(n,n+10,n+30,255);
    const pixels=Uint8ClampedArray.from(ramp);
    correctVideo(pixels,null,strength,'blue-haze');
    let previous=0;
    for(let i=0;i<pixels.length;i+=4){
      const y=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
      assert.ok(y>=previous+2,'adjacent shadow steps merged or reversed');
      previous=y;
    }
  }
});
