import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createHash,webcrypto} from 'node:crypto';
const template=await readFile(new URL('../service-worker.template.js',import.meta.url),'utf8');
const body=Buffer.from('<html>static studio</html>');
const asset={type:'text/html',digest:createHash('sha256').update(body).digest('hex'),body:body.toString('base64')};
function environment(entry,writeFails=false){
  const callbacks={},stored=new Map([['old-release',new Map()]]),diagnostics=[];
  const caches={
    async open(key){if(!stored.has(key))stored.set(key,new Map());const records=stored.get(key);
      return {async put(url,response){if(writeFails)throw new DOMException('full','QuotaExceededError');records.set(url,response);},async match(url){return records.get(url);}};},
    async delete(key){return stored.delete(key);}
  };
  const self={registration:{scope:'https://studio.test/'},addEventListener:(type,fn)=>callbacks[type]=fn,
    clients:{matchAll:async()=>[{url:'https://studio.test/',postMessage:data=>diagnostics.push(data.stage)}]}};
  vm.runInNewContext(template.replace('/*ASSETS*/{}',JSON.stringify({'index.html':entry})),{self,crypto:webcrypto,atob,Uint8Array,URL,Response,caches});
  return {stored,diagnostics,install(){let work;callbacks.install({waitUntil:p=>work=p});return work;}};
}
test('offline install requires no network API and yields exact bundled bytes',async()=>{
  const env=environment(asset);await env.install();
  const release=[...env.stored.values()].at(-1),response=release.get('https://studio.test/index.html');
  assert.equal(await response.text(),body.toString());assert.deepEqual([...response.headers.keys()],['content-type']);
});
test('tampered embedded bytes fail without affecting earlier cache',async()=>{
  const env=environment({...asset,body:Buffer.from('altered').toString('base64')});
  await assert.rejects(env.install(),/bundle integrity/);assert.deepEqual([...env.stored.keys()],['old-release']);assert.deepEqual(env.diagnostics,['bundle integrity']);
});
test('failed device storage removes only the partial release',async()=>{
  const env=environment(asset,true);await assert.rejects(env.install(),/device storage full/);
  assert.deepEqual([...env.stored.keys()],['old-release']);assert.deepEqual(env.diagnostics,['device storage full']);
});
