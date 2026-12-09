import {correctVideo} from './engine.js';
import {exportRange} from './video-guards.js';
const $=id=>document.getElementById(id);
let file=null,valid=false,originalURL=null,outputURL=null,shareFile=null,loading=false,running=false,state=null;
let sequence=0;
let frame=null,readingFrame=false,showInput=false,paint=0;
let hazeStrength=75,otherStrength=100,usingHaze=false;
const session=crypto.randomUUID?.().slice(0,8)||Date.now().toString(36);
const bytes=n=>n.toLocaleString()+' B';
let canCompare=false,comparison=null,comparisonURL=null,comparisonFile=null,comparisonView=0;
function comparisonStrength(){return usingHaze?Number($('videoStrength').value):hazeStrength;}
function clearComparison(){
  clearVideo($('motionResult'));
  if(comparisonURL)URL.revokeObjectURL(comparisonURL);
  comparisonURL=comparisonFile=comparison=null;comparisonView=0;
  $('motionDownload').removeAttribute('href');$('motionOutput').hidden=true;
}
function setComparisonView(){
  const player=$('motionResult'),single=comparisonView!==0;
  player.style.aspectRatio=single?comparison.width+'/'+comparison.height:'auto';
  player.style.objectFit=single?'cover':'contain';
  player.style.objectPosition=comparisonView===2?'right bottom':'left top';
  const names=['Both views','Original','Corrected'];
  $('motionToggle').textContent='Show '+['original','corrected','both'][comparisonView];
  $('motionView').textContent=names[comparisonView];
}
$('motionToggle').onclick=()=>{comparisonView=(comparisonView+1)%3;setComparisonView();};
$('motionRemove').onclick=clearComparison;
$('motionCancel').onclick=()=>$('videoCancel').click();
$('motionResult').onplay=()=>$('videoOriginal').pause();
$('videoOriginal').onplay=()=>$('motionResult').pause();
$('motionShare').onclick=async()=>{
  try{if(comparisonFile)await navigator.share({files:[comparisonFile]});}
  catch(e){if(e.name!=='AbortError')$('videoStatus').textContent='Use Save sample to keep the MP4.';}
};
$('motionMake').onclick=async()=>{
  if(!canCompare||running||loading||readingFrame||busy())return;
  const source=$('videoOriginal'),strength=comparisonStrength();
  source.pause();$('motionResult').pause();
  const time=source.currentTime||0;
  running=true;state={cancelled:false,comparison:true};sync();
  $('motionStatus').textContent='Making a two-second comparison on this device…';
  progress($('motionStatus').textContent,0);
  try{
    const {makeMotionComparison}=await import('./video-engine.js');
    const result=await makeMotionComparison(file,time,strength,state);
    if(state.cancelled)throw Error('Cancelled.');
    clearComparison();comparison=result;
    comparisonFile=new File([result.blob],'Dive-Studio-comparison-'+session+'-'+(++sequence)+'.mp4',{type:'video/mp4'});
    comparisonURL=URL.createObjectURL(comparisonFile);
    $('motionResult').src=comparisonURL;$('motionDownload').href=comparisonURL;$('motionDownload').download=comparisonFile.name;
    $('motionDetails').textContent=result.start.toFixed(2)+' s in original · '+result.duration.toFixed(2)+' s · '+bytes(comparisonFile.size)+' · silent MP4';
    $('motionShare').hidden=!navigator.canShare?.({files:[comparisonFile]});
    $('motionOutput').hidden=false;setComparisonView();
    $('videoStatus').textContent='Comparison ready.';$('motionOutput').scrollIntoView({block:'nearest'});
    $('motionResult').play().catch(()=>{});
  }catch(e){$('videoStatus').textContent=state.cancelled?'Comparison cancelled.':'Comparison unavailable. '+e.message;}
  finally{$('motionStatus').textContent=$('videoStatus').textContent;running=false;state=null;sync();}
};
function busy(){return document.documentElement.dataset.photoBusy==='true';}
let clipInfo=null;
function selectedRange(){
  return exportRange(clipInfo.duration,$('rangeMode').value==='trim'
    ?{start:$('trimStart').valueAsNumber,end:$('trimEnd').valueAsNumber}:undefined);
}
function syncRange(locked){
  $('videoRange').hidden=!valid;
  $('videoRange').disabled=locked;
  $('trimControls').hidden=$('rangeMode').value!=='trim';
  if(!valid)return false;
  try{
    const {start,end}=selectedRange(),seconds=end-start;
    $('rangeInfo').textContent=seconds.toFixed(2)+' seconds selected · estimated MP4 '+bytes(Math.ceil(clipInfo.plan.estimatedBytes*seconds/clipInfo.duration))+'.';
    return true;
  }catch(e){$('rangeInfo').textContent=e.message;return false;}
}
$('rangeMode').onchange=()=>sync();
for(const edge of ['Start','End']){
  $('trim'+edge).oninput=()=>sync();
  $('mark'+edge).onclick=()=>{
    const player=$('videoOriginal');player.pause();
    $('trim'+edge).value=Math.min(clipInfo.duration,Math.round(player.currentTime*1000)/1000);
    sync();
  };
}
function sync(){
  const locked=loading||running||readingFrame;
  const rangeValid=syncRange(locked);
  $('videoFiles').disabled=locked;$('videoProcess').disabled=locked||!rangeValid||!clipInfo?.canExport;
  $('videoMode').disabled=locked;$('videoPreset').disabled=$('videoStrength').disabled=locked||$('videoMode').value==='compress';
  $('videoCancel').hidden=!running;$('videoCancel').disabled=!!state?.cancelled;
  $('photoTab').disabled=locked;$('videoProgress').hidden=!running;
  $('frameTuning').hidden=!valid||!usingHaze||$('videoMode').value==='compress';
  $('captureFrame').disabled=$('frameCompare').disabled=locked;
  $('motionTools').hidden=!canCompare;$('motionMake').disabled=locked;
  $('motionCancel').hidden=!state?.comparison;$('motionCancel').disabled=!!state?.cancelled;
  $('motionHint').textContent='Original and Reduce blue haze at '+comparisonStrength()+'%. Starts at the playhead. The sample stays on this device until you share it.';
  document.documentElement.dataset.videoBusy=String(locked);
  document.dispatchEvent(new Event('studio-video-state'));
}
function showVideo(on){
  if(on&&busy()||!on&&(loading||running||readingFrame))return;
  $('videoStudio').hidden=!on;$('photoStudio').hidden=on;
  $('photoTab').setAttribute('aria-pressed',String(!on));$('videoTab').setAttribute('aria-pressed',String(on));
  if(!on){$('videoOriginal').pause();$('videoResult').pause();$('motionResult').pause();}
  else if(!file&&(!globalThis.VideoDecoder||!globalThis.VideoEncoder))$('videoStatus').textContent='Video export needs a WebCodecs decoder and encoder. Try current Safari on iPhone or Chrome on desktop.';
}
$('photoTab').onclick=()=>showVideo(false);$('videoTab').onclick=()=>showVideo(true);
if(location.hash==='#video'||location.pathname.endsWith('/video.html'))showVideo(true);
window.addEventListener('hashchange',()=>showVideo(location.hash==='#video'));
export async function openVideoFile(selected){
  if(busy()||running||loading||readingFrame)return;
  showVideo(true);
  $('videoStudio').scrollIntoView({block:'start'});
  await checkFile(selected,true);
}
function drawPreview(){
  if(!frame)return;
  const canvas=$('frameCanvas'),strength=Number($('videoStrength').value);
  if(!showInput){
    frame.work.data.set(frame.pixels.data);
    correctVideo(frame.work.data,null,strength,'blue-haze');
  }
  canvas.getContext('2d').putImageData(showInput?frame.pixels:frame.work,0,0);
  $('frameCaption').textContent=(showInput?'Original':'Reduce blue haze · '+strength+'%')+' · '+frame.time.toFixed(2)+' s';
  $('frameCompare').textContent=showInput?'View correction':'View original';
  $('frameCompare').setAttribute('aria-pressed',String(showInput));
}
function clearPreview(){
  cancelAnimationFrame(paint);frame=null;showInput=false;
  $('frameSample').hidden=true;$('frameStatus').textContent='';
  $('frameCanvas').width=$('frameCanvas').height=1;
}
$('captureFrame').onclick=async()=>{
  if(!valid||loading||running||readingFrame||!usingHaze)return;
  const original=$('videoOriginal');original.pause();
  const time=original.currentTime;
  clearPreview();readingFrame=true;sync();$('frameStatus').textContent='Reading frame…';
  try{
    const {readPreviewFrame}=await import('./video-engine.js');
    const result=await readPreviewFrame(file,time);
    const {width,height}=result.pixels,canvas=$('frameCanvas');
    canvas.width=width;canvas.height=height;
    frame={...result,work:canvas.getContext('2d').createImageData(width,height)};
    drawPreview();$('frameSample').hidden=false;$('frameStatus').textContent='';
  }catch(e){$('frameStatus').textContent='Preview unavailable. '+e.message;}
  finally{readingFrame=false;sync();}
};
$('frameCompare').onclick=()=>{showInput=!showInput;drawPreview();};
$('videoStrength').oninput=()=>{
  $('videoAmount').value=$('videoStrength').value+'%';
  sync();
  if(frame){showInput=false;cancelAnimationFrame(paint);paint=requestAnimationFrame(drawPreview);}
};
$('videoPreset').onchange=()=>{
  const nextHaze=$('videoPreset').value==='blue-haze';
  if(nextHaze!==usingHaze){
    if(usingHaze)hazeStrength=Number($('videoStrength').value);
    else otherStrength=Number($('videoStrength').value);
    usingHaze=nextHaze;$('videoStrength').value=usingHaze?hazeStrength:otherStrength;
    $('videoAmount').value=$('videoStrength').value+'%';clearPreview();
  }
  sync();
};
function clearVideo(el){
  el.pause();el.removeAttribute('src');el.load();
}
function release(){
  clearVideo($('videoResult'));if(outputURL)URL.revokeObjectURL(outputURL);
  outputURL=shareFile=null;$('videoDownload').removeAttribute('href');$('videoOutput').hidden=true;
}
$('videoRelease').onclick=release;
$('videoFiles').onchange=()=>{const selected=$('videoFiles').files[0];$('videoFiles').value='';if(selected)checkFile(selected,true);};
$('videoMode').onchange=()=>{if(file)checkFile(file,false);else sync();};
async function checkFile(selected,changed){
  if(running||loading||readingFrame||busy())return;
  clearPreview();
  const restoreTime=changed?0:$('videoOriginal').currentTime;
  loading=true;valid=false;canCompare=false;file=selected;sync();
  $('motionStatus').textContent='';
  if(changed){release();clearComparison();}clearVideo($('videoOriginal'));
  if(originalURL)URL.revokeObjectURL(originalURL);originalURL=null;
  $('videoOriginal').hidden=true;$('videoEmpty').hidden=false;$('videoInfo').textContent=selected.name+' · '+bytes(selected.size);
  $('videoStatus').textContent='Checking clip and device codecs…';
  try{
    const {probe}=await import('./video-engine.js'),info=await probe(file,$('videoMode').value);
    $('videoInfo').textContent+= ' · '+info.width+' × '+info.height+' · '+info.duration.toFixed(2)+' s · '+(info.codec==='avc'?'H.264':'HEVC')+' · '+(info.audio?'AAC audio':'Silent')+(info.ancillary?' · timecode/metadata track omitted':'');
    clipInfo=info;
    if(changed){
      $('rangeMode').value='full';$('trimStart').value='0';$('trimEnd').value=info.duration;
    }
    $('videoStatus').textContent=info.canExport?'Ready to process.':'This device cannot encode the selected output size. Try a sharing copy or compare two seconds.';
    valid=canCompare=true;
  }catch(e){$('videoStatus').textContent='Skipped: '+e.message;
  }finally{
    if(canCompare){
      originalURL=URL.createObjectURL(file);const player=$('videoOriginal');
      player.src=originalURL;player.hidden=false;$('videoEmpty').hidden=true;
      if(restoreTime>0)player.currentTime=restoreTime;
    }
    loading=false;sync();
  }
};
function progress(label,percent){$('videoStatus').textContent=label;$('videoProgress').value=percent;}
async function workerForClip(){
  if(typeof Worker!=='function')return null;
  let worker;
  try{
    worker=new Worker(new URL('./video-worker.js',import.meta.url),{type:'module'});
    const ok=await new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(false),3000);
      worker.onmessage=({data})=>{clearTimeout(timer);resolve(data.ready===true);};
      worker.onerror=e=>{e.preventDefault();clearTimeout(timer);resolve(false);};
      worker.postMessage({kind:'capabilities'});
    });
    if(ok)return worker;
  }catch{}
  worker?.terminate();return null;
}
async function convert(opts,job){
  const worker=await workerForClip();
  if(job.cancelled){worker?.terminate();throw Error('Cancelled.');}
  if(!worker){const {processClip}=await import('./video-engine.js');return processClip(file,opts,job,progress);}
  try{return await new Promise((resolve,reject)=>{
    job.stop=()=>reject(Error('Cancelled.'));
    worker.onmessage=({data})=>{if(data.error)reject(Error(data.error));else if(data.value)resolve(data.value);else progress(data.message,data.percent);};
    worker.onerror=e=>{e.preventDefault();reject(Error('Video worker stopped. Try a shorter clip.'));};
    worker.postMessage({kind:'process',file,opts});
  });}finally{worker.terminate();job.stop=null;}
}
async function verifyPlayerFrame(value,job){
  if(!value.playerCheck)return;
  progress('Checking MP4 playback…',99);
  const player=document.createElement('video'),url=URL.createObjectURL(value.blob);
  player.muted=true;player.playsInline=true;player.preload='auto';
  let timer;
  try{
    await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Export playback verification failed for '+value.playerCheck+'.'));
      timer=setTimeout(fail,20000);
      job.stop=()=>reject(Error('Cancelled.'));
      player.onerror=fail;
      player.onloadeddata=()=>{
        if(player.videoWidth===value.width&&player.videoHeight===value.height)resolve();
        else fail();
      };
      player.src=url;player.load();
    });
  }finally{
    clearTimeout(timer);job.stop=null;player.onloadeddata=player.onerror=null;
    clearVideo(player);URL.revokeObjectURL(url);
  }
}
$('videoProcess').onclick=async()=>{
  if(!valid||running||loading||readingFrame||busy())return;
  running=true;state={cancelled:false,stop:null};sync();$('videoOriginal').pause();$('motionResult').pause();release();progress('Preparing video…',0);
  let wake;
  try{
    wake=await navigator.wakeLock?.request('screen').catch(()=>null);
    const mode=$('videoMode').value;
    const range=selectedRange();
    const value=await convert({mode,range,preset:$('videoPreset').value,strength:Number($('videoStrength').value)},state);
    if(state.cancelled)throw Error('Cancelled.');
    await verifyPlayerFrame(value,state);
    if(state.cancelled)throw Error('Cancelled.');
    if(!range.trimmed&&mode==='compress'&&value.blob.size>=file.size){
      $('videoStatus').textContent='Skipped · no savings. Original '+bytes(file.size)+', encoded '+bytes(value.blob.size)+'.';return;
    }
    const stem=file.name.replace(/\.[^.]+$/,'').replace(/[<>:"/\\|?*\u0000-\u001F]/g,'_').slice(0,90)||'clip';
    const suffix={correct:'_corrected_',both:'_corrected_sharing_',compress:'_optimized_'}[mode];
    const name=stem+(range.trimmed?'_trimmed':'')+suffix+session+'_'+(++sequence)+'.mp4';
    shareFile=new File([value.blob],name,{type:'video/mp4'});outputURL=URL.createObjectURL(shareFile);
    $('videoResult').src=outputURL;$('videoDownload').href=outputURL;$('videoDownload').download=name;
    $('videoShare').hidden=!navigator.canShare?.({files:[shareFile]});$('videoOutput').hidden=false;
    const sizeInfo=range.trimmed?'Trim '+range.start.toFixed(2)+'–'+range.end.toFixed(2)+' s · '+bytes(shareFile.size):
      bytes(file.size)+' → '+bytes(shareFile.size)+' ('+((shareFile.size/file.size-1)*100).toFixed(1)+'%)';
    $('videoDetails').textContent=name+' · '+value.width+' × '+value.height+' · '+value.duration.toFixed(2)+' s · '+value.frames+' frames · '+(value.audio?'AAC audio preserved':'Silent')+' · '+sizeInfo;
    if(mode!=='compress')$('videoDetails').textContent+=' · '+$('videoPreset').selectedOptions[0].textContent+' · '+$('videoStrength').value+'%';
    $('videoStatus').textContent='Video complete. Preview and save the new MP4.';
  }catch(e){$('videoStatus').textContent=state.cancelled?'Cancelled. Original clip retained.':'Video failed: '+e.message;}
  finally{await wake?.release().catch(()=>{});running=false;state=null;sync();}
};
$('videoCancel').onclick=()=>{if(state){state.cancelled=true;state.stop?.();$('videoStatus').textContent='Cancelling…';sync();}};
$('videoShare').onclick=async()=>{try{if(shareFile)await navigator.share({files:[shareFile]});}catch(e){if(e.name!=='AbortError')$('videoStatus').textContent='Sharing unavailable. Use Download MP4.';}};
