type Exhibition = {
  element: HTMLElement;
  viewport: HTMLElement;
  links: HTMLAnchorElement[];
  counter: HTMLElement;
  start: number;
  distance: number;
  limit: number;
  rendered: number;
};

const galleries: Exhibition[] = [...document.querySelectorAll<HTMLElement>('[data-exhibition]')].map(element => ({
  element,
  viewport: element.querySelector<HTMLElement>('.exhibition-window')!,
  links: [...element.querySelectorAll<HTMLAnchorElement>('a[data-frame]')],
  counter: element.querySelector<HTMLElement>('[data-exhibition-count]')!,
  start: 0,
  distance: 0,
  limit: 0,
  rendered: 0,
}));
const preference = matchMedia('(prefers-reduced-motion: reduce)');
const touch = matchMedia('(hover: none) and (pointer: coarse)');
const typeLinks = new Map(
  [...document.querySelectorAll<HTMLAnchorElement>('.photo-type-index a')].map(link => [decodeURIComponent(link.hash.slice(1)), link]),
);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
let enabled = false;
let swipeOnly = false;
let animation = 0;
let lastFrame = 0;
let tabbedAt = -Infinity;
let currentType: HTMLAnchorElement | undefined;
let native: { gallery: Exhibition; pageY: number; timer: number } | undefined;

function target(gallery: Exhibition) {
  return gallery.distance
    ? clamp((window.scrollY - gallery.start) / gallery.distance, 0, 1) * gallery.limit
    : 0;
}

function updateCounter(gallery: Exhibition) {
  const fraction = gallery.limit ? clamp(gallery.rendered / gallery.limit, 0, 1) : 0;
  const index = Math.round(fraction * (gallery.links.length - 1));
  const text = String(index + 1).padStart(2, '0');
  if (gallery.counter.textContent !== text) gallery.counter.textContent = text;
}

function positionRail(gallery: Exhibition, x: number) {
  gallery.viewport.scrollLeft = x;
  gallery.rendered = gallery.viewport.scrollLeft;
  updateCounter(gallery);
}

function updateTypeIndex() {
  if (!typeLinks.size) return;
  const active = galleries.findLast(gallery => enabled
    ? gallery.start <= window.scrollY + 2
    : gallery.element.getBoundingClientRect().top <= parseFloat(getComputedStyle(gallery.element).scrollMarginTop) + 2
  ) ?? galleries[0];
  const link = typeLinks.get(active.element.id);
  if (link === currentType) return;
  currentType?.removeAttribute('aria-current');
  link?.setAttribute('aria-current', 'location');
  currentType = link;
}

function draw(time: number) {
  animation = 0;
  updateTypeIndex();
  if (!enabled) return;
  const interval = clamp(time - lastFrame, 8, 32);
  lastFrame = time;
  const ease = 1 - Math.exp(-interval / 85);
  let moving = false;
  for (const gallery of galleries) {
    if (native?.gallery === gallery) continue;
    const x = target(gallery);
    const delta = x - gallery.rendered;
    if (Math.abs(delta) < .6) continue;
    const step = Math.sign(delta) * Math.min(Math.abs(delta), Math.max(1, Math.abs(delta) * ease));
    positionRail(gallery, gallery.rendered + step);
    moving ||= Math.abs(x - gallery.rendered) > .6;
  }
  if (moving) schedule();
}

function schedule() {
  if ((enabled || typeLinks.size) && !animation) animation = requestAnimationFrame(draw);
}

function clearNative() {
  if (native) window.clearTimeout(native.timer);
  native = undefined;
}

function pagePosition(gallery: Exhibition, railPosition: number) {
  return gallery.start + (gallery.limit ? railPosition / gallery.limit : 0) * gallery.distance;
}

// During a native swipe, the browser owns scrollLeft and its momentum. Match
// the vertical timeline when that gesture settles or the visitor scrolls again.
function settleNative(delta = 0) {
  if (!native) return;
  const { gallery } = native;
  const y = pagePosition(gallery, gallery.viewport.scrollLeft) + delta;
  clearNative();
  window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  schedule();
}

