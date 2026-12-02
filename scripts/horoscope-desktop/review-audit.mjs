import sharp from 'sharp';
import {PerspectiveCamera,Vector3} from 'three';
import layout from '../../src/horoscope/scene/layout.json' with {type:'json'};
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const round=v=>+v.toFixed(3);
async function luma(file,rect){
  const [left,top,width,height]=rect;
  const pixels=await sharp(file).extract({left,top,width,height}).toColourspace('srgb').removeAlpha().raw().toBuffer();
  let sum=0, black=0;
  const dark=new Uint8Array(width*height);
  for(let i=0;i<pixels.length;i+=3){
    sum+=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
    if(pixels[i]===0 && pixels[i+1]===0 && pixels[i+2]===0){black++;dark[i/3]=1;}
  }
  let largestBlackComponent=0;
  for(let i=0;i<dark.length;i++){
    if(!dark[i])continue;
    const stack=[i];dark[i]=0;let area=0;
    while(stack.length){
      const j=stack.pop();area++;
      for(const k of [j-width,j+width,j%width?j-1:-1,j%width<width-1?j+1:-1]){
        if(dark[k]){dark[k]=0;stack.push(k);}
      }
    }
    largestBlackComponent=Math.max(largestBlackComponent,area);
  }
  return {mean:round(3*sum/pixels.length),black,largestBlackComponent,pixels:pixels.length/3};
}

// Sample the same 25 cm square in world space. A rounded screen rectangle
// shifts on sloping ground, especially when it is only six pixels high.
async function groundMean(file,surface,view) {
  const {data,info}=await sharp(file).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const {width,height}=info;
  const camera=new PerspectiveCamera(layout.verticalFov,width/height,.045,105);
  camera.position.fromArray(view.eye);camera.lookAt(...view.aim);
  const [ox,oy]=layout.desktopViewOffset;
  camera.setViewOffset(width,height,width*ox,height*oy,width,height);
  camera.updateMatrixWorld();
  const p=new Vector3(),[nx,ny,nz]=surface.normal,[x,y,z]=surface.position;
  let sum=0;
  for(let j=0;j<48;j++)for(let i=0;i<48;i++){
    const dx=((i+.5)/48-.5)*.25,dz=((j+.5)/48-.5)*.25;
    p.set(x+dx,y-(nx*dx+nz*dz)/ny,z+dz).project(camera);
    const u=(p.x*.5+.5)*width-.5,v=(.5-.5*p.y)*height-.5;
    const left=Math.floor(u),top=Math.floor(v);
    for(let h=0;h<2;h++)for(let w=0;w<2;w++){
      const q=((top+h)*width+left+w)*3;
      sum+=(1-Math.abs(u-left-w))*(1-Math.abs(v-top-h))*
        (.2126*data[q]+.7152*data[q+1]+.0722*data[q+2]);
    }
  }
  return round(sum/(48*48));
}

