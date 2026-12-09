import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,correct} from '../public/engine.js';
function process(rgb,intensity=100,preset='natural'){const d=Uint8ClampedArray.from([...rgb,255]);correct(d,analyze(d),intensity,preset);return Array.from(d).slice(0,3);}
test('neutral sand and white highlights preserve identity',()=>{for(const x of [64,180,255])assert.deepEqual(process([x,x,x]),[x,x,x]);});
test('zero intensity and no residual red preserve identity',()=>{assert.deepEqual(process([65,160,175],0),[65,160,175]);assert.deepEqual(process([0,110,170]),[0,110,170]);});
test('adaptive cyan correction is bounded and stronger preset increases red',()=>{const input=[65,160,175],out=process(input),strong=process(input,100,'strong');assert.ok(out[0]>65&&out[0]<105);assert.ok(strong[0]>out[0]);assert.ok(out[1]>=150&&out[2]>167);});
test('protect blue water, dark pixels, highlights and near-absent red',()=>{for(const [rgb,tolerance] of [[[15,70,175],3],[[3,8,10],1],[[216,247,255],1],[[1,150,160],2]])assert.ok(Math.abs(process(rgb)[0]-rgb[0])<=tolerance);});
test('same input is deterministic and leaves alpha unchanged',()=>{const data=Uint8ClampedArray.from([55,150,170,255,25,85,110,200]);const a=data.slice(),b=data.slice(),s=analyze(data);correct(a,s);correct(b,s);assert.deepEqual(a,b);assert.equal(a[7],200);});