function onRailScroll(gallery: Exhibition) {
  if (swipeOnly) {
    gallery.rendered = gallery.viewport.scrollLeft;
    updateCounter(gallery);
    return;
  }
  if (!enabled || !gallery.limit) return;
  const x = gallery.viewport.scrollLeft;
  if (Math.abs(x - gallery.rendered) < .6) return;
  gallery.rendered = x;
  updateCounter(gallery);
  const y = window.scrollY;
  if (y < gallery.start - 2 || y > gallery.start + gallery.distance + 2) {
    schedule();
    return;
  }
  if (native?.gallery !== gallery) clearNative();
  if (native) clearTimeout(native.timer);
  native = { gallery, pageY: y, timer: window.setTimeout(settleNative, 150) };
}

function measure() {
  if (swipeOnly) {
    galleries.forEach(gallery => {
      gallery.limit = gallery.viewport.scrollWidth - gallery.viewport.clientWidth;
      gallery.rendered = gallery.viewport.scrollLeft;
      updateCounter(gallery);
    });
    schedule();
    return;
  }
  if (!enabled) return;
  clearNative();
  // Give every collection its scroll space before measuring their offsets.
  galleries.forEach(gallery => {
    const viewport = gallery.viewport;
    gallery.limit = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const step = clamp(viewport.clientWidth * .78, 425, 760);
    gallery.distance = gallery.limit > 0 ? (gallery.links.length - 1) * step : 0;
    gallery.element.style.setProperty('--exhibition-travel', gallery.distance + 'px');
  });
  galleries.forEach(gallery => {
    const stickyTop = parseFloat(getComputedStyle(gallery.element.querySelector('.exhibition-stage')!).top) || 0;
    gallery.start = gallery.element.getBoundingClientRect().top + window.scrollY - stickyTop;
    positionRail(gallery, target(gallery));
  });
  schedule();
}

function goToFrame(gallery: Exhibition, index: number) {
  clearNative();
  const x = gallery.limit * index / Math.max(1, gallery.links.length - 1);
  positionRail(gallery, x);
  if (!swipeOnly) window.scrollTo({ top: pagePosition(gallery, x), behavior: 'instant' });
}

for (const gallery of galleries) {
  gallery.viewport.addEventListener('scroll', () => onRailScroll(gallery), { passive: true });
  gallery.viewport.addEventListener('focusin', event => {
    if (!(enabled || swipeOnly) || performance.now() - tabbedAt > 350) return;
    const index = gallery.links.indexOf(event.target as HTMLAnchorElement);
    if (index < 0) return;
    tabbedAt = -Infinity;
    goToFrame(gallery, index);
  });
  gallery.viewport.addEventListener('keydown', event => {
    if (!(enabled || swipeOnly) || event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const index = gallery.links.indexOf(event.target as HTMLAnchorElement);
    if (index < 0) return;
    event.preventDefault();
    const next = clamp(index + (event.key === 'ArrowRight' ? 1 : -1), 0, gallery.links.length - 1);
    goToFrame(gallery, next);
    gallery.links[next].focus({ preventScroll: true });
  });
}

document.addEventListener('keydown', event => {
  if (event.key === 'Tab') tabbedAt = performance.now();
}, { capture: true });
window.addEventListener('scroll', () => {
  if (native && Math.abs(window.scrollY - native.pageY) > 2) settleNative(window.scrollY - native.pageY);
  schedule();
}, { passive: true });
window.addEventListener('resize', measure, { passive: true });

function setMode() {
  clearNative();
  swipeOnly = !preference.matches && touch.matches;
  enabled = !preference.matches && !swipeOnly;
  document.documentElement.classList.toggle('motion-exhibition', enabled || swipeOnly);
  document.documentElement.classList.toggle('swipe-exhibition', swipeOnly);
  if (enabled || swipeOnly) measure();
  else for (const gallery of galleries) positionRail(gallery, 0);
  schedule();
}

preference.addEventListener('change', setMode);
touch.addEventListener('change', setMode);
setMode();
if (window.location.hash && typeLinks.size) {
  const initial = galleries.find(gallery => typeLinks.get(gallery.element.id)?.hash === window.location.hash);
  initial?.element.scrollIntoView({ block: 'start' });
}
