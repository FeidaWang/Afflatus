// J2000 equatorial coordinates → ecliptic coordinates. Chart orientation
// keeps ecliptic north up and east to the left. Lift the ecliptic on the dome with a conformal
// latitude transform so the whole zodiac is accessible from the garden.
const DEG = Math.PI / 180;
const tilt = 23.4392911 * DEG;
export const belt = 46 * DEG;
const lift = Math.sin(belt);
const scale = Math.cos(belt);
export function projectStar(ra,dec) {
  const x = Math.cos(ra*DEG)*Math.cos(dec*DEG);
  const y = Math.sin(ra*DEG)*Math.cos(dec*DEG);
  const z = Math.sin(dec*DEG);
  const east = y*Math.cos(tilt) + z*Math.sin(tilt);
  const north = z*Math.cos(tilt) - y*Math.sin(tilt);
  const denominator = 1+lift*north;
  return [scale*east/denominator,(north+lift)/denominator,scale*x/denominator];
}

// Offline inverse for sampling NASA's celestial map. EXRLoader starts its
// rows at the south pole. Right ascension increases to the left in the map.
export function sourceUV(x,y,z) {
  const denominator = 1-lift*y;
  const east = x*scale/denominator, north = (y-lift)/denominator;
  const eqY = east*Math.cos(tilt) - north*Math.sin(tilt);
  const eqZ = east*Math.sin(tilt) + north*Math.cos(tilt);
  return [.5-Math.atan2(eqY,z*scale/denominator)/(2*Math.PI),
    .5+Math.asin(Math.max(-1,Math.min(1,eqZ)))/Math.PI];
}
