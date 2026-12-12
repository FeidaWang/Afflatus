import * as THREE from 'three';
import { starFigures } from './figures.js';
import { projectStar } from './celestial.js';
import brightStars from './brightStars.json';
import outlines from './zodiac.json';

export function inscription(text, color, size = 100, existing) {
  const canvas = existing?.image ?? document.createElement('canvas');
  if (!existing) canvas.width = canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,160,160);
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '500 ' + size + 'px Georgia, "Songti SC", serif';
  ctx.fillText(text,80,83);
  const texture = existing ?? new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.needsUpdate=true;
  return texture;
}

// These positions are shared by the point sprites, constellation strokes,
// camera stops, and hit testing. Only the separate natal guide uses signs.
const DEG = Math.PI / 180;
const radius = 69;
const starPosition = (ra,dec) => new THREE.Vector3(...projectStar(ra,dec)).multiplyScalar(radius);
function direction(yaw, elevation) {
  return new THREE.Vector3(-Math.sin(yaw)*Math.cos(elevation), Math.sin(elevation),
    Math.cos(yaw)*Math.cos(elevation)).multiplyScalar(radius);
}

export function projectSign(index) {
  return outlines[index].map(path=>path.map(([ra,dec])=>starPosition(ra,dec)));
}

const figures = outlines.map((_,i)=>projectSign(i));
const wrap = angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
export const sights = figures.map(paths=>{
  const points=paths.flat();
  const azimuths=points.map(p=>Math.atan2(-p.x,p.z));
  const anchor=azimuths[0], relative=azimuths.map(a=>wrap(a-anchor));
  const left=Math.min(...relative), right=Math.max(...relative);
  const top=Math.max(...points.map(p=>Math.asin(p.y/radius)));
  return {yaw:anchor+(left+right)/2, top};
});

export function nearestSign(heading,altitude) {
  // The outlines of Aquarius and Capricorn overlap in longitude. A tap on
  // an actual vertex takes precedence over the nearest camera centre.
  if(altitude!==undefined){
    const ray=direction(heading,altitude);
    let best=radius*radius*Math.cos(2*DEG), hit;
    figures.forEach((paths,i)=>{
      for(const path of paths)for(const point of path){
        const score=point.dot(ray);
        if(score>best){best=score;hit=i;}
      }
    });
    if(hit!==undefined)return hit;
  }
  let index=0, nearest=Infinity;
  sights.forEach(({yaw},i)=>{
    const distance=Math.abs(wrap(heading-yaw));
    if(distance<nearest){index=i; nearest=distance;}
  });
  return index;
}

// Interpolate between the actual, unevenly spaced camera stops. The wrap
// belongs halfway between Pisces and Aries, not at longitude zero.
export function zodiacPosition(heading) {
  const i = nearestSign(heading);
  const offset = wrap(sights[i].yaw - heading);
  const next = (i + (offset < 0 ? 11 : 1)) % 12;
  const gap = Math.abs(wrap(sights[next].yaw - sights[i].yaw));
  return i + offset / gap;
}

export function zodiacHeading(position) {
  const start=Math.floor(position);
  const i=THREE.MathUtils.euclideanModulo(start,12);
  const yaw=sights[i].yaw;
  return yaw + wrap(sights[(i+1)%12].yaw-yaw)*(position-start);
}

export function decodeStars(buffer) {
  const view=new DataView(buffer);
  if (!view.byteLength || view.byteLength%6)throw Error('Invalid XHIP data');
  const stars=[];
  for(let i=0;i<view.byteLength;i+=6){
    const ra=view.getUint16(i,true)*360/65535-180, dec=view.getUint16(i+2,true)*180/65535-90;
    const p=starPosition(ra,dec);
    if(p.y>0)stars.push([p,view.getUint8(i+4)/25,view.getUint8(i+5)/85-.5,-1]);
  }
  return stars;
}

function attribute(geometry,name,values,size=1) {
  geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,size));
}

