import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createServer } from 'vite';
import { transformLocalizedDocument } from './localize-site.mjs';
import { findRouteByPath } from '../src/config/siteManifest.js';

const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({ options: {
  output: { type: 'string' },
  stage: { type: 'string', default: 'M6.3' },
  'compare-to': { type: 'string' },
  benchmark: { type: 'boolean', default: false },
  details: { type: 'boolean', default: false },
  videos: { type: 'boolean', default: false },
} });
if (!/^M\d+(?:\.\d+)?$/.test(values.stage)) throw Error('Use a stage such as M0 or M1');
const compare = join(root, 'docs/horoscope-scene/compare');
const output = values.output ? resolve(values.output) : join(compare, values.stage);
const previous = values['compare-to'] && resolve(values['compare-to']);
if (previous === output) throw Error('Choose two different capture directories');
const route = '/zh/horoscope.html';
const shots = { gate: 'opening', eaves: 'form', rise: 'sky' };
const localized = transformLocalizedDocument(await readFile(join(root, 'horoscope.html'), 'utf8'),
  findRouteByPath('/horoscope.html'), 'zh');
const server = await createServer({
  root, mode: 'scene-capture', logLevel: 'warn',
  server: { host: '127.0.0.1', port: 0, hmr: false, open: false },
  plugins: [{
    name: 'local-chinese-horoscope-preview',
    configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (req.url.split('?')[0] !== route) return next();
        try {
          const html = await vite.transformIndexHtml('/horoscope.html', localized);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        } catch (error) { next(error); }
      });
    },
  }],
});
async function comparePixels(file) {
  const decode = async dir => {
    const { data, info } = await sharp(join(dir, file)).toColourspace('srgb').removeAlpha()
      .raw().toBuffer({ resolveWithObject: true });
    if (info.width !== 1920 || info.height !== 1080 || info.channels !== 3) throw Error('Unexpected size: ' + file);
    return data;
  };
  const [a, b] = await Promise.all([decode(output), decode(previous)]);
  let changed = 0, sum = 0, max = 0;
  for (let i = 0; i < a.length; i += 3) {
    const r = Math.abs(a[i] - b[i]);
    const g = Math.abs(a[i+1] - b[i+1]);
    const blue = Math.abs(a[i+2] - b[i+2]);
    if (r || g || blue) changed++;
    sum += r + g + blue;
    max = Math.max(max, r, g, blue);
  }
  return { pixels: a.length/3, changed, meanAbsoluteError: sum/a.length, maxChannelError: max };
}

