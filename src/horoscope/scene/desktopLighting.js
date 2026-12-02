import { FileLoader, Vector3, Vector4 } from 'three';

import { lightmapChannels as channels, validateLightingRecipe } from './lightingRecipe.js';

export async function loadDesktopLighting(loader, url, models) {
  const recipe = await new FileLoader().setResponseType('json').loadAsync(url + 'lighting.json');
  const { ok, errors } = validateLightingRecipe(recipe);
  if (!ok) throw Error(errors.join(', '));
  for (const model of models) model.scene.traverse(node => {
    if (!node.isMesh) return;
    const page = node.material.userData.m2Atlas;
    if (page === undefined ? !node.geometry.hasAttribute('_m2ao')
        : !node.geometry.hasAttribute('uv1') || !recipe.pages[page]) {
      throw Error('Incomplete desktop lighting on ' + node.name);
    }
  });
  const requests = recipe.pages.flatMap((_, i) => channels.map(name => loader.loadAsync(url + i + '-' + name + '.ktx2')));
  const results = await Promise.allSettled(requests);
  const textures = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  const dispose = () => textures.forEach(t => t.dispose());
  const failed = results.find(r => r.status === 'rejected');
  if (failed) { dispose(); throw failed.reason; }

  const lamps = { value: new Vector4(0, 0, 0, 0) };
  const reflectionWeights = new Vector4();
  const fixed = { value: 1 };
  const captureDiffuse = { value: false };
  const tint = { value: new Vector3().fromArray(recipe.eavesColor) };
  function apply(material, geometry) {
    const page = material.userData.m2Atlas;
    if (page === undefined) {
      if (!geometry.hasAttribute('_m2ao')) return;
      material.customProgramCacheKey = () => 'hoshimi-vertex-ao';
      material.onBeforeCompile = shader => {
        shader.vertexShader = 'attribute float _m2ao; varying float gardenAO;\n' + shader.vertexShader
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n gardenAO = _m2ao;');
        shader.fragmentShader = 'varying float gardenAO;\n' + shader.fragmentShader
          .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= mix(0.26, 1.0, gardenAO);');
      };
      return;
    }

    const [skyMap, fixedMap, eavesMap] = textures.slice(page * 3, page * 3 + 3);
    skyMap.channel = 1;
    material.lightMap = skyMap;
    const scale = new Vector3(...channels.map(name => recipe.pages[page][name].scale));
    material.customProgramCacheKey = () => 'hoshimi-baked-and-reflected';
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, {
        gardenFixedMap: { value: fixedMap }, gardenEavesMap: { value: eavesMap },
        gardenScale: { value: scale }, gardenGain: { value: recipe.gain }, gardenTint: tint,
        gardenLamps: lamps, gardenFixed: fixed,
        groundSpill: { value: /^M1_(moss|granite)~/.test(material.name) },
        // Match the exposed rock and shaded joinery swatches to the M0 camera.
        surfaceExposure: { value: material.name.startsWith('M1_moss~') ? 1.60 : material.name.startsWith('M1_granite~') ? 1.03 : 3.1 },
        warmResponse: { value: /M1_(timber|roof|trim|endgrain)/.test(material.name) ? 4.32 : 1.55 },
      });
      shader.fragmentShader = `
        uniform sampler2D gardenFixedMap, gardenEavesMap;
        uniform vec3 gardenScale, gardenTint;
        uniform vec4 gardenLamps;
        uniform float gardenFixed, gardenGain, warmResponse, surfaceExposure;
        uniform bool groundSpill;
      ` + shader.fragmentShader
        .replace('#include <lights_fragment_begin>', `
          #ifdef USE_CLEARCOAT
            vec3 geometryClearcoatNormal=clearcoatNormal;
            vec3 geometryViewDir=normalize(vViewPosition);
          #endif
        `)
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', `
          vec3 sky = (exp2(texture2D(lightMap, vLightMapUv).rgb * gardenScale.x) - 1.0) / gardenGain;
          vec3 fixtures = (exp2(texture2D(gardenFixedMap, vLightMapUv).rgb * gardenScale.y) - 1.0) / gardenGain;
          vec4 eaves = (exp2(texture2D(gardenEavesMap, vLightMapUv) * gardenScale.z) - 1.0) / gardenGain;
          // Rotate the sky's broad diffuse lobe by the tile normal around the baked mesh normal.
          vec3 up = viewMatrix[1].xyz;
          sky *= clamp((1.3 + 0.45 * dot(normal, up)) / (1.3 + 0.45 * dot(nonPerturbedNormal, up)), 0.7, 1.4);
          // Static canopy occlusion is present in the Cycles sky layer.
          float warm = dot(eaves, gardenLamps);
          float keyShade = warm > 0. || groundSpill ? m6KeyShade() : 1.;
          if (warm > 0.) {
            // The M2 map contains both bounced and direct light. Only the
            // direct fraction follows the shadow of the shared eaves source.
            warm *= mix(1., keyShade, .64);
            float underRail=1.-smoothstep(.85,1.62,distance(m6Position,m6KeyPosition));
            warm *= mix(1., .73, smoothstep(2.17,2.72,m6Position.y)) *
              (1.+2.8*underRail*smoothstep(2.22,2.52,m6Position.y));
          }
          vec3 transport = sky + warmResponse * vec3(0.95, 1.12, 1.08) * (fixtures * gardenFixed + gardenTint * warm);
          reflectedLight.indirectDiffuse = material.diffuseColor * transport * surfaceExposure;
          if (groundSpill && m6KeyEnergy > 0.) {
            // Low warm spill from the same source supplements the broad baked
            // lobe. Leave a small diffuse bounce in the full shadow.
            vec3 toSource = m6KeyPosition - m6Position;
            float d = length(toSource);
            float grade = 1.-smoothstep(.16,.54,m6Position.y);
            float reach = 1.-smoothstep(3.2,6.2,d);
            float incident = max(0., dot(normal,normalize(mat3(viewMatrix)*toSource)));
            float spill = .32 * m6KeyEnergy * grade * reach * incident / (3.+.21*d*d);
            reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.,.53,.23) * spill * mix(.38,1.,keyShade);
          }
          #ifdef USE_ENVMAP
            vec3 viewDir = normalize(vViewPosition);
            vec3 radiance = getIBLRadiance(viewDir, normal, material.roughness);
            reflectedLight.indirectSpecular = radiance *
              EnvironmentBRDF(normal, viewDir, material.specularColor, material.specularF90, material.roughness);
            // Rough overhead beams and roof undersides share the baked sky
            // visibility. A closed soffit cannot reflect the open panorama.
            float openSky = smoothstep(.0004,.014,dot(sky,vec3(.2126,.7152,.0722)));
            float specularShelter = smoothstep(2.22,2.56,m6Position.y)*smoothstep(.22,.72,material.roughness);
            reflectedLight.indirectSpecular *= mix(1.,openSky,specularShelter);
            #ifdef USE_CLEARCOAT
              clearcoatSpecularIndirect += getIBLRadiance(viewDir,clearcoatNormal,material.clearcoatRoughness) *
                EnvironmentBRDF(clearcoatNormal,viewDir,material.clearcoatF0,material.clearcoatF90,material.clearcoatRoughness);
            #endif
          #endif
        `);
      if (import.meta.env.DEV && import.meta.env.MODE === 'scene-capture') {
        shader.uniforms.captureDiffuse = captureDiffuse;
        shader.fragmentShader = 'uniform bool captureDiffuse;\n' + shader.fragmentShader
          .replace('#include <opaque_fragment>',
            'if (captureDiffuse) outgoingLight = totalDiffuse;\n#include <opaque_fragment>');
      }
    };
  }
  return { apply, lamps, reflectionWeights, fixed, captureDiffuse, prepare:renderer=>textures.forEach(t=>renderer.initTexture(t)), dispose };
}