// Magnitude, B−V, figure index and first arrival of the tracing light.
// The core is filtered in physical pixels. Only the brightest points get a
// visible halo. A chart highlight does not replace the underlying star.
function starField(stars,uniforms) {
  const geometry=new THREE.BufferGeometry().setFromPoints(stars.map(s=>s[0]));
  attribute(geometry,'photometry',stars.flatMap(([,mag,bv,sign,arrival=-1])=>[mag,bv,sign,arrival]),4);
  const material=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, uniforms,
    vertexShader:`
      uniform float clock, pixelRatio, reveal, selected, night, zoom, fieldGain, trace;
      uniform vec3 accent;
      attribute vec4 photometry;
      varying float power,halo,diameter,sigma;
      varying vec3 tint;
      float noise(float seed){return fract(sin(seed)*43758.5453);}
      void main(){
        float mag=photometry.x;
        float bv=photometry.y;
        float altitude=position.y/69.;
        float highlight=photometry.z<0. ? 0. : reveal*(photometry.z==selected ? 1. : .30);
        // Light reaches each catalogue point with the leading edge of its strand.
        float front=trace*1.12-photometry.w;
        float flash=photometry.z==selected ? reveal*(1.-smoothstep(0.,.08,abs(front-.04))) : 0.;
        // Each star has a stable seed. Interpolate independent samples so
        // moving or zooming never re-rolls the pattern across the screen.
        float seed=dot(position,vec3(1.83,.62,1.51));
        float t=clock*(.65+1.45*noise(seed))+seed;
        float k=floor(t), f=smoothstep(0.,1.,fract(t));
        float flicker=mix(noise(k+seed*.37),noise(k+1.+seed*.37),f);
        float glint=smoothstep(.85,1.,flicker)*(1.-smoothstep(2.,6.,mag));
        float twinkle=.73+(.65-.17*altitude)*flicker;
        float bright=1.-smoothstep(-1.,4.3,mag);
        float intensity=exp2((5.15-mag)*.87);
        float detail=clamp(.85+.23*zoom,1.,1.65);
        power=(1.28*intensity/(.78+intensity)*detail+.42*highlight)*twinkle;
        power*=mix(1.,fieldGain,smoothstep(3.,7.,mag)*(1.-highlight));
        power*=smoothstep(.04,.33,altitude)*mix(.25+.7*bright,1.,night);
        vec3 white=vec3(.97,.985,1.);
        tint=mix(vec3(.62,.78,1.),white,smoothstep(-.29,.45,bv));
        tint=mix(tint,vec3(1.,.71,.44),smoothstep(.52,1.85,bv));
        tint=mix(tint,photometry.z==selected ? accent : vec3(1.,.81,.51),highlight*.76);
        halo=max(bright,highlight)+flash+.88*glint;
        float size=.40+.23*(1.-smoothstep(3.,7.2,mag))+.68*bright+.52*highlight+.84*flash+.68*glint;
        size*=.87+.25*flicker;
        sigma=max(.47,size*pixelRatio*sqrt(detail));
        diameter=ceil(6.*sigma + 22.*halo*pixelRatio);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=diameter;
      }`,
    fragmentShader:`
      varying float power,halo,diameter,sigma;
      varying vec3 tint;
      void main(){
        vec2 p=(gl_PointCoord-.5)*diameter/sigma;
        float square=dot(p,p);
        float core=exp(-.5*square);
        float aura=halo*(.21*exp(-.055*square)+.047*exp(-.009*square));
        gl_FragColor=vec4(tint*(core+aura),min(1.,power));
      }`,
  });
  return new THREE.Points(geometry,material);
}

