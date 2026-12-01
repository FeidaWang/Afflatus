"""Combine the native autumn moss colour samples and evaluated surface elevation in world space."""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import OpenImageIO as oiio

native = Path(sys.argv[1])
dest = Path(sys.argv[2]).resolve()
resolution = 384
# The central beds get more texels per metre than the distant strip beyond the gate.
axis = (np.arange(resolution * 2) + .5) / (resolution * 2)
x, z = np.meshgrid(np.interp(axis,[0,.12,.88,1],[-26,-9,9,26]),
                   np.interp(axis,[0,.12,.90,1],[-16,-4,26,32]))
passes = {}
for index in range(oiio.ImageBuf(str(native)).nsubimages):
    layer = oiio.ImageBuf(str(native),index,0)
    name = layer.spec().channelnames[0].split(".")[1]
    if name in ("Diffuse Color","Position"):
        image = layer.get_pixels(oiio.FLOAT)
        col = ((x+26)/52*image.shape[1]).astype(int)
        row = ((z+16)/48*image.shape[0]).astype(int)
        passes[name] = image[row,col]
colour = passes["Diffuse Color"]
data = np.dstack((colour[:, :, :2], passes["Position"][:, :, 2]))
data[colour[:, :, 1]<.001] = [.045,.085,0]
data[:, :, :2] /= .22
# Saturated uplands use the exported ridge geometry; this range resolves the garden in millimetres.
data[:, :, 2] = (data[:, :, 2]+.18)/.48
data = data.reshape(resolution,2,resolution,2,3).mean(axis=(1,3))
with tempfile.TemporaryDirectory() as temp:
    png = Path(temp) / "field.png"
    image = oiio.ImageBuf(np.rint(np.clip(data,0,1)*255).astype(np.uint8))
    assert image.write(str(png)), image.geterror()
    subprocess.run(["node","--input-type=module","-e","""import sharp from 'sharp';
      await sharp(process.argv[1]).avif({quality:52,chromaSubsampling:'4:4:4',effort:6}).toFile(process.argv[2]);""",
      str(png),str(dest)],cwd=Path(__file__).resolve().parents[2],check=True)
