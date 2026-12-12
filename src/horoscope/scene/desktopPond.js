import { DataTexture, LinearFilter, Matrix4, RedFormat, Vector4 } from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import shoreline from './pond.json';

// Distance to the actual concave shoreline, sampled in metres. The unmodified
// ShapeGeometry has only boundary vertices, so interpolating vertex depth would be zero.
function bathymetry() {
  const xs=shoreline.map(p=>p[0]), zs=shoreline.map(p=>p[1]);
  const bounds=new Vector4(Math.min(...xs),Math.min(...zs),Math.max(...xs)-Math.min(...xs),Math.max(...zs)-Math.min(...zs));
  const width=160, height=100, pixels=new Uint8Array(width*height);
  for (let row=0;row<height;row++) for (let col=0;col<width;col++) {
    const x=bounds.x+(col+.5)*bounds.z/width, z=bounds.y+(row+.5)*bounds.w/height;
    let distance=Infinity;
    for (const [i,[ax,az]] of shoreline.entries()) {
      const [bx,bz]=shoreline[(i+1)%shoreline.length];
      const dx=bx-ax, dz=bz-az;
      const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
      distance=Math.min(distance, Math.hypot(x-ax-t*dx,z-az-t*dz));
    }
    pixels[row*width+col]=Math.round(255*Math.min(1,distance/2.25));
  }
  const depth=new DataTexture(pixels,width,height,RedFormat);
  depth.minFilter=depth.magFilter=LinearFilter;
  depth.needsUpdate=true;
  return {depth,bounds};
}

export function makePond(geometry, lighting, granite) {
  const water = new Reflector(geometry,{textureWidth:lighting ? 640 : 320,textureHeight:lighting ? 360 : 180,multisample:0,clipBias:.002,
    shader:{
      name:'Shakkei reflected pond',
      uniforms:{...Reflector.ReflectorShader.uniforms, waveTime:{value:0}, shore:{value:null},
        bounds:{value:null}, stone:{value:null}, depthProbe:{value:0}, mirrorGain:{value:1}},
      vertexShader:`uniform mat4 textureMatrix; varying vec4 projected; varying vec3 point;
        void main(){
          projected=textureMatrix*vec4(position,1.);
          point=(modelMatrix*vec4(position,1.)).xyz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`uniform sampler2D tDiffuse,shore,stone;
        uniform float waveTime,depthProbe,mirrorGain; uniform vec4 bounds;
        varying vec4 projected; varying vec3 point;
        vec2 gravelSeed(vec2 cell) {
          vec3 h=fract(cell.xyx*vec3(.1031,.1030,.0973));
          h+=dot(h,h.yzx+33.33);
          return fract((h.xx+h.yz)*h.zy);
        }
        float gravel(vec2 uv) {
          vec2 cell=floor(uv), f=fract(uv);
          float first=4.,second=4.,shade=0.;
          for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
            vec2 offset=vec2(float(x),float(y)),seed=gravelSeed(cell+offset);
            vec2 delta=offset+.16+.68*seed-f;
            float d=dot(delta,delta);
            if(d<first){second=first;first=d;shade=seed.x;}
            else second=min(second,d);
          }
          float rounded=smoothstep(.02,.22,second-first)*(1.-smoothstep(.025,.38,first));
          return mix(.90,mix(.86,1.22,shade),rounded);
        }
        void main(){
          vec2 p=point.xz;
          float shoreDist=texture2D(shore,(p-bounds.xy)/bounds.zw).r;
          float depth=.055+1.25*smoothstep(0.,1.,shoreDist);
          vec2 slope=vec2(.011*cos(dot(p,vec2(6.1,2.2))+waveTime*.78)
            +.005*cos(p.y*14.1-waveTime*.57),.013*cos(dot(p,vec2(-2.8,8.1))-waveTime*.64));
          vec3 n=normalize(vec3(slope.x,1.,slope.y)), eye=normalize(cameraPosition-point);
          float mu=clamp(dot(n,eye),0.,1.);
          float fresnel=.0204+.9796*pow(1.-mu,5.);
          vec2 reflectedUV=clamp(projected.xy/projected.w+slope*(.13+.14*mu),.002,.998);
          vec3 mirror=texture2D(tDiffuse,reflectedUV).rgb;
          float path=depth/sqrt(1.-(1.-mu*mu)/(1.333*1.333));
          vec2 floorUv=p-eye.xz*path*.45+slope*depth;
          vec3 mineral=texture2D(stone,floorUv*1.7).rgb;
          vec3 bed=vec3(.021,.032,.039)*(.74+2.3*mineral)*gravel(floorUv*vec2(10.,13.));
          vec3 transmittance=exp(-vec3(2.1,1.5,1.1)*path);
          vec3 body=mix(vec3(.003,.006,.012),bed,transmittance);
          gl_FragColor=vec4(body*(1.-fresnel)+mirror*fresnel*mirrorGain,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          if(depthProbe>.5) gl_FragColor=vec4(vec3(shoreDist),1.);
        }`,
    }});
  const {depth,bounds}=bathymetry();
  const u=water.material.uniforms;
  u.shore.value=depth; u.bounds.value=bounds; u.stone.value=granite;
  const renderMirror=water.onBeforeRender;
  const cameraWorld=new Matrix4(), projection=new Matrix4(), priorLights=new Vector4();
  let priorFixed=-1, priorEnvironment=-1;
  water.onBeforeRender = function(renderer,scene,camera) {
    // A stationary reflection can be resampled by moving ripples. Refresh the
    // actual mirrored scene as soon as the camera, lamps or sky changes.
    if (cameraWorld.equals(camera.matrixWorld) && projection.equals(camera.projectionMatrix)
        && (!lighting || (priorLights.equals(lighting.reflectionWeights) && priorFixed===lighting.fixed.value))
        && priorEnvironment===scene.environmentIntensity) return;
    renderMirror.call(this,renderer,scene,camera);
    cameraWorld.copy(camera.matrixWorld); projection.copy(camera.projectionMatrix);
    if(lighting){priorLights.copy(lighting.reflectionWeights); priorFixed=lighting.fixed.value;}
    priorEnvironment=scene.environmentIntensity;
  };
  water.invalidateReflection=()=>{priorFixed=-1;};
  const release=water.dispose;
  water.dispose=()=>{depth.dispose();release();};
  return water;
}
