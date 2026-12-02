import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

export async function auditCanopyBank({page,output,compare,jump,lights,screenshot}){
  const report={};
  const crops={
    forest:{shot:'gate',rect:[674,298,232,310]},
    bank:{shot:'gate',rect:[1130,637,300,48]},
    bankCore:{shot:'gate',rect:[1339,642,74,22]},
    crown:{shot:'eaves',rect:[1430,175,200,110]},
  };

  for(const [name,{shot,rect}] of Object.entries(crops)){
    const [left,top,width,height]=rect,images=[];
    const row=report[name]={rect};
    for(const [stage,file] of Object.entries({
      Cycles:join(compare,'M0',shot+'-on.png'),
      'M6.2':join(compare,'M6.2',shot+'-web.png'),
      'M6.3':join(output,shot+'-web.png'),
    })){
      const patch=sharp(file).extract({left,top,width,height}).toColourspace('srgb').removeAlpha();
      images.push(await patch.clone().resize(2*width,2*height,{kernel:'nearest'}).png().toBuffer());
      const rgb=await patch.raw().toBuffer(),luma=new Float32Array(width*height);
      let black=0,bright=0,warm=0,sum=0,edges=0;
      for(let i=0;i<luma.length;i++){
        const r=rgb[3*i],g=rgb[3*i+1],b=rgb[3*i+2];
        const y=luma[i]=.2126*r+.7152*g+.0722*b;
        sum+=y;black+=r+g+b===0;bright+=y>90;
        warm+=r-g>=12 && g-b>=5 && r>=45;
        if(i%width)edges+=Math.abs(y-luma[i-1]);
        if(i>=width)edges+=Math.abs(y-luma[i-width]);
      }
      const n=luma.length;
      row[stage]={pixels:n,meanLuma:+(sum/n).toFixed(3),black,
        brightFraction:+(bright/n).toFixed(4),warmFraction:+(warm/n).toFixed(4),
        meanNeighbourDelta:+(edges/(2*n-width-height)).toFixed(3)};
    }
    if(name==='bankCore')continue;
    await sharp({create:{width:6*width+4,height:2*height,channels:3,background:'#777'}})
      .composite(images.map((input,i)=>({input,left:i*(2*width+2),top:0}))).png().toFile(join(output,name+'-progression.png'));
  }
  const paired=async(inputs,[left,top,width,height],file)=>{
    const images=await Promise.all(inputs.map(input=>sharp(input).extract({left,top,width,height})
      .resize(width*2,height*2,{kernel:'nearest'}).png().toBuffer()));
    await sharp({create:{width:4*width+2,height:height*2,channels:3,background:'#777'}})
      .composite(images.map((input,i)=>({input,left:i*(width*2+2),top:0}))).png().toFile(join(output,file));
  };
  await jump('gate');await lights([1,1,1,1],1);
  await page.evaluate(()=>window.hoshimiCapture.foliage({forest:false}));
  const withoutTrees=await screenshot();
  await page.evaluate(()=>window.hoshimiCapture.foliage({forest:true}));
  await paired([withoutTrees,await screenshot()],crops.forest.rect,'forest-isolation.png');
  await page.evaluate(()=>window.hoshimiCapture.materialView('litter'));
  await paired([join(compare,'M5/litter-cycles.png'),await screenshot()],[1340,660,455,247],'litter-contact.png');
  await page.evaluate(()=>window.hoshimiCapture.m6({view:null}));
  assert.equal(report.crown['M6.3'].black,0,'Black pixels in the eaves crown crop');
  await writeFile(join(output,'canopy-bank.json'),JSON.stringify(report,null,2)+'\n');
}

// Use the production birth form and read the WebGL surface independently of
// the development capture API and the DOM layers surrounding the canvas.
export async function verifyEavesCanvas(browser,origin,output) {
  const context=await browser.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1,
    locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
  try {
    await context.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await context.addInitScript(()=>{
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,options) {
        return original.call(this,type,type==='webgl2'?{...options,preserveDrawingBuffer:true}:options);
      };
    });
    const page=await context.newPage();
    await page.goto(origin+'/zh/horoscope.html?fx=scene');
    await page.locator('canvas.ready[data-tier=desktop]').waitFor({timeout:90000});
    await page.locator('#gardenStart').click();
    await page.locator('#bDate').fill('1995-01-01');
    await page.locator('#birthDetails summary').click();
    await page.locator('#bHour').selectOption('11');
    await page.waitForFunction(()=>document.querySelector('#starGarden').dataset.shot==='form' && document.querySelector('#gardenSkip').hidden);
    await page.waitForTimeout(1000);
    const png=await page.locator('.garden-world canvas').evaluate(el=>el.toDataURL().split(',')[1]);
    const reference=new URL('../../docs/horoscope-scene/compare/M6.3/eaves-web.png',import.meta.url);
    const decode=f=>sharp(f).removeAlpha().raw().toBuffer();
    const [a,b]=await Promise.all([decode(Buffer.from(png,'base64')),decode(fileURLToPath(reference))]);
    assert.equal(a.length,1920*1080*3);assert.equal(b.length,a.length);
    let changed=0,sum=0;
    for(let i=0;i<a.length;i+=3){
      const delta=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
      changed+=delta!==0;sum+=delta;
    }
    const parity={shot:'eaves',viewport:[1920,1080],reducedMotion:true,lights:4,
      pixels:a.length/3,changed,meanAbsoluteRGB:sum/a.length};
    await writeFile(join(output,'production-parity.json'),JSON.stringify(parity,null,2)+'\n');
    assert(parity.meanAbsoluteRGB<.05,'Production canvas differs from the published eaves capture');
  } finally {await context.close();}
}
