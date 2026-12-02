// The garden borrows the live form so saved profiles, city selection and validation
// follow exactly the same path as the ordinary chart page.
export function mountGardenJourney(readChart) {
  const $ = id => document.getElementById(id);
  const dialog = $('starGarden'), world = dialog.querySelector('.garden-world');
  const form = $('birthForm'), home = document.createComment('birth form');
  const t = (zh, en) => document.documentElement.lang.startsWith('zh') ? zh : en;
  form.before(home);
  let shot = 'opening', view, revision = 0, opener, reading = false;
  let model, detailsTarget = false, submitted = false;
  const capturing = import.meta.env.DEV && import.meta.env.MODE === 'scene-capture'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  let animateCapture = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  function wording() {
    const lines = {
      opening: [t('星见寺', 'Hoshimi-dera'), t('沿石径入庭，为你的生辰点一盏灯。', 'Follow the stone path and light the lanterns of your birth chart.')],
      form: [t('檐下，记生辰', 'Beneath the eaves'), t('时辰与地点可选。资料只在这台设备上计算。', 'Time and place are optional. Your details stay on this device.')],
      rising: [t('提灯映星', 'The lanterns rise'), t('循着灯光，望向你的星盘。', 'Follow their light into your chart.')],
      sky: [t('你的星盘', 'Your celestial chart'), model?.caption || ''],
    };
    [$('gardenTitle').textContent,$('gardenLine').textContent] = lines[shot];
  }

  function panel(next, focus = true) {
    shot = dialog.dataset.shot = next;
    $('gardenFormSlot').hidden = next !== 'form';
    $('gardenStart').hidden = next !== 'opening';
    $('gardenReading').hidden = next !== 'sky';
    world.tabIndex = next === 'sky' && view ? 0 : -1;
    if (world.tabIndex === 0) {
      world.removeAttribute('aria-hidden');
      world.setAttribute('role','group');
      world.setAttribute('aria-label',t('星盘。拖动或使用方向键旋转，Home 键复位。','Chart. Drag or use arrow keys to rotate. Home resets the view.'));
    } else world.setAttribute('aria-hidden','true');
    wording();
    if (focus) $('gardenTitle').focus({preventScroll:true});
    dialog.querySelector('.garden-panel').scrollTop = 0;
  }
  function motion(active) { $('gardenSkip').hidden = !active; }
  function finishShot() {
    motion(false);
    if (shot === 'rising') panel('sky');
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
  form.addEventListener('input',()=>{if (dialog.open && shot==='form') previewInput();});
  function enterForm() { panel('form'); previewInput(); move('form'); }
  function skip() { view?.finish(); }

  async function open(from) {
    if (dialog.open) return;
    opener = from; detailsTarget = false; submitted = false;
    const token = ++revision;
    $('gardenFormSlot').append(form);
    dialog.showModal(); motion(false); panel('opening', false);
    $('gardenStart').focus({preventScroll:true});
    try {
      const { createGarden } = await import('./garden.js');
      if (revision !== token || !dialog.open) return;
      const instance = await createGarden(world);
      if (revision !== token || !dialog.open) { instance.dispose(); return; }
      view = instance;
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
      if (shot === 'form') previewInput();
      if (model && (shot === 'sky' || shot === 'rising')) view.setChart(model);
      if (shot === 'sky') {
        panel('sky',false);
        view.travel('sky', true, motion, finishShot);
      } else move(shot === 'rising' ? 'sky' : shot);
    } catch {
      // The poster and accessible chart use the same input even without WebGL.
      if (revision === token) finishShot();
    }
  }
  for (const id of ['obsChartLink','selfGarden']) {
    const trigger = $(id);
    trigger.addEventListener('click', e => open(e.currentTarget));
    trigger.disabled = false;
  }
  $('gardenStart').addEventListener('click',enterForm);
  $('gardenEdit').addEventListener('click',enterForm);
  $('gardenSkip').addEventListener('click',skip);
  $('gardenClose').addEventListener('click',()=>dialog.close());
  $('gardenRead').addEventListener('click',()=>{ detailsTarget = true; dialog.close(); });
  dialog.addEventListener('close',()=>{
    if (capturing) delete window.hoshimiCapture;
    revision++; submitted = false; reading = false;
    view?.dispose(); view = undefined; model = undefined;
    home.after(form);
    if (detailsTarget) {
      document.querySelector('[data-observatory-nav="self"]').click();
      const result = $('mineSec');
      result.tabIndex = -1; result.focus({preventScroll:true}); result.scrollIntoView({block:'start'});
    } else (opener || $('obsChartLink')).focus({preventScroll:true});
  });
  world.addEventListener('garden-render-lost',()=>{
    if (capturing) delete window.hoshimiCapture;
    view?.dispose(); view = undefined; finishShot();
  });
  reduced.addEventListener('change',()=>{if (reduced.matches) skip();});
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
      model = describeChart(readChart(), t);
      const list = $('gardenPillars'); list.replaceChildren();
      for (const { label, name } of model.pillars) {
        const group = document.createElement('div'), key = document.createElement('dt'), value = document.createElement('dd');
        key.textContent = label; value.textContent = name; group.append(key,value); list.append(group);
      }
      panel('rising'); view?.setChart(model); move('sky');
    } catch {
      if (revision === token) { detailsTarget = true; dialog.close(); }
    } finally { if (revision === token) reading = false; }
  });
  if ('openGarden' in document.documentElement.dataset) open();
}
