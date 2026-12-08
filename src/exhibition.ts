type Exhibition = {
  element: HTMLElement;
  viewport: HTMLElement;
  frames: HTMLElement[];
  links: HTMLAnchorElement[];
  counter: HTMLElement;
  activeIndex: number;
  distance: number;
};

const galleries: Exhibition[] = [...document.querySelectorAll<HTMLElement>('[data-exhibition]')].map(element => ({
  element,
  viewport: element.querySelector<HTMLElement>('.exhibition-window')!,
  frames: [...element.querySelectorAll<HTMLElement>('.exhibition-frame')],
  links: [...element.querySelectorAll<HTMLAnchorElement>('a[data-frame]')],
  counter: element.querySelector<HTMLElement>('[data-exhibition-count]')!,
  activeIndex: 0,
  distance: 0,
}));
const typeLinks = new Map(
  [...document.querySelectorAll<HTMLAnchorElement>('.photo-type-index a')].map(link => [link.hash, link]),
);
const preference = matchMedia('(prefers-reduced-motion: reduce)');
const touch = matchMedia('(hover: none) and (pointer: coarse)');
const root = document.documentElement;
let current = galleries[0];
let animation = 0;

function setFrame(gallery: Exhibition, index: number) {
  const next = Math.max(0, Math.min(gallery.frames.length - 1, index));
  if (next === gallery.activeIndex) return;
  const focused = document.activeElement === gallery.links[gallery.activeIndex];
  gallery.frames[gallery.activeIndex].removeAttribute('data-current');
  gallery.frames[next].setAttribute('data-current', '');
  gallery.activeIndex = next;
  gallery.counter.textContent = String(next + 1).padStart(2, '0');
  if (focused) gallery.links[next].focus({ preventScroll: true });
}

function measure() {
  const motion = !preference.matches;
  root.classList.toggle('motion-exhibition', motion);
  root.classList.toggle('swipe-exhibition', motion && touch.matches);
  if (!current) return;
  const step = Math.min(760, Math.max(425, current.viewport.clientWidth * .78));
  current.distance = motion && !touch.matches ? (current.frames.length - 1) * step : 0;
  current.element.style.setProperty('--exhibition-travel', current.distance + 'px');
}

function selectCollection(hash: string) {
  const selection = galleries.find(gallery => '#' + gallery.element.id === hash) ?? galleries[0];
  if (!selection) return;
  current = selection;
  galleries.forEach(gallery => { gallery.element.hidden = gallery !== current; });
  typeLinks.forEach((link, key) => {
    if (key === '#' + current.element.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
  setFrame(current, 0);
  measure();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function goToFrame(gallery: Exhibition, index: number) {
  setFrame(gallery, index);
  if (gallery.distance) {
    const top = gallery.distance * gallery.activeIndex / (gallery.frames.length - 1);
    window.scrollTo({ top, behavior: 'instant' });
  }
}

function syncScroll() {
  animation = 0;
  if (!current?.distance) return;
  const index = Math.round(window.scrollY / current.distance * (current.frames.length - 1));
  setFrame(current, index);
}

for (const gallery of galleries) {
  let start: { id: number; x: number; y: number } | undefined;
  let suppressClick = false;
  gallery.viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || preference.matches || !event.isPrimary) return;
    suppressClick = false;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  gallery.viewport.addEventListener('pointercancel', () => { start = undefined; });
  gallery.viewport.addEventListener('pointerup', event => {
    if (event.pointerId !== start?.id) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    start = undefined;
    if (Math.abs(dx) < 36 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
    suppressClick = true;
    goToFrame(gallery, gallery.activeIndex + (dx < 0 ? 1 : -1));
  });
  gallery.viewport.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });
  gallery.viewport.addEventListener('keydown', event => {
    if (preference.matches || event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    goToFrame(gallery, gallery.activeIndex + (event.key === 'ArrowRight' ? 1 : -1));
  });
  gallery.viewport.addEventListener('wheel', event => {
    if (!gallery.distance || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? gallery.viewport.clientWidth : 1;
    window.scrollBy({ top: event.deltaX * unit, behavior: 'instant' });
  }, { passive: false });
}

if (galleries.length) {
  root.classList.add('js-exhibition');
  selectCollection(window.location.hash);
  if (typeLinks.size) window.addEventListener('hashchange', () => selectCollection(window.location.hash));
  window.addEventListener('scroll', () => {
    if (!animation) animation = requestAnimationFrame(syncScroll);
  }, { passive: true });
  window.addEventListener('resize', () => {
    measure();
    goToFrame(current, current.activeIndex);
  }, { passive: true });
  for (const query of [preference, touch]) {
    query.addEventListener('change', () => {
      measure();
      goToFrame(current, current.activeIndex);
    });
  }
}
