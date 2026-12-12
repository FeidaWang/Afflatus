// Exercise the built, localized route in Playwright's isolated Chromium.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const dist = resolve(process.argv[2] || 'dist');
const report = process.argv[3];
const server = await preview({build:{outDir:dist}, logLevel:'error',
  preview:{host:'127.0.0.1',port:0}});
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const cold = new Map();
async function auditResources() {
  const baseline = JSON.parse(await readFile(new URL('../docs/horoscope-scene/compare/M6.1/resource-audit.json',import.meta.url),'utf8'));
  baseline.files.environmentAndField.push({file:'horoscope-scene/shakkei-reflection.avif'});
  const paths = cold.get('desktop'), phone = cold.get('phone');
  const stats = async file => {
    const buffer = await readFile(resolve(dist,file));
    return {file,bytes:buffer.byteLength,sha256:createHash('sha256').update(buffer).digest('hex')};
  };
  const files = {};
  for (const [group,entries] of Object.entries(baseline.files)) {
    files[group] = await Promise.all(entries.map(async ({file}) => {
      assert(paths.has(file),'Cold desktop route skipped '+file);
      return stats(file);
    }));
  }
  const groupBytes = Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v.reduce((n,f)=>n+f.bytes,0)]));
  const total = Object.values(groupBytes).reduce((n,b)=>n+b,0);
  const sceneFiles = [...paths].filter(f=>f.startsWith('horoscope-scene/'));
  const auditedFiles = Object.values(files).flat().map(f=>f.file);
  assert(sceneFiles.every(f=>auditedFiles.includes(f)),'Unexpected cold-start scene asset');
  const names = /^(garden-(?!loaders-)|(?:desktopLighting|desktopEnvironment|desktopShadows|lanternAtmosphere)-).+\.js$/;
  const code = await Promise.all([...paths].filter(f=>names.test(f.split('/').at(-1))).sort().map(stats));
  const codeBytes = code.reduce((n,f)=>n+f.bytes,0);
  const previousCode = baseline.implementationCode.bytes;
  const runtime=await Promise.all([...paths].filter(f=>/^assets\/(vendor-three|garden-loaders)-.*\.js$/.test(f)).map(stats));
  const runtimeBytes=runtime.reduce((n,f)=>n+f.bytes,0);
  const coldFiles=await Promise.all([...paths].map(stats));
  const allColdBytes=coldFiles.reduce((n,f)=>n+f.bytes,0);
  const phoneFiles = await Promise.all([...phone].filter(f=>f.startsWith('horoscope-scene/')).sort().map(stats));
  await writeFile(report,JSON.stringify({scope:'Unique cold-start production scene and decoder files. Uncompressed file sizes, with scene implementation JS counted separately as in M5.',
    files,groupBytes,previous:baseline.refined,current:total,increment:total-baseline.refined,headroom:25_000_000-total,
    engineAndLoaders:{files:runtime,bytes:runtimeBytes},sceneIncludingRuntime:total+runtimeBytes+codeBytes,allColdBytes,
    implementationCode:{files:code,bytes:codeBytes,previousBytes:previousCode,increment:codeBytes-previousCode},
    phone:{files:phoneFiles,bytes:phoneFiles.reduce((n,f)=>n+f.bytes,0)}},null,2)+'\n');
}
let browser;
try {
  browser = await chromium.launch({channel:'chromium',args:['--disable-background-networking']});
  const names = ['garden','hall','lantern','cedar'];
  for (const [name,width,memory,failure] of [
    ['desktop',1440,8], ['boundary',650,8], ['phone',649,8], ['low-memory',1440,2],['low-core',1440,8],['save-data',1440,8],
    ['software',1440,8],['touch-unknown-memory',1024,null],['desktop-unknown-memory',1440,null],
    ['failed mesh',1440,8,'/hall_desktop.glb'], ['failed lightmap',1440,8,'/0-sky.ktx2'],
    ['failed panorama',1440,8,'/shakkei-dusk.avif'], ['failed sky mask',1440,8,'/shakkei-sky.png'], ['failed reflection panorama',1440,8,'/shakkei-reflection.avif'],
    ['failed moss field',1440,8,'/moss-field.avif'],
    ['failed shared cedar',1440,8,'/m5/cedar-color.ktx2'], ['failed scatter',1440,8,'/m5/litter.bin'],
    ['failed leaf atlas',1440,8,'/m5/litter.ktx2'], ['failed leaf detail',1440,8,'/m5/litter-detail.ktx2'],
  ]) {
    const context = await browser.newContext({viewport:{width,height:900}, reducedMotion:'reduce',
      serviceWorkers:'block',locale:'zh-CN'});
    await context.addInitScript(([profile,mem])=>{
      Object.defineProperty(navigator,'deviceMemory',{get:()=>mem??undefined});
      if(profile==='low-core')Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>2});
      if(profile==='save-data')Object.defineProperty(navigator,'connection',{get:()=>({saveData:true})});
      if(profile==='touch-unknown-memory')Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});
      if(profile==='software'){
        const get=WebGL2RenderingContext.prototype.getParameter;
        WebGL2RenderingContext.prototype.getParameter=function(key){return key===0x9246?'SwiftShader':get.call(this,key);};
      }
    },[name,memory]);
    const paths = new Set(), errors = [];
    await context.route(/^https?:/,route=>{
      const url = new URL(route.request().url());
      if (url.origin!==origin) return route.abort();
      paths.add(url.pathname);
      if (failure && url.pathname.endsWith(failure)) return route.fulfill({status:503,body:'Unavailable'});
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{ if(/Shader Error|GL_INVALID|GL_FRAMEBUFFER/.test(m.text()))errors.push(m.text()); });
    await page.goto(origin+'/zh/horoscope.html?fx=scene',{waitUntil:'domcontentloaded'});
    await page.locator('#starGarden[open] canvas.ready').waitFor({timeout:90_000});
    assert.equal(await page.evaluate(()=>typeof window.hoshimiCapture),'undefined');
    const desktop = width>=650 && (memory==null || memory>4) &&
      !['low-core','save-data','software','touch-unknown-memory'].includes(name);
    for (const part of names) {
      const asset=['garden','cedar'].includes(part)?'m5/'+part+'.glb':part+'_desktop.glb';
      assert.equal(paths.has('/horoscope-scene/'+asset),desktop,name);
      assert.equal(paths.has('/horoscope-scene/'+part+'.glb'),!desktop || Boolean(failure),name);
    }
    if (!failure) {
      const vignette=await page.locator('.garden-vignette').evaluate(n=>getComputedStyle(n).backgroundImage);
      assert.equal(vignette==='none',desktop,name+' desktop canvas treatment');
    }
    const maps = [...paths].filter(p=>p.startsWith('/horoscope-scene/lightmaps/'));
    if (!desktop || ['/hall_desktop.glb','/m5/cedar-color.ktx2'].includes(failure)) assert.equal(maps.length,0,name);
    else assert(maps.includes('/horoscope-scene/lightmaps/lighting.json') && maps.some(p=>p.endsWith('-eaves.ktx2')),name);
    for (const file of ['shakkei-dusk.avif','shakkei-sky.png','shakkei-reflection.avif','moss-field.avif']) {
      assert.equal(paths.has('/horoscope-scene/'+file),desktop && !['/hall_desktop.glb','/m5/cedar-color.ktx2','/0-sky.ktx2'].includes(failure),name);
    }
    for(const f of ['litter.ktx2','litter.bin','litter-detail.ktx2']){
      const requested=desktop && (!failure || ['/m5/litter.ktx2','/m5/litter.bin','/m5/litter-detail.ktx2'].includes(failure));
      assert.equal(paths.has('/horoscope-scene/m5/'+f),requested,name);
    }
    if (report && (name==='desktop' || name==='phone')) cold.set(name,new Set([...paths].map(p=>p.slice(1))));
    if (name==='desktop') {
      const canvas=page.locator('.garden-world canvas.ready');
      const pixels=async()=>sharp(await canvas.screenshot()).removeAlpha().raw().toBuffer();
      const changes=async()=>{
        const a=await pixels();
        await page.waitForTimeout(420);
        const b=await pixels();
        let count=0;
        for(let i=0;i<a.length;i+=3) if(a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2]) count++;
        return count;
      };
      await page.emulateMedia({reducedMotion:'no-preference'});
      const moving=await changes();
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForTimeout(180);
      const still=await changes();
      assert(moving>50 && still<moving*.05,'Pond motion or reduced-motion preference failed');
      console.log('Stationary opening camera, moving / reduced-motion changed pixels:',moving,still);
    }
    const detailFiles=['gaia-4k.webp','gaia-2k.webp','xhip.bin'].map(f=>'/horoscope-scene/'+f);
    assert(!detailFiles.some(f=>paths.has(f)),'Sky detail requested before entering');
    await page.locator('#gardenStart').click();
    await page.locator('#bDate').fill('1995-01-01');
    const known = name!=='low-memory';
    if (known) {
      await page.locator('#birthDetails summary').click();
      await page.locator('#bHour').selectOption('11');
    }
    await page.locator('#birthForm [type=submit]').click();
    const pills = page.locator('#starGarden[data-shot=sky] #gardenPillars dd');
    // Pillars are read by assistive technology in the sky and printed on the
    // lamps. The interactive focus and body names are the visible indicators.
    const focus = page.locator('#starGarden[data-shot=sky] #gardenFocus');
    await focus.waitFor();
    const detailTier=name==='save-data' ? [] : [detailFiles[desktop && !failure ? 0 : 1],detailFiles[2]];
    assert.deepEqual(detailFiles.filter(f=>paths.has(f)),detailTier,name+' sky assets');
    assert.equal(await pills.count(),known ? 4 : 3,name);
    assert.equal(await focus.textContent(),'摩羯');
    if(name==='desktop' || name==='phone'){
      const layer=id=>page.locator('#gardenLayers [data-layer='+id+']');
      const dial=page.locator('#gardenDial');
      await page.waitForFunction(()=>performance.getEntriesByType('resource').some(item=>
        item.name.endsWith('/figures/capricornus.png')));
      const glyph=page.locator('#gardenGlyph path');
      const initialGlyph=await glyph.getAttribute('d');
      await layer('ziwei').click();
      assert.equal(await dial.locator('button').count(),12);
      assert.equal(await dial.locator('.major').count(),14);
      const initialYear=parseInt(await focus.textContent(),10);
      await page.locator('#gardenNext').click();
      assert.equal(parseInt(await focus.textContent(),10),initialYear+1);
      await dial.locator('button').nth(4).click();
      assert.equal(await dial.locator('.dial-summary strong').textContent(),
        await dial.locator('button').nth(4).textContent());
      await layer('xiu').click();
      assert.equal(await dial.locator('button').count(),27);
      assert.equal(await dial.locator('svg text').count(),28);
      const before=await focus.textContent();
      await page.locator('#gardenNext').click();
      assert.notEqual(await focus.textContent(),before);
      await dial.locator('button').nth(4).click();
      assert.equal(await dial.locator('.bond').count(),1);
      await layer('stars').click();
      assert.equal(await dial.isVisible(),false);
      const rail=page.locator('.garden-dock .bending-rail');
      assert.equal(await rail.locator('circle').count(),12);
      const bodies=page.locator('#gardenBodies button');
      await bodies.nth(1).click();
      // Sun and Moon are both in Capricorn on this date.
      assert.equal(await bodies.nth(1).getAttribute('aria-pressed'),'true');
      assert.equal(await bodies.first().getAttribute('aria-pressed'),'false');
      const {x,y,width}=await rail.boundingBox();
      await page.mouse.move(x+width*9.5/12,y+14);
      await page.mouse.down();
      await page.mouse.move(x+width*1.5/12,y+14,{steps:5});
      await page.mouse.up();
      assert.equal(await focus.textContent(),'金牛');
      assert.notEqual(await glyph.getAttribute('d'),initialGlyph);
      await focus.press('End');
      await focus.press('ArrowRight');
      assert.equal(await focus.textContent(),'白羊');
      const more=page.locator('#gardenMore');
      await more.click();
      const lines=page.locator('#gardenLines');
      await lines.click();
      assert.equal(await lines.getAttribute('aria-pressed'),'false');
      await page.keyboard.press('Escape');
      assert.equal(await more.getAttribute('aria-expanded'),'false');
      assert.equal(await more.evaluate(n=>document.activeElement===n),true);
      await bodies.first().click();
      await page.locator('#gardenNext').click();
      assert.equal(await focus.textContent(),'水瓶');
      await page.locator('#gardenBodies button').first().click();
      assert.equal(await focus.textContent(),'摩羯');
      await page.locator('#gardenSwitch').click();
      assert.equal(await focus.textContent(),'映月池');
      assert.equal(await rail.locator('circle').count(),4);
      await page.locator('#gardenSwitch').click();
      assert.equal(await focus.textContent(),'摩羯');
    }
    if(name==='desktop'){
      await page.locator('#gardenRead').click();
      await page.waitForFunction(()=>!document.querySelector('#starGarden').open &&
        document.querySelector('#bzWrap').textContent.trim().length>0 &&
        document.querySelector('#pillarRow').children.length>0);
      assert.equal(await page.locator('#readingSky canvas.ready').count(),1);
      await page.locator('#resumeSky').click();
      assert.equal(await focus.textContent(),'摩羯');
      assert.equal(await page.locator('#starGarden canvas.ready').count(),1);
    }
    assert.deepEqual(errors,[],name);
    console.log(name, 'OK, lightmap requests',maps.length,'pillars',known?4:3);
    await context.close();
  }
  if (report) {
    await auditResources();
    const {verifyEavesCanvas}=await import('./horoscope-desktop/canopy-bank-audit.mjs');
    await verifyEavesCanvas(browser,origin,dirname(resolve(report)));
  }
  const review = await browser.newPage();
  await review.goto(pathToFileURL(resolve('docs/horoscope-scene/compare/index.html')).href);
  for (const [stage,lighting] of [['M6.3','on'],['M6.3','off'],['M6.2','on'],['M6.2','off'],['M6.1','on'],['M6.1','off'],['M6','on'],['M6','off'],['M5','on'],['M5','off'],['M4','on'],['M4','off'],['M3','on'],['M3','off'],['M2','on'],['M2','off'],['M1','off'],['M0','on']]) {
    await review.selectOption('#stage',stage); await review.selectOption('#lighting',lighting);
    const paths = await review.locator('figure img').evaluateAll(async images=>{
      await Promise.all(images.map(i=>i.decode()));
      return images.map(i=>i.getAttribute('src'));
    });
    const expected = ['gate','eaves','rise'].flatMap(n=>['M0/'+n+'-'+lighting+'.png',
      stage+'/'+n+(['M2','M3','M4','M5','M6','M6.1','M6.2','M6.3'].includes(stage) && lighting==='off' ? '-off' : '')+'-web.png']);
    if(['M2','M3','M4','M5','M6','M6.1','M6.2','M6.3'].includes(stage))expected.push(...[1,2,3,4].map(i=>stage+'/eaves-lamp'+i+'-web.png'));
    if(stage==='M4' && lighting==='on')expected.push(...['moss-detail','moss-close-detail','stones-detail','granite-detail',
      'lacquer-detail','timber-detail','roof-detail','paper-detail','water-detail'].map(f=>'M4/'+f+'.png'),'M4/pond-pair.jpg');
    if(stage==='M5' && lighting==='on'){
      expected.push(...['maple-cycles-web','maple-transmission','litter-cycles-web','litter-detail'].map(f=>'M5/'+f+'.png'));
      const clips=await review.locator('video').evaluateAll(async videos=>Promise.all(videos.map(async v=>{
        if(v.readyState<1)await new Promise((ok,fail)=>{v.onloadedmetadata=ok;v.onerror=fail;});
        return v.duration;
      })));
      assert.deepEqual(clips,[10,10]);
    }
    if(stage==='M6.3' && lighting==='on')expected.push(...['forest-progression','crown-progression','bank-progression','forest-isolation','litter-contact'].map(f=>'M6.3/'+f+'.png'));
    if(stage==='M6.2' && lighting==='on')expected.push(...['gate-surfaces','eaves-surfaces','crown-200','gate-wind','eaves-wind','rise-wind','pond-web'].map(f=>'M6.2/'+f+'.png'));
    if(stage==='M6.1')expected.push('M6.1/washi-detail.png','M6.1/washi-close.png','M6.1/washi-ink.png');
    if(stage==='M6' && lighting==='on'){
      expected.push(...['lamp-ramp','eaves-penumbra','ground-penumbra','sky-wind'].map(f=>'M6/'+f+'.png'));
      const durations=await review.locator('video').evaluateAll(videos=>Promise.all(videos.map(async video=>{
        if(video.readyState<1) await new Promise((ok,fail)=>{video.onloadedmetadata=ok;video.onerror=fail;});
        return video.duration;
      })));
      assert(durations.length===2 && durations.every(duration=>duration>=4 && duration<4.1));
    }
    assert.deepEqual(paths,expected);
  }
  console.log('Offline comparison, history and four lamp originals OK');
} finally {
  await browser?.close();
  await new Promise(r=>server.httpServer.close(r));
}
