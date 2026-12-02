import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';

const round = n => +n.toFixed(3);
const luma = (pixels,i) => .2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
const box = (left,top,width,height) => ({left,top,width,height});
const raw = (source, region) => {
  const image = sharp(source).toColourspace('srgb').removeAlpha();
  return (region ? image.extract(region) : image).raw().toBuffer();
};
const json = (output,name,value) => writeFile(join(output,name+'.json'),JSON.stringify(value,null,2)+'\n');

function change(a,b) {
  let sum=0, absolute=0, peak=0, active=0;
  for (let i=0;i<a.length;i+=3) {
    const d=luma(b,i)-luma(a,i);
    sum+=d; absolute+=Math.abs(d); peak=Math.max(peak,Math.abs(d)); active+=Math.abs(d)>=1;
  }
  const n=a.length/3;
  return {mean:round(sum/n),meanAbs:round(absolute/n),peak:round(peak),active,pixels:n};
}

async function strip(frames, regions, dest) {
  const width=regions[0].width, height=Math.max(...regions.map(r=>r.height));
  const tiles = [];
  for (const [row,region] of regions.entries()) {
    for (const [col,frame] of frames[row].entries()) {
      const input=await sharp(frame).extract(region).toColourspace('srgb').png().toBuffer();
      tiles.push({input,left:col*(width+3),top:row*(height+3)});
    }
  }
  await sharp({create:{width:frames[0].length*(width+3)-3,height:regions.length*(height+3)-3,
    channels:3,background:'#70685c'}}).composite(tiles).png().toFile(dest);
}

async function encode(file, frames) {
  const video=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','24',
    '-vcodec','png','-i','pipe:0','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p',
    '-movflags','+faststart',file],{stdio:['pipe','ignore','inherit']});
  const result=once(video,'close');
  for (const frame of frames) if (!video.stdin.write(frame)) await once(video.stdin,'drain');
  video.stdin.end();
  assert.deepEqual(await result,[0,null]);
}

async function motion({page,output,configure,kind,videos}) {
  await page.setViewportSize({width:960,height:540});
  const route=kind==='approach';
  const trace=[], video=[];
  let previous;
  for (let i=0;i<=96;i++) {
    const t=i/96, ease=t*t*(3-2*t);
    const view=route ? null : {
      eye:[-4.9-.80*ease,1.62+.19*ease,21.7+2.61*ease],
      aim:[-5.78,2.02,24.48],
    };
    const pose={time:t*4,keepFrame:videos || i%24===0, ...(route ? {at:1+3*ease} : {view})};
    const measurement=await page.evaluate(([pose,route])=>{
      const scene=window.hoshimiCapture, canvas=document.querySelector('.garden-world canvas');
      function frame(test) {
        scene.m6(test);
        const small=document.createElement('canvas');
        small.width=240;small.height=135;
        small.getContext('2d').drawImage(canvas,0,0,240,135);
        return small.toDataURL().split(',')[1];
      }
      const off=frame({...pose,shadow:route?'off':'soft',fog:route});
      scene.m6({...pose,shadow:'soft',fog:true});
      const full=pose.keepFrame ? canvas.toDataURL().split(',')[1] : null;
      const small=document.createElement('canvas');
      small.width=240;small.height=135;
      small.getContext('2d').drawImage(canvas,0,0,240,135);
      return {off,on:small.toDataURL().split(',')[1],full,metrics:scene.metrics().shadows};
    },[pose,route]);
    const decode = f => raw(Buffer.from(f,'base64'));
    const [off,on]=await Promise.all([decode(measurement.off),decode(measurement.on)]);
    const effect = new Float32Array(on.length/3);
    let variance=0;
    for (let j=0;j<effect.length;j++){
      effect[j]=luma(on,j*3)-luma(off,j*3);
      if(previous) variance+=Math.abs(effect[j]-previous[j]);
    }
    previous=effect;
    const delta=change(off,on);
    trace.push({frame:i,t:round(t*4),...(route?{progress:round(pose.at)}:{eye:view.eye.map(round)}),
      ...delta,consecutiveMeanAbs:round(variance/effect.length),...measurement.metrics});
    if (videos || i%24===0) video.push(Buffer.from(measurement.full,'base64'));
  }
  if(videos) await encode(join(output,kind+'.mp4'),video);
  const frames = videos ? video.filter((_,i)=>i%24===0) : video;
  const tiles=await Promise.all(frames.map(input=>sharp(input).resize(480).jpeg({quality:94}).toBuffer()));
  await sharp({create:{width:480*tiles.length,height:270,channels:3,background:'#191919'}})
    .composite(tiles.map((input,i)=>({input,left:480*i,top:0}))).jpeg({quality:94}).toFile(join(output,kind+'.jpg'));
  await json(output,kind+'-trace',{method:'24 samples per second, same world pose with only the isolated effect toggled; residual at 240×135',
    effect:route?'both dynamic shadows':'lantern volumes',trace});
  await page.setViewportSize({width:1920,height:1080});
  await configure({view:null,time:0});
  return Math.max(...trace.map(row=>row.consecutiveMeanAbs));
}

