import { chartCycles } from './cycles.js';
import { pillarName, ZODIAC_ZH, ZODIAC_EN } from '../../lib/bazi.js';
import { ascendant, aspectBetween, ASPECT_T, cstToJD, degInSign, moonLongitude, signOf, sunLongitude } from '../../lib/astro.js';

export function describeChart({profile, chart, other}, t) {
  const labels = [t('年柱','Year'), t('月柱','Month'), t('日柱','Day'), t('时柱','Hour')];
  const pillars = [chart.year, chart.month, chart.day, chart.hour]
    .filter(Boolean).map((pillar,i) => ({label:labels[i],name:pillarName(pillar)}));
  const jd = cstToJD(profile.y, profile.m, profile.d, profile.hour);
  const markers = [
    {name:t('太阳','Sun'), symbol:'☉︎', longitude:sunLongitude(jd), color:'#ffce7e'},
    {name:t('月亮','Moon'), symbol:'☾︎', longitude:moonLongitude(jd), color:'#c3dfed'},
  ];
  if (profile.hour != null && Number.isFinite(profile.lat) && Number.isFinite(profile.lon)) {
    markers.push({name:t('上升','Ascendant'),symbol:'AC',longitude:ascendant(jd,profile.lat,profile.lon),color:'#a2c7ae'});
  }
  const signs = t(ZODIAC_ZH,ZODIAC_EN);
  for (const marker of markers) {
    marker.sign = signOf(marker.longitude);
    marker.degree = Math.floor(degInSign(marker.longitude)) + '°';
    marker.label = marker.name + ' · ' + signs[marker.sign] + ' ' + marker.degree;
  }
  const caption = markers.map(m=>m.label).join('　');
  const [sun, moon] = markers;
  const aspect = aspectBetween(sun.longitude,moon.longitude);
  const separation = Math.round(Math.abs(((moon.longitude-sun.longitude+540)%360)-180));
  const relation = t('日月','Sun & Moon') + ' · ' + separation + '°' +
    (aspect ? ' · ' + t(ASPECT_T[aspect.key].zh,ASPECT_T[aspect.key].en) : '');
  return {cycles:chartCycles(profile,other,t), pillars, markers, signs, relation, estimated:profile.hour == null, caption:caption + (profile.hour == null ? t('（时辰未知，按正午估算）',' (unknown hour, noon estimate)') : '')};
}
