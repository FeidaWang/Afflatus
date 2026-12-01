#!/bin/bash
set -euo pipefail

# Run from the repository with an astra-out argument, or directly from derived/desktop.
here=$(cd "$(dirname "$0")" && pwd)
source_dir=$here
if [[ -f "$here/source/geometry.py" ]]; then source_dir="$here/source"; fi
astra=$(cd "${1:-$here/../..}" && pwd)
desktop="$astra/derived/desktop"
work="$desktop/m1-work"
master="$astra/master/phase1_shakkei/garden_with_shakkei_v009_pilot_merged.blend"
blender=/Applications/Blender.app/Contents/MacOS/Blender
python=/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13

mkdir -p "$work" &&
caffeinate -i -s "$blender" -b --disable-autoexec "$master" --python-exit-code 1 -P "$source_dir/bake-clumps.py" -- "$work/clumps.exr" &&
caffeinate -i -s "$blender" -b --disable-autoexec "$master" --python-exit-code 1 -P "$source_dir/geometry.py" -- "$work" &&
caffeinate -i -s "$python" "$source_dir/textures.py" "$astra" "$work" &&
node "$source_dir/pack.mjs" "$desktop" &&
"$python" "$source_dir/inventory.py" "$desktop" "$desktop/M1-textures.md"
