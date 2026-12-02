import {expect, it} from 'vitest';
import {BufferGeometry, Float32BufferAttribute, Uint8BufferAttribute} from 'three';
import {washiShell,washiInscription} from '../src/horoscope/scene/desktopMaterials.js';

it('keeps the printed pillar on the paper folds and upright around the front of the lantern',()=>{
  const source = new BufferGeometry();
  const rows=[[-.43,.060],[-.39,.090],[-.34,.112],[-.29,.120],[-.24,.112],[-.19,.090],[-.15,.060]];
  source.setAttribute('position',new Float32BufferAttribute(rows.flatMap(([y,r])=>[r,y,0]),3));
  source.setAttribute('_m2ao',new Uint8BufferAttribute(rows.map(()=>128),1,true));

  const paper=washiShell(source), ink=washiInscription(paper);
  const paperPoints=paper.getAttribute('position'), points=ink.getAttribute('position'), uv=ink.getAttribute('uv');
  // Quantize at a micron to ignore rounding at the matching angular seam.
  const key=(p,i)=>[p.getX(i),p.getY(i),p.getZ(i)].map(x=>Math.round(x*1e6)).join(',');
  const surface=new Set(Array.from({length:paperPoints.count},(_,i)=>key(paperPoints,i)));
  for(let i=0;i<points.count;i++){
    expect(surface.has(key(points,i))).toBe(true);
    expect(points.getZ(i)).toBeLessThan(0);
    if (Math.abs(points.getX(i))>1e-6) expect(Math.sign(uv.getX(i)-.5)).toBe(-Math.sign(points.getX(i)));
    expect(uv.getY(i)).toBeCloseTo(.5+(points.getY(i)+.285)/.16,5);
  }
});
