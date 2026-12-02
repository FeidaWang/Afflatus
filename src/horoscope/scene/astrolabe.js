import * as THREE from 'three';

const TAU = Math.PI * 2;
const point = (radius, angle, depth = 0) => new THREE.Vector3(radius*Math.cos(angle),radius*Math.sin(angle),depth);

function line(points, color, loop = false) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({color, toneMapped:false});
  return loop ? new THREE.LineLoop(geometry,material) : new THREE.Line(geometry,material);
}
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

function label(dial,text,color,at,scale,size) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:inscription(text,color,size),toneMapped:false,depthWrite:false}));
    sprite.position.copy(at); sprite.scale.setScalar(scale); dial.add(sprite);
}

export function makeAstrolabe() {
  const dial = new THREE.Group();
  const ring = (radius,color) => line(Array.from({length:192},(_,i)=>point(radius,i*TAU/192)),color,true);
  dial.add(ring(1,'#d3ac71'),ring(.966,'#947f62'),ring(.77,'#d3ac71'),ring(.55,'#726855'),ring(.12,'#e9c27b'));
  const ticks = [];
  for(let i=0;i<180;i++){
    const a = i*TAU/180;
    ticks.push(point(i%15===0 ? .77 : i%5===0 ? .895 : .94,a),point(.966,a));
  }
  dial.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks),new THREE.LineBasicMaterial({color:0xbea074})));
  const signs = 'ARI TAU GEM CAN LEO VIR LIB SCO SAG CAP AQU PIS'.split(' ');
  signs.forEach((sign,i)=>label(dial,sign,'#e6c899',point(.855,(i+.5)*TAU/12),.165,61));
  const compass = [];
  for(let i=0;i<16;i++) compass.push(point(i%2 ? .023 : i%4===0 ? .16 : .082,i*TAU/16));
  dial.add(line(compass,'#f6d195',true));
  return dial;
}

export function makeMarkers(markers) {
  const dial=new THREE.Group();
  const centers = [];
  markers.forEach(({longitude,symbol,color},i)=>{
    const angle = longitude*Math.PI/180;
    const at = point(.72-i*.095,angle,.008);
    dial.add(line([point(.13,angle),point(.96,angle)],color));
    const marker = new THREE.Mesh(new THREE.SphereGeometry(.024,16,12),new THREE.MeshBasicMaterial({color}));
    marker.position.copy(at); dial.add(marker);
    label(dial,symbol,color,at.clone().add(new THREE.Vector3(0,.067,.02)),.14,92);
    centers.push(at);
  });
  dial.add(line(centers,'#a2a9aa',centers.length>2));
  return dial;
}
