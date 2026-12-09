import {zipDownload} from './zip.js';
import {render} from './media.js';
import {openVideoFile} from './video-ui.js';
const $=id=>document.getElementById(id);
const items=[],results=[], session=crypto.randomUUID?.().slice(0,8)||Date.now().toString(36);
const size=n=>n.toLocaleString()+' B';
let active=null, original=false, busy=false, importing=false, cancelled=false, revision=0, chain=Promise.resolve(), nextResult=0;
const originalZip=zipDownload($('originalZip'),'Download originals ZIP','originals');
const resultZip=zipDownload($('resultZip'),'Download results ZIP','results');
function refreshResultZip(){resultZip(results.filter(r=>r.file).map(r=>r.file));}
const MAX_RESULTS=96*1024*1024;
function element(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function queue(fn){const task=chain.then(fn);chain=task.catch(()=>{});return task;}
let workerEnabled=typeof Worker==='function'&&typeof OffscreenCanvas==='function'&&typeof createImageBitmap==='function';
async function run(job,progress){
  if(!workerEnabled)return render(job,progress);
  try{return await new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if('progress' in data){progress?.(data.progress);return;}
      worker.terminate();data.error?reject(new Error(data.error)):resolve(data.value);
    };
    worker.onerror=e=>{e.preventDefault();worker.terminate();reject(new Error('Worker unavailable'));};worker.postMessage(job);
  });}catch{
    // Some WebKit versions expose the API but cannot decode an otherwise supported image in a worker.
    const value=await render(job,progress);workerEnabled=false;return value;
  }
}
function settings(){return {mode:$('mode').value,strength:Number($('strength').value),preset:$('preset').value,quality:Number($('quality').value),original};}
function sync(){
  document.documentElement.dataset.photoBusy=String(busy||importing);
  const locked=busy||importing||document.documentElement.dataset.videoBusy==='true', compression=$('mode').value==='compress';
  $('files').disabled=locked;$('mode').disabled=locked;$('quality').disabled=locked||$('mode').value==='correct';
  $('preset').disabled=$('strength').disabled=locked||compression;
  $('compare').disabled=locked||!active||compression;
  $('process').disabled=locked||!items.some(i=>i.checked&&!i.error);
  $('clearResults').disabled=busy||!results.length;
  for(const entry of results)entry.remove.disabled=busy;
  $('cancel').hidden=!busy;$('cancel').disabled=cancelled;
  $('strengthLabel').textContent=$('preset').value==='auto'?'Auto intensity · 100% uses the full recommendation':'Intensity';
  $('amount').value=$('strength').value+'%';$('qualityNote').textContent=$('mode').value==='correct'?'Correction-only uses JPEG quality 98%.':'High quality uses 92%. Smaller file uses 80%.';
  for(const i of items){i.checkbox.disabled=locked||!!i.error;i.button.disabled=locked||!!i.error;}
  for(const button of $('list').querySelectorAll('.openVideo'))button.disabled=locked;
}
function preview(){
  const token=++revision,item=active;if(!item)return;
  $('autoNote').hidden=true;
  $('compare').textContent=original?'View correction':'View original';$('compare').setAttribute('aria-pressed',String(original));
  queue(async()=>{
    if(token!==revision||busy)return;
    try{
      const result=await run({file:item.file,kind:'preview',opts:settings()});
      if(token!==revision)return;
      if($('preset').value==='auto'&&$('mode').value!=='compress'){
        const percent=x=>x>0&&x<.005?'<1%':Math.round(100*x)+'%';
        $('autoNote').textContent=(result.autoShade||result.autoBalance)?'Photo recommendation: shadow neutralization '+percent(result.autoShade)+', color balance '+percent(result.autoBalance)+'.':'Photo recommendation: leave colors unchanged.';
        $('autoNote').hidden=false;
      }
      const url=URL.createObjectURL(result.blob);
      try{const img=new Image();img.src=url;await img.decode();if(token!==revision)return;
        const c=$('view');c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);
        c.hidden=false;$('empty').hidden=true;
      }finally{URL.revokeObjectURL(url);}
    }catch(e){if(token===revision)$('status').textContent='Preview unavailable: '+e.message;}
  });
}
function select(item){active=item;original=false;for(const i of items)i.row.setAttribute('aria-current',String(i===item));
  $('current').textContent=item.file.name;sync();preview();
}
function add(file){
  const row=element('div');row.className='item';
  const checkbox=element('input');checkbox.type='checkbox';checkbox.checked=true;checkbox.setAttribute('aria-label','Include '+file.name);
  const button=element('button',file.name),info=element('small','Reading…');button.append(info);row.append(checkbox,button);$('list').append(row);
  const item={file,row,checkbox,button,info,checked:true};
  checkbox.onchange=()=>{item.checked=checkbox.checked;sync();};button.onclick=()=>select(item);items.push(item);return item;
}
$('files').onchange=async()=>{
  const files=Array.from($('files').files);$('files').value='';if(!files.length)return;
  originalZip(files);
  const isVideo=file=>file.type.startsWith('video/')||/\.(mov|mp4|m4v)$/i.test(file.name);
  if(files.length===1&&isVideo(files[0])){await openVideoFile(files[0]);return;}
  importing=true;sync();let count=0;
  for(const file of files){
    $('status').textContent='Reading '+(++count)+' of '+files.length+'…';
    if(isVideo(file)){
      const row=element('div'),button=element('button',file.name);
      row.className='item';button.className='openVideo';button.disabled=true;
      button.append(element('small','Open in Video'));
      button.onclick=()=>openVideoFile(file);row.append(button);$('list').append(row);
      continue;
    }
    const item=add(file);
    try{const result=await queue(()=>run({kind:'thumb',file}));const thumb=element('img');thumb.alt='';thumb.src=URL.createObjectURL(result.blob);
      thumb.onload=()=>URL.revokeObjectURL(thumb.src);item.row.insertBefore(thumb,item.button);
      item.info.textContent=result.format+' · '+result.width+' × '+result.height+' · '+size(file.size);
      if(!active)select(item);
    }catch(e){item.error=e.message;item.checked=item.checkbox.checked=false;item.info.textContent='Skipped · '+e.message;}
  }
  importing=false;$('status').textContent='Finished reading '+files.length+' item(s).';sync();
};
for(const name of ['strength','preset','mode','quality'])$(name).oninput=()=>{original=false;sync();preview();};
$('compare').onclick=()=>{original=!original;preview();};
function removeResult(entry){
  if(entry.url)URL.revokeObjectURL(entry.url);
  entry.row.remove();results.splice(results.indexOf(entry),1);
}
$('clearResults').onclick=()=>{
  if(busy)return;
  for(const entry of [...results])removeResult(entry);
  refreshResultZip();
  sync();
};
function message(name,details,url=null,bytes=0){
  const row=element('div'),remove=element('button','Remove');
  const entry={row,remove,url,bytes};results.push(entry);
  row.className='result';row.append(element('strong',name),element('small',details),remove);
  remove.disabled=busy;remove.onclick=()=>{if(!busy){removeResult(entry);refreshResultZip();sync();}};
  $('results').prepend(row);return entry;
}
function output(item,value,opts){
  const before=item.file.size,after=value.blob.size,change=(after-before)/before*100;
  const detail=value.width+' × '+value.height+' · JPEG · '+size(before)+' → '+size(after)+' ('+(change>0?'+':'')+change.toFixed(1)+'%)';
  if(opts.mode==='compress'&&after>=before){message(item.file.name,'Skipped · no savings. '+detail);return;}
  if(results.reduce((n,r)=>n+r.bytes,0)+after>MAX_RESULTS){message(item.file.name,'Output buffer full. Save and remove earlier copies, then process this item again.');return;}
  const suffix={correct:'corrected',compress:'optimized',both:'corrected_optimized'}[opts.mode];
  const stem=item.file.name.replace(/\.[^.]+$/,'').replace(/[<>:"/\\|?*\u0000-\u001F]/g,'_').slice(0,100)||'photo';
  const name=stem+'_'+suffix+'_'+session+'_'+(++nextResult)+'.jpg';
  const url=URL.createObjectURL(value.blob),entry=message(name,detail,url,after),row=entry.row;
  const link=element('a','Download copy');link.href=url;link.download=name;row.insertBefore(link,row.lastElementChild);
  const shareFile=new File([value.blob],name,{type:'image/jpeg'});
  entry.file=shareFile;
  if(navigator.canShare?.({files:[shareFile]})){const share=element('button','Share copy');share.onclick=async()=>{try{await navigator.share({files:[shareFile]});}catch(e){if(e.name!=='AbortError')$('status').textContent='Sharing unavailable. Use Download copy.';}};row.insertBefore(share,row.lastElementChild);}
}
$('process').onclick=async()=>{
  if(busy||importing||!items.some(i=>i.checked&&!i.error))return;
  const selected=items.filter(i=>i.checked&&!i.error),opts={...settings(),original:false};
  resultZip([]);busy=true;cancelled=false;revision++;sync();let finished=0;
  try{for(const item of selected){
    if(cancelled)break;
    const label='Processing '+(finished+1)+' of '+selected.length+' · '+item.file.name;
    $('status').textContent=label;
    try{const value=await queue(()=>run({kind:'export',file:item.file,opts},p=>{if(!cancelled)$('status').textContent=label+' · '+p+'%';}));if(!cancelled)output(item,value,opts);}
    catch(e){if(!cancelled)message(item.file.name,'Failed · '+e.message);}
    if(!cancelled)finished++;
  }}finally{busy=false;refreshResultZip();$('status').textContent=(cancelled?'Cancelled. ':'Batch complete. ')+finished+' of '+selected.length+' reviewed.';sync();preview();}
};
$('cancel').onclick=()=>{cancelled=true;$('cancel').disabled=true;$('status').textContent='Cancelling after the current image operation…';};
let reg;
async function verify(){
  const controller=navigator.serviceWorker?.controller;
  if(!controller){$('offline').textContent='Offline cache pending';return;}
  const expected=document.querySelector('meta[name="studio-release"]')?.content;
  const channel=new MessageChannel();channel.port1.onmessage=({data})=>{
    $('offline').textContent=expected&&data.version!==expected?'Update pending · keep online':data.ready?'Offline ready':'Offline cache incomplete';
    channel.port1.close();
  };
  controller.postMessage('VERIFY',[channel.port2]);
}
const observed=new WeakSet();
let installStage='offline installation';
function setupFailed(problem){
  const diagnostic=problem instanceof Error?'service worker registration':installStage;
  const hasActive=!!navigator.serviceWorker.controller;
  if(!hasActive)$('offline').textContent='Offline setup failed';
  $('updateStatus').textContent=(hasActive?'Update failed. Current offline release remains available. ':'Offline setup incomplete. ')+
    'Step: '+diagnostic+'. Reconnect and open the app online. If storage is full, free space. Tap Check for update to retry.';
}
function watch(worker){
  if(!worker||observed.has(worker))return;
  observed.add(worker);
  function changed(){
    if(worker.state==='redundant'){setupFailed();return;}
    if(worker.state==='installed'&&navigator.serviceWorker.controller)$('updateStatus').textContent='Update ready. Tap Check for update to install.';
    if(worker.state==='activated'){verify();$('updateStatus').textContent='Current release installed.';}
  }
  worker.addEventListener('statechange',changed);changed();
}
async function setup(){
  const r=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  if(r!==reg){reg=r;r.addEventListener('updatefound',()=>watch(r.installing));}
  watch(r.installing);
  if(navigator.serviceWorker.controller)await verify();
  else if(!r.installing&&!r.active&&!r.waiting)setupFailed();
  return r;
}
if(location.origin==='https://appassets.androidplatform.net'&&globalThis.DiveStudioFiles){
  $('offline').textContent='Offline ready';
  $('update').hidden=true;
}else if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('controllerchange',verify);
  navigator.serviceWorker.addEventListener('message',event=>{
    const stage=event.data?.stage;
    if(event.data?.kind==='STUDIO_INSTALL_ERROR'&&['bundle integrity','device cache storage','device storage full'].includes(stage)){
      installStage=stage;setupFailed();
    }
  });
  setup().catch(setupFailed);
}else $('offline').textContent='Offline setup unavailable';
function waitForState(worker,states){
  if(states.includes(worker.state))return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(false),30000);
    function finish(ok){
      clearTimeout(timer);worker.removeEventListener('statechange',changed);
      if(ok)resolve();else reject(Error('The update did not finish. Reconnect and try again.'));
    }
    function changed(){
      if(states.includes(worker.state))finish(true);
      else if(worker.state==='redundant')finish(false);
    }
    worker.addEventListener('statechange',changed);changed();
  });
}
function applyUpdate(worker){
  return new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timer=setTimeout(()=>{channel.port1.close();reject(Error('Close and reopen Studio to finish the update.'));},12000);
    channel.port1.onmessage=({data})=>{clearTimeout(timer);channel.port1.close();resolve(data);};
    worker.postMessage('APPLY_UPDATE',[channel.port2]);
  });
}
$('update').onclick=async()=>{
  const button=$('update'),status=$('updateStatus'),main=document.querySelector('main');
  button.disabled=true;
  try{
    installStage='offline installation';status.textContent='Checking release…';
    const r=await setup();
    if(!navigator.serviceWorker.controller)return;
    if(!r.waiting&&!r.installing)await r.update();
    const next=r.waiting||r.installing;
    if(!next){status.textContent='Current release installed.';return;}
    status.textContent='Downloading update…';
    await waitForState(next,['installed','activating','activated']);
    if(busy||importing||document.documentElement.dataset.videoBusy==='true'){
      status.textContent='Update ready. Finish processing, then tap Check for update.';return;
    }
    if(($('list').childElementCount||results.length||$('videoInfo').textContent)&&
      !confirm('Reload Studio to update? This clears selected media and unsaved results. Choose Cancel to save your work first.')){
      status.textContent='Update ready when you finish.';return;
    }
    main.inert=true;status.textContent='Installing update…';
    if(next.state==='installed'&&(await applyUpdate(next)).otherOpen){
      status.textContent='Close your other Studio windows, then tap Check for update here.';return;
    }
    await waitForState(next,['activated']);
    location.reload();
  }catch(e){status.textContent=e.message||'Update unavailable. Reconnect and try again.';}
  finally{main.inert=false;button.disabled=false;}
};document.addEventListener('studio-video-state',sync);sync();
