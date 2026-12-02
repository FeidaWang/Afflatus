"""Pack scene-linear radiance and the matching Cycles visibility pass for the browser."""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import OpenImageIO as oiio

source = Path(sys.argv[1]).resolve()
dest = Path(sys.argv[2]).resolve()
full_forest = Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else None

def encode(source, output, width):
    image = oiio.ImageBuf(str(source))
    if width != 4096:
        image = oiio.ImageBufAlgo.resize(image, filtername="box", roi=oiio.ROI(0, width, 0, width//2, 0, 1, 0, 3))
    radiance = image.get_pixels(oiio.FLOAT)
    assert radiance.shape == (width//2, width, 3)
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
        subprocess.run(["node", "--input-type=module", "-e", encoder, str(png), str(output)],
                       cwd=Path(__file__).resolve().parents[2], check=True)

def sky_visibility(source):
    alpha = oiio.ImageBuf(str(source.with_name(source.stem + "-alpha.exr"))).get_pixels(oiio.FLOAT)
    assert alpha.shape == (512, 1024, 4)
    return np.rint(255 * (1 - np.clip(alpha[:, :, 3], 0, 1))).astype(np.uint8)

encode(source, dest / "shakkei-dusk.avif", 4096)
visibility = sky_visibility(source)[:, :, None]
if full_forest:
    # The mirror is 640px wide and the PMREM uses 256px faces. Both need the
    # complete tree belt, including the sugi omitted from the live background.
    encode(full_forest, dest / "shakkei-reflection.avif", 1024)
    mirror = sky_visibility(full_forest)
    visibility = np.stack((visibility[:, :, 0], mirror, mirror), axis=2)
matte = oiio.ImageBuf(visibility.copy())
assert matte.write(str(dest / "shakkei-sky.png")), matte.geterror()
