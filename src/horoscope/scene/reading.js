import { pillarName, ZODIAC_ZH, ZODIAC_EN } from '../../lib/bazi.js';
import { ascendant, cstToJD, moonLongitude, signOf, sunLongitude } from '../../lib/astro.js';

export function describeChart({profile, chart}, t) {
  const labels = [t('年柱','Year'), t('月柱','Month'), t('日柱','Day'), t('时柱','Hour')];
  const pillars = [chart.year, chart.month, chart.day, chart.hour]
    .filter(Boolean).map((pillar,i) => ({label:labels[i],name:pillarName(pillar)}));
  const jd = cstToJD(profile.y, profile.m, profile.d, profile.hour);
  const markers = [
    {name:t('太阳','Sun'), symbol:'☉', longitude:sunLongitude(jd), color:'#ffce7e'},
    {name:t('月亮','Moon'), symbol:'☾', longitude:moonLongitude(jd), color:'#c3dfed'},
  ];
  if (profile.hour != null && Number.isFinite(profile.lat) && Number.isFinite(profile.lon)) {
    markers.push({name:t('上升','Ascendant'),symbol:'AC',longitude:ascendant(jd,profile.lat,profile.lon),color:'#a2c7ae'});
  }
  const signs = t(ZODIAC_ZH,ZODIAC_EN);
  const caption = markers.map(m=>m.name + ' · ' + signs[signOf(m.longitude)]).join('　');
  return {pillars, markers, caption:caption + (profile.hour == null ? t('（时辰未知，按正午估算）',' (unknown hour, noon estimate)') : '')};
}
