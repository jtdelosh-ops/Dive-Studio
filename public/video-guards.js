export const MAX_CLIP_BYTES=96*1024*1024, MAX_CLIP_SECONDS=30;
export class FullClipLimit extends Error {}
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
function child(bytes,box,name){
  const match=children(bytes,box.data,box.end).find(b=>b.type===name);
  if(!match)bad('Incomplete movie track metadata.');return match;
}
export function inspectMovieTracks(bytes){
  const tracks=children(bytes,0,bytes.length).filter(b=>b.type==='trak');
  if(tracks.length<1||tracks.length>12)bad('Movie has an unsupported number of tracks.');
  let video=0,audio=0,ancillary=0;
  for(const track of tracks){
    const mdia=child(bytes,track,'mdia'),hdlr=child(bytes,mdia,'hdlr'),type=tag(bytes,hdlr.data+8);
    if(['meta','mdta','tmcd'].includes(type)){ancillary++;continue;}
    if(type==='vide')video++;else if(type==='soun')audio++;else bad('Extra subtitle or unrecognized tracks are unsupported.');
    const stbl=child(bytes,child(bytes,mdia,'minf'),'stbl'),stsd=child(bytes,stbl,'stsd');
    const entries=children(bytes,stsd.data+8,stsd.end);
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
  if(video!==1||audio>1)bad('Choose one video track with at most one audio track.');
  return {ancillary};
}
export async function inspectMovieFile(file,{excerpt=false}={}){
  if(!file.size)bad('This video file is empty.');
  if(!excerpt&&file.size>MAX_CLIP_BYTES)throw new FullClipLimit('Full export accepts up to 96 MiB.');
  let boxes=0;
  for(let p=0;p<file.size;){
    if(++boxes>2048)bad('Movie metadata is too complex.');
    const bytes=new Uint8Array(await file.slice(p,p+16).arrayBuffer());
    const box=header(bytes,0,file.size-p);
    if(box.type==='moov'){
      if(box.end>8*1024*1024)bad('Movie metadata exceeds the 8 MiB limit.');
      return inspectMovieTracks(new Uint8Array(await file.slice(p+box.data,p+box.end).arrayBuffer()));
    }
    p+=box.end;
  }
  bad('Choose a locally available MP4 or MOV movie.');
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
