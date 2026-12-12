import { skyLayers } from './skyLayers.js';
import { bendingRail } from '../bendingRail.js';

// The garden borrows the live form so saved profiles, city selection and validation
// follow exactly the same path as the ordinary chart page.
export function mountGardenJourney(readChart) {
  const $ = id => document.getElementById(id);
  const dialog = $('starGarden'), world = dialog.querySelector('.garden-world');
  const form = $('birthForm'), home = document.createComment('birth form');
  const t = (zh, en) => document.documentElement.lang.startsWith('zh') ? zh : en;
  form.before(home);
  let shot = 'opening', view, revision = 0, opener, reading = false;
  let model, destination, detailsTarget = false, submitted = false;
  const capturing = import.meta.env.DEV && import.meta.env.MODE === 'scene-capture'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  let animateCapture = false, loading = false, waitingForGate = false, idleTimer, enteredFullscreen=false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const dock=dialog.querySelector('.garden-dock');
  const rail=bendingRail(dock,{compass:true});
  const layers=skyLayers(dialog,rail,t,{
    camera:()=>view,reset:compass,requestHour(){
      $('birthDetails').open=true;hourRequested=true;enterForm();
    }
  });
  const more=$('gardenMore'), options=$('gardenOptions');
  const utilities=more.parentElement;
  function setOptions(open, restore = false) {
    more.setAttribute('aria-expanded',String(open));
    options.hidden=shot==='sky' && !open;
    if(restore)more.focus({preventScroll:true});
    wake();
  }
  more.addEventListener('click',()=>setOptions(options.hidden));
  dialog.addEventListener('pointerdown',e=>{
    if(shot==='sky' && !options.hidden && !utilities.contains(e.target))setOptions(false);
  });
  dialog.addEventListener('focusin',e=>{
    if(shot==='sky' && !options.hidden && !utilities.contains(e.target))setOptions(false);
  });
  dialog.addEventListener('cancel',e=>{
    if(shot!=='sky' || options.hidden)return;
    e.preventDefault();
    setOptions(false,true);
  });
  function wake() {
    clearTimeout(idleTimer);
    dialog.classList.remove('resting');
    if(dialog.open && shot==='sky' && view && !layers.active() && options.hidden && !reduced.matches && !dialog.classList.contains('travelling')) {
      idleTimer=setTimeout(()=>{
        if (!dialog.querySelector('button:focus-visible'))dialog.classList.add('resting');
      },6500);
    }
  }
  for(const event of ['pointermove','pointerdown','keydown','focusin','wheel'])dialog.addEventListener(event,wake,{passive:true});
  for(const id of ['gardenMore','gardenEdit','gardenLines','gardenFull','gardenPrev','gardenNext']){
    const button=$(id);
    button.title=button.getAttribute('aria-label');
  }

  let place='sky', selected=0, body=0, lastStop='pond';
  let hourRequested=false, initialLayer='stars';
  $('gardenSkip').setAttribute('aria-label',t('跳过','Skip'));
  const stops={
    gate: t('鸟居','Torii gate'), pond:t('映月池','Moon pond'),
    maple:t('枫下石径','Maple path'), lamps:t('檐下灯','Lanterns'),
  };
  function wording() {
    const lines = {
      opening: [t('星见寺', 'Hoshimi\nGarden'), ''],
      form: [hourRequested ? t('紫微 · 出生时辰','Ziwei · Birth hour') : t('檐下记生辰', 'Beneath the eaves'), t('生辰仅保存在此浏览器。', 'Your birth details stay in this browser.')],
      sky: [t('生辰星空', 'Natal sky'), model?.caption || ''],
    };
    [$('gardenTitle').textContent,$('gardenLine').textContent] = lines[shot];
  }
  function compass() {
    const above = place==='sky';
    dialog.dataset.place=place;
    layers.glyph(selected);
    const name=above ? model.signs[selected] : stops[place];
    $('gardenFocus').firstElementChild.textContent=name;
    $('gardenReading').style.setProperty('--accent',above && body>=0 ? model.markers[body].color : '#ffda9b');
    $('gardenFocus').title=t('重新聚焦','Recenter');
    $('gardenFocus').setAttribute('aria-label',t('重新聚焦', 'Recenter on ')+name);
    $('gardenSwitch').querySelector('span').textContent=above ? t('回到庭院','Garden') : t('仰望星空','Look Up');
    $('gardenSwitch').title=$('gardenSwitch').textContent.trim();
    $('gardenRead').title=$('gardenRead').textContent.trim();
    $('gardenRelation').textContent=above ? model.relation+(model.estimated ? t(' · 正午估算',' · Noon estimate') : '') : t('拖动环视 · 双指或滚轮缩放','Drag to look around · Pinch or scroll to zoom');
    $('gardenLines').hidden=$('gardenArt').hidden=shot!=='sky' || !above || !view || layers.active();
    $('gardenBodies').inert=!above;
    for(const [i,button] of Array.from($('gardenBodies').children).entries()){
      button.setAttribute('aria-pressed',String(above && i===body));
    }
  }
  function startExploring() {
    body=0;selected=model.markers[0].sign;place='sky';lastStop='pond';
    layers.start(model.cycles);
    $('gardenArt').setAttribute('aria-pressed','true');
    $('gardenLines').setAttribute('aria-pressed','true');
    const icons=$('gardenBodyIcons').content.children;
    $('gardenBodies').replaceChildren(...model.markers.map((marker,index)=>{
      const button=document.createElement('button');
      button.type='button'; button.title=marker.label;
      button.setAttribute('aria-label',marker.label);
      button.style.setProperty('--body',marker.color);
      const degree=document.createElement('span');
      degree.textContent=(model.estimated ? '≈' : '')+marker.degree;
      button.append(icons[index].cloneNode(true),degree);
      button.addEventListener('click',()=>view?.focus('sky',marker.sign,index));
      return button;
    }));
    compass();
  }
  world.addEventListener('garden-focus',({detail})=>{
    ({place,selected,body}=detail);
    if(place!=='sky')lastStop=place;
    compass();
  });
  function step(amount) {
    if(layers.active())return layers.step(amount);
    if(place==='sky')view?.focus(place,selected+amount);
    else {
      pointAt((locations.indexOf(place)+amount+locations.length)%locations.length);
    }
  }
  // Dragging the name is relative. A direct touch on the line uses its
  // absolute scale. Both share the same large step controls and keyboard path.
  const locations=Object.keys(stops);
  const focusButton=$('gardenFocus');
  let drag, consumed=false;
  function pointAt(index) {
    if(layers.active())return layers.seek(index);
    if(place==='sky')view?.focus('sky',index);
    else view?.focus(locations[index]);
  }
  focusButton.addEventListener('keydown',e=>{
    if(e.altKey || e.ctrlKey || e.metaKey)return;
    if(e.key==='ArrowLeft')step(-1);
    else if(e.key==='ArrowRight')step(1);
    else if(e.key==='Home')pointAt(0);
    else if(e.key==='End')pointAt(layers.active()?layers.count()-1:place==='sky' ? 11 : locations.length-1);
    else return;
    e.preventDefault();
  });
  dock.addEventListener('pointerdown',e=>{
    if (drag || e.button!==0 || !e.isPrimary)return;
    consumed=false;
    if (!view)return;
    // Touch hit testing may redirect a press on the scale to an adjacent
    // button. Use the original coordinates before accepting that target.
    const box=rail.element.getBoundingClientRect();
    const relative=e.clientY<box.top+5;
    if(relative && !focusButton.contains(e.target))return;
    if(!relative)e.preventDefault();
    const count=layers.active()?layers.count():place==='sky' ? 12 : locations.length;
    const start=(e.clientX-box.left)*count/box.width-.5;
    const origin=relative ? rail.position : start;
    drag={x:e.clientX,id:e.pointerId,relative,moved:false,place,
      at:x=>Math.max(0,Math.min(count-1,origin+(x-e.clientX)*count/box.width))};
    (relative ? focusButton : dock).setPointerCapture(e.pointerId);
  });
  dock.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId || (drag.place==='sky')!==(place==='sky'))return;
    if(!drag.moved && Math.abs(e.clientX-drag.x)<4)return;
    if(!drag.moved)dock.setPointerCapture(e.pointerId);
    drag.moved=true;
    const position=drag.at(e.clientX);
    if(layers.active()){
      const index=Math.round(position);
      if(index!==drag.last){drag.last=index;layers.seek(index);}
    }else if(place==='sky')view?.scrub(position);
    else if(locations[Math.round(position)]!==place)pointAt(Math.round(position));
  });
  dock.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    consumed=drag.moved || !drag.relative;
    if(consumed && (drag.place==='sky')===(place==='sky'))pointAt(Math.round(drag.at(e.clientX)));
    drag=undefined;
  });
  // A browser may synthesize a click on the button nearest the fingertip.
  dock.addEventListener('click',e=>{
    if(consumed && e.detail>0)e.stopPropagation();
    consumed=false;
  },true);
  for(const type of ['pointercancel','lostpointercapture'])dock.addEventListener(type,e=>{
    if(drag?.id===e.pointerId && (type==='pointercancel' || !dock.hasPointerCapture(e.pointerId)))drag=undefined;
  });
  $('gardenPrev').addEventListener('click',()=>step(-1));
  $('gardenNext').addEventListener('click',()=>step(1));
  focusButton.addEventListener('click',()=>layers.active()?layers.reset():view?.focus(place));
  $('gardenSwitch').addEventListener('click',()=>{
    if(layers.active())layers.switchTo('stars');
    view?.focus(place==='sky'?lastStop:'sky');
  });
  $('gardenArt').addEventListener('click',e=>{
    const visible=e.currentTarget.getAttribute('aria-pressed')!=='true';
    e.currentTarget.setAttribute('aria-pressed',String(visible));view?.showFigure(visible);
  });
  $('gardenLines').addEventListener('click',e=>{
    const visible=e.currentTarget.getAttribute('aria-pressed')!=='true';
    e.currentTarget.setAttribute('aria-pressed',String(visible)); view?.showLines(visible);
  });
  // A modal dialog cannot itself enter fullscreen. The root keeps its top layer.
  const full=$('gardenFull');
  full.hidden=!document.fullscreenEnabled;
  full.addEventListener('click',async()=>{
    try {
      if(document.fullscreenElement)await document.exitFullscreen();
      else { await document.documentElement.requestFullscreen(); enteredFullscreen=true; }
    } catch { full.hidden=true; }
  });
  document.addEventListener('fullscreenchange',()=>full.setAttribute('aria-pressed',String(!!document.fullscreenElement)));

  const panelElement=dialog.querySelector('.garden-panel');
  function setDeparting(active) {
    dialog.classList.toggle('departing',active);
    panelElement.inert=active;
    $('gardenReading').inert=active;
    utilities.inert=active;
  }
  function panel(next, focus = true) {
    panelElement.classList.toggle('glass',next==='form');
    shot = dialog.dataset.shot = next;
    dialog.classList.toggle('hour-only',next==='form' && hourRequested);
    if(next==='form' && hourRequested)$('bHour').setAttribute('aria-label',t('出生时辰','Birth hour'));
    else $('bHour').removeAttribute('aria-label');
    $('gardenFormSlot').hidden = next !== 'form';
    $('gardenStart').hidden = next !== 'opening';
    $('gardenReading').hidden = next !== 'sky';
    $('gardenEdit').hidden = more.hidden = next !== 'sky';
    $('gardenClose').classList.toggle('glass',next!=='sky');
    $('gardenClose').title=$('gardenClose').textContent.trim();
    setOptions(false);
    $('gardenLines').hidden=$('gardenArt').hidden=next!=='sky'||!view||place!=='sky'||layers.active();
    $('gardenCompare').hidden=next!=='sky';
    dialog.classList.toggle('static-reading',next==='sky' && !view);
    world.tabIndex = next === 'sky' && view ? 0 : -1;
    if (world.tabIndex === 0) {
      world.removeAttribute('aria-hidden');
      world.setAttribute('role','group');
      world.setAttribute('aria-label',t('拖动或用方向键环视，双指、滚轮或加减键缩放，Home 键复位。','Drag or use arrow keys to look around. Pinch, scroll or use plus and minus to zoom. Home recentres.'));
    } else world.setAttribute('aria-hidden','true');
    wording();
    if (focus) (world.tabIndex===0 ? world : $('gardenTitle')).focus({preventScroll:true});
    panelElement.scrollTop = 0;
    if(next==='form'){
      form.querySelector('.birth-inputs').scrollTop=0;
      if(hourRequested){$('bHour').focus();$('bHour').scrollIntoView({block:'center'});}
    }
    if(next==='sky' && view && initialLayer!=='stars'){
      const desired=initialLayer;initialLayer='stars';
      layers.switchTo(desired,true);
    }
    wake();
  }
  function motion(active, duration=Infinity) {
    $('gardenSkip').hidden = !active || duration<900;
    dialog.classList.toggle('travelling',active);
    wake();
  }
  function finishShot() {
    motion(false);
    if(destination) {
      const next=destination;
      destination=undefined;
      setDeparting(false);
      panel(next);
    } else if(shot==='sky' && !view)panel('sky',false);
  }
  // Let the current controls recede as the camera sets off. Do not swap
  // the active form or move keyboard focus until the destination is ready.
  function depart(to) {
    if (shot==='sky')setOptions(false);
    destination=to;
    setDeparting(true);
    move(to);
  }
  function move(to) {
    if (!view) { finishShot(); return; }
    view.travel(to, (capturing && !animateCapture) || reduced.matches, motion, finishShot);
  }
  function previewInput() {
    const date = $('bDate');
    const validDate = Boolean(date.value && date.validity.valid);
    view?.preview([validDate, validDate, validDate, validDate && Boolean($('bHour').value)]);
  }
  form.addEventListener('input',()=>{if (dialog.open && shot==='form' && !destination) previewInput();});
  let beginScene;
  function enterForm() {
    beginScene?.();
    if(destination)return;
    if(loading && shot==='opening'){
      waitingForGate=true;
      dialog.classList.add('waiting');
      $('gardenLine').textContent=t('庭灯渐亮…','Lighting the lanterns…');
      motion(true);
      return;
    }
    previewInput(); depart('form');
  }
  function skip() {
    if(waitingForGate) {
      waitingForGate=false;dialog.classList.remove('waiting');
      motion(false);panel('form');
    } else view?.finish();
  }

  const backdrop=$('readingSky');
  let previewing;
  function placeBesideReading(){
    world.inert=true;backdrop.prepend(world);
    backdrop.dataset.layer=dialog.dataset.layer;
    if(layers.active()){backdrop.append($('gardenDial'));$('gardenDial').inert=true;}
    backdrop.hidden=false;
  }
  // A saved chart also opens beside its sky on a direct #reading visit.
  // Retain the ordinary form if WebGL is unavailable or the user navigates away.
  async function previewReading(){
    const snapshot=readChart();
    if(view || dialog.open || location.hash!=='#reading' || !snapshot.chart ||
        previewing===snapshot.profile)return;
    previewing=snapshot.profile;
    const token=++revision;
    const current=()=>revision===token && !dialog.open && location.hash==='#reading'
      && readChart().profile===snapshot.profile;
    let instance;
    try {
      const [{createGarden},{describeChart}]=await Promise.all([import('./garden.js'),import('./reading.js')]);
      if(!current())return;
      const chart=describeChart(snapshot,t);
      instance=await createGarden(world,{onCompass:rail.draw});
      if(!current()){instance.dispose();return;}
      view=instance;initialLayer='stars';hourRequested=false;
      prepareChart(chart);placeBesideReading();
      view.setChart(model);
      view.travel('sky',true,motion,finishShot);
      clearTimeout(idleTimer);
    }catch{
      if(view && view===instance)releaseView();
    }finally{
      if(previewing===snapshot.profile)previewing=undefined;
    }
  }
  document.addEventListener('afflatus-chart-updated',previewReading);
  document.addEventListener('observatory-reading',previewReading);

  function restoreWorld(){
    dialog.prepend(world);world.inert=false;
    $('gardenLegend').before($('gardenDial'));$('gardenDial').inert=false;
    backdrop.hidden=true;
  }
  function releaseView(){
    if(!backdrop.hidden)restoreWorld();
    view?.dispose();view=undefined;model=undefined;
  }
  document.addEventListener('observatory-leave-reading',()=>{
    if(!backdrop.hidden)releaseView();
    if(previewing){revision++;previewing=undefined;}
  });
  async function open(from,desired) {
    if (dialog.open) return;
    opener = from; detailsTarget = false; submitted = false;
    if(!backdrop.hidden && view){
      restoreWorld();$('gardenFormSlot').append(form);dialog.showModal();panel('sky');
      if(desired && desired!=='resume'){
        if(place!=='sky'){view.focus('sky');view.finish();}
        layers.switchTo(desired,true);
      }
      return;
    }
    initialLayer=desired??'stars';hourRequested=false;
    loading = true; waitingForGate=false; destination=undefined;
    setDeparting(false);
    dialog.classList.remove('waiting');
    const token = ++revision;
    $('gardenFormSlot').append(form);
    panel('opening',false);dialog.showModal(); motion(false);
    const posterOnly=document.documentElement.dataset.openGarden==='poster' && !capturing;
    delete document.documentElement.dataset.openGarden;
    $('gardenTitle').focus({preventScroll:true});
    // First visit: render the gate from its poster until the user enters.
    // Explicit sky links and scene captures still start the live camera immediately.
    if(posterOnly){
      await new Promise(resolve=>{beginScene=resolve;});
      beginScene=undefined;
      if(revision!==token || !dialog.open)return;
    }
    if(desired && readChart().chart){
      try {
        const {describeChart}=await import('./reading.js');
        if(revision!==token||!dialog.open)return;
        prepareChart(describeChart(readChart(),t));
        panel('sky',false);
      }catch{initialLayer='stars';}
    }
    try {
      const { createGarden } = await import('./garden.js');
      if (revision !== token || !dialog.open) return;
      const instance = await createGarden(world,{onCompass:rail.draw});
      if (revision !== token || !dialog.open) { instance.dispose(); return; }
      view = instance; loading=false;
      if (capturing) {
        window.hoshimiCapture = {
          jump(name) {
            if (!['gate', 'eaves', 'rise'].includes(name)) throw Error('Unknown camera');
            form.reset();
            $('bDate').value = '1995-01-01';
            $('bHour').value = '11';
            $('bLat').value = '31.23';
            $('bLon').value = '121.47';
            if (name === 'gate') {
              panel('opening', false);
              view.preview([false,false,false,false]);
              move('opening');
            } else {
              enterForm();
              if (name === 'rise') form.requestSubmit();
            }
          },
          lights: view.captureLights,
          foliage: view.captureFoliage,
          temporal: view.captureTemporal,
          mips:view.captureMips,
          ground: view.captureGround,
          water: view.captureWater,
          materialView: view.captureMaterialView,
          finish: view.captureFinish,
          environment: view.captureEnvironment,
          mask: view.captureMask,
          skyPixel: view.captureSkyPixel,
          animate(value) { animateCapture = value; },
          sunAudit: view.captureSunAudit,
          m6: view.captureM6,
          draw: view.drawCaptureFrame,
          surface: view.captureSurface,
          passes: view.capturePasses,
          metrics: view.captureMetrics,
        };
      }
      if(waitingForGate){
        waitingForGate=false; dialog.classList.remove('waiting'); enterForm(); return;
      }
      if (shot === 'form') {
        previewInput();
        view.travel('form',true,motion,finishShot);
        return;
      }
      if (model && shot === 'sky') view.setChart(model);
      if (shot === 'sky') {
        view.travel('sky', true, motion, finishShot);
        panel('sky');
      } else move(shot);
    } catch {
      // The poster and accessible chart use the same input even without WebGL.
      if (revision === token) {
        loading=false;
        if(waitingForGate)skip();
        finishShot();
      }
    }
  }
  for(const [id,next] of Object.entries({mineSky:'stars',palaceSky:'ziwei',pairSky:'xiu',resumeSky:'resume'})){
    $(id).addEventListener('click',e=>open(e.currentTarget,next));
  }
  for (const id of ['obsChartLink','selfGarden']) {
    const trigger = $(id);
    trigger.addEventListener('click',e=>open(e.currentTarget,id==='selfGarden'?'stars':undefined));
    trigger.disabled = false;
  }
  $('gardenTitle').addEventListener('keydown',event=>{
    if(shot==='opening' && (event.key==='Enter' || event.key===' ')){
      event.preventDefault();enterForm();
    }
  });
  $('editReading').addEventListener('click',async e=>{
    await open(e.currentTarget,'resume');
    if(dialog.open){hourRequested=false;enterForm();}
  });
  $('gardenStart').addEventListener('click',enterForm);
  $('gardenEdit').addEventListener('click',()=>{hourRequested=false;enterForm();});
  $('gardenCompare').addEventListener('click',()=>{detailsTarget='pair';dialog.close();});
  $('gardenSkip').addEventListener('click',skip);
  function back(){
    if(destination && hourRequested){skip();return;}
    if(!hourRequested || !view || shot!=='form'){dialog.close();return;}
    hourRequested=false;
    $('bHour').value='';
    $('bHour').dispatchEvent(new Event('change',{bubbles:true}));
    startExploring();view.setChart(model);depart('sky');
  }
  $('gardenClose').addEventListener('click',back);
  dialog.addEventListener('cancel',event=>{
    if(shot==='form' && hourRequested && view){event.preventDefault();back();}
  });
  $('gardenRead').addEventListener('click',()=>{ detailsTarget = true; dialog.close(); });
  dialog.addEventListener('close',()=>{
    beginScene?.();
    if (capturing) delete window.hoshimiCapture;
    revision++; submitted = false; reading = false;
    clearTimeout(idleTimer);drag=undefined;
    if(enteredFullscreen && document.fullscreenElement===document.documentElement)document.exitFullscreen().catch(()=>{});
    enteredFullscreen=false;
    home.after(form);
    $('bHour').removeAttribute('aria-label');
    if(detailsTarget===true && view){
      view.finish();placeBesideReading();
    }else releaseView();
    if(detailsTarget==='pair'){
      document.dispatchEvent(new Event('garden-compare'));
      $('sDate').focus();
    }else if (detailsTarget) {
      document.dispatchEvent(new Event('garden-reading'));
      const result = $('mineSec');
      result.tabIndex = -1; result.focus({preventScroll:true}); result.scrollIntoView({block:'start'});
    } else {
      if(!location.hash || location.hash==='#self')history.replaceState(null,'','#today');
      (opener || $('obsChartLink')).focus({preventScroll:true});
      if(location.hash==='#reading')previewReading();
    }
  });
  world.addEventListener('garden-render-lost',()=>{
    if (capturing) delete window.hoshimiCapture;
    releaseView();
    if(dialog.open)finishShot();
  });
  reduced.addEventListener('change',()=>{if (reduced.matches) skip(); wake();});
  // Capture before the chart handler. A warm calculation can resolve between
  // native bubble listeners when the form is submitted a second time.
  form.addEventListener('submit',()=>{ submitted = dialog.open && shot === 'form'; }, true);
  document.addEventListener('afflatus-chart-created',async ()=>{
    if (!submitted || !dialog.open || reading) return;
    const token = revision;
    submitted = false; reading = true;
    try {
      const { describeChart } = await import('./reading.js');
      if (revision !== token || !dialog.open) return;
      prepareChart(describeChart(readChart(),t));
      if(hourRequested && model.cycles.palaces)initialLayer='ziwei';
      hourRequested=false;
      view?.setChart(model);depart('sky');
    } catch {
      if (revision === token) { detailsTarget = true; dialog.close(); }
    } finally { if (revision === token) reading = false; }
  });
  function prepareChart(next){
    model=next;
    const list = $('gardenPillars'); list.replaceChildren();
    for (const { label, name } of model.pillars) {
      const group = document.createElement('div'), key = document.createElement('dt'), value = document.createElement('dd');
      key.textContent = label; value.textContent = name; group.append(key,value); list.append(group);
    }
    startExploring();
  }
  document.addEventListener('garden-enter',()=>open());
  if ('openGarden' in document.documentElement.dataset) open();
}
