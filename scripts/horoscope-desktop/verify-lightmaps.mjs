// Decode the emitted Draco payloads before measuring metre scale and UV coverage.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const desktop = resolve(process.argv[2]);
const work = process.env.HOSHIMI_M2_WORK || join(desktop, 'm2-work');
const require = createRequire(join(desktop, 'export-tools/package.json'));
const { NodeIO, VertexLayout } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE).registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'draco3d.decoder': await require('draco3dgltf').createDecoderModule()});
const live=process.argv.includes('--live');
const decoded = join(work,'decoded');
await mkdir(decoded, {recursive:true});
for (const part of ['garden','hall','lantern','cedar']) {
  const file=live ? resolve('public/horoscope-scene',['garden','cedar'].includes(part)?'m5/'+part+'.glb':part+'_desktop.glb')
    : join(work,'packed',part+'_desktop.glb');
  const doc = await io.read(file);
  const extension = doc.getRoot().listExtensionsUsed().find(e => e.extensionName==='KHR_draco_mesh_compression');
  if (!extension) throw Error('Missing compressed geometry in ' + part);
  extension.dispose();
  await io.write(join(decoded,part+'.glb'),doc);
}
