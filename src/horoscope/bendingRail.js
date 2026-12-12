// One continuous hairline. Only the small highlighted section travels.
// The camera drives the compass directly. Ordinary menus interpolate between
// item centres and can reverse course from their current position.
const ns = 'http://www.w3.org/2000/svg';
function svg(name, attributes) {
  const node = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function bendingRail(host, {compass = false} = {}) {
  const rail = svg('svg', {class:'bending-rail', 'aria-hidden':'true', focusable:'false'});
  const dots = svg('g', {class:'rail-dots'});
  const stroke = svg('g', {});
  const bend = 'C-13 0 -10 -7 0 -7 S13 0 26 0';
  const line = svg('path', {d:`M-600 0 H-26 ${bend} H600`, class:'rail-line'});
  const light = svg('path', {d:`M-26 0 ${bend}`, class:'rail-light'});
  const star = svg('path', {d:'M0 -5Q.6 -.6 4.7 0 Q.6 .6 0 5 Q-.6 .6 -4.7 0 Q-.6 -.6 0 -5Z', class:'rail-star'});
  stroke.append(line, light);
  rail.append(dots, stroke, star);
  host.append(rail);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, count = 0, position = 0, target = 0, strength = 1, trace = 1;
  let start = 0, from = 0, initialHeight = 1, frame = 0, pressed = false, hovered = -1;

  // A shallow second bend previews a pointer target without moving the star.
  // Keep the path commands identical so the two sides interpolate smoothly.
  function preview() {
    if (compass || !width || !count) return;
    const delta = hovered < 0 ? 0 : (hovered-position)*width/count;
    const shoulder = side => {
      const at = side*Math.max(42, side*delta);
      const y = side*delta > 40 ? (pressed ? -5 : -3) : 0;
      return `H${at-16} c8 0 10 ${y} 16 ${y} s8 ${-y} 16 ${-y}`;
    };
    line.setAttribute('d', `M-600 0 ${shoulder(-1)} H-26 ${bend} ${shoulder(1)} H600`);
  }
  function render() {
    if (!width || !count) return;
    // A cyclic compass rolls out through one edge and in through the other.
    const x = (position + .5) / count * width;
    const edge = Math.min(1, 2 * count * Math.min(x,width-x)/width);
    const height = strength * edge * (pressed && (compass || hovered === position) ? 1.28 : 1);
    stroke.style.transform = `translate(${x}px,14px) scaleY(${height})`;
    star.style.transform = `translate(${x}px,${14 - height * 7}px) scale(${1 + .38 * (1 - trace)})`;
    light.style.opacity = edge * (.58 + .42 * trace);
    star.style.opacity = edge * (.7 + .3 * trace);
  }
  function resize() {
    width = rail.clientWidth;
    if (compass) {
      dots.replaceChildren(...Array.from({length:count}, (_,i) =>
        svg('circle', {cx:(i+.5)*width/count, cy:14, r:1.4})));
    }
    preview();
    render();
  }
  new ResizeObserver(resize).observe(rail);

  function draw(index, length, progress = 1, level = 1) {
    if (index === position && length === count && progress === trace && level === strength) return;
    position = index;
    trace = progress;
    strength = level;
    if (length !== count) { count = length; resize(); }
    else render();
  }
  function tick(now) {
    const u = Math.min(1, Math.max(0, (now - start) / 250));
    const eased = u*u*(3 - 2*u);
    const lift = initialHeight + (1-initialHeight)*eased;
    draw(from + (target - from) * eased, count, 1, lift * (1 - 2.4 * eased * (1-eased)));
    frame = u < 1 ? requestAnimationFrame(tick) : 0;
    if (!frame) preview();
  }
  function select(index, length, instant = false) {
    if (index === target && count === length && !instant) return;
    cancelAnimationFrame(frame);
    frame = 0;
    release();
    target = index;
    if (instant || reduced.matches || !width || count !== length) {
      draw(index, length);
      return;
    }
    initialHeight = strength;
    from = position;
    start = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function release() {
    pressed = false;
    hovered = -1;
    preview();
    render();
  }
  host.addEventListener('pointerdown', e => {
    if (reduced.matches || e.button !== 0) return;
    pressed = true;
    preview();
    render();
  });
  for (const event of ['pointerup','pointercancel','pointerleave']) host.addEventListener(event, release);
  if (!compass) host.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse' || reduced.matches) return;
    hovered = Array.from(host.querySelectorAll('button')).indexOf(e.target.closest('button'));
    if (!frame) preview();
  });
  reduced.addEventListener('change', () => {
    release();
    if (reduced.matches && frame) select(target, count, true);
  });
  return {draw, select, element:rail, get position(){return position;}};
}
