import {analyze,correct} from './engine.js';
const MAX_PIXELS=18000000, MAX_FILE=64*1024*1024;
function dimensions(width,height,format){
  if(!width||!height||width*height>MAX_PIXELS||Math.max(width,height)>10000)throw Error('Image exceeds the 18 MP / 10,000 px working limit or has invalid dimensions.');
  return {width,height,format};
}
export async function inspect(file){
  if(file.size>MAX_FILE)throw Error('File exceeds the 64 MiB working limit.');
  if(/\.(mov|mp4|m4v)$/i.test(file.name)||file.type.startsWith('video/'))throw Error('Open this clip in Video.');
  if(/\.(dng|raw|heic|heif|avif)$/i.test(file.name))throw Error('Choose a JPEG, PNG or WebP still. RAW and HEIF-family photos need conversion first.');
  const b=new Uint8Array(await file.slice(0,1024*1024).arrayBuffer());
  const v=new DataView(b.buffer), tag=(i,n)=>String.fromCharCode(...b.subarray(i,i+n));
  if(b[0]===255&&b[1]===216){
    let p=2;
    while(p+8<b.length){
      if(b[p++]!==255)break;
      while(b[p]===255)p++;
      const m=b[p++],len=v.getUint16(p);
      if([192,193,194].includes(m)){
        if(b[p+2]!==8)throw Error('Only 8-bit JPEG input is supported.');
        return dimensions(v.getUint16(p+5),v.getUint16(p+3),'JPEG');
      }
      if(len<2||m===218||m===217)break;
      p+=len;
    }
  }
  if(b.length>=33&&tag(1,3)==='PNG'&&tag(12,4)==='IHDR'){
    let p=8;
    while(p+8<=b.length){const kind=tag(p+4,4);if(kind==='acTL')throw Error('Animated PNG is unsupported.');if(kind==='IDAT')return dimensions(v.getUint32(16),v.getUint32(20),'PNG');p+=8+4+v.getUint32(p);}
  }
  if(b.length>=30&&tag(0,4)==='RIFF'&&tag(8,4)==='WEBP'){
    const kind=tag(12,4), u24=i=>b[i]+256*b[i+1]+65536*b[i+2];
    if(kind==='VP8X'){if(b[20]&2)throw Error('Animated WebP is unsupported.');return dimensions(1+u24(24),1+u24(27),'WebP');}
    if(kind==='VP8 ')return dimensions(v.getUint16(26,true)&16383,v.getUint16(28,true)&16383,'WebP');
    if(kind==='VP8L'){const packed=v.getUint32(21,true);return dimensions((packed&16383)+1,((packed>>>14)&16383)+1,'WebP');}
  }
  throw Error('Unsupported or unreadable still. Download the original locally, then try a JPEG, PNG or WebP.');
}
function canvas(w,h){
  let c;
  if(typeof document==='undefined')c=new OffscreenCanvas(w,h);
  else {c=document.createElement('canvas');c.width=w;c.height=h;}
  return c;
}
function context(c){const ctx=c.getContext('2d',{colorSpace:'srgb',willReadFrequently:true});if(!ctx)throw Error('Device canvas memory limit reached.');return ctx;}
async function decode(file){
  if(typeof createImageBitmap==='function'){
    try{return await createImageBitmap(file,{imageOrientation:'from-image',colorSpaceConversion:'default'});}catch(e){if(typeof document==='undefined')throw e;}
  }
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();return img;}finally{URL.revokeObjectURL(url);}
}
async function encode(c,type,quality){
  const blob=c.convertToBlob?await c.convertToBlob({type,quality}):await new Promise(resolve=>c.toBlob(resolve,type,quality));
  if(!blob||blob.type!==type)throw Error('The requested image encoder is unavailable.');
  return blob;
}
function draw(image,w,h){
  const c=canvas(w,h),ctx=context(c);
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
  return c;
}
export async function render(job,notify=()=>{}){
  const {file,kind,opts={}}=job;
  const meta=await inspect(file);
  let img,small,full;
  try{
    img=await decode(file);
    const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
    if(!((w===meta.width&&h===meta.height)||(h===meta.width&&w===meta.height)))throw Error('Decoded dimensions differ from the file header.');
    const scale=Math.min(1,(kind==='thumb'?80:800)/Math.max(w,h));
    small=draw(img,Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
    if(kind==='thumb')return {blob:await encode(small,'image/jpeg',.8),width:w,height:h,format:meta.format};
    const sc=context(small),pixels=sc.getImageData(0,0,small.width,small.height);
    const stats=analyze(pixels.data,small.width),enabled=opts.mode!=='compress'&&!opts.original;
    if(kind==='preview'){
      if(enabled){correct(pixels.data,stats,opts.strength,opts.preset);sc.putImageData(pixels,0,0);}
      return {blob:await encode(small,'image/png'),width:w,height:h,autoShade:stats.autoShade,autoBalance:stats.autoBalance};
    }
    full=draw(img,w,h);img.close?.();img=null;
    const fc=context(full);
    if(enabled&&opts.strength>0){
      const rows=Math.max(1,Math.floor(160000/w));
      for(let y=0;y<h;y+=rows){
        const block=fc.getImageData(0,y,w,Math.min(rows,h-y));correct(block.data,stats,opts.strength,opts.preset);fc.putImageData(block,0,y);
        notify(Math.round((y+block.height)/h*85));
        if(typeof document!=='undefined')await new Promise(r=>setTimeout(r,0));
      }
    }
    const blob=await encode(full,'image/jpeg',opts.mode==='correct'?.98:opts.quality);
    full.width=1;full.height=1;
    const check=await decode(blob);
    try{if((check.naturalWidth||check.width)!==w||(check.naturalHeight||check.height)!==h)throw Error('JPEG dimension verification failed.');}
    finally{check.close?.();}
    return {blob,width:w,height:h};
  }finally{img?.close?.();for(const c of [small,full])if(c){c.width=1;c.height=1;}}
}