// One screen-space ribbon for each stellar pair. Native WebGL hairlines
// become half a CSS pixel on Retina screens and disappear over the bulge.
function threads(uniforms,members) {
  const positions=[], others=[], properties=[];
  figures.forEach((paths,index)=>{
    const count=paths.reduce((n,p)=>n+p.length-1,0);
    let step=0;
    for (const [j,path] of paths.entries()) for(let i=1;i<path.length;i++){
      const pair=[path[i-1],path[i]];
      pair.forEach((_,end)=>{
        const key=outlines[index][j][i-1+end].join();
        if(!members.has(key))members.set(key,[index,(step+end)/count]);
      });
      for(const [end,side] of [[0,-1],[1,-1],[0,1],[0,1],[1,-1],[1,1]]){
        positions.push(pair[end]);
        others.push(...pair[1-end].toArray());
        properties.push(index,(step+end)/count,side*(end ? -1 : 1),side);
      }
      step++;
    }
  });
  const geometry=new THREE.BufferGeometry().setFromPoints(positions);
  attribute(geometry,'other',others,3);
  attribute(geometry,'strand',properties,4);
  return new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    side:THREE.DoubleSide,forceSinglePass:true,uniforms,
    vertexShader:`
      attribute vec3 other;
      attribute vec4 strand;
      uniform float selected;
      uniform vec2 viewport;
      varying float activeLine,progress,across;
      void main(){
        activeLine=float(strand.x == selected);
        progress=strand.y;
        vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.);
        vec4 b=projectionMatrix*modelViewMatrix*vec4(other,1.);
        vec2 delta=(b.xy*a.w-a.xy*b.w)*viewport;
        vec2 normal=vec2(-delta.y,delta.x)/max(length(delta),.0001);
        a.xy+=normal*(5.*strand.z/viewport)*a.w;
        across=strand.w*a.w;
        gl_Position=a;
      }`,
    fragmentShader:`
      uniform float reveal,trace;
      uniform vec3 accent;
      varying float activeLine,progress,across;
      void main(){
        float x=across*gl_FragCoord.w*2.5;
        float thread=.86*exp(-x*x*4.6)+.12*exp(-x*x*.71);
        float edge=mix(1.1,trace*1.12,activeLine)-progress;
        vec3 ink=mix(vec3(.50,.68,.98),accent,activeLine);
        float alpha=mix(.115,.92,activeLine)*thread*reveal*smoothstep(0.,.10,edge);
        gl_FragColor=vec4(ink,alpha);
      }`,
  }));
}

function caption(text,color) {
  const canvas=document.createElement('canvas');
  canvas.width=512; canvas.height=96;
  const ctx=canvas.getContext('2d');
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='44px Georgia, "Songti SC", serif';
  ctx.letterSpacing='5px';ctx.fillStyle=color;
  ctx.shadowBlur=9;ctx.shadowColor='#020513';
  ctx.fillText(text,256,48,490);
  const map = new THREE.CanvasTexture(canvas);
  map.userData.textWidth=Math.min(490,ctx.measureText(text).width)/96;
  map.colorSpace=THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({map,depthWrite:false,toneMapped:false,fog:false,transparent:true}));
}

