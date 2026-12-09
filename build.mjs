import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {patchMediabunny} from './build/mediabunny-avc.mjs';
const base=path.dirname(fileURLToPath(import.meta.url)),dist=path.join(base,'dist');
const assetTypes={
  'index.html':'text/html','style.css':'text/css','app.js':'text/javascript','zip.js':'text/javascript','engine.js':'text/javascript',
  'media.js':'text/javascript','worker.js':'text/javascript','manifest.webmanifest':'application/manifest+json',
  'video-engine.js':'text/javascript','video-guards.js':'text/javascript','video-worker.js':'text/javascript','video-ui.js':'text/javascript',
  'mediabunny.min.mjs':'text/javascript','mediabunny-license.txt':'text/plain','mediabunny-source.txt':'text/plain',
  'icon-180.png':'image/png','icon-192.png':'image/png','icon-512.png':'image/png'
};
const template=await readFile(path.join(base,'service-worker.template.js'),'utf8');
const hash=createHash('sha256').update(template).update(await readFile(fileURLToPath(import.meta.url)));
const packageInfo=JSON.parse(await readFile(path.join(base,'package.json'),'utf8'));
const sources=new Map(),bundle={};
await mkdir(dist,{recursive:true});
if((await readdir(dist)).some(n=>!Object.hasOwn(assetTypes,n)&&n!=='sw.js'&&n!=='video.html'))throw Error('Unexpected files in dist. Move these elsewhere before building.');
for(const [name,type] of Object.entries(assetTypes)){
  const src=path.join(base,'public',name),original=await readFile(src);
  const bytes=name==='mediabunny.min.mjs'?Buffer.from(patchMediabunny(original.toString())):original;
  hash.update(name).update(type).update(bytes);
  sources.set(name,bytes);
}
const version=hash.digest('hex').slice(0,16);
// A previous service worker can still control an open phone window. Version
// the entire local module graph so a new entry never imports its cached code.
const videoPage=sources.get('index.html').toString()
  .replace('<div id="photoStudio">','<div id="photoStudio" hidden>')
  .replace('<section id="videoStudio" hidden>','<section id="videoStudio">')
  .replace('id="photoTab" aria-pressed="true"','id="photoTab" aria-pressed="false"')
  .replace('id="videoTab" aria-pressed="false"','id="videoTab" aria-pressed="true"');
sources.set('video.html',Buffer.from(videoPage));
for(const [name,source] of sources){
  const type=assetTypes[name]||'text/html';
  let bytes=source;
  if(name.endsWith('.html')||name.endsWith('.js')){
    const code=source.toString().replace(/(["'])\.\/([\w.-]+\.(?:m?js|css))\1/g,(match,quote,file)=>
      Object.hasOwn(assetTypes,file)?quote+'./'+file+'?release='+version+quote:match);
    bytes=Buffer.from(type==='text/html'?code.replace('</head>','<meta name="studio-release" content="'+version+'"></head>'):code);
  }
  bundle[name]={type,digest:createHash('sha256').update(bytes).digest('hex'),body:bytes.toString('base64')};
  await writeFile(path.join(dist,name),bytes);
}
await writeFile(path.join(dist,'sw.js'),template.replace('__VERSION__',version).replace('/*ASSETS*/{}',()=>JSON.stringify(bundle)));
console.log('Built Studio '+packageInfo.version+' / '+version+' in dist');
