/* ============================================================
   Where the seats went, as a 3D map (the card on the Victorian Assembly page).
   A real basemap (Esri grey canvas tiles, re-projected onto the map file's Albers
   plane), every seat as a flat translucent fill in its leader's colour, and a
   tinted-glass column on each seat that changed hands, as tall as the fall in the
   2022 winner's first-preference share. Free rotation, Google-Maps-style flights,
   and a Summary panel of three linked charts (charts.js).
   Loaded on demand by electionsVisual.js, which owns the data: this file draws
   what it is given (mountSeatMap) and redraws when told (update).
   ============================================================ */
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { TH, bbox, clamp01, ease, lerp, mixHex, timeline } from './anim.js';
import { makeCharts } from './charts.js';

const UNIT = 10;                 // map units of column height per point of fall
const SIDE = 26;                 // column width, map units
const AXIS = 35;                 // full scale of a column, points
const FILL = TH.fill;            // opacity of a seat's fill over the basemap
const NEUTRAL = '#8A93A3';
const INK = '#16191A';
const pts = (v) => `−${v.toFixed(1)}`;
const fall = (s) => s.fall;
const isMetro = (s) => String(s.area).includes('metropolitan');
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const signature = (seats) => seats.map((s) => `${s.id}|${s.party}|${s.prior}|${s.changed}|${s.fall.toFixed(1)}`).join(',');

const icon = (path) => `<svg viewBox="0 0 20 20" aria-hidden="true">${path}</svg>`;
const chartCard = (name) => `<article class="cc" data-chart="${name}"><header><h4></h4><span class="tag"></span></header><div class="lg"></div><div class="plot"></div></article>`;
const skeleton = (T) => `<div class="el-v3d-board">
  <div class="el-v3d-stage">
    <div class="tip" hidden></div>
    <div class="el-v3d-card card" hidden></div>
    <div class="el-v3d-cos"></div>
    <svg class="el-v3d-ruler ruler" aria-hidden="true"></svg>
    <div class="attr">Esri · HERE · Garmin · © OpenStreetMap contributors</div>
    <div class="tools" role="group" aria-label="${T('Map view', '地图视角')}">
      <button type="button" data-view="state">${T('VIC', '全州')}</button><button type="button" data-view="metro">${T('MEL', '墨市')}</button>
      <span class="sep"></span>
      <button type="button" data-turn="-1" aria-label="${T('Rotate left', '向左转')}">${icon('<path d="M6 6.5A6 6 0 1 1 4.5 12"/><path d="M6 2.5v4h4"/>')}</button>
      <button type="button" data-turn="1" aria-label="${T('Rotate right', '向右转')}">${icon('<path d="M14 6.5A6 6 0 1 0 15.5 12"/><path d="M14 2.5v4h-4"/>')}</button>
      <button type="button" class="el-v3d-tilt" aria-label="${T('Tilt', '俯视或斜视')}">${icon('<path d="M10 2.5l7 4-7 4-7-4z"/><path d="M3 10.5l7 4 7-4"/>')}</button>
      <button type="button" class="el-v3d-north" aria-label="${T('North up', '回到正北')}"><svg viewBox="-12 -12 24 24" aria-hidden="true"><g class="el-v3d-compass"><path class="n" d="M0,-10 L4,2 L0,0 L-4,2Z"/><path class="s" d="M0,10 L4,-2 L0,0 L-4,-2Z"/></g></svg></button>
      <span class="sep"></span>
      <button type="button" class="el-v3d-replay" aria-label="${T('Replay', '重播')}">${icon('<path d="M7 5l8 5-8 5z" class="f"/>')}</button>
    </div>
  </div>
  <aside class="summary" tabindex="0" aria-label="${T('Summary', '概览')}">
    <div class="sum-h"><h3>${T('Summary', '概览')}</h3><span class="el-v3d-n"></span></div>
    ${chartCard('seats')}
    ${chartCard('region')}
    ${chartCard('fall')}
  </aside>
</div>`;

/**
 * Draws the map into `host`. data = { seats: [{ id, n, d, b, c, area, party, prior, changed, fall, dPrior, tcp }],
 * overlay, parties, lang, areaName(id) }; onSelect(id | null) is called when a seat is chosen here.
 * Returns { update(data), select(id), destroy() }. Throws if WebGL is not available.
 */
