import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';

const rounded=n=>+n.toFixed(3);
const luma=(a,i)=>.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
const raw=f=>sharp(f).toColourspace('srgb').removeAlpha().raw().toBuffer();
const patches = {
  moss:['gate',[1095,818,248,130]], stones:['gate',[990,701,310,113]],
  granite:['gate',[1022,624,170,81]], lacquer:['gate',[1508,487,152,220]],
  timber:['eaves',[813,562,157,138]], roof:['gate',[1125,425,315,115]],
  paper:['eaves',[943,412,138,163]], water:['gate',[1170,683,280,48]],
};

async function pair(files,coords,dest,scale=2) {
  const [left,top,width,height]=coords;
  const tiles=await Promise.all(files.map(f=>sharp(f).extract({left,top,width,height})
    .resize(width*scale,height*scale,{kernel:'nearest'}).toColourspace('srgb').png().toBuffer()));
  await sharp({create:{width:width*scale*2+2,height:height*scale,channels:3,background:'#656564'}})
    .composite(tiles.map((input,i)=>({input,left:i*(width*scale+2),top:0}))).png().toFile(dest);
}

async function patchStats(file,[left,top,width,height]) {
  const a=await sharp(file).extract({left,top,width,height}).toColourspace('srgb').removeAlpha().raw().toBuffer();
  let sum=0,sq=0,edges=0;
  for(let i=0;i<a.length;i+=3) {
    const y=luma(a,i);sum+=y;sq+=y*y;
    if ((i/3)%width) edges+=Math.abs(y-luma(a,i-3));
  }
  const count=a.length/3, mean=sum/count;
  return {meanY:rounded(mean),sdY:rounded(Math.sqrt(sq/count-mean*mean)),horizontalPixelContrast:rounded(edges/(count-height))};
}

async function paperProfile(file) {
  const a=await raw(file);
  let center=0,edge=0,n=0,ne=0;
  const rows=[];
  // Horizontal sections of the first lantern, excluding both rims and the bright window.
  for(let y=461;y<=521;y++) {
    const xs=[];
    for(let x=949;x<1065;x++) if(luma(a,(y*1920+x)*3)>150) xs.push(x);
    if(xs.length<45) continue;
    let mid=0,rowCount=0;
    for(const x of xs) {
      const u=(x-xs[0])/(xs.at(-1)-xs[0]),value=luma(a,(y*1920+x)*3);
      if(u>.35 && u<.65){center+=value;n++;mid+=value;rowCount++;}
      if((u>.025 && u<.095)||(u>.905 && u<.975)){edge+=value;ne++;}
    }
    rows.push(mid/rowCount);
  }
  const dips=rows.slice(2,-2).map((v,i)=>(rows[i]+rows[i+4])/2-v);
  return {centerY:rounded(center/n),edgeY:rounded(edge/ne),ribTroughY:rounded(Math.max(...dips))};
}

