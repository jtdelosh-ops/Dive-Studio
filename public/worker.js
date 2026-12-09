import {render} from './media.js';
self.onmessage=async({data})=>{
  try{const value=await render(data,p=>postMessage({progress:p}));postMessage({value});}
  catch(error){postMessage({error:error.message});}
};