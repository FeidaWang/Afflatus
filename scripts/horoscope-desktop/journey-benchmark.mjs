import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {chromium} from 'playwright';
import {preview} from 'vite';

const file=resolve(process.argv[2]);
const server=await preview({logLevel:'error',preview:{host:'127.0.0.1',port:0}});
const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({channel:'chromium',args:['--disable-background-networking']});
const result={};
try {
  for(const dpr of [1,2]) {
    const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:dpr,
      locale:'zh-CN',serviceWorkers:'block',reducedMotion:'no-preference'});
    await context.route(/^https?:/,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(/Shader Error|GL_INVALID/.test(m.text()))errors.push(m.text());});
    await page.goto(origin+'/zh/horoscope.html?fx=scene');
    await page.locator('canvas.ready[data-tier=desktop]').waitFor({timeout:90000});
    await page.waitForFunction(()=>document.querySelector('#gardenSkip').hidden);
    // Count actual default-framebuffer clears while parked. Only observe this
    // in the idle test; leave the GL calls untouched during measured flights.
    const idle=await page.evaluate(async()=>{
      const canvas=document.querySelector('.garden-world canvas'),gl=canvas.getContext('webgl2');
      const clear=gl.clear;let draws=0;
      gl.clear=function(mask){
        if((mask&gl.COLOR_BUFFER_BIT) && gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)===null)draws++;
        return clear.call(this,mask);
      };
      const start=performance.now();
      try {await new Promise(r=>setTimeout(r,2000));} finally {delete gl.clear;}
      return +(1000*draws/(performance.now()-start)).toFixed(1);
    });
    async function flight(button,shot) {
      return page.evaluate(async ([selector,shot])=>{
        const c=document.querySelector('.garden-world canvas'),skip=document.querySelector('#gardenSkip');
        const before=[c.width,c.height],times=[],milestones=[];
        const begin=performance.now();
        const observer=new MutationObserver(()=>milestones.push([document.querySelector('#starGarden').dataset.shot,+(performance.now()-begin).toFixed(1)]));
        observer.observe(document.querySelector('#starGarden'),{attributes:true,attributeFilter:['data-shot']});
        // Start on the refresh immediately preceding the real DOM action.
        const now=()=>new Promise(requestAnimationFrame);
        times.push(await now());
        document.querySelector(selector).click();
        do {
          times.push(await now());
          if(times.at(-1)-times[0]>15000)throw Error('Journey did not arrive');
        } while(!skip.hidden || document.querySelector('#starGarden').dataset.shot!==shot);
        observer.disconnect();
        const intervals=times.slice(1).map((v,i)=>+(v-times[i]).toFixed(2));
        const sorted=[...intervals].sort((a,b)=>a-b);
        return {milestones,before,after:[c.width,c.height],frames:sorted.length,p95:sorted[Math.ceil(.95*sorted.length)-1],
          max:sorted.at(-1),over34:sorted.filter(t=>t>34).length,intervals};
      },[button,shot]);
    }
    const approach=await flight('#gardenStart','form');
    await page.locator('#bDate').fill('1995-01-01');
    await page.locator('#birthDetails summary').click();
    await page.locator('#bHour').selectOption('11');await page.waitForTimeout(900);
    const rise=await flight('#birthForm [type=submit]','sky');
    assert.deepEqual(errors,[]);
    result['dpr'+dpr]={idleDrawsPerSecond:idle,approach,rise};
    console.log(dpr,idle,[approach,rise].map(({p95,max,over34})=>({p95,max,over34})));
    await context.close();
  }
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,JSON.stringify(result,null,2)+'\n');
  for(const name of ['approach','rise']){
    const flight=result.dpr2[name];
    assert(flight.p95<=16.7 && flight.over34===0,'DPR 2 '+name+' missed the frame target; see '+file);
  }
} finally {await browser.close();await new Promise(r=>server.httpServer.close(r));}
