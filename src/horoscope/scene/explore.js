import { Box3, MathUtils, Raycaster, Vector3 } from 'three';
import { sights } from './astrolabe.js';

// Offsets from the authored camera track. The sky and the path share a lens.
const stations = {
  gate: [1, 0, 0],
  pond: [2, .53, -.21],
  maple: [3, -.03, .06],
  lamps: [4, 0, 0],
  sky: [7, 0, 0],
};
const wrap = (n,period) => MathUtils.euclideanModulo(n+period/2,period)-period/2;
export function focusPose(place,index,origin,yaw) {
  const [progress,offset,pitch]=stations[place];
  const angle=place==='sky' ? sights[index].yaw-sights[origin].yaw : offset;
  return {progress, yaw:yaw+wrap(angle-yaw,Math.PI*2), pitch, zoom:1};
}

// Pick the pond's actual shoreline and simple volumes around the gate,
// lantern alcove and main hall. Avoid testing the individual leaves.
const landmarks = [
  ['lamps',new Box3(new Vector3(-7,0,24),new Vector3(-4,3,25))],
  ['maple',new Box3(new Vector3(-4,0,22),new Vector3(5,5,26))],
  ['gate',new Box3(new Vector3(-3,0,-.3),new Vector3(3,5,.3))],
];
function pick(raycaster,water) {
  if(raycaster.intersectObject(water,false).length)return ['pond'];
  for(const [name,bounds] of landmarks)if(raycaster.ray.intersectsBox(bounds))return [name];
  const dir=raycaster.ray.direction;
  if(dir.y>.27)return ['sky',Math.atan2(-dir.x,dir.z),Math.asin(dir.y)];
}

// Only the rendered world owns these gestures. Date fields and the chart
// controls keep their native keyboard, scroll, and touch behaviour.
export function bindExploration(host,canvas,camera,water,events,{enabled,look,home,select}) {
  const touches=new Map(), raycaster=new Raycaster();
  function target(event){
    const box=canvas.getBoundingClientRect();
    raycaster.setFromCamera({x:2*(event.clientX-box.left)/box.width-1,y:1-2*(event.clientY-box.top)/box.height},camera);
    return pick(raycaster,water);
  }
  const point=e=>({x:e.clientX,y:e.clientY});
  let start, distance;
  function pinch(){
    const [a,b]=touches.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!enabled() || e.button!==0)return;
    host.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId,point(e));
    start=touches.size===1 ? point(e) : null;
    if(touches.size===2)distance=pinch();
  },events);
  canvas.addEventListener('pointermove',e=>{
    const last=touches.get(e.pointerId);
    if(!enabled())return;
    if(!last){
      if(e.pointerType==='mouse')canvas.classList.toggle('targeted',Boolean(target(e)));
      return;
    }
    touches.set(e.pointerId,point(e));
    if(touches.size===2){
      const next=pinch();
      if(next && distance)look(0,0,next/distance);
      distance=next;
    } else if(touches.size===1) {
      if(start && Math.hypot(e.clientX-start.x,e.clientY-start.y)<5)return;
      const origin=start||last;
      start=null;
      const scale=camera.fov*Math.PI/180/host.clientHeight;
      look((origin.x-e.clientX)*scale,(e.clientY-origin.y)*scale,1);
    }
  },events);
  canvas.addEventListener('pointerup',e=>{
    if(start && enabled() && touches.has(e.pointerId)) {
      const destination=target(e);
      if(destination)select(...destination);
    }
    touches.delete(e.pointerId);start=null;
  },events);
  canvas.addEventListener('lostpointercapture',e=>{touches.delete(e.pointerId);start=null;},events);
  canvas.addEventListener('wheel',e=>{
    if(!enabled() || e.ctrlKey)return;
    e.preventDefault();
    look(0,0,Math.exp(-MathUtils.clamp(e.deltaY,-180,180)*.0018));
  },{...events,passive:false});
  host.addEventListener('keydown',e=>{
    if(!enabled() || e.altKey || e.metaKey || e.ctrlKey)return;
    const keys={ArrowUp:[0,.09,1],ArrowDown:[0,-.09,1],ArrowLeft:[-.13,0,1],ArrowRight:[.13,0,1],
      '+':[0,0,1.15],'=':[0,0,1.15],'-':[0,0,1/1.15]};
    if(e.key==='Home')home();
    else if(Object.hasOwn(keys,e.key))look(...keys[e.key]);
    else return;
    e.preventDefault();
  },events);
}

// Scale down only during an expensive flight. Once the camera settles, give
// the sky the screen's native density within a per-frame pixel budget.
export function restingRatio(width,height,dpr,desktop,sky) {
  if(!sky)return Math.min(dpr,width<650 ? 1.25 : 1.5);
  const budget=desktop ? 5_500_000 : 2_750_000;
  return Math.min(dpr,Math.max(1,Math.sqrt(budget/(width*height))));
}
