// ZIP32 STORE keeps already-compressed media intact. Read in chunks for CRC-32,
// then reference the existing File objects when constructing the archive Blob.
const table=Uint32Array.from({length:256},(_,i)=>{
  let crc=i;
  for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  return crc;
});
async function checksum(file,signal){
  let crc=0xffffffff;
  const chunk=1024*1024;
  for(let offset=0;offset<file.size;offset+=chunk){
    if(signal?.aborted)throw new Error('Cancelled');
    const data=new Uint8Array(await file.slice(offset,offset+chunk).arrayBuffer());
    for(const byte of data)crc=table[(crc^byte)&255]^(crc>>>8);
  }
  return (crc^0xffffffff)>>>0;
}
function uniqueName(name,used){
  const clean=name.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/^[. ]+|[. ]+$/g,'')||'file';
  const safe=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean)?'_'+clean:clean;
  const dot=safe.lastIndexOf('.'),extension=dot>0?safe.slice(dot,dot+17):'';
  const encoder=new TextEncoder();
  let stem='';
  for(const char of (dot>0?safe.slice(0,dot):safe)){
    if(encoder.encode(stem+char).length>170)break;
    stem+=char;
  }
  let candidate=stem+extension,sequence=1;
  while(used.has(candidate.toLowerCase()))candidate=stem+' ('+(++sequence)+')'+extension;
  used.add(candidate.toLowerCase());return candidate;
}
function header(length){
  const data=new Uint8Array(length),view=new DataView(data.buffer);
  return {data,u16:(i,v)=>view.setUint16(i,v,true),u32:(i,v)=>view.setUint32(i,v,true)};
}
export async function batchZip(files,folder,signal){
  if(!files.length||files.length>=65535||files.reduce((n,f)=>n+f.size,0)>=0xffffffff)
    throw Error('Choose fewer files. ZIP downloads support less than 4 GiB and at most 65,534 entries.');
  const parts=[],directory=[],used=new Set(),encoder=new TextEncoder();
  let offset=0,centralSize=0;
  for(const file of files){
    const path=encoder.encode(folder+'/'+uniqueName(file.name,used));
    const crc=await checksum(file,signal);
    const date=new Date(file.lastModified);
    const day=((Math.max(1980,Math.min(2107,date.getFullYear()))-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate();
    const time=(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1);
    const local=header(30),central=header(46);
    local.u32(0,0x04034b50);local.u16(4,20);local.u16(6,0x800);local.u16(10,time);local.u16(12,day);
    local.u32(14,crc);local.u32(18,file.size);local.u32(22,file.size);local.u16(26,path.length);
    central.u32(0,0x02014b50);central.u16(4,20);central.u16(6,20);central.u16(8,0x800);central.u16(12,time);central.u16(14,day);
    central.u32(16,crc);central.u32(20,file.size);central.u32(24,file.size);central.u16(28,path.length);central.u32(42,offset);
    parts.push(local.data,path,file);directory.push(central.data,path);
    offset+=30+path.length+file.size;centralSize+=46+path.length;
    if(offset+centralSize+22>=0xffffffff)throw Error('Choose a smaller batch. This ZIP exceeds 4 GiB.');
  }
  const end=header(22);end.u32(0,0x06054b50);end.u16(8,files.length);end.u16(10,files.length);
  end.u32(12,centralSize);end.u32(16,offset);
  return new Blob(parts.concat(directory,[end.data]),{type:'application/zip'});
}
export function zipDownload(container,label,kind){
  const button=document.createElement('button'),link=document.createElement('a'),status=document.createElement('span');
  button.type='button';link.hidden=true;status.setAttribute('role','status');container.append(button,link,status);
  let files=[],request=null,url=null;
  button.onclick=async()=>{
    const job=new AbortController();request=job;button.disabled=true;
    const folder='Dive-Studio-'+kind+'-'+new Date().toISOString().replace(/[:.]/g,'-');
    status.textContent='Preparing ZIP on this device...';
    try{
      const blob=await batchZip(files,folder,job.signal);
      if(job.signal.aborted)return;
      url=URL.createObjectURL(blob);link.href=url;link.download=folder+'.zip';
      link.textContent=label+' ('+files.length+')';link.hidden=false;button.hidden=true;
      status.textContent=blob.size.toLocaleString()+' B';link.click();
    }catch(e){if(!job.signal.aborted){status.textContent=e.message;button.disabled=false;}}
  };
  return next=>{
    request?.abort();if(url)URL.revokeObjectURL(url);url=null;files=next;
    link.removeAttribute('href');link.hidden=true;button.hidden=false;button.disabled=false;
    status.textContent='';button.textContent=label+' ('+files.length+')';container.hidden=files.length<2;
  };
}