export function createFirmament(redraw) {
  const sky=new THREE.Group(), chart=new THREE.Group();
  const uniforms={clock:{value:0},pixelRatio:{value:1},reveal:{value:0},selected:{value:0},
    accent:{value:new THREE.Color()},trace:{value:1},night:{value:0},zoom:{value:1},fieldGain:{value:1},viewport:{value:new THREE.Vector2()}};
  const figuresLayer=starFigures(sky,redraw);
  const members=new Map();
  chart.add(threads(uniforms,members));
  const bright=brightStars.map(([ra,dec,mag,bv])=>[starPosition(ra,dec),mag,bv,...(members.get([ra,dec].join())??[-1])]);
  sky.add(starField(bright,uniforms),chart);
  function addCatalog(buffer) {
    sky.add(starField(decodeStars(buffer),uniforms));
  }
  const labels=[];
  // The guide is an astrological overlay. Its 30-degree intervals retain
  // the angular separation of the natal Sun, Moon, and ascendant.
  const base=21*DEG;
  const guide=[];
  for(let i=0;i<720;i++){
    guide.push(direction(i*.5*DEG,base),direction((i+.44)*.5*DEG,base));
  }
  const trail=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(guide),
    new THREE.LineBasicMaterial({transparent:true,depthWrite:false,color:0xffda93,fog:false,toneMapped:false}));
  const connection=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({
    transparent:true,depthWrite:false,fog:false,color:0xffdb92,toneMapped:false,
  }));
  chart.add(trail,connection);
  function setChart(model) {
    for(const label of labels){
      chart.remove(label); label.material.map.dispose(); label.material.dispose();
    }
    labels.length=0;
    const [sun,moon]=model.markers;
    figuresLayer.load(sun.sign);
    sky.rotation.y=sights[sun.sign].yaw;
    const guideOffset=sky.rotation.y+(sun.sign*30+15)*DEG;
    const angle=THREE.MathUtils.euclideanModulo(moon.longitude-sun.longitude+180,360)-180;
    const drop=Math.abs(angle)<3 ? 3 : 0;
    const arc=Array.from({length:101},(_,i)=>{
      const u=i/100;
      return direction(guideOffset-(sun.longitude+angle*u)*DEG,base+(-drop*u+1.4*Math.sin(u*Math.PI))*DEG);
    });
    connection.geometry.setFromPoints(arc);
    connection.geometry.computeBoundingSphere();
    model.signs.forEach((name,i)=>{
      const label=caption(name.toUpperCase(),'#eaf2ff');
      label.position.copy(direction(sights[i].yaw,sights[i].top+4*DEG));
      label.userData.index=i;
      chart.add(label); labels.push(label);
    });
    model.markers.forEach(({longitude,color,symbol},i)=>{
      const at=guideOffset-longitude*DEG;
      const marker=caption(symbol,color);
      const close=model.markers.slice(0,i).some(m=>Math.cos((longitude-m.longitude)*DEG)>.996);
      const offset=i===1 ? -drop : i===2 && close ? 3 : 0;
      marker.position.copy(direction(at,base+offset*DEG));
      marker.userData.marker=i;
      chart.add(marker); labels.push(marker);
    });
  }
  function markerAt(heading,altitude) {
    const ray=direction(heading,altitude);
    let best=radius*radius*Math.cos(2*DEG), index;
    for(const label of labels) {
      if(label.userData.marker===undefined || !label.visible || !chart.visible)continue;
      const score=label.position.dot(ray);
      if(score>best){best=score;index=label.userData.marker;}
    }
    return index;
  }
  const clip=new THREE.Vector3();
  function update(camera,ratio,time,reveal,selected,trace,width,height,night,zoom,body,accent,artLevel) {
    sky.position.copy(camera.position);
    uniforms.viewport.value.set(width,height);
    uniforms.fieldGain.value=THREE.MathUtils.clamp(.95*height/(camera.fov*14),.55,1.);
    uniforms.clock.value=time; uniforms.pixelRatio.value=ratio;
    uniforms.reveal.value=reveal;
    // The additive point and line shaders output display-space colour.
    uniforms.accent.value.set(accent).convertLinearToSRGB();
    uniforms.selected.value=selected; uniforms.trace.value=trace;
    uniforms.night.value=night; uniforms.zoom.value=zoom;
    chart.visible=reveal>0;
    if(labels.length)figuresLayer.update(selected,artLevel,trace,accent,time);
    trail.material.opacity=.22*reveal;
    connection.material.opacity=.69*reveal;
    if(!chart.visible)return;
    camera.updateMatrixWorld();
    const unit=2*Math.tan(camera.fov*DEG/2)/height;
    for(const label of labels){
      const marker=label.userData.marker!==undefined;
      const active=marker && label.userData.marker===body;
      const focused=label.userData.index===selected;
      const size=label.userData.marker===2 ? 40 : 54;
      const pixels=marker ? size*(active ? 1.16+.24*Math.sin(trace*Math.PI) : .9) : width<650 ? 24 : 28;
      clip.copy(label.position).applyQuaternion(sky.quaternion).add(camera.position).applyMatrix4(camera.matrixWorldInverse);
      const scale=unit*Math.max(0,-clip.z)*pixels;
      label.scale.set(scale*512/96,scale,1);
      clip.applyMatrix4(camera.projectionMatrix);
      const side=(width*(1-Math.abs(clip.x))-label.material.map.userData.textWidth*pixels)*.5;
      const top=(1-clip.y)*height*.5;
      const edge=Math.min(THREE.MathUtils.smoothstep(side,5,28),
        THREE.MathUtils.smoothstep(top,52,88),THREE.MathUtils.smoothstep(height-top,140,175));
      label.visible=edge>0 && (marker || (!focused && width>850 && Math.abs(clip.x)>.42));
      label.material.opacity=edge*reveal*(marker || focused ? 1 : .52);
      if(!marker)label.material.color.set(focused ? accent : 0xffffff);
    }
  }
  return {sky, setChart, addCatalog, update, markerAt,dispose:figuresLayer.dispose};
}
