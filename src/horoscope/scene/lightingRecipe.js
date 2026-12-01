export const lightmapChannels = ['sky', 'fixed', 'eaves'];

export function validateLightingRecipe(recipe) {
  const errors = [];
  if (!Number.isFinite(recipe?.gain) || recipe.gain <= 0) errors.push('gain must be positive');
  if (!Array.isArray(recipe?.eavesColor) || recipe.eavesColor.length !== 3 ||
      !recipe.eavesColor.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
    errors.push('eavesColor must contain three linear RGB values');
  }
  let bytes = 0;
  if (!Array.isArray(recipe?.pages) || !recipe.pages.length) {
    errors.push('missing lightmap pages');
  } else {
    recipe.pages.forEach((page,i) => {
      for (const key of lightmapChannels) {
        const map = page?.[key];
        if (!Number.isFinite(map?.scale) || map.scale <= 0 || !Number.isSafeInteger(map.bytes) || map.bytes <= 0) {
          errors.push('invalid ' + key + ' lightmap on page ' + i);
        } else {
          bytes += map.bytes;
        }
      }
    });
  }
  if (bytes > 8_000_000) errors.push('lightmaps exceed 8 MB');
  return { ok:errors.length === 0, errors };
}
