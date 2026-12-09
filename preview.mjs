import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.txt':'text/plain','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const port=Number(process.env.PORT||4173);
createServer(async(req,res)=>{
  try{
    let name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
    if(!/^[a-zA-Z0-9.-]+$/.test(name)||!types[extname(name)])throw Error();
    const data=await readFile(new URL('./dist/'+name,import.meta.url));
    res.writeHead(200,{'content-type':types[extname(name)],'cache-control':'no-cache'});res.end(data);
  }catch{res.writeHead(404);res.end();}
}).listen(port,'127.0.0.1',()=>console.log('Preview http://127.0.0.1:'+port));
