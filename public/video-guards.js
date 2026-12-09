const bad=message=>{throw Error(message);};
const tag=(b,p)=>String.fromCharCode(...b.subarray(p,p+4));
function header(bytes,p,end){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(p+8>bytes.length)bad('Incomplete movie header.');
  let size=view.getUint32(p),length=8;
  if(size===1){if(p+16>bytes.length)bad('Incomplete extended movie header.');size=Number(view.getBigUint64(p+8));length=16;}
  if(size===0)size=end-p;
  if(!Number.isSafeInteger(size)||size<length||p+size>end)bad('Invalid movie box size.');
  return {type:tag(bytes,p+4),start:p,data:p+length,end:p+size};
}
function children(bytes,start,end,quickTimeTerminator=false){
  const result=[];for(let p=start;p<end;){
    if(quickTimeTerminator&&end-p===4&&bytes.subarray(p,end).every(n=>n===0))break;
    const box=header(bytes,p,end);result.push(box);p=box.end;
    if(result.length>4096)bad('Movie metadata is too complex.');}
  return result;
}
function checkEntry(type,bytes){
    const entries=children(bytes,8,bytes.length);
    if(entries.length!==1)bad('Changing track formats are unsupported.');
    const e=entries[0];
    if(type==='soun'&&e.type!=='mp4a')bad('Audio must be unencrypted AAC.');
    if(type==='vide'){
      if(!['avc1','avc3','hvc1','hev1'].includes(e.type))bad('Choose an unencrypted H.264 or HEVC SDR clip.');
      const configs=children(bytes,e.data+78,e.end,true);
      if(configs.some(b=>['dvcC','dvvC','mdcv','clli','sinf'].includes(b.type)))bad('HDR, Dolby Vision and protected media are unsupported.');
      const hevc=e.type==='hvc1'||e.type==='hev1',config=configs.find(b=>b.type===(hevc?'hvcC':'avcC'));
      if(!config)bad('Missing video codec configuration.');
      if(hevc&&(config.end-config.data<19||(bytes[config.data+1]&31)!==1||(bytes[config.data+17]&7)||(bytes[config.data+18]&7)))bad('Only 8-bit HEVC Main SDR is supported.');
      if(!hevc&&![66,77,88,100].includes(bytes[config.data+1]))bad('Only 8-bit standard H.264 profiles are supported.');
    }
}
// Skip media and sample tables by their declared lengths. Only read codec descriptions.
export async function inspectMovieFile(file){
  if(!file.size)bad('This video file is empty.');
  async function* boxes(start,end){
    for(let pos=start;pos<end;){
      const bytes=new Uint8Array(await file.slice(pos,Math.min(pos+16,end)).arrayBuffer());
      const h=header(bytes,0,end-pos);
      yield {type:h.type,data:pos+h.data,end:pos+h.end};
      pos+=h.end;
    }
  }
  async function find(parent,type){
    for await(const b of boxes(parent.data,parent.end))if(b.type===type)return b;
    bad('Missing movie metadata: '+type+'.');
  }
  async function data(b,max){
    if(b.end-b.data>max)bad('Movie codec description is too large.');
    return new Uint8Array(await file.slice(b.data,b.end).arrayBuffer());
  }
  const moov=await find({data:0,end:file.size},'moov');
  const tracks=[];
  for await(const track of boxes(moov.data,moov.end)){
    if(track.type!=='trak')continue;
    if(tracks.length>=12)bad('Movie has too many tracks.');
    const mdia=await find(track,'mdia'),handler=await find(mdia,'hdlr');
    if(handler.end-handler.data<12)bad('Incomplete track handler.');
    const type=tag(new Uint8Array(await file.slice(handler.data+8,handler.data+12).arrayBuffer()),0);
    if(['meta','mdta','tmcd'].includes(type)){tracks.push('ancillary');continue;}
    if(!['vide','soun'].includes(type))bad('Extra subtitle or unrecognized tracks are unsupported.');
    const stbl=await find(await find(mdia,'minf'),'stbl');
    const desc=await data(await find(stbl,'stsd'),1024*1024);
    checkEntry(type,desc);
    tracks.push(type);
  }
  if(tracks.filter(t=>t==='vide').length!==1||tracks.filter(t=>t==='soun').length>1)bad('Choose one video track with at most one audio track.');
  return {ancillary:tracks.filter(t=>t==='ancillary').length};
}
export function exportRange(duration,selection){
  const start=selection?.start??0,end=selection?.end??duration;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration||end<=start)
    throw Error('Choose an end time after the start and within the clip.');
  return {start,end,trimmed:start!==0||end!==duration};
}
export function checkGeometry(w,h,ratio,matrix){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w%2||h%2||
    Math.max(w,h)>3840||Math.min(w,h)>2160)bad('Choose an even-sized clip up to 3840 × 2160, landscape or portrait.');
  if(ratio.num!==ratio.den)bad('Non-square pixels are unsupported.');
  const [a,b,u,c,d,v,,,z]=matrix;
  if(![a,b,c,d].every(n=>[-1,0,1].includes(n))||a*d-b*c!==1||
    a*a+b*b!==1||c*c+d*d!==1||u!==0||v!==0||z!==1)bad('Custom movie transforms are unsupported.');
}
export function planExport(w,h,duration,fps,audioRate,mode){
  const small=mode==='both'||mode==='compress';
  const uhd=Math.max(w,h)>1920||Math.min(w,h)>1080;
  const scale=small?Math.min(1,1280/Math.max(w,h),720/Math.min(w,h)):1;
  const width=Math.max(2,2*Math.round(w*scale/2)),height=Math.max(2,2*Math.round(h*scale/2));
  const rate=small?Math.round(Math.min(4000000,Math.max(180000,width*height*Math.max(16,fps)*.105))):
    Math.round(Math.min(uhd?64000000:16000000,Math.max(900000,width*height*fps*.20)));
  return {width,height,rate,estimatedBytes:Math.ceil(duration*(rate+audioRate)/8),small};
}
export function checkColor(cs,hdr){
  if(hdr||['bt2020','smpte432','smpte431'].includes(cs.primaries)||
    ['pq','hlg','smpte2084','arib-std-b67','linear'].includes(cs.transfer))bad('HDR and wide-gamut video are unsupported. Choose a standard SDR clip.');
}
