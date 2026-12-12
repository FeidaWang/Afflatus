// Run with node scripts/horoscope-sky.mjs <source-directory>.
// Download the two upstream files documented in THIRD_PARTY_NOTICES.md
// into that directory first. No network access is required by the site.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { FloatType } from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { sourceUV } from '../src/horoscope/scene/celestial.js';

const scene = 'src/horoscope/scene', assets = 'public/horoscope-scene';
function source(name,sha256) {
  const bytes = readFileSync(join(process.argv[2], name));
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('Unexpected input '+name);
  return bytes;
}

const outlines = JSON.parse(readFileSync(join(scene,'zodiac.json')));
const vertices = new Set(outlines.flat(2).map(p=>p.join()));
const catalog = JSON.parse(source('stars.8.json','e3ec6cde89bae0dde064d91c1edb9ec53c3c40d5c12fdf5d30f9a4de5dbc2143')).features;
const bright=[], faint=[];
for (const {geometry:{coordinates},properties:{mag,bv}} of catalog) {
  const color = bv === '' ? .55 : Number(bv);
  const row = [...coordinates,mag,color];
  // Ship the gate's bright points and every named outline vertex first.
  if (vertices.delete(coordinates.join()) || mag<=4) bright.push(row);
  else faint.push(row);
}
if (vertices.size) throw Error('Missing vertices in catalog');
writeFileSync(join(scene,'brightStars.json'),'[\n'+bright.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
// Quantize the remaining stars to about 20 arcseconds in RA. Sorted records
// let the renderer limit faint stars without altering any bright points.
const bytes = Buffer.alloc(faint.length*6);
faint.sort((a,b)=>a[2]-b[2]).forEach(([ra,dec,mag,color],i)=>{
  bytes.writeUInt16LE(Math.round((ra+180)*65535/360),6*i);
  bytes.writeUInt16LE(Math.round((dec+90)*65535/180),6*i+2);
  bytes[6*i+4] = Math.round(mag*25);
  bytes[6*i+5] = Math.max(0,Math.min(255,Math.round((color+.5)*85)));
});
writeFileSync(join(assets,'xhip.bin'),bytes);

const exr = source('milkyway_2020_8k.exr','361d1961647af073b3b3e4aea4fca85f15b3c9d915e0c8c4befb02520dadd10a');
const {width,height,data} = new EXRLoader().setDataType(FloatType).parse(exr.buffer);
const size = 4096;
const pixels = Buffer.alloc(size*size);
// Azimuthal equidistant hemisphere. The perimeter is below the treetops.
// Compress the brightest regions smoothly, retaining the Galactic bulge
// and the faint dust lanes together in an 8-bit channel.
function luminance(x,y) {
  const at=4*(y*width+(x+width)%width);
  return .21*data[at]+.72*data[at+1]+.07*data[at+2];
}
for(let row=0;row<size;row++)for(let col=0;col<size;col++){
  const x=(col+.5)*2/size-1, z=1-(row+.5)*2/size;
  const radius=Math.hypot(x,z);
  if(radius>1)continue;
  const angle=radius*Math.PI/2, factor=Math.sin(angle)/radius;
  const [u,v]=sourceUV(x*factor,Math.cos(angle),z*factor);
  const px=u*width-.5, py=Math.min(height-1.001,Math.max(0,v*height-.5));
  const i=Math.floor(px), j=Math.floor(py);
  const a=px-i,b=py-j;
  const light=(1-b)*((1-a)*luminance(i,j)+a*luminance(i+1,j))+
    b*((1-a)*luminance(i,j+1)+a*luminance(i+1,j+1));
  const value=Math.sqrt(light);
  pixels[row*size+col]=Math.min(255,Math.round(255*1.48*value/(value+.48)));
}
for (const [width,name,quality] of [[1024,'milky-way',52],[2048,'gaia-2k',80],[4096,'gaia-4k',78]]) {
  const output=await sharp(pixels,{raw:{width:size,height:size,channels:1}})
    .resize(width).webp({quality,effort:5}).toFile(join(assets,name+'.webp'));
  console.log(name,output.size);
}
