#!/bin/bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
source_dir=$here
if [[ -f "$here/source/geometry.py" ]]; then source_dir="$here/source"; fi
astra_path="$here/../.."
mode=m2
for arg in "$@"; do
  case "$arg" in
    --m1) mode=m1 ;;
    --from-m1) mode=cached ;;
    -*) echo "Use [astra-out] [--m1 | --from-m1]" >&2; exit 2 ;;
    *) astra_path=$arg ;;
  esac
done
astra=$(cd "$astra_path" && pwd)
desktop="$astra/derived/desktop"
work="$desktop/m1-work"
master="$astra/master/phase1_shakkei/garden_with_shakkei_v009_pilot_merged.blend"
blender=/Applications/Blender.app/Contents/MacOS/Blender
python=/Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13
export PYTHONDONTWRITEBYTECODE=1

if [[ $mode != cached ]]; then
  mkdir -p "$work" &&
  caffeinate -i -s "$blender" -b --disable-autoexec "$master" --python-exit-code 1 -P "$source_dir/bake-clumps.py" -- "$work/clumps.exr" &&
  caffeinate -i -s "$blender" -b --disable-autoexec "$master" --python-exit-code 1 -P "$source_dir/geometry.py" -- "$work" &&
  caffeinate -i -s "$python" "$source_dir/textures.py" "$astra" "$work" || exit $?
fi
if [[ $mode == m1 ]]; then
  node "$source_dir/pack.mjs" "$desktop" &&
  "$python" "$source_dir/inventory.py" "$desktop" "$desktop/M1-textures.md"
  exit
fi

# Each bake has its own intermediates, EXRs and .blend. A previous successful
# delivery stays readable if Blender or an encoder exits during a rebuild.
HOSHIMI_M2_WORK=$(mktemp -d "$desktop/m2-build.XXXXXX")
HOSHIMI_M2_BLEND="$desktop/hoshimi_${HOSHIMI_M2_WORK##*/}.blend"
export HOSHIMI_M2_WORK HOSHIMI_M2_BLEND
"$python" "$source_dir/lightmap_geometry.py" "$desktop" &&
caffeinate -i -s "$blender" -b --disable-autoexec --python-exit-code 1 -P "$source_dir/lightmap_scene.py" -- "$desktop" &&
caffeinate -i -s "$blender" -b --disable-autoexec "$HOSHIMI_M2_BLEND" --python-exit-code 1 -P "$source_dir/lightmap_bake.py" &&
caffeinate -i -s "$python" "$source_dir/lightmap_encode.py" "$desktop" &&
node "$source_dir/pack.mjs" "$desktop" --lightmaps &&
node "$source_dir/verify-lightmaps.mjs" "$desktop" &&
"$python" "$source_dir/lightmap_verify.py" "$desktop" &&
cp -R "$HOSHIMI_M2_WORK/lightmaps" "$HOSHIMI_M2_WORK/packed/" &&
echo "Verified desktop delivery: $HOSHIMI_M2_WORK/packed"
