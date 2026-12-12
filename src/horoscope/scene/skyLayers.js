import { bendingRail } from '../bendingRail.js';
import { mountSkyDial } from './skyDial.js';

// Thin single-colour marks avoid emoji substitution on mobile platforms.
const marks=[
  'M12 21C12 7 9 3 6 3S1 9 6 11 M12 21C12 7 15 3 18 3S23 9 18 11',
  'M4 3Q12 14 20 3 M12 8a6.5 6.5 0 1 1 0 13 6.5 6.5 0 1 1 0-13',
  'M4 3Q12 6 20 3M4 21Q12 18 20 21M8 5V19M16 5V19',
  'M2 11Q6 2 20 6M22 13Q18 22 4 18M7 7a3 3 0 1 1 0 6 3 3 0 1 1 0-6M17 11a3 3 0 1 1 0 6 3 3 0 1 1 0-6',
  'M7 12a4 4 0 1 1-.01 0C4 1 18-1 17 8c-.2 5-7 12-1 13q3 1 5-3',
  'M2 4q3 0 3 4v9M5 8q5-9 5 0v9M10 8q5-9 5 0v6q0 5 6 7M15 13q8-7 6 0-2 6-9 8',
  'M2 20H22M2 15H9a6 6 0 1 1 6 0H22',
  'M2 4q3 0 3 4v9M5 8q5-9 5 0v9M10 8q5-9 5 0v8q0 6 7 1M18 16l4 1-1 4',
  'M4 20 20 4M10 4H20V14M5 11l8 8',
  'M2 7q4-9 6 6Q9 4 12 4c4 0-2 14 6 14a4 4 0 1 0-3-7q-2 10-8 10',
  'M2 10l5-4 2 4 5-4 2 4 5-4M2 18l5-4 2 4 5-4 2 4 5-4',
  'M5 3Q14 12 5 21M19 3Q10 12 19 21M3 12H21',
];

export function skyLayers(dialog,rail,t,{camera,reset,requestHour}){
  const $=id=>document.getElementById(id);
  const tabs=$('gardenLayers'),dial=$('gardenDial'),legend=$('gardenLegend');
  const underline=bendingRail(tabs),buttons=Array.from(tabs.querySelectorAll('button'));
  const clock=mountSkyDial(dial,t,index=>{pick=index;draw();});
  const focus=$('gardenFocus');
  let layer='stars', offset=0, pick, data;
  const active=()=>layer!=='stars';
  const range=()=>layer==='ziwei'?6:14;
  function draw(){
    const year=layer==='ziwei';
    const stamp=year?new Date().getFullYear()+offset:data.day(offset);
    const {angle,legend:keys}=clock.render(data,layer,stamp,pick);
    const name=year ? stamp+t(' 年','') : stamp.date;
    focus.firstElementChild.textContent=name;
    focus.title=year?t('回到今年','This year'):t('回到今天','Today');
    focus.setAttribute('aria-label',name+' · '+focus.title);
    $('gardenReading').style.setProperty('--accent',year?'#ffd69e':'#b6dcff');
    for(const [i,el] of Array.from(legend.children).entries()){
      el.textContent=keys[i];el.hidden=!keys[i];
    }
    $('gardenRelation').textContent=year
      ? data.ju+' · '+t('身宫','Body')+' '+data.palaces[data.body].name
      : t('内圈 · 二十七宿　外圈 · 二十八宿','Inner 27 · Outer 28');
    const count=2*range()+1;
    rail.draw(((offset+range())%count+count)%count,count);
    camera().setDial(true,angle);
  }
  function move(n){
    offset=n;
    if(layer==='ziwei')pick=data.year(new Date().getFullYear()+offset).annual;
    draw();
  }
  function switchTo(next,instant=false){
    if(!data || !camera())return;
    if(next==='ziwei' && !data.palaces){requestHour();return;}
    const wasDial=active();
    layer=next;offset=0;pick=undefined;
    dialog.dataset.layer=layer;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.layer===layer)));
    underline.select(buttons.findIndex(b=>b.dataset.layer===layer),3,instant);
    legend.hidden=dial.hidden=!active();
    $('gardenBodies').hidden=active();
    $('gardenArt').hidden=$('gardenLines').hidden=active();
    const labels=layer==='ziwei'?[t('上一年','Previous year'),t('下一年','Next year')]:
      layer==='xiu'?[t('前一天','Previous day'),t('后一天','Next day')]:[t('上一个','Previous'),t('下一个','Next')];
    ['gardenPrev','gardenNext'].forEach((id,i)=>{
      $(id).title=labels[i];$(id).setAttribute('aria-label',labels[i]);
    });
    if(active())draw();
    else {
      if(wasDial)camera().setDial(false);
      reset();
    }
  }
  buttons.forEach(b=>b.addEventListener('click',e=>switchTo(b.dataset.layer,e.detail===0)));
  legend.firstElementChild.addEventListener('click',()=>{pick=layer==='ziwei'?data.life:undefined;draw();});
  legend.lastElementChild.addEventListener('click',()=>move(layer==='ziwei'?offset:0));
  return {
    active,switchTo,
    start(cycles){
      data=cycles;layer=dialog.dataset.layer='stars';
      buttons[1].disabled=data.natal==null;
      buttons[1].title=data.palaces?'':data.natal==null?t('超出农历范围','Outside lunar calendar'):t('补充出生时辰','Add birth hour');
      $('gardenPrev').setAttribute('aria-label',$('gardenPrev').title=t('上一个','Previous'));
      $('gardenNext').setAttribute('aria-label',$('gardenNext').title=t('下一个','Next'));
      legend.hidden=dial.hidden=true;$('gardenBodies').hidden=false;
      buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.layer==='stars')));
      underline.select(0,3,true);
    },
    glyph(i){$('gardenGlyph').firstElementChild.setAttribute('d',marks[i]);},
    step(amount){move(offset+amount);},
    reset(){offset=0;pick=undefined;draw();},
    seek(index){
      const count=2*range()+1;
      move(Math.floor((offset+range())/count)*count+index-range());
    },
    count(){return 2*range()+1;}
  };
}