let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  // Playwright's own Chromium and throwaway profile. No system-channel fallback.
  browser = await chromium.launch({ channel: 'chromium',
    args: ['--force-color-profile=srgb', '--disable-background-networking'] });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1,
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await context.route(/^https?:/, request => new URL(request.request().url()).origin === origin
    ? request.continue() : request.abort());
  const page = await context.newPage();
  const pageErrors = [];
  page.on('console', msg => {
    if (['error', 'warning'].includes(msg.type())) console.warn(msg.text());
    if (/Shader Error|GL_INVALID|GL_FRAMEBUFFER/.test(msg.text())) pageErrors.push(msg.text());
  });
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(origin + route + '?fx=scene', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.hoshimiCapture && document.querySelector('.garden-world canvas.ready'),
    null, { timeout: 90000 });
  await mkdir(output, { recursive: true });
  async function jump(name) {
    await page.evaluate(name => window.hoshimiCapture.jump(name), name);
    await page.locator('#starGarden[data-shot="' + shots[name] + '"] canvas.ready').waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.hoshimiCapture.draw();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  }
  if (!values.output && ['M0','M1','M2','M3','M4','M5','M6','M6.1','M6.2'].includes(values.stage)) {
    throw Error('Use the original stage commit to replace a historical capture');
  }
  const reviewStage = ['M6.2','M6.3'].includes(values.stage);
  const baking = ['M2','M3','M4','M5','M6','M6.1','M6.2','M6.3'].includes(values.stage);
  async function lights(weights, fixed) {
    await page.evaluate(async ([w,f]) => {
      window.hoshimiCapture.lights(w,f);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, [weights,fixed]);
  }
  async function screenshot(file) {
    const png=await page.evaluate(()=>{
      window.hoshimiCapture.draw();
      return document.querySelector('.garden-world canvas').toDataURL('image/png').split(',')[1];
    });
    const bytes=Buffer.from(png,'base64');
    if(file) await writeFile(join(output,file),bytes);
    return bytes;
  }
  const sceneStats = {};
  for (const name of Object.keys(shots)) {
    await jump(name);
    if (baking) {
      await lights([0,0,0,0],0);
      await screenshot(name+'-off-web.png');
      await lights([1,1,1,1],1);
    }
    sceneStats[name] = await page.evaluate(() => window.hoshimiCapture.metrics());
    if (values.stage === 'M0' && !values.output && sceneStats[name].tier === 'desktop') throw Error('M0 baseline belongs to the original web assets');
    if (values.stage !== 'M0' && sceneStats[name].tier !== 'desktop') throw Error('Expected desktop assets');
    await screenshot(name+'-web.png');
    if (reviewStage) {
      sceneStats[name].passes=await page.evaluate(()=>window.hoshimiCapture.passes());
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.evaluate(()=>window.hoshimiCapture.foliage({time:1.3}));
      await screenshot(name+'-wind.png');
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    console.log('Captured', name);
    if (previous) console.log(await comparePixels(name + '-web.png'));
  }
  if (baking) {
    await jump('eaves');
    const halfFrames = [];
    for (let i=0; i<4; i++) {
      const weights = [0,0,0,0];
      weights[i] = .5;
      await lights(weights,0);
      halfFrames.push(await screenshot());
      weights[i] = 1;
      await lights(weights,0);
      await screenshot('eaves-lamp'+(i+1)+'-web.png');
    }
    // Fascia above the papers, boards below the sill, and a ground patch from
    // a supplementary camera looking under the rail. Exclude all emitting bulbs.
    const regions = {fascia:{left:825,top:345,width:800,height:66},
      boards:{left:863,top:856,width:770,height:100}};
    const rgb = (frame,region) => sharp(frame).extract(region).removeAlpha().raw().toBuffer();
    async function measure(off,half,on,region) {
      const [a,b,c] = await Promise.all([off,half,on].map(f=>rgb(f,region)));
      let midSum=0,fullSum=0, monotonic=0, active=0,peak=0;
      for (let i=0;i<a.length;i+=3) {
        const luma = v => .2126*v[i]+.7152*v[i+1]+.0722*v[i+2];
        const mid=luma(b)-luma(a), full=luma(c)-luma(a);
        midSum+=mid; fullSum+=full; peak=Math.max(peak,full);
        if (full>=1) {active++; if(mid>=-.5 && mid<=full+.5)monotonic++;}
      }
      const pixels=a.length/3;
      return {pixels, active, meanHalf:midSum/pixels, meanFull:fullSum/pixels,peak,
        monotonicFraction:active ? monotonic/active : null};
    }
    const targetRegions = {
      gate:{moss:[1095,818,200,110],torii:[1577,550,45,82],boulders:[1104,679,36,21],stones:[1028,677,160,80]},
      eaves:{paper:[978,452,61,77],window:[1068,595,176,145],ground:[1734,926,176,145],crown3:[960,0,320,270],crown4:[1280,0,320,270],crown5:[1600,0,320,270],wood:[809,564,140,100],lowerBoards:[1000,870,340,90],roof:[736,103,200,110]},
      rise:{sky:[680,90,180,100]},
    };
    const targetMeans = {};
    for (const [shot,patches] of Object.entries(targetRegions)) {
      for (const [name,[left,top,width,height]] of Object.entries(patches)) {
        const patch = {left,top,width,height};
        const entry = {patch};
        for (const state of ['on','off']) {
          for (const [stage,file] of [['M0',join(compare,'M0',shot+'-'+state+'.png')],
            [values.stage,join(output,shot+(state==='off' ? '-off' : '')+'-web.png')]]) {
            const v = await sharp(file).extract(patch).toColourspace('srgb').removeAlpha().raw().toBuffer();
            let sum=0;
            for(let i=0;i<v.length;i+=3)sum+=.2126*v[i]+.7152*v[i+1]+.0722*v[i+2];
            entry[stage+'_'+state]=+(sum/(v.length/3)).toFixed(2);
          }
        }
        targetMeans[shot+'_'+name]=entry;
      }
    }
    await writeFile(join(output,'reference-luma.json'),JSON.stringify(targetMeans,null,2)+'\n');
    if (reviewStage) {
      for (const [name,patch] of Object.entries(targetMeans)) {
        if(name==='rise_sky') continue; // The chart's night sky and the Cycles dusk sky have different targets.
        const tolerance=name.startsWith('eaves_crown')?.15:.10;
        for(const state of ['on','off']){
          const reference=patch['M0_'+state], measured=patch[values.stage+'_'+state];
          assert(Math.abs(measured-reference)<=reference*tolerance,name+' '+state+' outside Cycles tolerance');
        }
      }
    }
    const results = [];
    for (let i=0;i<4;i++) {
      const entry={lamp:i+1};
      for (const [name,region] of Object.entries(regions)) {
        entry[name]=await measure(join(output,'eaves-off-web.png'),halfFrames[i],
          join(output,'eaves-lamp'+(i+1)+'-web.png'),region);
      }
      results.push(entry);
    }
    await page.evaluate(() => window.hoshimiCapture.ground(true));
    await lights([0,0,0,0],0);
    const groundOff = await screenshot();
    const groundRegion = {left:640,top:470,width:1024,height:480};
    for (let i=0;i<4;i++) {
      const w=[0,0,0,0]; w[i]=.5;
      await lights(w,0); const half=await screenshot();
      w[i]=1; await lights(w,0); const full=await screenshot();
      results[i].ground=await measure(groundOff,half,full,groundRegion);
    }
    await page.evaluate(() => window.hoshimiCapture.ground(false));
    await lights([1,1,1,1],1);
    for (const entry of results) for (const region of ['fascia','boards','ground']) {
      const sample = entry[region];
      assert(sample.meanFull > sample.meanHalf && sample.meanHalf > 0 && sample.monotonicFraction > .98,
        'Missing monotonic surface response for lamp '+entry.lamp+' on '+region);
    }
    // Only baked receivers remain visible for this A/B. The monochrome sky behind
    // them and the stationary form are identical in the two exposures.
    await page.evaluate(() => window.hoshimiCapture.sunAudit(true,0));
    const noSun = await sharp(await screenshot()).removeAlpha().raw().toBuffer();
    await page.evaluate(() => window.hoshimiCapture.sunAudit(true,8));
    const strongSun = await sharp(await screenshot()).removeAlpha().raw().toBuffer();
    assert(noSun.equals(strongSun),'Runtime sun still affects baked receivers');
    await page.evaluate(() => window.hoshimiCapture.sunAudit(false));
    await writeFile(join(output,'lamp-response.json'),JSON.stringify({regions,groundRegion,results,
      runtimeSun:{intensities:[0,8],changedPixels:0}},null,2)+'\n');

    // Exercise the real birth fields. Date confirmation staggers three fades,
    // while changing or clearing the hour must leave those three lamps alone.
    await page.locator('#bDate').fill('');
    const details = page.locator('#birthDetails');
    if (!await details.evaluate(el => el.open)) await details.locator('summary').click();
    await page.locator('#bHour').selectOption('');
    const waitLights = values => page.waitForFunction(v =>
      window.hoshimiCapture.metrics().lights.every((x,i)=>x===v[i]),values);
    await waitLights([0,0,0,0]);
    async function startTrace() {
      await page.evaluate(() => {
        window.lampTrace = [];
        function sample(t) {
          window.lampTrace.push([t,...window.hoshimiCapture.metrics().lights]);
          if(t-window.lampTrace[0][0]<900)requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
    }
    async function finishTrace(values) {
      await waitLights(values);
      await page.waitForFunction(() => window.lampTrace.length>1 &&
        window.lampTrace.at(-1)[0]-window.lampTrace[0][0]>=900);
      return page.evaluate(() => window.lampTrace);
    }
    await startTrace(); await page.locator('#bDate').fill('1995-01-01');
    const dateFrames = await finishTrace([1,1,1,0]);
    const half = [1,2,3].map(i=>dateFrames.find(row=>row[i]>=.5)[0]);
    assert(half[0]<half[1] && half[1]<half[2] && dateFrames.every(row=>row[4]===0));
    await startTrace(); await page.locator('#bHour').selectOption('11');
    const hourFrames = await finishTrace([1,1,1,1]);
    assert(hourFrames.every(row=>row.slice(1,4).every(x=>x===1)));
    assert(hourFrames.some(row=>row[4]>0 && row[4]<1));
    await page.locator('#bHour').selectOption('');
    await waitLights([1,1,1,0]);
    await writeFile(join(output,'birth-input.json'),JSON.stringify({
      validDateUnknownHour:[1,1,1,0],knownHour:[1,1,1,1],clearedHour:[1,1,1,0],
      dateHalfBrightnessDelayMs:half.map(v=>Math.round(v-half[0])),
      hourIntermediateFrames:hourFrames.filter(row=>row[4]>0 && row[4]<1).length,
    },null,2)+'\n');
    await details.locator('summary').click();
  }
  if (reviewStage) {
    const {auditReview} = await import('./horoscope-desktop/review-audit.mjs');
    await auditReview({page,output,compare,jump,lights,screenshot});
    if(values.stage==='M6.3'){
      const {auditCanopyBank}=await import('./horoscope-desktop/canopy-bank-audit.mjs');
      await auditCanopyBank({page,output,compare,jump,lights,screenshot});
    }
  }
  if (values.stage === 'M6.1') {
    const { auditLantern } = await import('./horoscope-desktop/lantern-audit.mjs');
    await auditLantern({output,compare,page,jump,lights,screenshot});
  }
  if (values.stage === 'M6') {
    const { auditLighting } = await import('./horoscope-desktop/lighting-audit.mjs');
    await auditLighting({page,output,compare,jump,lights,screenshot,videos:values.videos});
  }
  if (values.stage === 'M5') {
    const { auditFoliage } = await import('./horoscope-desktop/foliage-audit.mjs');
    await auditFoliage({page,output,compare,jump,lights,screenshot,videos:values.videos});
  }
  if (values.stage === 'M4') {
    const { auditMaterials } = await import('./horoscope-desktop/material-audit.mjs');
    await auditMaterials({page,output,compare,jump,lights,screenshot});
  }
  if (values.stage === 'M3') {
    const { auditEnvironment } = await import('./horoscope-desktop/environment-audit.mjs');
    await auditEnvironment({page,output,jump,lights,screenshot});
  }
  if (!values.output) {
    for (const name of Object.keys(shots)) {
      const reference = join(compare, 'M0', name + '-on.png');
      await sharp({ create: { width: 3840, height: 1080, channels: 3, background: '#191a19' } })
        .composite([
          { input: reference, left: 0, top: 0 },
          { input: join(output, name + '-web.png'), left: 1920, top: 0 },
        ])
        .jpeg({ quality: 94, chromaSubsampling: '4:4:4' })
        .toFile(join(output, name + '-pair.jpg'));
    }
    const stages = [];
    for (const entry of await readdir(compare, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^M\d+(?:\.\d+)?$/.test(entry.name)) continue;
      const images = Object.keys(shots).map(name => access(join(compare, entry.name, name + '-web.png')));
      if ((await Promise.allSettled(images)).every(result => result.status === 'fulfilled')) stages.push(entry.name);
    }
    stages.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    await writeFile(join(compare, 'stages.js'), 'window.hoshimiStages = ' + JSON.stringify(stages) + ';\n');
  }
  if (values.details) {
    const patches = {
      gate: [[1474,540],[1028,677],[1095,818]],
      eaves: [[736,103],[809,564],[959,423]],
      rise: [[785,411],[908,609],[1374,866]],
    };
    for (const [shot, regions] of Object.entries(patches)) {
      const sources = [join(compare,'M0',shot+'-on.png'),join(output,shot+'-web.png')];
      const tiles = [];
      for (const [row,[left,top]] of regions.entries()) {
        for (const [col,source] of sources.entries()) {
          const input = await sharp(source).extract({left,top,width:200,height:110})
            .resize(400,220,{kernel:'nearest'}).toColourspace('srgb').png().toBuffer();
          tiles.push({input,left:col*402,top:row*222});
        }
      }
      await sharp({create:{width:802,height:664,channels:3,background:'#77736b'}})
        .composite(tiles).png().toFile(join(output,shot+'-200.png'));
    }
  }
  if (values.benchmark) {
    await page.setViewportSize({ width: 1440, height: 900 });
    const stats = { browser: browser.version(), capture1920: sceneStats, viewport: [1440, 900], dpr: 1, shots: {} };
    stats.renderer = await page.evaluate(() => {
      const gl = document.querySelector('.garden-world canvas').getContext('webgl2');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
    const frameTimes = (freshMirror=false,animated=false) => page.evaluate(async ([force,wind]) => {
      const times = [];
      for (let i = 0; i <= 150; i++) {
        const t = await new Promise(requestAnimationFrame);
        if(wind)window.hoshimiCapture.foliage({time:t*.001});
        else window.hoshimiCapture.draw(force);
        if (i >= 30) times.push(t);
      }
      const intervals = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
      const percentile = q => +intervals[Math.ceil(q * intervals.length) - 1].toFixed(2);
      return { frames: intervals.length, medianMs: percentile(.5), p95Ms: percentile(.95) };
    },[freshMirror,animated]);
    for (const name of Object.keys(shots)) {
      await jump(name);
      if (baking) await lights([1,1,1,1],1);
      stats.shots[name] = await frameTimes();
    }
    if (values.stage === 'M4') {
      await jump('gate'); await lights([1,1,1,1],1);
      await page.evaluate(()=>window.hoshimiCapture.materialView('pond'));
      stats.pond = {cached:await frameTimes(), refreshedEveryFrame:await frameTimes(true)};
    }
    if(['M5','M6','M6.1','M6.2','M6.3'].includes(values.stage)){
      await page.emulateMedia({reducedMotion:'no-preference'});
      stats.animated={};
      for(const name of Object.keys(shots)){
        await jump(name);await lights([1,1,1,1],1);
        const counters = () => page.evaluate(()=>window.hoshimiCapture.metrics().shadows);
        const start=values.stage!=='M5' ? await counters() : null;
        stats.animated[name]=await frameTimes(false,true);
        if (start) {
          const end = await counters();
          stats.animated[name].shadowUpdates = {sky:end.sky.updates-start.sky.updates,key:end.key.updates-start.key.updates};
          await page.evaluate(()=>window.hoshimiCapture.m6({shadow:'off'}));
          stats.noDynamicShadows ??= {};
          stats.noDynamicShadows[name] = await frameTimes(false,true);
          await page.evaluate(()=>window.hoshimiCapture.m6());
        }
      }
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    console.log(stats);
    await writeFile(join(output, 'frame-times.json'), JSON.stringify(stats, null, 2) + '\n');
    if(reviewStage)for(const [name,shot] of Object.entries(sceneStats)) {
      assert(shot.passes.main<=1_200_000,name+' main pass exceeds 1.2M triangles');
    }
  }
  assert.deepEqual(pageErrors,[]);
} finally {
  await browser?.close();
  await server.close();
}
