import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createServer } from 'vite';
import { transformLocalizedDocument } from './localize-site.mjs';
import { findRouteByPath } from '../src/config/siteManifest.js';

const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({ options: {
  output: { type: 'string' },
  stage: { type: 'string', default: 'M1' },
  'compare-to': { type: 'string' },
  benchmark: { type: 'boolean', default: false },
  details: { type: 'boolean', default: false },
} });
if (!/^M\d+$/.test(values.stage)) throw Error('Use a stage such as M0 or M1');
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
  page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) console.warn(msg.text()); });
  page.on('pageerror', error => console.error(error.message));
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
  const sceneStats = {};
  for (const name of Object.keys(shots)) {
    await jump(name);
    sceneStats[name] = await page.evaluate(() => window.hoshimiCapture.metrics());
    if (values.stage === 'M0' && !values.output && sceneStats[name].tier === 'desktop') throw Error('M0 baseline belongs to the original web assets');
    if (values.stage !== 'M0' && sceneStats[name].tier !== 'desktop') throw Error('Expected desktop assets');
    await page.screenshot({ path: join(output, name + '-web.png'), animations: 'disabled', caret: 'hide' });
    console.log('Captured', name);
    if (previous) console.log(await comparePixels(name + '-web.png'));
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
      if (!entry.isDirectory() || !/^M\d+$/.test(entry.name)) continue;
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
    for (const name of Object.keys(shots)) {
      await jump(name);
      stats.shots[name] = await page.evaluate(async () => {
        const times = [];
        for (let i = 0; i <= 150; i++) {
          const t = await new Promise(requestAnimationFrame);
          window.hoshimiCapture.draw();
          if (i >= 30) times.push(t);
        }
        const intervals = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
        const percentile = q => +intervals[Math.ceil(q * intervals.length) - 1].toFixed(2);
        return { frames: intervals.length, medianMs: percentile(.5), p95Ms: percentile(.95) };
      });
    }
    console.log(stats);
    await writeFile(join(output, 'frame-times.json'), JSON.stringify(stats, null, 2) + '\n');
  }
} finally {
  await browser?.close();
  await server.close();
}
