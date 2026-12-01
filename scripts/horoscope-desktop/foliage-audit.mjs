import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import sharp from 'sharp';

const raw=f=>sharp(f).toColourspace('srgb').removeAlpha().raw().toBuffer();
const y=(a,i)=>.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
const round=n=>+n.toFixed(3);
function changed(a,b){
  let n=0,max=0;
  for(let i=0;i<a.length;i+=3){
    const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
    if(d)n++;max=Math.max(max,d);
  }
  return {changed:n,max};
}
async function pair(files,box,dest) {
  const [left,top,width,height]=box;
  const tiles=await Promise.all(files.map(file=>sharp(file).extract({left,top,width,height})
    .resize(width*2,height*2,{kernel:'nearest'}).png().toBuffer()));
  await sharp({create:{width:4*width+2,height:height*2,channels:3,background:'#676767'}})
    .composite(tiles.map((input,i)=>({input,left:i*(2*width+2),top:0}))).png().toFile(dest);
}

export async function edgeDetail(output,name,worst,box,file){
  const [left,top,width,height]=box,frames=300;
  const tiles=[];
  for(const n of [Math.max(0,worst-1),worst,Math.min(frames-1,worst+1)]){
    const frame=execFileSync('ffmpeg',['-loglevel','error','-i',join(output,name+'.mp4'),
      '-vf',`select=eq(n\\,${n}),crop=${width}:${height}:${left}:${top}`,'-frames:v','1','-f','image2pipe','-c:v','png','pipe:1']);
    tiles.push(await sharp(frame).resize(3*width,3*height,{kernel:'nearest'}).png().toBuffer());
  }
  await sharp({create:{width:9*width,height:3*height,channels:3,background:'#111'}})
    .composite(tiles.map((input,i)=>({input,left:i*3*width,top:0}))).png().toFile(join(output,file));
  return {frame:worst,box};
}

async function recordClip(page,output,name) {
  const fps=30, frames=300;
  const encoder=spawn('ffmpeg',['-y','-loglevel','error','-framerate',String(fps),'-f','image2pipe','-c:v','mjpeg',
    '-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',join(output,name+'.mp4')],
    {stdio:['pipe','ignore','inherit']});
  const done=once(encoder,'close');
  const trace=[],pictures=[];
  try {
    for(let i=0;i<frames;i++) {
      const t=i/fps;
      const ease=u=>{const v=Math.max(0,Math.min(1,u));return v*v*(3-2*v);};
      const at=name==='stationary'?7:1+3*ease((t-.55)/3.3)+3*ease((t-4.65)/3.3);
      const {jpg,measurement}=await page.evaluate(({t,at,i})=>{
        window.hoshimiCapture.foliage({time:t,at,wind:1});
        const jpg=document.querySelector('.garden-world canvas').toDataURL('image/jpeg',.96).split(',')[1];
        return {jpg,measurement:window.hoshimiCapture.temporal(i===0)};
      },{t,at,i});
      const bytes=Buffer.from(jpg,'base64');
      if(!encoder.stdin.write(bytes))await once(encoder.stdin,'drain');
      trace.push({frame:i,progress:round(at),...measurement});
      if([0,60,120,180,240,299].includes(i))pictures.push(await sharp(bytes).resize(320,180).jpeg().toBuffer());
    }
    encoder.stdin.end();
    const [code]=await done;assert.equal(code,0,'ffmpeg failed');
  } finally {if(encoder.exitCode===null)encoder.kill();}
  await sharp({create:{width:960,height:360,channels:3,background:'black'}})
    .composite(pictures.map((input,i)=>({input,left:(i%3)*320,top:Math.floor(i/3)*180}))).jpeg({quality:94}).toFile(join(output,name+'-frames.jpg'));
  const edges=trace.reduce((a,f)=>a+f.edges,0);
  function summary(mode,rows=trace){
    const edges=rows.reduce((s,f)=>s+f.edges,0);
    const total=rows.reduce((a,f)=>a.map((v,i)=>v+f[mode][i]),[0,0,0]);
    const ordered=rows.filter(f=>f.edges).sort((a,b)=>a[mode][0]/a.edges-b[mode][0]/b.edges);
    const worst=ordered.at(-1);
    return {meanAbsolute:round(total[0]/edges),rms:round(Math.sqrt(total[1]/edges)),
      fractionAtLeast32:round(total[2]/edges),worstFrame:worst.frame,worstFrameMean:round(worst[mode][0]/worst.edges)};
  }
  const result={fps,frames,seconds:frames/fps,viewport:[1280,720],edgeSamples:edges,
    coverage:summary('aa'),hardCut:summary('hard'),framesMeasured:trace.length-1};
  if(name==='ascent'){
    const rise=trace.filter(f=>f.frame>=140 && f.frame<=239);
    result.riseOnly={frameRange:[140,239],coverage:summary('aa',rise),hardCut:summary('hard',rise)};
  }
  const worst=result.coverage.worstFrame;
  result.detail=await edgeDetail(output,name,worst,trace[worst].hotspot,name+'-edges.png');
  if(result.riseOnly){
    const n=result.riseOnly.coverage.worstFrame;
    result.riseOnly.detail=await edgeDetail(output,name,n,trace[n].hotspot,'rise-edges.png');
  }
  assert(result.coverage.rms<result.hardCut.rms,'Coverage did not reduce temporal error');
  if(result.riseOnly)assert(result.riseOnly.coverage.rms<result.riseOnly.hardCut.rms);
  await writeFile(join(output,name+'-temporal.json'),JSON.stringify({result,trace})+'\n');
  return result;
}

