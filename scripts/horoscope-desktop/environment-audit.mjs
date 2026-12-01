import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const raw = image => sharp(image).removeAlpha().raw().toBuffer();
const luma = (rgb, i) => .2126*rgb[i] + .7152*rgb[i+1] + .0722*rgb[i+2];
const rounded = n => +n.toFixed(3);

export async function auditEnvironment({page, output, jump, lights, screenshot}) {
  const env = (gain=1, diffuse=false, pond=false) => page.evaluate(args =>
    window.hoshimiCapture.environment(...args), [gain,diffuse,pond]);
  const setMask = (family,value) => page.evaluate(args => window.hoshimiCapture.mask(...args),[family,value]);
  async function coverage(family) {
    await setMask(family,0); const black = await raw(await screenshot());
    await setMask(family,1); const white = await raw(await screenshot());
    await setMask(null);
    return Uint8Array.from({length:black.length/3}, (_,i)=>white[i*3]-black[i*3]>100 ? 1 : 0);
  }
  async function difference(a,b,mask) {
    const [off,on] = await Promise.all([raw(a),raw(b)]);
    let changed=0, maxChannelDelta=0, sum=0;
    const samples = [];
    for (let i=0;i<off.length;i+=3) {
      if (mask && !mask[i/3]) continue;
      const delta = Math.max(...[0,1,2].map(c=>Math.abs(on[i+c]-off[i+c])));
      if (delta) changed++;
      maxChannelDelta = Math.max(maxChannelDelta,delta);
      const y=luma(on,i)-luma(off,i);
      sum+=y; samples.push(y);
    }
    samples.sort((a,b)=>a-b);
    const quantile = q => rounded(samples[Math.floor((samples.length-1)*q)]);
    return {pixels:samples.length,changed,maxChannelDelta,meanDeltaY:rounded(sum/samples.length),
      p10DeltaY:quantile(.1),p50DeltaY:quantile(.5),p90DeltaY:quantile(.9),p99DeltaY:quantile(.99)};
  }
  const result = {bakedDiffuse:{}, gate:{}};
  // A black background and baked receivers only. Remove *all* specular from
  // the displayed shader output, leaving the actual diffuse accumulator intact.
  for (const shot of ['gate','eaves']) {
    await jump(shot); await lights([1,1,1,1],1);
    await page.evaluate(()=>window.hoshimiCapture.sunAudit(true,0));
    await env(0,true); const dark=await raw(await screenshot());
    await env(4,true); const bright=await raw(await screenshot());
    assert(dark.equals(bright),'Environment diffuse changed on '+shot+' receivers');
    result.bakedDiffuse[shot]={environmentGain:[0,4],pixels:dark.length/3,changed:0};
    await env(); await page.evaluate(()=>window.hoshimiCapture.sunAudit(false));
  }
  await jump('gate'); await lights([1,1,1,1],1);
  await env(0); const noSky=await screenshot();
  await env(1); const withSky=await screenshot();
  for (const family of ['lacquer','stones']) {
    result.gate[family] = await difference(noSky,withSky,await coverage(family));
    assert(result.gate[family].p90DeltaY>1,'Missing sky response in '+family);
  }
  const crops = [{left:1498,top:484,width:200,height:195},{left:1028,top:677,width:200,height:105}];
  const tiles=[];
  for(const [i,crop] of crops.entries()) for(const [j,file] of [noSky,withSky].entries()) {
    tiles.push({input:await sharp(file).extract(crop).resize(crop.width*2,crop.height*2).png().toBuffer(),
      left:j*404,top:i*394});
  }
  await sharp({create:{width:804,height:604,channels:3,background:'#272a2e'}})
    .composite(tiles).png().toFile(join(output,'surface-reflections.png'));

  // Judge the water actually seen through the rest of the garden. The
  // black/white coverage pair excludes shoreline, bridges, lamps and page UI.
  await env(0,false,true); await lights([0,0,0,0],0); const off=await screenshot();
  await env(1,false,true); const dusk=await screenshot();
  await lights([0,0,0,0],1); const lit=await screenshot();
  const mask=await coverage('water');
  result.pond={camera:[-4.8,1.3,8.8],aim:[.8,-.079,9.6],
    sky:await difference(off,dusk,mask),pathLamps:await difference(dusk,lit,mask)};
  assert(result.pond.sky.p90DeltaY>1 && result.pond.pathLamps.maxChannelDelta>15,'Missing pond response');
  const pondViews=await Promise.all([off,dusk,lit].map(f=>sharp(f).resize(800,450).png().toBuffer()));
  await sharp({create:{width:800,height:1350,channels:3,background:'#111'}})
    .composite(pondViews.map((input,i)=>({input,left:0,top:i*450}))).jpeg({quality:94}).toFile(join(output,'pond.jpg'));
  await env();

  await jump('eaves');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const {trace,views} = await page.evaluate(async () => {
    const api = window.hoshimiCapture;
    api.animate(true);
    const sample=()=>({time:performance.now(),...api.skyPixel()});
    const frames=[], views=[], thresholds=[0,.25,.5,.75,1];
    const thumb=document.createElement('canvas');
    thumb.width=384; thumb.height=216;
    const context=thumb.getContext('2d');
    function record() {
      const current=sample();
      frames.push(current);
      if (views.length<5 && current.night>=thresholds[views.length]) {
        api.draw();
        context.drawImage(document.querySelector('.garden-world canvas'),0,0,384,216);
        views.push(thumb.toDataURL('image/png').split(',')[1]);
      }
    }
    record();
    document.querySelector('#birthForm').requestSubmit();
    while (document.querySelector('#starGarden').dataset.shot!=='sky') {
      await new Promise(requestAnimationFrame);
      record();
      if (frames.at(-1).time-frames[0].time>12000) throw Error('Ascent timed out');
    }
    api.animate(false); api.draw();
    return {trace:frames,views};
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(views.length,5);
  await sharp({create:{width:1920,height:216,channels:3,background:'#000'}})
    .composite(views.map((v,i)=>({input:Buffer.from(v,'base64'),left:i*384,top:0})))
    .jpeg({quality:94}).toFile(join(output,'ascent.jpg'));
  const deltas=trace.slice(1).map((f,i)=>f.night-trace[i].night);
  const maxRGBStep=Math.max(...trace.slice(1).flatMap((f,i)=>f.rgb.map((v,c)=>Math.abs(v-trace[i].rgb[c]))));
  assert.equal(trace[0].night,0); assert.equal(trace.at(-1).night,1);
  assert(Math.min(...deltas)>=0 && Math.max(...deltas)<.1 && maxRGBStep<12,'Visible step in dusk to night');
  result.ascent={frames:trace.length,durationMs:rounded(trace.at(-1).time-trace[0].time),
    maxBlendStep:rounded(Math.max(...deltas)),maxRGBStep,
    fixedRay:[.18,1,.20],samples:[0,.25,.5,.75,1].map(t=>trace.find(f=>f.night>=t))};
  await writeFile(join(output,'environment-response.json'),JSON.stringify(result,null,2)+'\n');
}
