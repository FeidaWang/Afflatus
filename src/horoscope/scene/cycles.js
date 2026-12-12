// Calendar layers are symbolic dials. Their ring divisions are independent
// of the catalogue directions in the celestial sphere.
import { computeZiwei, ZW_STARS_ZH, JU_ZH } from '../../lib/ziwei.js';
import { computeZiweiDeep, sanFangSiZheng, liunianZiweiPalace } from '../../lib/ziweiDeep.js';
import { solarToLunar } from '../../lib/lunar.js';
import { dailyXiu, natalXiu, xiuRelation, XIU27_ZH, XIU28_ZH, XIU_REL } from '../../lib/xiu.js';
import { cstToJD, sunLongitude, moonLongitude } from '../../lib/astro.js';
import { localDay, shiftDay } from '../../lib/dailyJournal.js';

const starNames=['Ziwei','Tianji','Sun','Wuqu','Tiantong','Lianzhen','Tianfu','Moon','Tanlang','Jumen','Tianxiang','Tianliang','Qisha','Pojun'];
const mansionNames=['Jiao','Kang','Di','Fang','Xin','Wei','Ji','Dou','Niu','Nü','Xu','Wei','Shi','Bi','Kui','Lou','Wei','Mao','Bi','Zi','Shen','Jing','Gui','Liu','Xing','Zhang','Yi','Zhen'];
function mansion(profile){
  if(!profile)return null;
  const l=solarToLunar(profile.y,profile.m,profile.d);
  return l ? natalXiu(l.lMonth,l.lDay) : null;
}

export function chartCycles(profile,other,t){
  const z=computeZiwei(profile);
  const deep=z && computeZiweiDeep(z,profile.gender);
  const natal=mansion(profile), companion=mansion(other);
  const palaceName=p=>t(p.name,p.nameEn);
  const birth=sunLongitude(cstToJD(profile.y,profile.m,profile.d,profile.hour));
  const monthName=(name)=>t(name+'宿',mansionNames[XIU28_ZH.indexOf(name)]+' · '+name);
  const direction=(from,to)=>{
    const r=XIU_REL[xiuRelation(from,to)];
    return t(r.zh,r.en);
  };
  return {
    natal,companion, names:XIU27_ZH, dailyNames:XIU28_ZH, monthName,
    life:z?.ming, body:z?.shen, ju:z && JU_ZH[z.ju],
    palaces:z?.palaces.map(p=>({
      name:palaceName(p),stem:z.gzOfPalace(p.branch),
      stars:p.stars.map(i=>t(ZW_STARS_ZH[i],starNames[i])),
    })),
    year(year,target){
      if(!deep)return null;
      const annual=liunianZiweiPalace(deep,year);
      const index=target ?? z.ming;
      const {trine1,trine2,opposing}=sanFangSiZheng(deep.palaces,index);
      return {year,index,annual:annual.branch,trine1,trine2,opposing};
    },
    day(offset=0,reference=localDay()){
      const date=shiftDay(reference,offset), [y,m,d]=date.split('-').map(Number);
      const jd=cstToJD(y,m,d,12),moon=moonLongitude(jd);
      return {date,daily:dailyXiu(y,m,d),phase:((moon-sunLongitude(jd)+360)%360)/360,
        yaw:(moon-birth)*Math.PI/180};
    },
    pair(index=companion){
      if(natal==null || index==null)return null;
      return {from:direction(natal,index),to:direction(index,natal)};
    }
  };
}