export async function auditMaterials({page,output,compare,jump,lights,screenshot}) {
  const setMask=(family,v)=>page.evaluate(args=>window.hoshimiCapture.mask(...args),[family,v]);
  const finish=(family,strength,mask=false)=>page.evaluate(args=>window.hoshimiCapture.finish(...args),[family,strength,mask]);
  const water=(time=0,depth=false,mirror=1)=>page.evaluate(args=>window.hoshimiCapture.water(...args),[time,depth,mirror]);
  const env=(gain=1,diffuse=false,pond=false)=>page.evaluate(args=>window.hoshimiCapture.environment(...args),[gain,diffuse,pond]);
  const full=()=>lights([1,1,1,1],1);
  const result={patches:{},bakedDiffuse:{}};
  async function coverage(family) {
    await setMask(family,0);const black=await raw(await screenshot());
    await setMask(family,1);const white=await raw(await screenshot());
    await setMask(null);
    return {black,white};
  }
  function measure(a,b,{black,white},diagnostic,lo=0,hi=1) {
    let count=0,changed=0,dy=0,abs=0,base=0;
    for(let i=0;i<a.length;i+=3) {
      const range=white[i]-black[i];
      if(range<100) continue;
      const value=diagnostic ? Math.min(1,Math.max(0,(diagnostic[i]-black[i])/range)) : .5;
      if(value<lo || value>hi) continue;
      count++;const y0=luma(a,i), delta=luma(b,i)-y0;
      base+=y0;dy+=delta;abs+=Math.abs(delta);
      if(a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2]) changed++;
    }
    assert(count>50,'Empty material sample');
    return {pixels:count,changed,baseY:rounded(base/count),meanDeltaY:rounded(dy/count),meanAbsDeltaY:rounded(abs/count)};
  }

  for(const [family,[shot,crop]] of Object.entries(patches)) {
    const files=[join(compare,'M0',shot+'-on.png'),join(output,shot+'-web.png')];
    await pair(files,crop,join(output,family+'-detail.png'));
    result.patches[family]={shot,crop,cycles:await patchStats(files[0],crop),
      M3:await patchStats(join(compare,'M3',shot+'-web.png'),crop),M4:await patchStats(files[1],crop)};
  }
  result.paper={cycles:await paperProfile(join(compare,'M0','eaves-on.png')),
    M4:await paperProfile(join(output,'eaves-web.png'))};
  assert(result.paper.M4.centerY>result.paper.M4.edgeY && result.paper.M4.ribTroughY>2);

  for(const shot of ['gate','eaves']) {
    await jump(shot);await full();
    await page.evaluate(()=>window.hoshimiCapture.sunAudit(true,0));
    await env(0,true);const a=await raw(await screenshot());
    await env(4,true);const b=await raw(await screenshot());
    assert(a.equals(b),'Environment changed baked diffuse at '+shot);
    result.bakedDiffuse[shot]={gain:[0,4],pixels:a.length/3,changed:0};
    await env();await page.evaluate(()=>window.hoshimiCapture.sunAudit(false));
  }

  await jump('gate');await full();
  for(const [family,target] of [['moss','moss'],['granite','stones'],['lacquer','lacquer']]) {
    const mask=await coverage(target);
    await finish(family,0);const off=await raw(await screenshot());
    await finish(family,1);const on=await raw(await screenshot());
    result[family]={overall:measure(off,on,mask)};
    assert(result[family].overall.changed>100);
    if(family!=='moss'){
      await finish(family,1,true);const channel=await raw(await screenshot());
      result[family].lowMask=measure(off,on,mask,channel,0,.15);
      result[family].highMask=measure(off,on,mask,channel,.85,1);
      await finish(family,1);
    }
  }
  assert(result.lacquer.lowMask.meanAbsDeltaY>result.lacquer.highMask.meanAbsDeltaY);
  assert(result.granite.highMask.meanAbsDeltaY>result.granite.lowMask.meanAbsDeltaY);

  await page.evaluate(()=>window.hoshimiCapture.materialView('moss'));
  await screenshot('moss-web.png');
  await pair([join(compare,'M4','moss-cycles.png'),join(output,'moss-web.png')],
    [1076,548,488,248],join(output,'moss-close-detail.png'),1);
  await env(1,false,true);await water();
  await screenshot('pond-web.png');
  const pondRef=join(compare,'M4','pond-cycles.png'), pondWeb=join(output,'pond-web.png');
  const imgs=await Promise.all([pondRef,pondWeb].map(f=>sharp(f).resize(960,540).png().toBuffer()));
  await sharp({create:{width:1920,height:540,channels:3,background:'#111'}})
    .composite(imgs.map((input,i)=>({input,left:i*960,top:0}))).jpeg({quality:95}).toFile(join(output,'pond-pair.jpg'));
  const mask=await coverage('water'),on=await raw(pondWeb);
  await water(0,true);const depth=await raw(await screenshot());
  await water(0,false,0);const bed=await raw(await screenshot());
  await water(3);const ripple=await raw(await screenshot());
  await water(0);await lights([0,0,0,0],0);const noLamp=await raw(await screenshot());
  result.pond={depthMeters:[.055,1.305],shallow:measure(bed,on,mask,depth,0,.18),
    deep:measure(bed,on,mask,depth,.82,1),reflection:measure(bed,on,mask),
    lights:measure(noLamp,on,mask),wave0to3s:measure(on,ripple,mask)};
  assert(result.pond.shallow.baseY>result.pond.deep.baseY && result.pond.reflection.meanAbsDeltaY>2);
  assert(result.pond.lights.changed>500 && result.pond.wave0to3s.meanAbsDeltaY>.2);
  await env();await full();
  await writeFile(join(output,'material-response.json'),JSON.stringify(result,null,2)+'\n');
}