export async function auditReview({page,output,compare,jump,lights,screenshot}){
  const report={receivers:{}};
  const crops={gate:{moss:[1095,818,200,110],stones:[1028,677,160,80],torii:[1577,550,45,82]},
    eaves:{upper:[960,0,960,270],wood:[809,564,140,100],lowerBoards:[1000,870,340,90],roof:[736,103,200,110]}};
  for(const [shot,patches] of Object.entries(crops)){
    await jump(shot);
    const tiles=[];let y=0;
    for(const [name,region] of Object.entries(patches)){
      const [left,top,width,height]=region;
      report.receivers[shot+'/'+name]=await page.evaluate(([x,y])=>window.hoshimiCapture.surface(x,y),[left+width/2,top+height/2]);
      const scale=Math.min(2,500/width);
      const w=Math.round(width*scale),h=Math.round(height*scale);
      for(const [column,file] of [join(compare,'M0',shot+'-on.png'),join(output,shot+'-web.png')].entries()){
        const input=await sharp(file).extract({left,top,width,height}).resize(w,h,{kernel:'nearest'}).png().toBuffer();
        tiles.push({input,left:column*502,top:y});
      }
      y+=h+2;
    }
    await sharp({create:{width:1002,height:y,channels:3,background:'#191919'}}).composite(tiles).png().toFile(join(output,shot+'-surfaces.png'));
  }
  await jump('eaves');await lights([1,1,1,1],1);
  const crown=[1430,175,200,110];
  await page.evaluate(()=>window.hoshimiCapture.m6({fog:false}));
  const noFog=await screenshot();
  await page.evaluate(()=>window.hoshimiCapture.m6());
  report.crown={region:crown,M0:await luma(join(compare,'M0/eaves-on.png'),crown),current:await luma(await screenshot(),crown)};
  const enlarged=await Promise.all([join(compare,'M0/eaves-on.png'),join(output,'eaves-web.png')].map(
    file=>sharp(file).extract({left:crown[0],top:crown[1],width:crown[2],height:crown[3]}).resize(400,220,{kernel:'nearest'}).png().toBuffer()));
  await sharp({create:{width:802,height:220,channels:3,background:'#333'}}).composite(
    enlarged.map((input,i)=>({input,left:i*402,top:0}))).png().toFile(join(output,'crown-200.png'));
  const halo=[900,405,55,145];
  report.halo={region:halo,off:await luma(noFog,halo),on:await luma(await screenshot(),halo)};
  await jump('gate');await lights([0,0,0,0],0);
  await page.evaluate(()=>window.hoshimiCapture.m6({view:{eye:[1.3,3,6],aim:[1.3,0,6.1]}}));
  const surface=await page.evaluate(()=>window.hoshimiCapture.surface(.67*1920,.485*1080));
  const aim=surface.position,track=[];
  // Keep one patch of baked ground in view below the canopy. Other geometry
  // can occlude the patch during a dolly, so isolate baked receivers.
  await page.evaluate(()=>window.hoshimiCapture.sunAudit(true,0));
  for(const distance of [12,10,8,6,4,2]){
    const view={aim,eye:[aim[0],.26*distance,aim[2]-Math.sqrt(1-.26**2)*distance]};
    const row={distance};
    for(const shadow of ['off','soft']){
      await page.evaluate(([view,shadow])=>window.hoshimiCapture.m6({view,shadow,time:0,fog:false}),[view,shadow]);
      row[shadow]=await groundMean(await screenshot(),surface,view);
    }
    // Match projected sample density as well as world extent. This second
    // dolly isolates lighting from mip choice and integer crop rounding.
    view.fov=2*Math.atan(.25*1080/(2*64*distance))*180/Math.PI;
    await page.evaluate(view=>window.hoshimiCapture.m6({view,time:0,fog:false}),view);
    row.matchedFootprint=(await luma(await screenshot(),[Math.round(.67*1920-32),Math.round(.485*1080-8),64,16])).mean;
    track.push(row);
  }
  report.groundTrack={surface,aim,approximatePatchMetres:.25,track};
  await page.evaluate(()=>{window.hoshimiCapture.sunAudit(false);window.hoshimiCapture.m6({view:null});});
  await page.evaluate(()=>window.hoshimiCapture.materialView('pond'));await lights([1,1,1,1],1);
  await screenshot('pond-web.png');
  const ref=join(compare,'M4/pond-cycles.png'), region=[750,650,750,220];
  report.pond={region,cycles:await luma(ref,region),current:await luma(join(output,'pond-web.png'),region)};
  await page.evaluate(()=>window.hoshimiCapture.m6({view:null}));
  await jump('rise');
  await page.setViewportSize({width:960,height:540});
  await page.emulateMedia({reducedMotion:'no-preference'});
  report.foliage={viewport:[960,540],stepSeconds:1/30};
  for(const clip of ['parked','throughGate']){
    report.foliage[clip]=await page.evaluate(clip=>{
      const capture=window.hoshimiCapture;
      let edges=0,coverage=0,hard=0;
      for(let i=0;i<31;i++){
        capture.foliage({at:clip==='parked'?7:1+i/30,time:i/30,wind:1});
        const pair=capture.temporal(i===0);
        edges+=pair.edges;coverage+=pair.aa[1];hard+=pair.hard[1];
      }
      return {pairs:30,edges,coverageRms:Math.sqrt(coverage/edges),hardRms:Math.sqrt(hard/edges)};
    },clip);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1920,height:1080});
  await writeFile(join(output,'review-audit.json'),JSON.stringify(report,null,2)+'\n');
}