export async function auditFoliage({page,output,compare,jump,lights,screenshot,videos}) {
  const state=opts=>page.evaluate(v=>window.hoshimiCapture.foliage(v),opts);
  const result={};
  const mips=await page.evaluate(()=>window.hoshimiCapture.mips());
  assert(Object.keys(mips).length===6 && Object.values(mips).every(levels=>levels.length===11));
  for(const levels of Object.values(mips))assert(levels.every(v=>Math.abs(v-levels[0])<.01),'Coverage drift exceeds one percentage point');
  await writeFile(join(output,'gpu-mip-coverage.json'),JSON.stringify(mips,null,2)+'\n');
  await jump('rise');await lights([1,1,1,1],1);
  await state({at:7,dusk:true});const lit=await screenshot();
  await state({at:7,dusk:true,transmit:0});const off=await screenshot();
  await state({at:7,dusk:true,inspect:2});const white=await raw(await screenshot());
  await state({at:7,dusk:true,inspect:3});const black=await raw(await screenshot());
  await state({at:7,dusk:true,inspect:4});const faces=await raw(await screenshot());
  const a=await raw(off),b=await raw(lit);
  const refFile=join(compare,'M0','rise-on.png'),ref=await raw(refFile);
  const box=[765,350,366,420];
  const sides={front:[0,0,0],back:[0,0,0]}, commons=[0,0,0,0,0,0,0];
  for(let yy=box[1];yy<box[1]+box[3];yy++)for(let xx=box[0];xx<box[0]+box[2];xx++){
    const i=3*(1920*yy+xx),range=white[i]-black[i];
    if(range<100)continue;
    const side=(faces[i]-black[i])/range>.5?sides.front:sides.back;
    side[0]++;side[1]+=y(a,i);side[2]+=y(b,i);
    if(ref[i]>ref[i+1]*1.18 && ref[i]>ref[i+2]*1.14){
      commons[0]++;for(let c=0;c<3;c++){commons[1+c]+=ref[i+c];commons[4+c]+=b[i+c];}
    }
  }
  result.maple={crop:box,sharedRedPixels:commons[0],referenceRGB:commons.slice(1,4).map(v=>round(v/commons[0])),
    webRGB:commons.slice(4).map(v=>round(v/commons[0]))};
  for(const [side,[pixels,dark,bright]] of Object.entries(sides)){
    assert(pixels>50 && bright>dark);
    result.maple[side]={pixels,without:round(dark/pixels),with:round(bright/pixels)};
  }
  await pair([refFile,lit],box,join(output,'maple-cycles-web.png'));
  await pair([off,lit],box,join(output,'maple-transmission.png'));
  await state({at:7,wind:0,time:0});const still=await raw(await screenshot());
  await state({at:7,wind:0,time:3});result.locked=changed(still,await raw(await screenshot()));
  assert.equal(result.locked.changed,0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  for(const [layer,key] of [[1,'crown'],[2,'branches'],[3,'trunks']]){
    await state({at:7,time:0,layer,inspect:1});const first=await raw(await screenshot());
    await state({at:7,time:1.25,layer,inspect:1});result[key]=changed(first,await raw(await screenshot()));
  }
  assert(result.crown.changed>50 && result.branches.changed>0 && result.trunks.changed===0);
  await page.emulateMedia({reducedMotion:'reduce'});await state({at:7,time:2});
  result.reducedWind=await page.evaluate(()=>window.hoshimiCapture.metrics().foliage);
  assert.equal(result.reducedWind.wind,0);
  await jump('eaves');await lights([1,1,1,1],1);
  const canopyBox={left:1360,top:22,width:525,height:310};
  async function canopyMean(file){
    const rgb=await sharp(file).extract(canopyBox).toColourspace('srgb').removeAlpha().raw().toBuffer();
    let sum=0;for(let i=0;i<rgb.length;i+=3)sum+=y(rgb,i);
    return round(sum/(rgb.length/3));
  }
  result.eavesCanopy={box:canopyBox,cycles:await canopyMean(join(compare,'M0','eaves-on.png')),
    M4:await canopyMean(join(compare,'M4','eaves-web.png')),M5:await canopyMean(join(output,'eaves-web.png'))};
  await jump('gate');await lights([1,1,1,1],1);
  await page.evaluate(()=>window.hoshimiCapture.materialView('litter'));
  await state({fallen:false});const bare=await screenshot();
  await state({fallen:true});const litter=await screenshot('litter-web.png');
  result.litter=changed(await raw(bare),await raw(litter));
  assert(result.litter.changed>25,'Missing fallen leaves');
  const stoneCrop=[1320,640,550,295];
  await pair([bare,litter],stoneCrop,join(output,'litter-detail.png'));
  await pair([join(compare,'M5','litter-cycles.png'),litter],stoneCrop,join(output,'litter-cycles-web.png'));
  await page.evaluate(()=>window.hoshimiCapture.materialView(null));
  if(videos) {
    await jump('rise');await lights([1,1,1,1],1);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.setViewportSize({width:1280,height:720});
    for(const name of ['stationary','ascent'])result[name]=await recordClip(page,output,name);
    await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:1920,height:1080});
  }
  await state({at:7});
  await writeFile(join(output,'foliage-audit.json'),JSON.stringify(result,null,2)+'\n');
}
