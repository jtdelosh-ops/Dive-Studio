export const ALGORITHM = 'Reef 1.7';
const clamp = x => Math.min(1, Math.max(0, x));
const linear = Array.from({length:256}, (_,i) => {
  const x = i/255;
  return x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4;
});
const encode = Array.from({length:65536}, (_,i) => {
  const x = i/65535;
  return Math.round(255*(x <= .0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055));
});
export function analyze(data,width=data.length/4) {
  const hist = Array.from({length:4},()=>new Uint32Array(256));
  let n=0, shadowEvidence=0, castEvidence=0, waterCoverage=0, textureEvidence=0, coloredDetail=0;
  const step=4*Math.max(1,Math.floor(data.length/(4*60000)));
  for(let i=0;i<data.length;i+=step){
    if(data[i+3]<240) continue;
    for(let c=0;c<3;c++) hist[c][data[i+c]]++;
    hist[3][Math.round(.213*data[i]+.715*data[i+1]+.072*data[i+2])]++;
    const r=data[i],g=data[i+1],b=data[i+2],peak=Math.max(r,g,b);
    const water=smooth(.28,.65,(b-r)/(b+16))*smooth(112,174,b);
    const shade=smooth(16,42,peak)*(1-smooth(98,150,peak));
    const blueCast=smooth(.22,.62,(b-r)/(b+16))*smooth(.06,.34,(b-g)/(b+16));
    // Use small local luminance differences to discount flat blue fields and sensor noise.
    const x=(i/4)%width, j=x>=3?i-12:(x+3<width?i+12:i);
    const contrast=Math.abs((r-data[j])*.213+(g-data[j+1])*.715+(b-data[j+2])*.072);
    const texture=smooth(2,13,contrast);
    const evidence=shade*blueCast*(1-water);
    shadowEvidence+=evidence;
    textureEvidence+=evidence*texture;
    waterCoverage+=water;
    castEvidence+=(1-water)*smooth(25,62,peak)*(1-smooth(190,248,peak))*
      smooth(.08,.38,(Math.min(g,b)-r)/(peak+16))*texture;
    coloredDetail+=texture*smooth(.10,.34,(Math.max(r,g)-b)/(peak+16));
    n++;
  }
  function percentile(c,p){
    let sum=0;
    for(let i=0;i<256;i++) if((sum+=hist[c][i])>=Math.max(1,n*p)) return i/255;
    return 0;
  }
  const [r,g,b]=[0,1,2].map(c=>percentile(c,.7));
  const cast=clamp((Math.min(g,b)-r-.018)/.45);
  const count=Math.max(1,n);
  // Flat fields and water-dominated frames supply little evidence for subject correction.
  const waterGuard=1-smooth(.52,.86,waterCoverage/count);
  const foregroundCount=Math.max(count*.25,count-waterCoverage);
  const shadowSupport=smooth(.009,.105,shadowEvidence/foregroundCount)*smooth(.001,.018,textureEvidence/foregroundCount);
  const colorGuard=1-.74*smooth(.048,.15,coloredDetail/count);
  const autoShade=waterGuard*colorGuard*shadowSupport;
  const autoBalance=waterGuard*smooth(.005,.095,castEvidence/count)*.62*smooth(0,.16,cast);
  return {autoShade,autoBalance,cast, redGain:1+.42*cast, greenGain:1-.055*cast*clamp((g-b+.15)/.25),
    blueGain:1-.045*cast, low:percentile(3,.08), high:percentile(3,.95)};
}
function smooth(low,high,value){
  const t=clamp((value-low)/(high-low));
  return t*t*(3-2*t);
}
// A near-empty red channel cannot support conventional white balance. For affected
// clips use hue separation measured across sample frames and reduce cyan chroma
// toward the pixel's own luminance. No red-channel amplification is involved.
export function analyzeClip(data,width){
  const stats=analyze(data,width),waterHue=new Uint32Array(128);
  let waterCount=0,severe=0,detail=0,count=0;
  const stride=4*Math.max(1,Math.floor(data.length/(4*60000)));
  for(let i=0;i<data.length;i+=stride){
    if(data[i+3]<240)continue;
    const r=data[i],g=data[i+1],b=data[i+2],peak=Math.max(g,b);
    const x=(i/4)%width,j=x>=3?i-12:(x+3<width?i+12:i);
    const texture=Math.abs(.72*(g-data[j+1])+.21*(r-data[j])+.07*(b-data[j+2]));
    const missingRed=(1-smooth(.07,.27,r/(Math.min(g,b)+8)))*smooth(40,85,peak);
    const ratio=g/(b+1);
    severe+=missingRed;count++;
    detail+=missingRed*smooth(.65,.86,ratio)*smooth(2,14,texture);
    if(missingRed>.65&&texture<4&&b>86&&ratio<.90){
      waterHue[Math.min(127,Math.floor(128*ratio))]++;waterCount++;
    }
  }
  const n=Math.max(count,1);
  const confidence=smooth(.29,.72,severe/n)*smooth(.007,.07,detail/n);
  if(!confidence)return stats;
  let cumulative=0,waterRatio=.62;
  if(waterCount>n*.015){
    for(let i=0;i<128;i++)if((cumulative+=waterHue[i])>=waterCount*.22){waterRatio=i/128;break;}
  }
  // Smooth, clip-fixed hue weighting separates blue water from greener cool
  // subjects. A two-channel table avoids a brightness/ratio calculation per pixel.
  waterRatio=Math.max(.43,Math.min(.72,waterRatio));
  const mask=new Float32Array(256*256);
  for(let g=0;g<256;g++)for(let b=0;b<256;b++){
    const peak=Math.max(g,b),ratio=g/(b+1);
    mask[g*256+b]=smooth(waterRatio+.025,waterRatio+.205,ratio)*
      (1-smooth(1.12,1.58,ratio))*smooth(12,52,peak);
    // High green/blue alone can be cyan sand. The red-balance gate below
    // protects genuine near-white highlights without reversing a bright ramp.
  }
  return {...stats,videoCyanConfidence:confidence,videoCyanMask:mask};
}
// Match the finishing prototype's 49-cube tetrahedral grade in encoded full-range RGB.
const hazeSize=49,hazeRow=3*hazeSize,hazePlane=hazeRow*hazeSize;
let hazeLookup;
function makeHazeLookup(strength){
  // Refill a single table in place when the slider changes.
  const {table,base,fraction}=hazeLookup??{
    table:new Float32Array(hazePlane*hazeSize),base:new Uint8Array(256),fraction:new Float32Array(256)
  };
  const t2=strength*strength;
  const color=strength*(1-.18*(1-strength)),tone=strength*(1+.40*(1-strength));
  for(let i=0;i<256;i++){
    const t=i*(hazeSize-1)/255;
    base[i]=Math.min(hazeSize-2,Math.floor(t));fraction[i]=t-base[i];
  }
  let k=0;
  for(let bi=0;bi<hazeSize;bi++)for(let gi=0;gi<hazeSize;gi++)for(let ri=0;ri<hazeSize;ri++){
    const r=255*ri/(hazeSize-1),g=255*gi/(hazeSize-1),b=255*bi/(hazeSize-1);
    const y=.2126*r+.7152*g+.0722*b;
    const cast=smooth(1,22,b-r)*smooth(-12,8,g-r);
    const strongWater=smooth(99,179,b-r)*smooth(146,207,b);
    const softWater=smooth(53,173,b-r)*smooth(105,199,b);
    const water=strength===1?strongWater:softWater+(strongWater-softWater)*t2;
    const mix=cast*(1-water),muted=smooth(.38,.73,(r+8)/(b+8));
    const shadow=1-smooth(62,136,y);
    const chroma=1-color*mix*(.67+.16*muted)*(1-.20*shadow);
    // Bound dehazing's pull on dark tones in proportion to their input luma.
    // This keeps neighboring shadow values distinct without raising black.
    const contrastDelta=.65*(y-135)-3;
    const shadowLimit=.18*y;
    const toneDelta=contrastDelta<0?shadowLimit*contrastDelta/(shadowLimit-contrastDelta):contrastDelta;
    const light=y+tone*mix*(1-smooth(207,249,y))*toneDelta;
    const green=smooth(-3,11,g-(r+b)/2);
    const warmth=strength*(t2+(1-t2)*.4*green)*mix*muted*smooth(22,69,y)*(1-smooth(127,194,y))*(1-.75*shadow);
    table[k++]=Math.min(255,Math.max(0,light+chroma*(r-y)+2.5*warmth));
    table[k++]=Math.min(255,Math.max(0,light+chroma*(g-y)+1.8*warmth));
    table[k++]=Math.min(255,Math.max(0,light+chroma*(b-y)-17*warmth));
  }
  return {strength,table,base,fraction};
}
function blueHaze(data,intensity){
  const strength=clamp(intensity/100);
  if(!strength)return data;
  if(hazeLookup?.strength!==strength)hazeLookup=makeHazeLookup(strength);
  const {table,base,fraction}=hazeLookup;
  const diagonal=3+hazeRow+hazePlane;
  for(let i=0;i<data.length;i+=4){
    const r=data[i],g=data[i+1],b=data[i+2];
    const k=3*base[r]+hazeRow*base[g]+hazePlane*base[b];
    const fr=fraction[r],fg=fraction[g],fb=fraction[b];
    // Sort the fractional axes to select the four vertices of the containing tetrahedron.
    let first,second,high,mid,low;
    if(fr>=fg){
      if(fg>=fb){first=3;second=hazeRow;high=fr;mid=fg;low=fb;}
      else if(fr>=fb){first=3;second=hazePlane;high=fr;mid=fb;low=fg;}
      else {first=hazePlane;second=3;high=fb;mid=fr;low=fg;}
    }else if(fr>=fb){first=hazeRow;second=3;high=fg;mid=fr;low=fb;}
    else if(fg>=fb){first=hazeRow;second=hazePlane;high=fg;mid=fb;low=fr;}
    else {first=hazePlane;second=hazeRow;high=fb;mid=fg;low=fr;}
    for(let c=0;c<3;c++){
      const j=k+c;
      const out=(1-high)*table[j]+(high-mid)*table[j+first]+(mid-low)*table[j+first+second]+low*table[j+diagonal];
      data[i+c]=Math.round(out);
    }
  }
  return data;
}
export function correctVideo(data,stats,intensity=100,preset='auto'){
  if(preset==='blue-haze')return blueHaze(data,intensity);
  correct(data,stats,intensity,preset);
  if(!stats.videoCyanMask||intensity<=0||preset==='natural')return data;
  const mix=clamp(intensity/100)*stats.videoCyanConfidence*(preset==='strong'?.88:.67);
  for(let i=0;i<data.length;i+=4){
    const rc=data[i],gc=data[i+1],bc=data[i+2];
    const amount=mix*stats.videoCyanMask[gc*256+bc]*
      (1-smooth(.18,.52,rc/(Math.min(gc,bc)+8)));
    if(!amount)continue;
    const r=linear[rc],g=linear[gc],b=linear[bc],lum=.213*r+.715*g+.072*b;
    data[i]=encode[Math.round(65535*(r+amount*(lum-r)))];
    data[i+1]=encode[Math.round(65535*(g+amount*(lum-g)))];
    data[i+2]=encode[Math.round(65535*(b+amount*(lum-b)))];
  }
  return data;
}
export function correct(data, stats, intensity=100, preset='natural'){
  const auto=preset==='auto',scaled=clamp(intensity/100);
  const amount=scaled*(auto?stats.autoBalance:(preset==='strong'?1:.70))*stats.cast;
  const shadeAmount=scaled*(auto?stats.autoShade:1);
  if(!amount&&!(auto&&shadeAmount))return data;
  for(let i=0;i<data.length;i+=4){
    const r=linear[data[i]],g=linear[data[i+1]],b=linear[data[i+2]];
    const peak=Math.max(r,g,b),lum=.213*r+.715*g+.072*b;
    const shadow=clamp((lum-.004)/(0.07+.04*stats.low));
    const shoulder=clamp((1-peak)/(.17+.08*stats.high));
    const water=1-.87*clamp((b-g)/(.025+.4*b));
    const residual=clamp(r/(.024+.18*Math.max(g,b)));
    let weight=amount*shadow*shoulder*water*residual;
    if(auto){
      // Retain already-balanced, warm, and predominantly green elements in mixed scenes.
      const [rc,gc,bc]=[data[i],data[i+1],data[i+2]];
      weight*=smooth(.025,.25,(Math.min(gc,bc)-rc)/(Math.max(rc,gc,bc)+16))*
        (1-smooth(.12,.38,(gc-bc)/(gc+16)));
    }
    let shade=0;
    if(preset==='strong'||auto){
      // Judge cool shadow mixtures in encoded sRGB, independent of red noise near zero.
      // Fade out for bright water, pure blue, warm colors, green foliage and very dark pixels.
      const rc=data[i],gc=data[i+1],bc=data[i+2];
      const brightness=Math.max(rc,gc,bc);
      const waterColor=(1-smooth(.10,.33,rc/(bc+1)))*smooth(110,165,bc);
      const envelope=(1-smooth(150,218,brightness))*(1-waterColor)*smooth(10,36,brightness);
      const cool=smooth(-.12,.09,(bc-rc)/(bc+16))*smooth(-.20,.02,(bc-gc)/(bc+16));
      const mixed=1-smooth(68,125,brightness)*(1-smooth(.10,.25,gc/(bc+1)));
      shade=.985*shadeAmount*(auto?1:smooth(.018,.24,stats.cast))*envelope*cool*mixed;
    }
    if(!weight&&!shade)continue;
    const recovered=r*(stats.redGain-1)+.20*Math.max(0,Math.min(g,b)-r);
    const targets=[r+weight*recovered,g*(1+weight*(stats.greenGain-1)),b*(1+weight*(stats.blueGain-1))];
    if(preset==='strong'||auto){
      // Match source luminance before desaturating, so fine luminance detail survives
      // at every intensity and no channel-local red recovery can create mottling.
      const correctedLum=.213*targets[0]+.715*targets[1]+.072*targets[2];
      const exposure=lum/correctedLum;
      for(let c=0;c<3;c++)targets[c]=lum+(targets[c]*exposure-lum)*(1-shade);
    }
    for(let c=0;c<3;c++)data[i+c]=encode[Math.round(clamp(targets[c])*65535)];
  }
  return data;
}
