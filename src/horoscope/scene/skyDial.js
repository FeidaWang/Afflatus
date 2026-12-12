const TAU=2*Math.PI;
const point=(i,n,r)=>[r*Math.sin(TAU*i/n),-r*Math.cos(TAU*i/n)];
const place=(i,n,r)=>point(i,n,r).map(v=>v.toFixed(2)).join(' ');
const branch=(i,r)=>place(i+6,12,r);
function tickRing(n,inner,outer){
  let path='';
  for(let i=0;i<n;i++)path+='M'+place(i,n,inner+(i%5?4:0))+' L'+place(i,n,outer);
  return '<path d="'+path+'" class="ticks"/>';
}
function ring(radius,cls=''){
  return `<circle r="${radius}" class="${cls}"/>`;
}
function jewel(at,cls=''){
  return `<g transform="translate(${at})" class="jewel ${cls}">
    <circle r="3"/><path d="M-8 0Q0 -.6 0 -10Q0 -.6 8 0Q0 .6 0 10Q0 .6 -8 0Z"/></g>`;
}
// Route links around the reading in the middle, including opposing mansions.
function arcBetween(a,b,r){
  const delta=((b-a+1.5)%1)-.5;
  return `A${r} ${r} 0 0 ${delta>0?1:0} ${place(b,1,r)}`;
}
function phaseMoon(phase){
  const side=phase<.5?1:0;
  const cos=Math.cos(TAU*phase);
  const edge=cos>0?1-side:side;
  return `<g class="phase" transform="translate(0 -41)">
    <circle r="23"/><path d="M0 -23 A23 23 0 0 ${side} 0 23 A${Math.max(.001,Math.abs(cos)*23)} 23 0 0 ${edge} 0 -23Z"/></g>`;
}

// The outer dial follows the calendar. The inner geometry belongs to the
// birth chart and stays put as the observer steps through time.
export function mountSkyDial(host,t,select){
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','-256 -256 512 512');
  svg.setAttribute('aria-hidden','true');
  const summary=document.createElement('div');
  summary.className='dial-summary';
  summary.setAttribute('aria-live','polite');
  const targets=document.createElement('div');
  targets.className='dial-targets';
  host.append(svg,targets,summary);
  const button=(i,total,r,text,title,cls,active,action)=>{
    const el=document.createElement('button');
    const [x,y]=point(i,total,r);
    el.type='button';el.style.left=(50+100*x/512)+'%';el.style.top=(50+100*y/512)+'%';
    el.textContent=text;el.title=title;el.setAttribute('aria-label',title);
    el.className=cls;el.setAttribute('aria-pressed',String(active));
    el.addEventListener('click',action);
    return el;
  };
  function render(data,layer,stamp,pick){
    const focused=Array.from(targets.children).indexOf(document.activeElement);
    host.hidden=false;
    const scene=[ring(233),ring(225),tickRing(120,217,225)];
    const choices=[];
    let heading,sub,caption,angle,legend;
    if(layer==='ziwei'){
      const {index,annual,trine1,trine2,opposing}=data.year(stamp,pick);
      const palace=data.palaces[index];
      const span=[index,trine1,trine2];
      const stars=palace.stars;
      scene.push(ring(155),ring(145,'dashes'),ring(86,'dashes'),
        `<path class="trines" d="M${span.map(i=>branch(i,155)).join(' L')}Z"/>`,
        `<path class="opposing" d="M${branch(index,155)} L${branch(index,88)} M${branch(opposing,155)} L${branch(opposing,88)}"/>`);
      data.palaces.forEach((item,i)=>{
        const cls=i===index?'natal':i===annual?'transit':span.includes(i)||i===opposing?'related':'';
        const label=[item.name,item.stem,...item.stars].join(' · ');
        choices.push(button(i+6,12,191,item.name,label,cls,i===index,()=>select(i)));
        scene.push(`<g transform="translate(${branch(i,155)})" class="node ${cls}"><circle r="2.6"/></g>`);
        item.stars.forEach((_,n)=>{
          const shift=(n-(item.stars.length-1)/2)*.17;
          scene.push(`<g transform="translate(${branch(i+shift,134)})" class="major ${cls}"><circle r="2.2"/></g>`);
        });
      });
      scene.push(jewel(branch(index,155),'natal'),jewel(branch(annual,229),'transit'),
        `<path class="transit hand" d="M${branch(annual,228)} L${branch(annual,209)}"/>`);
      heading=palace.name;
      sub=stars.join(' · ')||t('空宫','Empty');
      caption=palace.stem+(index===data.body?' · '+t('身宫','Body'):'');
      legend=[t('命宫','Life')+' '+data.palaces[data.life].stem,t('流年','Year')+' '+data.palaces[annual].name];
      angle=TAU*((pick??annual)-data.life)/12;
    }else{
      const {daily,phase,yaw}=stamp;
      const natal=data.natal, pairIndex=pick??data.companion;
      const relation=data.pair(pairIndex);
      const at=place(daily,28,225);
      scene.push(ring(179,'dashes'),ring(127),ring(116,'dashes'),phaseMoon(phase));
      data.dailyNames.forEach((text,i)=>{
        const cls=i===daily?'transit':'';
        scene.push(`<text class="${cls}" transform="translate(${place(i,28,202)})">${text}</text>`);
      });
      data.names.forEach((text,i)=>{
        const cls=i===natal?'natal':i===pairIndex?'companion':'';
        const info=data.pair(i);
        const label=data.monthName(text)+(info?' · '+info.from+' / '+info.to:'');
        choices.push(button(i,27,151,text,label,cls,i===pairIndex,()=>select(i)));
      });
      scene.push(jewel(at,'transit'));
      if(natal!=null){
        const birth=place(natal,27,127);
        const a=natal/27,b=daily/28;
        scene.push(jewel(birth,'natal'),
          `<path class="orbit" d="M${birth} L${place(a,1,174)} ${arcBetween(a,b,174)} L${at}"/>`);
        if(relation){
          const other=place(pairIndex,27,127);
          scene.push(jewel(other,'companion'),
            `<path class="bond" d="M${birth} L${place(a,1,111)} ${arcBetween(a,pairIndex/27,111)} L${other}"/>`);
        }
      }
      caption=relation ? (pairIndex===data.companion ? t('双人宿曜','Two charts') : t('宿曜','Pair')) : t('值日','Daily');
      heading=relation ? relation.from+' · '+relation.to : data.monthName(data.dailyNames[daily]);
      sub=relation ? data.names[natal]+' ⇄ '+data.names[pairIndex] : '';
      legend=[natal==null?'':t('本命','Birth')+' '+data.names[natal]+t('宿',''),
        t('值日','Daily')+' '+data.dailyNames[daily]+t('宿','')];
      angle=-yaw;
    }
    svg.innerHTML=scene.join('');
    targets.replaceChildren(...choices);
    if(focused>=0)choices[focused]?.focus({preventScroll:true});
    const items=[caption,heading,sub].map((value,i)=>{
      const node=document.createElement(i===1?'strong':'span');node.textContent=value;return node;
    });
    summary.replaceChildren(...items.filter(el=>el.textContent));
    return {angle,legend};
  }
  return {render};
}
