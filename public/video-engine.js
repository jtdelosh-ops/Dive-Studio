import {Input,Output,BlobSource,BufferTarget,StreamTarget,MP4,QTFF,Mp4OutputFormat,Conversion,CanvasSource,VideoSampleSink,EncodedPacketSink,EncodedAudioPacketSource,canEncodeVideo,Quality} from './mediabunny.min.mjs';
import {analyzeClip,correctVideo} from './engine.js';
import {checkColor,checkGeometry,planExport,inspectMovieFile,exportRange} from './video-guards.js';
const open=blob=>new Input({formats:[MP4,QTFF],source:new BlobSource(blob)});
export function codecsAvailable(){return typeof VideoDecoder==='function'&&typeof VideoEncoder==='function'&&typeof VideoFrame==='function';}
const missing='This browser lacks the WebCodecs video decoder or encoder. Try current Safari on iPhone or Chrome on desktop.';
const ensureLive=state=>{if(state.cancelled)throw Error('Cancelled.');};
function makeCanvas(w,h){
  let c;if(typeof document==='undefined')c=new OffscreenCanvas(w,h);
  else {c=document.createElement('canvas');c.width=w;c.height=h;}
  const ctx=c.getContext('2d',{colorSpace:'srgb',willReadFrequently:true,alpha:false});
  if(!ctx)throw Error('Video canvas memory is unavailable.');return ctx;
}
async function inspect(input,mode){
  const [video,audio]=await Promise.all([input.getVideoTracks(),input.getAudioTracks()]);
  const tracks=[...video,...audio];
  const duration=await input.getDurationFromMetadata(tracks)??await input.computeDuration(tracks);
  if(video.length!==1||audio.length>1)throw Error('Choose one video track with at most one AAC audio track.');
  if(!Number.isFinite(duration)||duration<=0)throw Error('The clip has no readable duration.');
  const v=video[0],a=audio[0];
  const [codec,w,h,ratio,matrix,color,hdr,config,first,packets]=await Promise.all([v.getCodec(),v.getDisplayWidth(),v.getDisplayHeight(),v.getPixelAspectRatio(),v.getTransformationMatrix(),v.getColorSpace(),v.hasHighDynamicRange(),v.getDecoderConfig(),v.getFirstTimestamp(),v.computePacketStats(120)]);
  checkGeometry(w,h,ratio,matrix);checkColor(color,hdr);
  if(!['avc','hevc'].includes(codec)||!config)throw Error('H.264 or 8-bit HEVC input is required.');
  if(a&&await a.getCodec()!=='aac')throw Error('Only AAC audio can be preserved.');
  if(packets.packetCount<1||packets.averagePacketRate>60.5)throw Error('Choose a clip of up to 60 fps.');
  const audioRate=a?(await a.computePacketStats(120)).averageBitrate:0;
  const plan=planExport(w,h,duration,packets.averagePacketRate,Number.isFinite(audioRate)?audioRate:0,mode);
  if(!codecsAvailable())throw Error(missing);
  if(!(await VideoDecoder.isConfigSupported(config)).supported||!await v.canDecode())throw Error('This device cannot decode this '+(codec==='avc'?'H.264':'HEVC')+' clip.');
  const canExport=await canEncodeVideo('avc',{width:plan.width,height:plan.height,frameRate:packets.averagePacketRate,quality:new Quality({bitrate:plan.rate})});
  return {v,a,w,h,first,duration,plan,canExport,codec};
}
export async function probe(file,mode='correct'){
  const {ancillary}=await inspectMovieFile(file);const input=open(file);
  try{
    const x=await inspect(input,mode);
    return {width:x.w,height:x.h,duration:x.duration,codec:x.codec,audio:!!x.a,canExport:x.canExport,ancillary,plan:x.plan};
  }finally{input.dispose();}
}
export async function makeMotionComparison(file,time,strength,job){
  const input=open(file);let sourceCtx,pair,output;
  try{
    const [track]=await input.getVideoTracks();
    const [w,h,first,metadataEnd]=await Promise.all([track.getDisplayWidth(),track.getDisplayHeight(),
      track.getFirstTimestamp(),track.getDurationFromMetadata()]);
    const end=metadataEnd??await track.computeDuration(),start=Math.max(first,Math.min(time,end-2));
    const stop=Math.min(start+2,end),scale=Math.min(1,640/Math.max(w,h));
    const width=Math.max(2,2*Math.round(w*scale/2)),height=Math.max(2,2*Math.round(h*scale/2));
    const label=28,rowHeight=height+label,across=height>width;
    const x2=across?width:0,y2=across?0:rowHeight;
    sourceCtx=makeCanvas(width,height);pair=makeCanvas(width+x2,rowHeight+y2);
    pair.fillStyle='#183338';pair.fillRect(0,0,pair.canvas.width,pair.canvas.height);
    pair.fillStyle='white';pair.font='16px system-ui';pair.textBaseline='middle';
    pair.fillText('Original',8,label/2);
    pair.fillText('Reduce blue haze '+strength+'%',x2+8,y2+label/2);
    const target=new BufferTarget();
    output=new Output({target,format:new Mp4OutputFormat({fastStart:'in-memory'})});
    const encoder=new CanvasSource(pair.canvas,{codec:'avc',bitrate:2000000});
    output.addVideoTrack(encoder);await output.start();
    let frames=0,origin,lastEnd;
    const sink=new VideoSampleSink(track);
    for await(const sample of sink.samples(start,stop)){
      try{
        ensureLive(job);
        const t=Math.max(sample.timestamp,start),duration=Math.min(sample.timestamp+sample.duration,stop)-t;
        if(duration<=0)continue;
        if(++frames>125)throw Error('Choose a clip of up to 60 fps for a motion comparison.');
        if(origin===undefined)origin=t;
        sample.draw(sourceCtx,0,0,width,height);
        pair.drawImage(sourceCtx.canvas,0,label);
        const pixels=sourceCtx.getImageData(0,0,width,height);
        correctVideo(pixels.data,null,strength,'blue-haze');
        pair.putImageData(pixels,x2,y2+label);
        await encoder.add(t-origin,duration);
        lastEnd=t+duration;
      }finally{sample.close();}
      if(frames%4===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
    ensureLive(job);
    if(frames<2)throw Error('Choose a part of the clip with at least two frames.');
    encoder.close();await output.finalize();ensureLive(job);
    const blob=new Blob([target.buffer],{type:'video/mp4'});
    return {blob,start:origin,duration:lastEnd-origin,frames,width,height:rowHeight,across};
  }finally{
    if(output?.state==='started')await output.cancel().catch(()=>{});
    input.dispose();
    for(const ctx of [sourceCtx,pair])if(ctx){ctx.canvas.width=1;ctx.canvas.height=1;}
  }
}
// The picker has already validated this file. Decode one oriented sample using
// the same draw path and color space as export, at a size suitable for the phone.
export async function readPreviewFrame(file,time){
  const input=open(file);let sample,ctx;
  try{
    const [track]=await input.getVideoTracks();
    const first=await track.getFirstTimestamp();
    sample=await new VideoSampleSink(track).getSample(Math.max(first,time));
    if(!sample)throw Error('Choose a position inside the original clip and try again.');
    const scale=Math.min(1,640/Math.max(sample.displayWidth,sample.displayHeight));
    const w=Math.max(1,Math.round(sample.displayWidth*scale)),h=Math.max(1,Math.round(sample.displayHeight*scale));
    ctx=makeCanvas(w,h);sample.draw(ctx,0,0,w,h);
    return {pixels:ctx.getImageData(0,0,w,h),time:sample.timestamp};
  }finally{
    sample?.close();input.dispose();if(ctx){ctx.canvas.width=1;ctx.canvas.height=1;}
  }
}
async function sampleClip(info,state){
  const scale=Math.min(1,320/Math.max(info.w,info.h)),w=Math.max(1,Math.round(info.w*scale)),h=Math.max(1,Math.round(info.h*scale));
  const ctx=makeCanvas(w,h),samples=new Uint8ClampedArray(w*h*4*3),sink=new VideoSampleSink(info.v);
  try{for(const [i,fraction] of [.12,.50,.88].entries()){
    ensureLive(state);const sample=await sink.getSample(Math.max(info.first,info.range.start)+fraction*(Math.min(info.videoEnd,info.range.end)-Math.max(info.first,info.range.start)));
    if(!sample)throw Error('Unable to sample this video timeline.');
    try{sample.draw(ctx,0,0,w,h);samples.set(ctx.getImageData(0,0,w,h).data,i*w*h*4);}
    finally{sample.close();}
  }return analyzeClip(samples,w);}
  finally{ctx.canvas.width=1;ctx.canvas.height=1;}
}
// The muxer primarily appends and occasionally patches an MP4 header. Blob parts
// let the browser back completed chunks with storage without a file-sized ArrayBuffer.
function blobOutput(){
  let parts=[],size=0;
  const target=new StreamTarget(new WritableStream({write({position,data}){
    const part=new Blob([data]);
    if(position===size){parts.push(part);size+=part.size;return;}
    if(position>size)throw Error('Unexpected gap in encoded MP4.');
    const previous=new Blob(parts);
    parts=[previous.slice(0,position),part,previous.slice(position+part.size)];
    size=Math.max(size,position+part.size);
  }}),{chunked:true,chunkSize:1024*1024});
  return {target,finish:()=>new Blob(parts,{type:'video/mp4'})};
}
async function* audioPackets(track,range,state){
  const sink=new EncodedPacketSink(track);
  const first=range.trimmed&&range.start>0?await sink.getPacket(range.start):undefined;
  for await(const packet of sink.packets(first??undefined)){
    ensureLive(state);
    if(!range.trimmed){yield packet;continue;}
    if(packet.timestamp>=range.end)break;
    if(packet.timestamp+packet.duration<=range.start)continue;
    yield packet.clone({timestamp:packet.timestamp-range.start,duration:Math.min(packet.duration,range.end-packet.timestamp)});
  }
}
async function times(track,range,state){
  const pts=[],sink=new EncodedPacketSink(track),metadata={metadataOnly:true};
  const from=range?.trimmed?await sink.getKeyPacket(range.start,metadata):null;
  const last=range?.trimmed?await sink.getKeyPacket(range.end,metadata):null;
  const until=last?await sink.getNextKeyPacket(last,metadata):null;
  for await(const packet of sink.packets(from??undefined,until??undefined,metadata)){
    ensureLive(state);
    if(!range?.trimmed)pts.push(packet.timestamp);
    else if(packet.timestamp<range.end&&packet.timestamp+packet.duration>range.start)
      pts.push(Math.max(0,packet.timestamp-range.start));
  }
  return pts.sort((a,b)=>a-b);
}
async function verifyOutput(blob,info,state){
  const output=open(blob);
  try{
    const [v]=await output.getVideoTracks(),[a]=await output.getAudioTracks();
    if(!v||await v.getCodec()!=='avc'||await v.getDisplayWidth()!==info.plan.width||await v.getDisplayHeight()!==info.plan.height||!!a!==!!info.a)throw Error('Export verification failed for tracks or orientation.');
    if(Math.abs(await output.computeDuration()-(info.range.end-info.range.start))>.05)throw Error('Export duration mismatch.');
    const before=await times(info.v,info.range,state),after=await times(v,null,state);
    if(!after.length||before.length!==after.length||before.some((t,i)=>Math.abs(t-after[i])>.005))throw Error('Export frame timing mismatch.');
    if(a){
      if(await a.getCodec()!=='aac')throw Error('Export audio codec mismatch.');
      const original=audioPackets(info.a,info.range,state),copy=new EncodedPacketSink(a).packets();
      try{while(true){
        ensureLive(state);const [left,right]=await Promise.all([original.next(),copy.next()]);
        if(left.done&&right.done)break;
        if(left.done||right.done)throw Error('Export audio packet count mismatch.');
        const p=left.value,q=right.value;
        if(Math.abs(p.timestamp-q.timestamp)>.005||p.data.length!==q.data.length||!p.data.every((b,i)=>b===q.data[i]))throw Error('Export audio timing or packet bytes differ.');
      }}finally{await original.return();await copy.return();}
    }
    // Some Android devices support an MP4 through the media player but do not
    // expose its decoder to WebCodecs. In that case the UI checks the first frame.
    if(!await v.canDecode())return (await v.getCodecParameterString())||'H.264';
    const decoded=await new VideoSampleSink(v).getSample(after[0]);
    if(!decoded)throw Error('Export playback verification failed.');
    decoded.close();
    return null;
  }finally{output.dispose();}
}
async function copyAudio(track,source,range,state){
  if(!track)return;
  const decoderConfig=await track.getDecoderConfig();
  for await(const packet of audioPackets(track,range,state))await source.add(packet,{decoderConfig});
  source.close();
}
export async function processClip(file,opts,state,status){
  await inspectMovieFile(file);const input=open(file);let ctx;
  try{
    const info=await inspect(input,opts.mode);ensureLive(state);
    if(!info.canExport)throw Error('This device cannot encode this output size.');
    info.range=exportRange(info.duration,opts.range);
    info.videoEnd=await info.v.getDurationFromMetadata()??await info.v.computeDuration();
    if(info.range.end<=info.first||info.range.start>=info.videoEnd)throw Error('The selected range contains no video.');
    const applyColor=opts.mode!=='compress'&&opts.strength>0;
    const needsSampling=applyColor&&opts.preset!=='blue-haze';
    status(needsSampling?'Sampling clip…':'Preparing encoder…',0);
    const stats=needsSampling?await sampleClip(info,state):null;ensureLive(state);
    const {width,height,rate}=info.plan;
    ctx=makeCanvas(width,height);let frames=0;
    const storage=blobOutput(),output=new Output({format:new Mp4OutputFormat({fastStart:false}),target:storage.target});
    const audioSource=info.a?new EncodedAudioPacketSource('aac'):null;
    if(audioSource)output.addAudioTrack(audioSource);
    const conversion=await Conversion.init({input,output,composable:true,trim:info.range.trimmed?{start:info.range.start,end:info.range.end}:undefined,tracks:'primary',showWarnings:false,audio:{discard:true},
      video:{codec:'avc',width,height,fit:'contain',quality:new Quality({bitrate:rate}),forceTranscode:true,allowTransformationMetadata:false,
        processedWidth:width,processedHeight:height,process:async sample=>{
          ensureLive(state);frames++;if(sample.displayWidth!==width||sample.displayHeight!==height)throw Error('Video geometry changed.');
          sample.draw(ctx,0,0,width,height);
          if(applyColor){
            const rows=Math.max(1,Math.floor(180000/width));
            for(let y=0;y<height;y+=rows){
              const pixels=ctx.getImageData(0,y,width,Math.min(rows,height-y));
              correctVideo(pixels.data,stats,opts.strength,opts.preset);ctx.putImageData(pixels,0,y);
            }
          }
          if(frames===1||frames%8===0)status('Processing frame '+frames,Math.min(95,Math.max(0,sample.timestamp)/(info.range.end-info.range.start)*95));
          if(typeof document!=='undefined')await new Promise(r=>setTimeout(r,0));
          return ctx.canvas;
        }}});
    if(!conversion.isValid||!conversion.utilizedTracks.includes(info.v))throw Error('Cannot encode this video track on this device.');
    state.stop=()=>{conversion.cancel().catch(()=>{});output.cancel().catch(()=>{});};ensureLive(state);
    try{
      await output.start();
      await Promise.all([conversion.execute(),copyAudio(info.a,audioSource,info.range,state)]);
      ensureLive(state);await output.finalize();
    }catch(e){await output.cancel().catch(()=>{});throw e;}
    state.stop=null;
    const blob=storage.finish();status('Verifying frame timing and audio…',98);
    const playerCheck=await verifyOutput(blob,info,state);ensureLive(state);
    return {blob,playerCheck,width,height,duration:info.range.end-info.range.start,frames,audio:!!info.a};
  }finally{state.stop=null;input.dispose();if(ctx){ctx.canvas.width=1;ctx.canvas.height=1;}}
}
