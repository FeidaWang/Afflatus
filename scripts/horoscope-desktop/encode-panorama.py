"""Pack scene-linear radiance and the matching Cycles visibility pass for the browser."""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import OpenImageIO as oiio

source = Path(sys.argv[1]).resolve()
dest = Path(sys.argv[2]).resolve()
radiance = oiio.ImageBuf(str(source)).get_pixels(oiio.FLOAT)
assert radiance.shape == (2048, 4096, 3)
# A reversible shoulder gives the blue-hour sky more browser texture codes
# while retaining bright texels above the exposure range. No display transform.
assert np.isfinite(radiance).all() and radiance.min() >= 0
unit = 8 * radiance / (1 + 8 * radiance)
encoded = np.where(unit <= .0031308, unit * 12.92, 1.055 * unit ** (1 / 2.4) - .055)
# Keep a 16-bit source for the local libaom encoder in the site's Sharp build.
with tempfile.TemporaryDirectory() as work:
    png = Path(work) / "radiance.png"
    image = oiio.ImageBuf(np.rint(encoded * 65535).astype(np.uint16))
    assert image.write(str(png)), image.geterror()
    encoder = """import sharp from 'sharp';
    await sharp(process.argv[1]).toColourspace('rgb16')
      .avif({quality:66, effort:5, bitdepth:10, chromaSubsampling:'4:4:4'}).toFile(process.argv[2]);"""
    subprocess.run(["node", "--input-type=module", "-e", encoder, str(png), str(dest / "shakkei-dusk.avif")],
                   cwd=Path(__file__).resolve().parents[2], check=True)

alpha = oiio.ImageBuf(str(source.with_name(source.stem + "-alpha.exr"))).get_pixels(oiio.FLOAT)
assert alpha.shape == (512, 1024, 4)
visibility = np.rint(255 * (1 - np.clip(alpha[:, :, 3], 0, 1))).astype(np.uint8)
matte = oiio.ImageBuf(visibility[:, :, None].copy())
assert matte.write(str(dest / "shakkei-sky.png")), matte.geterror()
print("Radiance range:", float(radiance.min()), float(radiance.max()))