export async function auditLighting({page,output,compare,jump,lights,screenshot,videos}) {
  const configure = opts => page.evaluate(opts => window.hoshimiCapture.m6(opts),opts);
  const steady=[1,1,1,1], dark=[0,0,0,0];
  await jump('eaves');
  const points=[
    {name:'wood',region:box(779,530,176,145)},
    {name:'paperWindow',region:box(1068,595,176,145)},
    {name:'ground',region:box(1734,926,176,145)},
    {name:'groundNear',region:box(1188,715,176,145)},
  ];
  const frames=[], response={};
  for (const [i,{name,region}] of points.entries()) {
    await page.evaluate(ground => window.hoshimiCapture.ground(ground),i===3);
    await configure({fog:false});
    const ramp=[];
    for (const level of [0,.25,.5,.75,1]) {
      await lights(steady.map(()=>level),1);
      ramp.push(await screenshot());
    }
    const fadeOut=[];
    for (const level of [.75,.5,.25,0]) {
      await lights(steady.map(()=>level),1);
      fadeOut.unshift(await screenshot());
    }
    await lights(dark,0);
    const allOff=await screenshot();
    await configure({fog:true});
    await lights(steady,1);
    const allOn=await screenshot();
    const m0Off=join(compare,'M0','eaves-off.png'), m0On=join(compare,'M0','eaves-on.png');
    const sources=[allOff,...ramp,allOn,...(i<3?[m0Off,m0On]:[])];
    const [zero,...values]=await Promise.all(sources.map(f=>raw(f,region)));
    const mean = pixels => {
      let sum=0;
      for(let i=0;i<pixels.length;i+=3)sum+=luma(pixels,i);
      return round(sum/(pixels.length/3));
    };
    const brightening=values.slice(0,5).map(mean);
    const dimming=[...await Promise.all(fadeOut.map(f=>raw(f,region))),values[4]].map(mean);
    assert(brightening.every((n,index)=>index===0 || n>=brightening[index-1]),'Eaves response reverses on '+name);
    assert(Math.max(...dimming.map((n,index)=>Math.abs(n-brightening[index])))<=.01,'Fade looks different on '+name);
    response[name]={region, supplementalCamera:i===3, allOff:mean(zero), fixedOnEavesRamp:brightening,
      samePositionsFadingOut:dimming,allOn:mean(values[5]),...(i<3?{M0:[mean(values[6]),mean(values[7])]}:{}),
      eavesEffect:change(values[0],values[4])};
    frames.push(i<3 ? [m0Off,allOff,ramp[2],allOn,m0On] : [allOff,ramp[0],ramp[2],ramp[4],allOn]);
  }
  await strip(frames,points.map(r=>r.region),join(output,'lamp-ramp.png'));
  await page.evaluate(()=>window.hoshimiCapture.ground(false));

  const lens=[];
  await lights(steady,1);
  for(const shadow of ['off','key-hard','key','soft']) {
    await configure({shadow,fog:false});
    lens.push(await screenshot());
  }
  const keyRegion=box(858,335,520,505);
  const bakedValues=await Promise.all(lens.map(f=>raw(f,keyRegion)));
  const photoNames=['off','hard','soft','softAndSky'];
  const shadowResponses=Object.fromEntries(bakedValues.slice(1).map((v,i)=>[photoNames[i+1],change(bakedValues[0],v)]));
  shadowResponses.filter=change(bakedValues[1],bakedValues[2]);
  await strip([lens.slice(0,3)],[keyRegion],join(output,'eaves-penumbra.png'));
  assert(shadowResponses.filter.active>25,'The eaves need a measurable penumbra');
  const fixedGround = points.find(({name})=>name==='ground').region;
  const [groundOpen,groundHard,groundSoft] = await Promise.all(lens.slice(0,3).map(f=>raw(f,fixedGround)));
  const keyGround = {region:fixedGround, hard:change(groundOpen,groundHard), soft:change(groundOpen,groundSoft),
    filter:change(groundHard,groundSoft)};

  await page.emulateMedia({reducedMotion:'no-preference'});
  await jump('gate');await lights(steady,1);
  const field=box(770,435,825,500);
  const at=2.42;
  const skyShifts = [];
  for(const time of [0,1.3,2.6]) {
    const pair=[];
    for(const shadow of ['off','sky']) {
      await configure({shadow,fog:false,time,at});
      pair.push(await screenshot());
    }
    skyShifts.push(pair);
  }
  const skyImages = await Promise.all(skyShifts.map(pair=>Promise.all(pair.map(f=>raw(f,field)))));
  const compensated = [];
  for(let i=0;i<skyImages[0][0].length;i+=3){
    const [a,b]=skyImages[0].map(f=>luma(f,i)),[c,d]=skyImages[1].map(f=>luma(f,i));
    compensated.push((d-c)-(b-a));
  }
  const skyWindDelta={
    changed:compensated.filter(v=>Math.abs(v)>=1).length,
    peak:round(compensated.reduce((a,b)=>Math.max(a,Math.abs(b)),0)),
  };
  assert(skyWindDelta.changed>25,'Wind needs to affect the projected sky shadow');
  await strip([skyShifts[0],skyShifts[1]],[field,field],join(output,'sky-wind.png'));

  // Test soft skylight on planting and tread adjacent to the moving boughs.
  // Extinguish the four eaves lights so the hard comparison only changes sky.
  await lights(dark,1);
  const skyGroundRegion = box(1130,720,560,265);
  const groundLenses=[];
  for (const shadow of ['off','hard','sky']) {
    await configure({shadow,fog:false,time:1.3,at});
    groundLenses.push(await screenshot());
  }
  const [openFloor,hardFloor,softFloor]=await Promise.all(groundLenses.map(f=>raw(f,skyGroundRegion)));
  const skyGround={region:skyGroundRegion,hard:change(openFloor,hardFloor),soft:change(openFloor,softFloor),
    filter:change(hardFloor,softFloor)};
  assert(skyGround.filter.active>25,'The near grade needs a measurable sky penumbra');
  await strip([groundLenses],[skyGroundRegion],join(output,'ground-penumbra.png'));

  await lights(steady,1);
  const flicker=await page.evaluate(()=>{
    const scene=window.hoshimiCapture;
    return [0,.3,.6,.9,1.2,1.5,1.8,2.1].map(time=>{
      scene.m6({time});
      return {time,weights:scene.metrics().liveLights};
    });
  });
  assert(flicker.some(({weights})=>new Set(weights).size===4));
  const approachPeak=await motion({page,output,configure,kind:'approach',videos});
  await jump('eaves');await lights(steady,1);
  const closePeak=await motion({page,output,configure,kind:'near-lantern',videos});
  await page.emulateMedia({reducedMotion:'reduce'});
  const reduced=await page.evaluate(()=>{
    const scene=window.hoshimiCapture;
    return [0,1.8].map(time=>{scene.m6({time});const {liveLights,foliage,shadows}=scene.metrics();
      return {liveLights,wind:foliage.wind,shadows};});
  });
  assert.deepEqual(reduced[0],reduced[1]);
  assert.deepEqual(reduced[0].liveLights,steady);
  assert.equal(reduced[0].wind,0);
  await configure({});
  await json(output,'lighting-audit',{response,shadows:{keyRegion,...shadowResponses,keyGround,skyGround,skyRegion:field,
    skyProgress:at,sky:skyImages.map(([off,on])=>change(off,on)),skyWindDelta},flicker,reduced,approachPeak,closePeak});
}
