import * as THREE from 'three';
import anchors from './figureAnchors.json';
import { projectStar } from './celestial.js';

// The illustrations have three catalog reference points each. Use their
// barycentric coordinates in image space, then lift onto the same dome as
// the star field. This also handles figures that cross the RA meridian.
export function figureProjection(index) {
  const {size,points}=anchors[index];
  const [[x,y],[bx,by],[cx,cy]]=points;
  const [a,b,c]=points.map(([,,ra,dec])=>new THREE.Vector3(...projectStar(ra,dec)));
  b.sub(a);c.sub(a);
  const det=(bx-x)*(cy-y)-(cx-x)*(by-y);
  return (u,v)=>{
    const dx=u*size-x, dy=v*size-y;
    return a.clone().addScaledVector(b,(dx*(cy-y)-dy*(cx-x))/det)
      .addScaledVector(c,(dy*(bx-x)-dx*(by-y))/det).normalize();
  };
}

function surface(index){
  const geometry=new THREE.PlaneGeometry(1,1,32,32);
  const {position,uv}=geometry.attributes;
  const project=figureProjection(index);
  for(let i=0;i<position.count;i++){
    const p=project(uv.getX(i),1-uv.getY(i)).multiplyScalar(69.5);
    position.setXYZ(i,p.x,p.y,p.z);
  }
  return geometry;
}

// Keep each original engraving on disk. Its local gradient becomes the
// fine ink edge, the lighter areas a transparent wash beneath the stars.
function paint(index,map){
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true,
    uniforms:{art:{value:map},texel:{value:1/anchors[index].size},
      ink:{value:new THREE.Color()},amount:{value:0}},
    vertexShader:`varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D art;
      uniform vec3 ink; uniform float texel,amount; varying vec2 st;
      float sampleInk(vec2 at){return texture2D(art,at).r;}
      void main(){
        vec2 d=vec2(max(texel*.83,length(fwidth(st))*.52),0.);
        float value=sampleInk(st);
        vec2 slope=vec2(sampleInk(st+d)-sampleInk(st-d),sampleInk(st+d.yx)-sampleInk(st-d.yx));
        float line=smoothstep(.018,.29,length(slope));
        float wash=smoothstep(.01,.42,value);
        float cut=smoothstep(0.,.009,min(min(st.x,st.y),min(1.-st.x,1.-st.y)));
        vec3 pigment=mix(vec3(.055,.078,.14),ink,.13+.39*wash+.45*line);
        gl_FragColor=vec4(pigment,amount*cut*min(.96,.36*wash+.7*line));
      }`,
  });
  const mesh=new THREE.Mesh(surface(index),material);
  mesh.renderOrder=-3;
  return mesh;
}

export function starFigures(group,redraw){
  const loader=new THREE.TextureLoader(), loaded=new Map();
  let disposed=false;
  function load(index){
    if(loaded.has(index))return;
    loaded.set(index,null);
    loader.load('/horoscope-scene/figures/'+anchors[index].file,map=>{
      if(disposed){map.dispose();return;}
      const mesh=paint(index,map);
      loaded.set(index,mesh); group.add(mesh);redraw();
    },undefined,()=>{}); // Star positions and lines remain usable without the art.
  }
  function update(index,reveal,trace,accent,time){
    load(index);
    for(const [i,mesh] of loaded){
      if(!mesh)continue;
      const u=mesh.material.uniforms;
      if(i===index){
        u.ink.value.set(accent).convertLinearToSRGB();
        u.amount.value=reveal*(.24+.76*trace);
        mesh.userData.last=time;
      }else if(mesh.visible){
        const age=time-mesh.userData.last;
        u.amount.value=time ? Math.min(u.amount.value,Math.max(0,1-age/.28)) : 0;
      }
      mesh.visible=u.amount.value>.001;
    }
  }
  return {load,update,dispose(){
    disposed=true;
    for(const mesh of loaded.values())mesh?.material.uniforms.art.value.dispose();
  }};
}
