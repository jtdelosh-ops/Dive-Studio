import {processClip,codecsAvailable} from './video-engine.js';
const state={cancelled:false,stop:null};
self.onmessage=async({data})=>{
  if(data.kind==='capabilities'){postMessage({ready:codecsAvailable()&&typeof OffscreenCanvas==='function'});return;}
  if(data.kind==='cancel'){state.cancelled=true;state.stop?.();return;}
  try{const value=await processClip(data.file,data.opts,state,(message,percent)=>postMessage({message,percent}));postMessage({value});}
  catch(e){postMessage({error:state.cancelled?'Cancelled.':e.message});}
};