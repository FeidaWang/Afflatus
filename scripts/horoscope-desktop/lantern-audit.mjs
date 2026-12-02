import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';

const round = value => +value.toFixed(3);
const surface = {left:978,top:452,width:61,height:77};
const lantern = {left:940,top:400,width:144,height:190};
const close = {left:1040,top:200,width:480,height:650};
const srgb = file => sharp(file).toColourspace('srgb').removeAlpha();

function compareSurface(pixels, reference) {
  const sum=[0,0,0];
  let error=0;
  for (let i=0;i<pixels.length;i++) {
    sum[i%3]+=pixels[i];
    error+=Math.abs(pixels[i]-reference[i]);
  }
  return {meanRGB:sum.map(n=>round(n*3/pixels.length)),meanAbsoluteRGBError:round(error/pixels.length)};
}

async function leftEdge(file) {
  // The first paper's left edge has dark wood behind it throughout these rows.
  const area={left:943,top:440,width:64,height:115};
  const pixels=await srgb(file).extract(area).raw().toBuffer();
  return Array.from({length:area.height},(_,y)=>{
    for (let x=1;x<area.width;x++) {
      const i=(y*area.width+x)*3+1;
      if (pixels[i]>=160) return area.left+x-1+(160-pixels[i-3])/(pixels[i]-pixels[i-3]);
    }
    throw Error('Missing paper outline on row '+(area.top+y));
  });
}

export async function auditLantern({output,compare,page,jump,lights,screenshot}) {
  const results={surface,scale:'8-bit sRGB',states:{}}, tiles=[];
  for (const [row,state] of ['on','off'].entries()) {
    const image=state==='on'?'eaves-web.png':'eaves-off-web.png';
    const files=[join(compare,'M0','eaves-'+state+'.png'),join(compare,'M6',image),join(output,image)];
    const samples=await Promise.all(files.map(f=>srgb(f).extract(surface).raw().toBuffer()));
    const scores=samples.map(p=>compareSurface(p,samples[0]));
    results.states[state]={Cycles:scores[0],M6:scores[1],refined:scores[2]};
    assert(scores[2].meanAbsoluteRGBError<scores[1].meanAbsoluteRGBError,'Paper surface regressed with lamps '+state);
    for (const [col,file] of files.entries()) {
      const input=await srgb(file).extract(lantern).resize(lantern.width*2,lantern.height*2,{kernel:'nearest'}).png().toBuffer();
      tiles.push({input,left:col*(lantern.width*2+2),top:row*(lantern.height*2+2)});
    }
    if(state==='on'){
      const [target,before,after]=await Promise.all(files.map(leftEdge));
      const error=line=>round(line.reduce((n,x,i)=>n+Math.abs(x-target[i]),0)/line.length);
      results.silhouette={side:'left',rows:[440,554],greenThreshold:160,M6MeanErrorPx:error(before),refinedMeanErrorPx:error(after)};
    }
  }
  await sharp({create:{width:lantern.width*6+4,height:lantern.height*4+2,channels:3,background:'#746b61'}})
    .composite(tiles).png().toFile(join(output,'washi-detail.png'));

  await jump('eaves');
  const view={eye:[-5.99,1.94,23.68],aim:[-6.275,1.99,24.389]};
  await page.evaluate(view=>window.hoshimiCapture.m6({view,time:0}),view);
  const ramp=[];
  for(const [i,level] of [0,.5,1].entries()){
    await lights([level,0,0,0],1);
    ramp.push({input:await sharp(await screenshot()).extract(close).png().toBuffer(),left:i*(close.width+2),top:0});
  }
  await sharp({create:{width:close.width*3+4,height:close.height,channels:3,background:'#746b61'}})
    .composite(ramp).png().toFile(join(output,'washi-close.png'));
  await jump('rise'); // Submit the real reference birth form to print the pillar names.
  await lights([1,1,1,1],1);
  const inkViews=[view,{eye:[-5.65,1.95,23.95],aim:view.aim}];
  const inkTiles=[];
  for (const [i,angle] of inkViews.entries()) {
    await page.evaluate(view=>window.hoshimiCapture.m6({at:4.95,view,time:0}),angle);
    inkTiles.push({input:await sharp(await screenshot()).extract(close).png().toBuffer(),left:i*(close.width+2),top:0});
  }
  await sharp({create:{width:close.width*2+2,height:close.height,channels:3,background:'#746b61'}})
    .composite(inkTiles).png().toFile(join(output,'washi-ink.png'));
  await page.evaluate(()=>window.hoshimiCapture.m6({view:null}));
  await writeFile(join(output,'washi.json'),JSON.stringify({...results,close:{view,levels:[0,.5,1],region:close}},null,2)+'\n');
}