export function mountSeatMap(host, data, { onSelect } = {}) {
  const T = (en, zh) => (data.lang === 'zh' ? zh : en);
  const S = data.seats.map((s) => ({ ...s }));
  const byId = Object.fromEntries(S.map((s) => [s.id, s]));
  const partyOf = (id) => data.parties.find((p) => p.id === id);
  const pc = (id) => partyOf(id)?.color ?? NEUTRAL;
  const pn = (id) => (partyOf(id) ? partyOf(id)[data.lang === 'zh' ? 'zh' : 'en'] : T('No lead', '未领先'));
  const tag = (id) => `<span class="tag"><i style="background:${pc(id)}"></i>${pn(id)}</span>`;
  const areaName = (id) => data.areaName(id);
  const changed = () => S.filter((s) => s.changed);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const touchLayout = window.matchMedia('(max-width: 560px), (hover: none) and (pointer: coarse)');
  const $ = (selector) => host.querySelector(selector);
  host.innerHTML = skeleton(T);
  // Like the page's own charts: a click that chooses a seat here must not reach the page's click-away handlers.
  host.addEventListener('click', (e) => e.stopPropagation());
  const cards = Object.fromEntries(['seats', 'region', 'fall'].map((name) => [name, $(`[data-chart="${name}"]`)]));
  cards.seats.querySelector('h4').textContent = T('Seats by party, 2022 → 2026', '各党席位 2022 → 2026');
  cards.region.querySelector('h4').textContent = T('Where Labor’s 2022 seats went', '工党 2022 年席位去向');
  cards.fall.querySelector('h4').textContent = T('Fall in the 2022 winner’s first preferences', '2022 当选党首选票降幅');
  const { seatsChart, regionChart, fallChart } = makeCharts({ S, T, pn, pc, areaName, parties: data.parties });
  // played: the opening has finished once; skipping: it is shown without motion; stale: new data arrived while
  // it ran; wanted: the seat the page has selected.
  let played = false, skipping = false, stale = false, wanted = null, current0 = signature(S);

  /* ---------- state + charts ---------- */
  // Columns that have risen. Once the opening has played this is simply every seat that changed hands.
  const risen = new Set();
  const landed = { has: (id) => (played ? Boolean(byId[id]?.changed) : risen.has(id)), add: (id) => risen.add(id), clear: () => risen.clear() };
  const filt = { party: null, region: null };
  let selectedId = null, hoverId = null;
  const passes = (s) => (!filt.party || s.party === filt.party) && (!filt.region || s.area === filt.region);
  const charts = [
    seatsChart(cards.seats, { onParty: (p) => setFilter({ party: filt.party === p ? null : p, region: null }) }),
    regionChart(cards.region, { onRegion: (r) => setFilter({ region: filt.region === r ? null : r, party: null }) }),
    fallChart(cards.fall, { onPick: (id) => select(id), onHover: (id) => hover(id) }),
  ];
  function renderCharts() {
    const state = { landed, keep: passes, party: filt.party, region: filt.region, sel: selectedId, hot: hoverId };
    charts.forEach((c) => c.render(state));
    const n = changed().filter((s) => landed.has(s.id) && passes(s)).length;
    $('.el-v3d-n').innerHTML = `<b>${n}</b>/ ${S.length} ${T('seats flipped', '席换手')}`;
  }

  /* ---------- scene ---------- */
  const el = $('.el-v3d-stage');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  el.prepend(renderer.domElement);
  const view = renderer.domElement;   // on a phone the toolbar sits under the canvas, so the canvas is shorter than the stage
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(TH.bg);
  scene.fog = new THREE.Fog(TH.bg, 1, 2);
  const camera = new THREE.PerspectiveCamera(30, 1, 5, 120000);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, minPolarAngle: 0.05, maxPolarAngle: 1.38, zoomSpeed: 0.9, rotateSpeed: 0.7, enabled: false, screenSpacePanning: false, autoRotateSpeed: 0.35 });
  controls.addEventListener('start', () => { controls.autoRotate = false; });

  const bb = bbox(S), mb = bbox(S.filter(isMetro));
  const [cx, cz] = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2];
  const world = new THREE.Group();
  world.position.set(-cx, 0, -cz);
  scene.add(world);
  const flat = (x, y, h = 0) => [x, h, y];
  const segs = (rings, h) => rings.flatMap((p) => p.flatMap((a, i) => { const b = p[(i + 1) % p.length]; return [...flat(a.x, a.y, h), ...flat(b.x, b.y, h)]; }));
  const lineMesh = (pos, color, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  };

  /* ---------- basemap: real map tiles, re-projected from Web Mercator onto the model's Albers plane ---------- */
  const RAD = Math.PI / 180;
  // The same fit as fittedProjection() in scripts/build-election-geography.mjs, over Victoria's bounds.
  const project = (() => {
    const [w, e, s, n] = [140.9617, 149.9763, -39.1345, -33.9806], [p1, p2] = [s + (n - s) / 6, n - (n - s) / 6];
    const [s1, s2] = [Math.sin(p1 * RAD), Math.sin(p2 * RAD)], nn = (s1 + s2) / 2, c = Math.cos(p1 * RAD) ** 2 + 2 * nn * s1;
    const rho = (lat) => Math.sqrt(c - 2 * nn * Math.sin(lat * RAD)) / nn, rho0 = rho((s + n) / 2), lon0 = (w + e) / 2;
    const raw = (lon, lat) => { const th = nn * (lon - lon0) * RAD; return [rho(lat) * Math.sin(th), rho0 - rho(lat) * Math.cos(th)]; };
    const xs = [[w, s], [w, n], [e, s], [e, n]].map((p) => raw(...p)[0]), k = 10000 / (Math.max(...xs) - Math.min(...xs));
    return (lon, lat) => { const [x, y] = raw(lon, lat); return [5000 + x * k, -y * k]; };
  })();
  // Tiles are recoloured by brightness into the theme's water, land and road tones, and fade into the background with distance.
  const mapU = { uLo: { value: new THREE.Color(TH.map[0]) }, uMid: { value: new THREE.Color(TH.map[1]) }, uHi: { value: new THREE.Color(TH.map[2]) }, uRange: { value: new THREE.Vector4(...TH.range) }, uBg: { value: new THREE.Color(TH.bg) }, uNear: { value: 1 }, uFar: { value: 2 } };
  const mapVert = `varying vec2 vUv; varying float vD;
    void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`;
  const mapFrag = `uniform sampler2D map; uniform vec3 uLo, uMid, uHi, uBg; uniform vec4 uRange; uniform float uNear, uFar; varying vec2 vUv; varying float vD;
    void main(){
      float l = dot(texture2D(map, vUv).rgb, vec3(0.299, 0.587, 0.114));
      vec3 c = mix(mix(uLo, uMid, smoothstep(uRange.x, uRange.y, l)), uHi, smoothstep(uRange.z, uRange.w, l));
      gl_FragColor = vec4(mix(c, uBg, smoothstep(uNear, uFar, vD)), 1.0);
      #include <colorspace_fragment>
    }`;
  const texLoader = new THREE.TextureLoader();
  /** One zoom level of tiles over a [west, south, east, north] box; higher levels draw over lower ones. */
  function tileLayer(z, [w, s, e, n], order) {
    const N = 2 ** z, col = (lon) => Math.floor(((lon + 180) / 360) * N), row = (lat) => Math.floor(((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * N);
    const lonOf = (x) => (x / N) * 360 - 180, latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) / RAD;
    for (let x = col(w); x <= col(e); x++) for (let y = row(n); y <= row(s); y++) {
      const g = new THREE.PlaneGeometry(1, 1, 8, 8), pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) { const [px, py] = project(lonOf(x + uv.getX(i)), latOf(y + 1 - uv.getY(i))); pos.setXYZ(i, px, 0, py); }
      const mat = new THREE.ShaderMaterial({ uniforms: { ...mapU, map: { value: null } }, vertexShader: mapVert, fragmentShader: mapFrag, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = order;
      mesh.visible = false;
      mesh.frustumCulled = false;
      world.add(mesh);
      texLoader.load(`https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${TH.tiles}/MapServer/tile/${z}/${y}/${x}`, (t) => { t.anisotropy = renderer.capabilities.getMaxAnisotropy(); mat.uniforms.map.value = t; mesh.visible = true; });
    }
  }
  tileLayer(6, [132, -44, 156, -29], -30);         // south-east Australia, for the horizon
  tileLayer(8, [140.6, -39.5, 150.4, -33.7], -20);  // Victoria
  tileLayer(11, [144.4, -38.5, 145.75, -37.45], -10); // Greater Melbourne

  // Columns: tinted glass in exactly the party colour the charts use, no edge lines and no white. Solid towards the
  // top and clearer at the foot, one face a shade darker so the form reads, a lighter cap of the same hue, and a slow
  // band travelling upwards that only deepens the colour.
  const colTime = { value: 0 };
  const colVert = `varying vec2 vUv; varying vec3 vN;
    void main(){ vUv = uv; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const colFrag = `uniform vec3 uC; uniform float uDim, uGlow, uH, uTime, uPhase; varying vec2 vUv; varying vec3 vN;
    void main(){
      if (vN.y < -0.5) discard;
      float top = step(0.5, vN.y), t = smoothstep(0.0, 1.0, vUv.y);
      float flow = pow(0.5 + 0.5 * sin(6.2832 * (vUv.y * uH / 240.0 - uTime * 0.3 + uPhase)), 10.0);
      vec3 c = mix(uC * (abs(vN.x) > 0.5 ? 0.8 : 1.0), mix(uC, vec3(1.0), 0.32), top);
      float a = mix(mix(0.2, 0.9, t) + flow * 0.1, 1.0, top);
      gl_FragColor = vec4(c, min(1.0, a + uGlow * 0.18) * (1.0 - uDim * 0.93));
      #include <colorspace_fragment>
    }`;
  // A crisp ring on the ground that spreads from a column as it breaks through; nothing is drawn there at rest.
  const shockGeo = new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);

  const loader = new SVGLoader();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const ringGeo = new THREE.RingGeometry(0.86, 1, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);   // square pulse on the selected seat
  const seats = {}, borders = [];
  for (const s of S) {
    const data = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${s.d}"/></svg>`);
    const fill = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(data.paths.flatMap((p) => SVGLoader.createShapes(p)), 1).rotateX(Math.PI / 2), fill);   // (x, y) -> (x, 0, y)
    mesh.userData.seat = s.id;
    world.add(mesh);
    const rings = data.paths.flatMap((p) => p.subPaths).map((sp) => sp.getPoints()), c = pc(s.party);
    borders.push(...segs(rings, 0.6));
    const x = { s, mesh, fill, rings, col: c, a: 0, dim: 0, edgeOn: 0, p: 0 };
    {
      x.edge = lineMesh(segs(rings, 1.2), c, 0);
      x.colMat = new THREE.ShaderMaterial({ vertexShader: colVert, fragmentShader: colFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uC: { value: new THREE.Color(c) }, uDim: { value: 0 }, uGlow: { value: 0 }, uH: { value: 0 }, uTime: colTime, uPhase: { value: Math.random() } } });
      x.column = new THREE.Mesh(boxGeo, x.colMat);
      x.column.position.set(...flat(s.c[0], s.c[1], 0));
      x.column.userData.seat = s.id;
      x.column.renderOrder = 3;
      x.halo = new THREE.Mesh(shockGeo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false }));
      x.halo.position.set(...flat(s.c[0], s.c[1], 1.5));
      x.halo.renderOrder = 2;
      world.add(x.edge, x.halo, x.column);
    }
    seats[s.id] = x;
  }
  world.add(lineMesh(borders, TH.line, 1));
  { // region boundaries, a little brighter
    const outline = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${data.overlay}"/></svg>`);
    world.add(lineMesh(segs(outline.paths.flatMap((p) => p.subPaths).map((sp) => sp.getPoints()), 0.9), TH.region, 0.9));
  }
  const pulse = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: INK, transparent: true, depthWrite: false }));
  pulse.visible = false;
  world.add(pulse);

  function paintSeat(id) {
    const x = seats[id], sel = id === selectedId;
    x.fill.color.set(x.col);
    x.fill.opacity = (sel ? FILL.sel : x.a) * (1 - x.dim * 0.92);
    if (!x.column) return;
    x.edge.material.opacity = x.edgeOn * (1 - x.dim * 0.93);
    x.colMat.uniforms.uDim.value = x.dim;
    x.colMat.uniforms.uGlow.value = id === hoverId || sel ? 1 : 0;
  }
  // Column size follows the zoom: at the state view the columns are several times larger than in Melbourne, all by
  // the same factor, so heights stay comparable and the ruler follows.
  let colK = 1;
  function setColumn(id, p, r = 1) {   // p = height (may overshoot 1 while it springs), r = raw progress of the rise
    const x = seats[id];
    x.p = p;
    x.r = r;
    x.column.visible = p > 0;
    x.colMat.uniforms.uH.value = p * fall(x.s) * UNIT;
    paintSeat(id);
  }

  /* ---------- seat names: one under every seat, seats that changed hands first; those that would overlap are hidden ---------- */
  const places = S.map((s) => {
    const n = document.createElement('span');
    n.className = 'place';
    n.textContent = s.n;
    n.hidden = true;
    el.appendChild(n);
    return { n, id: s.id, width: 0, transform: '', p: new THREE.Vector3(s.c[0] - cx, 0, s.c[1] - cz) };
  });
  const placeByElement = new Map(places.map((place) => [place.n, place]));

  /* ---------- camera: a map view is {x, z, w, polar, az}; w = visible ground width ---------- */
  const tanV = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const distOf = (w) => w / (2 * tanV() * camera.aspect);
  function apply(v) {
    controls.target.set(v.x, 0, v.z);
    camera.position.setFromSphericalCoords(distOf(v.w), v.polar, v.az).add(controls.target);
    camera.lookAt(controls.target);
  }
  function current() {
    const sp = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    return { x: controls.target.x, z: controls.target.z, w: sp.radius * 2 * tanV() * camera.aspect, polar: sp.phi, az: sp.theta };
  }
  function fitBox(box, { polar = 0.92, az, pad = 1.15, minW = 0, lift = 0.1 } = {}) {
    const [x0, z0, x1, z1] = box, [w, h] = [x1 - x0, z1 - z0];
    const width = Math.max(minW, w * pad, (h * pad * camera.aspect) / Math.max(0.55, Math.cos(polar) + 0.35));
    return { x: (x0 + x1) / 2 - cx, z: (z0 + z1) / 2 - h * lift - cz, w: width, polar, az: az ?? current().az };
  }
  const VIEWS = {
    top: () => fitBox(bb, { polar: 0.001, az: 0, pad: 1.04, lift: 0 }),
    state: () => fitBox(bb, { polar: 0.85, az: -0.18, pad: 1.0, lift: 0.04 }),
    metro: () => fitBox(mb, { polar: 0.98, az: -0.26, pad: 1.0, lift: 0.1 }),
  };
  /** Van Wijk & Nuij smooth zoom-and-pan (the path Google Maps and Mapbox flyTo take), tilt and turn eased alongside. */
  function flight(from, to, { rho = 1.42, speed = 1.15, min = 0.9, max = 2.8 } = {}) {
    const rho2 = rho * rho, [dx, dz] = [to.x - from.x, to.z - from.z], u1 = Math.hypot(dx, dz), [w0, w1] = [from.w, to.w];
    let S0, u, w;
    const b = (i) => (w1 * w1 - w0 * w0 + (i ? -1 : 1) * rho2 * rho2 * u1 * u1) / (2 * (i ? w1 : w0) * rho2 * u1);
    const r = (i) => Math.log(Math.sqrt(b(i) * b(i) + 1) - b(i));
    if (u1 < 1e-3 || !isFinite(r(0)) || !isFinite(r(1))) {
      const k = w1 < w0 ? -1 : 1;
      S0 = Math.abs(Math.log(w1 / w0)) / rho;
      u = () => 0;
      w = (s) => Math.exp(k * rho * s);
    } else {
      const r0 = r(0);
      S0 = (r(1) - r0) / rho;
      w = (s) => Math.cosh(r0) / Math.cosh(r0 + rho * s);
      u = (s) => (w0 * ((Math.cosh(r0) * Math.tanh(r0 + rho * s) - Math.sinh(r0)) / rho2)) / u1;
    }
    let dAz = to.az - from.az; dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    return {
      dur: Math.min(max, Math.max(min, S0 / speed + Math.abs(to.polar - from.polar) * 0.6)),
      at(t) {
        const k = ease.inOut(t), s = k * S0, f = S0 ? u(s) : 0;
        return { x: from.x + dx * f, z: from.z + dz * f, w: S0 ? w0 * w(s) : lerp(w0, w1, k), polar: lerp(from.polar, to.polar, k), az: from.az + dAz * k };
      },
    };
  }
  let fly = null, free = false, home = 'metro';
  function flyTo(to) {
    controls.autoRotate = false;
    if (reduced) { apply(to); return; }
    controls.enabled = false;
    fly = { f: flight(current(), to), t0: performance.now() };
  }
  function setHome(name) {
    home = name;
    host.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
  }

  /* ---------- focus: one seat, or a filter (a party from chart 1, a region from chart 2); the rest dims ---------- */
  const dimTo = {};
  let focusLine = null;
  const lineMat = new LineMaterial({ color: INK, linewidth: 2.5, transparent: true, depthTest: false });
  function outline(id) {
    if (focusLine) { world.remove(focusLine); focusLine.geometry.dispose(); focusLine = null; }
    pulse.visible = Boolean(id);
    if (!id) return;
    const x = seats[id], ring = x.rings.reduce((a, b) => (b.length > a.length ? b : a)), c = !x.s.changed ? INK : pc(x.s.party);
    const g = new LineGeometry();
    g.setPositions([...ring, ring[0]].flatMap((p) => flat(p.x, p.y, 2)));
    lineMat.color.set(c);
    focusLine = new Line2(g, lineMat);
    focusLine.renderOrder = 3;
    world.add(focusLine);
    pulse.material.color.set(c);
    pulse.position.set(...flat(x.s.c[0], x.s.c[1], 2));
  }
  function refocus() {
    for (const s of S) dimTo[s.id] = selectedId ? (s.id === selectedId ? 0 : 1) : passes(s) ? 0 : 1;
    renderCharts();
  }
  const filterView = () => {
    const list = S.filter(passes);
    return list.length ? fitBox(bbox(list), { polar: 0.9, pad: 1.2, minW: 1400, lift: 0.08 }) : VIEWS[home]();
  };
  function setFilter(next) {
    if (!free) return;
    if (selectedId) select(selectedId);
    Object.assign(filt, next);
    refocus();
    flyTo(filt.party || filt.region ? filterView() : VIEWS[home]());
  }
  const card = $('.el-v3d-card');
  function showCard(s) {
    const c = s.changed ? pc(s.party) : INK;
    card.style.setProperty('--c', c);
    const tcp = Array.isArray(s.tcp) && s.tcp.length === 2 ? s.tcp : null;
    const delta = `${s.dPrior > 0 ? '+' : '−'}${Math.abs(s.dPrior ?? 0).toFixed(1)}`;
    const primary = T(`${pn(s.prior)} primary`, `${pn(s.prior)}首选票`);
    card.innerHTML = `<div class="k">${esc(areaName(s.area))}</div><div class="nm">${esc(s.n)}</div>`
      + `<div class="fl"><i style="background:${pc(s.prior)}"></i>${pn(s.prior)}<span class="ar">2022 → 2026</span><i style="background:${pc(s.party)}"></i>${pn(s.party)}</div>`
      + (!s.changed ? (s.prior && s.dPrior != null ? `<div class="row"><span class="k">${T('Held', '守住')}</span><b>${primary} ${delta}</b></div>` : '')
        : `<div class="row"><span class="k">${primary}</span><span class="big">${pts(fall(s))}<small>${T('pts', '点')}</small></span>`
          + `<div class="bar"><span style="width:${Math.min(100, (fall(s) / AXIS) * 100)}%;background:${c}"></span></div><div class="scale"><span>0</span><span>−${AXIS}</span></div></div>`)
      + (tcp ? `<div class="row"><span class="k">${T('Two-candidate', '两候选人')}</span><b>${tcp.map(({ pct }) => pct.toFixed(1)).join(' / ')}</b>`
        + `<div class="bar">${tcp.map(({ party, pct }) => `<span style="width:${pct}%;background:${pc(party)}"></span>`).join('')}</div></div>` : '');
    card.hidden = false;
  }
  function setSelected(id) {
    if (id === selectedId || (id && !seats[id])) return;
    const prev = selectedId;
    selectedId = id;
    outline(id);
    refocus();
    [prev, id].forEach((sid) => sid && paintSeat(sid));
    card.hidden = !id;
    if (id) {
      showCard(byId[id]);
      if (free) flyTo(fitBox(byId[id].b, { polar: 0.98, pad: 2.3, minW: 760, lift: 0.2 }));
    } else if (free) flyTo(filt.party || filt.region ? filterView() : VIEWS[home]());
  }
  // A choice made here: toggles like the page's own charts, and tells the page.
  function select(id) {
    const next = id === selectedId ? null : id;
    setSelected(next);
    wanted = next;
    onSelect?.(next);
  }
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (selectedId) select(selectedId);
    else if (filt.party || filt.region) setFilter({ party: null, region: null });
  });
  function hover(id) {
    if (id === hoverId) return;
    const prev = hoverId;
    hoverId = id;
    [prev, id].forEach((sid) => sid && paintSeat(sid));
    charts[2].point(hoverId, selectedId);   // marks the column only: redrawing under the pointer would swallow the click
  }

  /* ---------- picking + tooltip ---------- */
  const pickables = Object.values(seats).flatMap((x) => (x.column ? [x.column, x.mesh] : [x.mesh]));
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false).find((h) => h.object.visible);
    return hit ? hit.object.userData.seat : null;
  }
  const tip = el.querySelector('.tip');
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    const click = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5 && e.button === 0;
    down = null;
    if (!click || !free) return;
    const id = pick(e);
    if (id) { if (id !== selectedId) select(id); } else if (selectedId) select(selectedId);
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons || !free) { tip.hidden = true; return; }
    const id = pick(e);
    hover(id);
    renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
    tip.hidden = !id || id === selectedId;
    if (tip.hidden) return;
    const s = byId[id], r = el.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(s.n)}</b> ${tag(s.prior)}→${tag(s.party)}${!s.changed ? '' : ` <span class="m">${pts(fall(s))}</span>`}`;
    tip.style.left = `${e.clientX - r.left + 14}px`;
    tip.style.top = `${e.clientY - r.top + 12}px`;
  });
  renderer.domElement.addEventListener('pointerleave', () => { tip.hidden = true; hover(null); });

  /* ---------- per-frame overlays: values on the three tallest columns, seat names, ruler ---------- */
  const v3 = new THREE.Vector3();
  const toScreen = (x, h, z) => { v3.set(x - cx, h, z - cz).project(camera); return [(v3.x * 0.5 + 0.5) * view.clientWidth, (-v3.y * 0.5 + 0.5) * view.clientHeight, v3.z]; };
  const cosEl = $('.el-v3d-cos');
  const callouts = S.map((s) => {
    const n = document.createElement('div');
    n.className = 'co';
    n.innerHTML = '<div class="lb"><b></b></div><i></i>';
    n.hidden = true;
    cosEl.appendChild(n);
    return { s, n, popAt: -1e9 };
  });
  const POP = 1700;   // ms a value stays up after its column lands
  const overlap = (a, list) => list.some((q) => a[0] < q[2] && a[2] > q[0] && a[1] < q[3] && a[3] > q[1]);
  function layoutOverlays() {
    const W = view.clientWidth, H = view.clientHeight, placed = [], now = performance.now();
    // values: every column shows its number for a moment when it reaches full height; the three tallest keep theirs
    const order = callouts.filter(({ s }) => landed.has(s.id) && seats[s.id].dim < 0.5 && s.id !== selectedId)
      .sort((a, b) => (b.popAt > now - POP) - (a.popAt > now - POP) || b.popAt - a.popAt || fall(b.s) - fall(a.s));
    let kept = 0;
    const up = new Set();   // hidden is only written once per callout, so a pop animation is not restarted mid-way
    for (const c of order) {
      const age = now - c.popAt, fresh = age < POP;
      if (!fresh && kept >= 3) break;
      const [sx, sy, z] = toScreen(c.s.c[0], fall(c.s) * UNIT * colK, c.s.c[1]);
      const bw = 60, box = [sx - bw / 2, sy - 44, sx + bw / 2, sy];
      if (z > 1 || sx < bw / 2 || sx > W - bw / 2 || sy < 50 || sy > H || overlap(box, placed)) continue;
      placed.push(box);
      if (!fresh) kept++;
      up.add(c);
      c.n.style.opacity = fresh && kept >= 3 ? Math.min(1, (POP - age) / 300) : 1;
      c.n.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    }
    for (const c of callouts) if (c.n.hidden === up.has(c)) c.n.hidden = !up.has(c);
    for (const pl of places) {
      if (!pl.width) continue;
      v3.copy(pl.p).project(camera);
      const [sx, sy] = [(v3.x * 0.5 + 0.5) * W, (-v3.y * 0.5 + 0.5) * H + 13];   // just under the foot of the column
      const half = pl.width / 2, box = [sx - half - 3, sy - 7, sx + half + 3, sy + 7];
      const show = seats[pl.id].dim < 0.5 && v3.z < 1 && sx > half && sx < W - half && sy > 0 && sy < H && !overlap(box, placed);
      if (pl.n.hidden === show) pl.n.hidden = !show;
      if (!show) continue;
      placed.push(box);
      const transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
      if (transform !== pl.transform) {
        pl.transform = transform;
        pl.n.style.transform = transform;
      }
    }
  }
  const ruler = $('.el-v3d-ruler');
  let rulerKey = '';
  function layoutRuler() {
    // screen height of 10 points at the middle of the view
    const t = controls.target, a = toScreen(t.x + cx, 0, t.z + cz)[1], b = toScreen(t.x + cx, 10 * UNIT * colK, t.z + cz)[1];
    const step = Math.max(0, a - b), key = step.toFixed(0);
    if (key !== rulerKey) {
      rulerKey = key;
      const base = 236, marks = [10, 20, 30].filter((v) => (v / 10) * step < 220);
      ruler.innerHTML = step < 4 ? '' : `<line x1="8" x2="8" y1="${base}" y2="${base - (marks.length ? (marks.at(-1) / 10) * step : 0)}"/>`
        + `<line x1="4" x2="12" y1="${base}" y2="${base}"/>` + marks.map((v) => `<line x1="4" x2="12" y1="${base - (v / 10) * step}" y2="${base - (v / 10) * step}"/><text x="16" y="${base - (v / 10) * step + 3}">−${v}</text>`).join('')
        + `<text x="16" y="${base + 3}">0 ${T('PTS', '点')}</text>`;
    }
  }

  /* ---------- intro ---------- */
  const tl = timeline();
  function reset() {
    free = false; fly = null; controls.enabled = false; filt.party = filt.region = null;
    setSelected(null);
    apply(VIEWS.top());
    setHome('metro');
    landed.clear();
    for (const x of Object.values(seats)) {
      x.col = pc(x.s.prior); x.a = FILL.on; x.dim = 0; x.edgeOn = 0; dimTo[x.s.id] = 0;
      if (x.column) setColumn(x.s.id, 0); else paintSeat(x.s.id);
    }
    refocus();
  }
  function camItem(start, view, dur) {
    let f;
    tl.add(start, dur, (_, p) => apply(f.at(p)), { e: ease.linear, begin: () => { f = flight(current(), VIEWS[view]()); } });
  }
  function build() {
    tl.clear();
    // 1 · the flat 2022 map (every seat in its 2022 winner's colour) tilts back into 3D; seats held fade to a faint fill.
    camItem(0.4, 'state', 2.1);
    tl.add(1.0, 0.8, (p) => S.filter((s) => !s.changed).forEach((s) => { seats[s.id].a = lerp(FILL.on, FILL.held, p); paintSeat(s.id); }), { e: ease.linear });
    // 2 · seats that changed hands take the colour of the 2026 leader, west to east, with an outline.
    const xs = changed().map((s) => s.c[0]), [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    for (const s of changed()) {
      tl.add(2.0 + ((s.c[0] - x0) / (x1 - x0)) * 1.0, 0.5, (p) => { const x = seats[s.id]; x.col = mixHex(pc(s.prior), pc(s.party), p); x.a = lerp(FILL.on, FILL.changed, p); x.edgeOn = p * 0.7; paintSeat(s.id); });
    }
    // 3 · columns shoot up out of the map one after another, largest fall first: a fast rise that overshoots and
    //     springs back, with a flash on the ground as each breaks through; its number pops as it first reaches the top.
    const spring = (t) => (t >= 1 ? 1 : 1 - Math.exp(-10 * t) * Math.cos(18 * t));   // stiff: at the top in 0.2 s, 17% over, one short kick back
    changed().sort((a, b) => fall(b) - fall(a)).forEach((s, i) => {
      const t = 2.7 + i * 0.075;
      tl.add(t, 1.2, (p, r) => setColumn(s.id, p, r), { e: spring });
      tl.at(t + 0.21, () => {
        landed.add(s.id); renderCharts();
        if (skipping) return;
        const c = callouts.find((q) => q.s === s);
        c.popAt = performance.now();
        c.n.classList.remove('pop'); void c.n.offsetWidth; c.n.classList.add('pop');
      });
    });
    // 4 · fly into Greater Melbourne.
    camItem(8.2, 'metro', 2.6);
    tl.at(10.9, () => {
      free = true; controls.enabled = true; controls.autoRotate = !skipping && !touchLayout.matches;
      played = true;
      if (stale) settle();
      setSelected(wanted);
    });
  }
  function play() {
    played = false;
    skipping = reduced;
    reset();
    build();
    if (skipping) tl.skip(); else tl.play();
  }

  /* ---------- tools ---------- */
  $('.el-v3d-replay').onclick = play;
  host.querySelectorAll('[data-view]').forEach((b) => {
    b.onclick = () => {
      if (!free) return;
      setHome(b.dataset.view);
      filt.party = filt.region = null;
      if (selectedId) select(selectedId); else { refocus(); flyTo(VIEWS[home]()); }
    };
  });
  const compass = $('.el-v3d-compass');
  host.querySelectorAll('[data-turn]').forEach((b) => { b.onclick = () => { if (free) flyTo({ ...current(), az: current().az + (Number(b.dataset.turn) * Math.PI) / 4 }); }; });
  $('.el-v3d-tilt').onclick = () => { if (free) { const v = current(); flyTo({ ...v, polar: v.polar > 0.7 ? 0.3 : 1.15 }); } };
  $('.el-v3d-north').onclick = () => { if (free) flyTo({ ...current(), az: 0 }); };

  /* ---------- resize + loop ---------- */
  function resize() {
    const w = view.clientWidth, h = view.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    lineMat.resolution.set(w, h);
  }
  // The charts are redrawn for a new width only: their panel also changes height when a seat is named in it,
  // and redrawing then would replace the column under the pointer.
  const summary = $('.summary');
  let chartWidth = 0;
  const resizer = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      if (target === view) {
        resize();
        if (touchLayout.matches) controls.autoRotate = false;
      } else if (target === summary) {
        const width = summary.clientWidth;
        if (width !== chartWidth) {
          chartWidth = width;
          renderCharts();
        }
      } else {
        // A culled name keeps its real width, so it cannot toggle on the next frame.
        placeByElement.get(target).width = contentRect.width;
      }
    }
  });
  resizer.observe(view);
  resizer.observe(summary);
  places.forEach(({ n }) => resizer.observe(n));
  resize();
  let lastNow = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    tl.tick(now);
    if (fly) {
      const t = clamp01((now - fly.t0) / 1000 / fly.f.dur);
      apply(fly.f.at(t));
      if (t === 1) { fly = null; if (free) controls.enabled = true; }
    } else if (controls.enabled) controls.update();
    for (const [id, x] of Object.entries(seats)) {
      const goal = dimTo[id] ?? 0;
      if (Math.abs(x.dim - goal) > 0.001) { x.dim += (goal - x.dim) * Math.min(1, dt * 7); paintSeat(id); }
    }
    const d = camera.position.distanceTo(controls.target);
    scene.fog.near = d * 1.2;
    scene.fog.far = d * 4;
    mapU.uNear.value = scene.fog.near;
    mapU.uFar.value = scene.fog.far;
    colK = THREE.MathUtils.clamp((current().w / VIEWS.metro().w) ** 0.8, 1, 4.5);
    colTime.value = reduced ? 0 : now / 1000;
    for (const x of Object.values(seats)) {
      if (!x.column) continue;
      const wide = SIDE * colK * THREE.MathUtils.clamp(1 / Math.sqrt(Math.max(x.p, 0.01)), 0.85, 1.4);   // thick as it breaks through, slimmer when stretched
      x.column.scale.set(wide, Math.max(0.01, x.p * fall(x.s) * UNIT * colK), wide);
      // the shock ring: spreads and fades over the first third of the rise, while the column itself flares
      const e = x.r < 1 ? Math.min(1, x.r / 0.35) : 1;
      x.halo.scale.setScalar(SIDE * colK * (0.8 + 5 * (1 - (1 - e) ** 3)));
      x.halo.material.opacity = (1 - e) * 0.85 * (1 - x.dim * 0.93);
      x.colMat.uniforms.uGlow.value = Math.max(x.s.id === hoverId || x.s.id === selectedId ? 1 : 0, (1 - e) * 2);
    }
    if (pulse.visible) {
      const ph = reduced ? 0.4 : (now / 1500) % 1;
      pulse.scale.setScalar(SIDE * (1.2 + ph * 6));
      pulse.material.opacity = (1 - ph) * 0.7;
    }
    compass.style.transform = `rotate(${THREE.MathUtils.radToDeg(current().az)}deg)`;
    camera.updateMatrixWorld(); // Project the overlays with the same camera as this frame's canvas.
    layoutOverlays();
    layoutRuler();
    renderer.render(scene, camera);
  };

  /* ---------- new data: the same scene, restyled without motion ---------- */
  function restyle(x) {
    const c = pc(x.s.party);
    x.edge.material.color.set(c);
    x.colMat.uniforms.uC.value.set(c);
    x.halo.material.color.set(c);
    const co = callouts.find((q) => q.s === x.s);
    co.n.style.setProperty('--c', c);
    co.n.querySelector('b').textContent = pts(fall(x.s));
  }
  function order() {   // names of seats that changed hands get first call on the room
    const rank = (pl) => (byId[pl.id].changed ? -1000 - fall(byId[pl.id]) : 0);
    places.sort((a, b) => rank(a) - rank(b));
  }
  function settle() {
    stale = false;
    for (const x of Object.values(seats)) {
      restyle(x);
      x.col = pc(x.s.party);
      x.a = x.s.changed ? FILL.changed : FILL.held;
      x.edgeOn = x.s.changed ? 0.7 : 0;
      setColumn(x.s.id, x.s.changed ? 1 : 0);
    }
    order();
    outline(selectedId);
    if (selectedId) showCard(byId[selectedId]);
    refocus();
  }
  function update(next) {
    const sig = signature(next.seats);
    if (sig === current0) return;
    current0 = sig;
    for (const s of next.seats) if (byId[s.id]) Object.assign(byId[s.id], { party: s.party, prior: s.prior, changed: s.changed, fall: s.fall, dPrior: s.dPrior, tcp: s.tcp });
    if (played) settle(); else { stale = true; Object.values(seats).forEach(restyle); order(); }
  }

  /* ---------- start: the opening plays the first time the map is on screen; nothing is drawn while it is off ---------- */
  Object.values(seats).forEach(restyle);
  order();
  reset();
  let started = false;
  const watcher = new IntersectionObserver(([entry]) => {
    renderer.setAnimationLoop(entry.isIntersecting ? frame : null);
    if (entry.intersectionRatio >= 0.35 && !started) { started = true; play(); }
  }, { threshold: [0, 0.35] });
  watcher.observe(el);

  return {
    update,
    select(id) { wanted = id ?? null; if (played) setSelected(wanted); },
    destroy() {
      watcher.disconnect();
      resizer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material ?? [])) { m.uniforms?.map?.value?.dispose(); m.dispose(); } });
      renderer.dispose();
      renderer.forceContextLoss();
      host.innerHTML = '';
    },
  };
}
