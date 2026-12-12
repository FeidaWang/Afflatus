import plates from '../src/horoscope/scene/figureAnchors.json';
import { figureProjection } from '../src/horoscope/scene/figures.js';
import { chartCycles } from '../src/horoscope/scene/cycles.js';
import { computeZiwei } from '../src/lib/ziwei.js';
import { dailyXiu, XIU_REL, xiuRelation } from '../src/lib/xiu.js';
import { describe, expect, it } from 'vitest';
import { computeBazi } from '../src/lib/bazi.js';
import { describeChart } from '../src/horoscope/scene/reading.js';
import { readFileSync } from 'node:fs';
import bright from '../src/horoscope/scene/brightStars.json';
import { projectStar, sourceUV } from '../src/horoscope/scene/celestial.js';
import { decodeStars, nearestSign, projectSign, sights, zodiacHeading, zodiacPosition } from '../src/horoscope/scene/astrolabe.js';
import { focusPose, restingRatio } from '../src/horoscope/scene/explore.js';

function reading(extra={},zh=false) {
  const profile={y:1995,m:1,d:1,hour:null,...extra};
  return describeChart({profile,chart:computeBazi(profile)},(a,b)=>zh?a:b);
}

describe('garden natal sky',()=>{
  it('uses a noon estimate without inventing an ascendant or an hour pillar',()=>{
    const model=reading();
    expect(model.pillars).toHaveLength(3);
    expect(model.markers.map(m=>m.sign)).toEqual([9,9]);
    expect(model.relation).toContain('Conjunction');
    expect(model.estimated).toBe(true);
    expect(reading({lat:31.23,lon:121.47}).markers).toHaveLength(2);
    expect(reading({hour:11}).markers).toHaveLength(2);
  });
  it('uses the entered location and hour and translates the chart',()=>{
    const model=reading({hour:11,lat:31.23,lon:121.47},true);
    expect(model.pillars).toHaveLength(4);
    expect(model.markers[2].label).toContain('上升');
    expect(model.estimated).toBe(false);
    expect(model.signs[model.markers[0].sign]).toBe('摩羯');
    expect(model.relation).toContain('日月');
  });
  it('uses exactly the same projection for NASA pixels and XHIP points',()=>{
    for(const [ra,dec] of bright){
      const point=projectStar(ra,dec);
      const [u,v]=sourceUV(...point);
      expect(u).toBeCloseTo(.5-ra/360,7);
      expect(v).toBeCloseTo(.5+dec/180,7);
    }
  });
  it('connects actual catalog members, with tap priority at overlapping longitudes',()=>{
    const catalog=new Set(bright.map(([ra,dec])=>projectStar(ra,dec).map(x=>x*69).join()));
    for(let i=0;i<12;i++){
      const points=projectSign(i).flat();
      expect(points.length).toBeGreaterThanOrEqual(4);
      expect(nearestSign(sights[i].yaw)).toBe(i);
      for(const p of points){
        expect(catalog.has(p.toArray().join())).toBe(true);
        expect(p.y).toBeGreaterThan(0);
        expect(nearestSign(Math.atan2(-p.x,p.z),Math.asin(p.y/69))).toBe(i);
      }
    }
  });
  it('keeps the compass and camera in sync between uneven stops in either direction',()=>{
    for (let i=0;i<12;i++) {
      expect(zodiacPosition(sights[i].yaw)).toBeCloseTo(i,8);
      for(const fraction of [-.49,-.25,0,.33,.49]){
        const heading=zodiacHeading(i+fraction);
        expect(nearestSign(heading)).toBe(i);
        for(const turns of [-1,0,2])expect(zodiacPosition(heading+turns*2*Math.PI)).toBeCloseTo(i+fraction,8);
      }
    }
  });
  it('crosses the wrap without taking the long way around the dome',()=>{
    for(const i of [5,11]){
      const a=zodiacHeading(i), mid=zodiacHeading(i+.5), b=zodiacHeading(i+1);
      const delta=Math.atan2(Math.sin(b-a),Math.cos(b-a));
      expect(mid-a).toBeCloseTo(delta/2,8);
      expect(zodiacPosition(mid-.001*Math.sign(delta))).toBeCloseTo(i+.5,2);
      expect(zodiacPosition(mid+.001*Math.sign(delta))).toBeCloseTo(i===11 ? -.5 : i+.5,2);
    }
  });
  it('keeps the faint catalog separate and drops stars below the dome',()=>{
    const bytes=readFileSync('public/horoscope-scene/xhip.bin');
    expect(bytes.length/6+bright.length).toBe(41411);
    const stars=decodeStars(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
    expect(stars.length).toBeGreaterThan(30000);
    expect(stars.every(([p,mag,bv])=>p.y>0 && mag>=4 && mag<=8 && Number.isFinite(bv))).toBe(true);
    expect(()=>decodeStars(new ArrayBuffer(5))).toThrow();
  });
  it('uses native sky density after movement with a cap on very large screens',()=>{
    expect(restingRatio(1280,720,2,true,false)).toBe(1.5);
    expect(restingRatio(1280,720,2,true,true)).toBe(2);
    expect(restingRatio(390,844,2,false,true)).toBe(2);
    expect(restingRatio(1920,1080,3,true,true)**2*1920*1080).toBeCloseTo(5_500_000);
  });
  it('takes the short route across Pisces and Aries and resets the lens on arrival',()=>{
    const gap=sights[0].yaw-sights[11].yaw;
    expect(focusPose('sky',0,11,0).yaw).toBeCloseTo(gap);
    expect(focusPose('sky',11,0,0).yaw).toBeCloseTo(-gap);
    expect(focusPose('pond',0,0,0)).toMatchObject({progress:2,zoom:1});
    for(const place of ['gate','pond','maple','lamps','sky']){
      const yaw=5*Math.PI+.3;
      expect(Math.abs(focusPose(place,1,2,yaw).yaw-yaw)).toBeLessThanOrEqual(Math.PI);
    }
  });
});

describe('registered sky illustrations and calendar layers',()=>{
  const me={y:1998,m:11,d:15,hour:11},other={y:1994,m:4,d:8};
  const cn=zh=>zh;
  it('registers all 36 reference points on the sky and keeps north up and east left',()=>{
    expect(plates).toHaveLength(12);
    for(const [i,{size,file,points}] of plates.entries()){
      expect(points).toHaveLength(3);
      const image=readFileSync('public/horoscope-scene/figures/'+file);
      expect(image.readUInt32BE(16)).toBe(size);
      expect(image.readUInt32BE(20)).toBe(size);
      const sample=figureProjection(i);
      for(const [x,y,ra,dec] of points){
        const xyz=sample(x/size,y/size).toArray();
        projectStar(ra,dec).forEach((val,k)=>expect(xyz[k]).toBeCloseTo(val,9));
      }
    }
    expect(projectStar(0,10)[1]).toBeGreaterThan(projectStar(0,0)[1]);
    expect(projectStar(10,0)[0]).toBeGreaterThan(0);
  });
  it('keeps the natal palaces fixed while advancing the annual branch',()=>{
    const c=chartCycles(me,null,cn), z=computeZiwei(me);
    expect(c.life).toBe(z.ming);
    expect(c.body).toBe(z.shen);
    expect(c.palaces.flatMap(p=>p.stars)).toHaveLength(14);
    expect(c.palaces[c.life].name).toBe('命宫');
    expect(c.year(2026)).toMatchObject({annual:6,index:z.ming});
    expect(c.year(2027,9)).toMatchObject({annual:7,index:9,trine1:1,trine2:5,opposing:3});
    expect(c.year(2038).annual).toBe(6);
  });
  it('uses the 28-day civil cycle separately from the two directional natal relations',()=>{
    const c=chartCycles(me,other,cn);
    expect(c.dailyNames).toHaveLength(28);
    expect(c.names).toHaveLength(27);
    expect(c.names).not.toContain('牛');
    const day=c.day(0,'2026-12-31'),next=c.day(1,'2026-12-31');
    expect(next.date).toBe('2027-01-01');
    expect(next.daily).toBe(dailyXiu(2027,1,1));
    expect(c.day(28,day.date).daily).toBe(day.daily);
    expect(next.phase).not.toBe(day.phase);
    expect(c.pair()).toEqual({from:XIU_REL[xiuRelation(c.natal,c.companion)].zh,to:XIU_REL[xiuRelation(c.companion,c.natal)].zh});
    expect(c.pair(c.natal)).toEqual({from:'命',to:'命'});
  });
  it('does not invent an hour, a second person or an out-of-range lunar date',()=>{
    const c=chartCycles(other,null,cn);
    expect(c.year(2026)).toBeNull();
    expect(c.pair()).toBeNull();
    expect(chartCycles({y:1900,m:1,d:1,hour:0},null,cn).natal).toBeNull();
  });
});
