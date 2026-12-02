import * as T from 'three';

export function createLanternAtmosphere(scene, anchors, trail) {
  const slices = 20;
  const plane = new T.PlaneGeometry(2,2);
  const geometry = new T.InstancedBufferGeometry().copy(plane);
  plane.dispose();
  geometry.instanceCount = slices;
  geometry.setAttribute('slice',new T.InstancedBufferAttribute(Float32Array.from({length:slices},(_,i)=>i),1));
  const volumeMaterial = new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    uniforms:{radius:{value:0},energy:{value:0},nearPlane:{value:0}},
    vertexShader:`
      attribute float slice;
      uniform float radius,nearPlane;
      varying vec3 cell;
      varying float thickness;
      void main() {
        vec3 center = (modelViewMatrix * vec4(0.,0.,0.,1.)).xyz;
        float stride = 2./${slices}.;
        float front = -1. + stride*slice;
        // Integrate the visible part of the near slice as the eye enters the fog.
        float visibleFront = max(front,(center.z+nearPlane)/radius);
        thickness = clamp(front+stride-visibleFront,0.,stride);
        float z = min(1.,visibleFront+.5*thickness);
        float sliceRadius = sqrt(max(0.,1.-z*z));
        cell = vec3(position.xy*sliceRadius,z);
        gl_Position = projectionMatrix * vec4(center+radius*vec3(cell.xy,-z),1.);
      }`,
    fragmentShader:`
      uniform float energy,radius;
      varying vec3 cell;
      varying float thickness;
      void main() {
        float size = dot(cell,cell);
        float haze = pow(max(0.,1.-size),2.)*.30;
        float halo = pow(max(0.,1.-size*4.4),3.)*1.75;
        // Air scattering starts outside the paper. A smooth inner boundary
        // keeps a depth slice from drawing a circular patch on the shade.
        float air = smoothstep(.145,.26,sqrt(size)*radius);
        gl_FragColor = vec4(1.,.48,.16,(haze+halo)*air*thickness*energy);
        #include <colorspace_fragment>
      }`,
    toneMapped:false,
  });
  function volume(x,y,z,radius,level) {
    const material = volumeMaterial.clone();
    material.uniforms.radius.value = radius;
    const mesh = new T.Mesh(geometry,material);
    mesh.position.set(x,y,z);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = 2;
    mesh.onBeforeRender = (_,__,camera) => { material.uniforms.nearPlane.value = camera.near; };
    scene.add(mesh);
    return {mesh,level};
  }
  volumeMaterial.dispose();
  const eaves = anchors.map(([x,y,z])=>volume(x,y-.29,z,.76,.18));
  const path = trail.map(([x,z])=>volume(x+.30,1,z,.82,.22));
  let enabled = true;
  function update(weights, fixed) {
    for (const [i,{mesh,level}] of eaves.entries()) {
      mesh.visible = enabled && weights[i] > 0;
      mesh.material.uniforms.energy.value = level*weights[i];
    }
    for (const {mesh,level} of path) {
      mesh.visible = enabled && fixed > 0;
      mesh.material.uniforms.energy.value = level*fixed;
    }
  }
  return {update, capture(value) { enabled=value; }};
}
