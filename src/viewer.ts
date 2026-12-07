export {};

const dialog = document.querySelector<HTMLDialogElement>('#viewer')!;
const pan = document.querySelector<HTMLElement>('#viewer-pan')!;
const image = document.querySelector<HTMLImageElement>('#viewer-image')!;
const position = document.querySelector<HTMLElement>('#viewer-position')!;
const details = document.querySelector<HTMLElement>('#viewer-details')!;
const zoom = document.querySelector<HTMLButtonElement>('#viewer-zoom')!;
const info = document.querySelector<HTMLButtonElement>('#viewer-info')!;
const close = document.querySelector<HTMLButtonElement>('#viewer-close')!;
const prev = document.querySelector<HTMLButtonElement>('#viewer-prev')!;
const next = document.querySelector<HTMLButtonElement>('#viewer-next')!;

let frames: HTMLAnchorElement[] = [];
let opener: HTMLAnchorElement | null = null;
let index = 0;
let scale = 1;
let x = 0;
let y = 0;
let swipe: { x: number; y: number } | null = null;
let pinch = 0;
const pointers = new Map<number, { x: number; y: number }>();

function transform() {
  const bounds = pan.getBoundingClientRect();
  const dx = Math.max(0, (image.clientWidth * scale - bounds.width) / 2);
  const dy = Math.max(0, (image.clientHeight * scale - bounds.height) / 2);
  x = Math.max(-dx, Math.min(dx, x));
  y = Math.max(-dy, Math.min(dy, y));
  image.style.transform = 'translate(' + x + 'px, ' + y + 'px) scale(' + scale + ')';
  zoom.setAttribute('aria-pressed', String(scale > 1));
  zoom.textContent = scale > 1 ? 'Zoom out' : 'Zoom in';
}
function resize(value: number) {
  scale = Math.max(1, Math.min(4, value));
  transform();
}
function show(at: number) {
  index = (at + frames.length) % frames.length;
  const frame = frames[index];
  image.alt = frame.dataset.alt || frame.querySelector('img')?.alt || '';
  image.src = frame.href;
  position.textContent = 'Frame ' + (index + 1) + ' / ' + frames.length;
  details.textContent = [frame.dataset.title, frame.dataset.details].filter(Boolean).join(' · ');
  prev.hidden = next.hidden = frames.length < 2;
  resize(1);
}
document.addEventListener('click', event => {
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[data-frame]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  frames = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-frame]')).filter(a => a.dataset.frame === link.dataset.frame);
  opener = link;
  dialog.showModal();
  document.documentElement.classList.add('viewer-open');
  show(frames.indexOf(link));
  close.focus();
});
close.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  document.documentElement.classList.remove('viewer-open');
  image.removeAttribute('src');
  pointers.clear();
  swipe = null;
  pinch = 0;
  opener?.focus({ preventScroll: true });
});
prev.addEventListener('click', () => show(index - 1));
next.addEventListener('click', () => show(index + 1));
zoom.addEventListener('click', () => resize(scale > 1 ? 1 : 2.5));
info.addEventListener('click', () => {
  details.hidden = !details.hidden;
  info.setAttribute('aria-pressed', String(!details.hidden));
});
dialog.addEventListener('touchend', event => {
  const button = (event.target as Element | null)?.closest('button');
  if (!button || event.touches.length || event.changedTouches.length !== 1) return;
  const touch = event.changedTouches[0];
  if (!button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) return;
  // Activate the control even when the browser suppresses a click after a swipe.
  event.preventDefault();
  button.click();
}, { passive: false });
dialog.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    const direction = event.key === 'ArrowLeft' ? -1 : 1;
    if (scale > 1) { x -= direction * 70; transform(); }
    else show(index + direction);
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    if (scale <= 1) return;
    event.preventDefault();
    y += event.key === 'ArrowUp' ? 70 : -70;
    transform();
  }
});
image.addEventListener('load', transform);
window.addEventListener('resize', transform);
const spacing = () => {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};
pan.addEventListener('pointerdown', event => {
  if (event.button !== 0 || pointers.size >= 2) return;
  pan.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 1) swipe = { x: event.clientX, y: event.clientY };
  if (pointers.size === 2) { swipe = null; pinch = spacing(); }
});
pan.addEventListener('pointermove', event => {
  const last = pointers.get(event.pointerId);
  if (!last) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 2) {
    const distance = spacing();
    if (pinch > 0 && distance > 0) resize(scale * distance / pinch);
    pinch = distance;
  } else if (scale > 1) {
    x += event.clientX - last.x;
    y += event.clientY - last.y;
    transform();
  }
});
pan.addEventListener('pointerup', event => {
  if (!pointers.delete(event.pointerId)) return;
  if (swipe && scale === 1) {
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) show(index + (dx > 0 ? -1 : 1));
  }
  swipe = null;
  pinch = 0;
});
function cancel(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return;
  swipe = null;
  pinch = 0;
}
pan.addEventListener('pointercancel', cancel);
pan.addEventListener('lostpointercapture', cancel);
